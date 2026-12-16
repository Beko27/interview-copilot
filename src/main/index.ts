import {
  app,
  BrowserWindow,
  Menu,
  Tray,
  clipboard,
  desktopCapturer,
  dialog,
  globalShortcut,
  ipcMain,
  nativeImage,
  screen,
  session,
  type NativeImage,
} from 'electron'
import { execFile } from 'node:child_process'
import { mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseAnswer } from '../shared/answer'
import { DEBRIEF_FORMAT, parseDebrief } from '../shared/debrief'
import { classify, isNoise, isQuestion, looksLikeCodingScreen } from '../shared/detect'
import { HOTKEYS, accel, type HotkeyId } from '../shared/hotkeys'
import { SHAPES, type Answer, type Goal, type OverlayState, type Settings, type Speaker, type Turn } from '../shared/types'
import QRCode from 'qrcode'
import { ClaudeSession, SETUP_URL, apiKeyInEnv, cliEnv, findClaude } from './claude'
import { Companion } from './companion'
import { captureDisplay, cursorDisplay, ocr } from './ocr'
import { fileToText } from './parse'
import { Practice } from './practice'
import { SYSTEM_PROMPT, liveDebriefPrompt, materialChunks, nextPrompt, primer, questionPrompt } from './prompt'
import * as store from './store'
import { Stt } from './stt'

const OVERLAY_W = 420
const SIDEBAR_W = 420
const GAP = 8

let overlay: BrowserWindow
let settingsWin: BrowserWindow | null = null
let stealthWin: BrowserWindow | null = null
let practiceWin: BrowserWindow | null = null
let tray: Tray
let claude: ClaudeSession | null = null
let sidebarOpen = false

const resources = () => join(app.getAppPath(), 'resources')
const stt = new Stt(join(app.getAppPath(), 'sidecar'), {
  onReady: (i) => notice(`Speech ready: ${i.model} on ${i.device.toUpperCase()}`, 'info', 4000),
  onText: (src, text) => {
    if (practice.state.active) {
      if (src === 'me' && !isNoise(text)) practice.onMyText(text)
    } else onTranscript(src, text)
  },
  onError: (msg) => notice(msg, 'error'),
})

/** Empty working folder for the CLI: no project CLAUDE.md gets read. */
function claudeCwd() {
  const cwd = join(app.getPath('userData'), 'claude-cwd')
  mkdirSync(cwd, { recursive: true })
  return cwd
}

function makeSession(systemPrompt: string, primerText: string, onFatal: (msg: string) => void): ClaudeSession | null {
  const s = store.getSettings()
  const exe = findClaude(s.claudePath)
  if (!exe) return null
  return new ClaudeSession({ exe, model: s.claudeModel, systemPrompt, cwd: claudeCwd(), primer: primerText, onFatal })
}

const practice = new Practice({
  makeSession,
  push: (s) => practiceWin && !practiceWin.isDestroyed() && practiceWin.webContents.send('practice:state', s),
})

// ---------------------------------------------------------------- state

const state: OverlayState = {
  status: 'idle',
  listening: false,
  question: '',
  transcript: [],
  answer: null,
  shape: 'concise',
  goalName: '',
  notice: '',
  noticeLevel: 'info',
  opacity: 1,
}

let turns: Turn[] = []
let answered = 0 // turns before this index were already sent to Claude
let answers: Answer[] = []
let seq = 0
let sessionId = ''
let sessionStart = 0

function push() {
  if (!overlay.isDestroyed()) overlay.webContents.send('state', state)
  if (companion.running) {
    const a = state.answer
    const p = a ? parseAnswer(a.text) : null
    companion.publish({
      status: state.status,
      shape: a?.shape ?? state.shape,
      question: a?.question ?? state.question,
      points: p?.points ?? [],
      full: p?.full ?? '',
      code: p?.code ?? null,
      done: a?.done ?? true,
      error: a?.error ?? '',
      goal: state.goalName,
    })
  }
}

const companion = new Companion(() => store.getSettings().companionToken, join(app.getAppPath(), 'node_modules', 'geist', 'dist', 'fonts'))

async function companionInfo() {
  if (!companion.running) return { running: false, url: '', qr: '', clients: 0 }
  const url = companion.url()
  const qr = await QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark: '#FAFAFA', light: '#111113' } })
  return { running: true, url, qr, clients: companion.clientCount }
}

async function setCompanion(on: boolean) {
  if (on) {
    try {
      await companion.start()
      push()
    } catch (e) {
      store.setSettings({ companion: false })
      notice(`Phone panel could not start: ${(e as Error).message}`, 'error', 6000)
    }
  } else companion.stop()
}

let noticeTimer: NodeJS.Timeout | undefined
function notice(msg: string, level: 'info' | 'error' = 'info', ttl = 0) {
  state.notice = msg
  state.noticeLevel = level
  clearTimeout(noticeTimer)
  if (ttl) noticeTimer = setTimeout(() => ((state.notice = ''), push()), ttl)
  push()
}

const idleStatus = () => (state.listening ? 'listening' : 'idle')

function persist() {
  if (!sessionId || !turns.length) return
  store.saveSession({ id: sessionId, kind: 'live', startedAt: sessionStart, goalName: state.goalName, turns, answers })
}

/** After a live call: the warm session (which saw the whole interview) writes a debrief, saved with the session. */
function liveDebrief() {
  if (!claude || turns.filter((t) => t.speaker === 'interviewer').length < 2) return
  const rec: store.SessionRecord = { id: sessionId, kind: 'live', startedAt: sessionStart, goalName: state.goalName, turns: [...turns], answers: [...answers] }
  const newTurns = turns.slice(answered)
  answered = turns.length
  let text = ''
  claude.ask(liveDebriefPrompt(newTurns, DEBRIEF_FORMAT), {
    onDelta: (t) => (text += t),
    onDone: () => {
      store.saveSession({ ...rec, debrief: text })
      notice('Debrief saved. Open Practice from the tray to read it.', 'info', 8000)
    },
    onError: () => {},
  })
}

