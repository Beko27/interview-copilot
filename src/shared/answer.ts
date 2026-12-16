// Parses the streamed answer: "- point" lines, a "---" divider, then the full answer (and maybe one code fence).

export interface ParsedAnswer {
  points: string[]
  full: string
  code: { lang: string; code: string } | null
  /** True once the divider arrived, i.e. the key points are complete. */
  pointsDone: boolean
}

export function parseAnswer(text: string): ParsedAnswer {
  const m = /^\s*-{3,}\s*$/m.exec(text)
  const head = m ? text.slice(0, m.index) : text
  const body = m ? text.slice(m.index + m[0].length) : ''

  const points = head
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => /^[-*•]\s+/.test(l))
    .map((l) => l.replace(/^[-*•]\s+/, '').replace(/\*\*/g, ''))

  const fence = /```([\w+#.-]*)[^\n]*\n([\s\S]*?)(```|$)/.exec(body)
  const code = fence ? { lang: fence[1] || 'text', code: fence[2].replace(/\n$/, '') } : null
  const full = body
    .replace(/```[\s\S]*?(```|$)/g, '')
    .replace(/\*\*/g, '')
    .trim()

  return { points, full, code, pointsDone: Boolean(m) }
}
