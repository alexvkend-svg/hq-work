import React, { useEffect, useRef } from 'react'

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
  mode: AsciiBackdropMode
  pinned?: boolean
  pan?: { x: number; y: number }
  zoom?: number
  throttled?: boolean
}

// Currency & crypto glyphs ordered for financial/workspace visual rhythm
const GLYPHS = ['$', '₽', '₸', '₿', '€', 'Ξ', '₮'] as const
const ALPHA_LEVELS = 6
const SCENES = ['money', 'space', 'mountains', 'city', 'eye', 'dna', 'canyon', 'flow'] as const
type SceneKind = (typeof SCENES)[number] | 'off'

const CELL_W = 12
const CELL_H = 18

function hash2D(x: number, y: number): number {
  const n = Math.sin(x * 127.1 + y * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2
}

function sampleMoney(nx: number, ny: number, t: number): number {
  // Rising chart curve across lower half
  const chartY = 0.78 - nx * 0.42 - Math.sin(nx * 14 + t * 0.6) * 0.045
  if (Math.abs(ny - chartY) < 0.016) return 0.92
  if (ny > chartY && ny < 0.92) {
    const grid = (Math.floor(nx * 36) % 2 === 0 || Math.floor(ny * 20) % 2 === 0) ? 0.22 : 0.08
    return grid + (1 - (ny - chartY)) * 0.25
  }

  // Stacked bill rectangles on left/right
  const stackLeft = nx > 0.12 && nx < 0.34 && ny > 0.45 && ny < 0.85
  const stackRight = nx > 0.66 && nx < 0.88 && ny > 0.38 && ny < 0.85
  if (stackLeft || stackRight) {
    const band = Math.sin(ny * 45)
    return band > 0 ? 0.52 : 0.24
  }

  // Falling/floating coin & currency glyphs ($, €, ₸, ₿ rhythms)
  const col = Math.floor(nx * 26)
  const fall = (ny + t * (0.04 + hash2D(col, 11) * 0.05)) % 1
  const seed = hash2D(col, Math.floor(fall * 18))
  if (seed > 0.945) {
    return 0.65 + Math.sin(t * 2.5 + seed * 50) * 0.25
  }
  return 0.04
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

function sampleEye(nx: number, ny: number, t: number, aspect: number, mxNorm: number, myNorm: number): number {
  const lookX = mxNorm >= 0 ? (mxNorm - 0.5) * 0.08 : Math.sin(t * 0.5) * 0.03
  const lookY = myNorm >= 0 ? (myNorm - 0.5) * 0.06 : Math.cos(t * 0.4) * 0.02
  const dx = (nx - 0.5) * aspect
  const dy = ny - 0.5
  const dist = Math.hypot(dx, dy)
  const pupilDist = Math.hypot(dx - lookX * aspect, dy - lookY)

  // Outer cyber-lens aperture rings
  if (Math.abs(dist - 0.44) < 0.01) return 0.58
  if (Math.abs(dist - 0.36) < 0.008) {
    const angle = Math.atan2(dy, dx) + t * 0.35
    return Math.sin(angle * 12) > 0 ? 0.65 : 0.2
  }

  // Eye almond contour
  const eyeOpening = Math.abs(dy) - (0.28 * Math.cos(Math.min(1.4, Math.abs(dx) * 1.65)))
  if (eyeOpening > 0.015) {
    const grid = Math.sin(nx * 40) * Math.cos(ny * 28) * 0.08
    return Math.max(0.04, 0.08 + grid)
  }
  if (Math.abs(eyeOpening) <= 0.015) return 0.78

  // Iris & pupil
  if (pupilDist < 0.075) return 0.14
  if (pupilDist < 0.21) {
    const angle = Math.atan2(dy - lookY, dx - lookX * aspect)
    const radial = Math.sin(angle * 24 + t * 0.9) * 0.5 + 0.5
    const ring = Math.sin(pupilDist * 75 - t * 1.6) * 0.2 + 0.55
    return Math.min(0.95, 0.35 + radial * 0.35 + ring * 0.22)
  }

  return 0.22
}

function sampleDna(nx: number, ny: number, t: number): number {
  const center = 0.5 + Math.sin(ny * 4.0 + t * 0.5) * 0.06
  const phase = ny * 11.5 - t * 1.6
  const s1 = center + Math.sin(phase) * 0.16
  const s2 = center - Math.sin(phase) * 0.16

  const d1 = Math.abs(nx - s1)
  const d2 = Math.abs(nx - s2)
  let v = 0

  if (d1 < 0.018) v = Math.max(v, 0.88 * (1 - d1 / 0.018))
  if (d2 < 0.018) v = Math.max(v, 0.88 * (1 - d2 / 0.018))

  // Synaptic base-pair rungs
  const rung = Math.abs(Math.sin(phase * 2.0))
  if (rung < 0.14 && nx > Math.min(s1, s2) && nx < Math.max(s1, s2)) {
    v = Math.max(v, 0.42 + (0.14 - rung) * 2.2)
  }

  // Background neural network nodes
  const gx = Math.floor(nx * 14)
  const gy = Math.floor(ny * 9)
  const nodeSeed = hash2D(gx, gy)
  if (nodeSeed > 0.72) {
    const px = (gx + 0.5) / 14
    const py = (gy + 0.5) / 9
    const nd = Math.hypot(nx - px, ny - py)
    if (nd < 0.025) {
      const pulse = 0.5 + 0.5 * Math.sin(t * 2.4 + nodeSeed * 30)
      v = Math.max(v, 0.3 + pulse * 0.45)
    }
  }
  return Math.max(0.04, v)
}

function sampleCanyon(nx: number, ny: number, t: number): number {
  const horizon = 0.44
  if (ny < horizon) {
    // Sky & distant canyon mesa silhouettes
    const mesa = 0.35 + Math.sin(nx * 7.2) * 0.05 + (hash2D(Math.floor(nx * 24), 3) > 0.5 ? 0.03 : 0)
    if (ny > mesa) return 0.34
    const star = hash2D(Math.floor(nx * 120), Math.floor(ny * 60))
    return star > 0.985 ? 0.4 : 0.05
  }

  const depth = (ny - horizon) / (1 - horizon)
  const dx = nx - 0.5
  const roadHalf = 0.02 + depth * 0.24
  const absX = Math.abs(dx)

  if (absX < roadHalf) {
    // Perspective highway stripes scrolling toward viewer
    const z = 1 / Math.max(0.05, depth)
    const dash = Math.sin(z * 2.8 + t * 5.5)
    if (absX < 0.008 && dash > 0.15) return 0.85
    const laneGrid = Math.sin(z * 1.8 + t * 5.5) > 0.88 ? 0.28 : 0.1
    return laneGrid
  }

  // Canyon cliff walls with stratified horizontal lines
  const cliffWave = Math.sin(ny * 36 + Math.sin(nx * 14) * 2.2) * 0.5 + 0.5
  const edgeGlow = absX - roadHalf < 0.03 ? 0.55 : 0.22
  return Math.min(0.86, edgeGlow + cliffWave * 0.32)
}

function sampleFlow(nx: number, ny: number, t: number): number {
  const w1 = Math.sin(nx * 7.5 + t * 0.85 + Math.cos(ny * 5.2 - t * 0.45))
  const w2 = Math.cos(ny * 8.2 - t * 0.65 + Math.sin(nx * 4.4 + t * 0.5))
  const vortex = Math.sin(Math.hypot(nx - 0.5, ny - 0.5) * 14 - t * 1.2)
  const val = (w1 * 0.4 + w2 * 0.4 + vortex * 0.2) * 0.5 + 0.5
  return Math.max(0.05, Math.min(0.92, val))
}

function sampleScene(
  scene: SceneKind,
  nx: number,
  ny: number,
  t: number,
  aspect: number,
  mxNorm: number,
  myNorm: number,
): number {
  switch (scene) {
    case 'money':
      return sampleMoney(nx, ny, t)
    case 'space':
      return sampleSpace(nx, ny, t, aspect)
    case 'mountains':
      return sampleMountains(nx, ny, t)
    case 'city':
      return sampleCity(nx, ny, t)
    case 'eye':
      return sampleEye(nx, ny, t, aspect, mxNorm, myNorm)
    case 'dna':
      return sampleDna(nx, ny, t)
    case 'canyon':
      return sampleCanyon(nx, ny, t)
    case 'flow':
      return sampleFlow(nx, ny, t)
    case 'off':
      return hash2D(Math.floor(nx * 90), Math.floor(ny * 55)) > 0.96 ? 0.15 : 0.02
  }
}

function buildGlyphAtlas(dpr: number): HTMLCanvasElement {
  const atlas = document.createElement('canvas')
  atlas.width = Math.round(GLYPHS.length * CELL_W * dpr)
  atlas.height = Math.round(ALPHA_LEVELS * CELL_H * dpr)
  const actx = atlas.getContext('2d')
  if (!actx) return atlas

  actx.scale(dpr, dpr)
  actx.font = '11px "JetBrains Mono", "Inter", "Segoe UI Symbol", system-ui, monospace'
  actx.textBaseline = 'top'
  actx.textAlign = 'center'

  for (let a = 0; a < ALPHA_LEVELS; a++) {
    const alpha = 0.045 + (a / (ALPHA_LEVELS - 1)) * 0.135
    actx.fillStyle = `rgba(228, 228, 231, ${alpha.toFixed(3)})`
    for (let g = 0; g < GLYPHS.length; g++) {
      actx.fillText(GLYPHS[g], g * CELL_W + CELL_W / 2, a * CELL_H + 2)
    }
  }
  return atlas
}

export const AsciiCanvasBackdrop: React.FC<AsciiCanvasBackdropProps> = React.memo(({ mode, pinned = false, pan, zoom = 1, throttled = false }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const modeRef = useRef<AsciiBackdropMode>(mode)
  const pinnedRef = useRef<boolean>(pinned)
  const panRef = useRef<{ x: number; y: number }>(pan || { x: 0, y: 0 })
  const zoomRef = useRef<number>(zoom)
  const throttledRef = useRef<boolean>(throttled)
  pinnedRef.current = pinned
  panRef.current = pan || { x: 0, y: 0 }
  zoomRef.current = zoom
  throttledRef.current = throttled
  const morphRef = useRef<{
    from: SceneKind
    to: SceneKind
    startMs: number
    durationMs: number
  } | null>(null)
  const activeSceneRef = useRef<SceneKind>(mode === 'mix' ? 'space' : mode)

  useEffect(() => {
    const prevMode = modeRef.current
    modeRef.current = mode
    if (prevMode !== mode) {
      const fromScene = activeSceneRef.current
      const toScene: SceneKind = mode === 'mix' ? 'space' : mode
      if (fromScene !== toScene) {
        morphRef.current = {
          from: fromScene,
          to: toScene,
          startMs: performance.now(),
          durationMs: 1900,
        }
      }
    }
  }, [mode])

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let raf = 0
    let lastFrame = 0
    const FRAME_MS = 45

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
      const targetMs = throttledRef.current ? 240 : FRAME_MS
      if (now - lastFrame < targetMs) return
      lastFrame = now

      const curMode = modeRef.current
      const t = (now - startTime) * 0.001
      const cols = Math.ceil(W / CELL_W)
      const rows = Math.ceil(H / CELL_H)
      const aspect = W / Math.max(1, H)
      const mxNorm = mouse.x >= 0 ? mouse.x / Math.max(1, W) : -1
      const myNorm = mouse.y >= 0 ? mouse.y / Math.max(1, H) : -1

      let sceneA: SceneKind = curMode === 'mix' ? 'space' : curMode
      let sceneB: SceneKind = sceneA
      let blend = 0

      if (morphRef.current) {
        const m = morphRef.current
        const raw = Math.min(1, (now - m.startMs) / m.durationMs)
        sceneA = m.from
        sceneB = m.to
        blend = easeInOutCubic(raw)
        if (raw >= 1) {
          activeSceneRef.current = m.to
          morphRef.current = null
          blend = 0
          sceneA = m.to
        }
      } else if (curMode === 'mix' && !pinnedRef.current) {
        const cycle = t / 40
        const idxA = Math.floor(cycle) % SCENES.length
        const idxB = (idxA + 1) % SCENES.length
        const frac = cycle - Math.floor(cycle)
        sceneA = SCENES[idxA]
        sceneB = SCENES[idxB]
        activeSceneRef.current = sceneA
        if (frac > 0.945) {
          blend = easeInOutCubic((frac - 0.945) / 0.055)
        }
      } else {
        activeSceneRef.current = sceneA
      }

      ctx.clearRect(0, 0, W, H)

      const swirlStrength = blend > 0 ? Math.sin(Math.PI * blend) * 0.055 : 0
      const panShiftX = (-panRef.current.x / Math.max(1, W)) * 0.12
      const panShiftY = (-panRef.current.y / Math.max(1, H)) * 0.12
      const zoomScale = 0.92 + Math.min(1.4, Math.max(0.4, zoomRef.current)) * 0.08

      for (let r = 0; r < rows; r++) {
        const sy = r * CELL_H
        const ny = ((r / rows - 0.5) / zoomScale + 0.5 + panShiftY + 10) % 1
        for (let c = 0; c < cols; c++) {
          const sx = c * CELL_W
          const nx = ((c / cols - 0.5) / zoomScale + 0.5 + panShiftX + 10) % 1

          let density = 0
          if (blend > 0) {
            // Curl/wave displacement during morphing so glyphs stream across the canvas
            const wx = Math.sin(ny * 8.0 + t * 3.1) * swirlStrength
            const wy = Math.cos(nx * 7.5 - t * 2.7) * swirlStrength
            const dA = sampleScene(sceneA, nx + wx, ny + wy, t, aspect, mxNorm, myNorm)
            const dB = sampleScene(sceneB, nx - wx, ny - wy, t, aspect, mxNorm, myNorm)
            const waveMask = Math.sin(nx * 10 + ny * 6 + t * 2.5) * 0.16
            const localBlend = Math.max(0, Math.min(1, blend + waveMask * Math.sin(Math.PI * blend)))
            density = dA * (1 - localBlend) + dB * localBlend
          } else {
            density = sampleScene(sceneA, nx, ny, t, aspect, mxNorm, myNorm)
          }

          const dx = sx - mouse.x
          const dy = sy - mouse.y
          const dSq = dx * dx + dy * dy
          if (dSq < rSqLimit) {
            const prox = 1 - Math.sqrt(dSq) / 140
            const ripple = Math.sin(Math.sqrt(dSq) * 0.09 - t * 5.0) * 0.08 * prox
            density = Math.min(1, density + prox * 0.16 + ripple)
          }

          if (density < 0.11) continue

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
  }, [])

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-0 w-full h-full"
      aria-hidden="true"
    />
  )
})