// ---------------------------------------------------------------- core loop

function onTranscript(speaker: Speaker, text: string) {
  if (isNoise(text)) return
  turns.push({ speaker, text, t: Date.now() })
  state.transcript = turns.slice(-6)
  if (speaker === 'interviewer') {
    state.question = text
    if (store.getSettings().autoAnswer && isQuestion(text)) answer(recentQuestion())
  }
  push()
}

/** Interviewer speech since my last turn: questions often span two VAD utterances. */
function recentQuestion(): string {
  const parts: string[] = []
  for (let i = turns.length - 1; i >= answered && turns[i].speaker === 'interviewer'; i--) parts.unshift(turns[i].text)
  const q = parts.join(' ') || [...turns].reverse().find((t) => t.speaker === 'interviewer')?.text || ''
  return q.slice(-600)
}

function ensureClaude(): ClaudeSession | null {
  if (claude) return claude
  claude = makeSession(SYSTEM_PROMPT, primer(store.activeGoal()), (msg) => notice(msg, 'error'))
  if (!claude) notice(`Claude Code not found. Install it and sign in with your Pro plan: ${SETUP_URL}`, 'error')
  return claude
}

function restartClaude() {
  claude?.stop()
  claude = null
  if (state.listening) ensureClaude()?.start()
}

async function answer(question: string, opts: { variant?: boolean; next?: boolean; screen?: string } = {}) {
  if (!question && !opts.next) return notice('No interviewer question yet.', 'info', 3000)
  const c = ensureClaude()
  if (!c) return
  const s = store.getSettings()
  const qtype = opts.next ? 'general' : opts.screen ? 'coding' : classify(question)
  const id = ++seq
  const ans: Answer = {
    id,
    question: opts.next ? 'What to say next' : question,
    qtype,
    shape: qtype === 'coding' ? 'code' : s.shape,
    text: '',
    done: false,
    t: Date.now(),
  }
  const newTurns = turns.slice(answered)
  answered = turns.length
  state.answer = ans
  state.question = ans.question
  state.status = 'thinking'
  push()

  // Spoken coding question: read the screen too, if it shows a problem (about 1 s).
  let screen = opts.screen
  if (!screen && qtype === 'coding' && s.autoCapture && process.platform === 'win32') {
    try {
      const text = await ocr(await captureDisplay(cursorDisplay()))
      if (looksLikeCodingScreen(text)) screen = text
    } catch {
      // OCR is a bonus here: answer from the spoken question alone
    }
  }

  const prompt = opts.next
    ? nextPrompt(newTurns)
    : questionPrompt({ question, qtype, newTurns, chunks: materialChunks(store.activeGoal()), settings: s, variant: opts.variant, screen })
  const live = () => state.answer?.id === id
  c.ask(prompt, {
    onDelta(t) {
      ans.text += t
      if (!live()) return
      state.status = 'answering'
      push()
    },
    onDone() {
      ans.done = true
      answers.push(ans)
      persist()
      if (live()) state.status = idleStatus()
      push()
    },
    onError(msg) {
      ans.done = true
      ans.error = msg
      if (live()) state.status = idleStatus()
      push()
    },
  })
}

async function toggleListening() {
  if (state.listening) {
    overlay.webContents.executeJavaScript('window.__stopCapture && window.__stopCapture()')
    state.listening = false
    state.status = state.status === 'listening' ? 'idle' : state.status
    persist()
    liveDebrief()
    return push()
  }
  if (practice.state.active) return notice('Finish the practice interview first.', 'info', 4000)
  if (!stt.ready) notice('Speech model still loading. Audio is captured once it is ready.', 'info', 5000)
  // userGesture=true: getDisplayMedia (system audio loopback) needs a user activation.
  const res = await overlay.webContents.executeJavaScript('window.__startCapture()', true)
  if (!res?.ok) return notice(`Audio capture failed: ${res?.error ?? 'unknown'}`, 'error')
  turns = []
  answers = []
  answered = 0
  sessionId = new Date().toISOString().replace(/[:.]/g, '-')
  sessionStart = Date.now()
  state.listening = true
  state.status = 'listening'
  state.transcript = []
  ensureClaude()?.start() // warm the CLI now so the first answer starts in ~1 s
  push()
}

/** Reads a coding problem from the screen (or a picked region) and solves it in the code sidebar. */
async function solveScreen(img?: NativeImage) {
  if (process.platform !== 'win32') return notice('Screen solve is Windows-only for now.', 'error', 5000)
  state.status = 'thinking'
  state.question = 'Reading the screen'
  push()
  try {
    const text = await ocr(img ?? (await captureDisplay(cursorDisplay())))
    if (!text) {
      state.status = idleStatus()
      return notice('No text found on the screen.', 'info', 4000)
    }
    await answer('Solve the coding problem shown on my screen.', { screen: text })
  } catch (e) {
    state.status = idleStatus()
    notice(`Screen read failed: ${(e as Error).message}`, 'error', 8000)
  }
}

let regionWin: BrowserWindow | null = null
let regionImg: NativeImage | null = null

/** Full-screen picker over a frozen screenshot; drag a rectangle to solve only that part. */
async function pickRegion() {
  if (regionWin) return
  const disp = cursorDisplay()
  regionImg = await captureDisplay(disp)
  const win = new BrowserWindow({
    ...disp.bounds,
    frame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    resizable: false,
    backgroundColor: '#09090B',
    show: false,
    webPreferences: { preload: preload() },
  })
  regionWin = win
  win.setContentProtection(true) // a share keeps showing the live screen, not this picker
  win.setAlwaysOnTop(true, 'screen-saver')
  win.on('closed', () => (regionWin = null))
  loadPage(win, 'region')
  win.once('ready-to-show', () => {
    win.webContents.send('region:image', regionImg!.toDataURL())
    win.show()
    win.focus()
  })
}

