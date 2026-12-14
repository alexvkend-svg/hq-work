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
  OUTRO_SEC,
  QUIZ_HEIGHT,
  QUIZ_WIDTH,
  QuizConfig,
  QuizDifficulty,
  QuizOption,
  QuizRound,
  QuizScenarioId,
  ROUND_GUESS_SEC,
  ROUND_TOTAL_SEC,
} from './quizTypes'

const FONT_STACK = "'Inter', -apple-system, BlinkMacSystemFont, 'SF Pro Display', system-ui, sans-serif"
const MONO_STACK = "'JetBrains Mono', ui-monospace, SFMono-Regular, monospace"

export interface QuizRenderState {
  config: QuizConfig
  /** Current playback position in seconds (0 .. totalDurationSec) */
  timeSec: number
  /** Frequency bar levels [0..1], length ~21 */
  frequencyLevels: number[]
  /** When previewing a single round, pass its index; otherwise null for full quiz */
  singleRoundIndex?: number | null
}

/**
 * Shared image + extracted palette cache so both live preview and offscreen video export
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
    // Derive subtle accent tint from correct option's fallback color blended with preset fallback
    const base = getFallbackPalette(roundIdx)
    const accentHex = round.options[round.correctIndex]?.accentHex
    if (!accentHex) return base
    const accent = hexToRgb(accentHex)
    return {
      primary: lerpRgb(base.primary, accent, 0.55),
      secondary: base.secondary,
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
    fillBottom?: string
    border?: string
    topHighlight?: string
  },
): void {
  const grad = ctx.createLinearGradient(x, y, x, y + h)
  grad.addColorStop(0, opts?.fillTop ?? 'rgba(255, 255, 255, 0.11)')
  grad.addColorStop(0.55, 'rgba(255, 255, 255, 0.045)')
  grad.addColorStop(1, opts?.fillBottom ?? 'rgba(255, 255, 255, 0.025)')

  roundedRectPath(ctx, x, y, w, h, r)
  ctx.fillStyle = grad
  ctx.fill()

  ctx.lineWidth = 1.6
  ctx.strokeStyle = opts?.border ?? 'rgba(255, 255, 255, 0.17)'
  ctx.stroke()

  // Apple Liquid Glass top inner specular line
  ctx.save()
  roundedRectPath(ctx, x + 1, y + 1, w - 2, h - 2, Math.max(2, r - 1))
  ctx.clip()
  const topSheen = ctx.createLinearGradient(x, y, x, y + Math.min(48, h * 0.45))
  topSheen.addColorStop(0, opts?.topHighlight ?? 'rgba(255, 255, 255, 0.18)')
  topSheen.addColorStop(1, 'rgba(255, 255, 255, 0)')
  ctx.fillStyle = topSheen
  ctx.fillRect(x, y, w, Math.min(48, h * 0.45))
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

  // Circle container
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

  // Paper plane vector inside circle
  const s = r * 0.58
  ctx.translate(cx - s * 0.08, cy + s * 0.04)
  ctx.beginPath()
  ctx.moveTo(s * 0.92, -s * 0.72) // nose tip
  ctx.lineTo(-s * 0.92, -s * 0.06) // left wing
  ctx.lineTo(-s * 0.24, s * 0.24) // fold inner
  ctx.lineTo(s * 0.46, -s * 0.34) // crease highlight
  ctx.lineTo(-s * 0.06, s * 0.36) // lower fold
  ctx.lineTo(s * 0.52, s * 0.78) // right tail
  ctx.closePath()
  ctx.fillStyle = '#FFFFFF'
  ctx.fill()

  ctx.restore()
}

/**
 * Draws crisp monochrome vector scenario icon inside the scenario banner.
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
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.94)'
  ctx.fillStyle = 'rgba(255, 255, 255, 0.94)'
  ctx.lineWidth = 3.2
  ctx.lineCap = 'round'
  ctx.lineJoin = 'round'

  const u = size * 0.44

  switch (scenarioId) {
    case 'car': {
      // Sleek minimal car silhouette
      ctx.beginPath()
      ctx.moveTo(-u * 0.95, u * 0.15)
      ctx.lineTo(-u * 0.75, -u * 0.32)
      ctx.lineTo(-u * 0.45, -u * 0.68)
      ctx.lineTo(u * 0.45, -u * 0.68)
      ctx.lineTo(u * 0.75, -u * 0.32)
      ctx.lineTo(u * 0.95, u * 0.15)
      ctx.lineTo(u * 0.95, u * 0.5)
      ctx.lineTo(-u * 0.95, u * 0.5)
      ctx.closePath()
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(-u * 0.52, u * 0.54, u * 0.22, 0, Math.PI * 2)
      ctx.arc(u * 0.52, u * 0.54, u * 0.22, 0, Math.PI * 2)
      ctx.fill()
      break
    }
    case 'metro': {
      // Over-ear headphones icon
      ctx.beginPath()
      ctx.arc(0, 0, u * 0.78, Math.PI, 0, false)
      ctx.stroke()
      roundedRectPath(ctx, -u * 0.94, -u * 0.05, u * 0.36, u * 0.72, 6)
      ctx.fill()
      roundedRectPath(ctx, u * 0.58, -u * 0.05, u * 0.36, u * 0.72, 6)
      ctx.fill()
      break
    }
    case 'wall': {
      // Architectural brick wall + muffled wave
      roundedRectPath(ctx, -u * 0.88, -u * 0.66, u * 1.76, u * 1.32, 6)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-u * 0.88, -u * 0.22)
      ctx.lineTo(u * 0.88, -u * 0.22)
      ctx.moveTo(-u * 0.88, u * 0.22)
      ctx.lineTo(u * 0.88, u * 0.22)
      ctx.moveTo(0, -u * 0.66)
      ctx.lineTo(0, -u * 0.22)
      ctx.moveTo(-u * 0.42, -u * 0.22)
      ctx.lineTo(-u * 0.42, u * 0.22)
      ctx.moveTo(u * 0.42, -u * 0.22)
      ctx.lineTo(u * 0.42, u * 0.22)
      ctx.moveTo(0, u * 0.22)
      ctx.lineTo(0, u * 0.66)
      ctx.stroke()
      break
    }
    case 'phone': {
      // Minimal smartphone icon
      roundedRectPath(ctx, -u * 0.52, -u * 0.9, u * 1.04, u * 1.8, 10)
      ctx.stroke()
      ctx.beginPath()
      ctx.moveTo(-u * 0.16, -u * 0.68)
      ctx.lineTo(u * 0.16, -u * 0.68)
      ctx.moveTo(-u * 0.18, u * 0.68)
      ctx.lineTo(u * 0.18, u * 0.68)
      ctx.stroke()
      break
    }
    case 'mall': {
      // Ceiling PA speaker with spatial sound waves
      ctx.beginPath()
      ctx.moveTo(-u * 0.78, -u * 0.26)
      ctx.lineTo(-u * 0.36, -u * 0.26)
      ctx.lineTo(u * 0.12, -u * 0.66)
      ctx.lineTo(u * 0.12, u * 0.66)
      ctx.lineTo(-u * 0.36, u * 0.26)
      ctx.lineTo(-u * 0.78, u * 0.26)
      ctx.closePath()
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(u * 0.2, 0, u * 0.38, -0.75, 0.75)
      ctx.stroke()
      ctx.beginPath()
      ctx.arc(u * 0.2, 0, u * 0.68, -0.85, 0.85)
      ctx.stroke()
      break
    }
    case 'clean':
    default: {
      // Crisp 4-point sparkle + studio wave
      ctx.beginPath()
      ctx.moveTo(0, -u * 0.88)
      ctx.quadraticCurveTo(u * 0.14, -u * 0.14, u * 0.88, 0)
      ctx.quadraticCurveTo(u * 0.14, u * 0.14, 0, u * 0.88)
      ctx.quadraticCurveTo(-u * 0.14, u * 0.14, -u * 0.88, 0)
      ctx.quadraticCurveTo(-u * 0.14, -u * 0.14, 0, -u * 0.88)
      ctx.closePath()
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
    // Object-fit: cover crop
    const srcW = img.naturalWidth
    const srcH = img.naturalHeight
    const scale = Math.max(size / srcW, size / srcH)
    const drawW = srcW * scale
    const drawH = srcH * scale
    const dx = x + (size - drawW) / 2
    const dy = y + (size - drawH) / 2
    ctx.drawImage(img, dx, dy, drawW, drawH)
  } else {
    // Procedural sleek album cover artwork so default preview looks premium immediately
    const baseRgb = hexToRgb(option.accentHex || '#8B5CF6')
    const grad = ctx.createLinearGradient(x, y, x + size, y + size)
    grad.addColorStop(0, rgbCss(baseRgb, 0.92))
    grad.addColorStop(0.58, rgbCss([baseRgb[0] * 0.35, baseRgb[1] * 0.32, baseRgb[2] * 0.45], 1))
    grad.addColorStop(1, '#09090D')
    ctx.fillStyle = grad
    ctx.fillRect(x, y, size, size)

    // Subtle vinyl ring accent
    ctx.beginPath()
    ctx.arc(x + size * 0.68, y + size * 0.68, size * 0.48, 0, Math.PI * 2)
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)'
    ctx.fill()

    ctx.beginPath()
    ctx.arc(x + size * 0.68, y + size * 0.68, size * 0.22, 0, Math.PI * 2)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)'
    ctx.lineWidth = 2
    ctx.stroke()

    // Crisp minimal option index watermark
    ctx.fillStyle = 'rgba(255, 255, 255, 0.88)'
    ctx.font = `700 ${Math.round(size * 0.27)}px ${MONO_STACK}`
    ctx.textAlign = 'left'
    ctx.textBaseline = 'top'
    ctx.fillText(`0${index + 1}`, x + 14, y + 12)
  }

  // Subtle inner glass edge
  if (dimmedAmount > 0.01) {
    // Desaturate / darken wrong card covers smoothly
    ctx.fillStyle = `rgba(9, 9, 12, ${(dimmedAmount * 0.58).toFixed(3)})`
    ctx.fillRect(x, y, size, size)
  }

  ctx.restore()

  // Crisp subtle border around cover square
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
          // Fit remainder onto last line with ellipsis if needed
          let rest = words.slice(i).join(' ')
          while (rest.length > 1 && ctx.measureText(`${rest}…`).width > maxWidth) {
            rest = rest.slice(0, -1)
          }
          lines.push(ctx.measureText(words.slice(i).join(' ')).width <= maxWidth ? words.slice(i).join(' ') : `${rest}…`)
          return lines
        }
        current = words[i]
      } else {
        // Single very long word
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
 * Draws the two-step animated Apple Liquid Glass top watermark pill (`y = 64px` in 1080x1920).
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

  // Measure base & expanded widths accurately so morph has zero jitter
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

  // Subtle ambient shadow behind pill
  ctx.save()
  ctx.shadowColor = 'rgba(0, 0, 0, 0.45)'
  ctx.shadowBlur = 26
  ctx.shadowOffsetY = 10
  drawLiquidGlassRect(ctx, pillX, y, pillW, pillH, pillH / 2, {
    fillTop: 'rgba(22, 23, 30, 0.84)',
    fillBottom: 'rgba(12, 13, 18, 0.78)',
    border: 'rgba(255, 255, 255, 0.22)',
    topHighlight: 'rgba(255, 255, 255, 0.16)',
  })
  ctx.restore()

  // Clip content inside pill so expansion reveals smoothly with zero overflow
  ctx.save()
  roundedRectPath(ctx, pillX + 2, y + 2, pillW - 4, pillH - 4, pillH / 2 - 2)
  ctx.clip()

  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'

  // Part 1 text anchored cleanly inside the smoothly gliding left edge
  let cursorX = pillX + m.padX
  ctx.font = `500 ${fontSize}px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.72)'
  ctx.fillText(part1Prefix, cursorX, centerY + 1)
  cursorX += m.wPrefix

  ctx.font = `700 ${fontSize}px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.98)'
  ctx.fillText(part1Brand, cursorX, centerY + 1)
  cursorX += m.wBrand

  // Part 2 reveals continuously with eased alpha + slight slide-in
  if (expandEase > 0.02) {
    const part2Alpha = clamp((expandEase - 0.12) / 0.88, 0, 1)
    const slideOffset = (1 - expandEase) * 16
    ctx.save()
    ctx.globalAlpha = slideEase * globalFade * part2Alpha

    // Crisp vertical divider "|"
    const divX = cursorX + m.dividerGap + slideOffset
    ctx.fillStyle = 'rgba(255, 255, 255, 0.26)'
    ctx.fillRect(divX, centerY - 12, 2, 24)

    // "Подробнее"
    const moreX = divX + 2 + m.dividerGap
    ctx.font = `500 ${fontSize}px ${FONT_STACK}`
    ctx.fillStyle = 'rgba(255, 255, 255, 0.68)'
    ctx.fillText(part2Label, moreX, centerY + 1)

    // Crisp Telegram paper-plane icon
    const iconCenterX = moreX + m.wMore + 14 + m.iconSize / 2
    drawTelegramIcon(ctx, iconCenterX, centerY, m.iconSize, 'glass')

    // Handle (@obhodpay)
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
 * Draws the ambient cover-driven background: deep base tint + breathing radial glow orbs + subtle geometric grid.
 */
