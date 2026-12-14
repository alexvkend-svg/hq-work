export type RgbTuple = [number, number, number]

export interface QuizPalette {
  primary: RgbTuple
  secondary: RgbTuple
  tertiary: RgbTuple
  glow: RgbTuple
  deepBg: RgbTuple
}

export const FALLBACK_PALETTES: QuizPalette[] = [
  {
    primary: [236, 72, 153], // vibrant rose-magenta
    secondary: [99, 102, 241], // electric indigo
    tertiary: [56, 189, 248], // cyan sky
    glow: [244, 114, 182],
    deepBg: [14, 9, 20],
  },
  {
    primary: [59, 130, 246], // cyber cobalt
    secondary: [139, 92, 246], // neon violet
    tertiary: [20, 184, 166], // teal accent
    glow: [96, 165, 250],
    deepBg: [8, 12, 22],
  },
  {
    primary: [16, 185, 129], // vivid emerald
    secondary: [6, 182, 212], // aqua cyan
    tertiary: [99, 102, 241], // deep blue
    glow: [52, 211, 153],
    deepBg: [7, 16, 17],
  },
  {
    primary: [249, 115, 22], // glowing amber
    secondary: [225, 29, 72], // crimson rose
    tertiary: [168, 85, 247], // vivid purple
    glow: [251, 146, 60],
    deepBg: [19, 10, 12],
  },
  {
    primary: [168, 85, 247], // ultraviolet
    secondary: [56, 189, 248], // azure sky
    tertiary: [236, 72, 153], // magenta pop
    glow: [192, 132, 252],
    deepBg: [12, 9, 22],
  },
]

export function getFallbackPalette(roundIndex: number): QuizPalette {
  const idx = Math.abs(roundIndex) % FALLBACK_PALETTES.length
  return FALLBACK_PALETTES[idx]
}

export function hexToRgb(hex: string): RgbTuple {
  const clean = hex.replace('#', '').trim()
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16)
    const g = parseInt(clean[1] + clean[1], 16)
    const b = parseInt(clean[2] + clean[2], 16)
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b]
  } else if (clean.length >= 6) {
    const r = parseInt(clean.slice(0, 2), 16)
    const g = parseInt(clean.slice(2, 4), 16)
    const b = parseInt(clean.slice(4, 6), 16)
    if (!Number.isNaN(r) && !Number.isNaN(g) && !Number.isNaN(b)) return [r, g, b]
  }
  return [139, 92, 246]
}

export function rgbCss(rgb: RgbTuple, alpha = 1): string {
  const r = Math.round(clamp(rgb[0], 0, 255))
  const g = Math.round(clamp(rgb[1], 0, 255))
  const b = Math.round(clamp(rgb[2], 0, 255))
  if (alpha >= 0.999) return `rgb(${r}, ${g}, ${b})`
  return `rgba(${r}, ${g}, ${b}, ${clamp(alpha, 0, 1).toFixed(4)})`
}

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t
}

export function lerpRgb(a: RgbTuple, b: RgbTuple, t: number): RgbTuple {
  const k = clamp(t, 0, 1)
  return [lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)]
}

export function lerpPalette(a: QuizPalette, b: QuizPalette, t: number): QuizPalette {
  const k = clamp(t, 0, 1)
  return {
    primary: lerpRgb(a.primary, b.primary, k),
    secondary: lerpRgb(a.secondary, b.secondary, k),
    tertiary: lerpRgb(a.tertiary, b.tertiary, k),
    glow: lerpRgb(a.glow, b.glow, k),
    deepBg: lerpRgb(a.deepBg, b.deepBg, k),
  }
}

/**
 * Exact cubic-bezier(0.22, 1, 0.36, 1) easing curve (Apple-style smooth deceleration).
 */
export function cubicBezier022(x: number): number {
  if (x <= 0) return 0
  if (x >= 1) return 1

  const x1 = 0.22
  const y1 = 1.0
  const x2 = 0.36
  const y2 = 1.0

  const sampleX = (t: number) =>
    3 * (1 - t) * (1 - t) * t * x1 + 3 * (1 - t) * t * t * x2 + t * t * t
  const sampleY = (t: number) =>
    3 * (1 - t) * (1 - t) * t * y1 + 3 * (1 - t) * t * t * y2 + t * t * t

  let lo = 0
  let hi = 1
  for (let i = 0; i < 14; i++) {
    const mid = (lo + hi) * 0.5
    if (sampleX(mid) < x) {
      lo = mid
    } else {
      hi = mid
    }
  }
  return clamp(sampleY((lo + hi) * 0.5), 0, 1)
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  switch (max) {
    case rn:
      h = (gn - bn) / d + (gn < bn ? 6 : 0)
      break
    case gn:
      h = (bn - rn) / d + 2
      break
    case bn:
      h = (rn - gn) / d + 4
      break
  }
  return [h / 6, s, l]
}