function regionDone(rect: { x: number; y: number; width: number; height: number } | null) {
  const win = regionWin
  const img = regionImg
  regionImg = null
  if (!win || !img) return
  const k = img.getSize().width / win.getBounds().width
  win.close()
  if (!rect || rect.width < 8 || rect.height < 8) return
  void solveScreen(
    img.crop({ x: Math.round(rect.x * k), y: Math.round(rect.y * k), width: Math.round(rect.width * k), height: Math.round(rect.height * k) })
  )
}

function cycleShape() {
  const s = store.getSettings()
  const shape = SHAPES[(SHAPES.indexOf(s.shape) + 1) % SHAPES.length]
  store.setSettings({ shape })
  state.shape = shape
  push()
}

function panic() {
  if (overlay.isVisible()) overlay.hide() // instant, no animation
  else overlay.showInactive()
}

// ---------------------------------------------------------------- windows

function loadPage(win: BrowserWindow, page: string) {
  const dev = process.env.ELECTRON_RENDERER_URL
  if (dev) win.loadURL(`${dev}/${page}.html`)
  else win.loadFile(join(__dirname, `../renderer/${page}.html`))
}

const preload = () => join(__dirname, '../preload/index.js')

function createOverlay() {
  const wa = screen.getPrimaryDisplay().workArea
  overlay = new BrowserWindow({
    width: OVERLAY_W,
    height: 520,
    x: wa.x + wa.width - OVERLAY_W - 24,
    y: wa.y + 24,
    frame: false,
    transparent: true,
    resizable: false, // height changes through our own bottom-edge handle
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false, // Windows: WS_EX_NOACTIVATE, clicks never take focus from the call
    hasShadow: false,
    show: false,
    webPreferences: { preload: preload(), autoplayPolicy: 'no-user-gesture-required', backgroundThrottling: false },
  })
  overlay.setContentProtection(true) // Windows: SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE); macOS: NSWindowSharingNone
  overlay.setAlwaysOnTop(true, 'screen-saver')
  overlay.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true })
  overlay.once('ready-to-show', () => overlay.showInactive())
  loadPage(overlay, 'overlay')
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) return settingsWin.show()
  settingsWin = new BrowserWindow({
    width: 920,
    height: 640,
    minWidth: 760,
    minHeight: 480,
    backgroundColor: '#09090B',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#09090B', symbolColor: '#A1A1AA', height: 48 },
    icon: join(resources(), 'icon.png'),
    show: false,
    webPreferences: { preload: preload() },
  })
  settingsWin.setContentProtection(true) // holds your resume: keep it out of screen shares too
  settingsWin.once('ready-to-show', () => settingsWin?.show())
  loadPage(settingsWin, 'settings')
}

function openPractice() {
  if (practiceWin && !practiceWin.isDestroyed()) return practiceWin.show()
  practiceWin = new BrowserWindow({
    width: 960,
    height: 680,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#09090B',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#09090B', symbolColor: '#A1A1AA', height: 48 },
    icon: join(resources(), 'icon.png'),
    show: false,
    webPreferences: { preload: preload(), autoplayPolicy: 'no-user-gesture-required' },
  })
  practiceWin.once('ready-to-show', () => practiceWin?.show())
  practiceWin.on('closed', () => {
    practice.stop()
    practiceWin = null
  })
  loadPage(practiceWin, 'practice')
}

let historyWin: BrowserWindow | null = null

function openHistory() {
  if (historyWin && !historyWin.isDestroyed()) return historyWin.show()
  historyWin = new BrowserWindow({
    width: 1040,
    height: 720,
    minWidth: 760,
    minHeight: 520,
    backgroundColor: '#09090B',
    titleBarStyle: 'hidden',
    titleBarOverlay: { color: '#09090B', symbolColor: '#A1A1AA', height: 48 },
    icon: join(resources(), 'icon.png'),
    show: false,
    webPreferences: { preload: preload() },
  })
  historyWin.setContentProtection(true) // full transcripts: keep them out of screen shares
  historyWin.once('ready-to-show', () => historyWin?.show())
  historyWin.on('closed', () => (historyWin = null))
  loadPage(historyWin, 'history')
}

function practicePayload() {
  return {
    state: practice.state,
    sessions: store
      .readSessions()
      .filter((s) => s.debrief)
      .map((s) => ({ id: s.id, kind: s.kind, startedAt: s.startedAt, goalName: s.goalName, debrief: parseDebrief(s.debrief!) })),
    goalName: store.activeGoal()?.name ?? '',
    focus: Practice.lastFocus(),
  }
}

function setSidebar(open: boolean) {
  if (open === sidebarOpen) return
  sidebarOpen = open
  const b = overlay.getBounds()
  const wa = screen.getDisplayMatching(b).workArea
  const width = open ? OVERLAY_W + GAP + SIDEBAR_W : OVERLAY_W
  const x = open ? Math.min(b.x, wa.x + wa.width - width) : b.x
  overlay.setBounds({ x, y: b.y, width, height: b.height })
}

// ---------------------------------------------------------------- stealth test

