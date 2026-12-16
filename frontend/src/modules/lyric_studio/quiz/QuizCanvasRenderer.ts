import {
  clamp,
  cubicBezier022,
  extractPaletteFromImage,
  getFallbackPalette,
  hexToRgb,
  lerp,
  lerpPalette,
  lerpRgb,
  QuizPalette,
  rgbCss,
} from './quizColors'
import {
  getScenarioMeta,
  GUESS_DURATION_SEC,
  QUIZ_HEIGHT,
  QUIZ_WIDTH,
  QuizConfig,
  QuizDifficulty,
  QuizOption,
  QuizRound,
  QuizScenarioId,
  resolveQuizTimeline,
  ROUND_DURATION_SEC,
  TRANSITION_DURATION_SEC,
} from './quizTypes'

import {
  appleSpring,
  clamp01,
  easeAppleSheet,
  IOS_FONT_TEXT,
  IOS_ICONS,
} from '../../../utils/iosAssets'
import { TelegramPushConfig } from '../viral/viralTypes'

const FONT_STACK = "'SF Pro Display', 'SF Pro Text', -apple-system, BlinkMacSystemFont, 'Inter', system-ui, sans-serif"
const MONO_STACK = "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"

let _obhodAvatarImg: HTMLImageElement | null = null
let _obhodAvatarSrc = ''
function getNotificationAvatarImage(customUrl?: string): HTMLImageElement | null {
  const target = customUrl || 'http://127.0.0.1:8765/ios-assets/icons/obhodpay-avatar.png'
  if (_obhodAvatarImg && _obhodAvatarSrc === target) {
    return _obhodAvatarImg.complete && _obhodAvatarImg.naturalWidth > 0 ? _obhodAvatarImg : null
  }
  if (typeof Image === 'undefined') return null
  const img = new Image()
  img.crossOrigin = 'anonymous'
  img.src = target
  _obhodAvatarImg = img
  _obhodAvatarSrc = target
  return null
}

function drawCanvasTelegramPush(
  ctx: CanvasRenderingContext2D,
  push: TelegramPushConfig | undefined,
  timeSec: number,
): void {
  if (!push || !push.enabled) return
  const tIn = Math.max(0, push.triggerSec)
  const tOut = tIn + Math.max(1, push.durationSec)
  if (timeSec < tIn || timeSec > tOut + 0.38) return

  let translateYPx = 0
  let opacity = 1
  if (timeSec < tIn + 0.48) {
    const dt = timeSec - tIn
    const sp = appleSpring(dt, 260, 22)
    opacity = clamp01(dt / 0.16)
    translateYPx = (1 - sp) * -280
  } else if (timeSec > tOut) {
    const p = easeAppleSheet((timeSec - tOut) / 0.36)
    opacity = Math.max(0, 1 - p * 1.15)
    translateYPx = p * -280
  }

  const s = 3 // 1080x1920 = 3x logical 360x640
  const userScale = Math.max(0.75, Math.min(1.1, (push.scalePct ?? 92) / 100))
  const eff = s * userScale
  const senderText = push.sender || 'OBHOD PAY'
  const msgText = push.message || 'ChatGPT, Claude и Steam без границ → @obhodpay'

  ctx.save()
  ctx.globalAlpha = opacity
  ctx.font = `700 ${13.5 * eff}px ${IOS_FONT_TEXT}`
  const w1 = ctx.measureText(senderText).width
  ctx.font = `400 ${12.5 * eff}px ${IOS_FONT_TEXT}`
  const w2 = ctx.measureText(msgText).width

  const avSize = Math.round(36 * eff)
  const gap = 11 * eff
  const padX = 14 * eff
  const padY = 9 * eff
  const maxW = Math.round(QUIZ_WIDTH * 0.84)
  const w = Math.min(maxW, Math.max(Math.round(210 * eff), Math.ceil(padX * 2 + avSize + gap + Math.max(w1, w2))))
  const h = Math.round(avSize + padY * 2)
  const x = Math.round((QUIZ_WIDTH - w) / 2)
  const y = 28 * s + translateYPx
  const r = 28 * eff

  ctx.beginPath()
  ctx.roundRect(x, y, w, h, r)
  ctx.fillStyle = 'rgba(38, 38, 42, 0.78)'
  ctx.shadowColor = 'rgba(0, 0, 0, 0.48)'
  ctx.shadowBlur = 36 * userScale
  ctx.shadowOffsetY = 16 * userScale
  ctx.fill()
  ctx.shadowBlur = 0
  ctx.shadowOffsetY = 0
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.18)'
  ctx.lineWidth = Math.max(1.5, 1 * s)
  ctx.stroke()

  // Circular OBHOD PAY Avatar
  const ix = x + padX
  const iy = y + (h - avSize) / 2
  const avImg = getNotificationAvatarImage(push.avatarUrl)
  ctx.save()
  ctx.beginPath()
  ctx.arc(ix + avSize / 2, iy + avSize / 2, avSize / 2, 0, Math.PI * 2)
  ctx.clip()
  if (avImg) {
    ctx.drawImage(avImg, ix, iy, avSize, avSize)
  } else {
    ctx.fillStyle = '#09090B'
    ctx.fillRect(ix, iy, avSize, avSize)
    ctx.strokeStyle = '#FFFFFF'
    ctx.lineWidth = Math.max(2, 2.5 * eff)
    ctx.beginPath()
    ctx.arc(ix + avSize / 2, iy + avSize / 2, avSize * 0.24, 0, Math.PI * 2)
    ctx.stroke()
  }
  ctx.restore()

  ctx.beginPath()
  ctx.arc(ix + avSize / 2, iy + avSize / 2, avSize / 2, 0, Math.PI * 2)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)'
  ctx.lineWidth = 1.5
  ctx.stroke()

  const tx = ix + avSize + gap
  const textMaxW = Math.max(80, x + w - padX - tx)
  ctx.textAlign = 'left'
  ctx.textBaseline = 'top'
  ctx.font = `700 ${13.5 * eff}px ${IOS_FONT_TEXT}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(senderText, tx, iy + 2 * eff, textMaxW)

  ctx.font = `400 ${12.5 * eff}px ${IOS_FONT_TEXT}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
  ctx.fillText(msgText, tx, iy + 20 * eff, textMaxW)
  ctx.restore()
}

export interface QuizRenderState {
  config: QuizConfig
  /** Current playback position in seconds (0 .. totalDurationSec) */
  timeSec: number
  /** EMA-smoothed frequency bar levels [0..1], 18 compact bars */
  frequencyLevels: number[]
  /** When previewing a single round, pass its index; otherwise null for full quiz */
  singleRoundIndex?: number | null
  /** Optional Native iOS Telegram Push overlay */
  telegramPush?: TelegramPushConfig
}

/**
 * Shared image + extracted 3-color palette cache so both live preview and offscreen video export
 * render cover art instantly with zero flicker or redundant canvas reads.
 */
export class QuizAssetStore {
  private images = new Map<string, HTMLImageElement>()
  private loading = new Set<string>()
  private palettes = new Map<string, QuizPalette>()
  private onAssetLoaded?: () => void

  constructor(onAssetLoaded?: () => void) {
    this.onAssetLoaded = onAssetLoaded
  }

  public preloadConfig(config: QuizConfig): Promise<void> {
    const urls = new Set<string>()
    config.rounds.forEach((round) => {
      if (round.roundCoverUrl) urls.add(round.roundCoverUrl)
      round.options.forEach((opt) => {
        if (opt.coverUrl) urls.add(opt.coverUrl)
      })
    })

    const tasks: Promise<void>[] = []
    urls.forEach((url) => {
      if (this.images.has(url)) return
      tasks.push(this.loadUrl(url))
    })
    return Promise.all(tasks).then(() => undefined)
  }

