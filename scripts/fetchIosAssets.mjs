import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(__dirname, '..')
const IOS_DIR = path.join(REPO_ROOT, 'assets', 'ios')
const FONTS_DIR = path.join(IOS_DIR, 'fonts')
const ICONS_DIR = path.join(IOS_DIR, 'icons')
const EMOJIS_DIR = path.join(IOS_DIR, 'emojis')

for (const dir of [IOS_DIR, FONTS_DIR, ICONS_DIR, EMOJIS_DIR]) {
  fs.mkdirSync(dir, { recursive: true })
}

const FONT_FILES = [
  {
    filename: 'SF-Pro-Display-Medium.otf',
    urls: [
      'https://raw.githubusercontent.com/sahibjotsaggu/San-Francisco-Pro-Fonts/master/SF-Pro-Display-Medium.otf',
      'https://cdn.jsdelivr.net/gh/sahibjotsaggu/San-Francisco-Pro-Fonts@master/SF-Pro-Display-Medium.otf',
      'https://raw.githubusercontent.com/blaisck/sfwin/master/SFPro/TrueType/SFProDisplay-Medium.ttf',
    ],
  },
  {
    filename: 'SF-Pro-Display-Semibold.otf',
    urls: [
      'https://raw.githubusercontent.com/sahibjotsaggu/San-Francisco-Pro-Fonts/master/SF-Pro-Display-Semibold.otf',
      'https://cdn.jsdelivr.net/gh/sahibjotsaggu/San-Francisco-Pro-Fonts@master/SF-Pro-Display-Semibold.otf',
      'https://raw.githubusercontent.com/blaisck/sfwin/master/SFPro/TrueType/SFProDisplay-Semibold.ttf',
    ],
  },
  {
    filename: 'SF-Pro-Display-Bold.otf',
    urls: [
      'https://raw.githubusercontent.com/sahibjotsaggu/San-Francisco-Pro-Fonts/master/SF-Pro-Display-Bold.otf',
      'https://cdn.jsdelivr.net/gh/sahibjotsaggu/San-Francisco-Pro-Fonts@master/SF-Pro-Display-Bold.otf',
      'https://raw.githubusercontent.com/blaisck/sfwin/master/SFPro/TrueType/SFProDisplay-Bold.ttf',
    ],
  },
  {
    filename: 'SF-Pro-Text-Regular.otf',
    urls: [
      'https://raw.githubusercontent.com/sahibjotsaggu/San-Francisco-Pro-Fonts/master/SF-Pro-Text-Regular.otf',
      'https://cdn.jsdelivr.net/gh/sahibjotsaggu/San-Francisco-Pro-Fonts@master/SF-Pro-Text-Regular.otf',
      'https://raw.githubusercontent.com/blaisck/sfwin/master/SFPro/TrueType/SFProText-Regular.ttf',
    ],
  },
  {
    filename: 'SF-Pro-Text-Medium.otf',
    urls: [
      'https://raw.githubusercontent.com/sahibjotsaggu/San-Francisco-Pro-Fonts/master/SF-Pro-Text-Medium.otf',
      'https://cdn.jsdelivr.net/gh/sahibjotsaggu/San-Francisco-Pro-Fonts@master/SF-Pro-Text-Medium.otf',
      'https://raw.githubusercontent.com/blaisck/sfwin/master/SFPro/TrueType/SFProText-Medium.ttf',
    ],
  },
  {
    filename: 'SF-Pro-Text-Semibold.otf',
    urls: [
      'https://raw.githubusercontent.com/sahibjotsaggu/San-Francisco-Pro-Fonts/master/SF-Pro-Text-Semibold.otf',
      'https://cdn.jsdelivr.net/gh/sahibjotsaggu/San-Francisco-Pro-Fonts@master/SF-Pro-Text-Semibold.otf',
      'https://raw.githubusercontent.com/blaisck/sfwin/master/SFPro/TrueType/SFProText-Semibold.ttf',
    ],
  },
]

const APPLE_EMOJIS = [
  '2705', // ✅
  '26a1', // ⚡
  '1f525', // 🔥
  '1f319', // 🌙
  '1f3b5', // 🎵
  '1f3b6', // 🎶
  '1f3a7', // 🎧
  '1f48e', // 💎
  '1f680', // 🚀
  '2764-fe0f', // ❤️
  '2764', // ❤
  '1f5d3-fe0f', // 🗓️
  '1f5d3', // 🗓
  '1f50d', // 🔍
  '2744-fe0f', // ❄️
  '1f338', // 🌸
  '2600-fe0f', // ☀️
  '1f342', // 🍂
  '2b50', // ⭐
  '2728', // ✨
  '1f480', // 💀
  '1f5a4', // 🖤
  '1f940', // 🥀
  '1f494', // 💔
  '1f4f2', // 📲
  '1f4ac', // 💬
  '1f514', // 🔔
  '1f451', // 👑
  '1f4af', // 💯
  '1f3af', // 🎯
  '1f389', // 🎉
  '1f440', // 👀
  '1f92f', // 🤯
  '1f60e', // 😎
  '1f976', // 🥶
  '1f62d', // 😭
]

