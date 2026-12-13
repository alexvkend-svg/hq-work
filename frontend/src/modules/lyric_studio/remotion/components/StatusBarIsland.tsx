import React from 'react'
import { useCurrentFrame, useVideoConfig } from 'remotion'
import { LiquidGlassSheen, liquidGlassSurface } from '../widgets/shared'

interface StatusBarIslandProps {
  time: string
  trackTitle: string
  watermark: string
  accent: string
  secondaryAccent: string
  compact?: boolean
}

export const StatusBarIsland: React.FC<StatusBarIslandProps> = ({
  time,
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
        height: compact ? 56 : 64,
        flexShrink: 0,
      }}
    >
      {/* Left: Time + Pill Watermark */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 190 }}>
        <span style={{ fontSize: compact ? 24 : 28, fontWeight: 700, color: '#fff', letterSpacing: -0.5 }}>
          {time || '03:00'}
        </span>
        {watermark && (
          <span
            className="liquid-glass"
            style={{
              ...liquidGlassSurface(9999, '6px 14px'),
              fontSize: 14,
              fontWeight: 600,
              color: 'rgba(255,255,255,0.72)',
            }}
          >
            {watermark}
          </span>
        )}
      </div>

      {/* Center: Authentic Apple Liquid Glass Dynamic Island (9999px pill) */}
      <div
        className="liquid-glass"
        style={{
          ...liquidGlassSurface(9999, '10px 20px'),
          height: compact ? 48 : 54,
          display: 'flex',
          alignItems: 'center',
          gap: 14,
          maxWidth: compact ? 410 : 370,
        }}
      >
        <LiquidGlassSheen />
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            width: 8,
            height: 8,
            borderRadius: 9999,
            background: '#FFFFFF',
            opacity: 0.9,
          }}
        />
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
            maxWidth: 210,
          }}
        >
          {trackTitle || 'Now Playing'}
        </span>

        <div style={{ position: 'relative', zIndex: 1, display: 'flex', alignItems: 'center', gap: 3.5, height: 20 }}>
          {[0, 1, 2, 3, 4].map((bar) => {
            const h = 5 + Math.abs(Math.sin(t * 7.2 + bar * 1.15)) * 15
            return (
              <div
                key={bar}
                style={{
                  width: 3.5,
                  height: h,
                  borderRadius: 9999,
                  background: 'rgba(255, 255, 255, 0.85)',
                }}
              />
            )
          })}
        </div>
      </div>

      {/* Right: iOS Signal + 5G + Battery */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'flex-end', gap: 10, minWidth: 190 }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', gap: 3, height: 16 }}>
          {[6, 10, 13, 16].map((h, i) => (
            <div key={i} style={{ width: 3.5, height: h, borderRadius: 2, background: '#fff', opacity: i < 3 ? 0.95 : 0.4 }} />
          ))}
        </div>
        <span style={{ fontSize: 15, fontWeight: 700, color: 'rgba(255,255,255,0.9)' }}>5G</span>
        <div
          style={{
            width: 34,
            height: 17,
            borderRadius: 5,
            border: '1.8px solid rgba(255,255,255,0.85)',
            padding: 2,
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <div style={{ width: '80%', height: '100%', borderRadius: 2, background: '#fff' }} />
        </div>
      </div>
    </div>
  )
}
