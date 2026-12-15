import React, { useEffect, useState } from 'react'
import {
  appleSpring,
  clamp01,
  easeAppleOut,
  easeAppleSheet,
  IOS_FONT_DISPLAY,
  IOS_FONT_TEXT,
  renderWithAppleEmojis,
} from '../../../utils/iosAssets'
import {
  CcAccessibilitySvg,
  CcAirplaneSvg,
  CcAirplaySvg,
  CcBatteryLowSvg,
  CcCalculatorSvg,
  CcCameraSvg,
  CcFlashlightSvg,
  CcMirroringSvg,
  CcMoonSvg,
  CcPowerSvg,
  CcQrSvg,
  CcRecordSvg,
  CcRotationLockSvg,
  CcSpeakerSvg,
  CcSunSvg,
  CcTimerSvg,
  IconCheckSvg,
  IconChevronDownSvg,
  IconCloseXSvg,
  IconHeartSvg,
  IconLyricsSvg,
  IconMoreDotsSvg,
  IconPlusSvg,
  IconQueueSvg,
  IconRepeatSvg,
  IconShareSvg,
  MediaNextSvg,
  MediaPauseSvg,
  MediaPlaySvg,
  MediaPrevSvg,
  ShazamLogoSvg,
  ShazamMiniBadgeSvg,
  StatusBatterySvg,
  StatusSignalSvg,
  StatusWifiSvg,
} from '../../../utils/iosInlineIcons'
import { NativeTelegramPushBanner } from './TelegramPushBanner'
import {
  DndModeConfig,
  MonthTrackConfig,
  ShazamPovConfig,
  TelegramPushConfig,
  ViralModeId,
} from './viralTypes'

const API_BASE = 'http://127.0.0.1:8765'

function resolveMediaUrl(url?: string): string {
  if (!url) return ''
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('data:') ||
    url.startsWith('blob:')
  ) {
    return url
  }
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

function fmtMinSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

/** Sample dominant dark-rich & vibrant colors from album artwork for Yandex Music + Shazam Sheet */
function useCoverPalette(coverUrl: string): { yandexBg: string; shazamTop: string; shazamAccent: string } {
  const [pal, setPal] = useState({
    yandexBg: '#2A0B2E',
    shazamTop: '#B54509',
    shazamAccent: '#C2510C',
  })

  useEffect(() => {
    const resolved = resolveMediaUrl(coverUrl)
    if (!resolved) {
      setPal({ yandexBg: '#2A0B2E', shazamTop: '#B54509', shazamAccent: '#C2510C' })
      return
    }
    let cancelled = false
    const img = new Image()
    img.crossOrigin = 'anonymous'
    img.onload = () => {
      if (cancelled) return
      try {
        const c = document.createElement('canvas')
        c.width = 24
        c.height = 24
        const ctx = c.getContext('2d')
        if (!ctx) return
        ctx.drawImage(img, 0, 0, 24, 24)
        const d = ctx.getImageData(0, 0, 24, 24).data
        let rSum = 0
        let gSum = 0
        let bSum = 0
        let wSum = 0
        for (let i = 0; i < d.length; i += 4) {
          const r = d[i]
          const g = d[i + 1]
          const b = d[i + 2]
          const max = Math.max(r, g, b)
          const min = Math.min(r, g, b)
          const sat = max > 0 ? (max - min) / max : 0
          const wt = 0.25 + sat * 2.2
          rSum += r * wt
          gSum += g * wt
          bSum += b * wt
          wSum += wt
        }
        if (wSum > 0) {
          const r = Math.round(rSum / wSum)
          const g = Math.round(gSum / wSum)
          const b = Math.round(bSum / wSum)
          // Deep dark rich shade for Yandex Music (dark enough for crisp white typography!)
          const yr = Math.max(14, Math.min(64, Math.round(r * 0.34)))
          const yg = Math.max(10, Math.min(54, Math.round(g * 0.3)))
          const yb = Math.max(18, Math.min(72, Math.round(b * 0.38)))
          // Rich saturated header shade for Shazam Match Sheet
          const sr = Math.max(48, Math.min(205, Math.round(r * 0.92)))
          const sg = Math.max(32, Math.min(165, Math.round(g * 0.78)))
          const sb = Math.max(24, Math.min(185, Math.round(b * 0.85)))
          setPal({
            yandexBg: `rgb(${yr}, ${yg}, ${yb})`,
            shazamTop: `rgb(${sr}, ${sg}, ${sb})`,
            shazamAccent: `rgb(${Math.min(220, sr + 18)}, ${Math.min(180, sg + 14)}, ${Math.min(200, sb + 12)})`,
          })
        }
      } catch {
        // CORS fallback keeps lush deep plum / orange defaults
      }
    }
    img.src = resolved
    return () => {
      cancelled = true
    }
  }, [coverUrl])

  return pal
}

const CoverArtBox: React.FC<{
  coverUrl?: string
  size: number | string
  radius: number
  shadow?: string
}> = ({ coverUrl, size, radius, shadow }) => {
  const resolved = resolveMediaUrl(coverUrl)
  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: radius,
        overflow: 'hidden',
        background: 'linear-gradient(135deg, #272238 0%, #15141E 100%)',
        border: '0.5px solid rgba(255,255,255,0.12)',
        boxShadow: shadow || '0 18px 42px rgba(0,0,0,0.45)',
        position: 'relative',
        flexShrink: 0,
      }}
    >
      {resolved ? (
        <img
          src={resolved}
          alt=""
          draggable={false}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: 'radial-gradient(circle at 30% 25%, rgba(168,85,247,0.34), rgba(17,17,24,0.96))',
          }}
        >
          <svg width="42%" height="42%" viewBox="0 0 24 24" fill="none">
            <path d="M9 18V5L21 3V16" stroke="rgba(255,255,255,0.4)" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
            <circle cx="6.5" cy="18" r="2.5" fill="rgba(255,255,255,0.42)" />
            <circle cx="18.5" cy="16" r="2.5" fill="rgba(255,255,255,0.42)" />
          </svg>
        </div>
      )}
    </div>
  )
}