const SVG_ICONS = {
  // Official Shazam circular blue gradient + interlocking S-mark
  'shazam.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none">
  <defs>
    <linearGradient id="shazamGrad" x1="60" y1="0" x2="60" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#0088FF"/>
      <stop offset="100%" stop-color="#0055FF"/>
    </linearGradient>
  </defs>
  <circle cx="60" cy="60" r="60" fill="url(#shazamGrad)"/>
  <path d="M51.2 44.3L63.5 32.0C70.9 24.6 82.9 24.6 90.3 32.0C97.7 39.4 97.7 51.4 90.3 58.8L76.6 72.5C74.2 74.9 70.2 74.9 67.8 72.5C65.4 70.1 65.4 66.1 67.8 63.7L81.5 50.0C84.0 47.5 84.0 43.3 81.5 40.8C79.0 38.3 74.8 38.3 72.3 40.8L60.0 53.1C57.6 55.5 53.6 55.5 51.2 53.1C48.8 50.7 48.8 46.7 51.2 44.3Z" fill="#FFFFFF"/>
  <path d="M68.8 75.7L56.5 88.0C49.1 95.4 37.1 95.4 29.7 88.0C22.3 80.6 22.3 68.6 29.7 61.2L43.4 47.5C45.8 45.1 49.8 45.1 52.2 47.5C54.6 49.9 54.6 53.9 52.2 56.3L38.5 70.0C36.0 72.5 36.0 76.7 38.5 79.2C41.0 81.7 45.2 81.7 47.7 79.2L60.0 66.9C62.4 64.5 66.4 64.5 68.8 66.9C71.2 69.3 71.2 73.3 68.8 75.7Z" fill="#FFFFFF"/>
</svg>`,

  // Official iOS Telegram squircle icon (#2AABEE -> #229ED9 + crisp paper plane)
  'telegram.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120" fill="none">
  <defs>
    <linearGradient id="tgGrad" x1="60" y1="0" x2="60" y2="120" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#2AABEE"/>
      <stop offset="100%" stop-color="#229ED9"/>
    </linearGradient>
  </defs>
  <rect width="120" height="120" rx="27" fill="url(#tgGrad)"/>
  <path d="M92.4 32.8L81.2 86.2C80.3 90.0 78.1 90.9 75.0 89.1L57.9 76.5L49.7 84.4C48.8 85.3 48.0 86.1 46.2 86.1L47.4 68.7L79.1 40.1C80.5 38.9 78.8 38.2 77.0 39.4L37.8 64.1L20.9 58.8C17.2 57.7 17.1 55.1 21.7 53.3L87.8 27.8C90.9 26.7 93.6 28.5 92.4 32.8Z" fill="#FFFFFF"/>
</svg>`,

  // SF Symbol moon.fill (iOS Focus Do Not Disturb purple #5E5CE6)
  'dnd-moon.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <path d="M20.354 15.354A9 9 0 0 1 8.646 3.646 9.003 9.003 0 0 0 12 21a9.003 9.003 0 0 0 8.354-5.646Z" fill="#5E5CE6"/>
</svg>`,

  // SF Symbol moon.fill (white)
  'dnd-moon-white.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <path d="M20.354 15.354A9 9 0 0 1 8.646 3.646 9.003 9.003 0 0 0 12 21a9.003 9.003 0 0 0 8.354-5.646Z" fill="#FFFFFF"/>
</svg>`,

  // SF Symbol sun.max.fill (Control Center Brightness)
  'sun.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <circle cx="12" cy="12" r="4.6" fill="currentColor"/>
  <g stroke="currentColor" stroke-width="2" stroke-linecap="round">
    <line x1="12" y1="2.2" x2="12" y2="4.6"/>
    <line x1="12" y1="19.4" x2="12" y2="21.8"/>
    <line x1="2.2" y1="12" x2="4.6" y2="12"/>
    <line x1="19.4" y1="12" x2="21.8" y2="12"/>
    <line x1="5.07" y1="5.07" x2="6.77" y2="6.77"/>
    <line x1="17.23" y1="17.23" x2="18.93" y2="18.93"/>
    <line x1="18.93" y1="5.07" x2="17.23" y2="6.77"/>
    <line x1="6.77" y1="17.23" x2="5.07" y2="18.93"/>
  </g>
</svg>`,

  // SF Symbol speaker.wave.3.fill (Control Center Volume)
  'speaker-3.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 24" fill="none">
  <path d="M2.5 9.2H6.4L11.8 4.4C12.5 3.8 13.5 4.3 13.5 5.2V18.8C13.5 19.7 12.5 20.2 11.8 19.6L6.4 14.8H2.5C1.7 14.8 1 14.1 1 13.3V10.7C1 9.9 1.7 9.2 2.5 9.2Z" fill="currentColor"/>
  <path d="M16.8 8.6C18.1 9.6 18.8 10.7 18.8 12C18.8 13.3 18.1 14.4 16.8 15.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
  <path d="M19.6 6.1C21.6 7.7 22.7 9.7 22.7 12C22.7 14.3 21.6 16.3 19.6 17.9" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
  <path d="M22.4 3.7C25.1 5.9 26.6 8.7 26.6 12C26.6 15.3 25.1 18.1 22.4 20.3" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
</svg>`,

  // SF Symbol speaker.wave.1.fill
  'speaker-1.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 24" fill="none">
  <path d="M2.5 9.2H6.4L11.8 4.4C12.5 3.8 13.5 4.3 13.5 5.2V18.8C13.5 19.7 12.5 20.2 11.8 19.6L6.4 14.8H2.5C1.7 14.8 1 14.1 1 13.3V10.7C1 9.9 1.7 9.2 2.5 9.2Z" fill="currentColor"/>
  <path d="M16.8 8.6C18.1 9.6 18.8 10.7 18.8 12C18.8 13.3 18.1 14.4 16.8 15.4" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>
</svg>`,

  // iOS Cellular Signal Bars
  'signal.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 18 12" fill="none">
  <rect x="0.5" y="8" width="3" height="3.8" rx="1" fill="#FFFFFF"/>
  <rect x="5" y="5.7" width="3" height="6.1" rx="1" fill="#FFFFFF"/>
  <rect x="9.5" y="3.2" width="3" height="8.6" rx="1" fill="#FFFFFF"/>
  <rect x="14" y="0.6" width="3" height="11.2" rx="1" fill="#FFFFFF"/>
</svg>`,

  // iOS Wi-Fi Fan
  'wifi.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 17 12" fill="none">
  <path d="M8.5 9.6C9.3 9.6 9.95 10.25 9.95 11.05C9.95 11.85 9.3 12.0 8.5 12.0C7.7 12.0 7.05 11.85 7.05 11.05C7.05 10.25 7.7 9.6 8.5 9.6Z" fill="#FFFFFF"/>
  <path d="M5.1 7.6C6.0 6.75 7.2 6.25 8.5 6.25C9.8 6.25 11.0 6.75 11.9 7.6" stroke="#FFFFFF" stroke-width="1.65" stroke-linecap="round"/>
  <path d="M2.6 5.1C4.2 3.55 6.25 2.65 8.5 2.65C10.75 2.65 12.8 3.55 14.4 5.1" stroke="#FFFFFF" stroke-width="1.65" stroke-linecap="round"/>
  <path d="M0.9 2.7C3.0 0.85 5.65 -0.1 8.5 -0.1C11.35 -0.1 14.0 0.85 16.1 2.7" stroke="#FFFFFF" stroke-width="1.65" stroke-linecap="round"/>
</svg>`,

  // iOS Battery outline + fill + cap
  'battery.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 27 13" fill="none">
  <rect x="0.75" y="0.75" width="22.5" height="11.5" rx="3.2" stroke="rgba(255,255,255,0.42)" stroke-width="1.15"/>
  <rect x="2.6" y="2.6" width="17.8" height="7.8" rx="1.6" fill="#FFFFFF"/>
  <path d="M24.6 4.3C25.55 4.65 26.2 5.5 26.2 6.5C26.2 7.5 25.55 8.35 24.6 8.7V4.3Z" fill="rgba(255,255,255,0.45)"/>
</svg>`,

  // Media Playback Controls (SF Symbols exact proportions)
  'prev.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 24" fill="none">
  <path d="M13.2 11.1L23.1 5.2C23.9 4.7 25 5.3 25 6.3V17.7C25 18.7 23.9 19.3 23.1 18.8L13.2 12.9C12.4 12.4 12.4 11.6 13.2 11.1Z" fill="#FFFFFF"/>
  <path d="M2.6 11.1L12.5 5.2C13.3 4.7 14.4 5.3 14.4 6.3V17.7C14.4 18.7 13.3 19.3 12.5 18.8L2.6 12.9C1.8 12.4 1.8 11.6 2.6 11.1Z" fill="#FFFFFF"/>
</svg>`,

  'next.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 28 24" fill="none">
  <path d="M14.8 11.1L4.9 5.2C4.1 4.7 3 5.3 3 6.3V17.7C3 18.7 4.1 19.3 4.9 18.8L14.8 12.9C15.6 12.4 15.6 11.6 14.8 11.1Z" fill="#FFFFFF"/>
  <path d="M25.4 11.1L15.5 5.2C14.7 4.7 13.6 5.3 13.6 6.3V17.7C13.6 18.7 14.7 19.3 15.5 18.8L25.4 12.9C26.2 12.4 26.2 11.6 25.4 11.1Z" fill="#FFFFFF"/>
</svg>`,

  'pause.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <rect x="5.2" y="3.5" width="4.8" height="17" rx="1.6" fill="#FFFFFF"/>
  <rect x="14" y="3.5" width="4.8" height="17" rx="1.6" fill="#FFFFFF"/>
</svg>`,

  'play.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <path d="M6.8 4.4L19.4 11.0C20.2 11.4 20.2 12.6 19.4 13.0L6.8 19.6C5.9 20.1 4.8 19.4 4.8 18.4V5.6C4.8 4.6 5.9 3.9 6.8 4.4Z" fill="#FFFFFF"/>
</svg>`,

  'airplay.svg': `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none">
  <path d="M5.5 16.5H4.2C3.0 16.5 2 15.5 2 14.3V5.7C2 4.5 3.0 3.5 4.2 3.5H19.8C21.0 3.5 22 4.5 22 5.7V14.3C22 15.5 21.0 16.5 19.8 16.5H18.5" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/>
  <path d="M12 13.6L16.6 19.8C17.0 20.3 16.6 21 16.0 21H8.0C7.4 21 7.0 20.3 7.4 19.8L12 13.6Z" fill="currentColor"/>
</svg>`,
}

