class SoundEngine {
  private ctx: AudioContext | null = null
  private muted: boolean = false

  constructor() {
    try {
      this.muted = localStorage.getItem('hq_muted') === '1'
    } catch {
      this.muted = false
    }
  }

  private getCtx(): AudioContext | null {
    if (this.muted) return null
    if (!this.ctx && typeof window !== 'undefined') {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (AudioCtx) this.ctx = new AudioCtx()
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(v: boolean): void {
    this.muted = v
    try {
      localStorage.setItem('hq_muted', v ? '1' : '0')
    } catch {
      // ignore
    }
  }

  // Soft muted mechanical click
  playClick(): void {
    const ctx = this.getCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    const filter = ctx.createBiquadFilter()

    osc.type = 'triangle'
    osc.frequency.setValueAtTime(190, now)
    osc.frequency.exponentialRampToValueAtTime(68, now + 0.032)

    filter.type = 'lowpass'
    filter.frequency.setValueAtTime(850, now)

    gain.gain.setValueAtTime(0.09, now)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.035)

    osc.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)

    osc.start(now)
    osc.stop(now + 0.038)
  }

  // Quiet airy sweep when expanding a node/branch
  playExpand(): void {
    const ctx = this.getCtx()
    if (!ctx) return
    const now = ctx.currentTime
    const bufferSize = Math.floor(ctx.sampleRate * 0.14)
    const buffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate)
    const data = buffer.getChannelData(0)
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.sin((i / bufferSize) * Math.PI)
    }

    const noise = ctx.createBufferSource()
    noise.buffer = buffer

    const filter = ctx.createBiquadFilter()
    filter.type = 'bandpass'
    filter.frequency.setValueAtTime(420, now)
    filter.frequency.exponentialRampToValueAtTime(1150, now + 0.13)
    filter.Q.value = 1.8

    const gain = ctx.createGain()
    gain.gain.setValueAtTime(0.001, now)
    gain.gain.linearRampToValueAtTime(0.045, now + 0.04)
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14)

    noise.connect(filter)
    filter.connect(gain)
    gain.connect(ctx.destination)

    noise.start(now)
  }

  // Crisp glassy chime on completion
  playSuccess(): void {
    const ctx = this.getCtx()
    if (!ctx) return
    const now = ctx.currentTime

    ;[880, 1318.5].forEach((freq, idx) => {
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      const t = now + idx * 0.055

      osc.type = 'sine'
      osc.frequency.setValueAtTime(freq, t)

      gain.gain.setValueAtTime(0.001, t)
      gain.gain.linearRampToValueAtTime(0.055, t + 0.012)
      gain.gain.exponentialRampToValueAtTime(0.0008, t + 0.22)

      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(t)
      osc.stop(t + 0.24)
    })
  }
}

export const sound = new SoundEngine()