function drawAmbientBackground(
  ctx: CanvasRenderingContext2D,
  palette: QuizPalette,
  timeSec: number,
  activeCoverImg: HTMLImageElement | null,
  coverWashAlpha: number,
): void {
  // Deep tinted obsidian canvas
  const bgGrad = ctx.createLinearGradient(0, 0, 0, QUIZ_HEIGHT)
  bgGrad.addColorStop(0, rgbCss(palette.deepBg, 1))
  bgGrad.addColorStop(0.55, '#07070A')
  bgGrad.addColorStop(1, '#050507')
  ctx.fillStyle = bgGrad
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  // Very subtle blurred cover ambient wash at top half when cover art exists
  if (activeCoverImg && activeCoverImg.complete && activeCoverImg.naturalWidth > 0 && coverWashAlpha > 0.01) {
    ctx.save()
    ctx.globalAlpha = 0.11 * coverWashAlpha
    const scale = Math.max(QUIZ_WIDTH / activeCoverImg.naturalWidth, 980 / activeCoverImg.naturalHeight)
    const dw = activeCoverImg.naturalWidth * scale
    const dh = activeCoverImg.naturalHeight * scale
    ctx.drawImage(activeCoverImg, (QUIZ_WIDTH - dw) / 2, -60, dw, dh)

    // Soft fade down into obsidian
    const fade = ctx.createLinearGradient(0, 120, 0, 1080)
    fade.addColorStop(0, 'rgba(7, 7, 10, 0.35)')
    fade.addColorStop(0.65, 'rgba(7, 7, 10, 0.92)')
    fade.addColorStop(1, 'rgba(7, 7, 10, 1)')
    ctx.globalAlpha = 1
    ctx.fillStyle = fade
    ctx.fillRect(0, 0, QUIZ_WIDTH, 1120)
    ctx.restore()
  }

  // Slow breathing radial glow orbs driven by cover palette
  const drift1X = QUIZ_WIDTH * (0.22 + Math.sin(timeSec * 0.45) * 0.08)
  const drift1Y = QUIZ_HEIGHT * (0.18 + Math.cos(timeSec * 0.35) * 0.04)
  const orb1 = ctx.createRadialGradient(drift1X, drift1Y, 20, drift1X, drift1Y, 720)
  orb1.addColorStop(0, rgbCss(palette.primary, 0.36))
  orb1.addColorStop(0.5, rgbCss(palette.primary, 0.11))
  orb1.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = orb1
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  const drift2X = QUIZ_WIDTH * (0.82 + Math.cos(timeSec * 0.38) * 0.07)
  const drift2Y = QUIZ_HEIGHT * (0.48 + Math.sin(timeSec * 0.42) * 0.05)
  const orb2 = ctx.createRadialGradient(drift2X, drift2Y, 20, drift2X, drift2Y, 680)
  orb2.addColorStop(0, rgbCss(palette.secondary, 0.28))
  orb2.addColorStop(0.55, rgbCss(palette.secondary, 0.08))
  orb2.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = orb2
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  const drift3X = QUIZ_WIDTH * (0.5 + Math.sin(timeSec * 0.28) * 0.09)
  const drift3Y = QUIZ_HEIGHT * 0.82
  const orb3 = ctx.createRadialGradient(drift3X, drift3Y, 10, drift3X, drift3Y, 620)
  orb3.addColorStop(0, rgbCss(palette.glow, 0.16))
  orb3.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = orb3
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  // Subtle geometric grid texture masked softly toward edges
  ctx.save()
  const gridStep = 60
  ctx.lineWidth = 1
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.038)'
  ctx.beginPath()
  for (let gx = 0; gx <= QUIZ_WIDTH; gx += gridStep) {
    ctx.moveTo(gx, 0)
    ctx.lineTo(gx, QUIZ_HEIGHT)
  }
  for (let gy = 0; gy <= QUIZ_HEIGHT; gy += gridStep) {
    ctx.moveTo(0, gy)
    ctx.lineTo(QUIZ_WIDTH, gy)
  }
  ctx.stroke()

  // Subtle edge vignette so focus stays locked on centered safe zone
  const vignette = ctx.createRadialGradient(
    QUIZ_WIDTH / 2,
    QUIZ_HEIGHT * 0.48,
    QUIZ_WIDTH * 0.25,
    QUIZ_WIDTH / 2,
    QUIZ_HEIGHT * 0.5,
    QUIZ_HEIGHT * 0.72,
  )
  vignette.addColorStop(0, 'rgba(0, 0, 0, 0)')
  vignette.addColorStop(1, 'rgba(3, 3, 5, 0.68)')
  ctx.fillStyle = vignette
  ctx.fillRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)
  ctx.restore()
}

