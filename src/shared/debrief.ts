// Debrief format asked of Claude, and its parser. Kept as plain labelled sections so a partial stream still parses.

export const DEBRIEF_FORMAT = `Format, exactly, with nothing before it:
WHAT WORKED
- up to 3 short bullets
NEXT STEP
One concrete thing to practise before the next interview, in one or two sentences.
STOOD OUT
- up to 2 short bullets: moments the interviewer will remember, good or bad
Plain text only. No markdown besides "- ".`

export interface Debrief {
  worked: string[]
  next: string
  stoodOut: string[]
}

export function parseDebrief(text: string): Debrief {
  const section = (name: string) => {
    const m = new RegExp(`^\\s*${name}\\s*:?\\s*$`, 'im').exec(text)
    if (!m) return ''
    const rest = text.slice(m.index + m[0].length)
    const end = /^\s*(WHAT WORKED|NEXT STEP|STOOD OUT)\s*:?\s*$/im.exec(rest)
    return (end ? rest.slice(0, end.index) : rest).trim()
  }
  const bullets = (s: string) =>
    s
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => /^[-*•]\s+/.test(l))
      .map((l) => l.replace(/^[-*•]\s+/, '').replace(/\*\*/g, ''))
  return {
    worked: bullets(section('WHAT WORKED')),
    next: section('NEXT STEP').replace(/^[-*•]\s+/, '').replace(/\*\*/g, ''),
    stoodOut: bullets(section('STOOD OUT')),
  }
}