async function downloadFile(url, destPath) {
  const controller = new AbortController()
  const timeout = setTimeout(() => controller.abort(), 20000)
  try {
    const res = await fetch(url, {
      signal: controller.signal,
      headers: { 'User-Agent': 'OBHOD-Space-Asset-Fetcher/1.0' },
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const buf = Buffer.from(await res.arrayBuffer())
    if (buf.length < 100) throw new Error('File too small')
    fs.writeFileSync(destPath, buf)
    return buf.length
  } finally {
    clearTimeout(timeout)
  }
}

async function main() {
  console.log('[iOS Assets] Writing official vector SVGs...')
  for (const [name, svg] of Object.entries(SVG_ICONS)) {
    fs.writeFileSync(path.join(ICONS_DIR, name), svg, 'utf-8')
  }
  console.log(`[iOS Assets] Saved ${Object.keys(SVG_ICONS).length} crisp SVGs -> ${ICONS_DIR}`)

  console.log('[iOS Assets] Downloading authentic SF Pro Display & Text fonts...')
  let fontsOk = 0
  for (const font of FONT_FILES) {
    const dest = path.join(FONTS_DIR, font.filename)
    if (fs.existsSync(dest) && fs.statSync(dest).size > 10000) {
      fontsOk++
      continue
    }
    let downloaded = false
    for (const url of font.urls) {
      try {
        const bytes = await downloadFile(url, dest)
        console.log(`  OK ${font.filename} (${Math.round(bytes / 1024)} KB)`)
        downloaded = true
        fontsOk++
        break
      } catch (err) {
        // try next mirror
      }
    }
    if (!downloaded) {
      console.warn(`  WARN failed to download ${font.filename}`)
    }
  }
  console.log(`[iOS Assets] Fonts ready: ${fontsOk}/${FONT_FILES.length}`)

  console.log('[iOS Assets] Downloading Apple Emoji PNGs (emoji-datasource-apple@15.1.2)...')
  let emojisOk = 0
  await Promise.all(
    APPLE_EMOJIS.map(async (hex) => {
      const dest = path.join(EMOJIS_DIR, `${hex}.png`)
      if (fs.existsSync(dest) && fs.statSync(dest).size > 200) {
        emojisOk++
        return
      }
      const candidates = [
        `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${hex}.png`,
        hex.includes('-fe0f')
          ? `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${hex.replace('-fe0f', '')}.png`
          : `https://cdn.jsdelivr.net/npm/emoji-datasource-apple@15.1.2/img/apple/64/${hex}-fe0f.png`,
      ]
      for (const url of candidates) {
        try {
          await downloadFile(url, dest)
          emojisOk++
          return
        } catch {
          // try fallback hex
        }
      }
    }),
  )
  console.log(`[iOS Assets] Apple Emojis cached: ${emojisOk}/${APPLE_EMOJIS.length}`)
}

main().catch((err) => {
  console.error('[iOS Assets] Error:', err)
  process.exit(1)
})