function hslToRgb(h: number, s: number, l: number): RgbTuple {
  if (s === 0) {
    const v = Math.round(l * 255)
    return [v, v, v]
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    let tt = t
    if (tt < 0) tt += 1
    if (tt > 1) tt -= 1
    if (tt < 1 / 6) return p + (q - p) * 6 * tt
    if (tt < 1 / 2) return q
    if (tt < 2 / 3) return p + (q - p) * (2 / 3 - tt) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ]
}

function polishVibrantAccent(rgb: RgbTuple): RgbTuple {
  const [h, s, l] = rgbToHsl(rgb[0], rgb[1], rgb[2])
  const boostedS = clamp(Math.max(s * 1.15, 0.58), 0.54, 0.92)
  const balancedL = clamp(l, 0.42, 0.62)
  return hslToRgb(h, boostedS, balancedL)
}

/**
 * Extracts the 2-3 richest vibrant colors from cover art via offscreen canvas,
 * aggressively filtering out muddy grays, blacks, and near-whites so ambient
 * glow orbs always look lush and luminous behind dark Liquid Glass cards.
 */
export function extractPaletteFromImage(
  img: HTMLImageElement,
  fallbackIndex = 0,
): QuizPalette {
  const fallback = getFallbackPalette(fallbackIndex)
  try {
    const size = 36
    const canvas = document.createElement('canvas')
    canvas.width = size
    canvas.height = size
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) return fallback

    ctx.drawImage(img, 0, 0, size, size)
    const { data } = ctx.getImageData(0, 0, size, size)

    // 18 fine hue buckets for rich multi-color extraction
    const bucketCount = 18
    const buckets: Array<{ r: number; g: number; b: number; weight: number }> = Array.from(
      { length: bucketCount },
      () => ({ r: 0, g: 0, b: 0, weight: 0 }),
    )

    for (let i = 0; i < data.length; i += 4) {
      const a = data[i + 3]
      if (a < 150) continue
      const r = data[i]
      const g = data[i + 1]
      const b = data[i + 2]

      const [h, s, l] = rgbToHsl(r, g, b)
      // Strictly reject blacks, near-whites, and muddy low-saturation grays
      if (l < 0.13 || l > 0.87 || s < 0.22) continue

      // Favor pure, rich mid-luminance colors
      const chroma = Math.max(r, g, b) - Math.min(r, g, b)
      if (chroma < 32) continue

      const lumQuality = 1 - Math.abs(l - 0.5) * 1.55
      const vibrancy = s * s * Math.max(0.15, lumQuality)
      const w = 0.2 + vibrancy * 4.5

      const bucketIdx = Math.min(bucketCount - 1, Math.floor(h * bucketCount))
      buckets[bucketIdx].r += r * w
      buckets[bucketIdx].g += g * w
      buckets[bucketIdx].b += b * w
      buckets[bucketIdx].weight += w
    }

    const sorted = buckets
      .map((b, idx) => ({ ...b, idx }))
      .filter((b) => b.weight > 0.45)
      .sort((a, b) => b.weight - a.weight)

    if (sorted.length === 0) {
      return fallback
    }

    const hueDist = (a: number, b: number) =>
      Math.min(Math.abs(a - b), bucketCount - Math.abs(a - b))

    const top1 = sorted[0]
    const primary = polishVibrantAccent([
      top1.r / top1.weight,
      top1.g / top1.weight,
      top1.b / top1.weight,
    ])

    const top2 = sorted.find((b) => hueDist(b.idx, top1.idx) >= 3) ?? sorted[1]
    let secondary: RgbTuple
    if (top2) {
      secondary = polishVibrantAccent([
        top2.r / top2.weight,
        top2.g / top2.weight,
        top2.b / top2.weight,
      ])
    } else {
      const [h, s, l] = rgbToHsl(primary[0], primary[1], primary[2])
      secondary = hslToRgb((h + 0.14) % 1, clamp(s * 0.92, 0.5, 0.88), clamp(l * 0.94, 0.38, 0.58))
    }

    const top3 = sorted.find(
      (b) => hueDist(b.idx, top1.idx) >= 3 && (!top2 || hueDist(b.idx, top2.idx) >= 3),
    )
    let tertiary: RgbTuple
    if (top3) {
      tertiary = polishVibrantAccent([
        top3.r / top3.weight,
        top3.g / top3.weight,
        top3.b / top3.weight,
      ])
    } else {
      const [h, s, l] = rgbToHsl(primary[0], primary[1], primary[2])
      tertiary = hslToRgb((h + 0.58) % 1, clamp(s * 0.85, 0.48, 0.86), clamp(l * 0.96, 0.4, 0.6))
    }

    const [ph, ps, pl] = rgbToHsl(primary[0], primary[1], primary[2])
    const glow = hslToRgb(ph, clamp(ps + 0.1, 0.58, 0.96), clamp(pl + 0.14, 0.48, 0.78))
    const deepBg: RgbTuple = [
      Math.round(6 + primary[0] * 0.05),
      Math.round(7 + primary[1] * 0.05),
      Math.round(11 + primary[2] * 0.07),
    ]

    return { primary, secondary, tertiary, glow, deepBg }
  } catch {
    return fallback
  }
}
