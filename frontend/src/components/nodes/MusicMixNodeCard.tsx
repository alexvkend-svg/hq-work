import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ChevronDown,
  Download,
  Loader2,
  Music2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Upload,
  Volume2,
  VolumeX,
} from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { API_BASE, apiRequest } from '../../services/api'
import { sound } from '../../services/sound'

export interface MixSearchItem {
  id: string
  title: string
  artist: string
  coverUrl: string
  previewUrl: string
  sourceUrl: string
  durationSec?: number | null
  source?: string
}

export interface MixPreparedTrack {
  id: string
  cacheKey: string
  title: string
  artist: string
  coverUrl: string
  audioUrl: string
  durationSec: number
  displayDurationSec?: number
  bpm: number
  camelotKey: string
  peaks: number[]
  isFull?: boolean
  canLoadFull?: boolean
  previewUrl?: string
  sourceUrl?: string
}

type MixPreset = 'auto' | 'fade' | 'rise' | 'blend'
type VolumeCurveMode = 'overlap' | 'crossfade' | 'cut'
type EqCurveMode = 'end-bass-swap' | 'mid-swap' | 'smooth-eq' | 'flat'
type EffectCurveMode = 'low-pass' | 'high-pass' | 'echo-wash' | 'none'

interface MixSettings {
  bars: 2 | 4 | 8 | 16
  preset: MixPreset
  volume: VolumeCurveMode
  eq: EqCurveMode
  effect: EffectCurveMode
  bpmSync: boolean
}

interface MusicMixNodeCardProps {
  node: WorkspaceNode
  onDelete: (id: string) => void
}

const PRESET_MAP: Record<MixPreset, { volume: VolumeCurveMode; eq: EqCurveMode; effect: EffectCurveMode }> = {
  auto: { volume: 'overlap', eq: 'end-bass-swap', effect: 'low-pass' },
  fade: { volume: 'crossfade', eq: 'flat', effect: 'none' },
  rise: { volume: 'overlap', eq: 'end-bass-swap', effect: 'high-pass' },
  blend: { volume: 'crossfade', eq: 'smooth-eq', effect: 'low-pass' },
}

const VOLUME_LABELS: Record<VolumeCurveMode, string> = {
  overlap: 'Overlap',
  crossfade: 'Crossfade',
  cut: 'Cut',
}

const EQ_LABELS: Record<EqCurveMode, string> = {
  'end-bass-swap': 'End bass swap',
  'mid-swap': 'Mid swap',
  'smooth-eq': 'Smooth EQ',
  flat: 'Flat',
}

const EFFECT_LABELS: Record<EffectCurveMode, string> = {
  'low-pass': 'Low pass...',
  'high-pass': 'High pass',
  'echo-wash': 'Echo wash',
  none: 'None',
}

const BAR_OPTIONS: (2 | 4 | 8 | 16)[] = [2, 4, 8, 16]

function resolveUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) return url
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

function formatDuration(sec?: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return '0:30'
  const total = Math.round(sec)
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

function encodeWavFromAudioBuffer(buffer: AudioBuffer): Blob {
  const numChannels = Math.min(2, buffer.numberOfChannels || 1)
  const sampleRate = buffer.sampleRate
  const length = buffer.length
  const dataBytes = length * numChannels * 2
  const wav = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(wav)

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i))
  }
  writeStr(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  writeStr(8, 'WAVE')
  writeStr(12, 'fmt ')
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, numChannels, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * numChannels * 2, true)
  view.setUint16(32, numChannels * 2, true)
  view.setUint16(34, 16, true)
  writeStr(36, 'data')
  view.setUint32(40, dataBytes, true)

  const chs = Array.from({ length: numChannels }, (_, i) => buffer.getChannelData(i))
  let offset = 44
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++) {
      const sample = Math.max(-1, Math.min(1, chs[c][i]))
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
      offset += 2
    }
  }
  return new Blob([wav], { type: 'audio/wav' })
}

