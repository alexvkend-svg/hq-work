import React from 'react'

export interface WidgetRenderProps {
  props: Record<string, unknown>
  accent: string
  secondaryAccent: string
  localFrame: number
  durationFrames: number
  fps: number
}

/**
 * Authentic Apple iOS 26 / visionOS Liquid Glass surface style.
 * Concentric corners: 28px outer cards, 22px notifications, 9999px pills.
 * Strict inner padding: 20px for large cards, 14px 16px for compact pills/pushes.
 */
export const liquidGlassSurface = (
  borderRadius: number = 28,
  padding: string = '20px',
): React.CSSProperties => ({
  position: 'relative',
  borderRadius,
  padding,
  background:
    'linear-gradient(145deg, rgba(255, 255, 255, 0.14) 0%, rgba(255, 255, 255, 0.05) 45%, rgba(255, 255, 255, 0.02) 100%)',
  backdropFilter: 'blur(36px) saturate(190%) brightness(1.08)',
  WebkitBackdropFilter: 'blur(36px) saturate(190%) brightness(1.08)',
  border: '1px solid rgba(255, 255, 255, 0.18)',
  boxShadow:
    'inset 0 1px 1px rgba(255, 255, 255, 0.42), inset 0 -1px 1px rgba(255, 255, 255, 0.08), inset 0 0 24px rgba(255, 255, 255, 0.04), 0 20px 45px rgba(0, 0, 0, 0.42)',
  overflow: 'hidden',
})

export const glassCardStyle = (_accentColor?: string): React.CSSProperties => ({
  ...liquidGlassSurface(28, '20px'),
  width: '100%',
  height: '100%',
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'space-between',
})

export const LiquidGlassSheen: React.FC = () =>
  React.createElement('div', {
    style: {
      position: 'absolute',
      inset: 0,
      background:
        'radial-gradient(120% 80% at 15% 0%, rgba(255, 255, 255, 0.16) 0%, transparent 55%)',
      pointerEvents: 'none',
    },
  })