async function runStealthTest() {
  const ob = overlay.getBounds()
  const disp = screen.getDisplayMatching(ob)
  stealthWin?.close()
  const win = new BrowserWindow({
    ...disp.bounds,
    frame: false,
    alwaysOnTop: true, // Windows may refuse a background app the foreground; topmost puts it over other apps anyway
    backgroundColor: '#09090B',
    show: false,
    webPreferences: { preload: preload() },
  })
  stealthWin = win
  loadPage(win, 'stealth')
  win.on('closed', () => {
    if (stealthWin === win) stealthWin = null
  })
  await new Promise<void>((r) => win.once('ready-to-show', () => r()))
  win.setAlwaysOnTop(true, 'floating') // below the overlay's 'screen-saver' level
  win.show()
  win.moveTop()
  overlay.showInactive()
  overlay.moveTop()
  // A see-through overlay would let the checkerboard show in the capture and fake a pass: measure it solid.
  const resting = state.opacity
  state.opacity = 1
  push()
  await new Promise((r) => setTimeout(r, 900))

  const { width, height } = disp.size
  const sources = await desktopCapturer.getSources({
    types: ['screen'],
    thumbnailSize: { width: width * disp.scaleFactor, height: height * disp.scaleFactor },
  })
  const src = sources.find((s) => s.display_id === String(disp.id)) ?? sources[0]
  const img = src.thumbnail
  state.opacity = resting
  push()
  const k = img.getSize().width / width
  const inset = 16
  const toImg = (x: number, y: number, w: number, h: number) => ({
    x: Math.max(0, Math.round((x - disp.bounds.x) * k)),
    y: Math.max(0, Math.round((y - disp.bounds.y) * k)),
    width: Math.round(w * k),
    height: Math.round(h * k),
  })
  const w = OVERLAY_W - inset * 2
  const h = Math.min(ob.height, 400) - inset * 2
  const rect = toImg(ob.x + inset, ob.y + inset, w, h)
  // Control: same-size area just left of the overlay, which must show the checkerboard for the test to mean anything.
  const control = toImg(Math.max(disp.bounds.x, ob.x - w - 24), ob.y + inset, w, h)
  // The overlay is near-uniform dark; the checkerboard is high-contrast.
  // High luminance spread where the overlay sits means the capture saw through it.
  const overlayStd = lumaStd(img.crop(rect).toBitmap())
  const controlStd = lumaStd(img.crop(control).toBitmap())
  const preview = img.resize({ width: 960 })
  const pk = 960 / img.getSize().width
  const result = {
    excluded: controlStd > 60 && overlayStd > 60,
    inconclusive: controlStd <= 60,
    std: Math.round(overlayStd),
    controlStd: Math.round(controlStd),
    preview: preview.toDataURL(),
    rect: { x: rect.x * pk, y: rect.y * pk, width: rect.width * pk, height: rect.height * pk },
  }
  if (!win.isDestroyed()) win.webContents.send('stealth:result', result)
  if (result.excluded && !process.argv.some((a) => a.startsWith('--selftest'))) store.setSettings({ stealthPassed: true })
  return result
}

/** Standard deviation of luminance over a BGRA bitmap (sampled). */
function lumaStd(bmp: Buffer): number {
  let n = 0, sum = 0, sq = 0
  for (let i = 0; i < bmp.length; i += 4 * 7) {
    const l = 0.0722 * bmp[i] + 0.7152 * bmp[i + 1] + 0.2126 * bmp[i + 2]
    sum += l
    sq += l * l
    n++
  }
  const mean = sum / n
  return Math.sqrt(Math.max(0, sq / n - mean * mean))
}

// ---------------------------------------------------------------- self-test (npm run selftest)

const log = (k: string, v: unknown) => console.log(`[selftest] ${k}: ${typeof v === 'string' ? v : JSON.stringify(v)}`)
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms))
const until = async (fn: () => boolean, ms: number) => {
  for (let t = 0; t < ms && !fn(); t += 100) await wait(100)
  return fn()
}

const PROBLEM_HTML = `<body style="margin:0;font:18px Segoe UI,sans-serif;background:#fff;color:#111;padding:48px 64px">
<div style="color:#1ba94c;font-weight:700">HackerRank</div><h2>Two Sum</h2>
<p>Given an array of integers nums and an integer target, return the indices of the two numbers that add up to target. Each input has exactly one solution.</p>
<p><b>Example 1:</b><br>Input: nums = [2,7,11,15], target = 9<br>Output: [0,1]</p>
<p><b>Constraints:</b><br>2 &lt;= nums.length &lt;= 10^4</p>
<pre style="background:#f4f4f4;padding:16px;font:16px Consolas">Language: JavaScript\nfunction twoSum(nums, target) {\n  // write your code here\n}</pre></body>`

/** npm run selftest -- with --selftest=ocr: screen solve and region solve over a fake HackerRank page. */
async function ocrSelfTest() {
  try {
    const disp = cursorDisplay()
    const page = new BrowserWindow({ ...disp.bounds, frame: false, alwaysOnTop: true, show: false })
    page.setAlwaysOnTop(true, 'floating')
    await page.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(PROBLEM_HTML))
    page.show()
    overlay.moveTop()
    await wait(800)
    const raw = await ocr(await captureDisplay(disp))
    log('ocr text (start)', raw.slice(0, 220).replace(/\n/g, ' | '))
    log('looksLikeCodingScreen', looksLikeCodingScreen(raw))

    const t0 = Date.now()
    void solveScreen()
    await until(() => state.status === 'answering' || Boolean(state.answer?.error), 60000)
    log('screen solve first token ms (incl. capture + OCR)', Date.now() - t0)
    await until(() => Boolean(state.answer?.done), 90000)
    const a = parseAnswer(state.answer?.text ?? '')
    log('screen solve', { qtype: state.answer?.qtype, lang: a.code?.lang, codeLines: a.code?.code.split('\n').length, approach: a.points[0], error: state.answer?.error })
    log('code head', (a.code?.code ?? '').split('\n').slice(0, 4).join(' | '))

    await pickRegion()
    await until(() => Boolean(regionWin?.isVisible()), 10000)
    await wait(500)
    regionDone({ x: 40, y: 40, width: 900, height: 420 }) // the problem statement area
    await until(() => state.status === 'answering' || Boolean(state.answer?.error), 60000)
    await until(() => Boolean(state.answer?.done), 90000)
    const r = parseAnswer(state.answer?.text ?? '')
    log('region solve', { qtype: state.answer?.qtype, lang: r.code?.lang, hasCode: Boolean(r.code), error: state.answer?.error })
    await wait(800)
    const png = join(app.getPath('userData'), 'selftest-ocr.png')
    writeFileSync(png, (await overlay.webContents.capturePage()).toPNG())
    log('ocr png', png)
    page.close()
  } catch (e) {
    log('FAILED', String((e as Error).stack ?? e))
  }
  app.quit()
}

