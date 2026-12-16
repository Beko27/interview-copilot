import { useEffect, useState } from 'react'
import { createRoot } from 'react-dom/client'
import '../tokens.css'
import '../settings/settings.css'
import './stealth.css'
import { api } from '../api'

interface Result {
  excluded: boolean
  inconclusive: boolean
  std: number
  preview: string
  rect: { x: number; y: number; width: number; height: number }
}

const K = 472 / 960 // preview arrives 960px wide, shown 472px wide

function Stealth() {
  const [r, setR] = useState<Result | null>(null)

  useEffect(() => {
    const off = api.on('stealth:result', setR)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && api.invoke('stealth:close')
    window.addEventListener('keydown', esc)
    return () => {
      off()
      window.removeEventListener('keydown', esc)
    }
  }, [])

  return (
    <div className="checker">
      <section className="report">
        <h1>Stealth test</h1>
        {!r ? (
          <div className="status">Capturing the screen the way a screen share does</div>
        ) : r.inconclusive ? (
          <div className="status status-warn">Inconclusive: the test pattern was covered. Close other always-on-top windows and run again.</div>
        ) : r.excluded ? (
          <div className="status status-ok">Overlay excluded from capture</div>
        ) : (
          <div className="status status-error">Overlay visible to capture. Do not use it on a shared screen.</div>
        )}
        {r && (
          <>
            <p className="lead">
              What a screen share sees. The outlined area is where the overlay sits on your screen; it should show only checkerboard.
            </p>
            <div className="shot">
              <img src={r.preview} alt="Captured screen" />
              <span className="mark" style={{ left: r.rect.x * K, top: r.rect.y * K, width: r.rect.width * K, height: r.rect.height * K }} />
            </div>
            <p className="meta mono">contrast in overlay area: {r.std} (above 60 means see-through)</p>
          </>
        )}
        <p className="lead">Also confirm with a real tool: start a test meeting in Zoom, Meet or Teams, share this screen, and check the shared view.</p>
        <div className="row">
          <button className="btn" onClick={() => (setR(null), api.invoke('stealth:run'))}>
            Run again
          </button>
          <button className="btn" onClick={() => api.invoke('stealth:close')}>
            Close
          </button>
        </div>
      </section>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Stealth />)