  private loadUrl(url: string): Promise<void> {
    if (this.images.has(url)) return Promise.resolve()
    if (this.loading.has(url)) return Promise.resolve()
    this.loading.add(url)

    return new Promise((resolve) => {
      const img = new Image()
      if (!url.startsWith('blob:') && !url.startsWith('data:')) {
        img.crossOrigin = 'anonymous'
      }
      img.onload = () => {
        this.images.set(url, img)
        this.loading.delete(url)
        this.palettes.set(url, extractPaletteFromImage(img))
        this.onAssetLoaded?.()
        resolve()
      }
      img.onerror = () => {
        this.loading.delete(url)
        resolve()
      }
      img.src = url
    })
  }

  public getImage(url: string | null | undefined): HTMLImageElement | null {
    if (!url) return null
    const existing = this.images.get(url)
    if (existing) return existing
    if (!this.loading.has(url)) {
      void this.loadUrl(url)
    }
    return null
  }

  public getRoundCoverUrl(round: QuizRound): string | null {
    const correctOpt = round.options[round.correctIndex]
    if (correctOpt?.coverUrl) return correctOpt.coverUrl
    if (round.roundCoverUrl) return round.roundCoverUrl
    const anyOpt = round.options.find((o) => Boolean(o.coverUrl))
    return anyOpt?.coverUrl ?? null
  }

  public getRoundPalette(round: QuizRound, roundIdx: number): QuizPalette {
    const url = this.getRoundCoverUrl(round)
    if (url) {
      const cached = this.palettes.get(url)
      if (cached) return cached
      const img = this.getImage(url)
      if (img) {
        const pal = extractPaletteFromImage(img, roundIdx)
        this.palettes.set(url, pal)
        return pal
      }
    }
    const base = getFallbackPalette(roundIdx)
    const accentHex = round.options[round.correctIndex]?.accentHex
    if (!accentHex) return base
    const accent = hexToRgb(accentHex)
    return {
      primary: lerpRgb(base.primary, accent, 0.55),
      secondary: base.secondary,
      tertiary: base.tertiary,
      glow: lerpRgb(base.glow, accent, 0.45),
      deepBg: base.deepBg,
    }
  }
}

function roundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rad = Math.min(r, w / 2, h / 2)
  ctx.beginPath()
  ctx.moveTo(x + rad, y)
  ctx.lineTo(x + w - rad, y)
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad)
  ctx.lineTo(x + w, y + h - rad)
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h)
  ctx.lineTo(x + rad, y + h)
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad)
  ctx.lineTo(x, y + rad)
  ctx.quadraticCurveTo(x, y, x + rad, y)
  ctx.closePath()
}

function drawLiquidGlassRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  opts?: {
    fillTop?: string
    fillMid?: string
    fillBottom?: string
    border?: string
    borderWidth?: number
    topHighlight?: string
  },
): void {
  const grad = ctx.createLinearGradient(x, y, x, y + h)
  grad.addColorStop(0, opts?.fillTop ?? 'rgba(255, 255, 255, 0.11)')
  if (opts?.fillMid) {
    grad.addColorStop(0.55, opts.fillMid)
  } else if (!opts?.fillTop && !opts?.fillBottom) {
    grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.045)')
  }
  grad.addColorStop(1, opts?.fillBottom ?? 'rgba(255, 255, 255, 0.025)')

  roundedRectPath(ctx, x, y, w, h, r)
  ctx.fillStyle = grad
  ctx.fill()

  // Clear outer drop shadow before drawing crisp inner sheen and hairline border
  ctx.save()
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0

  roundedRectPath(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(2, r - 1))
  ctx.clip()
  const sheenH = Math.min(34, h * 0.42)
  const topSheen = ctx.createLinearGradient(x, y, x, y + sheenH)
  topSheen.addColorStop(0, opts?.topHighlight ?? 'rgba(255, 255, 255, 0.14)')
  topSheen.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = topSheen
  ctx.fillRect(x, y, w, sheenH)
  ctx.restore()

  ctx.save()
  ctx.shadowColor = 'transparent'
  ctx.shadowBlur = 0
  ctx.shadowOffsetX = 0
  ctx.shadowOffsetY = 0
  roundedRectPath(ctx, x + 0.6, y + 0.6, w - 1.2, h - 1.2, Math.max(2, r - 0.6))
  ctx.lineWidth = opts?.borderWidth ?? 1.25
  ctx.strokeStyle = opts?.border ?? 'rgba(255, 255, 255, 0.17)'
  ctx.stroke()
  ctx.restore()
}

/**
 * Draws a crisp vector Telegram paper-plane icon centered at (cx, cy).
 */
function drawTelegramIcon(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
  variant: 'glass' | 'dark',
): void {
  ctx.save()
  const r = size * 0.5

  ctx.beginPath()
  ctx.arc(cx, cy, r, 0, Math.PI * 2)
  if (variant === 'glass') {
    const g = ctx.createLinearGradient(cx - r, cy - r, cx + r, cy + r)
    g.addColorStop(0, '#38BDF8')
    g.addColorStop(1, '#2563EB')
    ctx.fillStyle = g
  } else {
    ctx.fillStyle = '#09090B'
  }
  ctx.fill()

  const s = r * 0.58
  ctx.translate(cx - s * 0.08, cy + s * 0.04)
  ctx.beginPath()
  ctx.moveTo(s * 0.92, -s * 0.72)
  ctx.lineTo(-s * 0.92, -s * 0.06)
  ctx.lineTo(-s * 0.24, s * 0.24)
  ctx.lineTo(s * 0.46, -s * 0.34)
  ctx.lineTo(-s * 0.06, s * 0.36)
  ctx.lineTo(s * 0.52, s * 0.78)
  ctx.closePath()
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  ctx.restore()
}

/**
 * Draws crisp custom vector scenario icons for all 6 scenarios:
 * - car: sleek car silhouette
 * - metro: subway/metro train front
 * - wall: brick wall + acoustic wave
 * - phone: smartphone
 * - mall: shopping mall / PA speaker
 * - clean: studio headphones
 */
