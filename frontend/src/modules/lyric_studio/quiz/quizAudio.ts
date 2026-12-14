import {
  OUTRO_SEC,
  QuizRound,
  QuizScenarioId,
  ROUND_GUESS_SEC,
  ROUND_TOTAL_SEC,
} from './quizTypes'

export interface DspChain {
  input: AudioNode
  output: AudioNode
}

/**
 * Client-side Web Audio API RMS Peak Detector.
 * Scans decoded AudioBuffer in 0.25s frames across sliding `windowSec` (~4.5s) windows
 * to locate the loudest chorus/hook start timestamp while leaving room for the full 5.0s round.
 */
export function detectLoudestHookStartSec(buffer: AudioBuffer, windowSec = 4.5): number {
  const duration = buffer.duration
  const clipLen = Math.max(windowSec, ROUND_TOTAL_SEC)
  const maxStart = Math.max(0, duration - clipLen - 0.15)
  if (maxStart <= 0.5) return 0

  const sampleRate = buffer.sampleRate
  const ch0 = buffer.getChannelData(0)
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null
  const totalSamples = ch0.length

  const frameSec = 0.25
  const frameSamples = Math.max(256, Math.floor(sampleRate * frameSec))
  const nFrames = Math.floor(totalSamples / frameSamples)
  if (nFrames < 6) return 0

  // Sample every 4th sample for ultra-fast (<8ms) client-side RMS scanning
  const stride = 4
  const frameRms = new Float32Array(nFrames)
  for (let f = 0; f < nFrames; f++) {
    const start = f * frameSamples
    const end = start + frameSamples
    let sq = 0
    let count = 0
    for (let i = start; i < end; i += stride) {
      const v = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i]
      sq += v * v
      count++
    }
    frameRms[f] = Math.sqrt(sq / Math.max(1, count))
  }

  const winFrames = Math.max(1, Math.round(windowSec / frameSec))
  const maxFrameStart = Math.min(nFrames - winFrames, Math.floor(maxStart / frameSec))
  const minFrameStart = duration > 14 && maxFrameStart > 6 ? 4 : 0
  if (maxFrameStart <= minFrameStart) {
    return Number((minFrameStart * frameSec).toFixed(2))
  }

  const prefix = new Float64Array(nFrames + 1)
  for (let i = 0; i < nFrames; i++) {
    prefix[i + 1] = prefix[i] + frameRms[i]
  }

  let bestIdx = minFrameStart
  let bestScore = -1
  for (let i = minFrameStart; i <= maxFrameStart; i++) {
    const meanRms = (prefix[i + winFrames] - prefix[i]) / winFrames
    const posRatio = (i * frameSec) / Math.max(1, duration)
    const chorusBoost = posRatio >= 0.2 && posRatio <= 0.75 ? 1.08 : 1.0
    const score = meanRms * chorusBoost
    if (score > bestScore) {
      bestScore = score
      bestIdx = i
    }
  }

  return Number((bestIdx * frameSec).toFixed(2))
}

/**
 * Generates an algorithmic stereo room/food-court impulse response for ConvolverNode ("В ТЦ").
 */
function createMallImpulseResponse(ctx: BaseAudioContext, durationSec = 2.1): AudioBuffer {
  const rate = ctx.sampleRate
  const length = Math.max(1, Math.floor(rate * durationSec))
  const buffer = ctx.createBuffer(2, length, rate)

  for (let ch = 0; ch < 2; ch++) {
    const data = buffer.getChannelData(ch)
    let lpState = 0
    for (let i = 0; i < length; i++) {
      const t = i / length
      // Smooth exponential decay with a small pre-delay feel for large hall space
      const env = Math.pow(1 - t, 2.7) * (i < rate * 0.025 ? i / (rate * 0.025) : 1)
      const white = Math.random() * 2 - 1
      // Gentle low-pass smoothing on reverb tail so it sounds like a tiled mall atrium
      lpState = lpState * 0.62 + white * 0.38
      data[i] = lpState * env * 0.75
    }

    // Add a few discrete early reflections for realism
    const reflections = [0.032, 0.058, 0.094, 0.142]
    reflections.forEach((sec, idx) => {
      const sampleIdx = Math.floor(sec * rate) + ch * 19
      if (sampleIdx < length) {
        data[sampleIdx] += (0.45 / (idx + 1)) * (ch === 0 ? 1 : -1)
      }
    })
  }
  return buffer
}

