import React from 'react'
import { useCurrentFrame, useVideoConfig } from 'remotion'
import { LiquidGlassSheen, liquidGlassSurface } from '../widgets/shared'

interface StatusBarIslandProps {
  time?: string
  trackTitle: string
  watermark: string
  accent: string
  secondaryAccent: string
  compact?: boolean
}

/**
 * Clean minimalist Apple-inspired top bar for LyricDashboard (zero fake iPhone clock, 5G, or battery chrome).
 */
export const StatusBarIsland: React.FC<StatusBarIslandProps> = ({
  trackTitle,
  watermark,
  compact = false,
}) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / fps

  return (
    <div
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 4px',
        height: compact ? 52 : 58,
        flexShrink: 0,
      }}
    >
      {/* Left: Now Playing Frosted Pill */}
      <div
        className="liquid-glass"
        style={{
          ...liquidGlassSurface(9999, '9px 18px'),
          height: compact ? 44 : 50,
          display: 'flex',
          alignItems: 'center',
          gap: 12,
          maxWidth: compact ? 480 : 440,
        }}
      >
        <LiquidGlassSheen />
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            display: 'flex',
            alignItems: 'center',
            gap: 3.5,
            height: 18,
          }}
        >
          {[0, 1, 2, 3].map((bar) => {
            const h = 5 + Math.abs(Math.sin(t * 6.8 + bar * 1.15)) * 13
            return (
              <div
                key={bar}
                style={{
                  width: 3.2,
                  height: h,
                  borderRadius: 9999,
                  background: 'rgba(255, 255, 255, 0.88)',
                }}
              />
            )
          })}
        </div>
        <span
          style={{
            position: 'relative',
            zIndex: 1,
            fontSize: 17,
            fontWeight: 600,
            color: 'rgba(255, 255, 255, 0.94)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            maxWidth: 320,
          }}
        >
          {trackTitle || 'Now Playing'}
        </span>
      </div>

      {/* Right: Subtle Watermark Pill */}
      {watermark ? (
        <span
          className="liquid-glass"
          style={{
            ...liquidGlassSurface(9999, '8px 16px'),
            fontSize: 15,
            fontWeight: 600,
            color: 'rgba(255,255,255,0.78)',
          }}
        >
          {watermark}
        </span>
      ) : null}
    </div>
  )
}