/** Real iOS 18 Status Bar + Dynamic Island (100% inline SVGs) */
const IosStatusBar: React.FC<{
  clockTime: string
  airplane?: boolean
  dndActive?: boolean
  listeningBars?: boolean
  timeSec?: number
}> = ({ clockTime, airplane = false, dndActive = false, listeningBars = false, timeSec = 0 }) => (
  <div
    style={{
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 44,
      padding: '0 20px',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'space-between',
      zIndex: 55,
      pointerEvents: 'none',
    }}
  >
    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
      <span
        style={{
          fontFamily: IOS_FONT_TEXT,
          fontWeight: 600,
          fontSize: 13.5,
          letterSpacing: '-0.02em',
          fontVariantNumeric: 'tabular-nums',
          color: '#FFFFFF',
        }}
      >
        {clockTime || '20:56'}
      </span>
      {dndActive && <CcMoonSvg size={11} color="#FFFFFF" />}
    </div>

    <div
      style={{
        position: 'absolute',
        left: '50%',
        top: 8,
        transform: 'translateX(-50%)',
        width: 98,
        height: 28,
        borderRadius: 999,
        background: '#000000',
        boxShadow: '0 0 0 0.5px rgba(255,255,255,0.08)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '0 10px',
      }}
    >
      <div
        style={{
          width: 7,
          height: 7,
          borderRadius: '50%',
          background: 'radial-gradient(circle at 35% 35%, #24334B, #090D16)',
        }}
      />
      {listeningBars && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
          {[0, 1, 2, 3].map((i) => (
            <div
              key={i}
              style={{
                width: 2,
                height: 4 + Math.abs(Math.sin(timeSec * 8 + i * 1.4)) * 7,
                borderRadius: 999,
                background: '#38BDF8',
              }}
            />
          ))}
        </div>
      )}
    </div>

    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
      {airplane ? <CcAirplaneSvg size={13} color="#FFFFFF" /> : <StatusSignalSvg />}
      {!airplane && <StatusWifiSvg />}
      <StatusBatterySvg pct={58} />
    </div>
  </div>
)

/**
 * Reusable Authentic Yandex Music (Яндекс Музыка) iOS Player Screen
 * Matches real iPhone screen: cover-tinted dark background, My Vibe header, square artwork,
 * artist circle + [E] badge + Share/More buttons, yellow #FED42B circular Pause button,
 * Dislike / Prev / Pause / Next / Heart, and bottom pill bar.
 */
