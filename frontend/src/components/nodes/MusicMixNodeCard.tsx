import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUpDown,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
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
  X,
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

  // Scale symmetrically around each lane's center axis so curves never slide downward when reduced
  const vScale = clamp(settings.volumeHeight / 100, 0.1, 1.4)
  const yMidA = 28
  const yOutTop = clamp(yMidA - 18 * vScale, 4, yMidA - 1.5)
  const yOutEnd = clamp(yMidA + 18 * vScale, yMidA + 1.5, 47)

  const yMidB = 74
  const yInTop = clamp(yMidB - 20 * vScale, 52, yMidB - 1.5)
  const yInStart = clamp(yMidB + 20 * vScale, yMidB + 1.5, 96)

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
  const eqMidA = 29
  const eqYOut0 = clamp(eqMidA - 14 * eqScale, 7, eqMidA - 1.5)
  const eqYOut1 = clamp(eqMidA + 14 * eqScale, eqMidA + 1.5, 45)

  const eqMidB = 74
  const eqYIn1 = clamp(eqMidB - 15 * eqScale, 54, eqMidB - 1.5)
  const eqYIn0 = clamp(eqMidB + 15 * eqScale, eqMidB + 1.5, 93)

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
  const fxMid = 54
  const fxLpBot = clamp(fxMid + 34 * fxScale, fxMid + 3, 94)
  const fxLpTop = clamp(fxMid - 34 * fxScale, 6, fxMid - 3)
  const fxHpMid = 51
  const fxHpTop = clamp(fxHpMid - 34 * fxScale, 6, fxHpMid - 3)
  const fxHpBot = clamp(fxHpMid + 34 * fxScale, fxHpMid + 3, 92)
  const fxArcBase = clamp(fxMid + 34 * fxScale, fxMid + 4, 94)
  const fxArcCtrl = clamp(fxMid - 34 * fxScale, 4, fxMid - 4)

  let fxCurve: CurveSegment[] = [
    { kind: 'M', to: { x: x0, y: fxLpBot } },
    { kind: 'C', cp1: { x: xMid, y: fxLpBot }, cp2: { x: xMid, y: fxLpTop }, to: { x: x1, y: fxLpTop } },
  ]
  if (settings.effect === 'high-pass') {
    fxCurve = [
      { kind: 'M', to: { x: x0, y: fxHpTop } },
      { kind: 'C', cp1: { x: xMid, y: fxHpTop }, cp2: { x: xMid, y: fxHpBot }, to: { x: x1, y: fxHpBot } },
    ]
  } else if (settings.effect === 'echo-wash') {
    fxCurve = [
      { kind: 'M', to: { x: x0, y: fxArcBase } },
      { kind: 'Q', cp: { x: xMid, y: fxArcCtrl }, to: { x: x1, y: fxArcBase } },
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
  const [tiktokPreviewUrl, setTiktokPreviewUrl] = useState<string | null>(null)
  const [showSafeZone, setShowSafeZone] = useState(false)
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

  const buildTikTokVisuals = (clipStart: number, clipDur: number) => {
    const W = 1080
    const H = 1920
    const stageX = 48
    const stageW = 984
    const stageH = 620
    const stageY = 610
    const progX = stageX
    const progY = stageY + stageH + 38
    const progW = stageW
    const progH = 8
    const promoW = 840
    const promoH = 104
    const promoX = Math.round((W - promoW) / 2)
    const promoY = 1326

    // 1. Multi-layer Apple Liquid Glass Dark Background (1080x1920)
    const bgCanvas = document.createElement('canvas')
    bgCanvas.width = W
    bgCanvas.height = H
    const bgCtx = bgCanvas.getContext('2d')!

    const baseGrad = bgCtx.createLinearGradient(0, 0, 0, H)
    baseGrad.addColorStop(0, '#050609')
    baseGrad.addColorStop(0.45, '#0B0D14')
    baseGrad.addColorStop(0.75, '#08090E')
    baseGrad.addColorStop(1, '#050507')
    bgCtx.fillStyle = baseGrad
    bgCtx.fillRect(0, 0, W, H)

    // Soft ambient mesh glow blobs (OBHOD Space silver / sky / violet / whisper of amber)
    const drawBlob = (cx: number, cy: number, r: number, color: string) => {
      const g = bgCtx.createRadialGradient(cx, cy, 0, cx, cy, r)
      g.addColorStop(0, color)
      g.addColorStop(1, 'rgba(0,0,0,0)')
      bgCtx.fillStyle = g
      bgCtx.fillRect(cx - r, cy - r, r * 2, r * 2)
    }
    drawBlob(220, 460, 520, 'rgba(56, 189, 248, 0.14)')
    drawBlob(880, 960, 560, 'rgba(139, 92, 246, 0.12)')
    drawBlob(540, 1280, 460, 'rgba(251, 191, 36, 0.055)')
    drawBlob(540, 920, 620, 'rgba(228, 228, 231, 0.045)')

    // Subtle micro-grid faded softly away from the center stage
    bgCtx.save()
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.026)'
    bgCtx.lineWidth = 1.5
    const gridStep = 54
    for (let x = 0; x <= W; x += gridStep) {
      bgCtx.beginPath()
      bgCtx.moveTo(x, 0)
      bgCtx.lineTo(x, H)
      bgCtx.stroke()
    }
    for (let y = 0; y <= H; y += gridStep) {
      bgCtx.beginPath()
      bgCtx.moveTo(0, y)
      bgCtx.lineTo(W, y)
      bgCtx.stroke()
    }
    // Mask grid gently at outer edges
    const gridMask = bgCtx.createRadialGradient(W * 0.5, H * 0.49, 240, W * 0.5, H * 0.49, 860)
    gridMask.addColorStop(0, 'rgba(0,0,0,0)')
    gridMask.addColorStop(1, 'rgba(6,7,10,0.88)')
    bgCtx.fillStyle = gridMask
    bgCtx.fillRect(0, 0, W, H)
    bgCtx.restore()

    // Subtle film grain texture (deterministic PRNG to avoid banding on OLED)
    let seed = 133791
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0
      return seed / 4294967296
    }
    for (let i = 0; i < 4200; i++) {
      const gx = rand() * W
      const gy = rand() * H
      const a = 0.015 + rand() * 0.026
      bgCtx.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(148,163,184,${a.toFixed(3)})`
      bgCtx.fillRect(gx, gy, 2, 2)
    }

    // Minimalist hairline accents framing the center safe zone
    const drawHairline = (y: number, alpha: number) => {
      const hg = bgCtx.createLinearGradient(80, y, W - 80, y)
      hg.addColorStop(0, 'rgba(255,255,255,0)')
      hg.addColorStop(0.5, `rgba(255,255,255,${alpha})`)
      hg.addColorStop(1, 'rgba(255,255,255,0)')
      bgCtx.strokeStyle = hg
      bgCtx.lineWidth = 1.5
      bgCtx.beginPath()
      bgCtx.moveTo(80, y)
      bgCtx.lineTo(W - 80, y)
      bgCtx.stroke()
    }
    drawHairline(560, 0.12)
    drawHairline(1292, 0.09)

    // Upper Safe Zone Brand Watermark (OBHOD STUDIO) & Clean Format Pill (zero track names!)
    bgCtx.save()
    // Left watermark pill
    bgCtx.fillStyle = 'rgba(18, 20, 28, 0.55)'
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
    bgCtx.lineWidth = 1.5
    bgCtx.beginPath()
    bgCtx.roundRect(64, 248, 244, 46, 23)
    bgCtx.fill()
    bgCtx.stroke()
    // Tiny diamond mark
    bgCtx.fillStyle = 'rgba(228, 228, 231, 0.65)'
    bgCtx.beginPath()
    bgCtx.moveTo(92, 263)
    bgCtx.lineTo(100, 271)
    bgCtx.lineTo(92, 279)
    bgCtx.lineTo(84, 271)
    bgCtx.closePath()
    bgCtx.fill()
    bgCtx.font = '600 18px "JetBrains Mono", "Inter", system-ui, sans-serif'
    bgCtx.fillStyle = 'rgba(228, 228, 231, 0.52)'
    bgCtx.textBaseline = 'middle'
    bgCtx.fillText('OBHOD STUDIO', 114, 271.5)

    // Right status pill inside safe zone
    bgCtx.fillStyle = 'rgba(18, 20, 28, 0.55)'
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.10)'
    bgCtx.beginPath()
    bgCtx.roundRect(W - 64 - 196, 248, 196, 46, 23)
    bgCtx.fill()
    bgCtx.stroke()
    bgCtx.fillStyle = '#38BDF8'
    bgCtx.beginPath()
    bgCtx.arc(W - 64 - 170, 271, 5, 0, Math.PI * 2)
    bgCtx.fill()
    bgCtx.font = '500 17px "JetBrains Mono", "Inter", system-ui, sans-serif'
    bgCtx.fillStyle = 'rgba(228, 228, 231, 0.58)'
    bgCtx.fillText('AUDIO MIX', W - 64 - 152, 271.5)
    bgCtx.restore()

    // Frosted Apple Liquid Glass outer card frame around pure track stage
    bgCtx.save()
    bgCtx.shadowColor = 'rgba(0, 0, 0, 0.85)'
    bgCtx.shadowBlur = 64
    bgCtx.shadowOffsetY = 24
    bgCtx.fillStyle = 'rgba(14, 15, 21, 0.78)'
    bgCtx.beginPath()
    bgCtx.roundRect(stageX - 10, stageY - 10, stageW + 20, stageH + 20, 32)
    bgCtx.fill()
    bgCtx.restore()

    const rimGrad = bgCtx.createLinearGradient(stageX, stageY - 10, stageX + stageW, stageY + stageH + 10)
    rimGrad.addColorStop(0, 'rgba(255, 255, 255, 0.22)')
    rimGrad.addColorStop(0.35, 'rgba(56, 189, 248, 0.18)')
    rimGrad.addColorStop(0.68, 'rgba(192, 132, 252, 0.16)')
    rimGrad.addColorStop(1, 'rgba(255, 255, 255, 0.10)')
    bgCtx.strokeStyle = rimGrad
    bgCtx.lineWidth = 2
    bgCtx.beginPath()
    bgCtx.roundRect(stageX - 10, stageY - 10, stageW + 20, stageH + 20, 32)
    bgCtx.stroke()

    // Top inner specular highlight on the glass card
    const specGrad = bgCtx.createLinearGradient(stageX + 40, stageY - 9, stageX + stageW - 40, stageY - 9)
    specGrad.addColorStop(0, 'rgba(255,255,255,0)')
    specGrad.addColorStop(0.5, 'rgba(255,255,255,0.28)')
    specGrad.addColorStop(1, 'rgba(255,255,255,0)')
    bgCtx.strokeStyle = specGrad
    bgCtx.lineWidth = 2
    bgCtx.beginPath()
    bgCtx.moveTo(stageX + 40, stageY - 9)
    bgCtx.lineTo(stageX + stageW - 40, stageY - 9)
    bgCtx.stroke()

    // Native Liquid Glass @obhodpay Promo Capsule in TikTok Safe Zone (above y=1480)
    bgCtx.save()
    bgCtx.shadowColor = 'rgba(0, 0, 0, 0.72)'
    bgCtx.shadowBlur = 34
    bgCtx.shadowOffsetY = 12
    const promoFill = bgCtx.createLinearGradient(promoX, promoY, promoX + promoW, promoY + promoH)
    promoFill.addColorStop(0, 'rgba(20, 24, 34, 0.86)')
    promoFill.addColorStop(0.5, 'rgba(14, 17, 25, 0.82)')
    promoFill.addColorStop(1, 'rgba(16, 22, 34, 0.88)')
    bgCtx.fillStyle = promoFill
    bgCtx.beginPath()
    bgCtx.roundRect(promoX, promoY, promoW, promoH, 52)
    bgCtx.fill()
    bgCtx.restore()

    const promoBorder = bgCtx.createLinearGradient(promoX, promoY, promoX + promoW, promoY + promoH)
    promoBorder.addColorStop(0, 'rgba(56, 189, 248, 0.52)')
    promoBorder.addColorStop(0.5, 'rgba(255, 255, 255, 0.16)')
    promoBorder.addColorStop(1, 'rgba(56, 189, 248, 0.36)')
    bgCtx.strokeStyle = promoBorder
    bgCtx.lineWidth = 2
    bgCtx.beginPath()
    bgCtx.roundRect(promoX, promoY, promoW, promoH, 52)
    bgCtx.stroke()

    // Inner specular highlight across capsule top edge
    const pSpec = bgCtx.createLinearGradient(promoX + 60, promoY + 1, promoX + promoW - 60, promoY + 1)
    pSpec.addColorStop(0, 'rgba(255,255,255,0)')
    pSpec.addColorStop(0.5, 'rgba(255,255,255,0.28)')
    pSpec.addColorStop(1, 'rgba(255,255,255,0)')
    bgCtx.strokeStyle = pSpec
    bgCtx.lineWidth = 1.5
    bgCtx.beginPath()
    bgCtx.moveTo(promoX + 60, promoY + 1.5)
    bgCtx.lineTo(promoX + promoW - 60, promoY + 1.5)
    bgCtx.stroke()

    // Circular Telegram Icon Badge + Paper Plane SVG path
    const icX = promoX + 54
    const icY = promoY + promoH * 0.5
    const icGrad = bgCtx.createLinearGradient(icX - 30, icY - 30, icX + 30, icY + 30)
    icGrad.addColorStop(0, '#38BDF8')
    icGrad.addColorStop(1, '#0284C7')
    bgCtx.save()
    bgCtx.shadowColor = 'rgba(56, 189, 248, 0.45)'
    bgCtx.shadowBlur = 18
    bgCtx.fillStyle = icGrad
    bgCtx.beginPath()
    bgCtx.arc(icX, icY, 31, 0, Math.PI * 2)
    bgCtx.fill()
    bgCtx.restore()

    // Crisp vector Telegram paper plane
    bgCtx.save()
    bgCtx.translate(icX - 15, icY - 14)
    bgCtx.scale(1.22, 1.22)
    bgCtx.fillStyle = '#FFFFFF'
    bgCtx.beginPath()
    bgCtx.moveTo(22.2, 3.2)
    bgCtx.lineTo(1.8, 11.1)
    bgCtx.lineTo(8.3, 13.7)
    bgCtx.lineTo(18.6, 6.8)
    bgCtx.lineTo(10.8, 14.9)
    bgCtx.lineTo(11.1, 21.0)
    bgCtx.lineTo(14.5, 17.6)
    bgCtx.lineTo(19.2, 21.1)
    bgCtx.closePath()
    bgCtx.fill()
    bgCtx.restore()

    // High-contrast promo typography
    bgCtx.save()
    bgCtx.textBaseline = 'middle'
    bgCtx.font = '500 23px "Inter", "Segoe UI", system-ui, sans-serif'
    bgCtx.fillStyle = 'rgba(228, 228, 231, 0.84)'
    bgCtx.fillText('Подписки и пополнение выгоднее', promoX + 106, promoY + 37)

    bgCtx.shadowColor = 'rgba(56, 189, 248, 0.45)'
    bgCtx.shadowBlur = 14
    bgCtx.font = '700 30px "Inter", "Segoe UI", system-ui, sans-serif'
    bgCtx.fillStyle = '#FFFFFF'
    bgCtx.fillText('@obhodpay', promoX + 106, promoY + 71)
    bgCtx.shadowBlur = 0

    const handleW = bgCtx.measureText('@obhodpay').width
    bgCtx.font = '500 21px "JetBrains Mono", "Inter", system-ui, sans-serif'
    bgCtx.fillStyle = 'rgba(148, 163, 184, 0.86)'
    bgCtx.fillText('·  t.me/obhodpay', promoX + 118 + handleW, promoY + 72)

    // Subtle right arrow pill inside capsule
    const arrowX = promoX + promoW - 54
    const arrowY = promoY + promoH * 0.5
    bgCtx.fillStyle = 'rgba(255, 255, 255, 0.08)'
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.14)'
    bgCtx.lineWidth = 1.5
    bgCtx.beginPath()
    bgCtx.arc(arrowX, arrowY, 22, 0, Math.PI * 2)
    bgCtx.fill()
    bgCtx.stroke()
    bgCtx.strokeStyle = 'rgba(255, 255, 255, 0.88)'
    bgCtx.lineWidth = 2.5
    bgCtx.lineCap = 'round'
    bgCtx.lineJoin = 'round'
    bgCtx.beginPath()
    bgCtx.moveTo(arrowX - 6, arrowY)
    bgCtx.lineTo(arrowX + 6, arrowY)
    bgCtx.moveTo(arrowX + 1, arrowY - 5)
    bgCtx.lineTo(arrowX + 6, arrowY)
    bgCtx.lineTo(arrowX + 1, arrowY + 5)
    bgCtx.stroke()
    bgCtx.restore()

    // Soft cinematic edge vignette focusing tightly on the center
    const vig = bgCtx.createRadialGradient(W * 0.5, H * 0.48, 360, W * 0.5, H * 0.5, 1180)
    vig.addColorStop(0, 'rgba(0,0,0,0)')
    vig.addColorStop(1, 'rgba(0,0,0,0.52)')
    bgCtx.fillStyle = vig
    bgCtx.fillRect(0, 0, W, H)

    // 2. Seamless Ambient Particles Overlay (1080x1920 RGBA)
    const particlesCanvas = document.createElement('canvas')
    particlesCanvas.width = W
    particlesCanvas.height = H
    const ptCtx = particlesCanvas.getContext('2d')!
    for (let i = 0; i < 46; i++) {
      const px = rand() * W
      const py = rand() * H
      // Keep main particles softly framing edges/top/bottom outside center waveform
      if (py > stageY - 20 && py < stageY + stageH + 20 && px > stageX && px < stageX + stageW) continue
      const pr = 1.4 + rand() * 3.2
      const alpha = 0.08 + rand() * 0.22
      const col = i % 3 === 0 ? `rgba(56,189,248,${alpha.toFixed(3)})` : `rgba(228,228,231,${alpha.toFixed(3)})`
      const pg = ptCtx.createRadialGradient(px, py, 0, px, py, pr * 2.4)
      pg.addColorStop(0, col)
      pg.addColorStop(1, 'rgba(0,0,0,0)')
      ptCtx.fillStyle = pg
      ptCtx.beginPath()
      ptCtx.arc(px, py, pr * 2.4, 0, Math.PI * 2)
      ptCtx.fill()
    }

    // 3. Pure Track Stage Layers (unplayed vs played — strictly ZERO track titles/names!)
    const drawStageLayer = (isPlayed: boolean): HTMLCanvasElement => {
      const c = document.createElement('canvas')
      c.width = stageW
      c.height = stageH
      const ctx = c.getContext('2d')!

      const stBg = ctx.createLinearGradient(0, 0, 0, stageH)
      stBg.addColorStop(0, '#0C0E14')
      stBg.addColorStop(0.5, '#090A0F')
      stBg.addColorStop(1, '#0C0D12')
      ctx.fillStyle = stBg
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
        const tg = ctx.createLinearGradient(tx0, 0, tx1, 0)
        tg.addColorStop(0, 'rgba(56, 189, 248, 0.04)')
        tg.addColorStop(0.5, 'rgba(255, 255, 255, 0.055)')
        tg.addColorStop(1, 'rgba(192, 132, 252, 0.045)')
        ctx.fillStyle = tg
        ctx.fillRect(tx0, 0, Math.max(2, tx1 - tx0), stageH)
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
        ctx.lineWidth = 2
        ctx.beginPath()
        ctx.moveTo(tx0, 0)
        ctx.lineTo(tx0, stageH)
        ctx.moveTo(tx1, 0)
        ctx.lineTo(tx1, stageH)
        ctx.stroke()
      }

      // Center subtle lane separator
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.06)'
      ctx.lineWidth = 1.5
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
          const alpha = b.present ? (isPlayed ? b.alpha : b.alpha * 0.42) : b.alpha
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

      // Automation Curves with subtle ambient glow + crisp core matching symmetric wheel heights
      if (timing.hasTransition) {
        const segs = computeCurveSegments(settings, x0Pct, x1Pct)
        const strokeGlowing = (s: CurveSegment[], color: string, coreAlpha: number, coreW: number) => {
          drawCurveOnCanvas(ctx, s, stageW, stageH, color, isPlayed ? 0.24 : 0.14, coreW * 2.8)
          drawCurveOnCanvas(ctx, s, stageW, stageH, color, coreAlpha, coreW)
        }
        strokeGlowing(segs.volA, '#38BDF8', isPlayed ? 0.96 : 0.84, 4.8)
        strokeGlowing(segs.volB, '#38BDF8', isPlayed ? 0.96 : 0.84, 4.8)
        strokeGlowing(segs.eqA, '#FBBF24', isPlayed ? 0.92 : 0.78, 4.2)
        strokeGlowing(segs.eqB, '#FBBF24', isPlayed ? 0.92 : 0.78, 4.2)
        strokeGlowing(segs.fxCurve, '#C084FC', isPlayed ? 0.94 : 0.8, 4.8)
      }

      return c
    }

    const unplayedCanvas = drawStageLayer(false)
    const playedCanvas = drawStageLayer(true)

    // 4. Glowing white vertical playhead sprite (20 x stageH)
    const phCanvas = document.createElement('canvas')
    phCanvas.width = 20
    phCanvas.height = stageH
    const phCtx = phCanvas.getContext('2d')!
    const grad = phCtx.createLinearGradient(0, 0, 20, 0)
    grad.addColorStop(0, 'rgba(255,255,255,0)')
    grad.addColorStop(0.35, 'rgba(255,255,255,0.42)')
    grad.addColorStop(0.5, 'rgba(255,255,255,1)')
    grad.addColorStop(0.65, 'rgba(255,255,255,0.42)')
    grad.addColorStop(1, 'rgba(255,255,255,0)')
    phCtx.fillStyle = grad
    phCtx.fillRect(0, 0, 20, stageH)
    phCtx.fillStyle = 'rgba(255,255,255,0.98)'
    phCtx.fillRect(8.5, 0, 3, stageH)

    // 5. Sleek Progress Bar (rail + luminous silver-sky fill)
    const progBgCanvas = document.createElement('canvas')
    progBgCanvas.width = progW
    progBgCanvas.height = progH
    const pbgCtx = progBgCanvas.getContext('2d')!
    pbgCtx.fillStyle = '#07080C'
    pbgCtx.fillRect(0, 0, progW, progH)
    pbgCtx.fillStyle = 'rgba(255, 255, 255, 0.11)'
    pbgCtx.beginPath()
    pbgCtx.roundRect(0, 0, progW, progH, progH * 0.5)
    pbgCtx.fill()

    const progFgCanvas = document.createElement('canvas')
    progFgCanvas.width = progW
    progFgCanvas.height = progH
    const pfgCtx = progFgCanvas.getContext('2d')!
    pfgCtx.fillStyle = '#07080C'
    pfgCtx.fillRect(0, 0, progW, progH)
    const pfgGrad = pfgCtx.createLinearGradient(0, 0, progW, 0)
    pfgGrad.addColorStop(0, '#E4E4E7')
    pfgGrad.addColorStop(0.6, '#38BDF8')
    pfgGrad.addColorStop(1, '#C084FC')
    pfgCtx.fillStyle = pfgGrad
    pfgCtx.beginPath()
    pfgCtx.roundRect(0, 0, progW, progH, progH * 0.5)
    pfgCtx.fill()

    // 6. Soft diagonal Liquid Glass shimmer glint for @obhodpay capsule (160 x 104 RGBA)
    const shimmerCanvas = document.createElement('canvas')
    shimmerCanvas.width = 160
    shimmerCanvas.height = promoH
    const shCtx = shimmerCanvas.getContext('2d')!
    const shGrad = shCtx.createLinearGradient(0, 0, 160, promoH * 0.35)
    shGrad.addColorStop(0, 'rgba(255,255,255,0)')
    shGrad.addColorStop(0.45, 'rgba(255,255,255,0.16)')
    shGrad.addColorStop(0.55, 'rgba(255,255,255,0.22)')
    shGrad.addColorStop(1, 'rgba(255,255,255,0)')
    shCtx.fillStyle = shGrad
    shCtx.fillRect(0, 6, 160, promoH - 12)
    // Fade top & bottom edges smoothly so glint stays strictly inside rounded capsule
    shCtx.globalCompositeOperation = 'destination-in'
    const vFade = shCtx.createLinearGradient(0, 0, 0, promoH)
    vFade.addColorStop(0, 'rgba(0,0,0,0)')
    vFade.addColorStop(0.18, 'rgba(0,0,0,1)')
    vFade.addColorStop(0.82, 'rgba(0,0,0,1)')
    vFade.addColorStop(1, 'rgba(0,0,0,0)')
    shCtx.fillStyle = vFade
    shCtx.fillRect(0, 0, 160, promoH)
    shCtx.globalCompositeOperation = 'source-over'

    return {
      bgCanvas,
      particlesCanvas,
      unplayedCanvas,
      playedCanvas,
      phCanvas,
      progBgCanvas,
      progFgCanvas,
      shimmerCanvas,
      stageX,
      stageY,
      stageW,
      stageH,
      progX,
      progY,
      progW,
      progH,
      promoX,
      promoY,
      promoW,
      promoH,
    }
  }

  const getClipWindow = () => {
    let clipStart = viewStartSec
    let clipDur = clamp(viewSpanSec, 4, 60)
    if (tiktokRange === 'transition') {
      clipDur = clamp(timing.transSec + 10, 8, 45)
      clipStart = timing.mixStart - 5
    } else if (viewSpanSec > 60) {
      clipStart = viewStartSec + (viewSpanSec - 60) * 0.5
      clipDur = 60
    }
    return { clipStart, clipDur }
  }

  const openTikTokPreview = () => {
    sound.playClick()
    const { clipStart, clipDur } = getClipWindow()
    const v = buildTikTokVisuals(clipStart, clipDur)
    // Composite single crisp snapshot frame (playhead at 55% so both played & unplayed show)
    const snap = document.createElement('canvas')
    snap.width = 1080
    snap.height = 1920
    const ctx = snap.getContext('2d')!
    ctx.drawImage(v.bgCanvas, 0, 0)
    ctx.drawImage(v.particlesCanvas, 0, 0)
    ctx.drawImage(v.unplayedCanvas, v.stageX, v.stageY)
    const splitW = Math.round(v.stageW * 0.55)
    ctx.drawImage(v.playedCanvas, 0, 0, splitW, v.stageH, v.stageX, v.stageY, splitW, v.stageH)
    ctx.drawImage(v.phCanvas, v.stageX + splitW - 10, v.stageY)
    ctx.drawImage(v.progBgCanvas, v.progX, v.progY)
    const progSplit = Math.round(v.progW * 0.55)
    ctx.drawImage(v.progFgCanvas, 0, 0, progSplit, v.progH, v.progX, v.progY, progSplit, v.progH)
    ctx.drawImage(v.shimmerCanvas, v.promoX + 260, v.promoY)
    setTiktokPreviewUrl(snap.toDataURL('image/png'))
  }

  /**
   * Renders a rich 9:16 (1080x1920) Liquid Glass Dark TikTok MP4 clip containing ONLY the pure
   * track lanes + ambient depth + progress bar + @obhodpay capsule with periodic shimmer.
   */
  const exportTikTokVideo = async () => {
    const bufA = bufARef.current
    const bufB = bufBRef.current
    if ((!bufA && !bufB) || tiktokExporting) return

    setTiktokExporting(true)
    setTiktokStatus('Подготовка аудио и дорожек...')
    sound.playClick()
    try {
      const { clipStart, clipDur } = getClipWindow()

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

      // 2. Render rich Liquid Glass Dark assets
      const v = buildTikTokVisuals(clipStart, clipDur)

      setTiktokStatus('Рендер Liquid Glass MP4...')
      const [bgBlob, particlesBlob, unplayedBlob, playedBlob, phBlob, progBgBlob, progFgBlob, shimmerBlob] =
        await Promise.all([
          canvasToPngBlob(v.bgCanvas),
          canvasToPngBlob(v.particlesCanvas),
          canvasToPngBlob(v.unplayedCanvas),
          canvasToPngBlob(v.playedCanvas),
          canvasToPngBlob(v.phCanvas),
          canvasToPngBlob(v.progBgCanvas),
          canvasToPngBlob(v.progFgCanvas),
          canvasToPngBlob(v.shimmerCanvas),
        ])

      const form = new FormData()
      form.append('bg_png', bgBlob, 'bg.png')
      form.append('particles_png', particlesBlob, 'particles.png')
      form.append('unplayed_png', unplayedBlob, 'unplayed.png')
      form.append('played_png', playedBlob, 'played.png')
      form.append('playhead_png', phBlob, 'playhead.png')
      form.append('prog_bg_png', progBgBlob, 'prog_bg.png')
      form.append('prog_fg_png', progFgBlob, 'prog_fg.png')
      form.append('shimmer_png', shimmerBlob, 'shimmer.png')
      form.append('audio_wav', audioBlob, 'audio.wav')
      form.append('duration', clipDur.toFixed(3))
      form.append('stage_x', String(v.stageX))
      form.append('stage_y', String(v.stageY))
      form.append('stage_w', String(v.stageW))
      form.append('stage_h', String(v.stageH))
      form.append('prog_x', String(v.progX))
      form.append('prog_y', String(v.progY))
      form.append('prog_w', String(v.progW))
      form.append('prog_h', String(v.progH))
      form.append('promo_x', String(v.promoX))
      form.append('promo_y', String(v.promoY))
      form.append('promo_w', String(v.promoW))
      form.append('promo_h', String(v.promoH))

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
            disabled={!canPlay}
            onClick={openTikTokPreview}
            title="Посмотреть кадр TikTok 9:16 (Liquid Glass + @obhodpay)"
            className="px-2 py-1 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-200 inline-flex items-center gap-1 disabled:opacity-40 transition-colors"
          >
            <Eye className="w-3 h-3" />
            <span>Превью</span>
          </button>

          <button
            type="button"
            disabled={!canPlay || tiktokExporting}
            onClick={exportTikTokVideo}
            title="Сохранить вертикальный 9:16 Liquid Glass TikTok-клип с @obhodpay (без названий треков)"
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

      {/* Liquid Glass 9:16 TikTok Preview Modal */}
      {tiktokPreviewUrl && (
        <div
          className="fixed inset-0 z-[100001] bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setTiktokPreviewUrl(null)}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <div
            className="relative rounded-2xl bg-[#101218]/95 border border-white/15 shadow-2xl p-3 flex flex-col items-center gap-2.5 max-h-[92vh]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-full flex items-center justify-between gap-4 px-1">
              <div className="text-[11px] font-medium text-zinc-200 flex items-center gap-2">
                <span>Превью TikTok · 9:16</span>
                <button
                  type="button"
                  onClick={() => setShowSafeZone((s) => !s)}
                  className={`px-2 py-0.5 rounded-full text-[9.5px] font-mono-num border transition-colors ${
                    showSafeZone
                      ? 'bg-sky-500/20 text-sky-300 border-sky-400/40'
                      : 'bg-white/[0.05] text-zinc-400 border-white/10 hover:text-zinc-200'
                  }`}
                >
                  Safe Zone {showSafeZone ? 'ON' : 'OFF'}
                </button>
              </div>
              <button
                type="button"
                onClick={() => setTiktokPreviewUrl(null)}
                className="p-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-zinc-300"
                title="Закрыть превью"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="relative aspect-[9/16] h-[min(72vh,640px)] rounded-xl overflow-hidden border border-white/15 shadow-xl bg-[#050609]">
              <img src={tiktokPreviewUrl} alt="TikTok 9:16 Preview" className="w-full h-full object-contain" />
              {showSafeZone && (
                <div className="pointer-events-none absolute inset-0">
                  {/* Top TikTok UI unsafe zone (~11.5%) */}
                  <div className="absolute top-0 inset-x-0 h-[11.5%] bg-rose-500/15 border-b border-dashed border-rose-400/50 flex items-end justify-center pb-1">
                    <span className="font-mono-num text-[8px] text-rose-200/90">Верхний UI TikTok</span>
                  </div>
                  {/* Right icons unsafe zone (~17%) */}
                  <div className="absolute right-0 top-[39%] bottom-[23%] w-[17%] bg-rose-500/15 border-l border-dashed border-rose-400/50" />
                  {/* Bottom caption unsafe zone (~23%) */}
                  <div className="absolute bottom-0 inset-x-0 h-[23%] bg-rose-500/15 border-t border-dashed border-rose-400/50 flex items-start justify-center pt-1">
                    <span className="font-mono-num text-[8px] text-rose-200/90">Нижний UI и описание TikTok</span>
                  </div>
                </div>
              )}
            </div>

            <div className="w-full flex items-center justify-end gap-2 px-1">
              <button
                type="button"
                onClick={() => setTiktokPreviewUrl(null)}
                className="px-3 py-1 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[10.5px] text-zinc-300"
              >
                Закрыть
              </button>
              <button
                type="button"
                disabled={tiktokExporting}
                onClick={() => {
                  setTiktokPreviewUrl(null)
                  exportTikTokVideo()
                }}
                className="px-3 py-1 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-semibold text-[10.5px] inline-flex items-center gap-1 disabled:opacity-40"
              >
                <Film className="w-3 h-3" />
                Скачать MP4
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