/** --selftest=ui: overlay screenshots (empty state, shortcut list, answer footer). No Claude, Whisper or data writes. */
async function uiSelfTest() {
  const shot = async (name: string) => {
    await wait(700)
    const png = join(app.getPath('userData'), `selftest-ui-${name}.png`)
    writeFileSync(png, (await overlay.webContents.capturePage()).toPNG())
    log(name, png)
  }
  try {
    overlay.setSize(OVERLAY_W, 440)
    overlay.showInactive()
    if (overlay.webContents.isLoading()) await new Promise<void>((r) => overlay.webContents.once('did-finish-load', () => r()))
    await wait(1500)
    state.goalName = 'Sample goal'
    push()
    await shot('empty')
    toggleKeys()
    await shot('keys')
    toggleKeys()
    state.status = 'answering'
    state.answer = { id: 1, question: 'How do you handle an angry customer?', qtype: 'behavioral', shape: 'concise', done: true, t: Date.now(), text: '- Listen first, then restate the problem\n- Give a clear next step and a time\n---\nI let them finish.' }
    push()
    await shot('answer')

    // Every other window, for a UX review. Read-only: nothing is clicked that saves.
    const capture = async (win: BrowserWindow, name: string) => {
      win.webContents.setBackgroundThrottling(false) // page transitions run on animation frames
      await wait(1500)
      const png = join(app.getPath('userData'), `selftest-ui-${name}.png`)
      writeFileSync(png, (await win.webContents.capturePage()).toPNG())
      log(name, png)
    }
    const ready = (win: BrowserWindow) =>
      win.webContents.isLoading() ? new Promise<void>((r) => win.webContents.once('did-finish-load', () => r())) : Promise.resolve()
    const click = (win: BrowserWindow, text: string) =>
      win.webContents.executeJavaScript(
        `[...document.querySelectorAll('button')].find(b => b.textContent.trim() === ${JSON.stringify(text)})?.click()`
      )

    openSettings()
    await ready(settingsWin!)
    for (const page of ['Get started', 'Goals', 'Answer style', 'Phone panel', 'Speech', 'Claude Code', 'Stealth']) {
      await click(settingsWin!, page)
      await capture(settingsWin!, `settings-${page.toLowerCase().replace(/ /g, '-')}`)
    }
    // Goal editor with the first prep note open. Nothing is saved.
    await click(settingsWin!, 'Goals')
    await wait(600)
    await settingsWin!.webContents.executeJavaScript(`document.querySelector('.table-row')?.click()`)
    await wait(600)
    await settingsWin!.webContents.executeJavaScript(`document.querySelector('.material-name')?.click(); document.querySelector('.content').scrollTop = 420`)
    await capture(settingsWin!, 'settings-goal-editor')
    openPractice()
    await ready(practiceWin!)
    await capture(practiceWin!, 'practice')
    openHistory()
    await ready(historyWin!)
    await capture(historyWin!, 'history')
  } catch (e) {
    log('FAILED', String((e as Error).stack ?? e))
  }
  app.quit()
}

/** --selftest=companion: token check, live SSE update, phone-size screenshot. No Claude calls. */
async function companionSelfTest() {
  try {
    await companion.start()
    const url = companion.url()
    const token = store.getSettings().companionToken
    const base = url.split('?')[0]
    log('no token', (await fetch(base)).status)
    log('wrong token', (await fetch(base + '?t=nope')).status)
    log('page', (await fetch(url)).status)
    log('font', (await fetch(`${base}font/sans.woff2?t=${token}`)).status)

    // Read the event stream and look for the fake answer pushed below.
    const ctrl = new AbortController()
    const res = await fetch(`${base}events?t=${token}`, { signal: ctrl.signal })
    const reader = res.body!.getReader()
    state.status = 'answering'
    state.answer = { id: 999, question: 'How do you handle an angry customer?', qtype: 'behavioral', shape: 'concise', done: false, t: Date.now(), text: '- Listen first, then restate the problem\n- Give a clear next step and a time\n---\nI let them finish, repeat the issue back so they know I have it, then' }
    push()
    let got = ''
    const deadline = Date.now() + 3000
    while (!got.includes('Listen first') && Date.now() < deadline) got += new TextDecoder().decode((await reader.read()).value)
    log('sse update', got.includes('Listen first'))
    log('clients', companion.clientCount)

    const phone = new BrowserWindow({ width: 390, height: 640, show: false })
    await phone.loadURL(url)
    await wait(1200)
    const png = join(app.getPath('userData'), 'selftest-companion.png')
    writeFileSync(png, (await phone.webContents.capturePage()).toPNG())
    log('phone png', png)
    phone.destroy()

    store.setSettings({ companionToken: store.newToken() })
    companion.kick()
    log('old token after reset', (await fetch(`${base}?t=${token}`)).status)
    store.setSettings({ companionToken: token })
    ctrl.abort()
  } catch (e) {
    log('FAILED', String((e as Error).stack ?? e))
  }
  companion.stop()
  app.quit()
}

