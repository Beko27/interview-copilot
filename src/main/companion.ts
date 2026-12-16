// Read-only companion panel for a phone or second screen on the same Wi-Fi. Plain HTTP + Server-Sent
// Events (one-way, so the phone can never send anything back). No cloud relay. Every request needs the
// secret token from the link; without it the server answers 403.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import { timingSafeEqual } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { networkInterfaces } from 'node:os'
import { join } from 'node:path'
import { companionPage } from './companion-page'

export const DEFAULT_PORT = 47821

/** Private LAN IPv4 of this machine, preferring home-network ranges. */
export function lanIp(): string {
  const all = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === 'IPv4' && !i.internal)
    .map((i) => i!.address)
  return all.find((a) => a.startsWith('192.168.')) ?? all.find((a) => /^(10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a)) ?? all[0] ?? '127.0.0.1'
}

const sameToken = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b))

export class Companion {
  private server: Server | null = null
  private clients = new Set<ServerResponse>()
  private last = '{}'
  private timer: NodeJS.Timeout | null = null
  port = 0

  constructor(
    private token: () => string,
    private fontDir: string
  ) {}

  get running() {
    return this.server !== null
  }
  get clientCount() {
    return this.clients.size
  }
  url() {
    return `http://${lanIp()}:${this.port}/?t=${this.token()}`
  }

  start(port = DEFAULT_PORT): Promise<void> {
    if (this.server) return Promise.resolve()
    return new Promise((resolve, reject) => {
      const server = createServer((req, res) => this.handle(req, res))
      server.once('error', (e: NodeJS.ErrnoException) => {
        // Fixed port keeps a phone bookmark working; fall back to any free port if it is taken.
        if (e.code === 'EADDRINUSE' && port !== 0) this.start(0).then(resolve, reject)
        else reject(e)
      })
      server.listen(port, '0.0.0.0', () => {
        this.server = server
        this.port = (server.address() as { port: number }).port
        resolve()
      })
    })
  }

  stop() {
    for (const c of this.clients) c.end()
    this.clients.clear()
    this.server?.close()
    this.server = null
  }

  /** Drops every connected device, e.g. after the link token changed. */
  kick() {
    for (const c of this.clients) c.end()
    this.clients.clear()
  }

  /** Sends the latest state to every device, at most every 80 ms while an answer streams. */
  publish(payload: unknown) {
    this.last = JSON.stringify(payload)
    if (this.timer) return
    this.timer = setTimeout(() => {
      this.timer = null
      for (const c of this.clients) c.write(`data: ${this.last}\n\n`)
    }, 80)
  }

  private handle(req: IncomingMessage, res: ServerResponse) {
    const u = new URL(req.url ?? '/', 'http://local')
    res.setHeader('Cache-Control', 'no-store')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'no-referrer')
    if (req.method !== 'GET' || !sameToken(u.searchParams.get('t') ?? '', this.token())) {
      res.writeHead(403, { 'Content-Type': 'text/plain' }).end('Forbidden')
      return
    }
    const t = encodeURIComponent(this.token())
    if (u.pathname === '/') {
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy': "default-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src 'self'",
      })
      res.end(companionPage(t))
    } else if (u.pathname === '/events') {
      res.writeHead(200, { 'Content-Type': 'text/event-stream', Connection: 'keep-alive' })
      res.write(`retry: 2000\ndata: ${this.last}\n\n`)
      this.clients.add(res)
      const ping = setInterval(() => res.write(': ping\n\n'), 15000) // keeps phones from dropping idle links
      req.on('close', () => {
        clearInterval(ping)
        this.clients.delete(res)
      })
    } else if (u.pathname === '/font/sans.woff2' || u.pathname === '/font/mono.woff2') {
      const f = u.pathname.endsWith('sans.woff2') ? 'geist-sans/Geist-Variable.woff2' : 'geist-mono/GeistMono-Variable.woff2'
      try {
        res.writeHead(200, { 'Content-Type': 'font/woff2' }).end(readFileSync(join(this.fontDir, f)))
      } catch {
        res.writeHead(404).end()
      }
    } else {
      res.writeHead(404).end()
    }
  }
}
