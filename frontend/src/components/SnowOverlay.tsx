import React, { useEffect, useRef } from 'react'
import { LiveSnowFlake, snowBridge, SnowBridgeProvider } from './mascot/snowBridge'
import { cardSnowBus } from './cardSnowBus'

interface Flake {
  id: number
  x: number
  y: number
  vx: number
  vy: number
  r: number
  alpha: number
  phase: number
}

interface ScatterParticle {
  x: number
  y: number
  vx: number
  vy: number
  r: number
  alpha: number
}

interface CachedCardRect {
  nodeId: string
  left: number
  right: number
  top: number
  width: number
}

export interface SnowOverlayProps {
  enabled: boolean
  intensity?: number // 10..100 (%)
  maxPile?: number // 0..18 (px)
  speed?: number // 0.5..2.0 (x)
  shakeToken?: number
  throttled?: boolean
}

// Lightweight falling snow pool + scatter burst particles (card snowdrifts render inside each card DOM with 0ms lag!)
const MAX_FLAKES = 58
const MAX_SCATTER = 160

export const SnowOverlay: React.FC<SnowOverlayProps> = React.memo(
  ({ enabled, intensity = 60, maxPile = 8, speed = 1.0, shakeToken = 0, throttled = false }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const settingsRef = useRef({ intensity, maxPile, speed, throttled })
    settingsRef.current = { intensity, maxPile, speed, throttled }
    const shakeFlagRef = useRef(0)

    useEffect(() => {
      if (shakeToken > 0) shakeFlagRef.current = shakeToken
    }, [shakeToken])

    useEffect(() => {
      if (!enabled) return
      const canvas = canvasRef.current
      if (!canvas) return
      const ctx = canvas.getContext('2d', { alpha: true })
      if (!ctx) return

      let raf = 0
      let W = window.innerWidth
      let H = window.innerHeight

      const resize = () => {
        const dpr = Math.min(2, window.devicePixelRatio || 1)
        W = window.innerWidth
        H = window.innerHeight
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      }
      resize()
      window.addEventListener('resize', resize)

      const flakes: Flake[] = Array.from({ length: MAX_FLAKES }, (_, idx) => ({
        id: idx + 1,
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.36 + Math.random() * 0.56,
        r: 0.85 + Math.random() * 1.25,
        alpha: 0.2 + Math.random() * 0.38,
        phase: Math.random() * Math.PI * 2,
      }))

      const scatters: ScatterParticle[] = []
      let cachedRects: CachedCardRect[] = []
      let lastRectRefresh = 0
      let lastHandledShake = shakeFlagRef.current

      const refreshRects = (now: number) => {
        if (now - lastRectRefresh < 140) return
        lastRectRefresh = now
        const next: CachedCardRect[] = []
        for (const t of cardSnowBus.getAll()) {
          const el = t.getElement()
          if (!el) continue
          const r = el.getBoundingClientRect()
          if (r.width < 40 || r.height < 20) continue
          if (r.bottom < 0 || r.top > H || r.right < 0 || r.left > W) continue
          next.push({
            nodeId: t.nodeId,
            left: r.left + 10,
            right: r.right - 10,
            top: r.top,
            width: Math.max(20, r.width - 20),
          })
        }
        cachedRects = next
      }

      const spawnScatter = (x: number, y: number, count: number, biasVx = 0) => {
        for (let i = 0; i < count; i++) {
          if (scatters.length >= MAX_SCATTER) break
          scatters.push({
            x: x + (Math.random() - 0.5) * 14,
            y: y - Math.random() * 4,
            vx: biasVx * 0.28 + (Math.random() - 0.5) * 2.4,
            vy: -0.9 - Math.random() * 1.8,
            r: 0.9 + Math.random() * 1.35,
            alpha: 0.85,
          })
        }
      }

      const mouse = { x: -9999, y: -9999, vx: 0, active: false }
      const onMouseMove = (e: MouseEvent) => {
        const vx = mouse.active ? e.clientX - mouse.x : 0
        mouse.vx = vx
        mouse.x = e.clientX
        mouse.y = e.clientY
        mouse.active = true

        // Brush/knock accumulated snow off any card when swiping cursor along its top edge!
        const speedMag = Math.abs(vx)
        if (cachedRects.length === 0) return
        for (const cr of cachedRects) {
          if (
            e.clientX >= cr.left - 8 &&
            e.clientX <= cr.right + 8 &&
            e.clientY >= cr.top - 18 &&
            e.clientY <= cr.top + 14
          ) {
            const normX = Math.max(0, Math.min(1, (e.clientX - cr.left) / cr.width))
            const radiusNorm = Math.max(0.08, Math.min(0.28, 30 / cr.width))
            const strength = Math.min(1.6, 0.45 + speedMag * 0.05)
            const removed = cardSnowBus.brush(cr.nodeId, normX, radiusNorm, strength)
            if (removed > 0.12) {
              spawnScatter(e.clientX, cr.top, Math.min(10, Math.max(3, Math.round(removed * 1.8))), vx)
            }
          }
        }
      }
      window.addEventListener('mousemove', onMouseMove, { passive: true })

      const getActiveCount = () => {
        const pct = Math.max(10, Math.min(100, settingsRef.current.intensity))
        return Math.max(20, Math.min(MAX_FLAKES, Math.round(20 + (pct / 100) * (MAX_FLAKES - 20))))
      }

      const provider: SnowBridgeProvider = {
        isEnabled: () => true,
        getFlakes: (): LiveSnowFlake[] => {
          const count = getActiveCount()
          const spd = settingsRef.current.speed
          const out: LiveSnowFlake[] = new Array(count)
          for (let i = 0; i < count; i++) {
            const f = flakes[i]
            out[i] = { id: f.id, x: f.x, y: f.y, vx: f.vx * spd, vy: f.vy * spd, r: f.r }
          }
          return out
        },
        consumeFlake: (id: number, x: number, y: number) => {
          const f = flakes[id - 1]
          if (f) {
            f.x = Math.random() * W
            f.y = -8 - Math.random() * 16
          }
          spawnScatter(x, y, 5, 0)
        },
        brushSnow: (nodeId: string, screenX: number, radiusPx: number, strength: number) => {
          const cr = cachedRects.find((c) => c.nodeId === nodeId)
          if (!cr) return
          const normX = Math.max(0, Math.min(1, (screenX - cr.left) / cr.width))
          const radiusNorm = Math.max(0.06, Math.min(0.35, radiusPx / cr.width))
          const removed = cardSnowBus.brush(nodeId, normX, radiusNorm, strength)
          if (removed > 0.1) spawnScatter(screenX, cr.top, 6, 0)
        },
        carveImprint: (nodeId: string, screenX: number, widthPx: number) => {
          const cr = cachedRects.find((c) => c.nodeId === nodeId)
          if (!cr) return
          const normX = Math.max(0, Math.min(1, (screenX - cr.left) / cr.width))
          cardSnowBus.brush(nodeId, normX, Math.max(0.05, widthPx / cr.width), 0.35)
        },
      }

      snowBridge.register(provider)

      let lastTs = performance.now()
      let lastDraw = 0

      const tick = (now: number) => {
        raf = requestAnimationFrame(tick)
        const minInterval = settingsRef.current.throttled ? 66 : 28 // ~36fps smooth, ~15fps under modals
        if (now - lastDraw < minInterval) return
        const dt = Math.min(0.08, (now - lastTs) / 1000)
        lastTs = now
        lastDraw = now

        refreshRects(now)

        // Handle "Стряхнуть весь снег"
        if (shakeFlagRef.current !== lastHandledShake) {
          lastHandledShake = shakeFlagRef.current
          const shaken = cardSnowBus.shakeAll()
          for (const item of shaken) {
            const r = item.el.getBoundingClientRect()
            const pts = Math.min(12, Math.max(4, Math.round(r.width / 35)))
            for (let k = 0; k < pts; k++) {
              const sx = r.left + 14 + (k / Math.max(1, pts - 1)) * Math.max(10, r.width - 28)
              spawnScatter(sx, r.top, 1, (Math.random() - 0.5) * 4)
            }
          }
        }

        const activeCount = getActiveCount()
        const spd = Math.max(0.5, Math.min(2.0, settingsRef.current.speed))
        const maxPileVal = Math.max(0, Math.min(18, settingsRef.current.maxPile))
        const stepScale = dt * 60 * spd
        const t = now * 0.0008

        ctx.clearRect(0, 0, W, H)

        // 1. Falling snowflakes + physical landing onto card top edges
        for (let i = 0; i < activeCount; i++) {
          const f = flakes[i]
          const prevY = f.y
          f.x += (f.vx + Math.sin(t + f.phase) * 0.16) * stepScale
          f.y += f.vy * stepScale

          let landed = false
          if (maxPileVal > 0 && cachedRects.length > 0 && f.vy > 0) {
            for (let c = 0; c < cachedRects.length; c++) {
              const cr = cachedRects[c]
              if (f.x >= cr.left && f.x <= cr.right && prevY <= cr.top + 3 && f.y >= cr.top - 2) {
                const normX = (f.x - cr.left) / cr.width
                cardSnowBus.deposit(cr.nodeId, normX, 0.52 + f.r * 0.28, maxPileVal)
                f.x = Math.random() * W
                f.y = -6 - Math.random() * 20
                landed = true
                break
              }
            }
          }

          if (!landed) {
            if (f.y > H + 6) {
              f.y = -6
              f.x = Math.random() * W
            }
            if (f.x < -8) f.x = W + 6
            if (f.x > W + 8) f.x = -6
          }

          ctx.fillStyle = `rgba(240, 245, 255, ${f.alpha.toFixed(2)})`
          ctx.beginPath()
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
          ctx.fill()
        }

        // 2. Brushed/scattered snow particles falling with gravity
        for (let i = scatters.length - 1; i >= 0; i--) {
          const p = scatters[i]
          p.vy += 0.14 * stepScale
          p.vx *= 0.985
          p.x += p.vx * stepScale
          p.y += p.vy * stepScale
          p.alpha -= 0.022 * stepScale
          if (p.alpha <= 0.02 || p.y > H + 10) {
            scatters.splice(i, 1)
            continue
          }
          ctx.fillStyle = `rgba(255, 255, 255, ${p.alpha.toFixed(2)})`
          ctx.beginPath()
          ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      raf = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(raf)
        snowBridge.unregister(provider)
        window.removeEventListener('resize', resize)
        window.removeEventListener('mousemove', onMouseMove)
      }
    }, [enabled])

    if (!enabled) return null

    return (
      <canvas
        ref={canvasRef}
        className="fixed inset-0 pointer-events-none z-20 w-full h-full"
        aria-hidden="true"
      />
    )
  },
)
