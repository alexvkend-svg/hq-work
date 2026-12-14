import { LyricWord } from '../types/scenario'

export interface LyricLineGroup {
  lineIndex: number
  text: string
  startMs: number
  endMs: number
  words: LyricWord[]
}

export function groupLyricsIntoLines(lyrics: LyricWord[]): LyricLineGroup[] {
  const map = new Map<number, LyricWord[]>()
  for (const w of lyrics) {
    const arr = map.get(w.lineIndex) || []
    arr.push(w)
    map.set(w.lineIndex, arr)
  }
  return Array.from(map.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([lineIndex, words]) => {
      const sorted = [...words].sort((a, b) => a.startMs - b.startMs)
      return {
        lineIndex,
        text: sorted.map((w) => w.word).join(' '),
        startMs: sorted.length ? Math.min(...sorted.map((w) => w.startMs)) : 0,
        endMs: sorted.length ? Math.max(...sorted.map((w) => w.endMs)) : 0,
        words: sorted,
      }
    })
}

export function buildWordsForLine(
  lineText: string,
  lineIndex: number,
  startMs: number,
  endMs: number,
): LyricWord[] {
  const rawWords = lineText.trim().split(/\s+/).filter(Boolean)
  if (rawWords.length === 0) return []
  const totalDur = Math.max(350, endMs - startMs)
  const totalChars = rawWords.reduce((acc, w) => acc + Math.max(2, w.length), 0)
  let cursor = startMs

  return rawWords.map((word, idx) => {
    const weight = Math.max(2, word.length) / Math.max(1, totalChars)
    const dur = idx === rawWords.length - 1 ? Math.max(160, startMs + totalDur - cursor) : Math.max(140, Math.round(totalDur * weight))
    const wStart = Math.round(cursor)
    const wEnd = Math.round(cursor + dur)
    cursor += dur
    const isLong = dur > 950 || word.length >= 8
    return {
      word,
      startMs: wStart,
      endMs: Math.max(wStart + 120, wEnd),
      lineIndex,
      highlight: idx === 0 || word.length >= 6,
      stretch: isLong,
    }
  })
}

/**
 * Compute RMS energy envelope (50ms frames) via Web Audio API and detect
 * active vocal/beat segments, then align lyric lines across high-energy windows.
 */
