import React, { useEffect, useRef } from 'react'

interface Flake {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  alpha: number
}

interface SurfaceDrift {
  el: HTMLElement
  left: number
  top: number
  width: number
  worldX: number
  worldY: number
  hasWorldCoords: boolean
  bins: Float32Array
}

interface SnowOverlayProps {
  enabled: boolean
}

const BIN_W = 6
const MAX_PILE = 6.0
const CORNER_INSET = 14 // Strictly inside border-radius so no flat bar protrudes past corners

export const SnowOverlay: React.FC<SnowOverlayProps> = ({ enabled }) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    if (!enabled) return
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    let W = window.innerWidth
    let H = window.innerHeight

    const resize = () => {
      const dpr = window.devicePixelRatio || 1
      W = window.innerWidth
      H = window.innerHeight
      canvas.width = Math.round(W * dpr)
      canvas.height = Math.round(H * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    }
    resize()
    window.addEventListener('resize', resize)

    const mouse = { x: -9999, y: -9999, vx: 0, vy: 0, active: false }
    const onMouseMove = (e: MouseEvent) => {
      if (mouse.active) {
        mouse.vx = e.clientX - mouse.x
        mouse.vy = e.clientY - mouse.y
      }
      mouse.x = e.clientX
      mouse.y = e.clientY
      mouse.active = true
    }
    window.addEventListener('mousemove', onMouseMove, { passive: true })

    const FLAKE_COUNT = 80
    const flakes: Flake[] = Array.from({ length: FLAKE_COUNT }, () => ({
      x: Math.random() * W,
      y: Math.random() * H,
      vx: (Math.random() - 0.5) * 0.3,
      vy: 0.42 + Math.random() * 0.8,
      r: 0.9 + Math.random() * 1.35,
      alpha: 0.24 + Math.random() * 0.44,
    }))

    const bursts: Flake[] = []
    const surfaceMap = new Map<HTMLElement, SurfaceDrift>()

    const syncSurfaces = () => {
      const els = Array.from(document.querySelectorAll<HTMLElement>('[data-snow-surface]'))
      const activeSet = new Set(els)
      for (const key of surfaceMap.keys()) {
        if (!activeSet.has(key)) surfaceMap.delete(key)
      }

      for (const el of els) {
        const rect = el.getBoundingClientRect()
        const usableWidth = rect.width - CORNER_INSET * 2
        if (usableWidth < 18 || rect.height < 12) continue

        const wxAttr = el.dataset.worldX
        const wyAttr = el.dataset.worldY
        const hasWorld = wxAttr !== undefined && wyAttr !== undefined
        const worldX = hasWorld ? parseFloat(wxAttr!) : 0
        const worldY = hasWorld ? parseFloat(wyAttr!) : 0

        let surf = surfaceMap.get(el)
        const binCount = Math.max(4, Math.ceil(usableWidth / BIN_W))

        if (!surf) {
          surf = {
            el,
            left: rect.left,
            top: rect.top,
            width: rect.width,
            worldX,
            worldY,
            hasWorldCoords: hasWorld,
            bins: new Float32Array(binCount),
          }
          surfaceMap.set(el, surf)
        } else {
          // CRITICAL: Shed snow ONLY when the node's WORLD coordinates change (physical drag)!
          // Camera pan & zoom keep worldX/worldY constant, so snow NEVER shakes off during pan/zoom.
          if (hasWorld && surf.hasWorldCoords) {
            const dwx = worldX - surf.worldX
            const dwy = worldY - surf.worldY
            const worldMoved = Math.hypot(dwx, dwy)
            if (worldMoved > 0.5) {
              const shedRatio = Math.min(0.65, worldMoved * 0.05)
              for (let i = 0; i < surf.bins.length; i++) {
                if (surf.bins[i] > 0.25) {
                  const shed = surf.bins[i] * shedRatio
                  surf.bins[i] = Math.max(0, surf.bins[i] - shed)
                  if (Math.random() < 0.45 && bursts.length < 220) {
                    bursts.push({
                      x: rect.left + CORNER_INSET + i * BIN_W + Math.random() * BIN_W,
                      y: rect.top - Math.random() * 2,
                      vx: dwx * 0.16 + (Math.random() - 0.5) * 1.1,
                      vy: dwy * 0.1 - Math.random() * 0.7,
                      r: 1.0 + Math.random() * 1.2,
                      alpha: 0.65,
                    })
                  }
                }
              }
            }
          }

          if (binCount !== surf.bins.length) {
            // Resample bins proportionally when zooming so snowbank scales smoothly without disappearing
            const nextBins = new Float32Array(binCount)
            for (let i = 0; i < binCount; i++) {
              const srcIdx = Math.min(
                surf.bins.length - 1,
                Math.floor((i / binCount) * surf.bins.length),
              )
              nextBins[i] = surf.bins[srcIdx]
            }
            surf.bins = nextBins
          }

          surf.left = rect.left
          surf.top = rect.top
          surf.width = rect.width
          surf.worldX = worldX
          surf.worldY = worldY
          surf.hasWorldCoords = hasWorld
        }
      }
    }

    let windPhase = 0
    const tick = () => {
      raf = requestAnimationFrame(tick)
      windPhase += 0.0055
      const wind = Math.sin(windPhase) * 0.22

      syncSurfaces()
      ctx.clearRect(0, 0, W, H)

      // 1. Falling snowflakes
      for (const f of flakes) {
        f.x += f.vx + wind
        f.y += f.vy

        const mdx = f.x - mouse.x
        const mdy = f.y - mouse.y
        if (mdx * mdx + mdy * mdy < 2400) {
          f.x += mouse.vx * 0.14
          f.y += mouse.vy * 0.1
        }

        let landed = false
        for (const surf of surfaceMap.values()) {
          const xStart = surf.left + CORNER_INSET
          const xEnd = surf.left + surf.width - CORNER_INSET
          if (f.x >= xStart && f.x <= xEnd && f.y >= surf.top - 2 && f.y <= surf.top + 3.5) {
            const idx = Math.floor((f.x - xStart) / BIN_W)
            if (idx >= 0 && idx < surf.bins.length && surf.bins[idx] < MAX_PILE) {
              surf.bins[idx] = Math.min(MAX_PILE, surf.bins[idx] + 0.45)
              if (idx > 0) surf.bins[idx - 1] = Math.min(MAX_PILE, surf.bins[idx - 1] + 0.18)
              if (idx < surf.bins.length - 1)
                surf.bins[idx + 1] = Math.min(MAX_PILE, surf.bins[idx + 1] + 0.18)
              landed = true
              break
            }
          }
        }

        if (landed || f.y > H + 6) {
          f.x = Math.random() * W
          f.y = -6 - Math.random() * 18
        }
        if (f.x < -6) f.x = W + 4
        if (f.x > W + 6) f.x = -4

        ctx.beginPath()
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(244, 244, 250, ${f.alpha})`
        ctx.fill()
      }

      // 2. Mouse sweep & smooth organic Bezier snowbanks strictly inside border-radius
      const mouseSpeed = Math.hypot(mouse.vx, mouse.vy)
      for (const surf of surfaceMap.values()) {
        const bins = surf.bins
        const xStart = surf.left + CORNER_INSET
        const xEnd = surf.left + surf.width - CORNER_INSET
        const step = (xEnd - xStart) / Math.max(1, bins.length - 1)

        if (mouseSpeed > 1.2 && Math.abs(mouse.y - surf.top) < 24) {
          for (let i = 0; i < bins.length; i++) {
            const bx = xStart + i * step
            const dist = Math.hypot(bx - mouse.x, surf.top - mouse.y)
            if (dist < 26 && bins[i] > 0.2) {
              const swept = Math.min(bins[i], 1.9)
              bins[i] = Math.max(0, bins[i] - swept)
              if (bursts.length < 240) {
                bursts.push({
                  x: bx,
                  y: surf.top - bins[i],
                  vx: mouse.vx * 0.25 + (Math.random() - 0.5) * 1.3,
                  vy: mouse.vy * 0.15 - 0.8 - Math.random() * 1.0,
                  r: 1.0 + Math.random() * 1.25,
                  alpha: 0.72,
                })
              }
            }
          }
        }

        let maxH = 0
        for (let i = 0; i < bins.length; i++) {
          if (bins[i] > maxH) maxH = bins[i]
        }
        if (maxH < 0.3) continue

        // Compute organic tapered points inside [xStart, xEnd]
        const pts: { x: number; y: number }[] = []
        for (let i = 0; i < bins.length; i++) {
          const t = i / Math.max(1, bins.length - 1) // 0..1
          const taper = Math.sin(t * Math.PI) // Smooth 0 at both ends!
          const h = bins[i] * Math.pow(taper, 0.55)
          pts.push({ x: xStart + i * step, y: surf.top - h })
        }

        ctx.beginPath()
        ctx.moveTo(xStart, surf.top + 0.5)
        ctx.lineTo(pts[0].x, pts[0].y)
        for (let i = 0; i < pts.length - 1; i++) {
          const mx = (pts[i].x + pts[i + 1].x) * 0.5
          const my = (pts[i].y + pts[i + 1].y) * 0.5
          ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my)
        }
        const lastPt = pts[pts.length - 1]
        ctx.lineTo(lastPt.x, lastPt.y)
        ctx.lineTo(xEnd, surf.top + 0.5)
        ctx.closePath()
        ctx.fillStyle = 'rgba(244, 244, 250, 0.78)'
        ctx.fill()
      }

      // 3. Burst / shed particles
      for (let i = bursts.length - 1; i >= 0; i--) {
        const b = bursts[i]
        b.x += b.vx
        b.y += b.vy
        b.vy += 0.085
        b.vx *= 0.985
        b.alpha -= 0.012
        if (b.alpha <= 0.02 || b.y > H + 10) {
          bursts.splice(i, 1)
          continue
        }
        ctx.beginPath()
        ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2)
        ctx.fillStyle = `rgba(250, 250, 255, ${b.alpha.toFixed(3)})`
        ctx.fill()
      }

      mouse.vx *= 0.7
      mouse.vy *= 0.7
    }

    raf = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('resize', resize)
      window.removeEventListener('mousemove', onMouseMove)
    }
  }, [enabled])

  if (!enabled) return null

  return (
    <canvas
      ref={canvasRef}
      className="fixed inset-0 pointer-events-none z-30 w-full h-full"
      aria-hidden="true"
    />
  )
}
