// Spawns the local faster-whisper sidecar and streams VAD-cut utterances to it.
import { spawn, type ChildProcess } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import type { Speaker } from '../shared/types'

export interface SttEvents {
  onReady: (info: { device: string; model: string }) => void
  onText: (source: Speaker, text: string) => void
  onError: (msg: string) => void
}

export class Stt {
  private proc: ChildProcess | null = null
  private buf = ''
  ready = false

  constructor(private sidecarDir: string, private ev: SttEvents) {}

  python() {
    const win = process.platform === 'win32'
    const p = join(this.sidecarDir, '.venv', win ? 'Scripts/python.exe' : 'bin/python')
    return existsSync(p) ? p : null
  }

  start(model: string, language: string) {
    this.stop()
    const py = this.python()
    if (!py) {
      this.ev.onError('Speech model not installed. Run: npm run setup:stt')
      return
    }
    const device = process.platform === 'darwin' ? 'cpu' : 'cuda'
    const proc = spawn(py, [join(this.sidecarDir, 'stt_server.py'), '--model', model, '--device', device, '--language', language], {
      windowsHide: true,
      env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
    })
    this.proc = proc
    proc.stdout!.setEncoding('utf8')
    proc.stdout!.on('data', (d: string) => {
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
        if (m.type === 'ready') {
          this.ready = true
          this.ev.onReady(m)
        } else if (m.type === 'text') this.ev.onText(m.source, m.text)
        else if (m.type === 'error') this.ev.onError(m.msg)
      }
    })
    proc.on('exit', (code) => {
      if (this.proc !== proc) return
      this.proc = null
      this.ready = false
      this.ev.onError(`Speech engine stopped (${code}).`)
    })
  }

  /** pcm: 16 kHz mono int16. source 0 = mic (me), 1 = system audio (interviewer). */
  send(source: 0 | 1, pcm: Buffer) {
    if (!this.proc || !this.ready) return
    const hdr = Buffer.alloc(5)
    hdr.writeUInt32LE(pcm.length, 0)
    hdr.writeUInt8(source, 4)
    this.proc.stdin!.write(Buffer.concat([hdr, pcm]))
  }

  stop() {
    const p = this.proc
    this.proc = null
    this.ready = false
    p?.kill()
  }
}
