import React from 'react'

export type AsciiBackdropMode =
  | 'mix'
  | 'money'
  | 'space'
  | 'mountains'
  | 'city'
  | 'eye'
  | 'dna'
  | 'canyon'
  | 'flow'
  | 'off'

interface AsciiCanvasBackdropProps {
  mode?: AsciiBackdropMode
  pinned?: boolean
  pan?: { x: number; y: number }
  zoom?: number
  throttled?: boolean
}

/**
 * Ultra-lightweight, calm dark obsidian workspace backdrop.
 * Zero per-frame canvas redraws: static CSS radial dot grid + soft matte vignette.
 */
export const AsciiCanvasBackdrop: React.FC<AsciiCanvasBackdropProps> = React.memo(
  ({ pan = { x: 0, y: 0 }, zoom = 1 }) => {
    const safeZoom = Math.max(0.45, Math.min(2.2, zoom))
    const step = Number((28 * safeZoom).toFixed(2))
    const posX = Math.round(pan.x)
    const posY = Math.round(pan.y)

    return (
      <div
        className="fixed inset-0 pointer-events-none z-0 overflow-hidden"
        style={{ backgroundColor: '#07080B' }}
        aria-hidden="true"
      >
        {/* Subtle static CSS radial dot grid synced with pan & zoom */}
        <div
          className="absolute inset-0"
          style={{
            backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px)',
            backgroundSize: `${step}px ${step}px`,
            backgroundPosition: `${posX}px ${posY}px`,
          }}
        />
        {/* Soft static matte vignette for depth without eye strain */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 78% 74% at 50% 48%, rgba(255, 255, 255, 0.015) 0%, rgba(7, 8, 11, 0.25) 62%, rgba(3, 4, 7, 0.78) 100%)',
          }}
        />
      </div>
    )
  },
)