function scheduleMixGraph(
  ctx: BaseAudioContext,
  dest: AudioNode,
  bufA: AudioBuffer | null,
  bufB: AudioBuffer | null,
  trackA: MixPreparedTrack | null,
  trackB: MixPreparedTrack | null,
  settings: MixSettings,
  startAtOffsetSec: number,
  t0: number,
): { totalTimelineSec: number; leadSec: number; transSec: number; stopSources: () => void } {
  const refBpm = trackA?.bpm || trackB?.bpm || 124
  const durA = bufA?.duration || 0
  const durB = bufB?.duration || 0

  if (bufA && !bufB) {
    const srcA = ctx.createBufferSource()
    srcA.buffer = bufA
    srcA.connect(dest)
    const offset = Math.max(0, Math.min(durA - 0.1, startAtOffsetSec))
    srcA.start(t0, offset)
    return {
      totalTimelineSec: durA,
      leadSec: 0,
      transSec: durA,
      stopSources: () => {
        try {
          srcA.stop()
        } catch {
          // ignore
        }
      },
    }
  }

  if (!bufA && bufB) {
    const srcB = ctx.createBufferSource()
    srcB.buffer = bufB
    srcB.connect(dest)
    const offset = Math.max(0, Math.min(durB - 0.1, startAtOffsetSec))
    srcB.start(t0, offset)
    return {
      totalTimelineSec: durB,
      leadSec: 0,
      transSec: durB,
      stopSources: () => {
        try {
          srcB.stop()
        } catch {
          // ignore
        }
      },
    }
  }

  if (!bufA || !bufB) {
    return { totalTimelineSec: 12, leadSec: 3, transSec: 6, stopSources: () => {} }
  }

  const rateB =
    settings.bpmSync && trackA?.bpm && trackB?.bpm
      ? Math.max(0.84, Math.min(1.18, trackA.bpm / trackB.bpm))
      : 1.0
  const effectiveDurB = durB / rateB

  const rawTrans = (settings.bars * 4 * 60) / Math.max(70, refBpm)
  const transSec = Math.max(2.5, Math.min(rawTrans, durA * 0.65, effectiveDurB * 0.65))

  // Choose strong section inside Track A so transition showcases a live drop/blend
  const aShowcaseStart = Math.max(0, Math.min(durA - transSec - 2.5, durA * 0.25))
  const leadSec = Math.min(3.5, Math.max(1.5, durA - transSec - aShowcaseStart))
  const tailSec = Math.min(4.5, Math.max(2.0, effectiveDurB - transSec))
  const totalTimelineSec = leadSec + transSec + tailSec

  const playbackPos = Math.max(0, Math.min(totalTimelineSec - 0.15, startAtOffsetSec))
  const aStartOffset = aShowcaseStart + playbackPos
  const transStartInCtx = t0 + (leadSec - playbackPos)
  const transEndInCtx = transStartInCtx + transSec

  const createdSources: AudioBufferSourceNode[] = []

  // --- DECK A ---
  if (aStartOffset < aShowcaseStart + leadSec + transSec) {
    const srcA = ctx.createBufferSource()
    srcA.buffer = bufA
    const eqA = ctx.createBiquadFilter()
    eqA.type = 'lowshelf'
    eqA.frequency.value = 220
    eqA.gain.value = 0

    const fxA = ctx.createBiquadFilter()
    fxA.type = settings.effect === 'high-pass' ? 'highpass' : 'lowpass'
    fxA.frequency.value = settings.effect === 'high-pass' ? 20 : 18500
    fxA.Q.value = 0.85

    const gainA = ctx.createGain()
    gainA.gain.value = 1.0

    srcA.connect(eqA)
    eqA.connect(fxA)
    fxA.connect(gainA)
    gainA.connect(dest)

    // Volume automation for A
    const tS = Math.max(t0, transStartInCtx)
    const tE = Math.max(tS + 0.05, transEndInCtx)
    if (playbackPos >= leadSec + transSec) {
      gainA.gain.setValueAtTime(0, t0)
    } else {
      if (settings.volume === 'overlap') {
        const knee = transStartInCtx + transSec * 0.68
        if (t0 < knee) {
          gainA.gain.setValueAtTime(1.0, t0)
          gainA.gain.setValueAtTime(1.0, Math.max(t0, knee))
        } else {
          const frac = Math.min(1, (t0 - knee) / Math.max(0.1, transEndInCtx - knee))
          gainA.gain.setValueAtTime(1.0 - frac, t0)
        }
        gainA.gain.linearRampToValueAtTime(0.0, tE)
      } else if (settings.volume === 'cut') {
        const mid = transStartInCtx + transSec * 0.5
        if (t0 < mid) {
          gainA.gain.setValueAtTime(1.0, t0)
          gainA.gain.setValueAtTime(1.0, Math.max(t0, mid - 0.04))
          gainA.gain.linearRampToValueAtTime(0.0, Math.max(t0 + 0.02, mid + 0.04))
        } else {
          gainA.gain.setValueAtTime(0.0, t0)
        }
      } else {
        // Crossfade
        const fracStart = playbackPos > leadSec ? Math.min(1, (playbackPos - leadSec) / transSec) : 0
        gainA.gain.setValueAtTime(Math.cos(fracStart * Math.PI * 0.5), t0)
        if (transStartInCtx > t0) gainA.gain.setValueAtTime(1.0, transStartInCtx)
        gainA.gain.linearRampToValueAtTime(0.0, tE)
      }

      // EQ automation for A
      if (settings.eq === 'end-bass-swap') {
        const swap = transStartInCtx + transSec * 0.72
        if (t0 < swap) {
          eqA.gain.setValueAtTime(0, t0)
          eqA.gain.setValueAtTime(0, Math.max(t0, swap))
          eqA.gain.linearRampToValueAtTime(-24, Math.min(tE, swap + transSec * 0.14))
        } else {
          eqA.gain.setValueAtTime(-24, t0)
        }
      } else if (settings.eq === 'mid-swap') {
        const mid = transStartInCtx + transSec * 0.5
        if (t0 < mid) {
          eqA.gain.setValueAtTime(0, t0)
          eqA.gain.setValueAtTime(0, Math.max(t0, mid - 0.1))
          eqA.gain.linearRampToValueAtTime(-24, mid + 0.15)
        } else {
          eqA.gain.setValueAtTime(-24, t0)
        }
      } else if (settings.eq === 'smooth-eq') {
        eqA.gain.setValueAtTime(0, tS)
        eqA.gain.linearRampToValueAtTime(-22, tE)
      }

      // Effects automation for A
      if (settings.effect === 'low-pass') {
        fxA.frequency.setValueAtTime(18500, tS)
        fxA.frequency.exponentialRampToValueAtTime(420, tE)
      } else if (settings.effect === 'high-pass') {
        fxA.frequency.setValueAtTime(24, tS)
        fxA.frequency.exponentialRampToValueAtTime(1500, tE)
      } else if (settings.effect === 'echo-wash') {
        const delay = ctx.createDelay(1.0)
        delay.delayTime.value = Math.max(0.12, 30 / Math.max(70, refBpm))
        const fb = ctx.createGain()
        fb.gain.value = 0.36
        const wet = ctx.createGain()
        wet.gain.setValueAtTime(0.0, tS)
        wet.gain.linearRampToValueAtTime(0.45, transStartInCtx + transSec * 0.6)
        wet.gain.linearRampToValueAtTime(0.0, tE)
        fxA.connect(delay)
        delay.connect(fb)
        fb.connect(delay)
        delay.connect(wet)
        wet.connect(dest)
      }
    }

    const playDurA = Math.max(0.05, aShowcaseStart + leadSec + transSec - aStartOffset)
    srcA.start(t0, aStartOffset, Math.min(durA - aStartOffset, playDurA))
    createdSources.push(srcA)
  }

  // --- DECK B ---
  const bContextStart = Math.max(t0, transStartInCtx)
  const bOffsetRaw = playbackPos > leadSec ? (playbackPos - leadSec) * rateB : 0
  if (bOffsetRaw < durB - 0.1) {
    const srcB = ctx.createBufferSource()
    srcB.buffer = bufB
    srcB.playbackRate.value = rateB

    const eqB = ctx.createBiquadFilter()
    eqB.type = 'lowshelf'
    eqB.frequency.value = 220
    eqB.gain.value = 0

    const fxB = ctx.createBiquadFilter()
    fxB.type = 'lowpass'
    fxB.frequency.value = 18500
    fxB.Q.value = 0.85

    const gainB = ctx.createGain()
    gainB.gain.value = 0

    srcB.connect(eqB)
    eqB.connect(fxB)
    fxB.connect(gainB)
    gainB.connect(dest)

    const tE = Math.max(bContextStart + 0.05, transEndInCtx)
    if (playbackPos >= leadSec + transSec) {
      gainB.gain.setValueAtTime(1.0, t0)
      eqB.gain.setValueAtTime(0, t0)
      fxB.frequency.setValueAtTime(18500, t0)
    } else {
      if (settings.volume === 'overlap') {
        const riseEnd = transStartInCtx + transSec * 0.35
        if (bContextStart < riseEnd) {
          gainB.gain.setValueAtTime(0.0, bContextStart)
          gainB.gain.linearRampToValueAtTime(1.0, Math.max(bContextStart + 0.05, riseEnd))
        } else {
          gainB.gain.setValueAtTime(1.0, bContextStart)
        }
      } else if (settings.volume === 'cut') {
        const mid = transStartInCtx + transSec * 0.5
        if (bContextStart < mid) {
          gainB.gain.setValueAtTime(0.0, bContextStart)
          gainB.gain.setValueAtTime(0.0, Math.max(bContextStart, mid - 0.03))
          gainB.gain.linearRampToValueAtTime(1.0, Math.max(bContextStart + 0.03, mid + 0.03))
        } else {
          gainB.gain.setValueAtTime(1.0, bContextStart)
        }
      } else {
        const fracStart = playbackPos > leadSec ? Math.min(1, (playbackPos - leadSec) / transSec) : 0
        gainB.gain.setValueAtTime(Math.sin(fracStart * Math.PI * 0.5), bContextStart)
        gainB.gain.linearRampToValueAtTime(1.0, tE)
      }

      if (settings.eq === 'end-bass-swap') {
        const swap = transStartInCtx + transSec * 0.72
        if (bContextStart < swap) {
          eqB.gain.setValueAtTime(-24, bContextStart)
          eqB.gain.setValueAtTime(-24, Math.max(bContextStart, swap))
          eqB.gain.linearRampToValueAtTime(0, Math.min(tE, swap + transSec * 0.14))
        } else {
          eqB.gain.setValueAtTime(0, bContextStart)
        }
      } else if (settings.eq === 'mid-swap') {
        const mid = transStartInCtx + transSec * 0.5
        if (bContextStart < mid) {
          eqB.gain.setValueAtTime(-24, bContextStart)
          eqB.gain.setValueAtTime(-24, Math.max(bContextStart, mid - 0.1))
          eqB.gain.linearRampToValueAtTime(0, mid + 0.15)
        } else {
          eqB.gain.setValueAtTime(0, bContextStart)
        }
      } else if (settings.eq === 'smooth-eq') {
        eqB.gain.setValueAtTime(-20, bContextStart)
        eqB.gain.linearRampToValueAtTime(0, tE)
      }

      if (settings.effect === 'low-pass') {
        fxB.frequency.setValueAtTime(650, bContextStart)
        fxB.frequency.exponentialRampToValueAtTime(18500, tE)
      } else if (settings.effect === 'high-pass') {
        fxB.type = 'highpass'
        fxB.frequency.setValueAtTime(420, bContextStart)
        fxB.frequency.exponentialRampToValueAtTime(24, tE)
      }
    }

    const remTime = Math.max(0.1, totalTimelineSec - playbackPos - Math.max(0, bContextStart - t0))
    srcB.start(bContextStart, bOffsetRaw, Math.min(durB - bOffsetRaw, remTime * rateB))
    createdSources.push(srcB)
  }

  return {
    totalTimelineSec,
    leadSec,
    transSec,
    stopSources: () => {
      for (const s of createdSources) {
        try {
          s.stop()
        } catch {
          // ignore
        }
      }
    },
  }
}

