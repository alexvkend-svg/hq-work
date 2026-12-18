import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Film,
  GripVertical,
  Loader2,
  LocateFixed,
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
  ZoomIn,
  ZoomOut,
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
  volumeHeight: number
  eqHeight: number
  effectHeight: number
}

interface MixTiming {
  refBpm: number
  rateB: number
  durA: number
  durB: number
  effectiveDurB: number
  mixOrigin: number
  totalTimelineSec: number
  hasTransition: boolean
  mixStart: number
  mixEnd: number
  transSec: number
  swapSec: number
  midSec: number
}

interface MusicMixNodeCardProps {
  node?: WorkspaceNode
  embedded?: boolean
  isActive?: boolean
  onDelete?: (id: string) => void
}

const PRESET_MAP: Record<MixPreset, { volume: VolumeCurveMode; eq: EqCurveMode; effect: EffectCurveMode }> = {
  auto: { volume: 'overlap', eq: 'end-bass-swap', effect: 'low-pass' },
  fade: { volume: 'crossfade', eq: 'flat', effect: 'none' },
  rise: { volume: 'overlap', eq: 'end-bass-swap', effect: 'high-pass' },
  blend: { volume: 'crossfade', eq: 'smooth-eq', effect: 'low-pass' },
}

const VOLUME_OPTIONS: [VolumeCurveMode, string][] = [
  ['overlap', 'Overlap'],
  ['crossfade', 'Crossfade'],
  ['cut', 'Cut'],
]

const EQ_OPTIONS: [EqCurveMode, string][] = [
  ['end-bass-swap', 'End bass swap'],
  ['mid-swap', 'Mid swap'],
  ['smooth-eq', 'Smooth EQ'],
  ['flat', 'Flat'],
]

const EFFECT_OPTIONS: [EffectCurveMode, string][] = [
  ['low-pass', 'Low pass...'],
  ['high-pass', 'High pass'],
  ['echo-wash', 'Echo wash'],
  ['none', 'None'],
]

const VOLUME_LABELS = Object.fromEntries(VOLUME_OPTIONS) as Record<VolumeCurveMode, string>
const EQ_LABELS = Object.fromEntries(EQ_OPTIONS) as Record<EqCurveMode, string>
const EFFECT_LABELS = Object.fromEntries(EFFECT_OPTIONS) as Record<EffectCurveMode, string>
const BAR_OPTIONS: (2 | 4 | 8 | 16)[] = [2, 4, 8, 16]

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v))
}

interface CurvePoint {
  x: number
  y: number
}

type CurveSegment =
  | { kind: 'M'; to: CurvePoint }
  | { kind: 'L'; to: CurvePoint }
  | { kind: 'C'; cp1: CurvePoint; cp2: CurvePoint; to: CurvePoint }
  | { kind: 'Q'; cp: CurvePoint; to: CurvePoint }

function curveToSvg(segs: CurveSegment[]): string {
  if (!segs.length) return ''
  return segs
    .map((s) => {
      if (s.kind === 'M') return `M ${s.to.x} ${s.to.y}`
      if (s.kind === 'L') return `L ${s.to.x} ${s.to.y}`
      if (s.kind === 'C') return `C ${s.cp1.x} ${s.cp1.y}, ${s.cp2.x} ${s.cp2.y}, ${s.to.x} ${s.to.y}`
      return `Q ${s.cp.x} ${s.cp.y}, ${s.to.x} ${s.to.y}`
    })
    .join(' ')
}

function drawCurveOnCanvas(
  ctx: CanvasRenderingContext2D,
  segs: CurveSegment[],
  w: number,
  h: number,
  color: string,
  alpha: number,
  lineWidth: number,
) {
  if (!segs.length) return
  ctx.save()
  ctx.beginPath()
  for (const s of segs) {
    const px = (x: number) => (x / 100) * w
    const py = (y: number) => (y / 100) * h
    if (s.kind === 'M') ctx.moveTo(px(s.to.x), py(s.to.y))
    else if (s.kind === 'L') ctx.lineTo(px(s.to.x), py(s.to.y))
    else if (s.kind === 'C') {
      ctx.bezierCurveTo(px(s.cp1.x), py(s.cp1.y), px(s.cp2.x), py(s.cp2.y), px(s.to.x), py(s.to.y))
    } else if (s.kind === 'Q') {
      ctx.quadraticCurveTo(px(s.cp.x), py(s.cp.y), px(s.to.x), py(s.to.y))
    }
  }
  ctx.strokeStyle = color
  ctx.globalAlpha = alpha
  ctx.lineWidth = lineWidth
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'
  ctx.stroke()
  ctx.restore()
}

function computeCurveSegments(
  settings: MixSettings,
  x0: number,
  x1: number,
): {
  volA: CurveSegment[]
  volB: CurveSegment[]
  eqA: CurveSegment[]
  eqB: CurveSegment[]
  fxCurve: CurveSegment[]
} {
  const xMid = (x0 + x1) * 0.5
  const xSwap = x0 + (x1 - x0) * 0.72
  const w = Math.max(1, x1 - x0)

  const vScale = clamp(settings.volumeHeight / 100, 0.1, 1.4)
  const yOutEnd = 46
  const yOutTop = clamp(yOutEnd - (yOutEnd - 10) * vScale, 3, 44)
  const yInStart = 94
  const yInTop = clamp(yInStart - (yInStart - 54) * vScale, 51, 91)

  let volA: CurveSegment[] = [
    { kind: 'M', to: { x: x0 - 40, y: yOutTop } },
    { kind: 'L', to: { x: xSwap, y: yOutTop } },
    {
      kind: 'C',
      cp1: { x: xSwap + w * 0.14, y: yOutTop },
      cp2: { x: x1 - w * 0.12, y: yOutEnd },
      to: { x: x1, y: yOutEnd },
    },
    { kind: 'L', to: { x: x1 + 40, y: yOutEnd } },
  ]
  let volB: CurveSegment[] = [
    { kind: 'M', to: { x: x0 - 40, y: yInStart } },
    { kind: 'L', to: { x: x0, y: yInStart } },
    {
      kind: 'C',
      cp1: { x: x0 + w * 0.14, y: yInStart },
      cp2: { x: x0 + w * 0.28, y: yInTop },
      to: { x: x0 + w * 0.4, y: yInTop },
    },
    { kind: 'L', to: { x: x1 + 40, y: yInTop } },
  ]
  if (settings.volume === 'crossfade') {
    volA = [
      { kind: 'M', to: { x: x0 - 40, y: yOutTop } },
      { kind: 'L', to: { x: x0, y: yOutTop } },
      {
        kind: 'C',
        cp1: { x: x0 + w * 0.4, y: yOutTop },
        cp2: { x: x0 + w * 0.65, y: yOutEnd },
        to: { x: x1, y: yOutEnd },
      },
      { kind: 'L', to: { x: x1 + 40, y: yOutEnd } },
    ]
    volB = [
      { kind: 'M', to: { x: x0 - 40, y: yInStart } },
      { kind: 'L', to: { x: x0, y: yInStart } },
      {
        kind: 'C',
        cp1: { x: x0 + w * 0.4, y: yInStart },
        cp2: { x: x0 + w * 0.65, y: yInTop },
        to: { x: x1, y: yInTop },
      },
      { kind: 'L', to: { x: x1 + 40, y: yInTop } },
    ]
  } else if (settings.volume === 'cut') {
    volA = [
      { kind: 'M', to: { x: x0 - 40, y: yOutTop } },
      { kind: 'L', to: { x: xMid - 0.8, y: yOutTop } },
      { kind: 'L', to: { x: xMid + 0.8, y: yOutEnd } },
      { kind: 'L', to: { x: x1 + 40, y: yOutEnd } },
    ]
    volB = [
      { kind: 'M', to: { x: x0 - 40, y: yInStart } },
      { kind: 'L', to: { x: xMid - 0.8, y: yInStart } },
      { kind: 'L', to: { x: xMid + 0.8, y: yInTop } },
      { kind: 'L', to: { x: x1 + 40, y: yInTop } },
    ]
  }

  const eqScale = clamp(settings.eqHeight / 100, 0.1, 1.4)
  const eqYOut1 = 43
  const eqYOut0 = clamp(eqYOut1 - (eqYOut1 - 15) * eqScale, 6, 41)
  const eqYIn0 = 89
  const eqYIn1 = clamp(eqYIn0 - (eqYIn0 - 59) * eqScale, 53, 87)

  let eqA: CurveSegment[] = [
    { kind: 'M', to: { x: x0 - 40, y: eqYOut0 } },
    { kind: 'L', to: { x: xSwap - 1, y: eqYOut0 } },
    {
      kind: 'C',
      cp1: { x: xSwap + 2, y: eqYOut0 },
      cp2: { x: xSwap + 3, y: eqYOut1 },
      to: { x: xSwap + 8, y: eqYOut1 },
    },
    { kind: 'L', to: { x: x1 + 40, y: eqYOut1 } },
  ]
  let eqB: CurveSegment[] = [
    { kind: 'M', to: { x: x0 - 40, y: eqYIn0 } },
    { kind: 'L', to: { x: xSwap - 1, y: eqYIn0 } },
    {
      kind: 'C',
      cp1: { x: xSwap + 2, y: eqYIn0 },
      cp2: { x: xSwap + 3, y: eqYIn1 },
      to: { x: xSwap + 8, y: eqYIn1 },
    },
    { kind: 'L', to: { x: x1 + 40, y: eqYIn1 } },
  ]
  if (settings.eq === 'mid-swap') {
    eqA = [
      { kind: 'M', to: { x: x0 - 40, y: eqYOut0 } },
      { kind: 'L', to: { x: xMid - 2, y: eqYOut0 } },
      { kind: 'L', to: { x: xMid + 2, y: eqYOut1 } },
      { kind: 'L', to: { x: x1 + 40, y: eqYOut1 } },
    ]
    eqB = [
      { kind: 'M', to: { x: x0 - 40, y: eqYIn0 } },
      { kind: 'L', to: { x: xMid - 2, y: eqYIn0 } },
      { kind: 'L', to: { x: xMid + 2, y: eqYIn1 } },
      { kind: 'L', to: { x: x1 + 40, y: eqYIn1 } },
    ]
  } else if (settings.eq === 'smooth-eq') {
    eqA = [
      { kind: 'M', to: { x: x0 - 40, y: eqYOut0 } },
      { kind: 'L', to: { x: x0, y: eqYOut0 } },
      {
        kind: 'C',
        cp1: { x: x0 + w * 0.42, y: eqYOut0 },
        cp2: { x: x0 + w * 0.62, y: eqYOut1 },
        to: { x: x1, y: eqYOut1 },
      },
      { kind: 'L', to: { x: x1 + 40, y: eqYOut1 } },
    ]
    eqB = [
      { kind: 'M', to: { x: x0 - 40, y: eqYIn0 } },
      { kind: 'L', to: { x: x0, y: eqYIn0 } },
      {
        kind: 'C',
        cp1: { x: x0 + w * 0.42, y: eqYIn0 },
        cp2: { x: x0 + w * 0.62, y: eqYIn1 },
        to: { x: x1, y: eqYIn1 },
      },
      { kind: 'L', to: { x: x1 + 40, y: eqYIn1 } },
    ]
  } else if (settings.eq === 'flat') {
    eqA = []
    eqB = []
  }

  const fxScale = clamp(settings.effectHeight / 100, 0.1, 1.4)
  const fxLpTop = clamp(89 - (89 - 20) * fxScale, 4, 84)
  const fxHpTop = clamp(84 - (84 - 17) * fxScale, 4, 79)
  const fxArcY = clamp(88 - (88 - 22) * fxScale, 3, 82)

  let fxCurve: CurveSegment[] = [
    { kind: 'M', to: { x: x0, y: 89 } },
    { kind: 'C', cp1: { x: xMid, y: 89 }, cp2: { x: xMid, y: fxLpTop }, to: { x: x1, y: fxLpTop } },
  ]
  if (settings.effect === 'high-pass') {
    fxCurve = [
      { kind: 'M', to: { x: x0, y: fxHpTop } },
      { kind: 'C', cp1: { x: xMid, y: fxHpTop }, cp2: { x: xMid, y: 84 }, to: { x: x1, y: 84 } },
    ]
  } else if (settings.effect === 'echo-wash') {
    fxCurve = [
      { kind: 'M', to: { x: x0, y: 88 } },
      { kind: 'Q', cp: { x: xMid, y: fxArcY }, to: { x: x1, y: 88 } },
    ]
  } else if (settings.effect === 'none') {
    fxCurve = []
  }

  return { volA, volB, eqA, eqB, fxCurve }
}

