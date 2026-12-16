import React, { useEffect, useRef } from 'react'
import { cardSnowBus } from './cardSnowBus'

interface CardSnowDriftProps {
  nodeId: string
  maxPile?: number
}

const BIN_COUNT = 36
const CANVAS_H = 22

/**
 * Interactive accumulated snowdrift canvas bound DIRECTLY inside each card's own DOM element.
 * - Accumulates heightmap bins as falling snowflakes land on the card's top edge.
 * - Mouse swipe/brush scatters snow off the exact touched bins with 0ms lag.
 * - Moves atomically with the card's GPU translate3d transform — zero detachment or trailing!
 */
export const CardSnowDrift: React.FC<CardSnowDriftProps> = React.memo(({ nodeId, maxPile = 10 }) => {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const binsRef = useRef<Float32Array>(new Float32Array(BIN_COUNT))
  const maxPileRef = useRef<number>(maxPile)
  maxPileRef.current = Math.max(2, Math.min(18, maxPile))

  useEffect(() => {
    const wrap = wrapRef.current
    const canvas = canvasRef.current
    if (!wrap || !canvas) return

    // Seed a very soft initial frost dusting (1.4–2.8px) so cards immediately look wintry and build up organically
    const bins = binsRef.current
    let seed = 0
    for (let i = 0; i < nodeId.length; i++) seed = (seed * 31 + nodeId.charCodeAt(i)) | 0
    for (let i = 0; i < BIN_COUNT; i++) {
      const u = i / (BIN_COUNT - 1)
      const edgeTaper = Math.sin(u * Math.PI)
      const wave = 0.65 + 0.35 * Math.sin(u * Math.PI * 3 + (seed % 7))
      bins[i] = Math.min(maxPileRef.current * 0.32, (1.5 + wave * 1.3) * Math.pow(edgeTaper, 0.55))
    }

    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return

    let cssW = Math.max(80, wrap.clientWidth || 180)
    const dpr = Math.min(1.5, window.devicePixelRatio || 1)
    let cachedGrad: CanvasGradient | null = null
    let lastGradTop = -1

    const syncCanvasSize = (widthPx: number) => {
      const w = Math.max(80, Math.round(widthPx))
      cssW = w
      const targetW = Math.round(w * dpr)
      const targetH = Math.round(CANVAS_H * dpr)
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW
        canvas.height = targetH
        cachedGrad = null
      }
    }

    syncCanvasSize(cssW)

    const redraw = () => {
      const w = cssW
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, w, CANVAS_H)

      const b = binsRef.current
      let maxVal = 0
      for (let i = 0; i < BIN_COUNT; i++) {
        if (b[i] > maxVal) maxVal = b[i]
      }
      if (maxVal < 0.25) return

      const baseY = CANVAS_H - 2
      const stepX = w / (BIN_COUNT - 1)

      ctx.beginPath()
      ctx.moveTo(0, baseY)
      for (let i = 0; i < BIN_COUNT; i++) {
        const x = i * stepX
        const y = Math.max(1, baseY - b[i])
        if (i === 0) {
          ctx.lineTo(x, y)
        } else {
          const prevX = (i - 1) * stepX
          const prevY = Math.max(1, baseY - b[i - 1])
          const cx = (prevX + x) * 0.5
          const cy = (prevY + y) * 0.5
          ctx.quadraticCurveTo(prevX, prevY, cx, cy)
        }
      }
      ctx.lineTo(w, baseY)
      ctx.closePath()

      const gradTop = Math.max(0, Math.round(baseY - maxVal - 1))
      if (!cachedGrad || Math.abs(gradTop - lastGradTop) > 2) {
        lastGradTop = gradTop
        const g = ctx.createLinearGradient(0, gradTop, 0, baseY + 2)
        g.addColorStop(0, 'rgba(255, 255, 255, 0.92)')
        g.addColorStop(0.68, 'rgba(235, 242, 255, 0.78)')
        g.addColorStop(1, 'rgba(220, 232, 255, 0.0)')
        cachedGrad = g
      }
      ctx.fillStyle = cachedGrad
      ctx.fill()

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.55)'
      ctx.lineWidth = 0.8
      ctx.stroke()
    }

    const ro = new ResizeObserver((entries) => {
      const nextW = entries[0]?.contentRect?.width
      if (nextW && nextW > 20) syncCanvasSize(nextW)
      scheduleRedraw()
    })
    ro.observe(wrap)

    let redrawRaf = 0
    const scheduleRedraw = () => {
      if (redrawRaf) return
      redrawRaf = requestAnimationFrame(() => {
        redrawRaf = 0
        redraw()
      })
    }

    redraw()

    cardSnowBus.register({
      nodeId,
      getElement: () => wrap.parentElement,
      deposit: (normX: number, amount: number, maxP: number) => {
        const limit = Math.max(2, Math.min(18, maxP || maxPileRef.current))
        const center = Math.max(1, Math.min(BIN_COUNT - 2, Math.round(normX * (BIN_COUNT - 1))))
        const b = binsRef.current
        // Smooth bell-shaped snow landing + gentle gravity relaxation to neighbors
        for (let offset = -2; offset <= 2; offset++) {
          const idx = center + offset
          if (idx <= 0 || idx >= BIN_COUNT - 1) continue
          const weight = offset === 0 ? 1.0 : Math.abs(offset) === 1 ? 0.55 : 0.22
          const u = idx / (BIN_COUNT - 1)
          const edgeCap = Math.sin(u * Math.PI)
          b[idx] = Math.min(limit * Math.max(0.35, edgeCap), b[idx] + amount * weight)
        }
        // Subtle 1-pass smoothing so snowdrifts stay organic and pillowy
        for (let i = 1; i < BIN_COUNT - 1; i++) {
          b[i] = b[i] * 0.84 + (b[i - 1] + b[i + 1]) * 0.08
        }
        scheduleRedraw()
      },
      brush: (normX: number, radiusNorm: number, strength: number) => {
        const b = binsRef.current
        const rad = Math.max(0.05, Math.min(0.45, radiusNorm))
        let removedTotal = 0
        for (let i = 0; i < BIN_COUNT; i++) {
          const u = i / (BIN_COUNT - 1)
          const d = Math.abs(u - normX)
          if (d > rad || b[i] <= 0.12) continue
          const falloff = 1 - d / rad
          const drop = Math.min(b[i], (1.2 + falloff * 3.8) * strength)
          if (drop > 0) {
            b[i] = Math.max(0, b[i] - drop)
            removedTotal += drop
          }
        }
        if (removedTotal > 0.05) scheduleRedraw()
        return removedTotal
      },
      shakeAll: () => {
        const b = binsRef.current
        let sum = 0
        for (let i = 0; i < BIN_COUNT; i++) {
          sum += b[i]
          b[i] = 0
        }
        if (sum > 0.1) scheduleRedraw()
        return sum
      },
    })

    return () => {
      if (redrawRaf) cancelAnimationFrame(redrawRaf)
      ro.disconnect()
      cardSnowBus.unregister(nodeId)
    }
  }, [nodeId])

  return (
    <div
      ref={wrapRef}
      aria-hidden="true"
      className="pointer-events-none absolute overflow-visible"
      style={{
        top: -(CANVAS_H - 4),
        left: 10,
        right: 10,
        height: CANVAS_H,
        zIndex: 6,
      }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  )
})