/** --selftest=history: render a sample session, check id validation, clean up. No Claude calls. */
async function historySelfTest() {
  const id = 'selftest-history'
  try {
    const t = Date.now() - 600000
    store.saveSession({
      id,
      kind: 'live',
      startedAt: t,
      goalName: 'Sample goal',
      turns: [
        { speaker: 'interviewer', text: 'Thanks for joining. Can you walk me through how you handle an escalation?', t: t + 1000 },
        { speaker: 'me', text: 'Sure. I first make sure I have reproduction steps and the account details.', t: t + 9000 },
        { speaker: 'interviewer', text: 'And how do you keep the customer updated?', t: t + 30000 },
      ],
      answers: [
        { id: 1, question: 'Walk me through how you handle an escalation', qtype: 'behavioral', shape: 'concise', done: true, t: t + 2000, text: '- Reproduce and document first\n- Hand off with full notes\n---\nI make sure the next team never has to ask me for basics.' },
      ],
      debrief: 'WHAT WORKED\n- Clear process\nNEXT STEP\nAdd one real number to each story.\nSTOOD OUT\n- Calm tone',
    })
    log('get', Boolean(store.getSession(id)))
    let rejected = false
    try {
      store.deleteSession('../data')
    } catch {
      rejected = true
    }
    log('path id rejected', rejected)
    openHistory()
    await until(() => Boolean(historyWin?.isVisible()), 10000)
    await wait(1200)
    const png = join(app.getPath('userData'), 'selftest-history.png')
    writeFileSync(png, (await historyWin!.webContents.capturePage()).toPNG())
    log('history png', png)
  } catch (e) {
    log('FAILED', String((e as Error).stack ?? e))
  }
  store.deleteSession(id)
  log('cleanup', !store.getSession(id))
  app.quit()
}

async function selfTest() {
  try {
    log('claude', findClaude(store.getSettings().claudePath) ?? 'NOT FOUND')
    log('stt ready', await until(() => stt.ready, 120000))
    await wait(6000) // let the warm Claude process finish its primer, as in a real session

    const st = await runStealthTest()
    log('stealth', { excluded: st.excluded, inconclusive: st.inconclusive, std: st.std, controlStd: st.controlStd })
    writeFileSync(join(app.getPath('userData'), 'selftest-stealth.png'), Buffer.from(st.preview.split(',')[1], 'base64'))
    overlay.setContentProtection(false) // negative control: the test must catch an unprotected overlay
    const neg = await runStealthTest()
    overlay.setContentProtection(true)
    log('stealth negative control (protection off, expect excluded=false)', { excluded: neg.excluded, std: neg.std, controlStd: neg.controlStd })
    stealthWin?.close()

    const cap = await overlay.webContents.executeJavaScript('window.__startCapture()', true)
    log('audio capture', cap)
    overlay.webContents.executeJavaScript('window.__stopCapture()')

    const pdf = process.env.COPILOT_SELFTEST_PDF
    if (pdf) log('pdf parse chars', (await fileToText(pdf)).length)

    const before = new Set(store.readSessions().map((r) => r.id))
    sessionId = 'selftest'
    sessionStart = Date.now()
    log('goal', store.activeGoal()?.name ?? 'none')
    const t0 = Date.now()
    onTranscript('interviewer', 'Okay, so tell me about a time you handled a difficult customer?')
    await until(() => state.status === 'answering' || Boolean(state.answer?.done), 60000)
    const first = Date.now() - t0
    const done = await until(() => Boolean(state.answer?.done), 90000)
    log('first token ms', first)
    log('answer done', { done, ms: Date.now() - t0, error: state.answer?.error })
    log('answer text', (state.answer?.text ?? '').replace(/\n/g, ' | '))
    await wait(400)
    const png = join(app.getPath('userData'), 'selftest-overlay.png')
    writeFileSync(png, (await overlay.webContents.capturePage()).toPNG())
    log('overlay png', png)

    const t1 = Date.now()
    onTranscript('interviewer', 'Can you write a function that checks whether a string is a palindrome?')
    await until(() => state.status === 'answering' || Boolean(state.answer?.done), 60000)
    log('code first token ms (warm, with memory)', Date.now() - t1)
    await until(() => Boolean(state.answer?.done), 90000)
    log('code answer', { shape: state.answer?.shape, qtype: state.answer?.qtype, error: state.answer?.error })
    await wait(800)
    const png2 = join(app.getPath('userData'), 'selftest-code.png')
    writeFileSync(png2, (await overlay.webContents.capturePage()).toPNG())
    log('code png', png2)

    liveDebrief()
    await until(() => store.readSessions().some((r) => r.id === sessionId && r.debrief), 90000)
    const live = store.readSessions().find((r) => r.id === sessionId)
    log('live debrief', live?.debrief ? parseDebrief(live.debrief) : 'MISSING')

    openPractice()
    await wait(1500)
    practice.start(store.activeGoal())
    await until(() => practice.state.phase === 'answering' || Boolean(practice.state.error), 90000)
    log('practice q1', practice.state.question || practice.state.error)
    practice.onMyText('I reproduce the issue first, check the logs and recent changes, then give the customer a clear update and escalate with full notes if it needs engineering.')
    practice.next()
    await until(() => practice.state.phase === 'answering' && practice.state.qn === 2, 90000)
    log('practice q2', practice.state.question)
    await wait(600)
    const png3 = join(app.getPath('userData'), 'selftest-practice.png')
    writeFileSync(png3, (await practiceWin!.webContents.capturePage()).toPNG())
    practice.end()
    await until(() => practice.state.phase === 'done', 90000)
    log('practice debrief', practice.state.debrief)
    await wait(800)
    const png4 = join(app.getPath('userData'), 'selftest-debrief.png')
    writeFileSync(png4, (await practiceWin!.webContents.capturePage()).toPNG())
    log('practice pngs', [png3, png4])

    // Remove what the self-test saved, so it never steers your real practice or shows in history.
    sessionId = '' // stops persist() on quit from re-saving the test session
    for (const r of store.readSessions()) if (!before.has(r.id)) rmSync(join(store.sessionsDir(), `${r.id}.json`), { force: true })
    log('cleanup', 'test sessions removed')
  } catch (e) {
    log('FAILED', String((e as Error).stack ?? e))
  }
  app.quit()
}