const impulseCache = new WeakMap<BaseAudioContext, AudioBuffer>()

function getMallImpulse(ctx: BaseAudioContext): AudioBuffer {
  let buf = impulseCache.get(ctx)
  if (!buf) {
    buf = createMallImpulseResponse(ctx)
    impulseCache.set(ctx, buf)
  }
  return buf
}

/**
 * Builds the exact Web Audio API DSP chain for all 6 sound scenarios.
 * Shared 1:1 between live preview and 1080x1920 video export!
 */
export function buildScenarioDspChain(
  ctx: BaseAudioContext,
  scenarioId: QuizScenarioId,
): DspChain {
  const input = ctx.createGain()
  const output = ctx.createGain()

  const limiter = ctx.createDynamicsCompressor()
  limiter.threshold.value = -4
  limiter.knee.value = 12
  limiter.ratio.value = 6
  limiter.attack.value = 0.004
  limiter.release.value = 0.12
  limiter.connect(output)

  switch (scenarioId) {
    case 'car': {
      // ИЗ МАШИНЫ (на светофоре): muffled bass-heavy low-pass ~260Hz + lowshelf +9dB @ 90Hz
      const lowpass = ctx.createBiquadFilter()
      lowpass.type = 'lowpass'
      lowpass.frequency.value = 260
      lowpass.Q.value = 1.15

      const bassBoost = ctx.createBiquadFilter()
      bassBoost.type = 'lowshelf'
      bassBoost.frequency.value = 90
      bassBoost.gain.value = 9.0

      const makeup = ctx.createGain()
      makeup.gain.value = 1.25

      input.connect(lowpass)
      lowpass.connect(bassBoost)
      bassBoost.connect(makeup)
      makeup.connect(limiter)
      break
    }

    case 'metro': {
      // В МЕТРО (из наушников соседа): tinny leaky earbuds HP ~1800Hz + peaking +6dB @ 3400Hz
      const highpass = ctx.createBiquadFilter()
      highpass.type = 'highpass'
      highpass.frequency.value = 1800
      highpass.Q.value = 0.9

      const peak = ctx.createBiquadFilter()
      peak.type = 'peaking'
      peak.frequency.value = 3400
      peak.Q.value = 1.4
      peak.gain.value = 6.0

      const makeup = ctx.createGain()
      makeup.gain.value = 1.45

      input.connect(highpass)
      highpass.connect(peak)
      peak.connect(makeup)
      makeup.connect(limiter)
      break
    }

    case 'wall': {
      // ЗА СТЕНОЙ (у соседа в 3 ночи): deep wall-muffled cascaded dual lowpass ~180Hz
      const lp1 = ctx.createBiquadFilter()
      lp1.type = 'lowpass'
      lp1.frequency.value = 180
      lp1.Q.value = 0.85

      const lp2 = ctx.createBiquadFilter()
      lp2.type = 'lowpass'
      lp2.frequency.value = 180
      lp2.Q.value = 0.75

      const subRes = ctx.createBiquadFilter()
      subRes.type = 'lowshelf'
      subRes.frequency.value = 75
      subRes.gain.value = 5.0

      const makeup = ctx.createGain()
      makeup.gain.value = 1.65

      input.connect(lp1)
      lp1.connect(lp2)
      lp2.connect(subRes)
      subRes.connect(makeup)
      makeup.connect(limiter)
      break
    }

    case 'phone': {
      // С ТЕЛЕФОНА (у школьника в маршрутке): narrow phone speaker BP 1600Hz Q=1.8 + HP 450Hz
      const hp = ctx.createBiquadFilter()
      hp.type = 'highpass'
      hp.frequency.value = 450
      hp.Q.value = 0.85

      const bp = ctx.createBiquadFilter()
      bp.type = 'bandpass'
      bp.frequency.value = 1600
      bp.Q.value = 1.8

      const presence = ctx.createBiquadFilter()
      presence.type = 'peaking'
      presence.frequency.value = 2300
      presence.Q.value = 1.2
      presence.gain.value = 3.5

      const makeup = ctx.createGain()
      makeup.gain.value = 1.6

      input.connect(hp)
      hp.connect(bp)
      bp.connect(presence)
      presence.connect(makeup)
      makeup.connect(limiter)
      break
    }

    case 'mall': {
      // В ТЦ (из колонки в фудкорте): spatial reverb ConvolverNode + distant PA bandpass
      const paHp = ctx.createBiquadFilter()
      paHp.type = 'highpass'
      paHp.frequency.value = 380
      paHp.Q.value = 0.75

      const paLp = ctx.createBiquadFilter()
      paLp.type = 'lowpass'
      paLp.frequency.value = 3400
      paLp.Q.value = 0.75

      const dryGain = ctx.createGain()
      dryGain.gain.value = 0.42

      const wetGain = ctx.createGain()
      wetGain.gain.value = 0.78

      const convolver = ctx.createConvolver()
      convolver.buffer = getMallImpulse(ctx)

      const makeup = ctx.createGain()
      makeup.gain.value = 1.25

      input.connect(paHp)
      paHp.connect(paLp)
      paLp.connect(dryGain)
      paLp.connect(convolver)
      convolver.connect(wetGain)

      dryGain.connect(makeup)
      wetGain.connect(makeup)
      makeup.connect(limiter)
      break
    }

    case 'clean':
    default: {
      input.connect(limiter)
      break
    }
  }

  return { input, output }
}

