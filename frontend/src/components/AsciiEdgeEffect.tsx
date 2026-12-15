import React from 'react'

interface AsciiEdgeEffectProps {
  active?: boolean
  intensity?: number
  className?: string
}

/**
 * Calm, zero-CPU subtle edge sheen (replaces animated per-frame ASCII glyph canvas).
 */
export const AsciiEdgeEffect: React.FC<AsciiEdgeEffectProps> = React.memo(
  ({ active = true, intensity = 0.2, className = '' }) => {
    const opacity = Math.min(0.45, Math.max(0.06, intensity * (active ? 0.65 : 0.3)))
    return (
      <div
        className={`pointer-events-none absolute inset-0 w-full h-full ${className}`}
        style={{
          opacity,
          background:
            'linear-gradient(90deg, rgba(255,255,255,0.09) 0%, rgba(255,255,255,0.02) 18%, transparent 50%, rgba(255,255,255,0.02) 82%, rgba(255,255,255,0.09) 100%)',
        }}
        aria-hidden="true"
      />
    )
  },
)