function sampleWaveBarsForWindow(
  track: MixPreparedTrack | null,
  deckPos: number,
  deckDur: number,
  isOutgoing: boolean,
  winStartSec: number,
  winSpanSec: number,
  barCount: number,
  timing: MixTiming,
  volumeMode: VolumeCurveMode,
): { present: boolean; val: number; alpha: number }[] {
  const src = track?.peaks
  const out: { present: boolean; val: number; alpha: number }[] = []
  for (let i = 0; i < barCount; i++) {
    const worldSec = winStartSec + ((i + 0.5) / barCount) * winSpanSec
    if (!track || !src?.length || deckDur <= 0) {
      out.push({ present: false, val: 0.14, alpha: 0.14 })
      continue
    }
    if (worldSec < deckPos || worldSec > deckPos + deckDur) {
      out.push({ present: false, val: 0.08, alpha: 0.07 })
      continue
    }
    const frac = clamp((worldSec - deckPos) / deckDur, 0, 0.9999)
    const peakIdx = clamp(Math.floor(frac * src.length), 0, src.length - 1)
    const val = src[peakIdx] ?? 0.25

    let env = 1
    if (timing.hasTransition && timing.transSec > 0.1) {
      const relTrans = (worldSec - timing.mixStart) / timing.transSec
      if (isOutgoing) {
        if (relTrans >= 1) env = 0.2
        else if (relTrans > 0) {
          if (volumeMode === 'overlap') env = relTrans > 0.68 ? 1 - 0.8 * ((relTrans - 0.68) / 0.32) : 1
          else if (volumeMode === 'crossfade') env = 1 - 0.8 * relTrans
          else if (volumeMode === 'cut') env = relTrans > 0.5 ? 0.2 : 1
        }
      } else {
        if (relTrans <= 0) env = 0.2
        else if (relTrans < 1) {
          if (volumeMode === 'overlap') env = relTrans < 0.35 ? 0.2 + 0.8 * (relTrans / 0.35) : 1
          else if (volumeMode === 'crossfade') env = 0.2 + 0.8 * relTrans
          else if (volumeMode === 'cut') env = relTrans < 0.5 ? 0.2 : 1
        }
      }
    }
    out.push({ present: true, val, alpha: 0.16 + 0.78 * clamp(env, 0, 1) })
  }
  return out
}

function resolveUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) return url
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

