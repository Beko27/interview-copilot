import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, Check, ChevronLeft, ChevronRight, Plus, X } from 'lucide-react'
import { LENGTHS, SHAPES, type Goal, type Settings } from '../../../shared/types'
import { HOTKEYS } from '../../../shared/hotkeys'
import { api, mod } from '../api'
import { Kbd } from '../Kbd'

interface Payload {
  settings: Settings
  goals: Goal[]
  claudePath: string | null
  apiKeyWarning: boolean
  sttReady: boolean
  sttInstalled: boolean
  practiceDone: boolean
}

type Page = 'start' | 'goals' | 'answers' | 'phone' | 'speech' | 'claude' | 'stealth'

const NAV: { section: string; items: [Page, string][] }[] = [
  {
    section: 'Workspace',
    items: [
      ['start', 'Get started'],
      ['goals', 'Goals'],
    ],
  },
  {
    section: 'Answers',
    items: [
      ['answers', 'Answer style'],
      ['phone', 'Phone panel'],
    ],
  },
  {
    section: 'System',
    items: [
      ['speech', 'Speech'],
      ['claude', 'Claude Code'],
      ['stealth', 'Stealth'],
    ],
  },
]

const TITLES: Record<Page, string> = {
  start: 'Get started',
  goals: 'Goals',
  answers: 'Answer style',
  phone: 'Phone panel',
  speech: 'Speech',
  claude: 'Claude Code',
  stealth: 'Stealth',
}

export function SettingsApp() {
  const [p, setP] = useState<Payload | null>(null)
  const [page, setPage] = useState<Page | null>(null)

  useEffect(() => {
    const load = () =>
      api.invoke('settings:get').then((x: Payload) => {
        setP(x)
        setPage((cur) => cur ?? (setupSteps(x).every((s) => s.done) ? 'goals' : 'start'))
      })
    load()
    window.addEventListener('focus', load) // a practice or stealth test done in another window ticks the checklist
    return () => window.removeEventListener('focus', load)
  }, [])

  if (!p || !page) return null
  const set = async (patch: Partial<Settings>) => setP(await api.invoke('settings:set', patch))

  return (
    <div className="win">
      <header className="win-top">
        <h1>{TITLES[page]}</h1>
      </header>
      <div className="win-main">
        <nav className="side">
          {NAV.map((g) => (
            <div key={g.section} className="side-group">
              <div className="label side-label">{g.section}</div>
              {g.items.map(([id, name]) => (
                <button key={id} className={`side-item ${page === id ? 'active' : ''}`} onClick={() => setPage(id)}>
                  {name}
                </button>
              ))}
              {g.section === 'Workspace' && (
                <>
                  <button className="side-item side-item-ext" onClick={() => api.invoke('practice:open')} title="Opens in its own window">
                    Practice interview
                    <ArrowUpRight size={16} strokeWidth={1.5} />
                  </button>
                  <button className="side-item side-item-ext" onClick={() => api.invoke('history:open')} title="Opens in its own window">
                    History
                    <ArrowUpRight size={16} strokeWidth={1.5} />
                  </button>
                </>
              )}
            </div>
          ))}
        </nav>
        <main className="content scroll">
          <AnimatePresence mode="wait">
            <motion.div
              key={page}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: 4 }}
              transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
            >
              {page === 'start' && <Start p={p} go={setPage} />}
              {page === 'goals' && <Goals p={p} setP={setP} set={set} />}
              {page === 'answers' && <Answers s={p.settings} set={set} />}
              {page === 'phone' && <Phone />}
              {page === 'speech' && <Speech p={p} set={set} />}
              {page === 'claude' && <Claude p={p} set={set} />}
              {page === 'stealth' && <Stealth />}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- building blocks

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint && <span className="field-hint">{hint}</span>}
    </label>
  )
}

function Segmented<T extends string>({ value, options, onChange }: { value: T; options: T[]; onChange: (v: T) => void }) {
  return (
    <div className="seg">
      {options.map((o) => (
        <button key={o} className={o === value ? 'on' : ''} onClick={() => onChange(o)}>
          {o === 'star' ? 'STAR' : o[0].toUpperCase() + o.slice(1)}
        </button>
      ))}
    </div>
  )
}

