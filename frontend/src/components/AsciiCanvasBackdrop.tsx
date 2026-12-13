import React, { useEffect, useRef } from 'react'

export type AsciiBackdropMode = 'mix' | 'space' | 'mountains' | 'city' | 'flow' | 'off'

interface AsciiCanvasBackdropProps {
  mode: AsciiBackdropMode
}

// Strict character ramp (no '*') ordered by visual density
const GLYPHS = ['.', ':', '-', '+', '=', '%', '#', '@'] as const
const ALPHA_LEVELS = 6
const SCENES = ['space', 'mountains', 'city', 'flow'] as const
type SceneKind = (typeof SCENES)[number]

const CELL_W = 12
const CELL_H = 18

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function sampleSpace(nx: number, ny: number, t: number, aspect: number): number {
  const cx = 0.56
  const cy = 0.48
  const dx = (nx - cx) * aspect
  const dy = ny - cy
  const dist = Math.hypot(dx, dy)

  const ang = -0.38
  const rx = dx * Math.cos(ang) - dy * Math.sin(ang)
  const ry = (dx * Math.sin(ang) + dy * Math.cos(ang)) * 3.1
  const ringDist = Math.hypot(rx, ry)

  const inRing = ringDist > 0.22 && ringDist < 0.41
  const ringBand = inRing ? Math.sin((ringDist - 0.22) * 42) * 0.5 + 0.5 : 0

  if (dist < 0.175) {
    if (inRing && ry > 0.02) {
      return 0.45 + ringBand * 0.42
    }
    const shade = (dx * 0.65 - dy * 0.55) / 0.175
    const band = Math.sin(dy * 36 + t * 0.4) * 0.12
    return Math.max(0.18, Math.min(0.95, 0.52 + shade * 0.35 + band))
  }

  if (inRing) {
    const edgeFade = Math.sin(((ringDist - 0.22) / 0.19) * Math.PI)
    return Math.max(0.12, (0.38 + ringBand * 0.48) * edgeFade)
  }

  const orbit1 = Math.abs(dist - 0.52)
  const orbit2 = Math.abs(dist - 0.72)
  let v = 0
  if (orbit1 < 0.008) v = Math.max(v, 0.28)
  if (orbit2 < 0.006) v = Math.max(v, 0.22)

  const star = hash2D(Math.floor(nx * 140), Math.floor(ny * 80))
  if (star > 0.986) {
    const twinkle = 0.5 + 0.5 * Math.sin(t * 2.2 + star * 90)
    v = Math.max(v, 0.35 + twinkle * 0.45)
  }
  const nebula = Math.sin(nx * 4.5 + t * 0.25) * Math.cos(ny * 5.2 - t * 0.18) * 0.5 + 0.5
  return Math.max(v, nebula * 0.16)
}

function sampleMountains(nx: number, ny: number, t: number): number {
  const drift = t * 0.06
  const r1 = 0.46 + Math.sin((nx + drift * 0.2) * 4.2) * 0.09 + Math.cos((nx + drift * 0.2) * 9.5) * 0.035
  const r2 = 0.58 + Math.sin((nx + drift * 0.45) * 6.1 + 1.4) * 0.08 + Math.sin((nx + drift * 0.45) * 14) * 0.025
  const r3 = 0.72 + Math.cos((nx + drift * 0.7) * 8.3 + 2.7) * 0.06 + Math.sin((nx + drift * 0.7) * 19) * 0.02

  if (ny > r3) {
    const contour = Math.sin((ny - r3) * 45 + Math.sin(nx * 12) * 1.5) * 0.5 + 0.5
    return 0.48 + contour * 0.38
  }
  if (ny > r2) {
    const ridgeShade = Math.max(0, 1 - (ny - r2) * 5.5)
    return 0.32 + ridgeShade * 0.32
  }
  if (ny > r1) {
    const ridgeShade = Math.max(0, 1 - (ny - r1) * 6.5)
    return 0.2 + ridgeShade * 0.26
  }

  const cloud = Math.sin((nx - t * 0.03) * 7.5 + ny * 3.0) * Math.cos((nx - t * 0.02) * 3.5 - ny * 5.0)
  return cloud > 0.35 ? 0.16 + (cloud - 0.35) * 0.35 : 0.04
}

function sampleCity(nx: number, ny: number, t: number): number {
  const col = Math.floor(nx * 36)
  const hSeed = hash2D(col, 17)
  const buildingTop = 0.34 + hSeed * 0.42
  const inCol = nx * 36 - col

  if (ny >= buildingTop && inCol > 0.1 && inCol < 0.9) {
    if (ny - buildingTop < 0.018) return 0.72
    const wx = Math.floor(inCol * 5)
    const wy = Math.floor((ny - buildingTop) * 42)
    const winSeed = hash2D(col * 11 + wx, wy * 7)
    if (wx > 0 && wx < 4 && wy % 2 === 1 && winSeed > 0.32) {
      const flicker = Math.sin(t * 1.5 + winSeed * 40) > -0.65 ? 1 : 0.25
      return (0.42 + winSeed * 0.45) * flicker
    }
    return 0.18
  }

  if (ny > 0.78) return 0.14 + Math.sin(nx * 24 + t * 0.7) * 0.06
  const star = hash2D(Math.floor(nx * 110), Math.floor(ny * 65))
  return star > 0.99 ? 0.42 : 0.04
}