function drawScenarioIcon(
  ctx: CanvasRenderingContext2D,
  scenarioId: QuizScenarioId,
  cx: number,
  cy: number,
  size: number,
): void {
  ctx.save()
  ctx.translate(cx, cy)
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.95)'
  ctx.lineWidth = 3.2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const u = size * 0.46

  switch (scenarioId) {
    case 'car': {
      // Sleek car silhouette with cabin & wheels
      ctx.beginPath()
      ctx.moveTo(-u * 0.96, u * 0.14)
      ctx.lineTo(-u * 0.76, -u * 0.22)
      ctx.lineTo(-u * 0.44, -u * 0.64)
      ctx.lineTo(u * 0.42, -u * 0.64)
      ctx.lineTo(u * 0.74, -u * 0.22)
      ctx.lineTo(u * 0.96, u * 0.14)
      ctx.lineTo(u * 0.96, u * 0.46)
      ctx.lineTo(-u * 0.96, u * 0.46)
      ctx.closePath()
      ctx.stroke()

      // Window divider line
      ctx.beginPath()
      ctx.moveTo(-u * 0.58, -u * 0.18)
      ctx.lineTo(u * 0.58, -u * 0.18)
      ctx.stroke()

      // Wheels
      ctx.beginPath()
      ctx.arc(-u * 0.54, u * 0.52, u * 0.22, 0, Math.PI * 2)
      ctx.arc(u * 0.54, u * 0.52, u * 0.22, 0, Math.PI * 2)
      ctx.fill()
      break
    }

    case 'metro': {
      // Subway / metro train front silhouette
      roundedRectPath(ctx, -u * 0.68, -u * 0.86, u * 1.36, u * 1.44, u * 0.34)
      ctx.stroke()

      // Panoramic windshield
      roundedRectPath(ctx, -u * 0.46, -u * 0.62, u * 0.92, u * 0.52, u * 0.12)
      ctx.stroke()

      // Twin headlights
      ctx.beginPath()
      ctx.arc(-u * 0.34, u * 0.24, u * 0.11, 0, Math.PI * 2)
      ctx.arc(u * 0.34, u * 0.24, u * 0.11, 0, Math.PI * 2)
      ctx.fill()

      // Rails converging underneath
      ctx.beginPath()
      ctx.moveTo(-u * 0.42, u * 0.58)
      ctx.lineTo(-u * 0.66, u * 0.92)
      ctx.moveTo(u * 0.42, u * 0.58)
      ctx.lineTo(u * 0.66, u * 0.92)
      ctx.moveTo(-u * 0.54, u * 0.78)
      ctx.lineTo(u * 0.54, u * 0.78)
      ctx.stroke()
      break
    }

    case 'wall': {
      // Architectural brick wall (left) + muffled acoustic wave passing through (right)
      roundedRectPath(ctx, -u * 0.94, -u * 0.72, u * 1.12, u * 1.44, 5)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-u * 0.94, -u * 0.24)
      ctx.lineTo(u * 0.18, -u * 0.24)
      ctx.moveTo(-u * 0.94, u * 0.24)
      ctx.lineTo(u * 0.18, u * 0.24)
      ctx.moveTo(-u * 0.38, -u * 0.72)
      ctx.lineTo(-u * 0.38, -u * 0.24)
      ctx.moveTo(-u * 0.66, -u * 0.24)
      ctx.lineTo(-u * 0.66, u * 0.24)
      ctx.moveTo(-u * 0.1, -u * 0.24)
      ctx.lineTo(-u * 0.1, u * 0.24)
      ctx.moveTo(-u * 0.38, u * 0.24)
      ctx.lineTo(-u * 0.38, u * 0.72)
      ctx.stroke()

      // Acoustic wave arcs emerging from wall
      ctx.beginPath()
      ctx.arc(u * 0.22, 0, u * 0.34, -0.78, 0.78)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(u * 0.22, 0, u * 0.66, -0.82, 0.82)
      ctx.stroke()
      break
    }

    case 'phone': {
      // Sleek smartphone silhouette with notch & home bar
      roundedRectPath(ctx, -u * 0.54, -u * 0.92, u * 1.08, u * 1.84, u * 0.22)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-u * 0.18, -u * 0.68)
      ctx.lineTo(u * 0.18, -u * 0.68)
      ctx.moveTo(-u * 0.22, u * 0.68)
      ctx.lineTo(u * 0.22, u * 0.68)
      ctx.stroke()
      break
    }

    case 'mall': {
      // Ceiling PA speaker / mall atrium sound broadcast
      ctx.beginPath()
      ctx.moveTo(-u * 0.84, -u * 0.28)
      ctx.lineTo(-u * 0.38, -u * 0.28)
      ctx.lineTo(u * 0.12, -u * 0.7)
      ctx.lineTo(u * 0.12, u * 0.7)
      ctx.lineTo(-u * 0.38, u * 0.28)
      ctx.lineTo(-u * 0.84, u * 0.28)
      ctx.closePath()
      ctx.stroke()

      // Spatial reverb rings
      ctx.beginPath()
      ctx.arc(u * 0.2, 0, u * 0.34, -0.75, 0.75)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(u * 0.2, 0, u * 0.64, -0.85, 0.85)
      ctx.stroke()
      break
    }

    case 'clean':
    default: {
      // Studio over-ear headphones
      ctx.beginPath()
      ctx.arc(0, u * 0.04, u * 0.78, Math.PI, 0, false)
      ctx.stroke()
      roundedRectPath(ctx, -u * 0.94, 0, u * 0.34, u * 0.72, u * 0.14)
      ctx.fill()
      roundedRectPath(ctx, u * 0.6, 0, u * 0.34, u * 0.72, u * 0.14)
      ctx.fill()
      break
    }
  }
  ctx.restore()
}

function getDifficultyColor(diff: QuizDifficulty): string {
  switch (diff) {
    case 'ЛЕГКО':
      return '#4ADE80'
    case 'СРЕДНЕ':
      return '#FBBF24'
    case 'СЛОЖНО':
      return '#FB923C'
    case 'ХАРД':
      return '#F43F5E'
  }
}

