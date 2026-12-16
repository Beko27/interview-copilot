import { useEffect, useState, type ReactNode } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { Plus, X } from 'lucide-react'
import { LENGTHS, SHAPES, type Goal, type Settings } from '../../../shared/types'
import { api, mod } from '../api'

interface Payload {
  settings: Settings
  goals: Goal[]
  claudePath: string | null
  apiKeyWarning: boolean
  sttReady: boolean
  sttInstalled: boolean
}

type Page = 'goals' | 'answers' | 'phone' | 'speech' | 'claude' | 'stealth'

const NAV: { section: string; items: [Page, string][] }[] = [
  { section: 'Workspace', items: [['goals', 'Goals']] },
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
  goals: 'Goals',
  answers: 'Answer style',
  phone: 'Phone panel',
  speech: 'Speech',
  claude: 'Claude Code',
  stealth: 'Stealth',
}

export function SettingsApp() {
  const [p, setP] = useState<Payload | null>(null)
  const [page, setPage] = useState<Page>('goals')

  useEffect(() => {
    api.invoke('settings:get').then(setP)
  }, [])

  if (!p) return null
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
                  <button className="side-item" onClick={() => api.invoke('practice:open')}>
                    Practice and debriefs
                  </button>
                  <button className="side-item" onClick={() => api.invoke('history:open')}>
                    History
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

  if (edit) {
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

        <Field label="Job description">
          <textarea rows={8} value={edit.jd} onChange={(e) => up({ jd: e.target.value })} placeholder="Paste the job post" />
        </Field>

        <Field label="Prep materials" hint="Notes, project summaries, STAR stories. The most relevant parts are sent with each question.">
          <div className="list">
            {edit.materials.map((m, i) => (
              <div key={i} className="list-row">
                <span>{m.name}</span>
                <span className="meta">{m.text.length.toLocaleString()} chars</span>
                <button className="icon-btn" onClick={() => up({ materials: edit.materials.filter((_, j) => j !== i) })} title="Remove">
                  <X size={16} strokeWidth={1.5} />
                </button>
              </div>
            ))}
          </div>
          <textarea rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Paste a note or STAR story" />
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
          {p.goals.some((g) => g.id === edit.id) && (
            <button
              className="btn btn-danger"
              onClick={async () => {
                setP(await api.invoke('goal:delete', edit.id))
                setEdit(null)
              }}
            >
              Delete
            </button>
          )}
          {msg && <span className="inline-msg">{msg}</span>}
        </div>
      </div>
    )
  }

  return (
    <div className="stack">
      <p className="lead">A goal bundles your resume, the job description and prep notes. The active goal grounds every answer.</p>
      <div className="table">
        {p.goals.map((g) => (
          <div key={g.id} className="table-row" onClick={() => setEdit(structuredClone(g))}>
            <span className="table-main">{g.name}</span>
            <span className="meta">{[g.role, g.company].filter(Boolean).join(' · ')}</span>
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

const LANGS = ['match', 'English', 'Filipino', 'Spanish', 'Portuguese', 'French', 'German', 'Japanese', 'Hindi']

function Answers({ s, set }: { s: Settings; set: (p: Partial<Settings>) => void }) {
  return (
    <div className="stack">
      <Field label="Answer shape" hint={`Coding questions always use Code. ${mod}S cycles shapes during a call.`}>
        <Segmented value={s.shape} options={SHAPES} onChange={(shape) => set({ shape })} />
      </Field>
      <Field label="Answer length">
        <Segmented value={s.length} options={LENGTHS} onChange={(length) => set({ length })} />
      </Field>
      <Field label="Answer automatically" hint={`When off, press ${mod}↵ to answer the last question.`}>
        <div className="row">
          <button className={`switch ${s.autoAnswer ? 'on' : ''}`} onClick={() => set({ autoAnswer: !s.autoAnswer })} role="switch" aria-checked={s.autoAnswer}>
            <i />
          </button>
          <span className="meta">{s.autoAnswer ? 'On: answers start when a question is detected' : 'Off'}</span>
        </div>
      </Field>
      <Field label="Read the screen on coding questions" hint="When a spoken question is about code, the screen is read with Windows OCR and a visible problem is included. Adds about a second.">
        <div className="row">
          <button className={`switch ${s.autoCapture ? 'on' : ''}`} onClick={() => set({ autoCapture: !s.autoCapture })} role="switch" aria-checked={s.autoCapture}>
            <i />
          </button>
          <span className="meta">{s.autoCapture ? 'On' : 'Off'}</span>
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
        <div className="label">Hotkeys</div>
        {[
          ['1', 'Start / stop listening'],
          ['↵', 'Answer the last question now'],
          ['2', 'Solve the coding problem on screen'],
          ['3', 'Solve a selected region of the screen'],
          ['N', 'What to say next'],
          ['S', 'Cycle answer shape'],
          ['H', 'Hide / show overlay (panic)'],
        ].map(([k, d]) => (
          <div key={k} className="hotkey-row">
            <span className="kbd">
              {mod}
              {k}
            </span>
            <span>{d}</span>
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
        <Status level="error">Local Whisper is not installed. Run npm run setup:stt in the project folder.</Status>
      ) : (
        <Status level={p.sttReady ? 'ok' : 'warn'}>{p.sttReady ? 'Local Whisper running. Audio never leaves this machine.' : 'Loading the speech model'}</Status>
      )}
      <Field label="Whisper model" hint="Changing the model restarts the speech engine. First use downloads the model.">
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
      {p.claudePath ? <Status level="ok">Found Claude Code at {p.claudePath}</Status> : <Status level="error">Claude Code not found. Install it, run claude once and sign in with your Pro plan.</Status>}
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
      <Field label="Custom claude path" hint="Leave empty to find it automatically.">
        <input value={p.settings.claudePath} onChange={(e) => set({ claudePath: e.target.value })} placeholder="C:\path\to\claude.exe" />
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
      <p className="lead">During a call one Claude Code process stays warm, so answers start in about a second. It runs with tools off and your own hooks, plugins and CLAUDE.md skipped.</p>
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
        The overlay and this window are excluded from screen capture at the OS level (Windows display affinity), so Zoom, Meet, Teams, Discord and OBS do not see
        them. The overlay never takes keyboard focus.
      </p>
      <p className="lead">The test puts a checkerboard behind the overlay, captures the screen the way a share does, and checks whether the overlay shows up.</p>
      <div className="row">
        <button className="btn btn-primary" onClick={() => api.invoke('stealth:run')}>
          Run stealth test
        </button>
      </div>
      <p className="lead">Before a real interview, also share your screen in a test meeting and confirm the overlay is missing from the shared view.</p>
    </div>
  )
}