function sampleFlow(nx: number, ny: number, t: number): number {
  const w1 = Math.sin(nx * 7.5 + t * 0.85 + Math.cos(ny * 5.2 - t * 0.45))
  const w2 = Math.cos(ny * 8.2 - t * 0.65 + Math.sin(nx * 4.4 + t * 0.5))
  const vortex = Math.sin(Math.hypot(nx - 0.5, ny - 0.5) * 14 - t * 1.2)
  const val = (w1 * 0.4 + w2 * 0.4 + vortex * 0.2) * 0.5 + 0.5
  return Math.max(0.05, Math.min(0.92, val))
}

function sampleScene(scene: SceneKind, nx: number, ny: number, t: number, aspect: number): number {
  switch (scene) {
    case 'space':
      return sampleSpace(nx, ny, t, aspect)
    case 'mountains':
      return sampleMountains(nx, ny, t)
    case 'city':
      return sampleCity(nx, ny, t)
    case 'flow':
      return sampleFlow(nx, ny, t)
  }
}

function buildGlyphAtlas(dpr: number): HTMLCanvasElement {
  const atlas = document.createElement('canvas')
  atlas.width = Math.round(GLYPHS.length * CELL_W * dpr)
  atlas.height = Math.round(ALPHA_LEVELS * CELL_H * dpr)
  const actx = atlas.getContext('2d')
  if (!actx) return atlas

  actx.scale(dpr, dpr)
  actx.font = '11px "JetBrains Mono", ui-monospace, SFMono-Regular, monospace'
  actx.textBaseline = 'top'

  for (let a = 0; a < ALPHA_LEVELS; a++) {
    // Subtle matte graphite-silver opacity (0.04 .. 0.16) so cards/nodes stay crisp
    const alpha = 0.04 + (a / (ALPHA_LEVELS - 1)) * 0.12
    actx.fillStyle = `rgba(228, 228, 231, ${alpha.toFixed(3)})`
    for (let g = 0; g < GLYPHS.length; g++) {
      actx.fillText(GLYPHS[g], g * CELL_W + 1, a * CELL_H + 2)
    }
  }
  return atlas
}

export const AsciiCanvasBackdrop: React.FC<AsciiCanvasBackdropProps> = React.memo(({ mode }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (mode === 'off') return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let raf = 0
    let lastFrame = 0
    const FRAME_MS = 50 // ~20 FPS for ultra-smooth zero-lag pan & zoom

    let dpr = Math.min(2, window.devicePixelRatio || 1)
    let W = window.innerWidth
    let H = window.innerHeight
    let atlas = buildGlyphAtlas(dpr)

    const resize = () => {
      const nextDpr = Math.min(2, window.devicePixelRatio || 1)
      if (nextDpr !== dpr) {
        dpr = nextDpr
        atlas = buildGlyphAtlas(dpr)
      }
      W = window.innerWidth
      H = window.innerHeight
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const mouse = { x: -9999, y: -9999 }
    const onMouseMove = (e: MouseEvent) => {
      mouse.x = e.clientX
      mouse.y = e.clientY
    }
    window.addEventListener('mousemove', onMouseMove, { passive: true })

    const startTime = performance.now()
    const rSqLimit = 140 * 140
    const srcW = Math.round(CELL_W * dpr)
    const srcH = Math.round(CELL_H * dpr)

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick)
      if (now - lastFrame < FRAME_MS) return
      lastFrame = now

      const t = (now - startTime) * 0.001
      const cols = Math.ceil(W / CELL_W)
      const rows = Math.ceil(H / CELL_H)
      const aspect = W / Math.max(1, H)

      let sceneA: SceneKind = mode === 'mix' ? 'space' : mode
      let sceneB: SceneKind = sceneA
      let blend = 0

      if (mode === 'mix') {
        const cycle = t / 40
        const idxA = Math.floor(cycle) % SCENES.length
        const idxB = (idxA + 1) % SCENES.length
        const frac = cycle - Math.floor(cycle)
        sceneA = SCENES[idxA]
        sceneB = SCENES[idxB]
        if (frac > 0.925) {
          blend = (frac - 0.925) / 0.075
        }
      }

      ctx.clearRect(0, 0, W, H)

      for (let r = 0; r < rows; r++) {
        const sy = r * CELL_H
        const ny = r / rows
        for (let c = 0; c < cols; c++) {
          const sx = c * CELL_W
          const nx = c / cols

          let density = sampleScene(sceneA, nx, ny, t, aspect)
          if (blend > 0) {
            const dB = sampleScene(sceneB, nx, ny, t, aspect)
            const waveMask = Math.sin(nx * 10 + ny * 6 + t * 2.5) * 0.15
            const localBlend = Math.max(0, Math.min(1, blend + waveMask * (1 - Math.abs(blend * 2 - 1))))
            density = density * (1 - localBlend) + dB * localBlend
          }

          const dx = sx - mouse.x
          const dy = sy - mouse.y
          const dSq = dx * dx + dy * dy
          if (dSq < rSqLimit) {
            const prox = 1 - Math.sqrt(dSq) / 140
            const ripple = Math.sin(Math.sqrt(dSq) * 0.09 - t * 5.0) * 0.08 * prox
            density = Math.min(1, density + prox * 0.16 + ripple)
          }

          if (density < 0.12) continue

          const glyphIdx = Math.min(GLYPHS.length - 1, Math.floor(density * GLYPHS.length))
          const alphaIdx = Math.min(ALPHA_LEVELS - 1, Math.floor(density * ALPHA_LEVELS))
          ctx.drawImage(
            atlas,
            glyphIdx * srcW,
            alphaIdx * srcH,
            srcW,
            srcH,
            sx,
            sy,
            CELL_W,
            CELL_H,
          )
        }
      }
    }

    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', onMouseMove)
    }
  }, [mode])

  if (mode === 'off') return null

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0 w-full h-full"
      aria-hidden="true"
    />
  )
})
