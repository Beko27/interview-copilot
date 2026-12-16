import { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { codeToHtml, bundledLanguages } from 'shiki'

export function CodeSidebar(props: { code: string; lang: string; onClose: () => void; onCopy: (t: string) => void }) {
  const [html, setHtml] = useState('')
  const [copied, setCopied] = useState(false)
  const lang = props.lang.toLowerCase() in bundledLanguages ? props.lang.toLowerCase() : 'text'

  useEffect(() => {
    let live = true
    // Debounced: the code streams in token by token.
    const t = setTimeout(() => {
      codeToHtml(props.code, { lang, theme: 'vitesse-dark' }).then((h) => live && setHtml(h))
    }, 120)
    return () => {
      live = false
      clearTimeout(t)
    }
  }, [props.code, lang])

  return (
    <motion.aside
      className="sidebar"
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.18, ease: [0.2, 0, 0, 1] }}
    >
      <header className="sidebar-head">
        <span className="chip">{props.lang}</span>
        <span className="sidebar-actions">
          <button
            className="text-btn"
            onClick={() => {
              props.onCopy(props.code)
              setCopied(true)
              setTimeout(() => setCopied(false), 1200)
            }}
          >
            {copied ? 'Copied' : 'Copy'}
          </button>
          <button className="text-btn" onClick={props.onClose}>
            Close
          </button>
        </span>
      </header>
      <div className="code scroll" dangerouslySetInnerHTML={{ __html: html || `<pre><code>${escapeHtml(props.code)}</code></pre>` }} />
    </motion.aside>
  )
}

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