const YandexMusicPlayerScreen: React.FC<{
  title: string
  artist: string
  coverUrl?: string
  explicit?: boolean
  vibeSubtitle?: string
  vibeMood?: string
  bgColor: string
  elapsedSec: number
  totalTrackSec?: number
  style?: React.CSSProperties
}> = ({
  title,
  artist,
  coverUrl,
  explicit = true,
  vibeSubtitle = 'Моя волна',
  vibeMood = 'Энергичное',
  bgColor,
  elapsedSec,
  totalTrackSec = 148,
  style,
}) => {
  const safeTotal = Math.max(45, totalTrackSec)
  const clampedElapsed = Math.max(0, Math.min(safeTotal - 2, elapsedSec))
  const pct = clamp01(clampedElapsed / safeTotal) * 100
  const remaining = Math.max(0, safeTotal - clampedElapsed)

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: `linear-gradient(180deg, ${bgColor} 0%, #140718 100%)`,
        display: 'flex',
        flexDirection: 'column',
        padding: '48px 20px 18px',
        zIndex: 10,
        ...style,
      }}
    >
      {/* Top Yandex Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          marginBottom: 14,
        }}
      >
        <div
          style={{
            width: 34,
            height: 30,
            borderRadius: 10,
            background: 'rgba(255,255,255,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <IconChevronDownSvg size={17} color="rgba(255,255,255,0.88)" />
        </div>

        <div style={{ textAlign: 'center', lineHeight: 1.15 }}>
          <div
            style={{
              fontFamily: IOS_FONT_TEXT,
              fontSize: 10.5,
              fontWeight: 500,
              color: 'rgba(255,255,255,0.62)',
            }}
          >
            {vibeSubtitle || 'Моя волна'}
          </div>
          <div
            style={{
              fontFamily: IOS_FONT_DISPLAY,
              fontSize: 13,
              fontWeight: 700,
              color: '#FFFFFF',
              letterSpacing: '-0.015em',
            }}
          >
            {vibeMood || 'Энергичное'}
          </div>
        </div>

        <div
          style={{
            height: 30,
            borderRadius: 10,
            background: 'rgba(255,255,255,0.1)',
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '0 9px',
          }}
        >
          <CcAirplaySvg size={14} color="rgba(255,255,255,0.82)" />
          <div style={{ width: 1, height: 14, background: 'rgba(255,255,255,0.14)' }} />
          <IconQueueSvg size={14} color="rgba(255,255,255,0.88)" />
        </div>
      </div>

      {/* Large Centered Album Artwork */}
      <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
        <CoverArtBox coverUrl={coverUrl} size={312} radius={16} shadow="0 22px 48px rgba(0,0,0,0.48)" />
      </div>

      {/* Track Info Row: circular artist thumb + Title [E] + Artist + Share / More */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, flex: 1 }}>
          <CoverArtBox coverUrl={coverUrl} size={36} radius={999} shadow="0 4px 12px rgba(0,0,0,0.35)" />
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
              <span
                style={{
                  fontFamily: IOS_FONT_DISPLAY,
                  fontWeight: 700,
                  fontSize: 16.5,
                  letterSpacing: '-0.02em',
                  color: '#FFFFFF',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {renderWithAppleEmojis(title || 'Track Title')}
              </span>
              {explicit && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    width: 14,
                    height: 14,
                    borderRadius: 3.5,
                    border: '1px solid rgba(255,255,255,0.72)',
                    fontFamily: IOS_FONT_TEXT,
                    fontWeight: 700,
                    fontSize: 9,
                    color: '#FFFFFF',
                    flexShrink: 0,
                  }}
                >
                  E
                </span>
              )}
            </div>
            <div
              style={{
                fontFamily: IOS_FONT_TEXT,
                fontWeight: 500,
                fontSize: 13,
                color: 'rgba(255,255,255,0.62)',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                marginTop: 1,
              }}
            >
              {renderWithAppleEmojis(artist || 'Artist')}
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 7, flexShrink: 0 }}>
          <div
            style={{
              width: 34,
              height: 30,
              borderRadius: 10,
              background: 'rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconShareSvg size={15} color="rgba(255,255,255,0.85)" />
          </div>
          <div
            style={{
              width: 34,
              height: 30,
              borderRadius: 10,
              background: 'rgba(255,255,255,0.1)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <IconMoreDotsSvg size={16} color="rgba(255,255,255,0.85)" />
          </div>
        </div>
      </div>

      {/* Scrubber Progress Bar with White Thumb */}
      <div style={{ marginBottom: 14 }}>
        <div
          style={{
            position: 'relative',
            height: 3,
            borderRadius: 999,
            background: 'rgba(255,255,255,0.2)',
          }}
        >
          <div
            style={{
              width: `${pct.toFixed(2)}%`,
              height: '100%',
              borderRadius: 999,
              background: '#FFFFFF',
            }}
          />
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: `${pct.toFixed(2)}%`,
              transform: 'translate(-50%, -50%)',
              width: 9,
              height: 9,
              borderRadius: '50%',
              background: '#FFFFFF',
              boxShadow: '0 1px 4px rgba(0,0,0,0.4)',
            }}
          />
        </div>
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            marginTop: 6,
            fontFamily: IOS_FONT_TEXT,
            fontSize: 10.5,
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            color: 'rgba(255,255,255,0.52)',
          }}
        >
          <span>{fmtMinSec(clampedElapsed)}</span>
          <span>{fmtMinSec(remaining)}</span>
        </div>
      </div>

      {/* Main Controls Row: Dislike | Prev | YANDEX YELLOW PAUSE | Next | Heart */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 6px',
          marginBottom: 16,
        }}
      >
        <IconHeartSvg size={20} color="rgba(255,255,255,0.68)" slashed />
        <MediaPrevSvg size={24} color="#FFFFFF" />
        <div
          style={{
            width: 58,
            height: 58,
            borderRadius: '50%',
            background: '#FED42B',
            boxShadow: '0 10px 26px rgba(254, 212, 43, 0.28)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <MediaPauseSvg size={24} color="#141414" />
        </div>
        <MediaNextSvg size={24} color="#FFFFFF" />
        <IconHeartSvg size={20} color="rgba(255,255,255,0.78)" />
      </div>

      {/* Bottom 3 Action Pills + Vibe Bar */}
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 10,
          marginBottom: 10,
        }}
      >
        {[
          <IconRepeatSvg key="rep" size={16} />,
          <IconLyricsSvg key="lyr" size={16} />,
          <IconCheckSvg key="chk" size={16} />,
        ].map((ic, idx) => (
          <div
            key={idx}
            style={{
              flex: 1,
              height: 32,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            {ic}
          </div>
        ))}
      </div>

      <div
        style={{
          height: 26,
          borderRadius: 999,
          background: 'rgba(255,255,255,0.07)',
          padding: '0 12px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 6,
          fontFamily: IOS_FONT_TEXT,
          fontSize: 10.5,
          color: 'rgba(255,255,255,0.74)',
          overflow: 'hidden',
        }}
      >
        <span style={{ opacity: 0.65, flexShrink: 0 }}>Моя волна по треку</span>
        <span style={{ opacity: 0.4 }}>•</span>
        <span
          style={{
            fontWeight: 600,
            color: '#FFFFFF',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          ▶ {title || 'Track'}
        </span>
      </div>
    </div>
  )
}

interface IosPhoneStageProps {
  mode: ViralModeId
  timeSec: number
  monthConfig: MonthTrackConfig
  shazamConfig: ShazamPovConfig
  dndConfig: DndModeConfig
  telegramPush: TelegramPushConfig
}

/**
 * Pixel-perfect 360×640 logical iPhone 16 Pro viewport (exact 9:16).
 * 100% deterministic from `timeSec`, 100% inline SVG icons (zero broken images!).
 */
export const IosPhoneStage: React.FC<IosPhoneStageProps> = ({
  mode,
  timeSec,
  monthConfig,
  shazamConfig,
  dndConfig,
  telegramPush,
}) => {
  const activeCover = (() => {
    if (mode === 'shazam') return shazamConfig.coverUrl
    if (mode === 'dnd') return dndConfig.coverUrl
    const intro = Math.max(0, monthConfig.introDurationSec || 0)
    if (timeSec < intro) return monthConfig.months[0]?.coverUrl || ''
    const clip = Math.max(1.2, monthConfig.clipDurationSec || 2.6)
    const idx = Math.min(monthConfig.months.length - 1, Math.floor((timeSec - intro) / clip))
    return monthConfig.months[idx]?.coverUrl || ''
  })()

  const palette = useCoverPalette(activeCover)

  const clockTime =
    mode === 'shazam'
      ? shazamConfig.clockTime
      : mode === 'dnd'
      ? dndConfig.clockTime
      : monthConfig.clockTime

  const isShazamListening = mode === 'shazam' && timeSec < shazamConfig.revealTimeSec
  const isDndFocused = mode === 'dnd' && timeSec >= dndConfig.dndTriggerSec

  // Brightness dimming veil for DND mode
  const dndDimOpacity = (() => {
    if (mode !== 'dnd') return 0
    const s = dndConfig.rampStartSec
    const e = Math.max(s + 0.3, dndConfig.rampEndSec)
    const targetDim = Math.min(0.45, Math.max(0.1, (dndConfig.targetDimPct || 40) / 100))
    if (timeSec < s) return 0
    if (timeSec >= e) return targetDim
    return targetDim * easeAppleSheet((timeSec - s) / (e - s))
  })()

  return (
    <div
      style={{
        position: 'relative',
        width: 360,
        height: 640,
        background: '#050609',
        overflow: 'hidden',
        userSelect: 'none',
        fontFamily: IOS_FONT_TEXT,
        color: '#FFFFFF',
      }}
    >
      {/* iOS 18 Status Bar + Dynamic Island */}
      <IosStatusBar
        clockTime={clockTime}
        airplane={mode === 'dnd' && dndConfig.airplaneMode && timeSec >= dndConfig.dndTriggerSec}
        dndActive={isDndFocused}
        listeningBars={isShazamListening}
        timeSec={timeSec}
      />

      {/* ================================================================= */}
      {/* MODE 1: 🗓 Месяц = Трек (Calm Intro Title Card + 2.6s Smooth Cuts) */}
      {/* ================================================================= */}
      {mode === 'month' && (() => {
        const intro = Math.max(0, monthConfig.introDurationSec || 0)
        const clip = Math.max(1.2, monthConfig.clipDurationSec || 2.6)
        const inIntro = intro > 0 && timeSec < intro
        const elapsedAfterIntro = Math.max(0, timeSec - intro)
        const idx = Math.min(monthConfig.months.length - 1, Math.floor(elapsedAfterIntro / clip))
        const localT = elapsedAfterIntro - idx * clip
        const slot = monthConfig.months[idx] || monthConfig.months[0]

        const introEnter = easeAppleOut(timeSec / 0.55)
        const introExit = intro > 0.5 ? clamp01((intro - timeSec) / 0.38) : 1
        const slideIn = easeAppleOut(localT / 0.36)
        const slideOut = clamp01((clip - localT) / 0.25)
        const cardOpacity = Math.min(slideIn, slideOut)
        const cardScale = 0.96 + 0.04 * slideIn
        const pillSpring = appleSpring(localT, 240, 22)
        const coverResolved = resolveMediaUrl(slot?.coverUrl)

        return (
          <>
            {/* Ambient blurred backdrop */}
            <div style={{ position: 'absolute', inset: 0, overflow: 'hidden', zIndex: 1 }}>
              {coverResolved ? (
                <img
                  src={coverResolved}
                  alt=""
                  draggable={false}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    filter: 'blur(52px) saturate(145%) brightness(0.38)',
                    transform: 'scale(1.28)',
                  }}
                />
              ) : (
                <div
                  style={{
                    width: '100%',
                    height: '100%',
                    background:
                      'radial-gradient(circle at 50% 35%, rgba(94, 92, 230, 0.32), rgba(9, 10, 16, 1) 70%)',
                  }}
                />
              )}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background:
                    'radial-gradient(ellipse at 50% 45%, rgba(0,0,0,0.08), rgba(0,0,0,0.68) 100%)',
                }}
              />
            </div>

            {/* Dedicated Full-Screen Intro Title Card (0.0s -> 2.4s) */}
            {inIntro ? (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 15,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 28px',
                  textAlign: 'center',
                  opacity: introEnter * introExit,
                  transform: `translate3d(0, ${(1 - introEnter) * 18}px, 0) scale(${0.94 + 0.06 * introEnter})`,
                }}
              >
                <div
                  style={{
                    padding: '6px 14px',
                    borderRadius: 999,
                    background: 'rgba(255,255,255,0.1)',
                    border: '0.5px solid rgba(255,255,255,0.2)',
                    fontFamily: IOS_FONT_TEXT,
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'rgba(255,255,255,0.82)',
                    marginBottom: 16,
                  }}
                >
                  {monthConfig.artistName || 'ARTIST'} · 12 МЕСЯЦЕВ
                </div>
                <div
                  style={{
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 25,
                    lineHeight: 1.24,
                    letterSpacing: '-0.025em',
                    color: '#FFFFFF',
                    textShadow: '0 8px 28px rgba(0,0,0,0.55)',
                  }}
                >
                  {renderWithAppleEmojis(monthConfig.topTitle)}
                </div>
              </div>
            ) : (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  padding: '56px 20px 28px',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  zIndex: 15,
                }}
              >
                <div
                  style={{
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 16.5,
                    lineHeight: 1.24,
                    letterSpacing: '-0.02em',
                    textAlign: 'center',
                    color: 'rgba(255,255,255,0.92)',
                    textShadow: '0 4px 16px rgba(0,0,0,0.65)',
                    maxWidth: 312,
                  }}
                >
                  {renderWithAppleEmojis(monthConfig.topTitle)}
                </div>

                {/* Month Pill */}
                <div
                  style={{
                    padding: '7px 20px',
                    borderRadius: 999,
                    background: 'rgba(28, 28, 32, 0.78)',
                    backdropFilter: 'blur(24px) saturate(180%)',
                    WebkitBackdropFilter: 'blur(24px) saturate(180%)',
                    border: '0.5px solid rgba(255, 255, 255, 0.22)',
                    boxShadow: 'inset 0 0.5px 0 rgba(255,255,255,0.28), 0 10px 26px rgba(0,0,0,0.42)',
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 14,
                    letterSpacing: '0.09em',
                    textTransform: 'uppercase',
                    color: '#FFFFFF',
                    opacity: cardOpacity,
                    transform: `translate3d(0, ${(1 - pillSpring) * -10}px, 0) scale(${0.9 + 0.1 * pillSpring})`,
                  }}
                >
                  {renderWithAppleEmojis(slot?.month || '')}
                </div>

                {/* Clean iOS Frosted Track Card (100% inline SVG controls) */}
                <div
                  style={{
                    width: 312,
                    borderRadius: 24,
                    padding: 16,
                    background: 'rgba(28, 28, 32, 0.76)',
                    backdropFilter: 'blur(28px) saturate(180%)',
                    WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                    border: '0.5px solid rgba(255,255,255,0.18)',
                    boxShadow: 'inset 0 0.5px 0 rgba(255,255,255,0.22), 0 22px 46px rgba(0,0,0,0.52)',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 12,
                    opacity: cardOpacity,
                    transform: `translate3d(0, ${(1 - slideIn) * 14}px, 0) scale(${cardScale.toFixed(4)})`,
                  }}
                >
                  <CoverArtBox coverUrl={slot?.coverUrl} size={280} radius={16} />
                  <div style={{ minWidth: 0 }}>
                    <div
                      style={{
                        fontFamily: IOS_FONT_DISPLAY,
                        fontWeight: 700,
                        fontSize: 18,
                        letterSpacing: '-0.02em',
                        color: '#FFFFFF',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                    >
                      {renderWithAppleEmojis(slot?.title || 'Track')}
                    </div>
                    <div
                      style={{
                        fontFamily: IOS_FONT_TEXT,
                        fontWeight: 500,
                        fontSize: 13.5,
                        color: 'rgba(255,255,255,0.65)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        marginTop: 2,
                      }}
                    >
                      {renderWithAppleEmojis(slot?.artist || monthConfig.artistName)}
                    </div>
                  </div>
                  <div style={{ height: 3.5, borderRadius: 999, background: 'rgba(255,255,255,0.18)', overflow: 'hidden' }}>
                    <div
                      style={{
                        width: `${(18 + (localT / clip) * 68).toFixed(1)}%`,
                        height: '100%',
                        borderRadius: 999,
                        background: '#FFFFFF',
                      }}
                    />
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 38, paddingTop: 2 }}>
                    <MediaPrevSvg size={22} />
                    <MediaPauseSvg size={24} color="#FFFFFF" />
                    <MediaNextSvg size={22} />
                  </div>
                </div>
              </div>
            )}
          </>
        )
      })()}

      {/* ================================================================= */}
      {/* MODE 2: 🔍 Shazam POV (Listening -> Searching -> Sheet -> Yandex) */}
      {/* ================================================================= */}
      {mode === 'shazam' && (() => {
        const searchAt = Math.max(1.2, Math.min(shazamConfig.revealTimeSec - 0.5, shazamConfig.searchingStartSec || 3.0))
        const matchAt = Math.max(2.0, shazamConfig.revealTimeSec || 4.0)
        const yandexAt = Math.max(matchAt + 1.4, shazamConfig.yandexSwitchSec || 6.8)

        const inSearching = timeSec >= searchAt && timeSec < matchAt
        const inMatch = timeSec >= matchAt
        const inYandex = timeSec >= yandexAt

        // Tap press micro-bounce at 0.15s + smooth breathing orb
        const tapDip = timeSec < 0.35 ? 1 - 0.07 * Math.sin(clamp01(timeSec / 0.35) * Math.PI) : 1
        const orbBreath = (1 + 0.03 * (1 - Math.cos(timeSec * 3.1))) * tapDip
        const sheetP = inMatch ? appleSpring(Math.max(0, timeSec - matchAt), 240, 24) : 0
        const yandexP = inYandex ? easeAppleSheet((timeSec - yandexAt) / 0.52) : 0

        return (
          <>
            {/* Phase 1 & 2: Authentic Dark Shazam Listening / Searching Screen (#040B0D) */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                background: 'radial-gradient(circle at 50% 44%, #0B191E 0%, #040B0D 72%)',
                zIndex: 10,
                opacity: inMatch ? clamp01(1 - (timeSec - matchAt) / 0.28) : 1,
              }}
            >
              {/* Top-left circular Close X button */}
              <div
                style={{
                  position: 'absolute',
                  top: 52,
                  left: 16,
                  width: 34,
                  height: 34,
                  borderRadius: '50%',
                  background: 'rgba(255,255,255,0.08)',
                  border: '0.5px solid rgba(255,255,255,0.16)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <IconCloseXSvg size={15} color="rgba(255,255,255,0.9)" />
              </div>

              {/* Centered Dark Shazam Orb + Concentric Sonar Rings */}
              <div
                style={{
                  position: 'absolute',
                  top: '43%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  width: 240,
                  height: 240,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {[0, 1, 2, 3].map((ringIdx) => {
                  const speed = inSearching ? 1.55 : 1.95
                  const phase = ((timeSec / speed) + ringIdx * 0.25) % 1
                  const maxScale = inSearching ? 1.65 : 2.1
                  const scale = 0.85 + phase * (maxScale - 0.85)
                  const alpha = (1 - phase) * (1 - phase) * 0.34
                  return (
                    <div
                      key={ringIdx}
                      style={{
                        position: 'absolute',
                        width: 132,
                        height: 132,
                        borderRadius: '50%',
                        border: '1px solid rgba(255, 255, 255, 0.28)',
                        background: 'rgba(255, 255, 255, 0.03)',
                        opacity: alpha,
                        transform: `scale(${scale.toFixed(3)})`,
                      }}
                    />
                  )
                })}

                <div
                  style={{
                    width: 132,
                    height: 132,
                    borderRadius: '50%',
                    background: 'rgba(42, 48, 56, 0.88)',
                    border: '0.8px solid rgba(255, 255, 255, 0.24)',
                    boxShadow: '0 14px 40px rgba(0, 0, 0, 0.55)',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    transform: `scale(${orbBreath.toFixed(4)})`,
                  }}
                >
                  <ShazamLogoSvg size={78} color="#FFFFFF" />
                </div>
              </div>

              {/* Bottom 5-bar White Mini Equalizer + Listening / Searching text */}
              <div
                style={{
                  position: 'absolute',
                  bottom: 112,
                  left: 24,
                  right: 24,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  textAlign: 'center',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 3.5, height: 14 }}>
                  {[0, 1, 2, 3, 4].map((bIdx) => {
                    const amp = Math.abs(Math.sin(timeSec * 7.5 + bIdx * 1.15))
                    const h = 3.5 + amp * (bIdx === 2 ? 10 : 7.5)
                    return (
                      <div
                        key={bIdx}
                        style={{
                          width: 2.5,
                          height: h,
                          borderRadius: 999,
                          background: '#FFFFFF',
                        }}
                      />
                    )
                  })}
                </div>
                <div
                  style={{
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 18,
                    letterSpacing: '-0.02em',
                    color: '#FFFFFF',
                  }}
                >
                  {renderWithAppleEmojis(
                    inSearching ? shazamConfig.searchingText || 'Поиск...' : shazamConfig.listeningText || 'Слушаю музыку',
                  )}
                </div>
                {shazamConfig.showSubLabel && (
                  <div
                    style={{
                      fontFamily: IOS_FONT_TEXT,
                      fontSize: 12.5,
                      color: 'rgba(255,255,255,0.52)',
                      lineHeight: 1.3,
                    }}
                  >
                    {renderWithAppleEmojis(
                      inSearching
                        ? shazamConfig.searchingSubText || 'Подождите'
                        : shazamConfig.subLabel || 'Убедитесь, что устройство слышит песню',
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Phase 3: Authentic Colored Full-Bleed Shazam Match Sheet (4.0s -> 6.8s) */}
            {inMatch && yandexP < 0.99 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 20,
                  background: `linear-gradient(180deg, ${palette.shazamTop} 0%, #3A1604 52%, #0C0908 82%, #050506 100%)`,
                  padding: '50px 20px 20px',
                  display: 'flex',
                  flexDirection: 'column',
                  transform: `translate3d(0, ${((1 - sheetP) * 100).toFixed(2)}%, 0) scale(${(1 - yandexP * 0.06).toFixed(4)})`,
                  opacity: clamp01(1 - yandexP * 1.15),
                }}
              >
                {/* Shazam Sheet Top Bar */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 14 }}>
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: '50%',
                      background: 'rgba(255,255,255,0.16)',
                      border: '0.5px solid rgba(255,255,255,0.22)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <IconCloseXSvg size={15} />
                  </div>

                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <div
                      style={{
                        width: 34,
                        height: 34,
                        borderRadius: '50%',
                        background: 'rgba(255,255,255,0.16)',
                        border: '0.5px solid rgba(255,255,255,0.22)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <IconPlusSvg size={16} />
                    </div>
                    <div
                      style={{
                        height: 34,
                        borderRadius: 999,
                        background: 'rgba(255,255,255,0.16)',
                        border: '0.5px solid rgba(255,255,255,0.22)',
                        padding: '0 12px',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 12,
                      }}
                    >
                      <IconShareSvg size={15} />
                      <IconMoreDotsSvg size={16} />
                    </div>
                  </div>
                </div>

                {/* Large Rounded Square Artwork */}
                <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 18 }}>
                  <CoverArtBox coverUrl={shazamConfig.coverUrl} size={304} radius={20} shadow="0 22px 50px rgba(0,0,0,0.45)" />
                </div>

                {/* Title + [E] + Artist + Right Circular Play Button */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 8 }}>
                  <div style={{ minWidth: 0, flex: 1 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                      <span
                        style={{
                          fontFamily: IOS_FONT_DISPLAY,
                          fontWeight: 700,
                          fontSize: 22,
                          letterSpacing: '-0.025em',
                          color: '#FFFFFF',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {renderWithAppleEmojis(shazamConfig.title || 'Track')}
                      </span>
                      {shazamConfig.explicit && (
                        <span
                          style={{
                            width: 15,
                            height: 15,
                            borderRadius: 3.5,
                            background: '#FFFFFF',
                            color: '#141414',
                            fontWeight: 800,
                            fontSize: 9.5,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            flexShrink: 0,
                          }}
                        >
                          E
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        fontFamily: IOS_FONT_TEXT,
                        fontWeight: 500,
                        fontSize: 14.5,
                        color: 'rgba(255,255,255,0.72)',
                        marginTop: 2,
                      }}
                    >
                      {renderWithAppleEmojis(shazamConfig.artist || 'Artist')}
                    </div>
                  </div>

                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: '50%',
                      background: palette.shazamAccent,
                      boxShadow: '0 8px 20px rgba(0,0,0,0.35)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <MediaPlaySvg size={20} color="#FFFFFF" />
                  </div>
                </div>

                {/* Mini Shazam Blue Badge + Genre / Year */}
                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 11.5,
                    color: 'rgba(255,255,255,0.62)',
                    marginBottom: 14,
                  }}
                >
                  <ShazamMiniBadgeSvg size={14} />
                  <span>{shazamConfig.shazamGenreYear || '73 · Hip-Hop/Rap · 2026'}</span>
                </div>

                {/* Full-width Play Full Song CTA Pill */}
                <div
                  style={{
                    height: 40,
                    borderRadius: 999,
                    background: palette.shazamAccent,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 7,
                    fontFamily: IOS_FONT_TEXT,
                    fontWeight: 600,
                    fontSize: 13.5,
                    color: '#FFFFFF',
                    boxShadow: '0 8px 22px rgba(0,0,0,0.32)',
                  }}
                >
                  <MediaPlaySvg size={13} color="#FFFFFF" />
                  <span>{shazamConfig.shazamCtaText || 'Слушать целиком'}</span>
                </div>
              </div>
            )}

            {/* Phase 4: Smooth iOS App-Switch Transition into Yandex Music Player (6.8s -> end) */}
            {inYandex && (
              <YandexMusicPlayerScreen
                title={shazamConfig.title}
                artist={shazamConfig.artist}
                coverUrl={shazamConfig.coverUrl}
                explicit={shazamConfig.explicit}
                vibeSubtitle={shazamConfig.vibeSubtitle}
                vibeMood={shazamConfig.vibeMood}
                bgColor={palette.yandexBg}
                elapsedSec={(shazamConfig.audioStartSec || 25) + timeSec}
                style={{
                  zIndex: 25,
                  opacity: yandexP,
                  transform: `scale(${(0.94 + 0.06 * yandexP).toFixed(4)})`,
                }}
              />
            )}
          </>
        )
      })()}

      {/* ================================================================= */}
      {/* MODE 3: 🌙 Не беспокоить (Real iOS 18 Control Center -> Yandex)   */}
      {/* ================================================================= */}
      {mode === 'dnd' && (() => {
        const focusOn = timeSec >= dndConfig.dndTriggerSec
        const rStart = dndConfig.rampStartSec
        const rEnd = Math.max(rStart + 0.4, dndConfig.rampEndSec)
        const rampP =
          timeSec <= rStart
            ? 0
            : timeSec >= rEnd
            ? 1
            : easeAppleSheet((timeSec - rStart) / (rEnd - rStart))

        const brightnessPct = 90 - 65 * rampP // 90% -> 25%
        const volStart = Math.max(5, Math.min(90, dndConfig.startVolumePct ?? 20))
        const volTarget = Math.max(volStart, Math.min(100, dndConfig.targetVolumePct ?? 100))
        const volumePct = volStart + (volTarget - volStart) * rampP

        const dismissStart = Math.max(rEnd + 0.25, dndConfig.ccDismissSec || 5.8)
        const dismissDur = 0.65
        const dismissP =
          timeSec <= dismissStart
            ? 0
            : easeAppleSheet((timeSec - dismissStart) / dismissDur)
        const showCC = dismissP < 0.995
        const blurPx = (1 - dismissP) * 34

        return (
          <>
            {/* Base layer: Full Yandex Music Player (visible clearly after CC dismisses!) */}
            <YandexMusicPlayerScreen
              title={dndConfig.title}
              artist={dndConfig.artist}
              coverUrl={dndConfig.coverUrl}
              explicit={dndConfig.explicit}
              vibeSubtitle={dndConfig.vibeSubtitle}
              vibeMood={dndConfig.vibeMood}
              bgColor={palette.yandexBg}
              elapsedSec={(dndConfig.audioStartSec || 20) + timeSec}
              style={{
                zIndex: 10,
                filter: blurPx > 0.5 ? `blur(${blurPx.toFixed(1)}px) brightness(${(1 - (1 - dismissP) * 0.22).toFixed(2)})` : 'none',
                transform: `scale(${(1 + (1 - dismissP) * 0.04).toFixed(4)})`,
              }}
            />

            {/* Authentic Pixel-Perfect iOS 18 Control Center Grid */}
            {showCC && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 24,
                  background: 'rgba(14, 12, 20, 0.36)',
                  padding: '48px 18px 24px',
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 12,
                  opacity: clamp01(1 - dismissP * 1.15),
                  transform: `translate3d(0, ${(-dismissP * 68).toFixed(1)}%, 0) scale(${(1 - dismissP * 0.04).toFixed(4)})`,
                }}
              >
                {/* CC Header Icons (+ left, Power right) */}
                <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 2 }}>
                  <div
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: '50%',
                      background: 'rgba(255,255,255,0.14)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <IconPlusSvg size={13} />
                  </div>
                  <div
                    style={{
                      width: 26,
                      height: 26,
                      borderRadius: '50%',
                      background: 'rgba(255,255,255,0.14)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <CcPowerSvg size={13} />
                  </div>
                </div>

                {/* Row 1: 2x2 Connectivity Tile + 2x2 Now Playing Widget */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {/* Top-Left 2x2 Connectivity Squircle */}
                  <div
                    style={{
                      height: 150,
                      borderRadius: 26,
                      padding: 12,
                      background: 'rgba(38, 34, 48, 0.56)',
                      border: '0.5px solid rgba(255,255,255,0.18)',
                      display: 'grid',
                      gridTemplateColumns: '1fr 1fr',
                      gridTemplateRows: '1fr 1fr',
                      gap: 10,
                      alignItems: 'center',
                      justifyItems: 'center',
                    }}
                  >
                    {/* Airplane Mode */}
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: '50%',
                        background:
                          dndConfig.airplaneMode && focusOn
                            ? '#FF9500'
                            : 'rgba(255,255,255,0.14)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <CcAirplaneSvg size={22} />
                    </div>
                    {/* AirDrop */}
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: '50%',
                        background: 'rgba(255,255,255,0.14)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <CcAirplaySvg size={22} />
                    </div>
                    {/* Wi-Fi */}
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        borderRadius: '50%',
                        background:
                          dndConfig.airplaneMode && focusOn
                            ? 'rgba(255,255,255,0.14)'
                            : '#0A84FF',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <StatusWifiSvg />
                    </div>
                    {/* Mini 2x2 Sub-Cluster (Cellular, Bluetooth, Hotspot, VPN) */}
                    <div
                      style={{
                        width: 52,
                        height: 52,
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: 5,
                      }}
                    >
                      <div style={{ borderRadius: '50%', background: 'rgba(255,255,255,0.14)' }} />
                      <div style={{ borderRadius: '50%', background: '#FFFFFF' }} />
                      <div style={{ borderRadius: '50%', background: 'rgba(255,255,255,0.14)' }} />
                      <div style={{ borderRadius: '50%', background: 'rgba(255,255,255,0.14)' }} />
                    </div>
                  </div>

                  {/* Top-Right 2x2 Now Playing Squircle */}
                  <div
                    style={{
                      height: 150,
                      borderRadius: 26,
                      padding: 12,
                      background: 'rgba(38, 34, 48, 0.56)',
                      border: '0.5px solid rgba(255,255,255,0.18)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
                      <CoverArtBox coverUrl={dndConfig.coverUrl} size={46} radius={11} shadow="0 4px 12px rgba(0,0,0,0.3)" />
                      <div
                        style={{
                          width: 26,
                          height: 26,
                          borderRadius: '50%',
                          background: 'rgba(255,255,255,0.14)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <CcAirplaySvg size={13} />
                      </div>
                    </div>

                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
                        <span
                          style={{
                            fontFamily: IOS_FONT_TEXT,
                            fontWeight: 600,
                            fontSize: 12.5,
                            color: '#FFFFFF',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {renderWithAppleEmojis(dndConfig.title || 'Track')}
                        </span>
                        {dndConfig.explicit && (
                          <span
                            style={{
                              width: 11,
                              height: 11,
                              borderRadius: 2.5,
                              background: 'rgba(255,255,255,0.88)',
                              color: '#141414',
                              fontWeight: 800,
                              fontSize: 7.5,
                              display: 'inline-flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              flexShrink: 0,
                            }}
                          >
                            E
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          fontSize: 11,
                          color: 'rgba(255,255,255,0.6)',
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {renderWithAppleEmojis(dndConfig.artist || 'Artist')}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '0 4px' }}>
                      <MediaPrevSvg size={17} />
                      <MediaPlaySvg size={19} />
                      <MediaNextSvg size={17} />
                    </div>
                  </div>
                </div>

                {/* Row 2 & 3: Left (Rotation+Mirror + Wide Focus Pill) | Right (Brightness + Volume Tall Sliders) */}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  {/* Left half */}
                  <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                      <div
                        style={{
                          height: 68,
                          borderRadius: '50%',
                          background: 'rgba(255, 255, 255, 0.92)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <CcRotationLockSvg size={24} color="#FF453A" />
                      </div>
                      <div
                        style={{
                          height: 68,
                          borderRadius: '50%',
                          background: 'rgba(38, 34, 48, 0.58)',
                          border: '0.5px solid rgba(255,255,255,0.18)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                        }}
                      >
                        <CcMirroringSvg size={22} />
                      </div>
                    </div>

                    {/* Focus / Не беспокоить Wide Pill */}
                    <div
                      style={{
                        height: 68,
                        borderRadius: 34,
                        padding: '0 12px',
                        background: focusOn
                          ? 'rgba(255, 255, 255, 0.94)'
                          : 'rgba(38, 34, 48, 0.58)',
                        border: '0.5px solid rgba(255,255,255,0.2)',
                        display: 'flex',
                        alignItems: 'center',
                        gap: 10,
                        transition: 'background 0.25s ease',
                      }}
                    >
                      <div
                        style={{
                          width: 40,
                          height: 40,
                          borderRadius: '50%',
                          background: focusOn ? '#5E5CE6' : 'rgba(255,255,255,0.16)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          flexShrink: 0,
                        }}
                      >
                        <CcMoonSvg size={19} color="#FFFFFF" />
                      </div>
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div
                          style={{
                            fontFamily: IOS_FONT_TEXT,
                            fontWeight: 600,
                            fontSize: 12,
                            lineHeight: 1.15,
                            color: focusOn ? '#141416' : '#FFFFFF',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {renderWithAppleEmojis(dndConfig.dndTitle || 'Не беспокоить')}
                        </div>
                        <div
                          style={{
                            fontSize: 10,
                            fontWeight: 500,
                            color: focusOn ? '#5E5CE6' : 'rgba(255,255,255,0.52)',
                          }}
                        >
                          {focusOn ? dndConfig.dndSubLabel || 'Вкл.' : 'Выкл.'}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Right half: Two Tall Thick Rounded iOS 18 Vertical Sliders */}
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                    {/* Brightness Slider (glides downward 90% -> 25%) */}
                    <div
                      style={{
                        position: 'relative',
                        height: 148,
                        borderRadius: 30,
                        overflow: 'hidden',
                        background: 'rgba(38, 34, 48, 0.58)',
                        border: '0.5px solid rgba(255,255,255,0.2)',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: `${brightnessPct.toFixed(2)}%`,
                          background: '#FFFFFF',
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          left: '50%',
                          bottom: 16,
                          transform: 'translateX(-50%)',
                          zIndex: 2,
                        }}
                      >
                        <CcSunSvg size={22} color="#F5B800" />
                      </div>
                    </div>

                    {/* Volume Slider (glides upward 20% -> 100%, synced with FFmpeg gain!) */}
                    <div
                      style={{
                        position: 'relative',
                        height: 148,
                        borderRadius: 30,
                        overflow: 'hidden',
                        background: 'rgba(38, 34, 48, 0.58)',
                        border: '0.5px solid rgba(255,255,255,0.2)',
                      }}
                    >
                      <div
                        style={{
                          position: 'absolute',
                          left: 0,
                          right: 0,
                          bottom: 0,
                          height: `${volumePct.toFixed(2)}%`,
                          background: '#FFFFFF',
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          left: '50%',
                          bottom: 16,
                          transform: 'translateX(-50%)',
                          zIndex: 2,
                        }}
                      >
                        <CcSpeakerSvg level={volumePct} size={22} />
                      </div>
                    </div>
                  </div>
                </div>

                {/* Bottom Quick-Toggle Rows (2 rows of 4 translucent iOS 18 circles) */}
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                  {[
                    <CcFlashlightSvg key="fl" />,
                    <CcTimerSvg key="tm" />,
                    <CcCalculatorSvg key="ca" />,
                    <CcCameraSvg key="cm" />,
                  ].map((ic, idx) => (
                    <div
                      key={idx}
                      style={{
                        height: 68,
                        borderRadius: '50%',
                        background: 'rgba(38, 34, 48, 0.58)',
                        border: '0.5px solid rgba(255,255,255,0.16)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {ic}
                    </div>
                  ))}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, 1fr)', gap: 12 }}>
                  <div
                    style={{
                      height: 68,
                      borderRadius: '50%',
                      background: 'rgba(255, 255, 255, 0.92)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <CcRecordSvg size={26} />
                  </div>
                  {[
                    <CcBatteryLowSvg key="bt" />,
                    <CcQrSvg key="qr" />,
                    <CcAccessibilitySvg key="ac" />,
                  ].map((ic, idx) => (
                    <div
                      key={idx}
                      style={{
                        height: 68,
                        borderRadius: '50%',
                        background: 'rgba(38, 34, 48, 0.58)',
                        border: '0.5px solid rgba(255,255,255,0.16)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      {ic}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Smooth Capped Dark Dimming Veil synced with Brightness Slider */}
            {dndDimOpacity > 0.002 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: '#000000',
                  opacity: dndDimOpacity,
                  zIndex: 35,
                  pointerEvents: 'none',
                }}
              />
            )}
          </>
        )
      })()}

      {/* Native iOS 18 Telegram Push Notification Overlay (works across all modes) */}
      <NativeTelegramPushBanner config={telegramPush} timeSec={timeSec} scale={1} />

      {/* iOS Home Indicator */}
      <div
        style={{
          position: 'absolute',
          bottom: 8,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 122,
          height: 4,
          borderRadius: 999,
          background: 'rgba(255, 255, 255, 0.36)',
          zIndex: 65,
          pointerEvents: 'none',
        }}
      />
    </div>
  )
}
