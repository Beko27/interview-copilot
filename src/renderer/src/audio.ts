// Captures system audio (interviewer, via loopback) and the mic (me), runs VAD, ships utterances to main.
import { api } from './api'

let ctx: AudioContext | null = null
let streams: MediaStream[] = []

let gate: () => boolean = () => true

function attach(stream: MediaStream, source: 0 | 1, hangMs: number) {
  streams.push(stream)
  const node = new AudioWorkletNode(ctx!, 'vad', { processorOptions: { hangMs } })
  ctx!.createMediaStreamSource(stream).connect(node)
  node.connect(ctx!.destination) // the worklet outputs silence; the connection keeps it scheduled
  node.port.onmessage = (e) => {
    if (e.data.type !== 'utterance' || !gate()) return
    const f = e.data.pcm as Float32Array
    const pcm = new Int16Array(f.length)
    for (let i = 0; i < f.length; i++) pcm[i] = Math.max(-1, Math.min(1, f[i])) * 32767
    api.sendAudio(source, pcm.buffer)
  }
}

/**
 * system: capture the interviewer from system audio. Practice mode passes false (mic only).
 * acceptWhen: utterances are dropped while it returns false (e.g. while a question is read aloud).
 */
export async function startCapture(
  opts: { system?: boolean; acceptWhen?: () => boolean } = {}
): Promise<{ ok: boolean; error?: string; mic?: boolean }> {
  stopCapture()
  gate = opts.acceptWhen ?? (() => true)
  try {
    ctx = new AudioContext({ sampleRate: 16000 })
    await ctx.audioWorklet.addModule(new URL('vad-worklet.js', location.href).href)
    if (opts.system !== false) {
      const sys = await navigator.mediaDevices.getDisplayMedia({ audio: true, video: true })
      sys.getVideoTracks().forEach((t) => (t.enabled = false)) // only the loopback audio is used
      if (!sys.getAudioTracks().length) throw new Error('no system audio track')
      attach(sys, 1, 700)
    }
    let mic = true
    try {
      const m = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
      })
      attach(m, 0, 900)
    } catch {
      mic = false // interviewer audio still works without a mic
    }
    return { ok: true, mic }
  } catch (e) {
    stopCapture()
    return { ok: false, error: (e as Error).message ?? String(e) }
  }
}

export function stopCapture() {
  streams.forEach((s) => s.getTracks().forEach((t) => t.stop()))
  streams = []
  ctx?.close()
  ctx = null
}
