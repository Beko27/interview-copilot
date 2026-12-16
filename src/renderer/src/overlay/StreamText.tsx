import { useRef } from 'react'

/**
 * Renders streamed text as appended spans. Only the newest span mounts, so only it fades in (120 ms);
 * earlier text is never re-rendered or re-animated.
 */
export function StreamText({ text }: { text: string }) {
  const r = useRef({ s: '', chunks: [] as string[] }).current
  if (text !== r.s) {
    r.chunks = text.startsWith(r.s) ? [...r.chunks, text.slice(r.s.length)] : [text]
    r.s = text
  }
  return (
    <>
      {r.chunks.map((c, i) => (
        <span key={i} className="tok">
          {c}
        </span>
      ))}
    </>
  )
}
