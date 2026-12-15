import React from 'react'

export const IOS_ASSET_BASE = 'http://127.0.0.1:8765/ios-assets'
export const IOS_EMOJI_API = 'http://127.0.0.1:8765/api/ios-assets/emoji'

export const IOS_FONT_DISPLAY = "'SF Pro Display', 'SF Pro Text', -apple-system, 'Inter', sans-serif"
export const IOS_FONT_TEXT = "'SF Pro Text', 'SF Pro Display', -apple-system, 'Inter', sans-serif"

export const IOS_ICONS = {
  shazam: `${IOS_ASSET_BASE}/icons/shazam.svg`,
  telegram: `${IOS_ASSET_BASE}/icons/telegram.svg`,
  dndMoon: `${IOS_ASSET_BASE}/icons/dnd-moon.svg`,
  dndMoonWhite: `${IOS_ASSET_BASE}/icons/dnd-moon-white.svg`,
  sun: `${IOS_ASSET_BASE}/icons/sun.svg`,
  speaker3: `${IOS_ASSET_BASE}/icons/speaker-3.svg`,
  speaker1: `${IOS_ASSET_BASE}/icons/speaker-1.svg`,
  signal: `${IOS_ASSET_BASE}/icons/signal.svg`,
  wifi: `${IOS_ASSET_BASE}/icons/wifi.svg`,
  battery: `${IOS_ASSET_BASE}/icons/battery.svg`,
  prev: `${IOS_ASSET_BASE}/icons/prev.svg`,
  play: `${IOS_ASSET_BASE}/icons/play.svg`,
  pause: `${IOS_ASSET_BASE}/icons/pause.svg`,
  next: `${IOS_ASSET_BASE}/icons/next.svg`,
  airplay: `${IOS_ASSET_BASE}/icons/airplay.svg`,
} as const

// Comprehensive Unicode emoji regex (pictographs, modifiers, ZWJ sequences, keycaps)
const EMOJI_SEGMENT_RE =
  /(\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|\uFE0E)?)*)/gu

export function emojiToUnifiedHex(emoji: string): string {
  const cps: string[] = []
  for (const ch of Array.from(emoji)) {
    const cp = ch.codePointAt(0)
    if (cp === undefined) continue
    // Keep ZWJ (200d) & variation selector only where meaningful; Apple datasource strips standalone fe0f on simple emojis
    cps.push(cp.toString(16).toLowerCase())
  }
  return cps.join('-')
}

export function getAppleEmojiUrl(emoji: string): string {
  const hex = emojiToUnifiedHex(emoji)
  return `${IOS_EMOJI_API}/${hex}.png`
}

/**
 * Splits any user-editable text into strings + crisp inline Apple Emoji PNG <img> elements.
 * Zero Segoe UI / Windows emoji leaks.
 */
export function renderWithAppleEmojis(text: string): React.ReactNode[] {
  if (!text) return []
  const parts: React.ReactNode[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null
  EMOJI_SEGMENT_RE.lastIndex = 0

  let keyIdx = 0
  while ((match = EMOJI_SEGMENT_RE.exec(text)) !== null) {
    if (match.index > lastIndex) {
      parts.push(text.slice(lastIndex, match.index))
    }
    const emojiStr = match[0]
    const hex = emojiToUnifiedHex(emojiStr)
    const url = getAppleEmojiUrl(emojiStr)
    const cdnFallback = `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${hex}.png`
    parts.push(
      <img
        key={`ae-${keyIdx++}`}
        src={url}
        alt={emojiStr}
        draggable={false}
        onError={(e) => {
          const img = e.currentTarget
          if (img.dataset.fb !== '1') {
            img.dataset.fb = '1'
            img.src = cdnFallback
          }
        }}
        style={{
          width: '1.15em',
          height: '1.15em',
          verticalAlign: '-0.2em',
          display: 'inline-block',
          objectFit: 'contain',
          margin: '0 0.04em',
        }}
      />,
    )
    lastIndex = match.index + emojiStr.length
  }

  if (lastIndex < text.length) {
    parts.push(text.slice(lastIndex))
  }
  return parts
}

// ============================================================================
// Deterministic 60fps Apple iOS Spring & Cubic-Bezier Physics Helpers
// ============================================================================

export function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v))
}

export function cubicBezier(t: number, p1x: number, p1y: number, p2x: number, p2y: number): number {
  const x = clamp01(t)
  if (x <= 0) return 0
  if (x >= 1) return 1
  const sx = (u: number) => (((1 - 3 * p2x + 3 * p1x) * u + (3 * p2x - 6 * p1x)) * u + 3 * p1x) * u
  const sy = (u: number) => (((1 - 3 * p2y + 3 * p1y) * u + (3 * p2y - 6 * p1y)) * u + 3 * p1y) * u
  let lo = 0
  let hi = 1
  let u = x
  for (let i = 0; i < 12; i++) {
    u = (lo + hi) * 0.5
    if (sx(u) < x) lo = u
    else hi = u
  }
  return sy(u)
}

/** Apple entrance curve cubic-bezier(0.22, 1, 0.36, 1) */
export function easeAppleOut(t: number): number {
  return cubicBezier(t, 0.22, 1, 0.36, 1)
}

/** Apple sheet / notification banner curve cubic-bezier(0.32, 0.72, 0, 1) */
export function easeAppleSheet(t: number): number {
  return cubicBezier(t, 0.32, 0.72, 0, 1)
}

/**
 * Pure analytical damped harmonic oscillator (Apple spring with slight overshoot).
 * Deterministic for any tSec >= 0.
 */
export function appleSpring(
  tSec: number,
  stiffness = 280,
  damping = 24,
  mass = 1,
): number {
  if (tSec <= 0) return 0
  if (tSec > 2.5) return 1
  const w0 = Math.sqrt(stiffness / mass)
  const zeta = damping / (2 * Math.sqrt(stiffness * mass))
  if (zeta < 1) {
    const wd = w0 * Math.sqrt(1 - zeta * zeta)
    const exp = Math.exp(-zeta * w0 * tSec)
    return 1 - exp * (Math.cos(wd * tSec) + ((zeta * w0) / wd) * Math.sin(wd * tSec))
  }
  const exp = Math.exp(-w0 * tSec)
  return 1 - exp * (1 + w0 * tSec)
}