/**
 * Draws the circular countdown timer (3 -> 2 -> 1) during Guessing,
 * smoothly morphing into a glowing emerald checkmark badge during Reveal.
 */
function drawCountdownTimer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  roundTimeSec: number,
  palette: QuizPalette,
): void {
  const radius = 84
  const isReveal = roundTimeSec >= ROUND_GUESS_SEC
  const revealEase = isReveal ? cubicBezier022(clamp((roundTimeSec - ROUND_GUESS_SEC) / 0.38, 0, 1)) : 0

  ctx.save()

  // Dark glass dial base
  ctx.beginPath()
  ctx.arc(cx, cy, radius, 0, Math.PI * 2)
  const dialGrad = ctx.createRadialGradient(cx, cy - 26, 8, cx, cy, radius)
  dialGrad.addColorStop(0, isReveal ? 'rgba(34, 197, 94, 0.20)' : 'rgba(255, 255, 255, 0.11)')
  dialGrad.addColorStop(1, 'rgba(12, 13, 18, 0.78)')
  ctx.fillStyle = dialGrad
  ctx.fill()

  // Track ring
  ctx.beginPath()
  ctx.arc(cx, cy, radius - 5, 0, Math.PI * 2)
  ctx.lineWidth = 7
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)'
  ctx.stroke()

  if (!isReveal) {
    // Remaining fraction 1 -> 0 over 3.0s
    const remaining = clamp(1 - roundTimeSec / ROUND_GUESS_SEC, 0, 1)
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

    // Crisp digit 3 -> 2 -> 1 with smooth second-tick pop
    const secLeft = Math.max(1, Math.min(3, Math.ceil(ROUND_GUESS_SEC - roundTimeSec)))
    const fracInSec = roundTimeSec - Math.floor(roundTimeSec)
    const popEase = cubicBezier022(clamp(fracInSec / 0.24, 0, 1))
    const digitScale = lerp(1.16, 1.0, popEase)

    ctx.save()
    ctx.translate(cx, cy + 4)
    ctx.scale(digitScale, digitScale)
    ctx.font = `800 76px ${FONT_STACK}`
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'
    ctx.fillStyle = '#FFFFFF'
    ctx.fillText(String(secLeft), 0, 0)
    ctx.restore()
  } else {
    // Emerald reveal ring + checkmark pop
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
 * Draws the live frequency dot-equalizer bar (21 columns x up to 6 glowing dots).
 */
function drawDotEqualizer(
  ctx: CanvasRenderingContext2D,
  cx: number,
  centerY: number,
  levels: number[],
  palette: QuizPalette,
  alpha: number,
): void {
  const cols = levels.length
  const maxDots = 6
  const dotR = 5.4
  const colGap = 28
  const rowGap = 15
  const totalW = (cols - 1) * colGap
  const startX = cx - totalW / 2

  ctx.save()
  ctx.globalAlpha = alpha

  for (let c = 0; c < cols; c++) {
    const level = clamp(levels[c] ?? 0.2, 0.08, 1)
    const activeDots = Math.max(1, Math.round(level * maxDots))
    const x = startX + c * colGap

    for (let d = 0; d < maxDots; d++) {
      // Vertically symmetric pulse around centerY
      const halfSpread = ((maxDots - 1) / 2) * rowGap
      const y = centerY + halfSpread - d * rowGap
      const isLit = d < activeDots

      ctx.beginPath()
      ctx.arc(x, y, dotR, 0, Math.PI * 2)

      if (isLit) {
        const ratio = d / (maxDots - 1)
        const dotColor = lerpRgb([255, 255, 255], palette.glow, ratio * 0.55)
        ctx.fillStyle = rgbCss(dotColor, 0.92)
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.10)'
      }
      ctx.fill()
    }
  }

  ctx.restore()
}