function drawCoverImageOrProcedural(
  ctx: CanvasRenderingContext2D,
  img: HTMLImageElement | null,
  option: QuizOption,
  index: number,
  x: number,
  y: number,
  size: number,
  radius: number,
  dimmedAmount: number,
): void {
  ctx.save()
  roundedRectPath(ctx, x, y, size, size, radius)
  ctx.clip()

  if (img && img.complete && img.naturalWidth > 0) {
    const srcW = img.naturalWidth
    const srcH = img.naturalHeight
    const scale = Math.max(size / srcW, size / srcH)
    const drawW = srcW * scale
    const drawH = srcH * scale
    const dx = x + (size - drawW) / 2
    const dy = y + (size - drawH) / 2
    ctx.drawImage(img, dx, dy, drawW, drawH)
  } else {
    const baseRgb = hexToRgb(option.accentHex || '#8B5CF6')
    const grad = ctx.createLinearGradient(x, y, x + size, y + size)
    grad.addColorStop(0, rgbCss(baseRgb, 0.92))
    grad.addColorStop(0.58, rgbCss([baseRgb[0] * 0.35, baseRgb[1] * 0.32, baseRgb[2] * 0.45], 1))
    grad.addColorStop(1, '#09090D')
    ctx.fillStyle = grad
    ctx.fillRect(x, y, size, size)

    ctx.beginPath()
    ctx.arc(x + size * 0.68, y + size * 0.68, size * 0.48, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(x + size * 0.68, y + size * 0.68, size * 0.22, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
    ctx.lineWidth = 2
    ctx.stroke()

    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
    ctx.font = `700 ${Math.round(size * 0.27)}px ${MONO_STACK}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`0${index + 1}`, x + 14, y + 12)
  }

  if (dimmedAmount > 0.01) {
    ctx.fillStyle = `rgba(9, 9, 12, ${(dimmedAmount * 0.58).toFixed(3)})`
    ctx.fillRect(x, y, size, size)
  }

  ctx.restore()

  roundedRectPath(ctx, x, y, size, size, radius)
  ctx.lineWidth = 1.5
  ctx.strokeStyle = dimmedAmount > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(255,255,255,0.22)'
  ctx.stroke()
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  const words = (text.trim() || 'Без названия').split(/\s+/)
  const lines: string[] = []
  let current = ''

  for (let i = 0; i < words.length; i++) {
    const test = current ? `${current} ${words[i]}` : words[i]
    if (ctx.measureText(test).width <= maxWidth) {
      current = test
    } else {
      if (current) {
        lines.push(current)
        if (lines.length === maxLines - 1) {
          let rest = words.slice(i).join(' ')
          while (rest.length > 1 && ctx.measureText(`${rest}…`).width > maxWidth) {
            rest = rest.slice(0, -1)
          }
          lines.push(
            ctx.measureText(words.slice(i).join(' ')).width <= maxWidth
              ? words.slice(i).join(' ')
              : `${rest}…`,
          )
          return lines
        }
        current = words[i]
      } else {
        let truncated = words[i]
        while (truncated.length > 1 && ctx.measureText(`${truncated}…`).width > maxWidth) {
          truncated = truncated.slice(0, -1)
        }
        lines.push(`${truncated}…`)
        if (lines.length >= maxLines) return lines
        current = ''
      }
    }
  }
  if (current) lines.push(current)
  return lines.slice(0, maxLines)
}

/**
 * Two-step animated Apple Liquid Glass top watermark pill (`y = 64px` in 1080x1920):
 * Phase 1 (0.0s - 1.8s): slides/fades in "Сделано с помощью OBHOD SPACE"
 * Phase 2 (1.8s+): smoothly morphs width & opacity with zero layout snaps to append
 *                  "| Подробнее [Telegram icon] @handle"
 */
function drawTopWatermarkPill(
  ctx: CanvasRenderingContext2D,
  watermarkTimeSec: number,
  handle: string,
  globalFade: number,
): void {
  if (globalFade <= 0.01) return

  const slideEase = cubicBezier022(clamp(watermarkTimeSec / 0.55, 0, 1))
  const expandEase = cubicBezier022(clamp((watermarkTimeSec - 1.8) / 0.68, 0, 1))

  const safeHandle = (handle || '@obhodpay').trim()
  const pillH = 66
  const baseY = 64
  const y = baseY - (1 - slideEase) * 26

  const part1Prefix = 'Сделано с помощью '
  const part1Brand = 'OBHOD SPACE'
  const part2Label = 'Подробнее'

  ctx.save()
  ctx.globalAlpha = slideEase * globalFade

  let fontSize = 23
  const measureParts = (fs: number) => {
    ctx.font = `500 ${fs}px ${FONT_STACK}`
    const wPrefix = ctx.measureText(part1Prefix).width
    const wMore = ctx.measureText(part2Label).width
    ctx.font = `700 ${fs}px ${FONT_STACK}`
    const wBrand = ctx.measureText(part1Brand).width
    const wHandle = ctx.measureText(safeHandle).width
    const iconSize = Math.round(fs * 1.24)
    const padX = 28
    const baseW = padX * 2 + wPrefix + wBrand
    const dividerGap = 18
    const extraW = dividerGap * 2 + 2 + wMore + 14 + iconSize + 10 + wHandle
    return { wPrefix, wBrand, wMore, wHandle, iconSize, padX, baseW, dividerGap, extraW }
  }

  let m = measureParts(fontSize)
  if (m.baseW + m.extraW > QUIZ_WIDTH - 64) {
    fontSize = 19
    m = measureParts(fontSize)
  }

  const pillW = lerp(m.baseW, m.baseW + m.extraW, expandEase)
  const pillX = (QUIZ_WIDTH - pillW) / 2
  const centerY = y + pillH / 2

  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.42)'
  ctx.shadowBlur = 22
  ctx.shadowOffsetY = 8
  drawLiquidGlassRect(ctx, pillX, y, pillW, pillH, pillH / 2, {
    fillTop: 'rgba(26, 28, 36, 0.88)',
    fillBottom: 'rgba(14, 15, 21, 0.92)',
    border: 'rgba(255, 255, 255, 0.16)',
    borderWidth: 1.2,
    topHighlight: 'rgba(255, 255, 255, 0.08)',
  })
  ctx.restore()

  ctx.save()
  roundedRectPath(ctx, pillX + 2, y + 2, pillW - 4, pillH - 4, pillH / 2 - 2)
  ctx.clip()

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  let cursorX = pillX + m.padX
  ctx.font = `500 ${fontSize}px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
  ctx.fillText(part1Prefix, cursorX, centerY + 1)
  cursorX += m.wPrefix

  ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)'
  ctx.fillText(part1Brand, cursorX, centerY + 1)
  cursorX += m.wBrand

  if (expandEase > 0.02) {
    const part2Alpha = clamp((expandEase - 0.12) / 0.88, 0, 1)
    const slideOffset = (1 - expandEase) * 16
    ctx.save()
    ctx.globalAlpha = slideEase * globalFade * part2Alpha

    const divX = cursorX + m.dividerGap + slideOffset
    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)'
    ctx.fillRect(divX, centerY - 12, 2, 24)

    const moreX = divX + 2 + m.dividerGap
    ctx.font = `500 ${fontSize}px ${FONT_STACK}`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)'
    ctx.fillText(part2Label, moreX, centerY + 1)

    const iconCenterX = moreX + m.wMore + 14 + m.iconSize / 2
    drawTelegramIcon(ctx, iconCenterX, centerY, m.iconSize, 'glass')

    const handleX = iconCenterX + m.iconSize / 2 + 10
    ctx.font = `700 ${fontSize}px ${FONT_STACK}`
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(safeHandle, handleX, centerY + 1)

    ctx.restore()
  }

  ctx.restore()
  ctx.restore()
}

/**
 * Rich Animated Cover-Synced Background:
 * - Deep obsidian #06070B base subtly tinted by cover deepBg
 * - 3 large vibrant radial glow orbs (primary, secondary, tertiary) slowly orbiting & breathing
 * - Continuous smoothly gliding geometric grid + subtle perspective line mesh (deterministic from timeSec)
 * - Soft radial edge vignette
 */
