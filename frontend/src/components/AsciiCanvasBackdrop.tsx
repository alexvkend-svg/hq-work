import React, { useEffect, useRef } from 'react'

export type AsciiBackdropMode =
  | 'dots'
  | 'obsidian'
  | 'mesh'
  | 'matrix'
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

const GLYPHS = ['$', '₽', '₸', '₿', '€', 'Ξ', '₮', ':', '+'] as const
const ALPHA_LEVELS = 5
const CELL_W = 20
const CELL_H = 26

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function buildCalmGlyphAtlas(dpr: number): HTMLCanvasElement {
  const atlas = document.createElement('canvas')
  atlas.width = Math.round(GLYPHS.length * CELL_W * dpr)
  atlas.height = Math.round(ALPHA_LEVELS * CELL_H * dpr)
  const actx = atlas.getContext('2d')
  if (!actx) return atlas

  actx.scale(dpr, dpr)
  actx.font = '10.5px "JetBrains Mono", "Inter", monospace'
  actx.textBaseline = 'top'
  actx.textAlign = 'center'

  // Calm, low-contrast obsidian-friendly opacity (never eye-straining!)
  for (let a = 0; a < ALPHA_LEVELS; a++) {
    const alpha = 0.025 + (a / (ALPHA_LEVELS - 1)) * 0.085
    actx.fillStyle = `rgba(218, 224, 238, ${alpha.toFixed(3)})`
    for (let g = 0; g < GLYPHS.length; g++) {
      actx.fillText(GLYPHS[g], g * CELL_W + CELL_W / 2, a * CELL_H + 5)
    }
  }
  return atlas
}

function samplePreset(mode: AsciiBackdropMode, nx: number, ny: number, t: number): number {
  if (mode === 'money') {
    const chartY = 0.78 - nx * 0.42 - Math.sin(nx * 10 + t * 0.45) * 0.04
    if (Math.abs(ny - chartY) < 0.025) return 0.9
    const col = Math.floor(nx * 22)
    const fall = (ny + t * (0.03 + hash2D(col, 11) * 0.04)) % 1
    const seed = hash2D(col, Math.floor(fall * 14))
    return seed > 0.92 ? 0.65 : 0.05
  }
  if (mode === 'space') {
    const dx = nx - 0.54
    const dy = ny - 0.48
    const dist = Math.hypot(dx * 1.4, dy)
    if (dist < 0.2) return 0.45 + Math.sin(dy * 24 + t * 0.3) * 0.18
    if (Math.abs(dist - 0.42) < 0.015 || Math.abs(dist - 0.62) < 0.012) return 0.4
    const star = hash2D(Math.floor(nx * 80), Math.floor(ny * 45))
    return star > 0.975 ? 0.55 + Math.sin(t * 1.5 + star * 40) * 0.25 : 0.04
  }
  // Calm signature matrix / flow / mix symbol waves
  const w1 = Math.sin(nx * 6.0 + t * 0.42 + Math.cos(ny * 4.5 - t * 0.28))
  const w2 = Math.cos(ny * 5.8 - t * 0.34 + Math.sin(nx * 3.8 + t * 0.25))
  const val = (w1 * 0.5 + w2 * 0.5) * 0.5 + 0.5
  return Math.max(0.04, Math.min(0.95, val))
}

const STATIC_MODES = new Set<AsciiBackdropMode>(['dots', 'obsidian', 'mesh', 'off'])

/**
 * Multi-preset OBHOD SPACE workspace backdrop:
 * - Static zero-CPU presets: 'dots' (calm dot grid), 'obsidian' (pure matte), 'mesh' (subtle glow mesh)
 * - Optimized 60fps symbol presets: 'matrix', 'money', 'space', 'flow', 'mix' (low-contrast offscreen glyph atlas, ~20fps throttled)
 */