function Status({ level, children }: { level: 'ok' | 'warn' | 'error' | 'muted'; children: ReactNode }) {
  return <div className={`status status-${level}`}>{children}</div>
}

// ---------------------------------------------------------------- get started

function setupSteps(p: Payload) {
  return [
    {
      title: 'Add your resume',
      detail: 'Create a goal with your resume. Answers are built only from it and your notes.',
      done: p.goals.some((g) => g.resume),
      label: 'Open Goals',
      page: 'goals' as Page,
    },
    {
      title: 'Speech recognition',
      detail: !p.sttInstalled
        ? 'Not installed yet. Run npm run setup:stt in the project folder.'
        : p.sttReady
          ? 'Ready. Turns the interviewer and you into text, on this computer.'
          : 'Starting. This takes a few seconds after the app opens.',
      done: p.sttReady,
      label: 'Open Speech',
      page: 'speech' as Page,
    },
    {
      title: 'Claude Code connected',
      detail: 'Writes the answers using your Claude Pro plan.',
      done: Boolean(p.claudePath),
      label: 'Open Claude Code',
      page: 'claude' as Page,
    },
    {
      title: 'Pass the stealth test',
      detail: 'Checks that screen shares cannot see the overlay.',
      done: p.settings.stealthPassed,
      label: 'Run test',
      channel: 'stealth:run',
    },
    {
      title: 'Do one practice interview',
      detail: 'Claude asks questions out loud; you answer and get a debrief.',
      done: p.practiceDone,
      label: 'Open Practice',
      channel: 'practice:open',
    },
  ] as { title: string; detail: string; done: boolean; label: string; page?: Page; channel?: string }[]
}

