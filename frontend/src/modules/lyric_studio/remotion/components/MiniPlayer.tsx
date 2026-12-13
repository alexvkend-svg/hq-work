import React from 'react'
import { Img, useCurrentFrame, useVideoConfig } from 'remotion'
import { TrackMeta } from '../../types/scenario'
import { LiquidGlassSheen, liquidGlassSurface } from '../widgets/shared'

interface MiniPlayerProps {
  track: TrackMeta
  durationMs: number
  accent: string
  secondaryAccent: string
  bpm?: number
}

function formatTime(ms: number): string {
  const totalSec = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(totalSec / 60)
  const s = totalSec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

export const MiniPlayer: React.FC<MiniPlayerProps> = ({
  track,
  durationMs,
  accent,
  bpm = 120,
}) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / fps
  const currentClipMs = t * 1000

  // Real absolute timestamps inside the FULL song (e.g. 01:12 / 03:40)
  const clipStartMs = Math.max(0, track.clipStartMs || 0)
  const clipDurMs = Math.max(3000, durationMs || track.durationMs || 22000)
  const fullDurationMs = Math.max(
    clipStartMs + clipDurMs,
    track.fullDurationMs || (track.clipEndMs > clipDurMs ? track.clipEndMs + 45000 : clipDurMs),
  )

  const currentAbsoluteMs = Math.min(fullDurationMs, clipStartMs + currentClipMs)
  const progressPct = Math.min(100, Math.max(0, (currentAbsoluteMs / fullDurationMs) * 100))
  const dropStartPct = Math.min(100, Math.max(0, (clipStartMs / fullDurationMs) * 100))
  const dropWidthPct = Math.min(100 - dropStartPct, Math.max(2, (clipDurMs / fullDurationMs) * 100))

  // Subtle BPM beat-pulse on cover art
  const beatsPerSec = Math.max(60, Math.min(180, bpm)) / 60
  const beat = Math.pow(0.5 + 0.5 * Math.sin(t * beatsPerSec * Math.PI * 2), 4)
  const coverScale = 1 + beat * 0.035

  return (
    <div
      className="liquid-glass"
      style={{
        ...liquidGlassSurface(28, '20px'),
        width: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 16,
      }}
    >
      <LiquidGlassSheen />

      {/* Top Row: Cover + Title/Artist + Real Full-Track Timecode */}
      <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 16 }}>
        <div
          style={{
            width: 68,
            height: 68,
            borderRadius: 16,
            overflow: 'hidden',
            flexShrink: 0,
            background: 'rgba(255, 255, 255, 0.1)',
            border: '1px solid rgba(255, 255, 255, 0.24)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 28,
            fontWeight: 700,
            color: '#fff',
            transform: `scale(${coverScale})`,
          }}
        >
          {track.coverUrl ? (
            <Img src={track.coverUrl} style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
          ) : (
            '♪'
          )}
        </div>

        <div style={{ flex: 1, minWidth: 0 }}>
          <div
            style={{
              fontSize: 24,
              fontWeight: 700,
              color: '#FFFFFF',
              letterSpacing: '-0.02em',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {track.title}
          </div>
          <div
            style={{
              fontSize: 18,
              fontWeight: 500,
              color: 'rgba(255, 255, 255, 0.65)',
              marginTop: 2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {track.artist}
          </div>
        </div>

        {/* Real full-track timecode in tabular-nums */}
        <div
          style={{
            fontSize: 18,
            fontWeight: 600,
            color: 'rgba(255, 255, 255, 0.88)',
            fontFamily: '"JetBrains Mono", monospace',
            fontVariantNumeric: 'tabular-nums',
            flexShrink: 0,
          }}
        >
          {formatTime(currentAbsoluteMs)} / {formatTime(fullDurationMs)}
        </div>
      </div>

      {/* Real Solid Full-Track iOS Scrubber (NO weird dashed pills!) */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: '100%',
          height: 14,
          display: 'flex',
          alignItems: 'center',
        }}
      >
        {/* Full Track Base */}
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: 5,
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.16)',
          }}
        >
          {/* Current Drop Zone Highlight */}
          <div
            style={{
              position: 'absolute',
              left: `${dropStartPct}%`,
              width: `${dropWidthPct}%`,
              top: 0,
              bottom: 0,
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.28)',
            }}
          />

          {/* Active Filled Progress */}
          <div
            style={{
              position: 'absolute',
              left: 0,
              width: `${progressPct}%`,
              top: 0,
              bottom: 0,
              borderRadius: 999,
              background: accent || '#FFFFFF',
            }}
          />

          {/* Glowing 11px White Knob */}
          <div
            style={{
              position: 'absolute',
              left: `${progressPct}%`,
              top: '50%',
              width: 11,
              height: 11,
              borderRadius: 999,
              background: '#FFFFFF',
              transform: 'translate(-50%, -50%)',
              boxShadow: '0 0 10px rgba(255, 255, 255, 0.9), 0 0 4px rgba(255,255,255,0.9)',
            }}
          />
        </div>
      </div>
    </div>
  )
}
