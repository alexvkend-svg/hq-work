export type SoundPreset =
  | 'click'
  | 'toggleOn'
  | 'toggleOff'
  | 'branchOpen'
  | 'branchClose'
  | 'wireConnect'
  | 'wireDisconnect'
  | 'aiSend'
  | 'aiReply'
  | 'success'
  | 'notify'
  | 'error'

const STORAGE_MUTED = 'hq_muted'
const STORAGE_VOLUME = 'hq_sound_volume'

class ProceduralSoundEngine {
  private ctx: AudioContext | null = null
  private masterGain: GainNode | null = null
  private muted: boolean = false
  private volume: number = 0.65
  private unlockBound = false

  constructor() {
    try {
      this.muted = localStorage.getItem(STORAGE_MUTED) === '1'
      const rawVol = localStorage.getItem(STORAGE_VOLUME)
      if (rawVol !== null) {
        const parsed = parseFloat(rawVol)
        if (Number.isFinite(parsed)) {
          this.volume = Math.max(0, Math.min(1, parsed))
        }
      }
    } catch {
      this.muted = false
      this.volume = 0.65
    }

    if (typeof window !== 'undefined' && !this.unlockBound) {
      this.unlockBound = true
      const unlock = () => {
        if (this.ctx && this.ctx.state === 'suspended') {
          this.ctx.resume().catch(() => {})
        }
      }
      window.addEventListener('pointerdown', unlock, { passive: true })
      window.addEventListener('keydown', unlock, { passive: true })
    }
  }

  private jitter(baseFreq: number): number {
    // Subtle +-3% pitch micro-variation so repeated clicks feel organic
    return baseFreq * (0.97 + Math.random() * 0.06)
  }

