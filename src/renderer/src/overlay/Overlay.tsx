import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { EyeOff, GripHorizontal, Keyboard, ScanText, Settings2 } from 'lucide-react'
import type { OverlayState, Status } from '../../../shared/types'
import { parseAnswer } from '../../../shared/answer'
import { HOTKEYS } from '../../../shared/hotkeys'
import { api, mod } from '../api'
import { Kbd } from '../Kbd'
import { CodeSidebar } from './CodeSidebar'
import { StreamText } from './StreamText'

const ease = [0.2, 0, 0, 1] as const
const enter = { initial: { opacity: 0, y: 4 }, animate: { opacity: 1, y: 0 }, exit: { opacity: 0, y: 4 }, transition: { duration: 0.18, ease } }

const DOT: Record<Status, string> = {
  listening: 'var(--status-live)',
  thinking: 'var(--status-thinking)',
  answering: 'var(--accent)',
  idle: 'var(--text-disabled)',
}

function StatusPill({ status }: { status: Status }) {
  return (
    <button className="pill" onClick={() => api.invoke('overlay:listen')} title={`Click or press ${mod}1 to ${status === 'idle' ? 'start' : 'stop'} listening`}>
      <motion.span className={`dot dot-${status}`} animate={{ backgroundColor: DOT[status] }} transition={{ duration: 0.2 }} />
      {status === 'idle' ? 'not listening' : status}
    </button>
  )
}