export const AsciiCanvasBackdrop: React.FC<AsciiCanvasBackdropProps> = React.memo(
  ({ mode = 'dots', pan = { x: 0, y: 0 }, zoom = 1, throttled = false }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const modeRef = useRef<AsciiBackdropMode>(mode)
    const panRef = useRef(pan)
    const zoomRef = useRef(zoom)
    const throttledRef = useRef(throttled)
    modeRef.current = mode
    panRef.current = pan
    zoomRef.current = zoom
    throttledRef.current = throttled

    const isAnimatedSymbol = !STATIC_MODES.has(mode)

    useEffect(() => {
      if (!isAnimatedSymbol) return
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d', { alpha: true })
      if (!ctx) return

      let raf = 0
      let lastFrame = 0
      let dpr = Math.min(2, window.devicePixelRatio || 1)
      let W = window.innerWidth
      let H = window.innerHeight
      let atlas = buildCalmGlyphAtlas(dpr)

      const resize = () => {
        const nextDpr = Math.min(2, window.devicePixelRatio || 1)
        if (nextDpr !== dpr) {
          dpr = nextDpr
          atlas = buildCalmGlyphAtlas(dpr)
        }
        W = window.innerWidth
        H = window.innerHeight
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      resize()
      window.addEventListener('resize', resize)

      const startTime = performance.now()
      const srcW = Math.round(CELL_W * dpr)
      const srcH = Math.round(CELL_H * dpr)

      const tick = (now: number) => {
        raf = requestAnimationFrame(tick)
        const targetMs = throttledRef.current ? 320 : 65 // calm ~15fps symbol pulse, pauses down when modal open
        if (now - lastFrame < targetMs) return
        lastFrame = now

        const t = (now - startTime) * 0.001
        const cols = Math.ceil(W / CELL_W)
        const rows = Math.ceil(H / CELL_H)
        const curMode = modeRef.current
        const panShiftX = (-panRef.current.x / Math.max(1, W)) * 0.1
        const panShiftY = (-panRef.current.y / Math.max(1, H)) * 0.1

        ctx.clearRect(0, 0, W, H)

        for (let r = 0; r < rows; r++) {
          const sy = r * CELL_H
          const ny = ((r / rows + panShiftY + 10) % 1)
          for (let c = 0; c < cols; c++) {
            const sx = c * CELL_W
            const nx = ((c / cols + panShiftX + 10) % 1)
            const d = samplePreset(curMode, nx, ny, t)
            if (d < 0.24) continue
            const glyphIdx = Math.min(GLYPHS.length - 1, Math.floor(d * GLYPHS.length))
            const alphaIdx = Math.min(ALPHA_LEVELS - 1, Math.floor(((d - 0.24) / 0.76) * ALPHA_LEVELS))
            ctx.drawImage(atlas, glyphIdx * srcW, alphaIdx * srcH, srcW, srcH, sx, sy, CELL_W, CELL_H)
          }
        }
      }

      raf = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(raf)
        window.removeEventListener('resize', resize)
      }
    }, [isAnimatedSymbol])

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
        {(mode === 'dots' || mode === 'off' || mode === 'mesh') && (
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.08) 1px, transparent 1px)',
              backgroundSize: `${step}px ${step}px`,
              backgroundPosition: `${posX}px ${posY}px`,
            }}
          />
        )}

        {mode === 'mesh' && (
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 22% 28%, rgba(88, 101, 242, 0.07) 0%, transparent 45%), radial-gradient(circle at 78% 72%, rgba(16, 185, 129, 0.055) 0%, transparent 48%), radial-gradient(circle at 52% 18%, rgba(255, 255, 255, 0.03) 0%, transparent 42%)',
            }}
          />
        )}

        {isAnimatedSymbol && (
          <canvas ref={canvasRef} className="absolute inset-0 w-full h-full" />
        )}

        {/* Calm static matte vignette */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'radial-gradient(ellipse 78% 74% at 50% 48%, rgba(255, 255, 255, 0.012) 0%, rgba(7, 8, 11, 0.25) 62%, rgba(3, 4, 7, 0.78) 100%)',
          }}
        />
      </div>
    )
  },
)
