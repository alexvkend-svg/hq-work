import React, { useEffect, useRef } from 'react'
import { LiveSnowFlake, snowBridge, SnowBridgeProvider } from './mascot/snowBridge'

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

export interface SnowOverlayProps {
  enabled: boolean
  intensity?: number // 10..100 (%)
  maxPile?: number // retained for settings compat (card snow caps are pure DOM children on each card)
  speed?: number // 0.5..2.0 (x)
  shakeToken?: number
  throttled?: boolean
}

// Strictly capped ultra-lightweight falling snow pool (35–45 tiny slow flakes, zero card polling!)
const MAX_FLAKES = 42

export const SnowOverlay: React.FC<SnowOverlayProps> = React.memo(
  ({ enabled, intensity = 60, speed = 1.0, throttled = false }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null)
    const settingsRef = useRef({ intensity, speed, throttled })
    settingsRef.current = { intensity, speed, throttled }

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
        vx: (Math.random() - 0.5) * 0.22,
        vy: 0.28 + Math.random() * 0.45,
        r: 0.8 + Math.random() * 1.15,
        alpha: 0.16 + Math.random() * 0.34,
        phase: Math.random() * Math.PI * 2,
      }))

      const getActiveCount = () => {
        const pct = Math.max(10, Math.min(100, settingsRef.current.intensity))
        return Math.max(18, Math.min(MAX_FLAKES, Math.round(20 + (pct / 100) * (MAX_FLAKES - 20))))
      }

      // Lightweight snowBridge provider so CatMascotOverlay stays 100% compatible with zero DOM polling
      const provider: SnowBridgeProvider = {
        isEnabled: () => true,
        getFlakes: (): LiveSnowFlake[] => {
          const count = getActiveCount()
          const spd = settingsRef.current.speed
          const out: LiveSnowFlake[] = new Array(count)
          for (let i = 0; i < count; i++) {
            const f = flakes[i]
            out[i] = {
              id: f.id,
              x: f.x,
              y: f.y,
              vx: f.vx * spd,
              vy: f.vy * spd,
              r: f.r,
            }
          }
          return out
        },
        consumeFlake: (id: number) => {
          const f = flakes[id - 1]
          if (f) {
            f.x = Math.random() * W
            f.y = -8 - Math.random() * 16
          }
        },
        brushSnow: () => {},
        carveImprint: () => {},
      }

      snowBridge.register(provider)

      let lastTs = performance.now()
      let lastDraw = 0

      const tick = (now: number) => {
        raf = requestAnimationFrame(tick)
        const minInterval = settingsRef.current.throttled ? 66 : 33 // ~30fps normal, ~15fps under heavy modal
        if (now - lastDraw < minInterval) return
        const dt = Math.min(0.08, (now - lastTs) / 1000)
        lastTs = now
        lastDraw = now

        const activeCount = getActiveCount()
        const spd = Math.max(0.5, Math.min(2.0, settingsRef.current.speed))
        const stepScale = dt * 60 * spd
        const t = now * 0.0008

        ctx.clearRect(0, 0, W, H)

        for (let i = 0; i < activeCount; i++) {
          const f = flakes[i]
          f.x += (f.vx + Math.sin(t + f.phase) * 0.14) * stepScale
          f.y += f.vy * stepScale

          if (f.y > H + 6) {
            f.y = -6
            f.x = Math.random() * W
          }
          if (f.x < -8) f.x = W + 6
          if (f.x > W + 8) f.x = -6

          ctx.fillStyle = `rgba(240, 244, 255, ${f.alpha.toFixed(2)})`
          ctx.beginPath()
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2)
          ctx.fill()
        }
      }

      raf = requestAnimationFrame(tick)
      return () => {
        cancelAnimationFrame(raf)
        snowBridge.unregister(provider)
        window.removeEventListener('resize', resize)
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