  private ensureContext(): { ctx: AudioContext; out: GainNode } | null {
    if (this.muted || this.volume <= 0.001) return null
    if (typeof window === 'undefined') return null
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      if (!AudioCtx) return null
      this.ctx = new AudioCtx()
      this.masterGain = this.ctx.createGain()
      this.masterGain.gain.value = this.volume
      this.masterGain.connect(this.ctx.destination)
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    if (this.masterGain) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01)
    }
    return this.masterGain ? { ctx: this.ctx, out: this.masterGain } : null
  }

  isMuted(): boolean {
    return this.muted
  }

  setMuted(v: boolean): void {
    this.muted = v
    try {
      localStorage.setItem(STORAGE_MUTED, v ? '1' : '0')
    } catch {
      // ignore
    }
  }

  getVolume(): number {
    return this.volume
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v))
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01)
    }
    try {
      localStorage.setItem(STORAGE_VOLUME, String(this.volume))
    } catch {
      // ignore
    }
  }

  play(preset: SoundPreset): void {
    const audio = this.ensureContext()
    if (!audio) return
    const { ctx, out } = audio
    const now = ctx.currentTime

    switch (preset) {
      case 'click': {
        // Dry matte 18-24ms tactile click (950Hz -> 220Hz through lowpass 1800Hz)
        const osc = ctx.createOscillator()
        const filter = ctx.createBiquadFilter()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(this.jitter(950), now)
        osc.frequency.exponentialRampToValueAtTime(this.jitter(220), now + 0.021)
        filter.type = 'lowpass'
        filter.frequency.setValueAtTime(1800, now)
        gain.gain.setValueAtTime(0.14, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.022)
        osc.connect(filter)
        filter.connect(gain)
        gain.connect(out)
        osc.start(now)
        osc.stop(now + 0.024)
        break
      }

      case 'toggleOn':
      case 'toggleOff': {
        const up = preset === 'toggleOn'
        const freqs = up ? [520, 780] : [740, 460]
        freqs.forEach((f, idx) => {
          const t0 = now + idx * 0.018
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(this.jitter(f), t0)
          gain.gain.setValueAtTime(0.08, t0)
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.028)
          osc.connect(gain)
          gain.connect(out)
          osc.start(t0)
          osc.stop(t0 + 0.032)
        })
        break
      }

      case 'branchOpen': {
        // Soft airy sweep + glassy fifth (587Hz + 880Hz)
        const bufLen = Math.floor(ctx.sampleRate * 0.14)
        const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate)
        const ch = buf.getChannelData(0)
        for (let i = 0; i < bufLen; i++) {
          ch[i] = (Math.random() * 2 - 1) * Math.sin((i / bufLen) * Math.PI)
        }
        const noise = ctx.createBufferSource()
        noise.buffer = buf
        const bp = ctx.createBiquadFilter()
        bp.type = 'bandpass'
        bp.frequency.setValueAtTime(480, now)
        bp.frequency.exponentialRampToValueAtTime(1350, now + 0.13)
        bp.Q.value = 1.6
        const ng = ctx.createGain()
        ng.gain.setValueAtTime(0.001, now)
        ng.gain.linearRampToValueAtTime(0.04, now + 0.03)
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.14)
        noise.connect(bp)
        bp.connect(ng)
        ng.connect(out)
        noise.start(now)

        ;[587.33, 880].forEach((f, i) => {
          const t0 = now + i * 0.022
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(this.jitter(f), t0)
          gain.gain.setValueAtTime(0.001, t0)
          gain.gain.linearRampToValueAtTime(0.065, t0 + 0.012)
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.18)
          osc.connect(gain)
          gain.connect(out)
          osc.start(t0)
          osc.stop(t0 + 0.19)
        })
        break
      }

      case 'branchClose': {
        const osc = ctx.createOscillator()
        const filter = ctx.createBiquadFilter()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(this.jitter(660), now)
        osc.frequency.exponentialRampToValueAtTime(this.jitter(390), now + 0.105)
        filter.type = 'lowpass'
        filter.frequency.setValueAtTime(1400, now)
        gain.gain.setValueAtTime(0.075, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.11)
        osc.connect(filter)
        filter.connect(gain)
        gain.connect(out)
        osc.start(now)
        osc.stop(now + 0.115)
        break
      }

      case 'wireConnect': {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(this.jitter(320), now)
        osc.frequency.exponentialRampToValueAtTime(this.jitter(640), now + 0.042)
        gain.gain.setValueAtTime(0.09, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.045)
        osc.connect(gain)
        gain.connect(out)
        osc.start(now)
        osc.stop(now + 0.048)
        break
      }

      case 'wireDisconnect': {
        const osc = ctx.createOscillator()
        const filter = ctx.createBiquadFilter()
        const gain = ctx.createGain()
        osc.type = 'triangle'
        osc.frequency.setValueAtTime(this.jitter(420), now)
        osc.frequency.exponentialRampToValueAtTime(this.jitter(190), now + 0.048)
        filter.type = 'lowpass'
        filter.frequency.setValueAtTime(900, now)
        gain.gain.setValueAtTime(0.085, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.05)
        osc.connect(filter)
        filter.connect(gain)
        gain.connect(out)
        osc.start(now)
        osc.stop(now + 0.055)
        break
      }

      case 'aiSend': {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(this.jitter(480), now)
        osc.frequency.exponentialRampToValueAtTime(this.jitter(720), now + 0.038)
        gain.gain.setValueAtTime(0.07, now)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.042)
        osc.connect(gain)
        gain.connect(out)
        osc.start(now)
        osc.stop(now + 0.045)
        break
      }

      case 'aiReply': {
        const osc = ctx.createOscillator()
        const gain = ctx.createGain()
        osc.type = 'sine'
        osc.frequency.setValueAtTime(this.jitter(880), now)
        gain.gain.setValueAtTime(0.001, now)
        gain.gain.linearRampToValueAtTime(0.055, now + 0.01)
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.12)
        osc.connect(gain)
        gain.connect(out)
        osc.start(now)
        osc.stop(now + 0.125)
        break
      }

      case 'success': {
        // Two-layer glassy chord: D5 -> A5 -> E6
        const notes = [587.33, 880, 1318.51]
        notes.forEach((f, idx) => {
          const t0 = now + idx * 0.045
          const osc1 = ctx.createOscillator()
          const osc2 = ctx.createOscillator()
          const gain = ctx.createGain()
          osc1.type = 'sine'
          osc2.type = 'triangle'
          osc1.frequency.setValueAtTime(this.jitter(f), t0)
          osc2.frequency.setValueAtTime(this.jitter(f * 2), t0)
          gain.gain.setValueAtTime(0.001, t0)
          gain.gain.linearRampToValueAtTime(0.065, t0 + 0.01)
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.26)
          osc1.connect(gain)
          osc2.connect(gain)
          gain.connect(out)
          osc1.start(t0)
          osc2.start(t0)
          osc1.stop(t0 + 0.27)
          osc2.stop(t0 + 0.27)
        })
        break
      }

      case 'notify': {
        ;[660, 990].forEach((f, idx) => {
          const t0 = now + idx * 0.045
          const osc = ctx.createOscillator()
          const gain = ctx.createGain()
          osc.type = 'sine'
          osc.frequency.setValueAtTime(this.jitter(f), t0)
          gain.gain.setValueAtTime(0.001, t0)
          gain.gain.linearRampToValueAtTime(0.06, t0 + 0.01)
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.22)
          osc.connect(gain)
          gain.connect(out)
          osc.start(t0)
          osc.stop(t0 + 0.23)
        })
        break
      }

      case 'error': {
        ;[0, 0.075].forEach((offset, idx) => {
          const t0 = now + offset
          const osc = ctx.createOscillator()
          const filter = ctx.createBiquadFilter()
          const gain = ctx.createGain()
          osc.type = 'triangle'
          osc.frequency.setValueAtTime(this.jitter(idx === 0 ? 165 : 130), t0)
          osc.frequency.exponentialRampToValueAtTime(110, t0 + 0.07)
          filter.type = 'lowpass'
          filter.frequency.setValueAtTime(450, t0)
          gain.gain.setValueAtTime(0.1, t0)
          gain.gain.exponentialRampToValueAtTime(0.001, t0 + 0.085)
          osc.connect(filter)
          filter.connect(gain)
          gain.connect(out)
          osc.start(t0)
          osc.stop(t0 + 0.09)
        })
        break
      }
    }
  }
}

export const soundEngine = new ProceduralSoundEngine()
