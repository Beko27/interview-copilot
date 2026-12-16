import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, motion } from 'framer-motion'
import type { Debrief } from '../../../shared/debrief'
import { parseAnswer } from '../../../shared/answer'
import type { Answer, Turn } from '../../../shared/types'
import { api } from '../api'
import { Bullets, DebriefView, fmtDate } from '../DebriefView'
import '../tokens.css'
import '../settings/settings.css'
import '../overlay/overlay.css'
import '../practice/practice.css'
import './history.css'

interface Summary {
  id: string
  kind: 'live' | 'practice'
  startedAt: number
  goalName: string
  turns: number
  answers: number
  hasDebrief: boolean
}
interface Session {
  id: string
  kind: 'live' | 'practice'
  startedAt: number
  goalName: string
  turns: Turn[]
  answers: Answer[]
  debrief: Debrief | null
}

const enter = { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 4 }, transition: { duration: 0.18, ease: [0.2, 0, 0, 1] as const } }
const time = (t: number) => new Date(t).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit', second: '2-digit' })

function App() {
  const [list, setList] = useState<Summary[] | null>(null)
  const [sel, setSel] = useState<Session | null>(null)
  const [confirm, setConfirm] = useState(false)

  const load = async (pick?: string) => {
    const l: Summary[] = await api.invoke('history:list')
    setList(l)
    const id = pick ?? l[0]?.id
    setSel(id ? await api.invoke('history:get', id) : null)
  }
  useEffect(() => {
    load()
  }, [])
  useEffect(() => setConfirm(false), [sel?.id])

  if (!list) return null

  const remove = async () => {
    if (!sel) return
    if (!confirm) {
      setConfirm(true)
      setTimeout(() => setConfirm(false), 3000)
      return
    }
    await api.invoke('history:delete', sel.id)
    await load()
  }

  // Answers slot into the transcript by start time; older records without one go last.
  const timeline = sel
    ? [
        ...sel.turns.map((turn) => ({ t: turn.t, turn, ans: null as Answer | null })),
        ...sel.answers.map((ans) => ({ t: ans.t ?? Number.MAX_SAFE_INTEGER, turn: null as Turn | null, ans })),
      ].sort((a, b) => a.t - b.t)
    : []

  return (
    <div className="win">
      <header className="win-top">
        <h1>History</h1>
      </header>
      <div className="win-main">
        <nav className="side scroll">
          <div className="side-group">
            <div className="label side-label">Sessions</div>
            {list.length === 0 && <div className="side-empty">None yet</div>}
            {list.map((s) => (
              <button key={s.id} className={`side-item side-item-2 ${sel?.id === s.id ? 'active' : ''}`} onClick={() => load(s.id)}>
                <span>{s.kind === 'live' ? 'Live interview' : 'Practice'}</span>
                <span className="date">{fmtDate(s.startedAt)}</span>
              </button>
            ))}
          </div>
        </nav>

        <main className="content scroll">
          <AnimatePresence mode="wait">
            {!sel ? (
              <motion.div key="empty" className="stack" {...enter}>
                <p className="lead">
                  Each live interview and practice interview is saved here with its transcript, the suggested answers and a debrief. Everything stays on this
                  computer.
                </p>
                <div className="row">
                  <button className="btn btn-primary" onClick={() => api.invoke('practice:open')}>
                    Start a practice interview
                  </button>
                </div>
              </motion.div>
            ) : (
              <motion.div key={sel.id} className="stack" {...enter}>
                <div className="row hist-head">
                  <span className="meta">
                    {sel.kind === 'live' ? 'Live interview' : 'Practice'} · {fmtDate(sel.startedAt)}
                    {sel.goalName ? ` · ${sel.goalName}` : ''} · {sel.turns.length} turns · {sel.answers.length} answers
                  </span>
                  <button className="btn btn-danger" onClick={remove}>
                    {confirm ? 'Click again to delete' : 'Delete'}
                  </button>
                </div>

                {sel.debrief && <DebriefView d={sel.debrief} />}

                <section className="timeline">
                  <div className="label">Transcript</div>
                  {timeline.map((x, i) =>
                    x.turn ? (
                      <div key={i} className={`turn turn-${x.turn.speaker}`}>
                        <div className="turn-meta">
                          <span className="label">{x.turn.speaker === 'me' ? 'Me' : 'Interviewer'}</span>
                          <span className="date">{time(x.turn.t)}</span>
                        </div>
                        <p>{x.turn.text}</p>
                      </div>
                    ) : (
                      <AnswerItem key={i} a={x.ans!} />
                    )
                  )}
                </section>
              </motion.div>
            )}
          </AnimatePresence>
        </main>
      </div>
    </div>
  )
}

function AnswerItem({ a }: { a: Answer }) {
  const p = parseAnswer(a.text)
  return (
    <article className="card hist-answer">
      <div className="turn-meta">
        <span className="label">Suggested answer · {a.shape}</span>
        {a.t && <span className="date">{time(a.t)}</span>}
      </div>
      <p className="meta">{a.question}</p>
      {p.points.length > 0 && <Bullets items={p.points} />}
      {p.full && <p className="hist-full">{p.full}</p>}
      {p.code && (
        <pre className="hist-code">
          <code>{p.code.code}</code>
        </pre>
      )}
      {a.error && <p className="inline-msg bad">{a.error}</p>}
    </article>
  )
}

createRoot(document.getElementById('root')!).render(<App />)