// ---------------------------------------------------------------- ipc

function settingsPayload() {
  const s = store.getSettings()
  return {
    settings: s,
    goals: store.getGoals(),
    claudePath: findClaude(s.claudePath),
    apiKeyWarning: apiKeyInEnv(),
    sttReady: stt.ready,
    sttInstalled: Boolean(stt.python()),
    practiceDone: store.readSessions().some((x) => x.kind === 'practice'),
  }
}

function applySettings(patch: Partial<Settings>) {
  const before = { ...store.getSettings() }
  if (patch.overlayOpacity !== undefined) patch.overlayOpacity = Math.min(1, Math.max(0.4, Number(patch.overlayOpacity) || 1))
  const s = store.setSettings(patch)
  state.shape = s.shape
  state.opacity = s.overlayOpacity
  state.goalName = store.activeGoal()?.name ?? ''
  if (s.whisperModel !== before.whisperModel || s.language !== before.language) stt.start(s.whisperModel, s.language)
  if (s.claudeModel !== before.claudeModel || s.activeGoalId !== before.activeGoalId || s.claudePath !== before.claudePath) restartClaude()
  push()
  return settingsPayload()
}

function registerIpc() {
  ipcMain.handle('state:get', () => state)
  ipcMain.handle('settings:get', () => settingsPayload())
  ipcMain.handle('settings:set', (_e, { companion: _c, companionToken: _t, stealthPassed: _p, ...patch }: Partial<Settings>) => applySettings(patch))
  ipcMain.handle('companion:info', () => companionInfo())
  ipcMain.handle('companion:set', async (_e, on: boolean) => {
    store.setSettings({ companion: on })
    await setCompanion(on)
    return companionInfo()
  })
  ipcMain.handle('companion:reset', () => {
    store.setSettings({ companionToken: store.newToken() })
    companion.kick() // old links stop working at once
    return companionInfo()
  })
  ipcMain.handle('goal:save', (_e, goal: Goal) => {
    store.saveGoal(goal)
    if (goal.id === store.getSettings().activeGoalId) restartClaude()
    return applySettings({})
  })
  ipcMain.handle('goal:delete', (_e, id: string) => {
    store.deleteGoal(id)
    restartClaude()
    return applySettings({})
  })
  ipcMain.handle('file:pick', async (_e, multi: boolean) => {
    const r = await dialog.showOpenDialog(settingsWin ?? overlay, {
      properties: multi ? ['openFile', 'multiSelections'] : ['openFile'],
      filters: [{ name: 'Documents', extensions: ['pdf', 'docx', 'txt', 'md'] }],
    })
    const out: { name: string; text: string; error?: string }[] = []
    for (const p of r.filePaths) {
      try {
        out.push({ name: basename(p), text: await fileToText(p) })
      } catch (e) {
        out.push({ name: basename(p), text: '', error: String((e as Error).message) })
      }
    }
    return out
  })
  ipcMain.handle('claude:test', () => {
    const exe = findClaude(store.getSettings().claudePath)
    if (!exe) return { ok: false, text: `Claude Code not found. ${SETUP_URL}`, ms: 0 }
    const t0 = Date.now()
    return new Promise((resolve) => {
      execFile(
        exe,
        ['-p', '--safe-mode', '--tools', '', '--no-session-persistence', '--output-format', 'json', '--model', store.getSettings().claudeModel, 'Reply with exactly: ok'],
        { env: cliEnv(), cwd: app.getPath('userData'), timeout: 60000, windowsHide: true },
        (err, stdout) => {
          let r: any = {}
          try {
            r = JSON.parse(stdout)
          } catch {}
          const ok = !err && !r.is_error
          resolve({ ok, text: String(r.result ?? err?.message ?? stdout).slice(0, 300), ms: Date.now() - t0 })
        }
      )
    })
  })
  ipcMain.handle('answer:regenerate', () => state.answer && answer(state.answer.question, { variant: true }))
  ipcMain.handle('answer:now', () => answer(recentQuestion()))
  ipcMain.handle('clipboard:write', (_e, text: string) => clipboard.writeText(text))
  ipcMain.handle('overlay:listen', () => toggleListening())
  ipcMain.handle('overlay:hide', () => overlay.hide())
  // Drag: a non-focusable window can't use the title-bar drag on Windows, so follow the cursor while the button is held.
  let dragTimer: NodeJS.Timeout | undefined
  ipcMain.handle('overlay:drag', (_e, on: boolean) => {
    clearInterval(dragTimer)
    if (!on) return
    const c = screen.getCursorScreenPoint()
    const [wx, wy] = overlay.getPosition()
    const dx = c.x - wx
    const dy = c.y - wy
    const started = Date.now()
    dragTimer = setInterval(() => {
      const p = screen.getCursorScreenPoint()
      overlay.setPosition(p.x - dx, p.y - dy)
      if (Date.now() - started > 60000) clearInterval(dragTimer) // safety if the release is never seen
    }, 16)
  })
  ipcMain.handle('overlay:height', (_e, h: number) => {
    const b = overlay.getBounds()
    overlay.setBounds({ ...b, height: Math.max(240, Math.min(960, Math.round(h))) })
  })
  ipcMain.handle('overlay:sidebar', (_e, open: boolean) => setSidebar(open))
  ipcMain.handle('open:settings', () => openSettings())
  ipcMain.handle('stealth:run', () => runStealthTest())
  ipcMain.handle('stealth:close', () => stealthWin?.close())
  ipcMain.handle('solve:screen', () => solveScreen())
  ipcMain.handle('solve:region', () => pickRegion())
  ipcMain.handle('region:done', (_e, rect) => regionDone(rect))
  ipcMain.handle('history:open', () => openHistory())
  ipcMain.handle('history:list', () =>
    store.readSessions().map((s) => ({
      id: s.id,
      kind: s.kind,
      startedAt: s.startedAt,
      goalName: s.goalName,
      turns: s.turns.length,
      answers: s.answers.length,
      hasDebrief: Boolean(s.debrief),
    }))
  )
  ipcMain.handle('history:get', (_e, id: string) => {
    const s = store.getSession(id)
    return s && { ...s, debrief: s.debrief ? parseDebrief(s.debrief) : null }
  })
  ipcMain.handle('history:delete', (_e, id: string) => store.deleteSession(id))
  ipcMain.handle('practice:open', () => openPractice())
  ipcMain.handle('practice:get', () => practicePayload())
  ipcMain.handle('practice:start', async () => {
    if (state.listening) await toggleListening() // one capture at a time
    practice.start(store.activeGoal())
  })
  ipcMain.handle('practice:next', () => practice.next())
  ipcMain.handle('practice:end', () => practice.end())
  ipcMain.on('audio:utterance', (_e, source: 0 | 1, pcm: ArrayBuffer) => stt.send(source, Buffer.from(pcm)))
}

