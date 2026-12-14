import React, { useMemo } from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { LyricWord, TypographyMode } from '../../types/scenario'

interface KineticLyricsProps {
  lyrics: LyricWord[]
  accent: string
  secondaryAccent: string
  mode: TypographyMode
  syncOffsetMs?: number
  isHorizontal?: boolean
}

const VOWELS = /[аеёиоуыэюяaeiouy]/i

function stretchWordVowels(word: string, extraCount: number): string {
  if (extraCount <= 0) return word
  for (let i = word.length - 1; i >= 0; i--) {
    if (VOWELS.test(word[i])) {
      return word.slice(0, i + 1) + word[i].repeat(extraCount) + word.slice(i + 1)
    }
  }
  return word
}

export const KineticLyrics: React.FC<KineticLyricsProps> = ({
  lyrics,
  accent,
  secondaryAccent,
  mode,
  syncOffsetMs = 100,
  isHorizontal = false,
}) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  // Lead highlight by syncOffsetMs (default +100ms) for snappy human-perceived audio sync
  const currentMs = (frame / fps) * 1000 + syncOffsetMs

  const lines = useMemo(() => {
    const map = new Map<number, LyricWord[]>()
    for (const w of lyrics) {
      const arr = map.get(w.lineIndex) || []
      arr.push(w)
      map.set(w.lineIndex, arr)
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([lineIndex, words]) => ({
        lineIndex,
        words,
        startMs: Math.min(...words.map((w) => w.startMs)),
        endMs: Math.max(...words.map((w) => w.endMs)),
      }))
  }, [lyrics])

  if (lines.length === 0) {
    return (
      <div
        style={{
          height: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          color: 'rgba(255,255,255,0.48)',
          fontSize: 30,
          fontWeight: 600,
        }}
      >
        Загрузи трек или MP3/WAV для синхронизации текста
      </div>
    )
  }

  let activeIdx = lines.findIndex((ln) => currentMs >= ln.startMs - 160 && currentMs <= ln.endMs + 180)
  if (activeIdx === -1) {
    activeIdx = lines.findIndex((ln) => ln.startMs > currentMs)
    if (activeIdx === -1) activeIdx = lines.length - 1
    else if (activeIdx > 0) activeIdx = activeIdx - 1
  }

  const activeLine = lines[activeIdx]
  const nextLine = lines[activeIdx + 1]
  const lineStartFrame = Math.round(((activeLine.startMs - syncOffsetMs) / 1000) * fps)
  const lineEnter = spring({
    frame: Math.max(0, frame - lineStartFrame),
    fps,
    config: { damping: 22, stiffness: 280, mass: 0.65 },
  })

  return (
    <div
      style={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
        alignItems: isHorizontal ? 'flex-start' : 'center',
        textAlign: isHorizontal ? 'left' : 'center',
        padding: isHorizontal ? '8px 12px' : '8px 14px',
        gap: 18,
        transform: `translateY(${interpolate(lineEnter, [0, 1], [16, 0])}px)`,
      }}
    >
      {/* Active Line */}
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: isHorizontal ? 'flex-start' : 'center',
          alignItems: 'baseline',
          columnGap: isHorizontal ? 16 : 18,
          rowGap: 8,
          lineHeight: 1.12,
        }}
      >
        {activeLine.words.map((w, idx) => {
          const wStartFrame = Math.round(((w.startMs - syncOffsetMs) / 1000) * fps)
          const wordDurMs = Math.max(110, w.endMs - w.startMs)
          const isStarted = currentMs >= w.startMs
          const isActive = currentMs >= w.startMs && currentMs <= w.endMs
          const shouldStretch = Boolean(w.stretch || wordDurMs > 1200)

          // Snappy Apple spring
          const pop = isStarted
            ? spring({
                frame: Math.max(0, frame - wStartFrame),
                fps,
                config: { damping: 22, stiffness: 280, mass: 0.6 },
              })
            : 0

          const wordProgress = interpolate(currentMs, [w.startMs, w.endMs], [0, 1], {
            extrapolateLeft: 'clamp',
            extrapolateRight: 'clamp',
          })

          const extraVowels = shouldStretch && isStarted ? Math.floor(wordProgress * 3) : 0
          const displayWord = stretchWordVowels(w.word, extraVowels)

          const visibleText =
            mode === 'char' && isStarted
              ? displayWord.slice(0, Math.max(1, Math.ceil(displayWord.length * Math.min(1, wordProgress * 1.4))))
              : displayWord

          const highlightColor = w.color || (w.highlight ? accent : secondaryAccent)
          const scaleX = shouldStretch && isActive ? 1 + wordProgress * 0.12 : 1
          const scale = isStarted ? interpolate(pop, [0, 1], [0.92, isActive ? 1.08 : 1.0]) : 0.96
          const translateY = isStarted ? interpolate(pop, [0, 1], [12, 0]) : 3

          return (
            <span
              key={`${activeLine.lineIndex}_${idx}`}
              style={{
                display: 'inline-block',
                fontSize: isHorizontal ? (w.highlight ? 68 : 60) : w.highlight ? 74 : 64,
                fontWeight: w.highlight ? 900 : 800,
                letterSpacing: shouldStretch && isActive ? `${wordProgress * 2.5}px` : '-0.025em',
                // Readable upcoming words: rgba(255, 255, 255, 0.44) at full opacity 1!
                color: !isStarted
                  ? 'rgba(255, 255, 255, 0.44)'
                  : isActive
                  ? '#FFFFFF'
                  : 'rgba(255, 255, 255, 0.92)',
                textShadow: isActive
                  ? `0 0 28px ${highlightColor}66, 0 4px 18px rgba(0, 0, 0, 0.45)`
                  : isStarted
                  ? '0 2px 10px rgba(0, 0, 0, 0.35)'
                  : 'none',
                transform: `translateY(${translateY}px) scale(${scale}) scaleX(${scaleX})`,
                transformOrigin: 'center bottom',
                transition: 'color 140ms ease-out',
              }}
            >
              {visibleText}
            </span>
          )
        })}
      </div>

      {/* Crisp Next Line Preview */}
      {nextLine && (
        <div
          style={{
            fontSize: isHorizontal ? 28 : 30,
            fontWeight: 600,
            color: 'rgba(255, 255, 255, 0.36)',
            letterSpacing: '-0.01em',
            maxWidth: '94%',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {nextLine.words.map((w) => w.word).join(' ')}
        </div>
      )}
    </div>
  )
}
