import React, { useEffect, useRef, useState } from 'react'

interface VideoPreviewFrameProps {
  /** Logical canvas/stage width (e.g. 360 or 1080) */
  logicalWidth?: number
  /** Logical canvas/stage height (e.g. 640 or 1920) */
  logicalHeight?: number
  /** '9:16' or '16:9' aspect ratio */
  aspectRatio?: '9:16' | '16:9'
  /** If true, scales fixed-size logical children (e.g. 360x640 HTML stage) via CSS transform; otherwise renders responsive width/height 100% children */
  scaleTransformChildren?: boolean
  borderRadius?: number
  testId?: string
  children: React.ReactNode
}

/**
 * Shared mathematically locked 9:16 / 16:9 video preview frame used across ALL 5 TikTok Studio tabs.
 * Computes exact display box from container width & height via ResizeObserver so preview NEVER stretches or squishes.
 */
export const VideoPreviewFrame: React.FC<VideoPreviewFrameProps> = ({
  logicalWidth,
  logicalHeight,
  aspectRatio = '9:16',
  scaleTransformChildren = false,
  borderRadius = 14,
  testId,
  children,
}) => {
  const wrapRef = useRef<HTMLDivElement | null>(null)
  const targetW = logicalWidth ?? (aspectRatio === '16:9' ? 1920 : 360)
  const targetH = logicalHeight ?? (aspectRatio === '16:9' ? 1080 : 640)
  const ratio = targetW / targetH

  const [dims, setDims] = useState<{ w: number; h: number; scale: number }>(() => {
    const w = aspectRatio === '16:9' ? 340 : 270
    const h = Math.round(w / ratio)
    return { w, h, scale: w / targetW }
  })

  useEffect(() => {
    const el = wrapRef.current
    if (!el) return
    const update = () => {
      const availW = Math.max(120, el.clientWidth - 12)
      const availH = Math.max(140, el.clientHeight - 12)
      let dispW = availW
      let dispH = dispW / ratio
      if (dispH > availH) {
        dispH = availH
        dispW = dispH * ratio
      }
      const w = Math.max(80, Math.floor(dispW))
      const h = Math.max(80, Math.floor(dispH))
      const scale = Number((w / targetW).toFixed(5))
      setDims((prev) => (prev.w === w && prev.h === h && prev.scale === scale ? prev : { w, h, scale }))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [ratio, targetW])

  return (
    <div
      ref={wrapRef}
      className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden rounded-xl bg-[#07080B] border border-white/[0.08] p-1.5 relative"
    >
      <div
        data-testid={testId}
        style={{
          width: dims.w,
          height: dims.h,
          position: 'relative',
          borderRadius,
          overflow: 'hidden',
          boxShadow: '0 22px 54px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.12)',
          flexShrink: 0,
        }}
      >
        {scaleTransformChildren ? (
          <div
            style={{
              width: targetW,
              height: targetH,
              transformOrigin: 'top left',
              transform: `scale(${dims.scale})`,
            }}
          >
            {children}
          </div>
        ) : (
          <div style={{ width: '100%', height: '100%', position: 'relative' }}>{children}</div>
        )}
      </div>
    </div>
  )
}
