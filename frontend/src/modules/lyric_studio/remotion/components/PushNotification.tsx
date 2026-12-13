import React from 'react'
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion'
import { PushNotification as PushItem } from '../../types/scenario'
import { LiquidGlassSheen, liquidGlassSurface } from '../widgets/shared'

interface PushOverlayProps {
  pushes: PushItem[]
  accent: string
}

export const PushNotificationOverlay: React.FC<PushOverlayProps> = ({ pushes }) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const currentMs = (frame / fps) * 1000

  const active = pushes.find(
    (p) => currentMs >= p.startMs && currentMs <= p.startMs + p.durationMs,
  )
  if (!active) return null

  const startFrame = Math.round((active.startMs / 1000) * fps)
  const endFrame = Math.round(((active.startMs + active.durationMs) / 1000) * fps)
  const localFrame = Math.max(0, frame - startFrame)

  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 22, stiffness: 280, mass: 0.65 },
  })
  const exit = interpolate(frame, [endFrame - 12, endFrame], [1, 0], {
    extrapolateLeft: 'clamp',
    extrapolateRight: 'clamp',
  })

  const opacity = Math.min(enter, exit)
  const translateY = interpolate(enter, [0, 1], [-110, 0])

  return (
    <div
      className="liquid-glass"
      style={{
        ...liquidGlassSurface(22, '14px 16px'),
        position: 'absolute',
        top: 96,
        left: '50%',
        transform: `translateX(-50%) translateY(${translateY}px)`,
        width: 'calc(100% - 48px)',
        maxWidth: 820,
        opacity,
        zIndex: 40,
        display: 'flex',
        alignItems: 'center',
        gap: 14,
      }}
    >
      <LiquidGlassSheen />
      {/* Concentric app icon (22px - 10px = 12px) */}
      <div
        style={{
          position: 'relative',
          zIndex: 1,
          width: 46,
          height: 46,
          borderRadius: 12,
          background: 'rgba(255, 255, 255, 0.16)',
          border: '1px solid rgba(255, 255, 255, 0.28)',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          fontSize: 20,
          fontWeight: 700,
          color: '#fff',
          flexShrink: 0,
        }}
      >
        {(active.app || 'i').slice(0, 1).toUpperCase()}
      </div>

      <div style={{ position: 'relative', zIndex: 1, flex: 1, minWidth: 0 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              fontSize: 14,
              fontWeight: 600,
              color: 'rgba(255, 255, 255, 0.7)',
              letterSpacing: '0.02em',
            }}
          >
            {active.app}
          </span>
          <span style={{ fontSize: 13, color: 'rgba(255, 255, 255, 0.5)' }}>сейчас</span>
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', marginTop: 1 }}>{active.title}</div>
        <div
          style={{
            fontSize: 17,
            color: 'rgba(255, 255, 255, 0.84)',
            marginTop: 1,
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {active.body}
        </div>
      </div>
    </div>
  )
}
