import React, { useEffect, useRef } from 'react'

// Strict cipher character set — NO '*' symbol
const GLYPHS = ['=', '#', '%', '@', '+', '-', ':', '.']

function hash2D(ix: number, iy: number): number {
  const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123
  return n - Math.floor(n)
}

function smoothNoise(x: number, y: number): number {
  const ix = Math.floor(x)
  const iy = Math.floor(y)
  const fx = x - ix
  const fy = y - iy
  const ux = fx * fx * (3 - 2 * fx)
  const uy = fy * fy * (3 - 2 * fy)

  const a = hash2D(ix, iy)
  const b = hash2D(ix + 1, iy)
  const c = hash2D(ix, iy + 1)
  const d = hash2D(ix + 1, iy + 1)

  return a + (b - a) * ux + (c - a) * uy + (a - b - c + d) * ux * uy
}

interface AsciiEdgeEffectProps {
  active?: boolean
  intensity?: number
  className?: string
}

export const AsciiEdgeEffect: React.FC<AsciiEdgeEffectProps> = ({
  active = true,
  intensity = 0.26,
  className = '',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    let w = 0
    let h = 0
    const cellW = 8
    const cellH = 11
    let cols = 0
    let rows = 0
    let t = 0

    const resize = () => {
      const parent = canvas.parentElement
      if (!parent) return
      const rect = parent.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      w = Math.max(1, Math.round(rect.width))
      h = Math.max(1, Math.round(rect.height))
      canvas.width = Math.round(w * dpr)
      canvas.height = Math.round(h * dpr)
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      cols = Math.ceil(w / cellW)
      rows = Math.ceil(h / cellH)
    }

    resize()
    const observer = new ResizeObserver(resize)
    if (canvas.parentElement) observer.observe(canvas.parentElement)

    let last = 0
    const render = (now: number) => {
      raf = requestAnimationFrame(render)
      if (now - last < 58) return
      last = now
      t += active ? 0.042 : 0.014

      ctx.clearRect(0, 0, w, h)
      ctx.font = '500 9.5px "JetBrains Mono", monospace'
      ctx.textBaseline = 'middle'

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const nx = c / Math.max(1, cols - 1)
          if (nx > 0.24 && nx < 0.76) continue

          const n = smoothNoise(c * 0.28 + t, r * 0.34 - t * 0.55)
          const idx = Math.min(GLYPHS.length - 1, Math.floor(n * GLYPHS.length))
          const alpha = intensity * (0.3 + 0.7 * n)

          ctx.fillStyle = `rgba(244, 244, 245, ${alpha.toFixed(3)})`
          ctx.fillText(GLYPHS[idx], Math.round(c * cellW + 1), Math.round(r * cellH + cellH / 2))
        }
      }
    }

    raf = requestAnimationFrame(render)
    return () => {
      cancelAnimationFrame(raf)
      observer.disconnect()
    }
  }, [active, intensity])

  return (
    <canvas
      ref={canvasRef}
      className={`pointer-events-none absolute inset-0 w-full h-full ascii-edge-mask ${className}`}
      aria-hidden="true"
    />
  )
}