export async function autoAlignLyricsByEnergy(
  rawText: string,
  audioUrl: string | undefined,
  durationSec: number,
  fallbackEnergyCurve?: number[],
): Promise<{ words: LyricWord[]; bpmEstimate: number; method: string }> {
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) {
    return { words: [], bpmEstimate: 120, method: 'empty' }
  }

  const totalMs = Math.max(4000, Math.round((durationSec || 15) * 1000))
  let envelope: number[] = []

  if (audioUrl) {
    try {
      const resp = await fetch(audioUrl)
      if (resp.ok) {
        const arrBuf = await resp.arrayBuffer()
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext
        const ctx = new AudioCtx()
        try {
          const audioBuf = await ctx.decodeAudioData(arrBuf)
          const channel = audioBuf.getChannelData(0)
          const sr = audioBuf.sampleRate
          const hop = Math.max(1, Math.floor(sr * 0.05)) // 50ms windows
          const frames: number[] = []
          for (let i = 0; i < channel.length; i += hop) {
            let sum = 0
            const end = Math.min(channel.length, i + hop)
            for (let j = i; j < end; j++) {
              sum += channel[j] * channel[j]
            }
            frames.push(Math.sqrt(sum / Math.max(1, end - i)))
          }
          const maxVal = Math.max(0.0001, ...frames)
          envelope = frames.map((v) => v / maxVal)
        } finally {
          await ctx.close().catch(() => {})
        }
      }
    } catch {
      // Fallback to energyCurve below
    }
  }

  if (envelope.length === 0 && fallbackEnergyCurve && fallbackEnergyCurve.length > 0) {
    const maxVal = Math.max(0.0001, ...fallbackEnergyCurve)
    envelope = fallbackEnergyCurve.map((v) => v / maxVal)
  }

  // Detect beat/onset peaks for rough BPM estimate
  let bpmEstimate = 124
  if (envelope.length > 10) {
    const peaks: number[] = []
    const stepMs = totalMs / envelope.length
    for (let i = 1; i < envelope.length - 1; i++) {
      if (envelope[i] > 0.48 && envelope[i] > envelope[i - 1] && envelope[i] >= envelope[i + 1]) {
        const tMs = i * stepMs
        if (peaks.length === 0 || tMs - peaks[peaks.length - 1] > 260) {
          peaks.push(tMs)
        }
      }
    }
    if (peaks.length >= 3) {
      const diffs: number[] = []
      for (let i = 1; i < peaks.length; i++) diffs.push(peaks[i] - peaks[i - 1])
      diffs.sort((a, b) => a - b)
      const medianDiff = diffs[Math.floor(diffs.length / 2)]
      if (medianDiff > 240 && medianDiff < 1200) {
        bpmEstimate = Math.round(Math.min(180, Math.max(70, 60000 / medianDiff)))
      }
    }
  }

  // Find active vocal/energy start & end bounds (skip leading/trailing silence)
  let activeStartMs = 250
  let activeEndMs = totalMs - 250
  if (envelope.length > 4) {
    const stepMs = totalMs / envelope.length
    const firstActive = envelope.findIndex((v) => v > 0.16)
    let lastActive = envelope.length - 1
    for (let i = envelope.length - 1; i >= 0; i--) {
      if (envelope[i] > 0.14) {
        lastActive = i
        break
      }
    }
    if (firstActive >= 0) activeStartMs = Math.max(150, Math.round(firstActive * stepMs))
    if (lastActive > firstActive) activeEndMs = Math.min(totalMs - 150, Math.round((lastActive + 1) * stepMs))
  }

  // Weight each line by character count + boost slightly if an energy peak aligns nearby
  const usableMs = Math.max(2000, activeEndMs - activeStartMs)
  const lineWeights = lines.map((l) => Math.max(6, l.replace(/\s+/g, '').length))
  const totalWeight = lineWeights.reduce((a, b) => a + b, 0)

  const allWords: LyricWord[] = []
  let cursorMs = activeStartMs

  lines.forEach((lineText, idx) => {
    const share = (lineWeights[idx] / Math.max(1, totalWeight)) * usableMs
    const rawStart = cursorMs
    let rawEnd = idx === lines.length - 1 ? activeEndMs : Math.min(activeEndMs, rawStart + share)

    // Snap line start slightly toward nearest local energy onset if within +-180ms
    if (envelope.length > 8 && idx > 0) {
      const stepMs = totalMs / envelope.length
      const centerFrame = Math.round(rawStart / stepMs)
      const searchRad = Math.max(1, Math.round(180 / stepMs))
      let bestFrame = centerFrame
      let bestJump = 0
      for (let f = Math.max(1, centerFrame - searchRad); f <= Math.min(envelope.length - 1, centerFrame + searchRad); f++) {
        const jump = envelope[f] - envelope[f - 1]
        if (jump > bestJump) {
          bestJump = jump
          bestFrame = f
        }
      }
      if (bestJump > 0.12) {
        const snapped = Math.round(bestFrame * stepMs)
        if (snapped > cursorMs - 140 && snapped < rawEnd - 300) {
          rawEnd = Math.max(snapped + 350, rawEnd)
        }
      }
    }

    const lineGap = idx < lines.length - 1 ? Math.min(110, Math.round(share * 0.08)) : 0
    const words = buildWordsForLine(lineText, idx, rawStart, Math.max(rawStart + 320, rawEnd - lineGap))
    allWords.push(...words)
    cursorMs = rawEnd
  })

  return {
    words: allWords,
    bpmEstimate,
    method: envelope.length > 0 ? 'web-audio-energy' : 'proportional',
  }
}