function formatDuration(sec?: number | null): string {
  if (sec === undefined || sec === null || !Number.isFinite(sec)) return '0:00'
  const sign = sec < 0 ? '-' : ''
  const total = Math.round(Math.abs(sec))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${sign}${m}:${String(s).padStart(2, '0')}`
}

function computeMixTiming(
  durA: number,
  durB: number,
  trackA: MixPreparedTrack | null,
  trackB: MixPreparedTrack | null,
  settings: MixSettings,
  posA: number,
  posB: number,
  mixPos: number,
): MixTiming {
  const refBpm = trackA?.bpm || trackB?.bpm || 124
  const rateB =
    settings.bpmSync && trackA?.bpm && trackB?.bpm
      ? clamp(trackA.bpm / trackB.bpm, 0.84, 1.18)
      : 1.0
  const effectiveDurB = durB > 0 ? durB / rateB : 0

  const hasA = durA > 0
  const hasB = effectiveDurB > 0
  const startA = posA
  const endA = posA + durA
  const startB = posB
  const endB = posB + effectiveDurB

  const mixOrigin = hasA && hasB ? Math.min(startA, startB) : hasA ? startA : hasB ? startB : 0
  const mixTotalEnd = hasA && hasB ? Math.max(endA, endB) : hasA ? endA : hasB ? endB : 24
  const totalTimelineSec = Math.max(1, mixTotalEnd - mixOrigin)

  // Transition window is completely independent from track positions & never flips upside-down
  const hasTransition = hasA && hasB
  const transSec = (settings.bars * 4 * 60) / Math.max(70, refBpm)
  const mixStart = mixPos
  const mixEnd = mixPos + transSec
  const swapSec = mixStart + transSec * 0.72
  const midSec = mixStart + transSec * 0.5

  return {
    refBpm,
    rateB,
    durA,
    durB,
    effectiveDurB,
    mixOrigin,
    totalTimelineSec,
    hasTransition,
    mixStart,
    mixEnd,
    transSec,
    swapSec,
    midSec,
  }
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
  posA: number,
  posB: number,
  mixPos: number,
  startAtRelSec: number,
  t0: number,
  overrideWorldStartSec?: number,
): { totalTimelineSec: number; mixOrigin: number; stopSources: () => void } {
  const durA = bufA?.duration || 0
  const durB = bufB?.duration || 0
  const timing = computeMixTiming(durA, durB, trackA, trackB, settings, posA, posB, mixPos)
  const { mixOrigin, totalTimelineSec, rateB, hasTransition, mixStart, transSec, refBpm } = timing

  const relStart = clamp(startAtRelSec, 0, Math.max(0, totalTimelineSec - 0.1))
  const worldPlayAt = overrideWorldStartSec !== undefined ? overrideWorldStartSec : mixOrigin + relStart
  const createdSources: AudioBufferSourceNode[] = []

  const eqDepthDb = -Math.round(clamp(24 * (settings.eqHeight / 100), 2, 32))
  const fxScale = clamp(settings.effectHeight / 100, 0.1, 1.35)
  const lpTargetHz = Math.round(clamp(18500 - (18500 - 420) * Math.min(1.2, fxScale), 180, 16500))
  const hpTargetHz = Math.round(clamp(24 + 1476 * fxScale, 60, 2800))
  const echoWetPeak = clamp(0.45 * fxScale, 0.05, 0.72)
  const volDropFloor = clamp(1.0 - settings.volumeHeight / 100, 0, 0.75)

  const buildDeck = (
    buf: AudioBuffer,
    deckPos: number,
    playbackRate: number,
    role: 'outgoing' | 'incoming' | 'solo',
  ) => {
    const deckEnd = deckPos + buf.duration / playbackRate
    if (worldPlayAt >= deckEnd - 0.05) return

    const src = ctx.createBufferSource()
    src.buffer = buf
    src.playbackRate.value = playbackRate

    const eq = ctx.createBiquadFilter()
    eq.type = 'lowshelf'
    eq.frequency.value = 220
    eq.gain.value = 0

    const fx = ctx.createBiquadFilter()
    fx.type = role === 'outgoing' && settings.effect === 'high-pass' ? 'highpass' : 'lowpass'
    fx.frequency.value = role === 'outgoing' && settings.effect === 'high-pass' ? 24 : 18500
    fx.Q.value = 0.85

    const gain = ctx.createGain()
    gain.gain.value = 1.0

    src.connect(eq)
    eq.connect(fx)
    fx.connect(gain)
    gain.connect(dest)

    if (role !== 'solo' && hasTransition && transSec > 0.1) {
      const trS = t0 + (mixStart - worldPlayAt)
      const trE = trS + transSec
      const clampedS = Math.max(t0, trS)
      const clampedE = Math.max(clampedS + 0.05, trE)

      if (role === 'outgoing') {
        if (worldPlayAt >= mixStart + transSec) {
          gain.gain.setValueAtTime(volDropFloor, t0)
        } else {
          if (settings.volume === 'overlap') {
            const knee = trS + transSec * 0.68
            if (t0 < knee) {
              gain.gain.setValueAtTime(1.0, t0)
              gain.gain.setValueAtTime(1.0, Math.max(t0, knee))
            } else {
              const frac = clamp((t0 - knee) / Math.max(0.1, trE - knee), 0, 1)
              gain.gain.setValueAtTime(1.0 - (1.0 - volDropFloor) * frac, t0)
            }
            gain.gain.linearRampToValueAtTime(volDropFloor, clampedE)
          } else if (settings.volume === 'cut') {
            const mid = trS + transSec * 0.5
            if (t0 < mid) {
              gain.gain.setValueAtTime(1.0, t0)
              gain.gain.setValueAtTime(1.0, Math.max(t0, mid - 0.03))
              gain.gain.linearRampToValueAtTime(volDropFloor, Math.max(t0 + 0.02, mid + 0.03))
            } else {
              gain.gain.setValueAtTime(volDropFloor, t0)
            }
          } else {
            const frac = worldPlayAt > mixStart ? clamp((worldPlayAt - mixStart) / transSec, 0, 1) : 0
            gain.gain.setValueAtTime(volDropFloor + (1 - volDropFloor) * Math.cos(frac * Math.PI * 0.5), t0)
            if (trS > t0) gain.gain.setValueAtTime(1.0, trS)
            gain.gain.linearRampToValueAtTime(volDropFloor, clampedE)
          }

          if (settings.eq === 'end-bass-swap') {
            const swap = trS + transSec * 0.72
            if (t0 < swap) {
              eq.gain.setValueAtTime(0, t0)
              eq.gain.setValueAtTime(0, Math.max(t0, swap))
              eq.gain.linearRampToValueAtTime(eqDepthDb, Math.min(clampedE, swap + transSec * 0.14))
            } else {
              eq.gain.setValueAtTime(eqDepthDb, t0)
            }
          } else if (settings.eq === 'mid-swap') {
            const mid = trS + transSec * 0.5
            if (t0 < mid) {
              eq.gain.setValueAtTime(0, t0)
              eq.gain.setValueAtTime(0, Math.max(t0, mid - 0.1))
              eq.gain.linearRampToValueAtTime(eqDepthDb, mid + 0.14)
            } else {
              eq.gain.setValueAtTime(eqDepthDb, t0)
            }
          } else if (settings.eq === 'smooth-eq') {
            eq.gain.setValueAtTime(0, clampedS)
            eq.gain.linearRampToValueAtTime(Math.round(eqDepthDb * 0.9), clampedE)
          }

          if (settings.effect === 'low-pass') {
            fx.frequency.setValueAtTime(18500, clampedS)
            fx.frequency.exponentialRampToValueAtTime(lpTargetHz, clampedE)
          } else if (settings.effect === 'high-pass') {
            fx.frequency.setValueAtTime(24, clampedS)
            fx.frequency.exponentialRampToValueAtTime(hpTargetHz, clampedE)
          } else if (settings.effect === 'echo-wash') {
            const delay = ctx.createDelay(1.0)
            delay.delayTime.value = Math.max(0.12, 30 / Math.max(70, refBpm))
            const fb = ctx.createGain()
            fb.gain.value = 0.36
            const wet = ctx.createGain()
            wet.gain.setValueAtTime(0.0, t0)
            wet.gain.setValueAtTime(0.0, clampedS)
            wet.gain.linearRampToValueAtTime(echoWetPeak, Math.max(clampedS + 0.05, trS + transSec * 0.6))
            wet.gain.linearRampToValueAtTime(0.0, clampedE)
            fx.connect(delay)
            delay.connect(fb)
            fb.connect(delay)
            delay.connect(wet)
            wet.connect(dest)
          }
        }
      } else {
        // Incoming (Bottom Track B)
        const inPeak = clamp(settings.volumeHeight / 100, 0.25, 1.2)
        if (worldPlayAt >= mixStart + transSec) {
          gain.gain.setValueAtTime(inPeak, t0)
          eq.gain.setValueAtTime(0, t0)
          fx.frequency.setValueAtTime(18500, t0)
        } else {
          if (settings.volume === 'overlap') {
            const riseEnd = trS + transSec * 0.35
            if (t0 < riseEnd) {
              gain.gain.setValueAtTime(0.0, t0)
              gain.gain.setValueAtTime(0.0, clampedS)
              gain.gain.linearRampToValueAtTime(inPeak, Math.max(clampedS + 0.04, riseEnd))
            } else {
              gain.gain.setValueAtTime(inPeak, t0)
            }
          } else if (settings.volume === 'cut') {
            const mid = trS + transSec * 0.5
            if (t0 < mid) {
              gain.gain.setValueAtTime(0.0, t0)
              gain.gain.setValueAtTime(0.0, Math.max(t0, mid - 0.03))
              gain.gain.linearRampToValueAtTime(inPeak, Math.max(t0 + 0.02, mid + 0.03))
            } else {
              gain.gain.setValueAtTime(inPeak, t0)
            }
          } else {
            const frac = worldPlayAt > mixStart ? clamp((worldPlayAt - mixStart) / transSec, 0, 1) : 0
            gain.gain.setValueAtTime(inPeak * Math.sin(frac * Math.PI * 0.5), t0)
            gain.gain.setValueAtTime(inPeak * Math.sin(frac * Math.PI * 0.5), clampedS)
            gain.gain.linearRampToValueAtTime(inPeak, clampedE)
          }

          if (settings.eq === 'end-bass-swap') {
            const swap = trS + transSec * 0.72
            if (t0 < swap) {
              eq.gain.setValueAtTime(eqDepthDb, t0)
              eq.gain.setValueAtTime(eqDepthDb, Math.max(t0, swap))
              eq.gain.linearRampToValueAtTime(0, Math.min(clampedE, swap + transSec * 0.14))
            } else {
              eq.gain.setValueAtTime(0, t0)
            }
          } else if (settings.eq === 'mid-swap') {
            const mid = trS + transSec * 0.5
            if (t0 < mid) {
              eq.gain.setValueAtTime(eqDepthDb, t0)
              eq.gain.setValueAtTime(eqDepthDb, Math.max(t0, mid - 0.1))
              eq.gain.linearRampToValueAtTime(0, mid + 0.14)
            } else {
              eq.gain.setValueAtTime(0, t0)
            }
          } else if (settings.eq === 'smooth-eq') {
            eq.gain.setValueAtTime(Math.round(eqDepthDb * 0.85), t0)
            eq.gain.setValueAtTime(Math.round(eqDepthDb * 0.85), clampedS)
            eq.gain.linearRampToValueAtTime(0, clampedE)
          }

          if (settings.effect === 'low-pass') {
            const lpStart = Math.round(clamp(18500 - (18500 - 650) * Math.min(1.15, fxScale), 400, 16500))
            fx.frequency.setValueAtTime(lpStart, t0)
            fx.frequency.setValueAtTime(lpStart, clampedS)
            fx.frequency.exponentialRampToValueAtTime(18500, clampedE)
          } else if (settings.effect === 'high-pass') {
            const hpStart = Math.round(clamp(24 + 400 * fxScale, 40, 1400))
            fx.type = 'highpass'
            fx.frequency.setValueAtTime(hpStart, t0)
            fx.frequency.setValueAtTime(hpStart, clampedS)
            fx.frequency.exponentialRampToValueAtTime(24, clampedE)
          }
        }
      }
    }

    const delayFromT0 = Math.max(0, deckPos - worldPlayAt)
    const bufOffset = Math.max(0, (worldPlayAt - deckPos) * playbackRate)
    src.start(t0 + delayFromT0, bufOffset)
    createdSources.push(src)
  }

  if (bufA) {
    buildDeck(bufA, posA, 1.0, hasTransition ? 'outgoing' : 'solo')
  }
  if (bufB) {
    buildDeck(bufB, posB, rateB, hasTransition ? 'incoming' : 'solo')
  }

  return {
    totalTimelineSec,
    mixOrigin,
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

export const MusicMixNodeCard: React.FC<MusicMixNodeCardProps> = ({
  node,
  embedded = false,
  isActive = true,
  onDelete,
}) => {
  const [queryA, setQueryA] = useState('')
  const [platformA, setPlatformA] = useState<'ytmusic' | 'soundcloud'>('ytmusic')
  const [resultsA, setResultsA] = useState<MixSearchItem[]>([])
  const [searchingA, setSearchingA] = useState(false)
  const [loadingA, setLoadingA] = useState(false)
  const [trackA, setTrackA] = useState<MixPreparedTrack | null>(null)
  const [posA, setPosA] = useState(0)
  const [errorA, setErrorA] = useState('')

  const [queryB, setQueryB] = useState('')
  const [platformB, setPlatformB] = useState<'ytmusic' | 'soundcloud'>('ytmusic')
  const [resultsB, setResultsB] = useState<MixSearchItem[]>([])
  const [searchingB, setSearchingB] = useState(false)
  const [loadingB, setLoadingB] = useState(false)
  const [trackB, setTrackB] = useState<MixPreparedTrack | null>(null)
  const [posB, setPosB] = useState(0)
  const [mixPos, setMixPos] = useState(0)
  const [draggingMix, setDraggingMix] = useState(false)
  const [errorB, setErrorB] = useState('')

  // Free pan & zoom viewport in seconds
  const [viewSpanSec, setViewSpanSec] = useState(28)
  const [viewStartSec, setViewStartSec] = useState(-2)

  const [settings, setSettings] = useState<MixSettings>({
    bars: 4,
    preset: 'rise',
    ...PRESET_MAP.rise,
    bpmSync: true,
    volumeHeight: 100,
    eqHeight: 100,
    effectHeight: 100,
  })
  const [openMenu, setOpenMenu] = useState<'bars' | 'volume' | 'eq' | 'effect' | null>(null)

  // Drag state: horizontal free slide OR hold/vertical grab-to-swap
  const [dragState, setDragState] = useState<{
    deck: 'A' | 'B'
    mode: 'horizontal' | 'swap'
    dy: number
    readyToSwap: boolean
  } | null>(null)

  const [playing, setPlaying] = useState(false)
  const [playRatio, setPlayRatio] = useState(0)
  const [exporting, setExporting] = useState(false)
  const [tiktokExporting, setTiktokExporting] = useState(false)
  const [tiktokRange, setTiktokRange] = useState<'screen' | 'transition'>('screen')
  const [tiktokStatus, setTiktokStatus] = useState('')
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
  const stageRef = useRef<HTMLDivElement | null>(null)
  const volCardRef = useRef<HTMLDivElement | null>(null)
  const eqCardRef = useRef<HTMLDivElement | null>(null)
  const fxCardRef = useRef<HTMLDivElement | null>(null)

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
    if (!isActive && playing) {
      stopMix()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isActive])

  useEffect(() => {
    return () => {
      stopMix()
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {})
      }
    }
  }, [])

  const timing = useMemo(() => {
    const durA = bufARef.current?.duration || trackA?.durationSec || 0
    const durB = bufBRef.current?.duration || trackB?.durationSec || 0
    return computeMixTiming(durA, durB, trackA, trackB, settings, posA, posB, mixPos)
  }, [trackA, trackB, settings, posA, posB, mixPos])

  const decodeAudioForDeck = async (audioUrl: string): Promise<AudioBuffer> => {
    const ctx = getAudioContext()
    const res = await fetch(resolveUrl(audioUrl))
    if (!res.ok) throw new Error('Не удалось загрузить аудиофайл')
    const arr = await res.arrayBuffer()
    return await ctx.decodeAudioData(arr)
  }

  const focusOverlap = (tA: MixPreparedTrack | null, tB: MixPreparedTrack | null, pA: number, pB: number, mPos: number, span: number) => {
    if (tA && tB) {
      setViewStartSec(mPos - span * 0.32)
      return
    }
    if (tA) {
      setViewStartSec(pA - 1.5)
    } else if (tB) {
      setViewStartSec(pB - 1.5)
    }
  }

  const runSearch = async (deck: 'A' | 'B', overridePlatform?: 'ytmusic' | 'soundcloud') => {
    const q = (deck === 'A' ? queryA : queryB).trim()
    if (!q) return
    const plat = overridePlatform || (deck === 'A' ? platformA : platformB)
    if (deck === 'A') {
      setSearchingA(true)
      setErrorA('')
    } else {
      setSearchingB(true)
      setErrorB('')
    }
    try {
      const res = await apiRequest<{ ok: boolean; tracks: MixSearchItem[] }>(
        `/api/music-mix/search?q=${encodeURIComponent(q)}&platform=${encodeURIComponent(plat)}&limit=14`,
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

  const applyPreparedToDeck = (deck: 'A' | 'B', prepared: MixPreparedTrack, decoded: AudioBuffer) => {
    const defaultSpan = viewSpanSec
    if (deck === 'A') {
      bufARef.current = decoded
      setTrackA(prepared)
      setResultsA([])
      const nextPosA = trackB ? posB - Math.max(6, decoded.duration * 0.55) : 0
      const nextMix = trackB ? Math.max(nextPosA, posB) : mixPos
      setPosA(nextPosA)
      if (trackB && !trackA) setMixPos(nextMix)
      focusOverlap(prepared, trackB, nextPosA, posB, trackB && !trackA ? nextMix : mixPos, defaultSpan)
    } else {
      bufBRef.current = decoded
      setTrackB(prepared)
      setResultsB([])
      const dA = bufARef.current?.duration || trackA?.durationSec || 0
      const targetTrans = (settings.bars * 4 * 60) / Math.max(70, trackA?.bpm || prepared.bpm || 124)
      const nextPosB = trackA
        ? posA + Math.max(4, dA - Math.min(dA * 0.5, targetTrans + 4))
        : 0
      const nextMix = trackA ? Math.max(posA, nextPosB) : mixPos
      setPosB(nextPosB)
      if (trackA && !trackB) setMixPos(nextMix)
      focusOverlap(trackA, prepared, posA, nextPosB, trackA && !trackB ? nextMix : mixPos, defaultSpan)
    }
  }

  const selectTrack = async (deck: 'A' | 'B', item: MixSearchItem, fullMode = true) => {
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
      applyPreparedToDeck(deck, prepared, decoded)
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
      applyPreparedToDeck(deck, prepared, decoded)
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
      setPosA(0)
      setQueryA('')
      setResultsA([])
      setErrorA('')
    } else {
      bufBRef.current = null
      setTrackB(null)
      setPosB(0)
      setQueryB('')
      setResultsB([])
      setErrorB('')
    }
  }

  const swapDecks = () => {
    stopMix()
    setPlayRatio(0)
    sound.play('toggleOn')

    const nextTrackA = trackB
    const nextTrackB = trackA
    const nextBufA = bufBRef.current
    const nextBufB = bufARef.current
    const nextQueryA = queryB
    const nextQueryB = queryA
    const nextPlatA = platformB
    const nextPlatB = platformA
    const nextResA = resultsB
    const nextResB = resultsA
    const nextErrA = errorB
    const nextErrB = errorA
    const nextPosA = posB
    const nextPosB = posA

    bufARef.current = nextBufA
    bufBRef.current = nextBufB
    setTrackA(nextTrackA)
    setTrackB(nextTrackB)
    setQueryA(nextQueryA)
    setQueryB(nextQueryB)
    setPlatformA(nextPlatA)
    setPlatformB(nextPlatB)
    setResultsA(nextResA)
    setResultsB(nextResB)
    setErrorA(nextErrA)
    setErrorB(nextErrB)
    setPosA(nextPosA)
    setPosB(nextPosB)
  }

  const playMix = (
    startRatio = playRatio,
    overridePosA = posA,
    overridePosB = posB,
    overrideMixPos = mixPos,
  ) => {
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

    const probe = scheduleMixGraph(
      ctx,
      comp,
      bufA,
      bufB,
      trackA,
      trackB,
      settings,
      overridePosA,
      overridePosB,
      overrideMixPos,
      0,
      ctx.currentTime + 1000,
    )
    probe.stopSources()

    const safeRatio = startRatio >= 0.98 ? 0 : clamp(startRatio, 0, 0.97)
    const startRelSec = safeRatio * probe.totalTimelineSec
    const t0 = ctx.currentTime + 0.03
    const active = scheduleMixGraph(
      ctx,
      comp,
      bufA,
      bufB,
      trackA,
      trackB,
      settings,
      overridePosA,
      overridePosB,
      overrideMixPos,
      startRelSec,
      t0,
    )

    stopPlaybackRef.current = active.stopSources
    setPlaying(true)

    const tick = () => {
      const elapsed = Math.max(0, ctx.currentTime - t0) + startRelSec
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

  useEffect(() => {
    if (playing) {
      playMix(playRatio)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    settings.bars,
    settings.volume,
    settings.eq,
    settings.effect,
    settings.bpmSync,
    settings.volumeHeight,
    settings.eqHeight,
    settings.effectHeight,
  ])

  useEffect(() => {
    const attachWheel = (
      el: HTMLDivElement | null,
      key: 'volumeHeight' | 'eqHeight' | 'effectHeight',
    ) => {
      if (!el) return undefined
      const onWheel = (ev: WheelEvent) => {
        ev.preventDefault()
        ev.stopPropagation()
        const step = ev.deltaY < 0 ? 5 : -5
        setSettings((prev) => ({
          ...prev,
          [key]: clamp(prev[key] + step, 10, 140),
        }))
      }
      el.addEventListener('wheel', onWheel, { passive: false })
      return () => el.removeEventListener('wheel', onWheel)
    }

    const c1 = attachWheel(volCardRef.current, 'volumeHeight')
    const c2 = attachWheel(eqCardRef.current, 'eqHeight')
    const c3 = attachWheel(fxCardRef.current, 'effectHeight')
    return () => {
      c1?.()
      c2?.()
      c3?.()
    }
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem('hq_music_mix_volume_v1', String(masterVolume))
    } catch {
      // ignore
    }
    const gainNode = masterGainRef.current
    const ctx = audioCtxRef.current
    if (gainNode && ctx && ctx.state !== 'closed') {
      const target = masterMuted ? 0 : clamp(masterVolume / 100, 0, 1)
      gainNode.gain.setTargetAtTime(target, ctx.currentTime, 0.02)
    }
  }, [masterVolume, masterMuted])

  const startTrackDrag = (deck: 'A' | 'B', downEv: React.PointerEvent<HTMLDivElement>) => {
    downEv.stopPropagation()
    const hasTrack = deck === 'A' ? Boolean(trackA) : Boolean(trackB)
    const stageEl = stageRef.current
    if (!stageEl) return

    const rect = stageEl.getBoundingClientRect()
    const startX = downEv.clientX
    const startY = downEv.clientY
    const startPos = deck === 'A' ? posA : posB
    const secPerPx = viewSpanSec / Math.max(120, rect.width)

    let moved = false
    let mode: 'undecided' | 'horizontal' | 'swap' = 'undecided'
    let latestPos = startPos
    let readySwap = false

    const holdTimer = window.setTimeout(() => {
      if (mode === 'undecided') {
        mode = 'swap'
        sound.playClick()
        setDragState({ deck, mode: 'swap', dy: 0, readyToSwap: false })
      }
    }, 260)

    const onMove = (mv: PointerEvent) => {
      const dx = mv.clientX - startX
      const dy = mv.clientY - startY
      if (Math.hypot(dx, dy) >= 4) moved = true

      if (mode === 'undecided') {
        if (Math.abs(dy) >= 18 && Math.abs(dy) > Math.abs(dx) * 1.15) {
          mode = 'swap'
          window.clearTimeout(holdTimer)
        } else if (Math.abs(dx) >= 5 && Math.abs(dx) >= Math.abs(dy)) {
          mode = 'horizontal'
          window.clearTimeout(holdTimer)
        }
      }

      if (mode === 'swap') {
        readySwap = (deck === 'A' && dy > 22) || (deck === 'B' && dy < -22)
        setDragState({
          deck,
          mode: 'swap',
          dy: clamp(dy, -76, 76),
          readyToSwap: readySwap,
        })
        return
      }

      if (mode === 'horizontal' && hasTrack) {
        // Completely free horizontal positioning — NO artificial boundaries!
        latestPos = startPos + dx * secPerPx
        setDragState({ deck, mode: 'horizontal', dy: 0, readyToSwap: false })
        if (deck === 'A') setPosA(latestPos)
        else setPosB(latestPos)
      }
    }

    const onUp = (upEv: PointerEvent) => {
      window.clearTimeout(holdTimer)
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDragState(null)

      if (mode === 'swap') {
        if (readySwap) {
          swapDecks()
        }
        return
      }

      if (!moved) {
        if (bufARef.current || bufBRef.current) {
          const clickFrac = clamp((upEv.clientX - rect.left) / Math.max(1, rect.width), 0, 1)
          const clickedWorldSec = viewStartSec + clickFrac * viewSpanSec
          const targetRel = clamp((clickedWorldSec - timing.mixOrigin) / Math.max(0.5, timing.totalTimelineSec), 0, 0.98)
          playMix(targetRel)
        }
      } else if (playing && mode === 'horizontal') {
        if (deck === 'A') playMix(playRatio, latestPos, posB, mixPos)
        else playMix(playRatio, posA, latestPos, mixPos)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

  // Independent horizontal drag for the Equalizer / Volume / Effects transition zone
  const startMixDrag = (downEv: React.PointerEvent<HTMLElement>, onQuickClick?: () => void) => {
    downEv.stopPropagation()
    const stageEl = stageRef.current
    if (!stageEl) return

    const rect = stageEl.getBoundingClientRect()
    const startX = downEv.clientX
    const startMix = mixPos
    const secPerPx = viewSpanSec / Math.max(120, rect.width)

    let moved = false
    let latestMix = startMix
    setDraggingMix(true)

    const onMove = (mv: PointerEvent) => {
      const dx = mv.clientX - startX
      if (Math.abs(dx) >= 4) moved = true
      if (moved) {
        latestMix = startMix + dx * secPerPx
        setMixPos(latestMix)
      }
    }

    const onUp = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('pointercancel', onUp)
      setDraggingMix(false)
      if (!moved) {
        onQuickClick?.()
      } else if (playing) {
        playMix(playRatio, posA, posB, latestMix)
      }
    }

    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('pointercancel', onUp)
  }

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
        posA,
        posB,
        mixPos,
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

      scheduleMixGraph(offline, comp, bufA, bufB, trackA, trackB, settings, posA, posB, mixPos, 0, 0)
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

  const canvasToPngBlob = (canvas: HTMLCanvasElement): Promise<Blob> =>
    new Promise((resolve, reject) => {
      canvas.toBlob((blob) => {
        if (blob) resolve(blob)
        else reject(new Error('Не удалось сформировать PNG кадр'))
      }, 'image/png')
    })

  /**
   * Renders a clean 9:16 (1080x1920) TikTok MP4 clip containing ONLY the pure track lanes,
   * waveforms, automation curves, and playhead — ZERO track titles or UI text.
   */
  const exportTikTokVideo = async () => {
    const bufA = bufARef.current
    const bufB = bufBRef.current
    if ((!bufA && !bufB) || tiktokExporting) return

    setTiktokExporting(true)
    setTiktokStatus('Подготовка аудио и дорожек...')
    sound.playClick()
    try {
      let clipStart = viewStartSec
      let clipDur = clamp(viewSpanSec, 4, 60)
      if (tiktokRange === 'transition') {
        const transSpan = clamp(timing.transSec + 10, 8, 45)
        clipStart = timing.mixStart - 5
        clipDur = transSpan
      } else if (viewSpanSec > 60) {
        clipStart = viewStartSec + (viewSpanSec - 60) * 0.5
        clipDur = 60
      }

      // 1. Offline Audio Render strictly for [clipStart .. clipStart + clipDur]
      const sampleRate = 44100
      const lengthFrames = Math.max(sampleRate, Math.ceil(clipDur * sampleRate))
      const offline = new OfflineAudioContext(2, lengthFrames, sampleRate)
      const comp = offline.createDynamicsCompressor()
      comp.threshold.value = -8
      comp.ratio.value = 3
      const masterGain = offline.createGain()
      masterGain.gain.value = masterMuted ? 0 : masterVolume / 100
      comp.connect(masterGain)
      masterGain.connect(offline.destination)

      scheduleMixGraph(
        offline,
        comp,
        bufA,
        bufB,
        trackA,
        trackB,
        settings,
        posA,
        posB,
        mixPos,
        0,
        0,
        clipStart,
      )
      const renderedAudio = await offline.startRendering()
      const audioBlob = encodeWavFromAudioBuffer(renderedAudio)

      // 2. Render clean 1080x1920 background + pure track stage PNGs (NO titles / NO text)
      const W = 1080
      const H = 1920
      const stageX = 48
      const stageW = 984
      const stageH = 660
      const stageY = Math.round((H - stageH) / 2)

      const bgCanvas = document.createElement('canvas')
      bgCanvas.width = W
      bgCanvas.height = H
      const bgCtx = bgCanvas.getContext('2d')!
      bgCtx.fillStyle = '#09090B'
      bgCtx.fillRect(0, 0, W, H)

      // Subtle card border strictly around the pure track viewport
      bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
      bgCtx.lineWidth = 3
      bgCtx.beginPath()
      bgCtx.roundRect(stageX - 4, stageY - 4, stageW + 8, stageH + 8, 28)
      bgCtx.stroke()

      const drawStageLayer = (isPlayed: boolean): HTMLCanvasElement => {
        const c = document.createElement('canvas')
        c.width = stageW
        c.height = stageH
        const ctx = c.getContext('2d')!

        ctx.fillStyle = '#0B0B0E'
        ctx.fillRect(0, 0, stageW, stageH)

        // 8 subtle vertical beat grid dividers
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.055)'
        ctx.lineWidth = 2
        for (let g = 1; g < 8; g++) {
          const gx = Math.round((g / 8) * stageW)
          ctx.beginPath()
          ctx.moveTo(gx, 0)
          ctx.lineTo(gx, stageH)
          ctx.stroke()
        }

        // Overlap / Transition tint zone (strictly visual, zero text)
        const x0Pct = ((timing.mixStart - clipStart) / clipDur) * 100
        const x1Pct = ((timing.mixStart + timing.transSec - clipStart) / clipDur) * 100
        if (timing.hasTransition) {
          const tx0 = (x0Pct / 100) * stageW
          const tx1 = (x1Pct / 100) * stageW
          ctx.fillStyle = 'rgba(255, 255, 255, 0.032)'
          ctx.fillRect(tx0, 0, Math.max(2, tx1 - tx0), stageH)
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)'
          ctx.lineWidth = 2
          ctx.beginPath()
          ctx.moveTo(tx0, 0)
          ctx.lineTo(tx0, stageH)
          ctx.moveTo(tx1, 0)
          ctx.lineTo(tx1, stageH)
          ctx.stroke()
        }

        // Center subtle lane separator
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.05)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(0, stageH * 0.5)
        ctx.lineTo(stageW, stageH * 0.5)
        ctx.stroke()

        // Pure waveform bars (Top Track A + Bottom Track B)
        const videoBars = 104
        const barsA = sampleWaveBarsForWindow(trackA, posA, timing.durA, true, clipStart, clipDur, videoBars, timing, settings.volume)
        const barsB = sampleWaveBarsForWindow(trackB, posB, timing.effectiveDurB, false, clipStart, clipDur, videoBars, timing, settings.volume)

        const drawBars = (
          bars: { present: boolean; val: number; alpha: number }[],
          centerY: number,
          maxBarH: number,
          baseRgb: string,
        ) => {
          const step = stageW / videoBars
          const barW = Math.max(3, step * 0.64)
          for (let i = 0; i < bars.length; i++) {
            const b = bars[i]
            const hFrac = b.present ? clamp(b.val, 0.12, 0.96) : 0.045
            const bh = Math.max(6, Math.round(hFrac * maxBarH))
            const bx = i * step + (step - barW) * 0.5
            const by = centerY - bh * 0.5
            const alpha = b.present ? (isPlayed ? b.alpha : b.alpha * 0.45) : b.alpha
            ctx.fillStyle = b.present
              ? `rgba(${baseRgb}, ${alpha.toFixed(3)})`
              : `rgba(82, 82, 91, ${b.alpha.toFixed(3)})`
            ctx.beginPath()
            ctx.roundRect(bx, by, barW, bh, barW * 0.5)
            ctx.fill()
          }
        }

        drawBars(barsA, stageH * 0.27, stageH * 0.37, '235, 235, 240')
        drawBars(barsB, stageH * 0.73, stageH * 0.37, '228, 228, 232')

        // Automation Curves (Volume blue, EQ amber, Effects purple) matching live heights
        if (timing.hasTransition) {
          const segs = computeCurveSegments(settings, x0Pct, x1Pct)
          drawCurveOnCanvas(ctx, segs.volA, stageW, stageH, '#38BDF8', isPlayed ? 0.95 : 0.85, 5)
          drawCurveOnCanvas(ctx, segs.volB, stageW, stageH, '#38BDF8', isPlayed ? 0.95 : 0.85, 5)
          drawCurveOnCanvas(ctx, segs.eqA, stageW, stageH, '#FBBF24', isPlayed ? 0.9 : 0.8, 4.5)
          drawCurveOnCanvas(ctx, segs.eqB, stageW, stageH, '#FBBF24', isPlayed ? 0.9 : 0.8, 4.5)
          drawCurveOnCanvas(ctx, segs.fxCurve, stageW, stageH, '#C084FC', isPlayed ? 0.92 : 0.82, 5)
        }

        return c
      }

      const unplayedCanvas = drawStageLayer(false)
      const playedCanvas = drawStageLayer(true)

      // 3. Glowing white vertical playhead sprite (16 x stageH)
      const phCanvas = document.createElement('canvas')
      phCanvas.width = 16
      phCanvas.height = stageH
      const phCtx = phCanvas.getContext('2d')!
      const grad = phCtx.createLinearGradient(0, 0, 16, 0)
      grad.addColorStop(0, 'rgba(255,255,255,0)')
      grad.addColorStop(0.35, 'rgba(255,255,255,0.45)')
      grad.addColorStop(0.5, 'rgba(255,255,255,1)')
      grad.addColorStop(0.65, 'rgba(255,255,255,0.45)')
      grad.addColorStop(1, 'rgba(255,255,255,0)')
      phCtx.fillStyle = grad
      phCtx.fillRect(0, 0, 16, stageH)
      phCtx.fillStyle = 'rgba(255,255,255,0.98)'
      phCtx.fillRect(6.5, 0, 3, stageH)

      setTiktokStatus('Рендер MP4 для TikTok...')
      const [bgBlob, unplayedBlob, playedBlob, phBlob] = await Promise.all([
        canvasToPngBlob(bgCanvas),
        canvasToPngBlob(unplayedCanvas),
        canvasToPngBlob(playedCanvas),
        canvasToPngBlob(phCanvas),
      ])

      const form = new FormData()
      form.append('bg_png', bgBlob, 'bg.png')
      form.append('unplayed_png', unplayedBlob, 'unplayed.png')
      form.append('played_png', playedBlob, 'played.png')
      form.append('playhead_png', phBlob, 'playhead.png')
      form.append('audio_wav', audioBlob, 'audio.wav')
      form.append('duration', clipDur.toFixed(3))
      form.append('stage_x', String(stageX))
      form.append('stage_y', String(stageY))
      form.append('stage_w', String(stageW))
      form.append('stage_h', String(stageH))

      const resp = await fetch(`${API_BASE}/api/music-mix/export-tiktok`, {
        method: 'POST',
        body: form,
      })
      if (!resp.ok) {
        let msg = 'Не удалось собрать TikTok-видео'
        try {
          const j = await resp.json()
          if (j?.detail) msg = String(j.detail)
        } catch {
          // ignore
        }
        throw new Error(msg)
      }

      const mp4Blob = await resp.blob()
      const url = URL.createObjectURL(mp4Blob)
      const a = document.createElement('a')
      a.href = url
      a.download = 'obhod_mix_tiktok.mp4'
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
      setTiktokStatus('Готово! Видео скачано')
      setTimeout(() => setTiktokStatus(''), 3000)
      sound.play('toggleOn')
    } catch (err: any) {
      setTiktokStatus(err?.message || 'Ошибка экспорта видео')
    } finally {
      setTiktokExporting(false)
    }
  }

  const applyPreset = (preset: MixPreset) => {
    sound.playClick()
    setOpenMenu(null)
    setSettings((prev) => ({
      ...prev,
      preset,
      ...PRESET_MAP[preset],
    }))
  }

  // Screen coordinates (0..100%) of the independent transition / EQ zone inside [viewStartSec .. viewStartSec + viewSpanSec]
  const screenOverlap = useMemo(() => {
    const xStart = ((timing.mixStart - viewStartSec) / viewSpanSec) * 100
    const xEnd = ((timing.mixStart + timing.transSec - viewStartSec) / viewSpanSec) * 100
    const xMid = (xStart + xEnd) * 0.5
    const xSwap = xStart + (xEnd - xStart) * 0.72
    return { xStart, xEnd, xMid, xSwap, w: Math.max(1, xEnd - xStart) }
  }, [timing.mixStart, timing.transSec, viewStartSec, viewSpanSec])

  // Independent Spotify-style SVG automation curves: Top (outgoing Track A) -> Bottom (incoming Track B)
  const curvePaths = useMemo(() => {
    if (!timing.hasTransition) return { volA: '', volB: '', eqA: '', eqB: '', fxCurve: '' }
    const segs = computeCurveSegments(settings, screenOverlap.xStart, screenOverlap.xEnd)
    return {
      volA: curveToSvg(segs.volA),
      volB: curveToSvg(segs.volB),
      eqA: curveToSvg(segs.eqA),
      eqB: curveToSvg(segs.eqB),
      fxCurve: curveToSvg(segs.fxCurve),
    }
  }, [timing.hasTransition, screenOverlap.xStart, screenOverlap.xEnd, settings])

  const BAR_COUNT = 96
  const laneBarsA = useMemo(
    () =>
      sampleWaveBarsForWindow(
        trackA,
        posA,
        timing.durA,
        true,
        viewStartSec,
        viewSpanSec,
        BAR_COUNT,
        timing,
        settings.volume,
      ),
    [trackA, posA, timing, viewStartSec, viewSpanSec, settings.volume],
  )
  const laneBarsB = useMemo(
    () =>
      sampleWaveBarsForWindow(
        trackB,
        posB,
        timing.effectiveDurB,
        false,
        viewStartSec,
        viewSpanSec,
        BAR_COUNT,
        timing,
        settings.volume,
      ),
    [trackB, posB, timing, viewStartSec, viewSpanSec, settings.volume],
  )

  const playheadPct = useMemo(() => {
    const worldPlay = timing.mixOrigin + playRatio * timing.totalTimelineSec
    return ((worldPlay - viewStartSec) / viewSpanSec) * 100
  }, [timing.mixOrigin, timing.totalTimelineSec, playRatio, viewStartSec, viewSpanSec])

  const canPlay = Boolean(bufARef.current || bufBRef.current)

  return (
    <div
      className={`flex flex-col gap-2 text-xs h-full min-h-0 overflow-y-auto nowheel ${
        embedded ? 'w-full max-w-3xl mx-auto px-1 py-0.5' : 'pr-0.5'
      }`}
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
      onClick={() => {
        if (openMenu) setOpenMenu(null)
      }}
    >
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
          <select
            value={platformA}
            onChange={(e) => {
              const p = e.target.value as 'ytmusic' | 'soundcloud'
              setPlatformA(p)
              if (queryA.trim()) runSearch('A', p)
            }}
            title="Источник поиска (из TikTok Studio)"
            className="h-7 rounded-lg bg-[#111114] border border-white/10 px-1.5 font-mono-num text-[10px] text-zinc-300 focus:outline-none shrink-0"
          >
            <option value="ytmusic">YT</option>
            <option value="soundcloud">SC</option>
          </select>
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
          <div className="nowheel max-h-36 overflow-y-auto space-y-1 pt-1 border-t border-white/[0.06]">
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

      {/* SPOTIFY MIX WAVEFORM STAGE: Unrestricted Horizontal Move + Hold-to-Swap! */}
      <div className="relative shrink-0">
        {/* Timeline camera pan & zoom bar */}
        <div className="flex items-center justify-between gap-2 px-1 mb-1 text-[9.5px] font-mono-num text-zinc-500">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setViewStartSec((v) => v - Math.max(3, viewSpanSec * 0.25))}
              title="Прокрутить шкалу влево"
              className="p-0.5 rounded bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100"
            >
              <ChevronLeft className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => focusOverlap(trackA, trackB, posA, posB, mixPos, viewSpanSec)}
              title="Центрировать на зоне сведения"
              className="px-1.5 py-0.5 rounded bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100 inline-flex items-center gap-1"
            >
              <LocateFixed className="w-2.5 h-2.5" />
              <span>Фокус</span>
            </button>
            <button
              type="button"
              onClick={() => setViewStartSec((v) => v + Math.max(3, viewSpanSec * 0.25))}
              title="Прокрутить шкалу вправо"
              className="p-0.5 rounded bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100"
            >
              <ChevronRight className="w-3 h-3" />
            </button>
          </div>

          <span className="hidden sm:inline text-zinc-600">
            Дорожки и зона EQ двигаются независимо • Зажми и тяни вверх/вниз для смены мест
          </span>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={swapDecks}
              title="Поменять верхнюю и нижнюю дорожки местами"
              className="px-1.5 py-0.5 rounded bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-300 hover:text-white inline-flex items-center gap-1"
            >
              <ArrowUpDown className="w-2.5 h-2.5" />
              <span>Swap</span>
            </button>
            <button
              type="button"
              onClick={() => setViewSpanSec((s) => Math.max(10, Math.round(s * 0.78)))}
              title="Приблизить волну"
              className="p-0.5 rounded bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100"
            >
              <ZoomIn className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => setViewSpanSec((s) => Math.min(140, Math.round(s * 1.28)))}
              title="Отдалить волну"
              className="p-0.5 rounded bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-zinc-400 hover:text-zinc-100"
            >
              <ZoomOut className="w-3 h-3" />
            </button>
          </div>
        </div>

        <div
          ref={stageRef}
          className="relative rounded-xl bg-[#09090B] border border-white/[0.10] pt-2 pb-4 overflow-hidden select-none"
          style={{ minHeight: 174 }}
        >
          {/* Beat grid lines aligned across both lanes */}
          <div className="absolute inset-0 pointer-events-none grid grid-cols-8">
            {Array.from({ length: 8 }).map((_, idx) => (
              <div key={idx} className="border-r border-white/[0.045] last:border-r-0 h-full" />
            ))}
          </div>

          {/* Independent Transition / EQ Window (never moves with Track A or Track B) */}
          {timing.hasTransition && (
            <div
              className={`absolute top-0 bottom-0 pointer-events-none border-x transition-colors ${
                draggingMix
                  ? 'bg-sky-500/[0.06] border-sky-400/50'
                  : 'bg-white/[0.028] border-white/[0.09]'
              }`}
              style={{
                left: `${screenOverlap.xStart}%`,
                width: `${Math.max(1, screenOverlap.xEnd - screenOverlap.xStart)}%`,
              }}
            >
              {/* Draggable top EQ/Mix handle so user can drag equalizer zone independently */}
              <div
                onPointerDown={(e) => startMixDrag(e)}
                title="Перетащить зону эквалайзера и сведения (Volume / EQ / FX) независимо от дорожек"
                className="pointer-events-auto absolute top-1 left-1/2 -translate-x-1/2 z-[14] px-2 py-0.5 rounded-full bg-[#18181B]/95 hover:bg-zinc-800 border border-white/20 text-[8.5px] font-mono-num text-zinc-300 hover:text-white inline-flex items-center gap-1 cursor-ew-resize shadow-md whitespace-nowrap"
              >
                <span className="w-1.5 h-1.5 rounded-full bg-sky-400" />
                <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                <span className="w-1.5 h-1.5 rounded-full bg-purple-400" />
                <span>EQ</span>
              </div>
            </div>
          )}

          {/* Dynamic Automation Curves SVG overlay */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none z-[2]"
          >
            {curvePaths.volA && (
              <path d={curvePaths.volA} fill="none" stroke="#38BDF8" strokeWidth="1.25" strokeOpacity="0.9" vectorEffect="non-scaling-stroke" />
            )}
            {curvePaths.volB && (
              <path d={curvePaths.volB} fill="none" stroke="#38BDF8" strokeWidth="1.25" strokeOpacity="0.9" vectorEffect="non-scaling-stroke" />
            )}
            {curvePaths.eqA && (
              <path d={curvePaths.eqA} fill="none" stroke="#FBBF24" strokeWidth="1.15" strokeOpacity="0.86" vectorEffect="non-scaling-stroke" />
            )}
            {curvePaths.eqB && (
              <path d={curvePaths.eqB} fill="none" stroke="#FBBF24" strokeWidth="1.15" strokeOpacity="0.86" vectorEffect="non-scaling-stroke" />
            )}
            {curvePaths.fxCurve && (
              <path d={curvePaths.fxCurve} fill="none" stroke="#C084FC" strokeWidth="1.25" strokeOpacity="0.88" vectorEffect="non-scaling-stroke" />
            )}
          </svg>

          {/* Top Draggable Waveform Lane (Track A) */}
          <div
            onPointerDown={(e) => startTrackDrag('A', e)}
            style={
              dragState?.mode === 'swap' && dragState.deck === 'A'
                ? { transform: `translate3d(0, ${dragState.dy}px, 0)`, zIndex: 12 }
                : undefined
            }
            className={`relative h-[64px] px-1 flex items-center gap-[1px] z-[1] group transition-shadow ${
              trackA ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
            } ${
              dragState?.mode === 'swap' && dragState.deck === 'A'
                ? 'rounded-lg bg-white/[0.06] ring-1 ring-white/30 shadow-xl'
                : dragState?.mode === 'swap' && dragState.deck === 'B' && dragState.readyToSwap
                ? 'rounded-lg ring-2 ring-emerald-400/70 bg-emerald-500/[0.08]'
                : ''
            }`}
          >
            {laneBarsA.map((bar, idx) => {
              const pastPlayhead = playing && (idx / BAR_COUNT) * 100 > playheadPct
              const alpha = bar.present && pastPlayhead ? bar.alpha * 0.55 : bar.alpha
              return (
                <div
                  key={idx}
                  className="flex-1 rounded-full"
                  style={{
                    height: bar.present ? `${Math.round(clamp(bar.val * 100, 12, 96))}%` : '4%',
                    backgroundColor: bar.present
                      ? `rgba(235, 235, 240, ${alpha.toFixed(2)})`
                      : `rgba(82, 82, 91, ${bar.alpha.toFixed(2)})`,
                  }}
                />
              )
            })}
            {trackA && (
              <div className="pointer-events-none absolute top-1 left-2 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 font-mono-num text-[9px] text-zinc-300 inline-flex items-center gap-1 opacity-85">
                <GripVertical className="w-2.5 h-2.5 text-sky-400" />
                <span className="truncate max-w-[140px]">{trackA.title}</span>
              </div>
            )}
            {dragState?.mode === 'swap' && dragState.deck === 'B' && dragState.readyToSwap && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-zinc-950 font-semibold text-[10px]">
                  Отпустите — поменять с верхней
                </span>
              </div>
            )}
          </div>

          {/* Playhead Vertical Line */}
          {(playing || playRatio > 0) && playheadPct >= -2 && playheadPct <= 102 && (
            <div
              className="absolute top-0 bottom-0 w-[1.5px] bg-white/95 shadow-[0_0_8px_rgba(255,255,255,0.65)] pointer-events-none z-[4]"
              style={{ left: `${clamp(Math.round(playheadPct * 10) / 10, 0, 100)}%` }}
            />
          )}

          {/* Centered Play / Pause Circle */}
          <button
            type="button"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation()
              if (!canPlay) return
              sound.playClick()
              if (playing) stopMix()
              else playMix(playRatio)
            }}
            disabled={!canPlay}
            title={playing ? 'Пауза' : 'Прослушать микс'}
            className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 z-[15] w-8 h-8 rounded-full bg-[#18181B]/95 hover:bg-zinc-800 border border-white/20 text-white shadow-[0_6px_20px_rgba(0,0,0,0.7)] flex items-center justify-center disabled:opacity-35 transition-transform active:scale-95"
          >
            {playing ? <Pause className="w-3.5 h-3.5 fill-current" /> : <Play className="w-3.5 h-3.5 fill-current ml-0.5" />}
          </button>

          {/* Bottom Draggable Waveform Lane (Track B) */}
          <div
            onPointerDown={(e) => startTrackDrag('B', e)}
            style={
              dragState?.mode === 'swap' && dragState.deck === 'B'
                ? { transform: `translate3d(0, ${dragState.dy}px, 0)`, zIndex: 12 }
                : undefined
            }
            className={`relative h-[64px] px-1 mt-1.5 flex items-center gap-[1px] z-[1] group transition-shadow ${
              trackB ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
            } ${
              dragState?.mode === 'swap' && dragState.deck === 'B'
                ? 'rounded-lg bg-white/[0.06] ring-1 ring-white/30 shadow-xl'
                : dragState?.mode === 'swap' && dragState.deck === 'A' && dragState.readyToSwap
                ? 'rounded-lg ring-2 ring-emerald-400/70 bg-emerald-500/[0.08]'
                : ''
            }`}
          >
            {laneBarsB.map((bar, idx) => {
              const pastPlayhead = playing && (idx / BAR_COUNT) * 100 > playheadPct
              const alpha = bar.present && pastPlayhead ? bar.alpha * 0.55 : bar.alpha
              return (
                <div
                  key={idx}
                  className="flex-1 rounded-full"
                  style={{
                    height: bar.present ? `${Math.round(clamp(bar.val * 100, 12, 96))}%` : '4%',
                    backgroundColor: bar.present
                      ? `rgba(228, 228, 232, ${alpha.toFixed(2)})`
                      : `rgba(82, 82, 91, ${bar.alpha.toFixed(2)})`,
                  }}
                />
              )
            })}
            {trackB && (
              <div className="pointer-events-none absolute bottom-2 right-2 px-1.5 py-0.5 rounded bg-black/75 border border-white/10 font-mono-num text-[9px] text-zinc-300 inline-flex items-center gap-1 opacity-85">
                <GripVertical className="w-2.5 h-2.5 text-amber-400" />
                <span className="truncate max-w-[140px]">{trackB.title}</span>
              </div>
            )}
            {dragState?.mode === 'swap' && dragState.deck === 'A' && dragState.readyToSwap && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <span className="px-2 py-0.5 rounded-full bg-emerald-500 text-zinc-950 font-semibold text-[10px]">
                  Отпустите — поменять с нижней
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Centered Bars Selector & Draggable EQ Position Pill */}
        <div className="relative flex justify-center -mt-3 z-20">
          <button
            type="button"
            onPointerDown={(e) => {
              startMixDrag(e, () => {
                sound.playClick()
                setOpenMenu((m) => (m === 'bars' ? null : 'bars'))
              })
            }}
            onClick={(e) => e.stopPropagation()}
            title="Клик — выбрать длину (bars) • Потяни влево/вправо — сдвинуть эквалайзер"
            className="px-3 py-0.5 rounded-full bg-[#18181B] hover:bg-zinc-800 border border-white/15 font-mono-num text-[10.5px] text-zinc-100 inline-flex items-center gap-1 shadow-lg cursor-ew-resize"
          >
            <span>{settings.bars} bars</span>
            <ChevronDown className="w-3 h-3 opacity-70" />
          </button>

          {openMenu === 'bars' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute top-6 left-1/2 -translate-x-1/2 z-30 w-28 rounded-xl bg-[#111114] border border-white/[0.14] shadow-2xl p-1 space-y-0.5"
            >
              {BAR_OPTIONS.map((b) => (
                <button
                  key={b}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setSettings((p) => ({ ...p, bars: b }))
                    setOpenMenu(null)
                  }}
                  className={`w-full text-left px-2.5 py-1 rounded-lg font-mono-num text-[10.5px] ${
                    settings.bars === b ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {b} bars
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* BOTTOM TRACK (НИЖНЯЯ ДОРОЖКА): Track B Info ONLY + Dedicated Search & Reset */}
      <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5 shrink-0">
        {trackB && (
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.06]">
            <div className="flex items-center gap-2 min-w-0">
              {trackB.coverUrl ? (
                <img
                  src={resolveUrl(trackB.coverUrl)}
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
                  {trackB.title}
                </div>
                <div className="text-[10px] text-zinc-400 truncate">
                  {trackB.artist}
                </div>
              </div>
            </div>
            <div className="text-right font-mono-num shrink-0 space-y-0.5">
              <div className="text-[10px] text-zinc-300">{trackB.bpm} bpm</div>
              <div className="flex items-center justify-end gap-1 text-[9.5px]">
                <span className="px-1 py-0.2 rounded bg-amber-500/15 border border-amber-400/30 text-amber-300">
                  {trackB.camelotKey}
                </span>
                <span className="text-zinc-500">
                  {formatDuration(trackB.displayDurationSec || trackB.durationSec)}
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
          <select
            value={platformB}
            onChange={(e) => {
              const p = e.target.value as 'ytmusic' | 'soundcloud'
              setPlatformB(p)
              if (queryB.trim()) runSearch('B', p)
            }}
            title="Источник поиска (из TikTok Studio)"
            className="h-7 rounded-lg bg-[#111114] border border-white/10 px-1.5 font-mono-num text-[10px] text-zinc-300 focus:outline-none shrink-0"
          >
            <option value="ytmusic">YT</option>
            <option value="soundcloud">SC</option>
          </select>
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
          <div className="nowheel max-h-36 overflow-y-auto space-y-1 pt-1 border-t border-white/[0.06]">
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

      {/* 3-COLUMN MIX AUTOMATION CONTROLS (Volume / EQ / Effects + Wheel Curve Height) */}
      <div className="relative rounded-xl bg-[#09090B] border border-white/[0.10] p-2 grid grid-cols-3 gap-1.5 text-center shrink-0">
        <div
          ref={volCardRef}
          onDoubleClick={() => {
            sound.playClick()
            setSettings((p) => ({ ...p, volumeHeight: 100 }))
          }}
          title="Колёсико мыши — высота синей кривой Volume • Двойной клик — сброс 100%"
          className="relative rounded-lg"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              sound.playClick()
              setOpenMenu((m) => (m === 'volume' ? null : 'volume'))
            }}
            className="w-full rounded-lg hover:bg-white/[0.04] py-1 px-1 transition-colors"
          >
            <div className="flex items-center justify-center gap-1 text-[9.5px] font-medium text-sky-400">
              <span>Volume</span>
              <span className="font-mono-num text-[8.5px] px-1 rounded bg-sky-400/10 text-sky-300">
                {settings.volumeHeight}%
              </span>
            </div>
            <div className="text-[10.5px] text-zinc-100 inline-flex items-center justify-center gap-0.5 mt-0.5">
              <span className="truncate">{VOLUME_LABELS[settings.volume]}</span>
              <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
            </div>
            <div className="mt-1 mx-2 h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full bg-sky-400/80 transition-all duration-75"
                style={{ width: `${clamp((settings.volumeHeight / 140) * 100, 7, 100)}%` }}
              />
            </div>
          </button>
          {openMenu === 'volume' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-full mb-1.5 left-0 z-30 w-32 rounded-xl bg-[#111114] border border-white/[0.14] shadow-2xl p-1 space-y-0.5 text-left"
            >
              {VOLUME_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setSettings((p) => ({ ...p, volume: id }))
                    setOpenMenu(null)
                  }}
                  className={`w-full text-left px-2.5 py-1 rounded-lg text-[10.5px] ${
                    settings.volume === id ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          ref={eqCardRef}
          onDoubleClick={() => {
            sound.playClick()
            setSettings((p) => ({ ...p, eqHeight: 100 }))
          }}
          title="Колёсико мыши — высота жёлтой кривой EQ • Двойной клик — сброс 100%"
          className="relative border-x border-white/[0.06]"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              sound.playClick()
              setOpenMenu((m) => (m === 'eq' ? null : 'eq'))
            }}
            className="w-full rounded-lg hover:bg-white/[0.04] py-1 px-1 transition-colors"
          >
            <div className="flex items-center justify-center gap-1 text-[9.5px] font-medium text-amber-400">
              <span>EQ</span>
              <span className="font-mono-num text-[8.5px] px-1 rounded bg-amber-400/10 text-amber-300">
                {settings.eqHeight}%
              </span>
            </div>
            <div className="text-[10.5px] text-zinc-100 inline-flex items-center justify-center gap-0.5 mt-0.5">
              <span className="truncate">{EQ_LABELS[settings.eq]}</span>
              <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
            </div>
            <div className="mt-1 mx-2 h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full bg-amber-400/80 transition-all duration-75"
                style={{ width: `${clamp((settings.eqHeight / 140) * 100, 7, 100)}%` }}
              />
            </div>
          </button>
          {openMenu === 'eq' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-full mb-1.5 left-1/2 -translate-x-1/2 z-30 w-36 rounded-xl bg-[#111114] border border-white/[0.14] shadow-2xl p-1 space-y-0.5 text-left"
            >
              {EQ_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setSettings((p) => ({ ...p, eq: id }))
                    setOpenMenu(null)
                  }}
                  className={`w-full text-left px-2.5 py-1 rounded-lg text-[10.5px] ${
                    settings.eq === id ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          ref={fxCardRef}
          onDoubleClick={() => {
            sound.playClick()
            setSettings((p) => ({ ...p, effectHeight: 100 }))
          }}
          title="Колёсико мыши — высота фиолетовой кривой Effects • Двойной клик — сброс 100%"
          className="relative rounded-lg"
        >
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              sound.playClick()
              setOpenMenu((m) => (m === 'effect' ? null : 'effect'))
            }}
            className="w-full rounded-lg hover:bg-white/[0.04] py-1 px-1 transition-colors"
          >
            <div className="flex items-center justify-center gap-1 text-[9.5px] font-medium text-purple-400">
              <span>Effects</span>
              <span className="font-mono-num text-[8.5px] px-1 rounded bg-purple-400/10 text-purple-300">
                {settings.effectHeight}%
              </span>
            </div>
            <div className="text-[10.5px] text-zinc-100 inline-flex items-center justify-center gap-0.5 mt-0.5">
              <span className="truncate">{EFFECT_LABELS[settings.effect]}</span>
              <ChevronDown className="w-2.5 h-2.5 opacity-60 shrink-0" />
            </div>
            <div className="mt-1 mx-2 h-[2px] rounded-full bg-white/[0.06] overflow-hidden">
              <div
                className="h-full bg-purple-400/80 transition-all duration-75"
                style={{ width: `${clamp((settings.effectHeight / 140) * 100, 7, 100)}%` }}
              />
            </div>
          </button>
          {openMenu === 'effect' && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute bottom-full mb-1.5 right-0 z-30 w-32 rounded-xl bg-[#111114] border border-white/[0.14] shadow-2xl p-1 space-y-0.5 text-left"
            >
              {EFFECT_OPTIONS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setSettings((p) => ({ ...p, effect: id }))
                    setOpenMenu(null)
                  }}
                  className={`w-full text-left px-2.5 py-1 rounded-lg text-[10.5px] ${
                    settings.effect === id ? 'bg-zinc-100 text-zinc-950 font-semibold' : 'text-zinc-300 hover:bg-white/[0.07]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>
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

      {/* MASTER VOLUME CONTROL */}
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

      {/* FOOTER BAR: BPM Sync + Export WAV + Clean TikTok Clip MP4 */}
      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5 text-[10px] shrink-0">
        <div className="flex flex-wrap items-center gap-1.5">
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
            <span>Скачать WAV</span>
          </button>

          <div className="inline-flex items-center rounded-md bg-[#09090B] border border-white/10 p-0.5">
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setTiktokRange('screen')
              }}
              title="Клипнуть видимый участок дорожек на экране"
              className={`px-1.5 py-0.5 rounded font-mono-num text-[9px] transition-colors ${
                tiktokRange === 'screen' ? 'bg-white/15 text-white' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Экран
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setTiktokRange('transition')
              }}
              title="Клипнуть зону сведения и эквалайзера"
              className={`px-1.5 py-0.5 rounded font-mono-num text-[9px] transition-colors ${
                tiktokRange === 'transition' ? 'bg-white/15 text-white' : 'text-zinc-500 hover:text-zinc-300'
              }`}
            >
              Переход
            </button>
          </div>

          <button
            type="button"
            disabled={!canPlay || tiktokExporting}
            onClick={exportTikTokVideo}
            title="Сохранить вертикальный 9:16 TikTok-клип (чисто дорожки без названий)"
            className="px-2.5 py-1 rounded-md bg-zinc-100 hover:bg-white text-zinc-950 font-semibold inline-flex items-center gap-1 disabled:opacity-40 transition-colors"
          >
            {tiktokExporting ? <Loader2 className="w-3 h-3 animate-spin" /> : <Film className="w-3 h-3" />}
            <span>{tiktokExporting ? 'Рендер...' : 'Клип TikTok (MP4)'}</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {tiktokStatus && (
            <span className="font-mono-num text-[9.5px] text-zinc-400">{tiktokStatus}</span>
          )}
          {!embedded && onDelete && node && (
            <button
              type="button"
              onClick={() => onDelete(node.id)}
              className="inline-flex items-center gap-1 text-zinc-600 hover:text-rose-400"
            >
              <Trash2 className="w-3 h-3" />
              Удалить
            </button>
          )}
        </div>
      </div>
    </div>
  )
}