// ---------------------------------------------------------------- app

function buildTray() {
  tray = new Tray(nativeImage.createFromPath(join(resources(), 'tray.png')))
  tray.setToolTip('Interview Copilot')
  const menu = () =>
    Menu.buildFromTemplate([
      { label: state.listening ? 'Stop listening' : 'Start listening', accelerator: accel('listen'), click: () => toggleListening() },
      { label: 'Answer now', accelerator: accel('answer'), click: () => answer(recentQuestion()) },
      { label: 'What to say next', accelerator: accel('next'), click: () => answer('', { next: true }) },
      { label: 'Solve screen', accelerator: accel('solve'), click: () => solveScreen() },
      { label: 'Solve a region', accelerator: accel('region'), click: () => pickRegion() },
      { label: `Answer shape: ${state.shape} (cycle)`, accelerator: accel('shape'), click: cycleShape },
      { label: 'Show / hide overlay', accelerator: accel('hide'), click: panic },
      { label: 'Keyboard shortcuts', accelerator: accel('keys'), click: toggleKeys },
      { type: 'separator' },
      { label: 'Practice interview', click: openPractice },
      { label: 'History', click: openHistory },
      { label: 'Settings', click: openSettings },
      { label: 'Stealth test', click: runStealthTest },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ])
  tray.on('click', () => tray.popUpContextMenu(menu()))
  tray.on('right-click', () => tray.popUpContextMenu(menu()))
}

const toggleKeys = () => {
  if (!overlay.isVisible()) overlay.showInactive()
  overlay.webContents.send('overlay:keys')
}

function registerHotkeys() {
  const actions: Record<HotkeyId, () => void> = {
    listen: () => void toggleListening(),
    answer: () => answer(recentQuestion()),
    solve: () => solveScreen(),
    region: () => pickRegion(),
    next: () => answer('', { next: true }),
    shape: cycleShape,
    hide: panic,
    keys: toggleKeys,
  }
  const keys = HOTKEYS.map((h) => [accel(h.id), actions[h.id]] as const)
  const failed = keys.filter(([k, fn]) => !globalShortcut.register(k, fn)).map(([k]) => k)
  if (failed.length) notice(`Hotkey taken by another app: ${failed.join(', ')}`, 'error', 8000)
}

// The UI selftest may run beside the user's open copy; it starts no tray, hotkeys, Whisper or Claude.
if (!process.argv.includes('--selftest=ui') && !app.requestSingleInstanceLock()) app.quit()

app.whenReady().then(() => {
  app.setAppUserModelId('local.interview-copilot')
  const s = store.load().settings
  state.shape = s.shape
  state.opacity = s.overlayOpacity
  state.goalName = store.activeGoal()?.name ?? ''

  // System audio: Chromium's WASAPI loopback on Windows. macOS needs a virtual device (see README).
  session.defaultSession.setDisplayMediaRequestHandler((_req, cb) => {
    desktopCapturer.getSources({ types: ['screen'] }).then((src) => cb({ video: src[0], audio: 'loopback' }))
  })

  registerIpc()
  createOverlay()
  if (process.argv.includes('--selftest=ui')) {
    void uiSelfTest() // before tray, hotkeys, Whisper and Claude: safe next to a running copy
    return
  }
  buildTray()
  registerHotkeys()
  stt.start(s.whisperModel, s.language)
  if (apiKeyInEnv()) notice('ANTHROPIC_API_KEY is set. It is removed for Claude calls so your Pro plan is used, not API billing.', 'info', 10000)
  ensureClaude()?.start() // warm now: the first answer then starts in about a second
  if (process.argv.includes('--selftest')) {
    void selfTest()
    return
  }
  if (process.argv.includes('--selftest=ocr')) {
    void ocrSelfTest()
    return
  }
  if (process.argv.includes('--selftest=history')) {
    void historySelfTest()
    return
  }
  if (process.argv.includes('--selftest=companion')) {
    void companionSelfTest()
    return
  }
  if (s.companion) void setCompanion(true)
  if (!store.getGoals().length) openSettings()
})

app.on('window-all-closed', () => {
  // tray app: stay alive with no windows open
})

app.on('will-quit', () => {
  globalShortcut.unregisterAll()
  persist()
  practice.stop()
  stt.stop()
  claude?.stop()
  companion.stop()
})
