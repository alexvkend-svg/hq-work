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

// Lightweight 60fps falling snow pool + zero-GC scatter burst pool (card snowdrifts render inside each card DOM with 0ms lag!)
const MAX_FLAKES = 58
const MAX_SCATTER = 72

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

      // Pre-rendered crisp snowflake sprite (zero ctx.arc / fillStyle string allocations per frame)
      const spriteSize = 16
      const spriteCanvas = document.createElement('canvas')
      spriteCanvas.width = spriteSize
      spriteCanvas.height = spriteSize
      const sctx = spriteCanvas.getContext('2d')
      if (sctx) {
        const half = spriteSize / 2
        const grad = sctx.createRadialGradient(half, half, 0.5, half, half, half)
        grad.addColorStop(0, 'rgba(255, 255, 255, 1)')
        grad.addColorStop(0.55, 'rgba(242, 247, 255, 0.92)')
        grad.addColorStop(1, 'rgba(235, 244, 255, 0)')
        sctx.fillStyle = grad
        sctx.fillRect(0, 0, spriteSize, spriteSize)
      }

      let rectsDirty = true
      let lastRectRefresh = 0

      const resize = () => {
        const dpr = Math.min(1.5, window.devicePixelRatio || 1)
        W = window.innerWidth
        H = window.innerHeight
        canvas.width = Math.round(W * dpr)
        canvas.height = Math.round(H * dpr)
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
        rectsDirty = true
      }
      resize()
      const markRectsDirty = () => {
        rectsDirty = true
      }
      window.addEventListener('resize', resize)
      window.addEventListener('wheel', markRectsDirty, { passive: true })
      window.addEventListener('pointerup', markRectsDirty, { passive: true })

      const flakes: Flake[] = Array.from({ length: MAX_FLAKES }, (_, idx) => ({
        id: idx + 1,
        x: Math.random() * W,
        y: Math.random() * H,
        vx: (Math.random() - 0.5) * 0.25,
        vy: 0.36 + Math.random() * 0.56,
        r: 1.0 + Math.random() * 1.4,
        alpha: 0.24 + Math.random() * 0.42,
        phase: Math.random() * Math.PI * 2,
      }))

      // Fixed-size pre-allocated scatter pool (zero GC per frame)
      const scatterPool: ScatterParticle[] = Array.from({ length: MAX_SCATTER }, () => ({
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        r: 1.2,
        alpha: 0,
      }))
      let activeScatters = 0

      let cachedRects: CachedCardRect[] = []
      let lastHandledShake = shakeFlagRef.current

      const refreshRects = (now: number) => {
        const elapsed = now - lastRectRefresh
        if (elapsed < 180) return
        if (!rectsDirty && elapsed < 950) return
        rectsDirty = false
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
          if (activeScatters >= MAX_SCATTER) break
          const p = scatterPool[activeScatters++]
          p.x = x + (Math.random() - 0.5) * 14
          p.y = y - Math.random() * 4
          p.vx = biasVx * 0.3 + (Math.random() - 0.5) * 2.5
          p.vy = -1.0 - Math.random() * 1.9
          p.r = 1.1 + Math.random() * 1.5
          p.alpha = 0.92
        }
      }

      const mouse = { x: -9999, y: -9999, prevX: -9999, vx: 0, active: false, pending: false }
      const onMouseMove = (e: MouseEvent) => {
        mouse.vx = mouse.active ? e.clientX - mouse.x : 0
        mouse.prevX = mouse.x
        mouse.x = e.clientX
        mouse.y = e.clientY
        mouse.active = true
        mouse.pending = true
      }
      window.addEventListener('mousemove', onMouseMove, { passive: true })

      const processMouseBrush = () => {
        if (!mouse.pending || cachedRects.length === 0) return
        mouse.pending = false
        const mx = mouse.x
        const my = mouse.y
        const vx = mouse.vx
        const speedMag = Math.abs(vx)
        for (let c = 0; c < cachedRects.length; c++) {
          const cr = cachedRects[c]
          if (mx >= cr.left - 8 && mx <= cr.right + 8 && my >= cr.top - 18 && my <= cr.top + 14) {
            const normX = Math.max(0, Math.min(1, (mx - cr.left) / cr.width))
            const radiusNorm = Math.max(0.08, Math.min(0.28, 30 / cr.width))
            const strength = Math.min(1.6, 0.45 + speedMag * 0.05)
            const removed = cardSnowBus.brush(cr.nodeId, normX, radiusNorm, strength)
            if (removed > 0.14) {
              spawnScatter(mx, cr.top, Math.min(4, Math.max(2, Math.round(removed * 1.1))), vx)
            }
          }
        }
      }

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
        // Full 60fps in workspace; gently throttle to ~20fps only while heavy studio modal is open
        if (settingsRef.current.throttled && now - lastDraw < 50) return
        const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
        lastTs = now
        lastDraw = now

        refreshRects(now)
        processMouseBrush()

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

        // 1. Falling snowflakes + physical landing onto card top edges (GPU sprite stamp)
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

          const d = f.r * 2.4
          ctx.globalAlpha = f.alpha
          ctx.drawImage(spriteCanvas, f.x - d * 0.5, f.y - d * 0.5, d, d)
        }

        // 2. Brushed/scattered snow particles falling with gravity (zero-GC swap-pop pool)
        const drag = Math.pow(0.985, stepScale)
        let i = 0
        while (i < activeScatters) {
          const p = scatterPool[i]
          p.vy += 0.14 * stepScale
          p.vx *= drag
          p.x += p.vx * stepScale
          p.y += p.vy * stepScale
          p.alpha -= 0.022 * stepScale
          if (p.alpha <= 0.02 || p.y > H + 10) {
            // Swap with last active particle (O(1), zero GC)
            activeScatters--
            if (i < activeScatters) {
              const last = scatterPool[activeScatters]
              p.x = last.x
              p.y = last.y
              p.vx = last.vx
              p.vy = last.vy
              p.r = last.r
              p.alpha = last.alpha
            }
            continue
          }
          const d = p.r * 2.5
          ctx.globalAlpha = p.alpha
          ctx.drawImage(spriteCanvas, p.x - d * 0.5, p.y - d * 0.5, d, d)
          i++
        }
        ctx.globalAlpha = 1
      }

      raf = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(raf)
        snowBridge.unregister(provider)
        window.removeEventListener('resize', resize)
        window.removeEventListener('wheel', markRectsDirty)
        window.removeEventListener('pointerup', markRectsDirty)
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