export function Overlay() {
  const [s, setS] = useState<OverlayState | null>(null)
  const [expanded, setExpanded] = useState(false)
  const [closedCodeFor, setClosedCodeFor] = useState(0)
  const [copied, setCopied] = useState(false)
  const [keys, setKeys] = useState(false)

  useEffect(() => {
    api.invoke('state:get').then(setS)
    const offKeys = api.on('overlay:keys', () => setKeys((v) => !v))
    const offState = api.on('state', setS)
    return () => {
      offKeys()
      offState()
    }
  }, [])

  // A new answer takes the space back from the shortcut list.
  useEffect(() => setKeys(false), [s?.answer?.id])

  const answerId = s?.answer?.id ?? 0
  useEffect(() => setExpanded(false), [answerId])

  const parsed = s?.answer ? parseAnswer(s.answer.text) : null
  const showCode = Boolean(parsed?.code) && closedCodeFor !== answerId
  useEffect(() => {
    api.invoke('overlay:sidebar', showCode)
  }, [showCode])

  if (!s) return null
  const a = s.answer
  const streaming = Boolean(a && !a.done)
  const codeMode = a?.shape === 'code'
  const points = codeMode && parsed ? parsed.points.slice(0, 1) : (parsed?.points ?? [])

  const copy = () => {
    if (!parsed) return
    api.invoke('clipboard:write', [points.map((p) => `- ${p}`).join('\n'), parsed.full].filter(Boolean).join('\n\n'))
    setCopied(true)
    setTimeout(() => setCopied(false), 1200)
  }

  return (
    <div className="root" style={{ '--rest-opacity': s.opacity } as CSSProperties}>
      <section className="panel">
        <header
          className="topbar"
          title="Drag to move"
          onPointerDown={(e) => {
            if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return
            e.currentTarget.setPointerCapture(e.pointerId)
            api.invoke('overlay:drag', true)
          }}
          onPointerUp={() => api.invoke('overlay:drag', false)}
          onLostPointerCapture={() => api.invoke('overlay:drag', false)}
        >
          <GripHorizontal size={16} strokeWidth={1.5} className="grip" />
          <StatusPill status={s.status} />
          <div className="topbar-right">
            <button className="icon-btn" onClick={() => api.invoke('solve:screen')} title={`Solve screen (${mod}2), region (${mod}3)`}>
              <ScanText size={16} strokeWidth={1.5} />
            </button>
            <button className={`icon-btn ${keys ? 'active' : ''}`} onClick={() => setKeys((v) => !v)} title={`Keyboard shortcuts (${mod}/)`}>
              <Keyboard size={16} strokeWidth={1.5} />
            </button>
            <button className="icon-btn" onClick={() => api.invoke('open:settings')} title="Settings">
              <Settings2 size={16} strokeWidth={1.5} />
            </button>
            <button className="icon-btn" onClick={() => api.invoke('overlay:hide')} title={`Hide (${mod}H)`}>
              <EyeOff size={16} strokeWidth={1.5} />
            </button>
          </div>
        </header>

        {s.notice && <div className={`notice ${s.noticeLevel === 'error' ? 'notice-error' : ''}`}>{s.notice}</div>}

        {s.question && <div className="qstrip">{s.question}</div>}

        <div className="body scroll">
          <AnimatePresence mode="wait">
            {keys ? (
              <motion.div key="keys" className="keys" {...enter}>
                <div className="label">Keyboard shortcuts · work from any app</div>
                {HOTKEYS.map((h) => (
                  <div key={h.id} className="keys-row">
                    <Kbd k={h.cap} />
                    <span>{h.desc}</span>
                  </div>
                ))}
              </motion.div>
            ) : !a ? (
              <motion.div key="empty" className="empty" {...enter}>
                <div>{s.listening ? 'Waiting for a question' : 'Press the keys below to start listening'}</div>
                <div className="empty-keys">
                  {HOTKEYS.filter((h) => h.top || h.id === 'keys').map((h) => (
                    <div key={h.id} className="keys-row">
                      <Kbd k={h.cap} />
                      <span>{h.id === 'keys' ? 'All shortcuts' : h.desc}</span>
                    </div>
                  ))}
                </div>
                <div className="empty-sub">{s.goalName ? `Goal: ${s.goalName}` : 'No goal selected. Add your resume in settings.'}</div>
              </motion.div>
            ) : (
              <motion.article key={a.id} className="card" {...enter}>
                {!a.text && !a.error ? (
                  <span className="dots" aria-label="Thinking">
                    <i />
                    <i />
                    <i />
                  </span>
                ) : (
                  <ul className="points">
                    {points.map((p, i) => (
                      <li key={i}>
                        <span className="sq" />
                        <span>
                          <StreamText text={p} />
                          {streaming && !parsed?.pointsDone && i === points.length - 1 && <span className="caret" />}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}

                {a.error && <div className="err">{a.error}</div>}

                {parsed?.pointsDone && (parsed.full || streaming) && (
                  <>
                    <button className="full-toggle" onClick={() => setExpanded((v) => !v)}>
                      {expanded ? 'Hide full answer' : 'Show full answer'}
                      {streaming && !expanded && <span className="caret" />}
                    </button>
                    <AnimatePresence>
                      {expanded && (
                        <motion.div className="full" {...enter}>
                          <StreamText text={parsed.full} />
                          {streaming && <span className="caret" />}
                        </motion.div>
                      )}
                    </AnimatePresence>
                  </>
                )}

                {a.done && !a.error && (
                  <div className="card-actions">
                    <button className="text-btn" onClick={copy}>
                      {copied ? 'Copied' : 'Copy'}
                    </button>
                    <button className="text-btn" onClick={() => api.invoke('answer:regenerate')}>
                      Regenerate
                    </button>
                  </div>
                )}
              </motion.article>
            )}
          </AnimatePresence>
        </div>

        <footer className="footer">
          <span className="hints">
            <Kbd />
            {HOTKEYS.filter((h) => h.top).map((h) => (
              <span key={h.id} className="hint">
                <kbd>{h.cap}</kbd>
                {h.short}
              </span>
            ))}
          </span>
          <span className="chip">{a?.shape ?? s.shape}</span>
        </footer>
        <ResizeHandle />
      </section>

      <AnimatePresence>
        {showCode && parsed?.code && (
          <CodeSidebar code={parsed.code.code} lang={parsed.code.lang} onClose={() => setClosedCodeFor(answerId)} onCopy={(t) => api.invoke('clipboard:write', t)} />
        )}
      </AnimatePresence>
    </div>
  )
}

function ResizeHandle() {
  const start = useRef<{ y: number; h: number } | null>(null)
  return (
    <div
      className="resize"
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { y: e.screenY, h: window.innerHeight }
      }}
      onPointerMove={(e) => {
        if (start.current) api.invoke('overlay:height', start.current.h + e.screenY - start.current.y)
      }}
      onPointerUp={() => (start.current = null)}
    />
  )
}