function drawAmbientBackground(
  ctx: CanvasRenderingContext2D,
  palette: QuizPalette,
  timeSec: number,
  activeCoverImg: HTMLImageElement | null,
  coverWashAlpha: number,
): void {
  const bgGrad = ctx.createLinearGradient(0, 0, 0, QUIZ_HEIGHT)
  bgGrad.addColorStop(0, rgbCss(palette.deepBg, 1))
  bgGrad.addColorStop(0.55, '#06070B')
  bgGrad.addColorStop(1, '#040508')
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  // Very subtle blurred cover ambient wash at top half
  if (
    activeCoverImg &&
    activeCoverImg.complete &&
    activeCoverImg.naturalWidth > 0 &&
    coverWashAlpha > 0.01
  ) {
    ctx.save()
    ctx.globalAlpha = 0.11 * coverWashAlpha
    const scale = Math.max(
      QUIZ_WIDTH / activeCoverImg.naturalWidth,
      980 / activeCoverImg.naturalHeight,
    )
    const dw = activeCoverImg.naturalWidth * scale
    const dh = activeCoverImg.naturalHeight * scale
    ctx.drawImage(activeCoverImg, (QUIZ_WIDTH - dw) / 2, -60, dw, dh)

    const fade = ctx.createLinearGradient(0, 120, 0, 1100)
    fade.addColorStop(0, 'rgba(6, 7, 11, 0.35)')
    fade.addColorStop(0.65, 'rgba(6, 7, 11, 0.92)')
    fade.addColorStop(1, 'rgba(6, 7, 11, 1)')
    ctx.globalAlpha = 1
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, QUIZ_WIDTH, 1120)
    ctx.restore()
  }

  // 3 Large ultra-soft orbiting & breathing vibrant cover-color ambient glow orbs
  const breath1 = 1 + Math.sin(timeSec * 0.65) * 0.08
  const orb1X = QUIZ_WIDTH * 0.5 + Math.cos(timeSec * 0.34) * 320
  const orb1Y = QUIZ_HEIGHT * 0.23 + Math.sin(timeSec * 0.42) * 110
  const orb1 = ctx.createRadialGradient(orb1X, orb1Y, 20, orb1X, orb1Y, 760 * breath1)
  orb1.addColorStop(0, rgbCss(palette.primary, 0.40))
  orb1.addColorStop(0.48, rgbCss(palette.primary, 0.14))
  orb1.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = orb1
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  const breath2 = 1 + Math.cos(timeSec * 0.55) * 0.09
  const orb2X = QUIZ_WIDTH * 0.52 + Math.cos(timeSec * 0.28 + 2.2) * 360
  const orb2Y = QUIZ_HEIGHT * 0.54 + Math.sin(timeSec * 0.32 + 1.4) * 145
  const orb2 = ctx.createRadialGradient(orb2X, orb2Y, 20, orb2X, orb2Y, 720 * breath2)
  orb2.addColorStop(0, rgbCss(palette.secondary, 0.33))
  orb2.addColorStop(0.52, rgbCss(palette.secondary, 0.10))
  orb2.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = orb2
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  const breath3 = 1 + Math.sin(timeSec * 0.48 + 1.2) * 0.08
  const orb3X = QUIZ_WIDTH * 0.48 + Math.cos(timeSec * 0.24 + 4.3) * 300
  const orb3Y = QUIZ_HEIGHT * 0.80 + Math.sin(timeSec * 0.36 + 3.1) * 115
  const orb3 = ctx.createRadialGradient(orb3X, orb3Y, 15, orb3X, orb3Y, 690 * breath3)
  orb3.addColorStop(0, rgbCss(palette.tertiary, 0.26))
  orb3.addColorStop(0.55, rgbCss(palette.tertiary, 0.07))
  orb3.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = orb3
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  // Continuous smoothly gliding geometric grid + subtle perspective floor lines (100% deterministic from timeSec)
  ctx.save()
  const gridStep = 64
  const driftX = ((timeSec * 15) % gridStep + gridStep) % gridStep
  const driftY = ((timeSec * 11) % gridStep + gridStep) % gridStep

  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.042)'
  ctx.beginPath()
  for (let gx = -gridStep + driftX; gx <= QUIZ_WIDTH + gridStep; gx += gridStep) {
    ctx.moveTo(gx, 0)
    ctx.lineTo(gx, QUIZ_HEIGHT)
  }
  for (let gy = -gridStep + driftY; gy <= QUIZ_HEIGHT + gridStep; gy += gridStep) {
    ctx.moveTo(0, gy)
    ctx.lineTo(QUIZ_WIDTH, gy)
  }
  ctx.stroke()

  // Subtle drifting cross-hair accents at alternating grid intersections
  ctx.fillStyle = 'rgba(255, 255, 255, 0.09)'
  for (let gx = -gridStep + driftX; gx <= QUIZ_WIDTH + gridStep; gx += gridStep * 2) {
    for (let gy = -gridStep + driftY; gy <= QUIZ_HEIGHT + gridStep; gy += gridStep * 2) {
      ctx.fillRect(gx - 1.5, gy - 1.5, 3, 3)
    }
  }

  // Subtle radial edge vignette keeping center crisp and luminous
  const vignette = ctx.createRadialGradient(
    QUIZ_WIDTH / 2,
    QUIZ_HEIGHT * 0.48,
    QUIZ_WIDTH * 0.24,
    QUIZ_WIDTH / 2,
    QUIZ_HEIGHT * 0.5,
    QUIZ_HEIGHT * 0.72,
  )
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vignette.addColorStop(1, 'rgba(3, 4, 8, 0.72)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)
  ctx.restore()
}

/**
 * Circular countdown timer paced smoothly across GUESS_DURATION_SEC (4.5s: 4 -> 3 -> 2 -> 1),
 * morphing into a glowing emerald checkmark badge during the 2.8s crystal-clear reveal!
 */