/**
 * Generates a short musical synth demo loop buffer so users can immediately audition
 * all 6 DSP filters even before uploading an MP3 file.
 */
function createSyntheticDemoBuffer(ctx: BaseAudioContext, durationSec = 5.0): AudioBuffer {
  const rate = ctx.sampleRate
  const len = Math.floor(rate * durationSec)
  const buf = ctx.createBuffer(2, len, rate)
  const left = buf.getChannelData(0)
  const right = buf.getChannelData(1)

  const bpm = 124
  const beatSec = 60 / bpm
  const bassNotes = [55.0, 65.41, 73.42, 61.74] // A1, C2, D2, B1
  const chordFreqs = [
    [220.0, 261.63, 329.63, 440.0],
    [261.63, 329.63, 392.0, 523.25],
    [293.66, 349.23, 440.0, 587.33],
    [246.94, 311.13, 369.99, 493.88],
  ]

  for (let i = 0; i < len; i++) {
    const t = i / rate
    const beatIdx = Math.floor(t / beatSec)
    const beatPos = (t % beatSec) / beatSec
    const barIdx = Math.floor(beatIdx / 2) % 4

    // Punchy sub-kick on every beat
    const kickPitch = 46 + 115 * Math.exp(-beatPos * 26)
    const kickEnv = Math.exp(-beatPos * 9.5)
    const kick = Math.sin(2 * Math.PI * kickPitch * beatPos * beatSec) * kickEnv * 0.48

    // Warm saw-ish bassline
    const bassFreq = bassNotes[barIdx]
    const bassEnv = Math.exp(-beatPos * 3.2) * 0.28
    const bass =
      (Math.sin(2 * Math.PI * bassFreq * t) +
        0.45 * Math.sin(2 * Math.PI * bassFreq * 2 * t) +
        0.2 * Math.sin(2 * Math.PI * bassFreq * 3 * t)) *
      bassEnv

    // Shimmering synth chord stab + high melody
    const freqs = chordFreqs[barIdx]
    const padEnv = (0.35 + 0.65 * Math.exp(-beatPos * 4.5)) * 0.085
    let padL = 0
    let padR = 0
    for (let c = 0; c < freqs.length; c++) {
      const f = freqs[c]
      padL += Math.sin(2 * Math.PI * f * t) * padEnv
      padR += Math.sin(2 * Math.PI * (f * 1.003) * t + 0.4) * padEnv
    }

    // Crisp hi-hat on 8th notes (helps hear HP metro / phone filters clearly!)
    const eighthPos = (t % (beatSec * 0.5)) / (beatSec * 0.5)
    const hatEnv = Math.exp(-eighthPos * 34) * 0.14
    const hat = (Math.random() * 2 - 1) * hatEnv

    // Smooth fade-in/out envelope
    const fadeIn = Math.min(1, t / 0.05)
    const fadeOut = Math.min(1, (durationSec - t) / 0.12)
    const env = Math.max(0, fadeIn * fadeOut)

    left[i] = Math.max(-0.95, Math.min(0.95, (kick + bass + padL + hat) * env))
    right[i] = Math.max(-0.95, Math.min(0.95, (kick + bass + padR + hat) * env))
  }

  return buf
}