export const MusicMixNodeCard: React.FC<MusicMixNodeCardProps> = ({ node, onDelete }) => {
  // Deck A (Top) & Deck B (Bottom) search + prepared tracks
  const [queryA, setQueryA] = useState('')
  const [resultsA, setResultsA] = useState<MixSearchItem[]>([])
  const [searchingA, setSearchingA] = useState(false)
  const [loadingA, setLoadingA] = useState(false)
  const [trackA, setTrackA] = useState<MixPreparedTrack | null>(null)
  const [errorA, setErrorA] = useState('')

  const [queryB, setQueryB] = useState('')
  const [resultsB, setResultsB] = useState<MixSearchItem[]>([])
  const [searchingB, setSearchingB] = useState(false)
  const [loadingB, setLoadingB] = useState(false)
  const [trackB, setTrackB] = useState<MixPreparedTrack | null>(null)
  const [errorB, setErrorB] = useState('')

  const [settings, setSettings] = useState<MixSettings>({
    bars: 4,
    preset: 'rise',
    ...PRESET_MAP.rise,
    bpmSync: true,
  })

  const [playing, setPlaying] = useState(false)
  const [playRatio, setPlayRatio] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [masterVolume, setMasterVolume] = useState<number>(() => {
    try {
      const saved = localStorage.getItem('hq_music_mix_volume_v1')
      if (saved !== null) {
        const n = Number(saved)
        if (Number.isFinite(n) && n >= 0 && n <= 100) return n
      }
    } catch {
      // ignore
    }
    return 80
  })
  const [masterMuted, setMasterMuted] = useState(false)

  const bufARef = useRef<AudioBuffer | null>(null)
  const bufBRef = useRef<AudioBuffer | null>(null)
  const audioCtxRef = useRef<AudioContext | null>(null)
  const masterGainRef = useRef<GainNode | null>(null)
  const stopPlaybackRef = useRef<(() => void) | null>(null)
  const rafRef = useRef<number | null>(null)
  const fileARef = useRef<HTMLInputElement | null>(null)
  const fileBRef = useRef<HTMLInputElement | null>(null)

  const getAudioContext = (): AudioContext => {
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const Ctx = window.AudioContext || (window as any).webkitAudioContext
      audioCtxRef.current = new Ctx()
    }
    if (audioCtxRef.current.state === 'suspended') {
      audioCtxRef.current.resume().catch(() => {})
    }
    return audioCtxRef.current
  }

  const stopMix = () => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }
    if (stopPlaybackRef.current) {
      stopPlaybackRef.current()
      stopPlaybackRef.current = null
    }
    masterGainRef.current = null
    setPlaying(false)
  }

  useEffect(() => {
    return () => {
      stopMix()
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {})
      }
    }
  }, [])

  const decodeAudioForDeck = async (audioUrl: string): Promise<AudioBuffer> => {
    const ctx = getAudioContext()
    const res = await fetch(resolveUrl(audioUrl))
    if (!res.ok) throw new Error('Не удалось загрузить аудиофайл')
    const arr = await res.arrayBuffer()
    return await ctx.decodeAudioData(arr)
  }

  const runSearch = async (deck: 'A' | 'B') => {
    const q = (deck === 'A' ? queryA : queryB).trim()
    if (!q) return
    if (deck === 'A') {
      setSearchingA(true)
      setErrorA('')
    } else {
      setSearchingB(true)
      setErrorB('')
    }
    try {
      const res = await apiRequest<{ ok: boolean; tracks: MixSearchItem[] }>(
        `/api/music-mix/search?q=${encodeURIComponent(q)}&limit=18`,
      )
      const list = res.tracks || []
      if (deck === 'A') {
        setResultsA(list)
        if (!list.length) setErrorA('Ничего не найдено — попробуйте другой запрос')
      } else {
        setResultsB(list)
        if (!list.length) setErrorB('Ничего не найдено — попробуйте другой запрос')
      }
    } catch (err: any) {
      const msg = err?.message || 'Ошибка поиска'
      if (deck === 'A') setErrorA(msg)
      else setErrorB(msg)
    } finally {
      if (deck === 'A') setSearchingA(false)
      else setSearchingB(false)
    }
  }

  const selectTrack = async (deck: 'A' | 'B', item: MixSearchItem, fullMode = false) => {
    stopMix()
    setPlayRatio(0)
    if (deck === 'A') {
      setLoadingA(true)
      setErrorA('')
    } else {
      setLoadingB(true)
      setErrorB('')
    }
    try {
      const res = await apiRequest<{ ok: boolean; track: MixPreparedTrack }>('/api/music-mix/prepare', {
        method: 'POST',
        body: JSON.stringify({
          trackId: item.id,
          title: item.title,
          artist: item.artist,
          coverUrl: item.coverUrl || '',
          previewUrl: item.previewUrl || '',
          sourceUrl: item.sourceUrl || '',
          durationSec: item.durationSec || null,
          fullMode,
        }),
      })
      const prepared = res.track
      const decoded = await decodeAudioForDeck(prepared.audioUrl)
      if (deck === 'A') {
        bufARef.current = decoded
        setTrackA(prepared)
        setResultsA([])
      } else {
        bufBRef.current = decoded
        setTrackB(prepared)
        setResultsB([])
      }
      sound.play('toggleOn')
    } catch (err: any) {
      const msg = err?.message || 'Не удалось загрузить трек'
      if (deck === 'A') setErrorA(msg)
      else setErrorB(msg)
    } finally {
      if (deck === 'A') setLoadingA(false)
      else setLoadingB(false)
    }
  }

  const handleUploadTrack = async (deck: 'A' | 'B', file: File) => {
    stopMix()
    setPlayRatio(0)
    if (deck === 'A') {
      setLoadingA(true)
      setErrorA('')
    } else {
      setLoadingB(true)
      setErrorB('')
    }
    try {
      const form = new FormData()
      form.append('file', file)
      const resp = await fetch(`${API_BASE}/api/music-mix/upload`, { method: 'POST', body: form })
      if (!resp.ok) throw new Error('Ошибка загрузки аудиофайла')
      const data = await resp.json()
      const prepared: MixPreparedTrack = data.track
      const decoded = await decodeAudioForDeck(prepared.audioUrl)
      if (deck === 'A') {
        bufARef.current = decoded
        setTrackA(prepared)
        setResultsA([])
      } else {
        bufBRef.current = decoded
        setTrackB(prepared)
        setResultsB([])
      }
      sound.play('toggleOn')
    } catch (err: any) {
      const msg = err?.message || 'Ошибка файла'
      if (deck === 'A') setErrorA(msg)
      else setErrorB(msg)
    } finally {
      if (deck === 'A') setLoadingA(false)
      else setLoadingB(false)
    }
  }

  const resetDeck = (deck: 'A' | 'B') => {
    stopMix()
    setPlayRatio(0)
    sound.playClick()
    if (deck === 'A') {
      bufARef.current = null
      setTrackA(null)
      setQueryA('')
      setResultsA([])
      setErrorA('')
    } else {
      bufBRef.current = null
      setTrackB(null)
      setQueryB('')
      setResultsB([])
      setErrorB('')
    }
  }

  const playMix = (startRatio = playRatio) => {
    const bufA = bufARef.current
    const bufB = bufBRef.current
    if (!bufA && !bufB) return

    stopMix()
    const ctx = getAudioContext()
    const comp = ctx.createDynamicsCompressor()
    comp.threshold.value = -8
    comp.ratio.value = 3
    const masterGain = ctx.createGain()
    masterGain.gain.value = masterMuted ? 0 : masterVolume / 100
    comp.connect(masterGain)
    masterGain.connect(ctx.destination)
    masterGainRef.current = masterGain

    // First compute timeline length with offset=0
    const probe = scheduleMixGraph(
      ctx,
      comp,
      bufA,
      bufB,
      trackA,
      trackB,
      settings,
      0,
      ctx.currentTime + 1000,
    )
    probe.stopSources()

    const safeRatio = startRatio >= 0.98 ? 0 : Math.max(0, Math.min(0.97, startRatio))
    const startOffset = safeRatio * probe.totalTimelineSec
    const t0 = ctx.currentTime + 0.03
    const active = scheduleMixGraph(ctx, comp, bufA, bufB, trackA, trackB, settings, startOffset, t0)

    stopPlaybackRef.current = active.stopSources
    setPlaying(true)

    const tick = () => {
      const elapsed = Math.max(0, ctx.currentTime - t0) + startOffset
      const ratio = Math.min(1, elapsed / Math.max(0.2, active.totalTimelineSec))
      setPlayRatio(ratio)
      if (ratio >= 1) {
        stopMix()
        setPlayRatio(0)
        return
      }
      rafRef.current = requestAnimationFrame(tick)
    }
    rafRef.current = requestAnimationFrame(tick)
  }

  // Hot-reload active mix when curve/bars/sync changes mid-playback
  useEffect(() => {
    if (playing) {
      playMix(playRatio)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.bars, settings.volume, settings.eq, settings.effect, settings.bpmSync])

  // Smooth real-time master volume update without restarting playback
  useEffect(() => {
    try {
      localStorage.setItem('hq_music_mix_volume_v1', String(masterVolume))
    } catch {
      // ignore
    }
    const gainNode = masterGainRef.current
    const ctx = audioCtxRef.current
    if (gainNode && ctx && ctx.state !== 'closed') {
      const target = masterMuted ? 0 : Math.max(0, Math.min(1, masterVolume / 100))
      gainNode.gain.setTargetAtTime(target, ctx.currentTime, 0.02)
    }
  }, [masterVolume, masterMuted])

  const exportMixedWav = async () => {
    const bufA = bufARef.current
    const bufB = bufBRef.current
    if ((!bufA && !bufB) || exporting) return
    setExporting(true)
    sound.playClick()
    try {
      const sampleRate = 44100
      const liveCtx = getAudioContext()
      const probeComp = liveCtx.createGain()
      const probe = scheduleMixGraph(
        liveCtx,
        probeComp,
        bufA,
        bufB,
        trackA,
        trackB,
        settings,
        0,
        liveCtx.currentTime + 1000,
      )
      probe.stopSources()

      const lengthFrames = Math.max(sampleRate, Math.ceil(probe.totalTimelineSec * sampleRate))
      const offline = new OfflineAudioContext(2, lengthFrames, sampleRate)
      const comp = offline.createDynamicsCompressor()
      comp.threshold.value = -8
      comp.ratio.value = 3
      comp.connect(offline.destination)

      scheduleMixGraph(offline, comp, bufA, bufB, trackA, trackB, settings, 0, 0)
      const rendered = await offline.startRendering()
      const blob = encodeWavFromAudioBuffer(rendered)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      const nameA = trackA?.title || 'TrackA'
      const nameB = trackB?.title || 'TrackB'
      a.href = url
      a.download = `${nameA} x ${nameB} (OBHOD Mix).wav`.replace(/[\\/:*?"<>|]/g, '')
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 4000)
      sound.play('toggleOn')
    } finally {
      setExporting(false)
    }
  }

  const applyPreset = (preset: MixPreset) => {
    sound.playClick()
    setSettings((prev) => ({
      ...prev,
      preset,
      ...PRESET_MAP[preset],
    }))
  }

  const cycleVolume = () => {
    const order: VolumeCurveMode[] = ['overlap', 'crossfade', 'cut']
    const next = order[(order.indexOf(settings.volume) + 1) % order.length]
    sound.playClick()
    setSettings((p) => ({ ...p, volume: next }))
  }

  const cycleEq = () => {
    const order: EqCurveMode[] = ['end-bass-swap', 'mid-swap', 'smooth-eq', 'flat']
    const next = order[(order.indexOf(settings.eq) + 1) % order.length]
    sound.playClick()
    setSettings((p) => ({ ...p, eq: next }))
  }

  const cycleEffect = () => {
    const order: EffectCurveMode[] = ['low-pass', 'high-pass', 'echo-wash', 'none']
    const next = order[(order.indexOf(settings.effect) + 1) % order.length]
    sound.playClick()
    setSettings((p) => ({ ...p, effect: next }))
  }

  const cycleBars = () => {
    const next = BAR_OPTIONS[(BAR_OPTIONS.indexOf(settings.bars) + 1) % BAR_OPTIONS.length]
    sound.playClick()
    setSettings((p) => ({ ...p, bars: next }))
  }

  // Compute dynamic SVG automation curve paths matching the active transition controls (x: 0..100, y: 0..100)
  const curvePaths = useMemo(() => {
    // Overlap zone spans x = 22..82
    const x0 = 22
    const xMid = 52
    const xSwap = 68
    const x1 = 82

    // Volume (sky-blue)
    let volA = `M 0 12 L ${xSwap} 12 C 74 12, 77 45, ${x1} 45 L 100 45`
    let volB = `M 0 92 L ${x0} 92 C 28 92, 34 55, 42 55 L 100 55`
    if (settings.volume === 'crossfade') {
      volA = `M 0 12 L ${x0} 12 C 42 12, 62 45, ${x1} 45 L 100 45`
      volB = `M 0 92 L ${x0} 92 C 42 92, 62 55, ${x1} 55 L 100 55`
    } else if (settings.volume === 'cut') {
      volA = `M 0 12 L ${xMid - 1} 12 L ${xMid + 1} 45 L 100 45`
      volB = `M 0 92 L ${xMid - 1} 92 L ${xMid + 1} 55 L 100 55`
    }

    // EQ (amber-gold)
    let eqA = `M 0 16 L ${xSwap} 16 C 72 16, 74 42, ${xSwap + 10} 42 L 100 42`
    let eqB = `M 0 88 L ${xSwap} 88 C 72 88, 74 58, ${xSwap + 10} 58 L 100 58`
    if (settings.eq === 'mid-swap') {
      eqA = `M 0 16 L ${xMid - 4} 16 L ${xMid + 4} 42 L 100 42`
      eqB = `M 0 88 L ${xMid - 4} 88 L ${xMid + 4} 58 L 100 58`
    } else if (settings.eq === 'smooth-eq') {
      eqA = `M 0 16 L ${x0} 16 C 45 16, 60 42, ${x1} 42 L 100 42`
      eqB = `M 0 88 L ${x0} 88 C 45 88, 60 58, ${x1} 58 L 100 58`
    } else if (settings.eq === 'flat') {
      eqA = ''
      eqB = ''
    }

    // Effects (orchid-purple)
    let fxCurve = `M ${x0} 90 C 46 90, 48 22, ${x1} 22`
    if (settings.effect === 'high-pass') {
      fxCurve = `M ${x0} 18 C 48 18, 52 84, ${x1} 84`
    } else if (settings.effect === 'echo-wash') {
      fxCurve = `M ${x0} 88 Q 52 24, ${x1} 88`
    } else if (settings.effect === 'none') {
      fxCurve = ''
    }

    return { volA, volB, eqA, eqB, fxCurve }
  }, [settings.volume, settings.eq, settings.effect])

  const placeholderPeaks = useMemo(
    () => Array.from({ length: 64 }, (_, i) => 0.16 + 0.14 * Math.abs(Math.sin(i * 0.45))),
    [],
  )
  const peaksA = useMemo(() => {
    const src = trackA?.peaks?.length ? trackA.peaks : placeholderPeaks
    const out: number[] = []
    for (let i = 0; i < 64; i++) out.push(src[Math.floor((i / 64) * src.length)] ?? 0.2)
    return out
  }, [trackA?.peaks, placeholderPeaks])
  const peaksB = useMemo(() => {
    const src = trackB?.peaks?.length ? trackB.peaks : placeholderPeaks
    const out: number[] = []
    for (let i = 0; i < 64; i++) out.push(src[Math.floor((i / 64) * src.length)] ?? 0.2)
    return out
  }, [trackB?.peaks, placeholderPeaks])

  const activeHeroTrack = trackB || trackA
  const canPlay = Boolean(bufARef.current || bufBRef.current)

  return (
    <div
      className="flex flex-col gap-2 text-xs h-full min-h-0 overflow-y-auto nowheel pr-0.5"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Hidden local file pickers */}
      <input
        ref={fileARef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadTrack('A', f)
          e.target.value = ''
        }}
      />
      <input
        ref={fileBRef}
        type="file"
        accept="audio/*"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0]
          if (f) handleUploadTrack('B', f)
          e.target.value = ''
        }}
      />

      {/* TOP TRACK (ВЕРХНЯЯ ДОРОЖКА): Search + Reset */}
      <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5 shrink-0">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-400">
            Верхняя дорожка · Track A
          </span>
          <div className="flex items-center gap-1.5">
            {trackA?.canLoadFull && (
              <button
                type="button"
                disabled={loadingA}
                onClick={() =>
                  selectTrack(
                    'A',
                    {
                      id: trackA.id,
                      title: trackA.title,
                      artist: trackA.artist,
                      coverUrl: trackA.coverUrl,
                      previewUrl: trackA.previewUrl || '',
                      sourceUrl: trackA.sourceUrl || '',
                      durationSec: trackA.displayDurationSec,
                    },
                    true,
                  )
                }
                title="Скачать полную версию трека"
                className="font-mono-num text-[9px] px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 border border-white/10"
              >
                Полный
              </button>
            )}
            <button
              type="button"
              onClick={() => fileARef.current?.click()}
              title="Загрузить MP3/WAV с ПК"
              className="p-1 rounded bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-400 hover:text-zinc-100"
            >
              <Upload className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-2 pointer-events-none" />
            <input
              type="text"
              value={queryA}
              onChange={(e) => setQueryA(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runSearch('A')
              }}
              placeholder="Поиск трека для верхней дорожки..."
              className="w-full select-text bg-[#111114] border border-white/10 rounded-lg pl-7 pr-2 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
            />
          </div>
          <button
            type="button"
            disabled={searchingA || !queryA.trim()}
            onClick={() => runSearch('A')}
            className="h-7 px-2.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-medium text-[10.5px] disabled:opacity-45 shrink-0"
          >
            {searchingA ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Найти'}
          </button>
          <button
            type="button"
            onClick={() => resetDeck('A')}
            title="Сбросить верхнюю дорожку"
            className="h-7 px-2 rounded-lg bg-[#18181B] hover:bg-rose-500/20 border border-white/10 text-zinc-300 hover:text-rose-200 inline-flex items-center gap-1 text-[10.5px] shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Сброс</span>
          </button>
        </div>

        {loadingA && (
          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono-num py-0.5">
            <Loader2 className="w-3 h-3 animate-spin" /> Загрузка и анализ BPM/формы волны...
          </div>
        )}
        {errorA && <div className="text-[10px] text-rose-400">{errorA}</div>}

        {trackA && !loadingA && (
          <div className="flex items-center justify-between gap-2 px-2 py-1 rounded-lg bg-[#111114] border border-white/[0.06]">
            <div className="flex items-center gap-2 min-w-0">
              {trackA.coverUrl ? (
                <img
                  src={resolveUrl(trackA.coverUrl)}
                  alt=""
                  className="w-7 h-7 rounded object-cover shrink-0 border border-white/10"
                />
              ) : (
                <div className="w-7 h-7 rounded bg-[#18181B] flex items-center justify-center shrink-0">
                  <Music2 className="w-3.5 h-3.5 text-zinc-400" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[11px] font-medium text-zinc-100 truncate">{trackA.title}</div>
                <div className="text-[9.5px] text-zinc-400 truncate">{trackA.artist}</div>
              </div>
            </div>
            <div className="flex items-center gap-1.5 font-mono-num text-[9.5px] shrink-0">
              <span className="text-zinc-400">{trackA.bpm} bpm</span>
              <span className="px-1 py-0.5 rounded bg-sky-500/15 border border-sky-400/25 text-sky-300">
                {trackA.camelotKey}
              </span>
              <span className="text-zinc-500">{formatDuration(trackA.displayDurationSec || trackA.durationSec)}</span>
            </div>
          </div>
        )}

        {resultsA.length > 0 && (
          <div className="nowheel max-h-32 overflow-y-auto space-y-1 pt-1 border-t border-white/[0.06]">
            {resultsA.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTrack('A', item)}
                className="w-full text-left px-2 py-1 rounded-lg bg-[#111114] hover:bg-[#18181B] border border-white/[0.06] flex items-center justify-between gap-2 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.coverUrl ? (
                    <img
                      src={resolveUrl(item.coverUrl)}
                      alt=""
                      className="w-6 h-6 rounded object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded bg-zinc-800 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-zinc-100 truncate">{item.title}</div>
                    <div className="text-[9.5px] text-zinc-500 truncate">{item.artist}</div>
                  </div>
                </div>
                <span className="font-mono-num text-[9.5px] text-zinc-400 shrink-0">
                  {formatDuration(item.durationSec)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* SPOTIFY MIX WAVEFORM STAGE */}
      <div
        onClick={(e) => {
          if (!canPlay) return
          const rect = e.currentTarget.getBoundingClientRect()
          const r = Math.max(0, Math.min(0.98, (e.clientX - rect.left) / rect.width))
          playMix(r)
        }}
        className="relative rounded-xl bg-[#09090B] border border-white/[0.10] px-2.5 pt-2.5 pb-4 overflow-hidden select-none cursor-pointer shrink-0"
        style={{ minHeight: 158 }}
      >
        {/* Subtle vertical beat grid lines */}
        <div className="absolute inset-0 pointer-events-none grid grid-cols-8">
          {Array.from({ length: 8 }).map((_, idx) => (
            <div key={idx} className="border-r border-white/[0.04] last:border-r-0 h-full" />
          ))}
        </div>

        {/* Dynamic Automation Curves SVG overlay */}
        <svg
          viewBox="0 0 100 100"
          preserveAspectRatio="none"
          className="absolute inset-0 w-full h-full pointer-events-none"
        >
          {curvePaths.volA && (
            <path d={curvePaths.volA} fill="none" stroke="#38BDF8" strokeWidth="1.2" strokeOpacity="0.85" vectorEffect="non-scaling-stroke" />
          )}
          {curvePaths.volB && (
            <path d={curvePaths.volB} fill="none" stroke="#38BDF8" strokeWidth="1.2" strokeOpacity="0.85" vectorEffect="non-scaling-stroke" />
          )}
          {curvePaths.eqA && (
            <path d={curvePaths.eqA} fill="none" stroke="#FBBF24" strokeWidth="1.15" strokeOpacity="0.82" vectorEffect="non-scaling-stroke" />
          )}
          {curvePaths.eqB && (
            <path d={curvePaths.eqB} fill="none" stroke="#FBBF24" strokeWidth="1.15" strokeOpacity="0.82" vectorEffect="non-scaling-stroke" />
          )}
          {curvePaths.fxCurve && (
            <path d={curvePaths.fxCurve} fill="none" stroke="#C084FC" strokeWidth="1.25" strokeOpacity="0.85" vectorEffect="non-scaling-stroke" />
          )}
        </svg>

        {/* Top Waveform (Track A) */}
        <div className="relative h-14 flex items-center gap-[1.5px] pr-12">
          {peaksA.map((val, idx) => {
            const active = trackA ? idx / 64 <= playRatio || !playing : false
            return (
              <div
                key={idx}
                className="flex-1 rounded-full transition-colors"
                style={{
                  height: `${Math.round(Math.max(12, val * 100))}%`,
                  backgroundColor: trackA
                    ? active
                      ? 'rgba(244, 244, 245, 0.92)'
                      : 'rgba(161, 161, 170, 0.34)'
                    : 'rgba(82, 82, 91, 0.25)',
                }}
              />
            )
          })}
        </div>

        {/* Playhead Vertical Line */}
        {(playing || playRatio > 0) && (
          <div
            className="absolute top-0 bottom-0 w-[1.5px] bg-white/90 shadow-[0_0_8px_rgba(255,255,255,0.65)] pointer-events-none"
            style={{ left: `${Math.round(playRatio * 1000) / 10}%` }}
          />
        )}

        {/* Center Play / Pause Circle */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            if (!canPlay) return
            sound.playClick()
            if (playing) stopMix()
            else playMix(playRatio)
          }}
          disabled={!canPlay}
          title={playing ? 'Пауза' : 'Прослушать микс'}
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-10 w-8 h-8 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 shadow-lg flex items-center justify-center disabled:opacity-35 transition-transform active:scale-95"
        >
          {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
        </button>

        {/* Bottom Waveform (Track B staggered into transition) */}
        <div className="relative h-14 flex items-center gap-[1.5px] pl-12 mt-2">
          {peaksB.map((val, idx) => {
            const active = trackB ? idx / 64 <= playRatio || !playing : false
            return (
              <div
                key={idx}
                className="flex-1 rounded-full transition-colors"
                style={{
                  height: `${Math.round(Math.max(12, val * 100))}%`,
                  backgroundColor: trackB
                    ? active
                      ? 'rgba(228, 228, 231, 0.90)'
                      : 'rgba(161, 161, 170, 0.30)'
                    : 'rgba(82, 82, 91, 0.25)',
                }}
              />
            )
          })}
        </div>

        {/* Centered Bars Selector Pill */}
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation()
            cycleBars()
          }}
          className="absolute left-1/2 bottom-1.5 -translate-x-1/2 px-2.5 py-0.5 rounded-full bg-[#18181B]/95 hover:bg-zinc-800 border border-white/15 font-mono-num text-[10px] text-zinc-200 inline-flex items-center gap-1 shadow"
        >
          <span>{settings.bars} bars</span>
          <ChevronDown className="w-2.5 h-2.5 opacity-70" />
        </button>
      </div>

      {/* BOTTOM TRACK (НИЖНЯЯ ДОРОЖКА): Spotify Info + Dedicated Search & Reset */}
      <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5 shrink-0">
        {activeHeroTrack && (
          <div className="flex items-center justify-between gap-2 pb-1 border-b border-white/[0.06]">
            <div className="flex items-center gap-2 min-w-0">
              {activeHeroTrack.coverUrl ? (
                <img
                  src={resolveUrl(activeHeroTrack.coverUrl)}
                  alt=""
                  className="w-9 h-9 rounded-md object-cover shrink-0 border border-white/10"
                />
              ) : (
                <div className="w-9 h-9 rounded-md bg-[#18181B] flex items-center justify-center shrink-0">
                  <Music2 className="w-4 h-4 text-zinc-400" />
                </div>
              )}
              <div className="min-w-0">
                <div className="text-[11.5px] font-semibold text-zinc-100 truncate">
                  {trackB ? trackB.title : trackA?.title}
                </div>
                <div className="text-[10px] text-zinc-400 truncate">
                  {trackB ? trackB.artist : trackA?.artist}
                </div>
              </div>
            </div>
            <div className="text-right font-mono-num shrink-0 space-y-0.5">
              <div className="text-[10px] text-zinc-300">
                {(trackB || trackA)?.bpm} bpm
              </div>
              <div className="flex items-center justify-end gap-1 text-[9.5px]">
                <span className="px-1 py-0.2 rounded bg-amber-500/15 border border-amber-400/30 text-amber-300">
                  {(trackB || trackA)?.camelotKey}
                </span>
                <span className="text-zinc-500">
                  {formatDuration((trackB || trackA)?.displayDurationSec || (trackB || trackA)?.durationSec)}
                </span>
              </div>
            </div>
          </div>
        )}

        <div className="flex items-center justify-between gap-2">
          <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-400">
            Нижняя дорожка · Track B
          </span>
          <div className="flex items-center gap-1.5">
            {trackB?.canLoadFull && (
              <button
                type="button"
                disabled={loadingB}
                onClick={() =>
                  selectTrack(
                    'B',
                    {
                      id: trackB.id,
                      title: trackB.title,
                      artist: trackB.artist,
                      coverUrl: trackB.coverUrl,
                      previewUrl: trackB.previewUrl || '',
                      sourceUrl: trackB.sourceUrl || '',
                      durationSec: trackB.displayDurationSec,
                    },
                    true,
                  )
                }
                title="Скачать полную версию трека"
                className="font-mono-num text-[9px] px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300 border border-white/10"
              >
                Полный
              </button>
            )}
            <button
              type="button"
              onClick={() => fileBRef.current?.click()}
              title="Загрузить MP3/WAV с ПК"
              className="p-1 rounded bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-400 hover:text-zinc-100"
            >
              <Upload className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1">
          <div className="relative flex-1 min-w-0">
            <Search className="w-3 h-3 text-zinc-500 absolute left-2 top-2 pointer-events-none" />
            <input
              type="text"
              value={queryB}
              onChange={(e) => setQueryB(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runSearch('B')
              }}
              placeholder="Поиск трека для нижней дорожки..."
              className="w-full select-text bg-[#111114] border border-white/10 rounded-lg pl-7 pr-2 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
            />
          </div>
          <button
            type="button"
            disabled={searchingB || !queryB.trim()}
            onClick={() => runSearch('B')}
            className="h-7 px-2.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-medium text-[10.5px] disabled:opacity-45 shrink-0"
          >
            {searchingB ? <Loader2 className="w-3 h-3 animate-spin" /> : 'Найти'}
          </button>
          <button
            type="button"
            onClick={() => resetDeck('B')}
            title="Сбросить нижнюю дорожку"
            className="h-7 px-2 rounded-lg bg-[#18181B] hover:bg-rose-500/20 border border-white/10 text-zinc-300 hover:text-rose-200 inline-flex items-center gap-1 text-[10.5px] shrink-0"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Сброс</span>
          </button>
        </div>

        {loadingB && (
          <div className="flex items-center gap-1.5 text-[10px] text-zinc-400 font-mono-num py-0.5">
            <Loader2 className="w-3 h-3 animate-spin" /> Загрузка и анализ BPM/формы волны...
          </div>
        )}
        {errorB && <div className="text-[10px] text-rose-400">{errorB}</div>}

        {resultsB.length > 0 && (
          <div className="nowheel max-h-32 overflow-y-auto space-y-1 pt-1 border-t border-white/[0.06]">
            {resultsB.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => selectTrack('B', item)}
                className="w-full text-left px-2 py-1 rounded-lg bg-[#111114] hover:bg-[#18181B] border border-white/[0.06] flex items-center justify-between gap-2 transition-colors"
              >
                <div className="flex items-center gap-2 min-w-0">
                  {item.coverUrl ? (
                    <img
                      src={resolveUrl(item.coverUrl)}
                      alt=""
                      className="w-6 h-6 rounded object-cover shrink-0"
                    />
                  ) : (
                    <div className="w-6 h-6 rounded bg-zinc-800 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[10.5px] text-zinc-100 truncate">{item.title}</div>
                    <div className="text-[9.5px] text-zinc-500 truncate">{item.artist}</div>
                  </div>
                </div>
                <span className="font-mono-num text-[9.5px] text-zinc-400 shrink-0">
                  {formatDuration(item.durationSec)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 3-COLUMN MIX AUTOMATION CONTROLS (Volume / EQ / Effects) */}
      <div className="rounded-xl bg-[#09090B] border border-white/[0.10] p-2 grid grid-cols-3 gap-1.5 text-center shrink-0">
        <button
          type="button"
          onClick={cycleVolume}
          className="rounded-lg hover:bg-white/[0.04] py-1 px-1 transition-colors"
        >
          <div className="text-[9.5px] font-medium text-sky-400">Volume</div>
          <div className="text-[10.5px] text-zinc-100 inline-flex items-center justify-center gap-0.5 mt-0.5">
            <span className="truncate">{VOLUME_LABELS[settings.volume]}</span>
            <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
          </div>
        </button>

        <button
          type="button"
          onClick={cycleEq}
          className="rounded-lg hover:bg-white/[0.04] py-1 px-1 transition-colors border-x border-white/[0.06]"
        >
          <div className="text-[9.5px] font-medium text-amber-400">EQ</div>
          <div className="text-[10.5px] text-zinc-100 inline-flex items-center justify-center gap-0.5 mt-0.5">
            <span className="truncate">{EQ_LABELS[settings.eq]}</span>
            <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
          </div>
        </button>

        <button
          type="button"
          onClick={cycleEffect}
          className="rounded-lg hover:bg-white/[0.04] py-1 px-1 transition-colors"
        >
          <div className="text-[9.5px] font-medium text-purple-400">Effects</div>
          <div className="text-[10.5px] text-zinc-100 inline-flex items-center justify-center gap-0.5 mt-0.5">
            <span className="truncate">{EFFECT_LABELS[settings.effect]}</span>
            <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
          </div>
        </button>
      </div>

      {/* BOTTOM PRESET PILLS (Auto, Fade, Rise, Blend) */}
      <div className="grid grid-cols-4 gap-1.5 shrink-0">
        {(
          [
            ['auto', 'Auto'],
            ['fade', 'Fade'],
            ['rise', 'Rise'],
            ['blend', 'Blend'],
          ] as [MixPreset, string][]
        ).map(([pId, pLabel]) => {
          const isCurrent =
            settings.preset === pId &&
            settings.volume === PRESET_MAP[pId].volume &&
            settings.eq === PRESET_MAP[pId].eq &&
            settings.effect === PRESET_MAP[pId].effect
          return (
            <button
              key={pId}
              type="button"
              onClick={() => applyPreset(pId)}
              className={`h-8 rounded-xl text-[11px] font-medium inline-flex items-center justify-center gap-1 border transition-colors ${
                isCurrent
                  ? 'bg-zinc-100 text-zinc-950 border-white/30 font-semibold'
                  : 'bg-[#18181B] text-zinc-300 border-white/[0.08] hover:text-white'
              }`}
            >
              {pId === 'auto' && <Sparkles className="w-3 h-3" />}
              <span>{pLabel}</span>
            </button>
          )
        })}
      </div>

      {/* MASTER VOLUME CONTROL FOR MUSIC MIX */}
      <div className="rounded-xl bg-[#09090B] border border-white/[0.08] px-2.5 py-1.5 flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={() => {
            sound.playClick()
            setMasterMuted((m) => !m)
          }}
          title={masterMuted ? 'Включить звук' : 'Выключить звук'}
          className="h-6 w-6 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
        >
          {masterMuted || masterVolume === 0 ? (
            <VolumeX className="w-3.5 h-3.5 text-zinc-500" />
          ) : (
            <Volume2 className="w-3.5 h-3.5 text-zinc-200" />
          )}
        </button>
        <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-400 shrink-0">
          Громкость
        </span>
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={masterMuted ? 0 : masterVolume}
          onChange={(e) => {
            const v = Number(e.target.value)
            setMasterVolume(v)
            if (v > 0 && masterMuted) setMasterMuted(false)
            else if (v === 0 && !masterMuted) setMasterMuted(true)
          }}
          className="flex-1 accent-zinc-200 h-1.5 bg-[#18181B] rounded-lg cursor-pointer"
        />
        <span className="font-mono-num text-[10px] text-zinc-300 w-9 text-right shrink-0">
          {masterMuted || masterVolume === 0 ? 'MUTE' : `${masterVolume}%`}
        </span>
      </div>

      {/* FOOTER BAR: BPM Sync + Export WAV + Delete */}
      <div className="flex items-center justify-between gap-2 pt-0.5 text-[10px] shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              sound.playClick()
              setSettings((p) => ({ ...p, bpmSync: !p.bpmSync }))
            }}
            className={`px-2 py-1 rounded-md font-mono-num border transition-colors ${
              settings.bpmSync
                ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                : 'bg-[#09090B] text-zinc-500 border-white/10'
            }`}
          >
            BPM Sync {settings.bpmSync ? 'ON' : 'OFF'}
          </button>

          <button
            type="button"
            disabled={!canPlay || exporting}
            onClick={exportMixedWav}
            className="px-2 py-1 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-200 inline-flex items-center gap-1 disabled:opacity-40"
          >
            {exporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Download className="w-3 h-3" />}
            <span>WAV</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center gap-1 text-zinc-600 hover:text-rose-400"
        >
          <Trash2 className="w-3 h-3" />
          Удалить
        </button>
      </div>
    </div>
  )
}