function drawCountdownTimer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  roundTimeSec: number,
  palette: QuizPalette,
): void {
  const radius = 84
  const isReveal = roundTimeSec >= GUESS_DURATION_SEC
  const revealEase = isReveal
    ? cubicBezier022(clamp((roundTimeSec - GUESS_DURATION_SEC) / 0.36, 0, 1))
    : 0

  ctx.save()

  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  const dialGrad = ctx.createRadialGradient(cx, cy - 26, 8, cx, cy, radius)
  dialGrad.addColorStop(0, isReveal ? 'rgba(34, 197, 94, 0.22)' : 'rgba(255, 255, 255, 0.11)')
  dialGrad.addColorStop(1, 'rgba(10, 11, 16, 0.78)')
  ctx.fillStyle = dialGrad
  ctx.fill()

  ctx.beginPath()
  ctx.arc(cx, cy, radius - 5, 0, Math.PI * 2)
  ctx.lineWidth = 7
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
  ctx.stroke()

  if (!isReveal) {
    const remaining = clamp(1 - roundTimeSec / GUESS_DURATION_SEC, 0, 1)
    const startAngle = -Math.PI / 2
    const endAngle = startAngle + Math.PI * 2 * remaining

    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, radius - 5, startAngle, endAngle, false)
    ctx.lineWidth = 8
    ctx.lineCap = 'round'
    ctx.shadowColor = rgbCss(palette.glow, 0.65)
    ctx.shadowBlur = 18
    ctx.strokeStyle = '#FFFFFF'
    ctx.stroke()
    ctx.restore()

    // Evenly paced 4 -> 3 -> 2 -> 1 countdown across 4.5s (1.125s per step)
    const stepLen = GUESS_DURATION_SEC / 4
    const stepIndex = Math.min(3, Math.floor(roundTimeSec / stepLen))
    const digit = 4 - stepIndex
    const fracInStep = (roundTimeSec - stepIndex * stepLen) / stepLen
    const popEase = cubicBezier022(clamp(fracInStep / 0.22, 0, 1))
    const digitScale = lerp(1.15, 1.0, popEase)

    ctx.save()
    ctx.translate(cx, cy + 4)
    ctx.scale(digitScale, digitScale)
    ctx.font = `800 76px ${FONT_STACK}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(String(digit), 0, 0)
    ctx.restore()
  } else {
    ctx.save()
    ctx.beginPath()
    ctx.arc(cx, cy, radius - 5, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * revealEase)
    ctx.lineWidth = 8
    ctx.lineCap = 'round'
    ctx.shadowColor = 'rgba(34, 197, 94, 0.72)'
    ctx.shadowBlur = 22
    ctx.strokeStyle = '#22C55E'
    ctx.stroke()
    ctx.restore()

    const checkScale = lerp(0.55, 1.0, revealEase)
    ctx.save()
    ctx.translate(cx, cy)
    ctx.scale(checkScale, checkScale)
    ctx.globalAlpha = revealEase
    ctx.strokeStyle = '#4ADE80'
    ctx.lineWidth = 10
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'
    ctx.beginPath()
    ctx.moveTo(-26, 2)
    ctx.lineTo(-6, 22)
    ctx.lineTo(30, -20)
    ctx.stroke()
    ctx.restore()
  }

  ctx.restore()
}

/**
 * Compact, sleek, non-jittery 18-bar audio frequency visualizer centered beneath the countdown timer:
 * 18 thin rounded vertical pill bars (6px width, 12px gap -> 312px wide x 54px max height at 1080x1920),
 * symmetric center-weighted, driven by EMA-smoothed AnalyserNode bins.
 */
function drawCompactVisualizer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  centerY: number,
  levels: number[],
  palette: QuizPalette,
  alpha: number,
): void {
  const barCount = 18
  const barW = 6
  const gap = 12
  const maxH = 54
  const minH = 10
  const totalW = barCount * barW + (barCount - 1) * gap
  const startX = cx - totalW / 2

  ctx.save()
  ctx.globalAlpha = clamp(alpha, 0, 1)

  for (let i = 0; i < barCount; i++) {
    const srcIdx = Math.min(
      levels.length - 1,
      Math.floor((i / Math.max(1, barCount - 1)) * Math.max(0, levels.length - 1)),
    )
    const level = clamp(levels[srcIdx] ?? 0.2, 0.1, 1)
    const distFromCenter = Math.abs(i - (barCount - 1) / 2) / ((barCount - 1) / 2)
    const h = lerp(minH, maxH, level)
    const x = startX + i * (barW + gap)
    const y = centerY - h / 2

    const barColor = lerpRgb([255, 255, 255], palette.glow, distFromCenter * 0.45)
    roundedRectPath(ctx, x, y, barW, h, barW / 2)
    ctx.fillStyle = rgbCss(barColor, 0.92 - distFromCenter * 0.2)
    ctx.fill()
  }

  ctx.restore()
}

/**
 * Draws one of the 3 rounded glass track option cards with smooth reveal choreography.
 */
function drawOptionCard(
  ctx: CanvasRenderingContext2D,
  option: QuizOption,
  optionIdx: number,
  isCorrect: boolean,
  coverImg: HTMLImageElement | null,
  artistName: string,
  x: number,
  y: number,
  w: number,
  h: number,
  enterEase: number,
  revealEase: number,
): void {
  const isWrongRevealed = !isCorrect && revealEase > 0.001
  const isCorrectRevealed = isCorrect && revealEase > 0.001

  const cardAlpha = enterEase * (isWrongRevealed ? lerp(1.0, 0.32, revealEase) : 1.0)
  const scale = isCorrectRevealed
    ? lerp(1.0, 1.022, revealEase)
    : isWrongRevealed
      ? lerp(1.0, 0.985, revealEase)
      : 1.0
  const enterOffsetY = (1 - enterEase) * 28

  ctx.save()
  ctx.globalAlpha = clamp(cardAlpha, 0, 1)
  ctx.translate(x + w / 2, y + h / 2 + enterOffsetY)
  ctx.scale(scale, scale)
  ctx.translate(-w / 2, -h / 2)

  const radius = 34

  if (isCorrectRevealed) {
    ctx.save()
    ctx.shadowColor = `rgba(255, 255, 255, ${(0.34 * revealEase).toFixed(3)})`
    ctx.shadowBlur = 34 * revealEase
    ctx.shadowOffsetY = 8

    drawLiquidGlassRect(ctx, 0, 0, w, h, radius)
    roundedRectPath(ctx, 0, 0, w, h, radius)
    ctx.fillStyle = `rgba(255, 255, 255, ${revealEase.toFixed(4)})`
    ctx.fill()
    ctx.restore()
  } else {
    drawLiquidGlassRect(ctx, 0, 0, w, h, radius, {
      fillTop: 'rgba(255, 255, 255, 0.095)',
      fillBottom: 'rgba(255, 255, 255, 0.03)',
      border: 'rgba(255, 255, 255, 0.16)',
    })
  }

  const coverPad = 18
  const coverSize = h - coverPad * 2
  drawCoverImageOrProcedural(
    ctx,
    coverImg,
    option,
    optionIdx,
    coverPad,
    coverPad,
    coverSize,
    22,
    isWrongRevealed ? revealEase : 0,
  )

  if (revealEase > 0.04) {
    const badgeR = 23
    const bx = coverPad + 12
    const by = coverPad + 12
    const popScale = lerp(0.35, 1.0, revealEase)

    ctx.save()
    ctx.translate(bx, by)
    ctx.scale(popScale, popScale)

    ctx.beginPath()
    ctx.arc(0, 0, badgeR + 3, 0, Math.PI * 2)
    ctx.fillStyle = isCorrect ? '#FFFFFF' : 'rgba(12, 12, 16, 0.92)'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(0, 0, badgeR, 0, Math.PI * 2)
    ctx.fillStyle = isCorrect ? '#22C55E' : '#EF4444'
    ctx.fill()

    ctx.strokeStyle = '#FFFFFF'
    ctx.lineWidth = 4.6
    ctx.lineCap = 'round'
    ctx.lineJoin = 'round'

    if (isCorrect) {
      ctx.beginPath()
      ctx.moveTo(-9, 1)
      ctx.lineTo(-2, 8)
      ctx.lineTo(10, -7)
      ctx.stroke()
    } else {
      ctx.beginPath()
      ctx.moveTo(-7, -7)
      ctx.lineTo(7, 7)
      ctx.moveTo(7, -7)
      ctx.lineTo(-7, 7)
      ctx.stroke()
    }
    ctx.restore()
  }

  const textX = coverPad + coverSize + 28
  const textMaxW = w - textX - 36
  ctx.font = `700 37px ${FONT_STACK}`
  const lines = wrapTextLines(ctx, option.title, textMaxW, 2)

  const titleRgb = isCorrectRevealed
    ? lerpRgb([255, 255, 255], [9, 9, 11], revealEase)
    : ([255, 255, 255] as [number, number, number])
  const subRgb = isCorrectRevealed
    ? lerpRgb([180, 184, 196], [82, 82, 91], revealEase)
    : ([172, 176, 188] as [number, number, number])

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'

  if (lines.length === 1) {
    ctx.fillStyle = rgbCss(titleRgb, 0.98)
    ctx.fillText(lines[0], textX, h / 2 - 14)

    ctx.font = `500 24px ${FONT_STACK}`
    ctx.fillStyle = rgbCss(subRgb, 0.85)
    ctx.fillText(artistName || 'АРТИСТ', textX, h / 2 + 27)
  } else {
    ctx.fillStyle = rgbCss(titleRgb, 0.98)
    ctx.fillText(lines[0], textX, h / 2 - 28)
    ctx.fillText(lines[1], textX, h / 2 + 16)

    ctx.font = `500 21px ${FONT_STACK}`
    ctx.fillStyle = rgbCss(subRgb, 0.82)
    ctx.fillText(artistName || 'АРТИСТ', textX, h / 2 + 52)
  }

  ctx.restore()
}

/**
 * Draws the foreground content of a single round (round pill, scenario banner with custom icon,
 * countdown dial, compact 18-bar visualizer, and 3 option cards), with optional slide/fade offset
 * for seamless inter-round crossfade transitions.
 */
function drawRoundLayer(
  ctx: CanvasRenderingContext2D,
  assets: QuizAssetStore,
  config: QuizConfig,
  round: QuizRound,
  roundIdx: number,
  roundLocalSec: number,
  bgPalette: QuizPalette,
  frequencyLevels: number[],
  layerAlpha: number,
  layerOffsetY: number,
): void {
  if (layerAlpha <= 0.005) return

  const cx = QUIZ_WIDTH / 2
  const roundEnter = cubicBezier022(clamp(roundLocalSec / 0.42, 0, 1))
  const revealEase =
    roundLocalSec >= GUESS_DURATION_SEC
      ? cubicBezier022(clamp((roundLocalSec - GUESS_DURATION_SEC) / 0.4, 0, 1))
      : 0

  ctx.save()
  ctx.translate(0, layerOffsetY)

  // 1. Round Badge: "РАУНД X/N • DIFFICULTY"
  ctx.save()
  ctx.globalAlpha = roundEnter * layerAlpha
  const roundLabel = `РАУНД ${roundIdx + 1}/${config.rounds.length}`
  const diffLabel = round.difficulty
  ctx.font = `700 24px ${MONO_STACK}`
  const wRound = ctx.measureText(roundLabel).width
  const wDiff = ctx.measureText(diffLabel).width
  const badgeW = wRound + wDiff + 86
  const badgeH = 52
  const badgeX = cx - badgeW / 2
  const badgeY = 386

  drawLiquidGlassRect(ctx, badgeX, badgeY, badgeW, badgeH, badgeH / 2, {
    fillTop: 'rgba(255, 255, 255, 0.10)',
    fillBottom: 'rgba(255, 255, 255, 0.03)',
    border: 'rgba(255, 255, 255, 0.16)',
  })

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.90)'
  ctx.fillText(roundLabel, badgeX + 26, badgeY + badgeH / 2 + 1)

  const dotX = badgeX + 26 + wRound + 18
  ctx.beginPath()
  ctx.arc(dotX, badgeY + badgeH / 2, 5, 0, Math.PI * 2)
  ctx.fillStyle = getDifficultyColor(diffLabel)
  ctx.fill()

  ctx.fillStyle = getDifficultyColor(diffLabel)
  ctx.fillText(diffLabel, dotX + 16, badgeY + badgeH / 2 + 1)
  ctx.restore()

  // 2. Scenario Glass Banner with Crisp Custom Vector Icon
  const scenarioMeta = getScenarioMeta(round.scenarioId)
  ctx.save()
  ctx.globalAlpha = roundEnter * layerAlpha
  const scenW = 790
  const scenH = 128
  const scenX = cx - scenW / 2
  const scenY = 468 + (1 - roundEnter) * 18

  drawLiquidGlassRect(ctx, scenX, scenY, scenW, scenH, 32, {
    fillTop: 'rgba(255, 255, 255, 0.12)',
    fillBottom: 'rgba(255, 255, 255, 0.04)',
    border: 'rgba(255, 255, 255, 0.20)',
  })

  const iconBox = 84
  drawLiquidGlassRect(ctx, scenX + 22, scenY + 22, iconBox, iconBox, 22, {
    fillTop: rgbCss(bgPalette.primary, 0.30),
    fillBottom: rgbCss(bgPalette.secondary, 0.16),
    border: 'rgba(255, 255, 255, 0.24)',
  })
  drawScenarioIcon(ctx, round.scenarioId, scenX + 22 + iconBox / 2, scenY + 22 + iconBox / 2, 46)

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `800 38px ${FONT_STACK}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(scenarioMeta.title, scenX + 128, scenY + 46)

  ctx.font = `500 26px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.64)'
  ctx.fillText(scenarioMeta.subtitle, scenX + 128, scenY + 88)
  ctx.restore()

  // 3. Circular Countdown Timer (4 -> 3 -> 2 -> 1 across 4.5s)
  ctx.save()
  ctx.globalAlpha = roundEnter * layerAlpha
  drawCountdownTimer(ctx, cx, 728, roundLocalSec, bgPalette)
  ctx.restore()

  // 4. Compact Smooth 18-Bar Visualizer (312px x 54px centered beneath timer)
  const eqAlpha = roundEnter * layerAlpha * lerp(0.95, 0.68, revealEase)
  drawCompactVisualizer(ctx, cx, 896, frequencyLevels, bgPalette, eqAlpha)

  // 5. Three Track Option Cards
  const cardW = 900
  const cardH = 162
  const cardGap = 24
  const cardStartX = cx - cardW / 2
  const cardStartY = 1004

  round.options.forEach((opt, idx) => {
    const staggerDelay = idx * 0.065
    const cardEnter = cubicBezier022(clamp((roundLocalSec - staggerDelay) / 0.38, 0, 1)) * layerAlpha
    const coverUrl = opt.coverUrl || round.roundCoverUrl || null
    const coverImg = assets.getImage(coverUrl)

    drawOptionCard(
      ctx,
      opt,
      idx,
      idx === round.correctIndex,
      coverImg,
      config.artistName || 'АРТИСТ',
      cardStartX,
      cardStartY + idx * (cardH + cardGap),
      cardW,
      cardH,
      cardEnter,
      revealEase,
    )
  })

  ctx.restore()
}

/**
 * Outro End Card (3.0s):
 * Crisp white 8-point starburst, bold "Сколько из N?", subtext "кого делаем дальше?",
 * and prominent white rounded pill badge displaying configurable @handle.
 */
function drawOutroEndCard(
  ctx: CanvasRenderingContext2D,
  outroTimeSec: number,
  roundsCount: number,
  handle: string,
  palette: QuizPalette,
): void {
  const enterEase = cubicBezier022(clamp(outroTimeSec / 0.58, 0, 1))
  const badgeEase = cubicBezier022(clamp((outroTimeSec - 0.24) / 0.58, 0, 1))

  ctx.save()
  ctx.globalAlpha = enterEase

  const cx = QUIZ_WIDTH / 2

  const halo = ctx.createRadialGradient(cx, 740, 10, cx, 740, 380)
  halo.addColorStop(0, rgbCss(palette.glow, 0.24))
  halo.addColorStop(0.5, 'rgba(255, 255, 255, 0.05)')
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 320, QUIZ_WIDTH, 860)

  ctx.save()
  const starScale = lerp(0.5, 1.0, enterEase)
  const starRot = outroTimeSec * 0.22
  ctx.translate(cx, 720)
  ctx.rotate(starRot)
  ctx.scale(starScale, starScale)
  ctx.shadowColor = 'rgba(255, 255, 255, 0.45)'
  ctx.shadowBlur = 32
  ctx.fillStyle = '#FFFFFF'

  const spikes = 8
  const outerR = 76
  const innerR = 20
  ctx.beginPath()
  for (let i = 0; i < spikes * 2; i++) {
    const r = i % 2 === 0 ? (i % 4 === 0 ? outerR : outerR * 0.68) : innerR
    const angle = (i * Math.PI) / spikes - Math.PI / 2
    const px = Math.cos(angle) * r
    const py = Math.sin(angle) * r
    if (i === 0) ctx.moveTo(px, py)
    else ctx.lineTo(px, py)
  }
  ctx.closePath()
  ctx.fill()
  ctx.restore()

  const headlineY = 910 + (1 - enterEase) * 28
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `800 84px ${FONT_STACK}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(`Сколько из ${roundsCount}?`, cx, headlineY)

  ctx.font = `500 38px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.fillText('кого делаем дальше?', cx, headlineY + 92)

  const safeHandle = (handle || '@obhodpay').trim()
  ctx.save()
  ctx.globalAlpha = badgeEase
  const badgeY = headlineY + 205 + (1 - badgeEase) * 26
  ctx.font = `800 40px ${FONT_STACK}`
  const textW = ctx.measureText(safeHandle).width
  const iconSize = 44
  const pillW = Math.min(QUIZ_WIDTH - 140, textW + iconSize + 96)
  const pillH = 98
  const pillX = cx - pillW / 2

  ctx.save()
  ctx.shadowColor = 'rgba(255, 255, 255, 0.28)'
  ctx.shadowBlur = 38
  ctx.shadowOffsetY = 12
  roundedRectPath(ctx, pillX, badgeY, pillW, pillH, pillH / 2)
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()
  ctx.restore()

  const contentTotalW = iconSize + 18 + textW
  const contentStartX = cx - contentTotalW / 2
  drawTelegramIcon(ctx, contentStartX + iconSize / 2, badgeY + pillH / 2, iconSize, 'dark')

  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `800 40px ${FONT_STACK}`
  ctx.fillStyle = '#09090B'
  ctx.fillText(safeHandle, contentStartX + iconSize + 18, badgeY + pillH / 2 + 2)

  ctx.restore()

  ctx.font = `600 22px ${MONO_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.30)'
  ctx.textAlign = 'center'
  ctx.fillText('OBHOD SPACE • MUSIC QUIZ STUDIO', cx, QUIZ_HEIGHT - 132)

  ctx.restore()
}