function Start({ p, go }: { p: Payload; go: (page: Page) => void }) {
  const steps = setupSteps(p)
  const left = steps.filter((s) => !s.done).length
  return (
    <div className="stack">
      <p className="lead">{left ? `${left} of ${steps.length} steps left before your first interview.` : 'All set. You are ready for a real interview.'}</p>
      <div className="steps">
        {steps.map((s, i) => (
          <div key={s.title} className={`step ${s.done ? 'step-done' : ''}`}>
            <span className="step-mark">{s.done ? <Check size={16} strokeWidth={2} /> : i + 1}</span>
            <span className="step-text">
              <span className="step-title">{s.title}</span>
              <span className="meta">{s.detail}</span>
            </span>
            {!s.done && (
              <button className="btn" onClick={() => (s.page ? go(s.page) : api.invoke(s.channel!))}>
                {s.label}
              </button>
            )}
          </div>
        ))}
      </div>
      <div className="hotkeys">
        <div className="label">During an interview</div>
        {HOTKEYS.filter((h) => h.top || h.id === 'keys').map((h) => (
          <div key={h.id} className="hotkey-row">
            <span className="kbd">
              <Kbd k={h.cap} />
            </span>
            <span>{h.id === 'keys' ? 'Show every shortcut on the overlay' : h.desc}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- goals

const blankGoal = (): Goal => ({
  id: crypto.randomUUID(),
  name: '',
  company: '',
  role: '',
  resumeName: '',
  resume: '',
  jd: '',
  materials: [],
})

function Goals({ p, setP, set }: { p: Payload; setP: (p: Payload) => void; set: (s: Partial<Settings>) => void }) {
  const [edit, setEdit] = useState<Goal | null>(p.goals.length ? null : blankGoal())
  const [msg, setMsg] = useState('')
  const [note, setNote] = useState('')
  const [open, setOpen] = useState<number | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  useEffect(() => {
    setOpen(null)
    setConfirmDelete(false)
  }, [edit?.id])

  if (edit) {
    const isNew = !p.goals.some((g) => g.id === edit.id)
    const up = (patch: Partial<Goal>) => setEdit({ ...edit, ...patch })
    const pickResume = async () => {
      const [f] = await api.invoke('file:pick', false)
      if (!f) return
      if (f.error || !f.text) return setMsg(`Could not read ${f.name}: ${f.error ?? 'no text found'}`)
      up({ resumeName: f.name, resume: f.text })
      setMsg('')
    }
    const addFiles = async () => {
      const files: { name: string; text: string; error?: string }[] = await api.invoke('file:pick', true)
      const ok = files.filter((f) => f.text)
      up({ materials: [...edit.materials, ...ok.map((f) => ({ name: f.name, text: f.text }))] })
      const bad = files.filter((f) => !f.text).map((f) => f.name)
      setMsg(bad.length ? `Could not read: ${bad.join(', ')}` : '')
    }
    const save = async () => {
      if (!edit.name.trim()) return setMsg('Give the goal a name.')
      const next = await api.invoke('goal:save', edit)
      setP(next)
      setEdit(null)
      setMsg('')
    }
    return (
      <div className="stack">
        {p.goals.length > 0 && (
          <button className="text-btn back" onClick={() => (setEdit(null), setMsg(''))}>
            <ChevronLeft size={16} strokeWidth={1.5} />
            All goals
          </button>
        )}
        <p className="lead">
          {isNew
            ? 'A goal is one job you are interviewing for. Add your resume, the job post and any notes. Answers are built only from these.'
            : 'Changes take effect when you save.'}
        </p>
        <div className="grid2">
          <Field label="Goal name">
            <input value={edit.name} onChange={(e) => up({ name: e.target.value })} placeholder="Acme support role" />
          </Field>
          <Field label="Company">
            <input value={edit.company} onChange={(e) => up({ company: e.target.value })} />
          </Field>
        </div>
        <Field label="Role">
          <input value={edit.role} onChange={(e) => up({ role: e.target.value })} placeholder="Technical Support Specialist" />
        </Field>

        <Field label="Resume" hint="PDF, DOCX or text. Parsed on this machine.">
          <div className="row">
            <button className="btn" onClick={pickResume}>
              {edit.resume ? 'Replace resume' : 'Upload resume'}
            </button>
            {edit.resume && (
              <span className="meta">
                {edit.resumeName} · {edit.resume.length.toLocaleString()} characters
              </span>
            )}
          </div>
        </Field>

        <Field label="Job description (optional)" hint="Paste the job post so answers match what they are looking for.">
          <textarea rows={8} value={edit.jd} onChange={(e) => up({ jd: e.target.value })} placeholder="Paste the job post" />
        </Field>

        <Field label="Prep materials" hint="Your own notes: STAR stories, intro pitch, answers to common questions. Click one to read or edit it. The parts that fit each question are used.">
          <div className="list">
            {edit.materials.map((m, i) => {
              const setM = (patch: Partial<typeof m>) => up({ materials: edit.materials.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
              return (
                <div key={i} className="material">
                  <div className="list-row">
                    <button className="material-name" onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                      <ChevronRight size={16} strokeWidth={1.5} className={`chev ${open === i ? 'chev-open' : ''}`} />
                      {m.name}
                    </button>
                    <span className="meta">{m.text.split(/\s+/).filter(Boolean).length.toLocaleString()} words</span>
                    <button className="icon-btn" onClick={() => up({ materials: edit.materials.filter((_, j) => j !== i) })} title="Remove">
                      <X size={16} strokeWidth={1.5} />
                    </button>
                  </div>
                  {open === i && (
                    <div className="material-edit">
                      <input value={m.name} onChange={(e) => setM({ name: e.target.value })} aria-label="Material name" />
                      <textarea rows={14} value={m.text} onChange={(e) => setM({ text: e.target.value })} aria-label="Material text" />
                    </div>
                  )}
                </div>
              )
            })}
          </div>
          <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Paste a new note or STAR story" />
          <div className="row">
            <button className="btn" onClick={addFiles}>
              Add files
            </button>
            <button
              className="btn"
              disabled={!note.trim()}
              onClick={() => {
                up({ materials: [...edit.materials, { name: `Note ${edit.materials.length + 1}`, text: note.trim() }] })
                setNote('')
              }}
            >
              Add note
            </button>
          </div>
        </Field>

        <div className="row actions">
          <button className="btn btn-primary" onClick={save}>
            Save goal
          </button>
          <button className="btn" onClick={() => (setEdit(null), setMsg(''))}>
            Cancel
          </button>
          {!isNew && (
            <button
              className="btn btn-danger"
              onClick={async () => {
                if (!confirmDelete) return setConfirmDelete(true)
                setP(await api.invoke('goal:delete', edit.id))
                setEdit(null)
              }}
              onBlur={() => setConfirmDelete(false)}
            >
              {confirmDelete ? 'Click again to delete' : 'Delete goal'}
            </button>
          )}
          {msg && <span className="inline-msg">{msg}</span>}
        </div>
      </div>
    )
  }

  return (
    <div className="stack">
      <p className="lead">A goal is one job you are interviewing for: your resume, the job post and your notes. Answers use the active goal. Click a goal to edit it.</p>
      <div className="table">
        {p.goals.map((g) => (
          <div key={g.id} className="table-row" onClick={() => setEdit(structuredClone(g))}>
            <span className="table-main">{g.name}</span>
            <span className="meta">
              {[g.role !== g.name && g.role, g.company, `${g.materials.length} prep ${g.materials.length === 1 ? 'note' : 'notes'}`, !g.resume && 'no resume yet']
                .filter(Boolean)
                .join(' · ')}
            </span>
            {g.id === p.settings.activeGoalId ? (
              <span className="chip-sm chip-accent">Active</span>
            ) : (
              <button
                className="text-btn"
                onClick={(e) => {
                  e.stopPropagation()
                  set({ activeGoalId: g.id })
                }}
              >
                Set active
              </button>
            )}
            <ChevronRight size={16} strokeWidth={1.5} className="row-chev" />
          </div>
        ))}
      </div>
      <div className="row">
        <button className="btn" onClick={() => setEdit(blankGoal())}>
          <Plus size={16} strokeWidth={1.5} />
          New goal
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- answers

const SHAPE_HELP: Record<Settings['shape'], string> = {
  concise: 'Concise: a few plain sentences you can say naturally.',
  bulleted: 'Bulleted: short lines you can read off one by one.',
  star: 'STAR: Situation, Task, Action, Result. Best for "tell me about a time" questions.',
  code: 'Code: your approach in one line, with the code in a side panel.',
}
// About 150 spoken words a minute.
const LENGTH_HELP: Record<Settings['length'], string> = {
  brief: 'Brief: about 40 words, roughly 15 seconds spoken.',
  standard: 'Standard: about 110 words, roughly 45 seconds spoken.',
  detailed: 'Detailed: about 220 words, roughly 90 seconds spoken.',
}

const LANGS = ['match', 'English', 'Filipino', 'Spanish', 'Portuguese', 'French', 'German', 'Japanese', 'Hindi']

function Answers({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  return (
    <div className="stack">
      <p className="lead">Every answer starts with 2 or 3 key points to glance at. These settings control the full answer under them.</p>
      <Field label="Answer shape" hint={`${SHAPE_HELP[s.shape]} Coding questions always use Code. ${mod}S switches shape during a call.`}>
        <Segmented value={s.shape} options={SHAPES} onChange={(shape) => set({ shape })} />
      </Field>
      <Field label="Answer length" hint={LENGTH_HELP[s.length]}>
        <Segmented value={s.length} options={LENGTHS} onChange={(length) => set({ length })} />
      </Field>
      <Field label="Answer automatically" hint={`When off, press ${mod}↵ to answer the last question.`}>
        <div className="row">
          <button className={`switch ${s.autoAnswer ? 'on' : ''}`} onClick={() => set({ autoAnswer: !s.autoAnswer })} role="switch" aria-checked={s.autoAnswer}>
            <i />
          </button>
          <span className="meta">{s.autoAnswer ? 'On: an answer starts as soon as a question is heard' : 'Off: you ask for each answer'}</span>
        </div>
      </Field>
      <Field label="Read the screen on coding questions" hint="When the interviewer asks about code, the app also reads the problem shown on your screen. Adds about a second.">
        <div className="row">
          <button className={`switch ${s.autoCapture ? 'on' : ''}`} onClick={() => set({ autoCapture: !s.autoCapture })} role="switch" aria-checked={s.autoCapture}>
            <i />
          </button>
          <span className="meta">{s.autoCapture ? 'On' : 'Off'}</span>
        </div>
      </Field>
      <Field label="Overlay see-through" hint="How solid the overlay and code panel look while the mouse is elsewhere, so you can see the meeting behind them. They turn fully solid when you point at them.">
        <div className="row">
          <input
            type="range"
            className="range"
            min={40}
            max={100}
            step={5}
            value={Math.round(s.overlayOpacity * 100)}
            onChange={(e) => set({ overlayOpacity: Number(e.target.value) / 100 })}
            aria-label="Overlay opacity"
          />
          <span className="meta range-value">{Math.round(s.overlayOpacity * 100)}%</span>
        </div>
      </Field>
      <Field label="Answer language">
        <select value={s.answerLanguage} onChange={(e) => set({ answerLanguage: e.target.value })}>
          {LANGS.map((l) => (
            <option key={l} value={l}>
              {l === 'match' ? "Match the interviewer's language" : l}
            </option>
          ))}
        </select>
      </Field>
      <div className="hotkeys">
        <div className="label">Keyboard shortcuts · work from any app</div>
        {HOTKEYS.map((h) => (
          <div key={h.id} className="hotkey-row">
            <span className="kbd">
              <Kbd k={h.cap} />
            </span>
            <span>{h.desc}</span>
          </div>
        ))}
      </div>
    </div>
  )
}

// ---------------------------------------------------------------- speech

const MODELS = [
  ['large-v3-turbo', 'large-v3-turbo · best, ~1.6 GB, GPU'],
  ['medium', 'medium · good, ~1.5 GB'],
  ['small', 'small · fast, CPU friendly'],
  ['base', 'base · fastest, rough'],
]
const STT_LANGS = [
  ['auto', 'Detect automatically'],
  ['en', 'English'],
  ['tl', 'Filipino / Tagalog'],
  ['es', 'Spanish'],
  ['pt', 'Portuguese'],
  ['fr', 'French'],
  ['de', 'German'],
  ['ja', 'Japanese'],
  ['hi', 'Hindi'],
]

function Speech({ p, set }: { p: Payload; set: (s: Partial<Settings>) => void }) {
  return (
    <div className="stack">
      {!p.sttInstalled ? (
        <Status level="error">Speech recognition is not installed. Run npm run setup:stt in the project folder.</Status>
      ) : (
        <Status level={p.sttReady ? 'ok' : 'warn'}>
          {p.sttReady ? 'Speech recognition is ready. Audio never leaves this computer.' : 'Speech recognition is starting. This takes a few seconds.'}
        </Status>
      )}
      <Field label="Speech model" hint="Bigger models understand speech better but need more memory. Keep the first one on this PC. Changing it restarts speech recognition.">
        <select value={p.settings.whisperModel} onChange={(e) => set({ whisperModel: e.target.value })}>
          {MODELS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Spoken language">
        <select value={p.settings.language} onChange={(e) => set({ language: e.target.value })}>
          {STT_LANGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <p className="lead">
        The interviewer is captured from system audio, and you from the default microphone. Wear headphones, otherwise your mic also picks up the interviewer.
      </p>
    </div>
  )
}

// ---------------------------------------------------------------- claude

const CLAUDE_MODELS = [
  ['sonnet', 'Sonnet · fast, recommended'],
  ['haiku', 'Haiku · fastest'],
  ['opus', 'Opus · strongest, slower'],
]

function Claude({ p, set }: { p: Payload; set: (s: Partial<Settings>) => void }) {
  const [test, setTest] = useState<{ ok: boolean; text: string; ms: number } | null>(null)
  const [busy, setBusy] = useState(false)
  return (
    <div className="stack">
      {p.claudePath ? (
        <Status level="ok">Claude Code is installed. Answers use your Claude Pro plan, not paid API credits.</Status>
      ) : (
        <Status level="error">Claude Code not found. Install it, run claude once in a terminal and sign in with your Pro plan.</Status>
      )}
      {p.apiKeyWarning && (
        <Status level="warn">ANTHROPIC_API_KEY is set on this machine. The app removes it for its Claude calls, so your Pro subscription is used, not API billing.</Status>
      )}
      <Field label="Model">
        <select value={p.settings.claudeModel} onChange={(e) => set({ claudeModel: e.target.value })}>
          {CLAUDE_MODELS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </Field>
      <Field label="Claude Code location (optional)" hint={p.claudePath ? `Found automatically: ${p.claudePath}` : 'Only needed if it is not found automatically.'}>
        <input value={p.settings.claudePath} onChange={(e) => set({ claudePath: e.target.value })} placeholder="Leave empty to find it automatically" />
      </Field>
      <div className="row">
        <button
          className="btn"
          disabled={busy}
          onClick={async () => {
            setBusy(true)
            setTest(null)
            setTest(await api.invoke('claude:test'))
            setBusy(false)
          }}
        >
          Test connection
        </button>
        {busy && (
          <span className="dots">
            <i />
            <i />
            <i />
          </span>
        )}
        {test && (
          <span className={`inline-msg ${test.ok ? 'ok' : 'bad'}`}>
            {test.ok ? `Connected in ${(test.ms / 1000).toFixed(1)} s` : test.text}
          </span>
        )}
      </div>
      <p className="lead">Claude stays ready in the background, so answers start in about a second. It can't run tools or touch your files.</p>
    </div>
  )
}

// ---------------------------------------------------------------- phone panel

interface PhoneInfo {
  running: boolean
  url: string
  qr: string
  clients: number
}

function Phone() {
  const [info, setInfo] = useState<PhoneInfo | null>(null)
  const [copied, setCopied] = useState(false)
  useEffect(() => {
    const load = () => api.invoke('companion:info').then(setInfo)
    load()
    const t = setInterval(load, 3000) // device count
    return () => clearInterval(t)
  }, [])
  if (!info) return null
  return (
    <div className="stack">
      <p className="lead">
        Mirror the current question and answer on your phone, for phone-screen interviews or a second screen. Read-only, over your own Wi-Fi only. Nothing goes through
        the internet.
      </p>
      <Field label="Serve on this network">
        <div className="row">
          <button className={`switch ${info.running ? 'on' : ''}`} onClick={async () => setInfo(await api.invoke('companion:set', !info.running))} role="switch" aria-checked={info.running}>
            <i />
          </button>
          <span className="meta">{info.running ? `On · ${info.clients} ${info.clients === 1 ? 'device' : 'devices'} connected` : 'Off'}</span>
        </div>
      </Field>
      {info.running && (
        <>
          <div className="phone-qr">
            <img src={info.qr} width={160} height={160} alt="QR code with the phone link" />
            <div className="stack">
              <p className="lead">Scan with your phone camera, or open the link. The phone must be on the same Wi-Fi.</p>
              <code className="phone-url">{info.url}</code>
              <div className="row">
                <button
                  className="btn"
                  onClick={() => {
                    api.invoke('clipboard:write', info.url)
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                  }}
                >
                  {copied ? 'Copied' : 'Copy link'}
                </button>
                <button className="btn" onClick={async () => setInfo(await api.invoke('companion:reset'))}>
                  New link
                </button>
              </div>
            </div>
          </div>
          <Status level="warn">The link holds a secret key. Anyone on your Wi-Fi with it can read your answers, so don't share it. New link disconnects every device.</Status>
          <p className="lead">The first time, Windows may ask whether to allow Interview Copilot on private networks. Allow it, or the phone cannot connect.</p>
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- stealth

function Stealth() {
  return (
    <div className="stack">
      <p className="lead">
        When you share your screen in Zoom, Meet, Teams, Discord or OBS, the overlay and the app's windows are left out of the shared picture. You still see them. The
        overlay also never steals your typing focus.
      </p>
      <p className="lead">The test checks this on your computer in a few seconds: it captures your screen the way a share does and looks for the overlay.</p>
      <div className="row">
        <button className="btn btn-primary" onClick={() => api.invoke('stealth:run')}>
          Run stealth test
        </button>
      </div>
      <Status level="muted">
        Before a real interview, share your whole screen in a test meeting and check from your phone that the overlay doesn't appear. A phone camera pointed at your
        screen can still see it.
      </Status>
    </div>
  )
}
