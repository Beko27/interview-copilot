import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, motion } from 'framer-motion'
import type { Debrief } from '../../../shared/debrief'
import { api } from '../api'
import { startCapture, stopCapture } from '../audio'
import '../tokens.css'
import '../settings/settings.css'
import '../overlay/overlay.css'
import './practice.css'

type Phase = 'idle' | 'asking' | 'answering' | 'debriefing' | 'done'
interface PState {
  active: boolean
  phase: Phase
  qn: number
  question: string
  answer: string[]
  debrief: Debrief | null
  focus: string
  goalName: string
  error: string
}
interface Past {
  id: string
  kind: 'live' | 'practice'
  startedAt: number
  goalName: string
  debrief: Debrief
}
interface Payload {
  state: PState
  sessions: Past[]
  goalName: string
  focus: string
}

const enter = { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 4 }, transition: { duration: 0.18, ease: [0.2, 0, 0, 1] as const } }
const fmtDate = (t: number) =>
  new Date(t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

function App() {
  const [p, setP] = useState<Payload | null>(null)
  const [view, setView] = useState<string>('current')
  const [readAloud, setReadAloud] = useState(true)
  const [mic, setMic] = useState('')
  const phaseRef = useRef<Phase>('idle')

  const refresh = () => api.invoke('practice:get').then(setP)
  useEffect(() => {
    refresh()
    const off = api.on('practice:state', (state: PState) => setP((old) => (old ? { ...old, state } : old)))
    return () => {
      off()
      stopCapture()
    }
  }, [])

  const s = p?.state
  // Phase transitions: read the finished question aloud; stop the mic once the session ends.
  useEffect(() => {
    if (!s) return
    const prev = phaseRef.current
    phaseRef.current = s.phase
    if (prev === 'asking' && s.phase === 'answering' && readAloud && s.question) {
      speechSynthesis.cancel()
      speechSynthesis.speak(new SpeechSynthesisUtterance(s.question))
    }
    if (s.phase === 'done' && prev !== 'done') {
      stopCapture()
      refresh()
    }
  }, [s?.phase])

  const start = async () => {
    setView('current')
    await api.invoke('practice:start')
    const r = await startCapture({ system: false, acceptWhen: () => !speechSynthesis.speaking })
    setMic(r.ok && r.mic ? '' : `Microphone unavailable${r.error ? `: ${r.error}` : ''}. Answers will not be transcribed.`)
  }
  const next = () => {
    speechSynthesis.cancel()
    api.invoke('practice:next')
  }

  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Enter' && s?.phase === 'answering') next()
    }
    window.addEventListener('keydown', key)
    return () => window.removeEventListener('keydown', key)
  }, [s?.phase])

  if (!p || !s) return null
  const past = p.sessions.find((x) => x.id === view)

  return (
    <div className="win">
      <header className="win-top">
        <h1>Practice</h1>
      </header>
      <div className="win-main">
        <nav className="side scroll">
          <div className="side-group">
            <div className="label side-label">Session</div>
            <button className={`side-item ${view === 'current' ? 'active' : ''}`} onClick={() => setView('current')}>
              Practice interview
            </button>
          </div>
          <div className="side-group">
            <div className="label side-label">Debriefs</div>
            {p.sessions.length === 0 && <div className="side-empty">None yet</div>}
            {p.sessions.map((x) => (
              <button key={x.id} className={`side-item side-item-2 ${view === x.id ? 'active' : ''}`} onClick={() => setView(x.id)}>
                <span>{x.kind === 'live' ? 'Live interview' : 'Practice'}</span>
                <span className="date">{fmtDate(x.startedAt)}</span>
              </button>
            ))}
          </div>
        </nav>

        <main className="content scroll">
          <AnimatePresence mode="wait">
            {past ? (
              <motion.div key={past.id} className="stack" {...enter}>
                <p className="meta">
                  {past.kind === 'live' ? 'Live interview' : 'Practice'} · {fmtDate(past.startedAt)}
                  {past.goalName ? ` · ${past.goalName}` : ''}
                </p>
                <DebriefView d={past.debrief} />
              </motion.div>
            ) : s.phase === 'idle' ? (
              <motion.div key="idle" className="stack" {...enter}>
                <p className="lead">
                  Claude plays the interviewer{p.goalName ? ` for ${p.goalName}` : ''}. Answer out loud; your microphone is transcribed on this machine. Press Enter or
                  Next question when you finish an answer.
                </p>
                {p.focus && (
                  <div className="focus">
                    <div className="label">Focus from your last debrief</div>
                    <p>{p.focus}</p>
                  </div>
                )}
                <div className="row">
                  <button className="btn btn-primary" onClick={start}>
                    Start practice
                  </button>
                  <button className={`switch ${readAloud ? 'on' : ''}`} onClick={() => setReadAloud(!readAloud)} role="switch" aria-checked={readAloud}>
                    <i />
                  </button>
                  <span className="meta">Read questions aloud</span>
                </div>
                {s.error && <div className="inline-msg bad">{s.error}</div>}
              </motion.div>
            ) : s.phase === 'asking' || s.phase === 'answering' ? (
              <motion.div key="live" className="stack" {...enter}>
                <article className="card">
                  <div className="label q-label">Question {s.qn}</div>
                  <p className="q-text">
                    {s.question || (
                      <span className="dots">
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                    {s.phase === 'asking' && s.question && <span className="caret" />}
                  </p>
                </article>

                <div className="answer-block">
                  <div className="row">
                    <span className="pill">
                      <span className="dot dot-listening" style={{ background: 'var(--status-live)' }} />
                      Your answer
                    </span>
                  </div>
                  {s.answer.length ? (
                    <p className="answer-text">{s.answer.join(' ')}</p>
                  ) : (
                    <p className="meta">Speak your answer. It appears here as it is transcribed.</p>
                  )}
                  {mic && <div className="inline-msg bad">{mic}</div>}
                </div>

                <div className="row actions">
                  <button className="btn btn-primary" disabled={s.phase !== 'answering'} onClick={next}>
                    Next question
                  </button>
                  <button className="btn" onClick={() => api.invoke('practice:end')}>
                    End and debrief
                  </button>
                  {s.error && <span className="inline-msg bad">{s.error}</span>}
                </div>
              </motion.div>
            ) : (
              <motion.div key="debrief" className="stack" {...enter}>
                {s.debrief ? <DebriefView d={s.debrief} /> : null}
                {s.phase === 'debriefing' && (
                  <span className="dots">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
                {s.phase === 'done' && (
                  <div className="row actions">
                    <button className="btn btn-primary" onClick={start}>
                      Start another
                    </button>
                    <span className="meta">Saved. The next step steers your next practice.</span>
                  </div>
                )}
                {s.error && <div className="inline-msg bad">{s.error}</div>}
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}

function DebriefView({ d }: { d: Debrief }) {
  return (
    <div className="debrief">
      {d.next && (
        <section className="card">
          <div className="label">Next step</div>
          <p className="next">{d.next}</p>
        </section>
      )}
      {d.worked.length > 0 && (
        <section>
          <div className="label">What worked</div>
          <Bullets items={d.worked} />
        </section>
      )}
      {d.stoodOut.length > 0 && (
        <section>
          <div className="label">What stood out</div>
          <Bullets items={d.stoodOut} />
        </section>
      )}
    </div>
  )
}

function Bullets({ items }: { items: string[] }) {
  return (
    <ul className="dbullets">
      {items.map((t, i) => (
        <li key={i}>
          <span className="sq sq-13" />
          <span>{t}</span>
        </li>
      ))}
    </ul>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
