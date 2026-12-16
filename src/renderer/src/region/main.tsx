import { useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { api } from '../api'
import '../tokens.css'
import './region.css'

interface Rect {
  x: number
  y: number
  width: number
  height: number
}

function Region() {
  const [img, setImg] = useState('')
  const [rect, setRect] = useState<Rect | null>(null)
  const start = useRef<{ x: number; y: number } | null>(null)

  useEffect(() => {
    const off = api.on('region:image', setImg)
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && api.invoke('region:done', null)
    window.addEventListener('keydown', esc)
    return () => {
      off()
      window.removeEventListener('keydown', esc)
    }
  }, [])

  return (
    <div
      className="region"
      style={{ backgroundImage: img ? `url(${img})` : undefined }}
      onPointerDown={(e) => {
        e.currentTarget.setPointerCapture(e.pointerId)
        start.current = { x: e.clientX, y: e.clientY }
        setRect({ x: e.clientX, y: e.clientY, width: 0, height: 0 })
      }}
      onPointerMove={(e) => {
        const s = start.current
        if (!s) return
        setRect({ x: Math.min(s.x, e.clientX), y: Math.min(s.y, e.clientY), width: Math.abs(e.clientX - s.x), height: Math.abs(e.clientY - s.y) })
      }}
      onPointerUp={() => {
        start.current = null
        api.invoke('region:done', rect)
      }}
    >
      {rect ? <div className="sel" style={{ left: rect.x, top: rect.y, width: rect.width, height: rect.height }} /> : <div className="dim" />}
      <div className="hint">Drag around the problem · Esc to cancel</div>
    </div>
  )
}

createRoot(document.getElementById('root')!).render(<Region />)
