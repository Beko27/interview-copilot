// Bridge to the locally installed Claude Code CLI. One warm `claude -p` process per interview, fed with
// stream-json input: no per-question spawn cost (~3 s), and the CLI keeps the whole conversation as memory.
// Auth is the CLI's own Pro/Max OAuth login. ANTHROPIC_API_KEY is stripped so calls never bill an API key.
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const SETUP_URL = 'https://docs.claude.com/en/docs/claude-code/setup'

export function findClaude(override: string): string | null {
  const win = process.platform === 'win32'
  const candidates = [
    override,
    ...whereAll(win ? 'claude.exe' : 'claude'),
    win && join(process.env.APPDATA ?? '', 'npm/node_modules/@anthropic-ai/claude-code/bin/claude.exe'),
    join(homedir(), win ? '.local/bin/claude.exe' : '.local/bin/claude'),
    !win && '/opt/homebrew/bin/claude',
    !win && '/usr/local/bin/claude',
    !win && join(homedir(), '.claude/local/claude'),
  ]
  return candidates.find((p): p is string => Boolean(p) && existsSync(p as string)) ?? null
}

function whereAll(name: string): string[] {
  try {
    const out = execFileSync(process.platform === 'win32' ? 'where.exe' : 'which', [name], { encoding: 'utf8' })
    return out.split(/\r?\n/).filter(Boolean)
  } catch {
    return []
  }
}

/** Env for the CLI: no API key, so the Pro subscription login is used. */
export function cliEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env }
  for (const k of ['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'CLAUDECODE', 'CLAUDE_CODE_ENTRYPOINT']) delete env[k]
  return env
}

export const apiKeyInEnv = () => Boolean(process.env.ANTHROPIC_API_KEY || process.env.ANTHROPIC_AUTH_TOKEN)

export interface AskHandlers {
  onDelta: (text: string) => void
  onDone: () => void
  onError: (msg: string) => void
}

interface Job extends AskHandlers {
  text: string
  silent?: boolean
  finished?: boolean
}

export class ClaudeSession {
  private proc: ChildProcess | null = null
  private buf = ''
  private stderr = ''
  private current: Job | null = null
  private pending: Job | null = null

  constructor(
    private opts: {
      exe: string
      model: string
      systemPrompt: string
      cwd: string
      /** Sent once at start (resume, JD); its reply is discarded. Keeps the command line short. */
      primer: string
      onFatal: (msg: string) => void
    }
  ) {}

  get alive() {
    return this.proc !== null
  }

  start() {
    if (this.proc) return
    const args = [
      '-p',
      '--safe-mode', // no hooks, plugins, CLAUDE.md or MCP from the user's coding setup
      '--tools', '',
      '--no-session-persistence',
      '--permission-prompts', 'none',
      '--model', this.opts.model,
      '--effort', 'low',
      '--system-prompt', this.opts.systemPrompt,
      '--input-format', 'stream-json',
      '--output-format', 'stream-json',
      '--verbose',
      '--include-partial-messages',
    ]
    this.stderr = ''
    const proc = spawn(this.opts.exe, args, { cwd: this.opts.cwd, env: cliEnv(), windowsHide: true })
    this.proc = proc
    proc.stdout!.setEncoding('utf8')
    proc.stdout!.on('data', (d: string) => this.onData(d))
    proc.stderr!.on('data', (d) => (this.stderr = (this.stderr + d).slice(-2000)))
    proc.on('error', (e) => this.onExit(`Could not start Claude Code: ${e.message}`))
    proc.on('exit', (code) => this.onExit(`Claude Code exited (${code}). ${this.stderr.trim().split('\n').pop() ?? ''}`))
    this.write({ text: this.opts.primer, silent: true, onDelta() {}, onDone() {}, onError() {} })
  }

  /** Queues a message. A newer question replaces one still waiting (not the one streaming). */
  ask(text: string, h: AskHandlers) {
    this.start()
    const job: Job = { text, ...h }
    if (this.current) this.pending = job
    else this.write(job)
  }

  stop() {
    this.proc?.kill()
    this.proc = null
    this.current = this.pending = null
  }

  private write(job: Job) {
    this.current = job
    const msg = { type: 'user', message: { role: 'user', content: job.text } }
    this.proc?.stdin!.write(JSON.stringify(msg) + '\n')
  }

  private finish(job: Job) {
    if (job.finished) return
    job.finished = true
    job.onDone()
  }

  private onData(d: string) {
    this.buf += d
    let i
    while ((i = this.buf.indexOf('\n')) >= 0) {
      const line = this.buf.slice(0, i)
      this.buf = this.buf.slice(i + 1)
      let m: any
      try {
        m = JSON.parse(line)
      } catch {
        continue
      }
      this.onMessage(m)
    }
  }

  private onMessage(m: any) {
    const job = this.current
    if (!job) return
    if (m.type === 'stream_event') {
      const e = m.event
      if (e.type === 'content_block_delta' && e.delta?.type === 'text_delta' && !job.silent) job.onDelta(e.delta.text)
      if (e.type === 'message_stop') this.finish(job)
    } else if (m.type === 'result') {
      if (m.is_error) {
        const msg = String(m.result ?? m.errors?.join(' ') ?? 'Claude returned an error')
        job.onError(msg)
        if (/log ?in|auth|credential|api key/i.test(msg)) this.opts.onFatal(`Claude Code is not signed in. Run "claude" in a terminal and /login. ${SETUP_URL}`)
      }
      this.finish(job)
      this.current = null
      const next = this.pending
      this.pending = null
      if (next) this.write(next)
    }
  }

  private onExit(msg: string) {
    if (!this.proc) return
    this.proc = null
    this.current?.onError(msg)
    this.pending?.onError(msg)
    this.current = this.pending = null
    this.opts.onFatal(msg)
  }
}