/**
 * Pure 1080x1920 frame renderer shared 1:1 between live preview canvas and MP4 export encoder.
 */
export function renderQuizFrame(
  ctx: CanvasRenderingContext2D,
  assets: QuizAssetStore,
  state: QuizRenderState,
): void {
  const { config, timeSec, frequencyLevels, singleRoundIndex } = state
  const rounds = config.rounds
  if (!rounds.length) return

  const isSingleRound =
    typeof singleRoundIndex === 'number' && singleRoundIndex >= 0 && singleRoundIndex < rounds.length
  const timeline = resolveQuizTimeline(timeSec, rounds.length, singleRoundIndex)

  // Compute smooth 700ms cubic-bezier cover-color palette crossfade across transitions & outro
  const CROSSFADE_SEC = 0.7
  let bgPalette: QuizPalette
  let activeCoverImg: HTMLImageElement | null = null
  let coverWashAlpha = 1

  if (timeline.kind === 'outro') {
    const lastIdx = rounds.length - 1
    const lastPalette = assets.getRoundPalette(rounds[lastIdx], lastIdx)
    const outroTarget: QuizPalette = {
      primary: lerpRgb(lastPalette.primary, [110, 114, 140], 0.48),
      secondary: lerpRgb(lastPalette.secondary, [44, 48, 66], 0.55),
      tertiary: lastPalette.tertiary,
      glow: lastPalette.glow,
      deepBg: [6, 7, 11],
    }
    const crossT = cubicBezier022(clamp(timeline.outroLocalSec / CROSSFADE_SEC, 0, 1))
    bgPalette = lerpPalette(lastPalette, outroTarget, crossT)
    activeCoverImg = assets.getImage(assets.getRoundCoverUrl(rounds[lastIdx]))
    coverWashAlpha = Math.max(0, 1 - timeline.outroLocalSec / 0.45)
  } else if (timeline.kind === 'transition') {
    const fromPal = assets.getRoundPalette(rounds[timeline.fromRoundIndex], timeline.fromRoundIndex)
    const toPal = assets.getRoundPalette(rounds[timeline.toRoundIndex], timeline.toRoundIndex)
    const elapsedInFade = timeline.transitionProgress * TRANSITION_DURATION_SEC
    const crossT = cubicBezier022(clamp(elapsedInFade / CROSSFADE_SEC, 0, 1))
    bgPalette = lerpPalette(fromPal, toPal, crossT)
    activeCoverImg = assets.getImage(
      assets.getRoundCoverUrl(
        rounds[timeline.transitionProgress > 0.5 ? timeline.toRoundIndex : timeline.fromRoundIndex],
      ),
    )
    coverWashAlpha = 0.85
  } else {
    const currPal = assets.getRoundPalette(rounds[timeline.roundIndex], timeline.roundIndex)
    if (!isSingleRound && timeline.roundIndex > 0) {
      const elapsedSincePrevEnd = TRANSITION_DURATION_SEC + timeline.roundLocalSec
      if (elapsedSincePrevEnd < CROSSFADE_SEC) {
        const prevPal = assets.getRoundPalette(
          rounds[timeline.roundIndex - 1],
          timeline.roundIndex - 1,
        )
        const crossT = cubicBezier022(clamp(elapsedSincePrevEnd / CROSSFADE_SEC, 0, 1))
        bgPalette = lerpPalette(prevPal, currPal, crossT)
      } else {
        bgPalette = currPal
      }
    } else {
      bgPalette = currPal
    }
    activeCoverImg = assets.getImage(assets.getRoundCoverUrl(rounds[timeline.roundIndex]))
  }

  ctx.save()
  ctx.imageSmoothingEnabled = true
  ctx.imageSmoothingQuality = 'high'
  ctx.clearRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  // 1. Rich Animated Cover-Synced Background (orbiting 3-color glow orbs + drifting grid + vignette)
  drawAmbientBackground(ctx, bgPalette, timeSec, activeCoverImg, coverWashAlpha)

  // 2. Two-Step Animated Top Watermark Pill
  const watermarkFade =
    timeline.kind === 'outro' ? clamp(1 - timeline.outroLocalSec / 0.35, 0, 1) : 1
  const watermarkClock =
    isSingleRound && timeline.kind === 'round' ? timeline.roundLocalSec : timeSec
  drawTopWatermarkPill(ctx, watermarkClock, config.telegramHandle, watermarkFade)

  if (timeline.kind === 'outro') {
    drawOutroEndCard(ctx, timeline.outroLocalSec, rounds.length, config.telegramHandle, bgPalette)
    drawCanvasTelegramPush(ctx, state.telegramPush, timeSec)
    ctx.restore()
    return
  }

  // 3. Persistent Header Block (Top Title, Artist Name, Subtitle)
  const cx = QUIZ_WIDTH / 2
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  ctx.font = `800 50px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.90)'
  ctx.fillText((config.topTitle || 'УГАДАЙ ТРЕК').toUpperCase(), cx, 198)

  ctx.font = `900 76px ${FONT_STACK}`
  const artistGrad = ctx.createLinearGradient(cx - 260, 232, cx + 260, 310)
  artistGrad.addColorStop(0, '#FFFFFF')
  artistGrad.addColorStop(0.55, '#F4F4F5')
  artistGrad.addColorStop(1, rgbCss(lerpRgb([255, 255, 255], bgPalette.glow, 0.32)))
  ctx.fillStyle = artistGrad
  ctx.fillText((config.artistName || 'АРТИСТ').toUpperCase(), cx, 274)

  ctx.font = `500 31px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.fillText(config.subtitle || 'если его слышно...', cx, 336)
  ctx.restore()

  // 4. Round Layer or Smooth 0.45s Inter-Round Slide/Fade Crossfade
  if (timeline.kind === 'transition') {
    const p = cubicBezier022(timeline.transitionProgress)
    // Outgoing round glides softly upward & fades out in first half
    const outAlpha = clamp(1 - p * 1.45, 0, 1)
    const outOffsetY = -p * 42
    drawRoundLayer(
      ctx,
      assets,
      config,
      rounds[timeline.fromRoundIndex],
      timeline.fromRoundIndex,
      ROUND_DURATION_SEC,
      bgPalette,
      frequencyLevels,
      outAlpha,
      outOffsetY,
    )

    // Incoming round glides smoothly up into place & fades in during second half
    const inAlpha = clamp((p - 0.25) / 0.75, 0, 1)
    const inOffsetY = (1 - inAlpha) * 38
    drawRoundLayer(
      ctx,
      assets,
      config,
      rounds[timeline.toRoundIndex],
      timeline.toRoundIndex,
      0.06,
      bgPalette,
      frequencyLevels,
      inAlpha,
      inOffsetY,
    )
  } else {
    drawRoundLayer(
      ctx,
      assets,
      config,
      rounds[timeline.roundIndex],
      timeline.roundIndex,
      timeline.roundLocalSec,
      bgPalette,
      frequencyLevels,
      1,
      0,
    )
  }

  drawCanvasTelegramPush(ctx, state.telegramPush, timeSec)
  ctx.restore()
}