/**
 * Plays a soft Apple-like glassy reveal chime at a given AudioContext timestamp.
 */
function scheduleRevealChime(ctx: BaseAudioContext, dest: AudioNode, atTime: number): void {
  const freqs = [587.33, 880.0] // D5 -> A5 fifth
  freqs.forEach((f, idx) => {
    const osc = ctx.createOscillator()
    const g = ctx.createGain()
    osc.type = 'sine'
    osc.frequency.setValueAtTime(f, atTime + idx * 0.055)
    g.gain.setValueAtTime(0.0001, atTime + idx * 0.055)
    g.gain.exponentialRampToValueAtTime(0.08, atTime + idx * 0.055 + 0.018)
    g.gain.exponentialRampToValueAtTime(0.0001, atTime + idx * 0.055 + 0.36)
    osc.connect(g)
    g.connect(dest)
    osc.start(atTime + idx * 0.055)
    osc.stop(atTime + idx * 0.055 + 0.4)
  })
}

export class QuizLiveAudioEngine {
  private ctx: AudioContext | null = null
  private analyser: AnalyserNode | null = null
  private freqData: Uint8Array<ArrayBuffer> | null = null
  private bufferCache = new Map<string, AudioBuffer>()
  private synthBuffer: AudioBuffer | null = null
  private activeSource: AudioBufferSourceNode | null = null
  private activeGain: GainNode | null = null
  private activeKey = ''
  private auditionTimer: number | null = null