/**
 * Draws one of the 3 rounded glass track option cards with smooth reveal choreography:
 * - Correct card illuminates crisp #FFFFFF with dark bold text & green checkmark circle (✓) top-left of cover.
 * - Wrong cards smoothly dim (opacity -> 0.32) with desaturated cover & red cross badge (✕) top-left of cover.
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

  // Card background: smooth morph from dark Liquid Glass -> solid crisp #FFFFFF for correct card
  if (isCorrectRevealed) {
    ctx.save()
    ctx.shadowColor = `rgba(255, 255, 255, ${(0.34 * revealEase).toFixed(3)})`
    ctx.shadowBlur = 34 * revealEase
    ctx.shadowOffsetY = 8

    // Draw dark glass underneath, then fade solid #FFFFFF smoothly on top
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

  // Left square cover art
  const coverPad = 18
  const coverSize = h - coverPad * 2 // 126px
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

  // Top-left status badge on cover corner during reveal (green ✓ or red ✕)
  if (revealEase > 0.04) {
    const badgeR = 23
    const bx = coverPad + 12
    const by = coverPad + 12
    const popScale = lerp(0.35, 1.0, revealEase)

    ctx.save()
    ctx.translate(bx, by)
    ctx.scale(popScale, popScale)

    // Crisp outer ring so badge stands out cleanly against any cover art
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
      // Crisp checkmark ✓
      ctx.beginPath()
      ctx.moveTo(-9, 1)
      ctx.lineTo(-2, 8)
      ctx.lineTo(10, -7)
      ctx.stroke()
    } else {
      // Crisp cross ✕
      ctx.beginPath()
      ctx.moveTo(-7, -7)
      ctx.lineTo(7, 7)
      ctx.moveTo(7, -7)
      ctx.lineTo(-7, 7)
      ctx.stroke()
    }
    ctx.restore()
  }

  // Right track title + artist sublabel
  const textX = coverPad + coverSize + 28
  const textMaxW = w - textX - 36
  ctx.font = `700 37px ${FONT_STACK}`
  const lines = wrapTextLines(ctx, option.title, textMaxW, 2)

  // Interpolate text color cleanly from white -> #09090B on correct reveal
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
    ctx.fillText(artistName || 'ARTIST', textX, h / 2 + 27)
  } else {
    ctx.fillStyle = rgbCss(titleRgb, 0.98)
    ctx.fillText(lines[0], textX, h / 2 - 28)
    ctx.fillText(lines[1], textX, h / 2 + 16)

    ctx.font = `500 21px ${FONT_STACK}`
    ctx.fillStyle = rgbCss(subRgb, 0.82)
    ctx.fillText(artistName || 'ARTIST', textX, h / 2 + 52)
  }

  ctx.restore()
}

/**
 * Draws the Outro End Card (last 2.5s):
 * Crisp white starburst icon, bold "Сколько из N?", subtext "кого делаем дальше?",
 * and prominent white rounded pill badge displaying the configurable @handle.
 */
