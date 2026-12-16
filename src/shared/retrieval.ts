// Keyword (BM25) retrieval over prep materials. Resume and JD are short, so they go to Claude whole;
// only materials are chunked and ranked.
// shortcut: no embeddings, so synonyms are missed. Upgrade to a local embedding model if materials grow past ~50 pages.

export interface Chunk {
  source: string
  text: string
}

const STOP = new Set(
  'a an the and or but if of to in on at for with by from as is are was were be been it its this that these those i you we they he she me my your our their what how why when where who which can could would should will do does did have has had not no so than then there here about into over under just also very more most some any all each'.split(
    ' '
  )
)

export function tokenize(text: string): string[] {
  return (text.toLowerCase().match(/[a-z0-9+#.]+/g) ?? [])
    .map((w) => w.replace(/\.+$/, ''))
    .filter((w) => w.length > 1 && !STOP.has(w))
}

export function chunkText(source: string, text: string, size = 700): Chunk[] {
  const paras = text.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean)
  const out: Chunk[] = []
  let cur = ''
  for (const p of paras) {
    if (cur && cur.length + p.length > size) {
      out.push({ source, text: cur })
      cur = ''
    }
    cur = cur ? `${cur}\n\n${p}` : p
    while (cur.length > size * 1.5) {
      out.push({ source, text: cur.slice(0, size) })
      cur = cur.slice(size)
    }
  }
  if (cur) out.push({ source, text: cur })
  return out
}

export function topChunks(query: string, chunks: Chunk[], k = 4): Chunk[] {
  if (!chunks.length) return []
  const q = [...new Set(tokenize(query))]
  const docs = chunks.map((c) => tokenize(c.text))
  const avg = docs.reduce((s, d) => s + d.length, 0) / docs.length || 1
  const df = new Map<string, number>()
  for (const d of docs) for (const w of new Set(d)) df.set(w, (df.get(w) ?? 0) + 1)
  const N = docs.length
  const scored = docs.map((d, i) => {
    const tf = new Map<string, number>()
    for (const w of d) tf.set(w, (tf.get(w) ?? 0) + 1)
    let score = 0
    for (const w of q) {
      const f = tf.get(w)
      if (!f) continue
      const n = df.get(w) ?? 0
      const idf = Math.log(1 + (N - n + 0.5) / (n + 0.5))
      score += (idf * f * 2.2) / (f + 1.2 * (0.25 + 0.75 * (d.length / avg)))
    }
    return { i, score }
  })
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((s) => chunks[s.i])
}