  private ensureContext(): AudioContext {
    if (!this.ctx || this.ctx.state === 'closed') {
      const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
      this.ctx = new Ctor()
      this.analyser = this.ctx.createAnalyser()
      this.analyser.fftSize = 128
      this.analyser.smoothingTimeConstant = 0.78
      this.analyser.connect(this.ctx.destination)
      this.freqData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount))
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {})
    }
    return this.ctx
  }

  public async decodeAudioUrl(url: string): Promise<AudioBuffer | null> {
    if (!url) return null
    const cached = this.bufferCache.get(url)
    if (cached) return cached
    try {
      const ctx = this.ensureContext()
      const resp = await fetch(url)
      const arr = await resp.arrayBuffer()
      const decoded = await ctx.decodeAudioData(arr)
      this.bufferCache.set(url, decoded)
      return decoded
    } catch {
      return null
    }
  }

  public getCachedDuration(url: string | null | undefined): number | null {
    if (!url) return null
    const buf = this.bufferCache.get(url)
    return buf ? buf.duration : null
  }

  public stop(): void {
    if (this.auditionTimer !== null) {
      window.clearTimeout(this.auditionTimer)
      this.auditionTimer = null
    }
    this.activeKey = ''
    if (this.activeGain && this.ctx) {
      try {
        const now = this.ctx.currentTime
        this.activeGain.gain.cancelScheduledValues(now)
        this.activeGain.gain.setValueAtTime(this.activeGain.gain.value, now)
        this.activeGain.gain.linearRampToValueAtTime(0.0001, now + 0.025)
      } catch {
        // ignore
      }
    }
    const src = this.activeSource
    this.activeSource = null
    this.activeGain = null
    if (src) {
      window.setTimeout(() => {
        try {
          src.stop()
          src.disconnect()
        } catch {
          // ignore
        }
      }, 30)
    }
  }

  /**
   * Starts playing a round's DSP-filtered audio snippet in real time.
   * Uses uploaded audio if available, otherwise uses the subtle synthetic demo beat so
   * live preview immediately lets users hear each DSP scenario.
   */
  public async playRoundSnippet(params: {
    roundId: string
    audioUrl?: string | null
    startSec: number
    offsetWithinRoundSec: number
    durationSec: number
    scenarioId: QuizScenarioId
    useSyntheticFallback?: boolean
  }): Promise<void> {
    const key = `${params.roundId}:${params.scenarioId}:${params.audioUrl || 'synth'}:${Math.round(params.startSec * 10)}`
    this.stop()
    this.activeKey = key

    const ctx = this.ensureContext()
    if (!this.analyser) return

    let buffer: AudioBuffer | null = null
    if (params.audioUrl) {
      buffer = await this.decodeAudioUrl(params.audioUrl)
      if (this.activeKey !== key) return // stopped or superseded during async decode
    } else if (params.useSyntheticFallback) {
      if (!this.synthBuffer) {
        this.synthBuffer = createSyntheticDemoBuffer(ctx, ROUND_TOTAL_SEC + 0.5)
      }
      buffer = this.synthBuffer
    }

    if (!buffer) return

    const safeStart = params.audioUrl
      ? Math.max(0, Math.min(Math.max(0, buffer.duration - 0.5), params.startSec + params.offsetWithinRoundSec))
      : Math.max(0, params.offsetWithinRoundSec % Math.max(1, buffer.duration - 0.2))

    const remaining = Math.max(0.1, params.durationSec)

    const source = ctx.createBufferSource()
    source.buffer = buffer
    source.loop = true

    const envGain = ctx.createGain()
    const now = ctx.currentTime
    envGain.gain.setValueAtTime(0.001, now)
    envGain.gain.linearRampToValueAtTime(0.92, now + 0.04)

    const dsp = buildScenarioDspChain(ctx, params.scenarioId)
    source.connect(dsp.input)
    dsp.output.connect(envGain)
    envGain.connect(this.analyser)

    source.start(now, safeStart, remaining)
    this.activeSource = source
    this.activeGain = envGain
  }

  public async auditionRound(round: QuizRound, onFinished?: () => void): Promise<void> {
    await this.playRoundSnippet({
      roundId: `audition_${round.id}_${Date.now()}`,
      audioUrl: round.audioUrl,
      startSec: round.startSec,
      offsetWithinRoundSec: 0,
      durationSec: 3.4,
      scenarioId: round.scenarioId,
      useSyntheticFallback: true,
    })
    this.auditionTimer = window.setTimeout(() => {
      this.stop()
      onFinished?.()
    }, 3450)
  }

  /**
   * Plays a clean snippet of a discovered track in the Found Tracks Picker.
   */
  public async previewTrackUrl(url: string, onFinished?: () => void): Promise<void> {
    const key = `preview_${url}_${Date.now()}`
    this.stop()
    this.activeKey = key

    const ctx = this.ensureContext()
    if (!this.analyser) return

    const buffer = await this.decodeAudioUrl(url)
    if (!buffer || this.activeKey !== key) {
      onFinished?.()
      return
    }

    const startSec = detectLoudestHookStartSec(buffer, 4.5)
    const dur = Math.min(8.0, Math.max(1.0, buffer.duration - startSec))

    const src = ctx.createBufferSource()
    src.buffer = buffer

    const env = ctx.createGain()
    const now = ctx.currentTime
    env.gain.setValueAtTime(0.001, now)
    env.gain.linearRampToValueAtTime(0.9, now + 0.04)

    src.connect(env)
    env.connect(this.analyser)
    src.start(now, startSec, dur)
    this.activeSource = src
    this.activeGain = env

    this.auditionTimer = window.setTimeout(() => {
      this.stop()
      onFinished?.()
    }, Math.round(dur * 1000) + 60)
  }

  public triggerRevealChime(): void {
    try {
      const ctx = this.ensureContext()
      if (this.analyser) {
        scheduleRevealChime(ctx, this.analyser, ctx.currentTime)
      }
    } catch {
      // ignore
    }
  }

  /**
   * Returns normalized [0..1] bar heights for the canvas dot-equalizer.
   * Driven by real Web Audio AnalyserNode frequency bins when playing; smooth organic fallback when silent.
   */
  public getFrequencyLevels(barCount: number, timeSec: number, isPlaying: boolean): number[] {
    const levels = new Array<number>(barCount).fill(0)

    if (isPlaying && this.analyser && this.freqData && this.activeSource) {
      this.analyser.getByteFrequencyData(this.freqData)
      let energy = 0
      for (let i = 0; i < this.freqData.length; i++) energy += this.freqData[i]

      if (energy > 28) {
        // Symmetrical center-weighted frequency mapping across bins 1..36
        const half = Math.ceil(barCount / 2)
        for (let i = 0; i < barCount; i++) {
          const distFromCenter = Math.abs(i - (barCount - 1) / 2) / Math.max(1, half)
          const bin = Math.min(
            this.freqData.length - 1,
            Math.max(1, Math.floor(1 + distFromCenter * 24)),
          )
          const raw = this.freqData[bin] / 255
          const shaped = Math.pow(raw, 0.82) * (1 - distFromCenter * 0.25)
          levels[i] = Math.max(0.12, Math.min(1, shaped * 1.15))
        }
        return levels
      }
    }

    // Smooth synthetic rhythm fallback (for paused preview or silent rounds)
    for (let i = 0; i < barCount; i++) {
      const norm = i / Math.max(1, barCount - 1)
      const centerWeight = 1 - Math.abs(norm - 0.5) * 1.15
      const speed = isPlaying ? 1.0 : 0.45
      const wave1 = Math.sin(timeSec * 7.2 * speed + i * 0.62) * 0.5 + 0.5
      const wave2 = Math.cos(timeSec * 11.4 * speed - i * 0.95) * 0.5 + 0.5
      const beat = Math.pow(Math.sin(timeSec * Math.PI * 2.05) * 0.5 + 0.5, 2)
      const amp = (0.18 + (wave1 * 0.45 + wave2 * 0.35) * (0.45 + beat * 0.55)) * Math.max(0.25, centerWeight)
      levels[i] = Math.max(0.1, Math.min(0.95, amp))
    }
    return levels
  }

  public dispose(): void {
    this.stop()
    this.bufferCache.clear()
    this.synthBuffer = null
    if (this.ctx && this.ctx.state !== 'closed') {
      this.ctx.close().catch(() => {})
    }
    this.ctx = null
    this.analyser = null
    this.freqData = null
  }
}

