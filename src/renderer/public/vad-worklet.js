// Energy VAD with an adaptive noise floor. Runs at 16 kHz (the AudioContext resamples).
// Cuts speech into utterances and posts each as Float32 PCM. Silence and steady noise never leave this file.
const FRAME = 480 // 30 ms

class Vad extends AudioWorkletProcessor {
  constructor(options) {
    super()
    this.hangFrames = Math.round((options.processorOptions?.hangMs ?? 700) / 30)
    this.maxFrames = Math.round(25000 / 30) // force a cut at 25 s
    this.frame = new Float32Array(FRAME)
    this.fill = 0
    this.noise = 0.003
    this.reset()
  }

  reset() {
    this.speech = false
    this.buf = []
    this.pre = [] // 300 ms pre-roll so first syllables are kept
    this.voiced = 0
    this.silent = 0
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0]
    if (!ch) return true
    for (let i = 0; i < ch.length; i++) {
      this.frame[this.fill++] = ch[i]
      if (this.fill === FRAME) {
        this.onFrame(this.frame.slice())
        this.fill = 0
      }
    }
    return true
  }

  onFrame(f) {
    let e = 0
    for (let i = 0; i < f.length; i++) e += f[i] * f[i]
    const rms = Math.sqrt(e / f.length)
    const voiced = rms > Math.max(0.008, this.noise * 3)

    if (!this.speech) {
      if (!voiced) this.noise = this.noise * 0.97 + rms * 0.03
      this.pre.push(f)
      if (this.pre.length > 10) this.pre.shift()
      this.voiced = voiced ? this.voiced + 1 : 0
      if (this.voiced >= 3) {
        this.speech = true
        this.buf = this.pre.slice()
        this.silent = 0
        this.port.postMessage({ type: 'start' })
      }
      return
    }

    this.buf.push(f)
    this.silent = voiced ? 0 : this.silent + 1
    if (this.silent >= this.hangFrames || this.buf.length >= this.maxFrames) this.flush()
  }

  flush() {
    const speechFrames = this.buf.length - this.silent
    if (speechFrames * 30 >= 400) {
      const out = new Float32Array(this.buf.length * FRAME)
      this.buf.forEach((b, i) => out.set(b, i * FRAME))
      this.port.postMessage({ type: 'utterance', pcm: out }, [out.buffer])
    }
    this.reset()
  }
}

registerProcessor('vad', Vad)