function drawOutroEndCard(
  ctx: CanvasRenderingContext2D,
  outroTimeSec: number,
  roundsCount: number,
  handle: string,
  palette: QuizPalette,
): void {
  const enterEase = cubicBezier022(clamp(outroTimeSec / 0.55, 0, 1))
  const badgeEase = cubicBezier022(clamp((outroTimeSec - 0.22) / 0.55, 0, 1))

  ctx.save()
  ctx.globalAlpha = enterEase

  const cx = QUIZ_WIDTH / 2

  // Subtle radial halo behind starburst
  const halo = ctx.createRadialGradient(cx, 740, 10, cx, 740, 380)
  halo.addColorStop(0, rgbCss(palette.glow, 0.22))
  halo.addColorStop(0.5, 'rgba(255, 255, 255, 0.05)')
  halo.addColorStop(1, 'rgba(0, 0, 0, 0)')
  ctx.fillStyle = halo
  ctx.fillRect(0, 320, QUIZ_WIDTH, 860)

  // Crisp white 8-point starburst icon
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

  // Bold headline: "Сколько из N?"
  const headlineY = 910 + (1 - enterEase) * 28
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = `800 84px ${FONT_STACK}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(`Сколько из ${roundsCount}?`, cx, headlineY)

  // Subtext: "кого делаем дальше?"
  ctx.font = `500 38px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.fillText('кого делаем дальше?', cx, headlineY + 92)

  // Prominent white rounded pill badge displaying @handle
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

  // Subtle footer credit
  ctx.font = `600 22px ${MONO_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.30)'
  ctx.textAlign = 'center'
  ctx.fillText('OBHOD SPACE • MUSIC QUIZ STUDIO', cx, QUIZ_HEIGHT - 132)

  ctx.restore()
}

/**
 * Pure 1080x1920 frame renderer shared identically by live preview canvas and export encoder.
 */
export function renderQuizFrame(
  ctx: CanvasRenderingContext2D,
  assets: QuizAssetStore,
  state: QuizRenderState,
): void {
  const { config, timeSec, frequencyLevels, singleRoundIndex } = state
  const rounds = config.rounds
  if (!rounds.length) return

  const roundsTotalSec = rounds.length * ROUND_TOTAL_SEC
  const isSingleRound = typeof singleRoundIndex === 'number' && singleRoundIndex >= 0 && singleRoundIndex < rounds.length

  const isOutro = !isSingleRound && timeSec >= roundsTotalSec
  const roundIdx = isSingleRound
    ? singleRoundIndex
    : Math.min(rounds.length - 1, Math.max(0, Math.floor(timeSec / ROUND_TOTAL_SEC)))
  const roundTimeSec = isSingleRound
    ? ((timeSec % ROUND_TOTAL_SEC) + ROUND_TOTAL_SEC) % ROUND_TOTAL_SEC
    : Math.max(0, timeSec - roundIdx * ROUND_TOTAL_SEC)
  const outroTimeSec = isOutro ? Math.min(OUTRO_SEC, timeSec - roundsTotalSec) : 0

  const activeRound = rounds[roundIdx]
  const activePalette = assets.getRoundPalette(activeRound, roundIdx)

  // Smooth 600ms cubic-bezier(0.22, 1, 0.36, 1) palette crossfade across round transitions & outro
  let bgPalette = activePalette
  if (!isSingleRound && !isOutro && roundIdx > 0 && roundTimeSec < 0.6) {
    const prevPalette = assets.getRoundPalette(rounds[roundIdx - 1], roundIdx - 1)
    const crossT = cubicBezier022(clamp(roundTimeSec / 0.6, 0, 1))
    bgPalette = lerpPalette(prevPalette, activePalette, crossT)
  } else if (isOutro) {
    const lastPalette = assets.getRoundPalette(rounds[rounds.length - 1], rounds.length - 1)
    const outroTarget: QuizPalette = {
      primary: lerpRgb(lastPalette.primary, [110, 110, 130], 0.5),
      secondary: lerpRgb(lastPalette.secondary, [40, 42, 54], 0.6),
      glow: lastPalette.glow,
      deepBg: [9, 9, 13],
    }
    const crossT = cubicBezier022(clamp(outroTimeSec / 0.6, 0, 1))
    bgPalette = lerpPalette(lastPalette, outroTarget, crossT)
  }

  const activeRoundCoverUrl = assets.getRoundCoverUrl(activeRound)
  const activeRoundCoverImg = assets.getImage(activeRoundCoverUrl)
  const coverWashAlpha = isOutro ? Math.max(0, 1 - outroTimeSec / 0.45) : 1

  ctx.save()
  ctx.clearRect(0, 0, QUIZ_WIDTH, QUIZ_HEIGHT)

  // 1. Dynamic Cover-Driven Ambient Background
  drawAmbientBackground(ctx, bgPalette, timeSec, activeRoundCoverImg, coverWashAlpha)

  // 2. Two-Step Animated Top Watermark Pill (fades cleanly out on Outro)
  const watermarkFade = isOutro ? clamp(1 - outroTimeSec / 0.32, 0, 1) : 1
  const watermarkClock = isSingleRound ? roundTimeSec : timeSec
  drawTopWatermarkPill(ctx, watermarkClock, config.telegramHandle, watermarkFade)

  if (isOutro) {
    drawOutroEndCard(ctx, outroTimeSec, rounds.length, config.telegramHandle, bgPalette)
    ctx.restore()
    return
  }

  // Smooth round-in / round-out transition choreography
  const roundEnter = cubicBezier022(clamp(roundTimeSec / 0.42, 0, 1))
  const roundExit =
    !isSingleRound && roundTimeSec > ROUND_TOTAL_SEC - 0.25
      ? cubicBezier022(clamp((ROUND_TOTAL_SEC - roundTimeSec) / 0.25, 0, 1))
      : 1
  const contentAlpha = roundEnter * roundExit

  const cx = QUIZ_WIDTH / 2

  // 3. Header Block (Top Title, Artist Name, Subtitle)
  ctx.save()
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'

  // Top Title ("УГАДАЙ ТРЕК")
  ctx.font = `800 50px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.90)'
  ctx.fillText((config.topTitle || 'УГАДАЙ ТРЕК').toUpperCase(), cx, 198)

  // Artist Name ("CUPSIZE") with crisp metallic white-silver gradient
  ctx.font = `900 76px ${FONT_STACK}`
  const artistGrad = ctx.createLinearGradient(cx - 260, 232, cx + 260, 310)
  artistGrad.addColorStop(0, '#FFFFFF')
  artistGrad.addColorStop(0.55, '#F4F4F5')
  artistGrad.addColorStop(1, rgbCss(lerpRgb([255, 255, 255], bgPalette.glow, 0.32)))
  ctx.fillStyle = artistGrad
  ctx.fillText((config.artistName || 'CUPSIZE').toUpperCase(), cx, 274)

  // Subtitle ("если его слышно...")
  ctx.font = `500 31px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.56)'
  ctx.fillText(config.subtitle || 'если его слышно...', cx, 336)
  ctx.restore()

  // 4. Round Badge: "РАУНД X/N • DIFFICULTY"
  ctx.save()
  ctx.globalAlpha = contentAlpha
  const roundLabel = `РАУНД ${roundIdx + 1}/${rounds.length}`
  const diffLabel = activeRound.difficulty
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

  // 5. Sound Scenario Glass Banner
  const scenarioMeta = getScenarioMeta(activeRound.scenarioId)
  ctx.save()
  ctx.globalAlpha = contentAlpha
  const scenW = 790
  const scenH = 128
  const scenX = cx - scenW / 2
  const scenY = 468 + (1 - roundEnter) * 18

  drawLiquidGlassRect(ctx, scenX, scenY, scenW, scenH, 32, {
    fillTop: 'rgba(255, 255, 255, 0.12)',
    fillBottom: 'rgba(255, 255, 255, 0.04)',
    border: 'rgba(255, 255, 255, 0.20)',
  })

  // Left icon glass container
  const iconBox = 84
  drawLiquidGlassRect(ctx, scenX + 22, scenY + 22, iconBox, iconBox, 22, {
    fillTop: rgbCss(bgPalette.primary, 0.28),
    fillBottom: rgbCss(bgPalette.secondary, 0.14),
    border: 'rgba(255, 255, 255, 0.24)',
  })
  drawScenarioIcon(ctx, activeRound.scenarioId, scenX + 22 + iconBox / 2, scenY + 22 + iconBox / 2, 46)

  // Scenario title + subtitle
  ctx.textAlign = 'left'
  ctx.textBaseline = 'middle'
  ctx.font = `800 38px ${FONT_STACK}`
  ctx.fillStyle = '#FFFFFF'
  ctx.fillText(scenarioMeta.title, scenX + 128, scenY + 46)

  ctx.font = `500 26px ${FONT_STACK}`
  ctx.fillStyle = 'rgba(255, 255, 255, 0.64)'
  ctx.fillText(scenarioMeta.subtitle, scenX + 128, scenY + 88)
  ctx.restore()

  // 6. Circular Countdown Timer (3 -> 2 -> 1)
  ctx.save()
  ctx.globalAlpha = contentAlpha
  drawCountdownTimer(ctx, cx, 728, roundTimeSec, bgPalette)
  ctx.restore()

  // 7. Live Frequency Dot-Equalizer Bar
  const revealEase =
    roundTimeSec >= ROUND_GUESS_SEC
      ? cubicBezier022(clamp((roundTimeSec - ROUND_GUESS_SEC) / 0.42, 0, 1))
      : 0
  const eqAlpha = contentAlpha * lerp(0.95, 0.45, revealEase)
  drawDotEqualizer(ctx, cx, 898, frequencyLevels, bgPalette, eqAlpha)

  // 8. Three Track Option Cards (strictly centered, zero clipping)
  const cardW = 900
  const cardH = 162
  const cardGap = 24
  const cardStartX = cx - cardW / 2
  const cardStartY = 1008

  activeRound.options.forEach((opt, idx) => {
    const staggerDelay = idx * 0.065
    const cardEnter = cubicBezier022(clamp((roundTimeSec - staggerDelay) / 0.38, 0, 1)) * roundExit
    const coverUrl = opt.coverUrl || activeRound.roundCoverUrl || null
    const coverImg = assets.getImage(coverUrl)

    drawOptionCard(
      ctx,
      opt,
      idx,
      idx === activeRound.correctIndex,
      coverImg,
      config.artistName || 'CUPSIZE',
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
