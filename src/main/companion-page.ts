// The phone page: one self-contained HTML document, same design tokens as the app, read-only.
// Text from the server is set with textContent only, never parsed as HTML.

export const companionPage = (t: string) => `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#09090B">
<title>Interview Copilot</title>
<style>
@font-face { font-family: 'Geist'; src: url('/font/sans.woff2?t=${t}') format('woff2'); font-weight: 100 900; }
@font-face { font-family: 'Geist Mono'; src: url('/font/mono.woff2?t=${t}') format('woff2'); font-weight: 100 900; }
:root {
  --bg-base: #09090B; --bg-panel: #111113; --border-subtle: rgba(255,255,255,0.06); --border-default: rgba(255,255,255,0.10);
  --text-primary: #FAFAFA; --text-secondary: #A1A1AA; --text-tertiary: #71717A; --text-disabled: #52525B;
  --accent: #8B5CF6; --status-live: #22C55E; --status-thinking: #F59E0B; --status-error: #EF4444;
  --sans: 'Geist', -apple-system, 'Segoe UI', Roboto, sans-serif; --mono: 'Geist Mono', ui-monospace, Menlo, monospace;
  color-scheme: dark;
}
* { box-sizing: border-box; margin: 0; padding: 0; }
body { background: var(--bg-base); color: var(--text-primary); font: 13px/1.5 var(--sans); -webkit-font-smoothing: antialiased;
  padding: 16px 16px calc(32px + env(safe-area-inset-bottom)); max-width: 560px; margin: 0 auto; }
.banner { display: none; margin-bottom: 12px; padding: 8px 12px; border: 1px solid var(--status-error); border-radius: 6px;
  color: var(--status-error); font-size: 12px; }
.banner.on { display: block; }
.top { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.pill { display: inline-flex; align-items: center; gap: 6px; padding: 3px 6px; border: 1px solid var(--border-subtle);
  border-radius: 6px; background: var(--bg-panel); font: 10px/1.2 var(--mono); letter-spacing: 0.08em; text-transform: uppercase;
  color: var(--text-secondary); }
.dot { width: 6px; height: 6px; border-radius: 50%; background: var(--text-disabled); transition: background-color 200ms; }
.listening .dot { background: var(--status-live); animation: pulse 1.6s ease-in-out infinite; }
.thinking .dot { background: var(--status-thinking); animation: pulse 1.2s ease-in-out infinite; }
.answering .dot { background: var(--accent); }
@keyframes pulse { 0%, 100% { opacity: 0.4 } 50% { opacity: 1 } }
.chip { padding: 3px 6px; border: 1px solid var(--border-default); border-radius: 6px; font: 10px/1.2 var(--mono);
  letter-spacing: 0.08em; text-transform: uppercase; color: var(--text-secondary); }
.q { padding: 12px 0; border-top: 1px solid var(--border-subtle); border-bottom: 1px solid var(--border-subtle);
  color: var(--text-secondary); font-size: 12px; margin-bottom: 12px; }
.q:empty { display: none; }
.card { padding: 16px; background: var(--bg-panel); border: 1px solid var(--border-default); border-radius: 10px; }
.empty { color: var(--text-tertiary); }
ul { list-style: none; display: flex; flex-direction: column; gap: 12px; }
li { display: flex; gap: 12px; font-size: 15px; font-weight: 500; line-height: 1.55; letter-spacing: -0.01em; }
.sq { flex: none; width: 4px; height: 1.55em; display: flex; align-items: center; }
.sq::before { content: ''; width: 4px; height: 4px; background: var(--accent); }
.full { margin-top: 16px; padding-top: 16px; border-top: 1px solid var(--border-subtle); color: var(--text-secondary);
  line-height: 1.6; white-space: pre-wrap; }
.full:empty, pre:empty { display: none; }
pre { margin-top: 16px; padding: 12px; border: 1px solid var(--border-subtle); border-radius: 6px; background: var(--bg-base);
  font: 12px/1.55 var(--mono); color: var(--text-secondary); overflow-x: auto; }
.caret { display: inline-block; width: 2px; height: 1em; margin-left: 2px; vertical-align: -0.12em; background: var(--accent);
  animation: blink 1s step-end infinite; }
@keyframes blink { 50% { opacity: 0 } }
.err { margin-top: 8px; color: var(--status-error); font-size: 12px; }
.err:empty { display: none; }
.foot { margin-top: 16px; font: 10px/1.2 var(--mono); color: var(--text-disabled); }
</style>
</head>
<body>
<div class="banner" id="banner">Disconnected from your computer. Reconnecting.</div>
<div class="top"><span class="pill idle" id="pill"><span class="dot"></span><span id="status">idle</span></span><span class="chip" id="shape">concise</span></div>
<div class="q" id="q"></div>
<div class="card">
  <div class="empty" id="empty">Waiting for a question</div>
  <ul id="points"></ul>
  <div class="full" id="full"></div>
  <pre id="code"></pre>
  <div class="err" id="err"></div>
</div>
<div class="foot" id="foot">Read-only mirror</div>
<script>
const $ = (id) => document.getElementById(id)
function render(s) {
  $('pill').className = 'pill ' + (s.status || 'idle')
  $('status').textContent = s.status || 'idle'
  $('shape').textContent = s.shape || 'concise'
  $('q').textContent = s.question || ''
  const ul = $('points')
  ul.replaceChildren(...(s.points || []).map((p, i, all) => {
    const li = document.createElement('li')
    const sq = document.createElement('span'); sq.className = 'sq'
    const t = document.createElement('span'); t.textContent = p
    if (!s.done && i === all.length - 1 && !s.full) { const c = document.createElement('span'); c.className = 'caret'; t.append(c) }
    li.append(sq, t)
    return li
  }))
  $('empty').style.display = (s.points || []).length || s.error ? 'none' : ''
  $('empty').textContent = s.status === 'thinking' ? 'Thinking' : 'Waiting for a question'
  $('full').textContent = s.full || ''
  if (!s.done && s.full) { const c = document.createElement('span'); c.className = 'caret'; $('full').append(c) }
  $('code').textContent = s.code ? s.code.code : ''
  $('err').textContent = s.error || ''
  $('foot').textContent = 'Read-only mirror' + (s.goal ? ' \\u00b7 ' + s.goal : '')
}
const es = new EventSource('/events?t=${t}')
es.onmessage = (e) => { $('banner').classList.remove('on'); try { render(JSON.parse(e.data)) } catch {} }
es.onerror = () => $('banner').classList.add('on')
es.onopen = () => $('banner').classList.remove('on')
</script>
</body>
</html>`