export interface ExportAudioSession {
  stream: MediaStream
  getFrequencyLevels: (barCount: number, timeSec: number) => number[]
  startAt: () => number
  stop: () => void
}

/**
 * Prepares a dedicated real-time Web Audio graph with MediaStreamAudioDestinationNode
 * that bakes each round's DSP-filtered audio snippet + reveal chimes directly into MediaRecorder.
 */
export async function createExportAudioSession(
  rounds: QuizRound[],
): Promise<ExportAudioSession> {
  const Ctor = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
  const ctx = new Ctor()
  if (ctx.state === 'suspended') {
    await ctx.resume()
  }

  const dest = ctx.createMediaStreamDestination()
  const analyser = ctx.createAnalyser()
  analyser.fftSize = 128
  analyser.smoothingTimeConstant = 0.78
  analyser.connect(dest)

  const freqData = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount))

  // Pre-decode all uploaded round audio files
  const decodedMap = new Map<string, AudioBuffer>()
  for (const r of rounds) {
    if (r.audioUrl && !decodedMap.has(r.audioUrl)) {
      try {
        const resp = await fetch(r.audioUrl)
        const arr = await resp.arrayBuffer()
        const buf = await ctx.decodeAudioData(arr)
        decodedMap.set(r.audioUrl, buf)
      } catch {
        // fallback to synth if unreadable
      }
    }
  }

  const synthFallback = createSyntheticDemoBuffer(ctx, ROUND_TOTAL_SEC + 0.4)
  const scheduledSources: AudioScheduledSourceNode[] = []

  const totalSec = rounds.length * ROUND_TOTAL_SEC + OUTRO_SEC

  const startAt = (): number => {
    const baseTime = ctx.currentTime + 0.06

    // Keep-alive near-silent carrier so MediaRecorder audio track stays rock solid even during Outro
    const keepAlive = ctx.createOscillator()
    const keepGain = ctx.createGain()
    keepAlive.frequency.value = 40
    keepGain.gain.value = 0.00001
    keepAlive.connect(keepGain)
    keepGain.connect(dest)
    keepAlive.start(baseTime)
    keepAlive.stop(baseTime + totalSec + 0.25)
    scheduledSources.push(keepAlive)

    rounds.forEach((round, idx) => {
      const roundStart = baseTime + idx * ROUND_TOTAL_SEC
      const roundEnd = roundStart + ROUND_TOTAL_SEC
      const buf = (round.audioUrl && decodedMap.get(round.audioUrl)) || synthFallback

      const src = ctx.createBufferSource()
      src.buffer = buf
      src.loop = true

      const safeOffset = round.audioUrl
        ? Math.max(0, Math.min(Math.max(0, buf.duration - 0.5), round.startSec))
        : 0

      const env = ctx.createGain()
      env.gain.setValueAtTime(0.001, roundStart)
      env.gain.linearRampToValueAtTime(0.92, roundStart + 0.05)
      env.gain.setValueAtTime(0.92, roundEnd - 0.16)
      env.gain.linearRampToValueAtTime(0.001, roundEnd)

      const dsp = buildScenarioDspChain(ctx, round.scenarioId)
      src.connect(dsp.input)
      dsp.output.connect(env)
      env.connect(analyser)

      src.start(roundStart, safeOffset, ROUND_TOTAL_SEC)
      scheduledSources.push(src)

      // Subtle reveal chime right at 3.0s reveal mark
      scheduleRevealChime(ctx, analyser, roundStart + ROUND_GUESS_SEC)
    })

    return baseTime
  }

  const getFrequencyLevels = (barCount: number, timeSec: number): number[] => {
    const levels = new Array<number>(barCount).fill(0)
    analyser.getByteFrequencyData(freqData)
    let energy = 0
    for (let i = 0; i < freqData.length; i++) energy += freqData[i]

    if (energy > 24) {
      const half = Math.ceil(barCount / 2)
      for (let i = 0; i < barCount; i++) {
        const dist = Math.abs(i - (barCount - 1) / 2) / Math.max(1, half)
        const bin = Math.min(freqData.length - 1, Math.max(1, Math.floor(1 + dist * 24)))
        const shaped = Math.pow(freqData[bin] / 255, 0.82) * (1 - dist * 0.24)
        levels[i] = Math.max(0.12, Math.min(1, shaped * 1.15))
      }
      return levels
    }

    for (let i = 0; i < barCount; i++) {
      const norm = i / Math.max(1, barCount - 1)
      const cw = 1 - Math.abs(norm - 0.5) * 1.1
      const w = Math.sin(timeSec * 8 + i * 0.65) * 0.5 + 0.5
      levels[i] = Math.max(0.1, Math.min(0.85, (0.2 + w * 0.55) * Math.max(0.25, cw)))
    }
    return levels
  }

  const stop = () => {
    scheduledSources.forEach((s) => {
      try {
        s.stop()
        s.disconnect()
      } catch {
        // ignore
      }
    })
    if (ctx.state !== 'closed') {
      ctx.close().catch(() => {})
    }
  }

  return {
    stream: dest.stream,
    getFrequencyLevels,
    startAt,
    stop,
  }
}
