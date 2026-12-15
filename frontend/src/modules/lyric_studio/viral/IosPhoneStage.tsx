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
  CcMoonSvg,
  CcSpeakerSvg,
  CcSunSvg,
  MediaNextSvg,
  MediaPauseSvg,
  MediaPrevSvg,
  ShazamLogoSvg,
  ShazamMiniBadgeSvg,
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

/** Sample dominant dark-rich & vibrant accent colors from album artwork */
function useCoverPalette(coverUrl: string): { ambientRgb: string; cardTintRgb: string } {
  const [pal, setPal] = useState({
    ambientRgb: '48, 32, 74',
    cardTintRgb: '140, 62, 24',
  })

  useEffect(() => {
    const resolved = resolveMediaUrl(coverUrl)
    if (!resolved) {
      setPal({ ambientRgb: '48, 32, 74', cardTintRgb: '140, 62, 24' })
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
          const ar = Math.max(20, Math.min(115, Math.round(r * 0.55)))
          const ag = Math.max(18, Math.min(105, Math.round(g * 0.5)))
          const ab = Math.max(24, Math.min(125, Math.round(b * 0.58)))
          const tr = Math.max(46, Math.min(195, Math.round(r * 0.88)))
          const tg = Math.max(32, Math.min(155, Math.round(g * 0.76)))
          const tb = Math.max(28, Math.min(180, Math.round(b * 0.84)))
          setPal({
            ambientRgb: `${ar}, ${ag}, ${ab}`,
            cardTintRgb: `${tr}, ${tg}, ${tb}`,
          })
        }
      } catch {
        // Fallback keeps clean dark palette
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
  size: number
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
        border: '1px solid rgba(255,255,255,0.12)',
        boxShadow: shadow || '0 20px 44px rgba(0,0,0,0.52)',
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

/** Smooth 4-bar deterministic live audio equalizer */
const LiveEqBars: React.FC<{ timeSec: number; color?: string; height?: number }> = ({
  timeSec,
  color = '#FFFFFF',
  height = 14,
}) => (
  <div style={{ display: 'flex', alignItems: 'flex-end', gap: 2.5, height, flexShrink: 0 }}>
    {[0, 1, 2, 3].map((i) => {
      const wave = 0.28 + 0.72 * Math.abs(Math.sin(timeSec * (5.2 + i * 1.1) + i * 1.45))
      const h = Math.max(3, Math.round(height * wave))
      return (
        <span
          key={i}
          style={{
            width: 2.5,
            height: h,
            borderRadius: 99,
            background: color,
            display: 'block',
          }}
        />
      )
    })}
  </div>
)

/** Clean full-bleed Apple ambient blurred cover backdrop */
const AmbientBackdrop: React.FC<{ coverUrl?: string; ambientRgb: string }> = ({ coverUrl, ambientRgb }) => {
  const coverResolved = resolveMediaUrl(coverUrl)
  return (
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
            filter: 'blur(54px) saturate(145%) brightness(0.40)',
            transform: 'scale(1.28)',
          }}
        />
      ) : (
        <div
          style={{
            width: '100%',
            height: '100%',
            background: `radial-gradient(circle at 50% 35%, rgba(${ambientRgb}, 0.55), #07080C 72%)`,
          }}
        />
      )}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background:
            'radial-gradient(ellipse at 50% 42%, rgba(0,0,0,0.08) 0%, rgba(5,6,10,0.72) 100%)',
        }}
      />
    </div>
  )
}

/**
 * Clean Apple-inspired frosted-glass Track Card (used in Month=Track & Do Not Disturb).
 * True 1:1 square artwork, active Pause state + live equalizer + ticking progress bar.
 */
const AppleTrackCard: React.FC<{
  coverUrl?: string
  title: string
  artist: string
  explicit?: boolean
  elapsedSec: number
  durationSec?: number
  timeSec: number
  artSize?: number
}> = ({
  coverUrl,
  title,
  artist,
  explicit = false,
  elapsedSec,
  durationSec = 176,
  timeSec,
  artSize = 248,
}) => {
  const pct = clamp01(elapsedSec / Math.max(1, durationSec))
  const remaining = Math.max(0, durationSec - elapsedSec)

  return (
    <div
      style={{
        width: '100%',
        borderRadius: 28,
        padding: '20px 20px 22px',
        background: 'rgba(22, 22, 26, 0.72)',
        backdropFilter: 'blur(28px) saturate(180%)',
        WebkitBackdropFilter: 'blur(28px) saturate(180%)',
        border: '1px solid rgba(255, 255, 255, 0.14)',
        boxShadow:
          'inset 0 1px 0 rgba(255,255,255,0.16), 0 26px 56px rgba(0, 0, 0, 0.52)',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
      }}
    >
      <CoverArtBox coverUrl={coverUrl} size={artSize} radius={18} />

      {/* Track Title + Artist + Live Playing Equalizer */}
      <div
        style={{
          width: '100%',
          marginTop: 18,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div style={{ minWidth: 0, flex: 1 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                fontFamily: IOS_FONT_DISPLAY,
                fontWeight: 700,
                fontSize: 19,
                lineHeight: 1.2,
                letterSpacing: '-0.02em',
                color: '#FFFFFF',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {renderWithAppleEmojis(title || 'Без названия')}
            </span>
            {explicit && (
              <span
                style={{
                  fontFamily: IOS_FONT_TEXT,
                  fontSize: 9.5,
                  fontWeight: 700,
                  color: 'rgba(255,255,255,0.75)',
                  background: 'rgba(255,255,255,0.14)',
                  borderRadius: 4,
                  padding: '1px 4px',
                  lineHeight: 1.25,
                  flexShrink: 0,
                }}
              >
                E
              </span>
            )}
          </div>
          <div
            style={{
              marginTop: 3,
              fontFamily: IOS_FONT_TEXT,
              fontWeight: 500,
              fontSize: 14,
              lineHeight: 1.25,
              color: 'rgba(255, 255, 255, 0.68)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {renderWithAppleEmojis(artist || 'Исполнитель')}
          </div>
        </div>
        <LiveEqBars timeSec={timeSec} color="rgba(255,255,255,0.88)" height={14} />
      </div>

      {/* Smooth Progress Bar */}
      <div style={{ width: '100%', marginTop: 16 }}>
        <div
          style={{
            width: '100%',
            height: 4,
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.18)',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              width: `${(pct * 100).toFixed(2)}%`,
              height: '100%',
              borderRadius: 999,
              background: '#FFFFFF',
            }}
          />
        </div>
        <div
          style={{
            marginTop: 6,
            display: 'flex',
            justifyContent: 'space-between',
            fontFamily: IOS_FONT_TEXT,
            fontSize: 11,
            fontWeight: 500,
            fontVariantNumeric: 'tabular-nums',
            color: 'rgba(255, 255, 255, 0.54)',
          }}
        >
          <span>{fmtMinSec(elapsedSec)}</span>
          <span>-{fmtMinSec(remaining)}</span>
        </div>
      </div>

      {/* Clean Active Playing Controls (Prev / Active Pause / Next) */}
      <div
        style={{
          marginTop: 12,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 32,
        }}
      >
        <MediaPrevSvg size={22} color="rgba(255,255,255,0.78)" />
        <div
          style={{
            width: 48,
            height: 48,
            borderRadius: '50%',
            background: '#FFFFFF',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 8px 20px rgba(0,0,0,0.34)',
          }}
        >
          <MediaPauseSvg size={22} color="#121214" />
        </div>
        <MediaNextSvg size={22} color="rgba(255,255,255,0.78)" />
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
 * Clean full-bleed 360×640 logical 9:16 (1080×1920 at 3x) Apple-inspired stage.
 * NO fake iPhone bezels, NO fake status bar, NO Dynamic Island, NO home bar, NO Yandex Music.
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

  // Brightness dimming veil for DND mode (capped at 0.42 so card stays clearly visible)
  const dndDimOpacity = (() => {
    if (mode !== 'dnd') return 0
    const s = dndConfig.rampStartSec
    const e = Math.max(s + 0.3, dndConfig.rampEndSec)
    const targetDim = Math.min(0.42, Math.max(0.1, (dndConfig.targetDimPct || 40) / 100))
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
      {/* ================================================================= */}
      {/* MODE 1: 🗓 Месяц = Трек (Clean Full-Frame Apple Motion Edit)      */}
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

        return (
          <>
            <AmbientBackdrop coverUrl={slot?.coverUrl} ambientRgb={palette.ambientRgb} />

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
                    border: '1px solid rgba(255,255,255,0.18)',
                    fontFamily: IOS_FONT_TEXT,
                    fontSize: 11,
                    fontWeight: 600,
                    letterSpacing: '0.08em',
                    textTransform: 'uppercase',
                    color: 'rgba(255,255,255,0.84)',
                    marginBottom: 16,
                  }}
                >
                  {monthConfig.artistName || 'ARTIST'} · 12 МЕСЯЦЕВ
                </div>
                <div
                  style={{
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 27,
                    lineHeight: 1.2,
                    letterSpacing: '-0.025em',
                    color: '#FFFFFF',
                    textShadow: '0 8px 30px rgba(0,0,0,0.65)',
                  }}
                >
                  {renderWithAppleEmojis(monthConfig.topTitle || 'Какая ты песня по месяцу рождения?')}
                </div>
              </div>
            ) : (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 15,
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '28px 24px 32px',
                  gap: 16,
                }}
              >
                <div
                  style={{
                    textAlign: 'center',
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 18,
                    lineHeight: 1.24,
                    letterSpacing: '-0.02em',
                    color: '#FFFFFF',
                    textShadow: '0 4px 18px rgba(0,0,0,0.55)',
                    padding: '0 8px',
                  }}
                >
                  {renderWithAppleEmojis(monthConfig.topTitle || 'Какая ты песня по месяцу рождения?')}
                </div>

                {/* Month Pill */}
                <div
                  style={{
                    padding: '7px 20px',
                    borderRadius: 999,
                    background: 'rgba(255, 255, 255, 0.14)',
                    backdropFilter: 'blur(20px)',
                    WebkitBackdropFilter: 'blur(20px)',
                    border: '1px solid rgba(255, 255, 255, 0.24)',
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 14,
                    letterSpacing: '0.1em',
                    textTransform: 'uppercase',
                    color: '#FFFFFF',
                    transform: `scale(${(0.88 + 0.12 * pillSpring).toFixed(4)})`,
                    opacity: clamp01(localT / 0.18),
                  }}
                >
                  {renderWithAppleEmojis((slot?.month || 'ЯНВАРЬ').toUpperCase())}
                </div>

                {/* Clean Apple Track Card */}
                <div
                  style={{
                    width: '100%',
                    opacity: cardOpacity,
                    transform: `scale(${cardScale.toFixed(4)})`,
                    willChange: 'transform, opacity',
                  }}
                >
                  <AppleTrackCard
                    coverUrl={slot?.coverUrl}
                    title={slot?.title || `Трек #${idx + 1}`}
                    artist={slot?.artist || monthConfig.artistName || 'Исполнитель'}
                    elapsedSec={(slot?.startSec || 25) + localT}
                    timeSec={timeSec}
                    artSize={232}
                  />
                </div>
              </div>
            )}
          </>
        )
      })()}

      {/* ================================================================= */}
      {/* MODE 2: 🔍 Shazam POV (Official Shazam Logo -> Live Playing Card) */}
      {/* NO Yandex Music transition! Plays actively inside Shazam Card.    */}
      {/* ================================================================= */}
      {mode === 'shazam' && (() => {
        const revealT = Math.max(1.8, shazamConfig.revealTimeSec || 4.0)
        const searchT = Math.min(revealT - 0.5, Math.max(1.2, shazamConfig.searchingStartSec || 3.0))
        const inListening = timeSec < revealT
        const isSearching = timeSec >= searchT && timeSec < revealT
        const afterReveal = Math.max(0, timeSec - revealT)
        const matchSpring = appleSpring(afterReveal, 200, 22)
        const matchOpacity = clamp01(afterReveal / 0.28)
        const listeningFade = inListening ? 1 : clamp01(1 - afterReveal / 0.22)

        // Subtle tap bounce at 0.15s
        const tapBounce =
          timeSec < 0.35 ? 1 - 0.08 * Math.sin(clamp01(timeSec / 0.35) * Math.PI) : 1
        const breathe = 1 + 0.045 * Math.sin(timeSec * 4.4)
        const orbScale = tapBounce * breathe

        const elapsed = (shazamConfig.audioStartSec || 25) + afterReveal
        const trackDur = 178
        const progressPct = clamp01(elapsed / trackDur)

        return (
          <>
            {/* Phase 1 & 2: Listening / Searching */}
            {listeningFade > 0.01 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 12,
                  opacity: listeningFade,
                  background:
                    'radial-gradient(circle at 50% 42%, rgba(0, 122, 255, 0.22) 0%, #050910 56%, #030509 100%)',
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '0 28px',
                }}
              >
                {/* Sonar Rings + Official Shazam Orb */}
                <div
                  style={{
                    position: 'relative',
                    width: 240,
                    height: 240,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                  }}
                >
                  {[0, 1, 2].map((ringIdx) => {
                    const phase = (timeSec * 0.52 + ringIdx / 3) % 1
                    const rScale = 0.56 + phase * 1.15
                    const rAlpha = (1 - phase) * (isSearching ? 0.42 : 0.32)
                    return (
                      <div
                        key={ringIdx}
                        style={{
                          position: 'absolute',
                          width: 196,
                          height: 196,
                          borderRadius: '50%',
                          border: '1.5px solid rgba(18, 168, 255, 0.55)',
                          background: 'rgba(0, 122, 255, 0.06)',
                          transform: `scale(${rScale.toFixed(4)})`,
                          opacity: rAlpha,
                        }}
                      />
                    )
                  })}

                  <div
                    style={{
                      width: 124,
                      height: 124,
                      borderRadius: '50%',
                      background: 'linear-gradient(180deg, #16A7FF 0%, #0066FF 100%)',
                      boxShadow:
                        '0 0 0 1px rgba(255,255,255,0.22), 0 18px 46px rgba(0, 102, 255, 0.52)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transform: `scale(${orbScale.toFixed(4)})`,
                    }}
                  >
                    <ShazamLogoSvg size={72} color="#FFFFFF" />
                  </div>
                </div>

                {/* Live Listening Mini Equalizer */}
                <div style={{ marginTop: 22, marginBottom: 14 }}>
                  <LiveEqBars timeSec={timeSec} color="rgba(255,255,255,0.88)" height={16} />
                </div>

                {/* Listening / Searching Text */}
                <div
                  style={{
                    fontFamily: IOS_FONT_DISPLAY,
                    fontWeight: 700,
                    fontSize: 22,
                    letterSpacing: '-0.02em',
                    color: '#FFFFFF',
                    textAlign: 'center',
                  }}
                >
                  {renderWithAppleEmojis(
                    isSearching
                      ? shazamConfig.searchingText || 'Поиск...'
                      : shazamConfig.listeningText || 'Слушаю музыку',
                  )}
                </div>

                {shazamConfig.showSubLabel && (
                  <div
                    style={{
                      marginTop: 8,
                      fontFamily: IOS_FONT_TEXT,
                      fontWeight: 400,
                      fontSize: 13.5,
                      lineHeight: 1.35,
                      color: 'rgba(255, 255, 255, 0.58)',
                      textAlign: 'center',
                      maxWidth: 260,
                    }}
                  >
                    {renderWithAppleEmojis(
                      isSearching
                        ? shazamConfig.searchingSubText || 'Подождите'
                        : shazamConfig.subLabel || 'Убедитесь, что устройство слышит песню',
                    )}
                  </div>
                )}
              </div>
            )}

            {/* Phase 3: Clean Shazam Match Card (Active Playing State, ZERO bottom clipping) */}
            {!inListening && (
              <>
                <AmbientBackdrop coverUrl={shazamConfig.coverUrl} ambientRgb={palette.cardTintRgb} />
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    zIndex: 18,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    padding: '28px 24px 34px',
                    opacity: matchOpacity,
                    transform: `translate3d(0, ${((1 - matchSpring) * 42).toFixed(2)}px, 0) scale(${(
                      0.95 +
                      0.05 * matchSpring
                    ).toFixed(4)})`,
                    willChange: 'transform, opacity',
                  }}
                >
                  {/* Frosted Shazam Result Card */}
                  <div
                    style={{
                      width: '100%',
                      borderRadius: 28,
                      padding: '18px 20px 22px',
                      background: `linear-gradient(180deg, rgba(${palette.cardTintRgb}, 0.44) 0%, rgba(16, 17, 22, 0.88) 62%, rgba(12, 13, 18, 0.94) 100%)`,
                      backdropFilter: 'blur(28px) saturate(180%)',
                      WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                      border: '1px solid rgba(255, 255, 255, 0.16)',
                      boxShadow:
                        'inset 0 1px 0 rgba(255,255,255,0.2), 0 28px 60px rgba(0, 0, 0, 0.58)',
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                    }}
                  >
                    {/* Top Shazam Match Header */}
                    <div
                      style={{
                        width: '100%',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        marginBottom: 14,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                        <ShazamMiniBadgeSvg size={18} />
                        <span
                          style={{
                            fontFamily: IOS_FONT_TEXT,
                            fontSize: 11.5,
                            fontWeight: 600,
                            letterSpacing: '0.06em',
                            textTransform: 'uppercase',
                            color: 'rgba(255,255,255,0.88)',
                          }}
                        >
                          Shazam Match
                        </span>
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '4px 10px',
                          borderRadius: 999,
                          background: 'rgba(255,255,255,0.12)',
                          border: '0.5px solid rgba(255,255,255,0.16)',
                        }}
                      >
                        <LiveEqBars timeSec={timeSec} color="#38BDF8" height={10} />
                        <span
                          style={{
                            fontFamily: IOS_FONT_TEXT,
                            fontSize: 10.5,
                            fontWeight: 600,
                            color: 'rgba(255,255,255,0.9)',
                          }}
                        >
                          Играет
                        </span>
                      </div>
                    </div>

                    {/* True 1:1 Square Artwork */}
                    <CoverArtBox coverUrl={shazamConfig.coverUrl} size={248} radius={18} />

                    {/* Track Title + Artist + Active Pause Button */}
                    <div
                      style={{
                        width: '100%',
                        marginTop: 18,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        gap: 12,
                      }}
                    >
                      <div style={{ minWidth: 0, flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          <span
                            style={{
                              fontFamily: IOS_FONT_DISPLAY,
                              fontWeight: 700,
                              fontSize: 21,
                              lineHeight: 1.2,
                              letterSpacing: '-0.02em',
                              color: '#FFFFFF',
                              whiteSpace: 'nowrap',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                            }}
                          >
                            {renderWithAppleEmojis(shazamConfig.title || 'Без названия')}
                          </span>
                          {shazamConfig.explicit && (
                            <span
                              style={{
                                fontFamily: IOS_FONT_TEXT,
                                fontSize: 9.5,
                                fontWeight: 700,
                                color: 'rgba(255,255,255,0.78)',
                                background: 'rgba(255,255,255,0.16)',
                                borderRadius: 4,
                                padding: '1px 4px',
                                lineHeight: 1.25,
                                flexShrink: 0,
                              }}
                            >
                              E
                            </span>
                          )}
                        </div>
                        <div
                          style={{
                            marginTop: 3,
                            fontFamily: IOS_FONT_TEXT,
                            fontWeight: 500,
                            fontSize: 14.5,
                            color: 'rgba(255, 255, 255, 0.72)',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {renderWithAppleEmojis(shazamConfig.artist || 'Исполнитель')}
                        </div>
                      </div>

                      {/* Active Playing Pause Circle */}
                      <div
                        style={{
                          width: 46,
                          height: 46,
                          borderRadius: '50%',
                          background: '#FFFFFF',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          boxShadow: '0 10px 24px rgba(0,0,0,0.42)',
                          flexShrink: 0,
                        }}
                      >
                        <MediaPauseSvg size={20} color="#121214" />
                      </div>
                    </div>

                    {/* Smooth Live Progress Bar */}
                    <div style={{ width: '100%', marginTop: 16 }}>
                      <div
                        style={{
                          width: '100%',
                          height: 4,
                          borderRadius: 999,
                          background: 'rgba(255, 255, 255, 0.18)',
                          overflow: 'hidden',
                        }}
                      >
                        <div
                          style={{
                            width: `${(progressPct * 100).toFixed(2)}%`,
                            height: '100%',
                            borderRadius: 999,
                            background: '#FFFFFF',
                          }}
                        />
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          display: 'flex',
                          justifyContent: 'space-between',
                          fontFamily: IOS_FONT_TEXT,
                          fontSize: 11,
                          fontWeight: 500,
                          fontVariantNumeric: 'tabular-nums',
                          color: 'rgba(255, 255, 255, 0.56)',
                        }}
                      >
                        <span>{fmtMinSec(elapsed)}</span>
                        <span>-{fmtMinSec(Math.max(0, trackDur - elapsed))}</span>
                      </div>
                    </div>

                    {/* Bottom Genre / Year Metadata (generous breathing room, zero clipping) */}
                    {shazamConfig.shazamGenreYear && (
                      <div
                        style={{
                          width: '100%',
                          marginTop: 12,
                          paddingTop: 10,
                          borderTop: '1px solid rgba(255,255,255,0.1)',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          fontFamily: IOS_FONT_TEXT,
                          fontSize: 11.5,
                          color: 'rgba(255, 255, 255, 0.62)',
                        }}
                      >
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {renderWithAppleEmojis(shazamConfig.shazamGenreYear)}
                        </span>
                        <span style={{ fontWeight: 600, color: 'rgba(255,255,255,0.82)', flexShrink: 0, marginLeft: 8 }}>
                          {shazamConfig.shazamCtaText || 'Shazam'}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </>
            )}
          </>
        )
      })()}

      {/* ================================================================= */}
      {/* MODE 3: 🌙 Не беспокоить (Minimalist Apple Track Card +           */}
      {/*         Top DND Pill + Dual Brightness & Volume Glass Sliders)    */}
      {/* NO fake 12-button Control Center, NO fake iPhone chrome!          */}
      {/* ================================================================= */}
      {mode === 'dnd' && (() => {
        const dndOn = timeSec >= dndConfig.dndTriggerSec
        const dndSpring = dndOn ? appleSpring(timeSec - dndConfig.dndTriggerSec, 260, 22) : 0

        const s = dndConfig.rampStartSec
        const e = Math.max(s + 0.3, dndConfig.rampEndSec)
        const rampP = timeSec <= s ? 0 : timeSec >= e ? 1 : easeAppleSheet((timeSec - s) / (e - s))

        const brightnessPct = 90 - 65 * rampP // 90% -> 25%
        const startVol = Math.max(5, Math.min(90, dndConfig.startVolumePct || 20))
        const endVol = Math.max(startVol + 5, Math.min(100, dndConfig.targetVolumePct || 100))
        const volumePct = startVol + (endVol - startVol) * rampP

        // Dual sliders appear smoothly at (rampStartSec - 0.35s) and gracefully fade out after (rampEndSec + 0.8s)
        const slidersInAt = Math.max(0.2, s - 0.35)
        const slidersOutAt = Math.max(e + 0.75, dndConfig.ccDismissSec || e + 0.8)
        const slidersInP = timeSec < slidersInAt ? 0 : easeAppleOut((timeSec - slidersInAt) / 0.36)
        const slidersOutP = timeSec <= slidersOutAt ? 0 : easeAppleOut((timeSec - slidersOutAt) / 0.48)
        const slidersOpacity = clamp01(slidersInP * (1 - slidersOutP))
        const slidersScale = 0.92 + 0.08 * slidersInP - 0.04 * slidersOutP

        return (
          <>
            <AmbientBackdrop coverUrl={dndConfig.coverUrl} ambientRgb={palette.ambientRgb} />

            {/* Top Minimalist Frosted Do Not Disturb Pill */}
            {dndOn && (
              <div
                style={{
                  position: 'absolute',
                  top: 30,
                  left: '50%',
                  zIndex: 28,
                  transform: `translate3d(-50%, ${((1 - dndSpring) * -28).toFixed(2)}px, 0) scale(${(
                    0.9 +
                    0.1 * dndSpring
                  ).toFixed(4)})`,
                  opacity: clamp01((timeSec - dndConfig.dndTriggerSec) / 0.2),
                  padding: '8px 16px',
                  borderRadius: 999,
                  background: 'rgba(28, 28, 34, 0.82)',
                  backdropFilter: 'blur(24px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(24px) saturate(180%)',
                  border: '1px solid rgba(255, 255, 255, 0.16)',
                  boxShadow: '0 14px 32px rgba(0, 0, 0, 0.45)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  whiteSpace: 'nowrap',
                }}
              >
                <CcMoonSvg size={16} color="#818CF8" />
                <span
                  style={{
                    fontFamily: IOS_FONT_TEXT,
                    fontWeight: 600,
                    fontSize: 13,
                    letterSpacing: '-0.01em',
                    color: '#FFFFFF',
                  }}
                >
                  {renderWithAppleEmojis(dndConfig.dndTitle || 'Не беспокоить')}
                </span>
                {dndConfig.dndSubLabel && (
                  <span
                    style={{
                      fontFamily: IOS_FONT_TEXT,
                      fontWeight: 500,
                      fontSize: 12,
                      color: 'rgba(255, 255, 255, 0.56)',
                    }}
                  >
                    · {renderWithAppleEmojis(dndConfig.dndSubLabel)}
                  </span>
                )}
              </div>
            )}

            {/* Centerpiece: Clean Apple Track Card */}
            <div
              style={{
                position: 'absolute',
                inset: 0,
                zIndex: 14,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                padding: '72px 24px 36px',
              }}
            >
              <AppleTrackCard
                coverUrl={dndConfig.coverUrl}
                title={dndConfig.title || 'Fever'}
                artist={dndConfig.artist || 'CUPSIZE'}
                explicit={dndConfig.explicit}
                elapsedSec={(dndConfig.audioStartSec || 20) + timeSec}
                timeSec={timeSec}
                artSize={248}
              />
            </div>

            {/* Smooth Capped Dark Dimming Veil synced with Brightness Slider */}
            {dndDimOpacity > 0.002 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: '#000000',
                  opacity: dndDimOpacity,
                  zIndex: 20,
                  pointerEvents: 'none',
                }}
              />
            )}

            {/* Minimalist Dual Apple Vertical Glass Sliders (ONLY Brightness + Volume, ZERO clutter!) */}
            {slidersOpacity > 0.01 && (
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 30,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  gap: 22,
                  background: `rgba(6, 7, 11, ${(0.34 * slidersOpacity).toFixed(3)})`,
                  backdropFilter: `blur(${(14 * slidersOpacity).toFixed(1)}px)`,
                  WebkitBackdropFilter: `blur(${(14 * slidersOpacity).toFixed(1)}px)`,
                  opacity: slidersOpacity,
                  transform: `scale(${slidersScale.toFixed(4)})`,
                  pointerEvents: 'none',
                }}
              >
                {/* Brightness Slider */}
                <div
                  style={{
                    position: 'relative',
                    width: 72,
                    height: 208,
                    borderRadius: 24,
                    background: 'rgba(34, 34, 40, 0.72)',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                    boxShadow: '0 24px 48px rgba(0, 0, 0, 0.55)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: `${brightnessPct.toFixed(2)}%`,
                      background: 'rgba(255, 255, 255, 0.94)',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 18,
                      left: 0,
                      right: 0,
                      display: 'flex',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <CcSunSvg size={24} color={brightnessPct > 22 ? '#18181B' : '#FFFFFF'} />
                  </div>
                </div>

                {/* Volume Slider */}
                <div
                  style={{
                    position: 'relative',
                    width: 72,
                    height: 208,
                    borderRadius: 24,
                    background: 'rgba(34, 34, 40, 0.72)',
                    border: '1px solid rgba(255, 255, 255, 0.18)',
                    boxShadow: '0 24px 48px rgba(0, 0, 0, 0.55)',
                    overflow: 'hidden',
                  }}
                >
                  <div
                    style={{
                      position: 'absolute',
                      left: 0,
                      right: 0,
                      bottom: 0,
                      height: `${volumePct.toFixed(2)}%`,
                      background: 'rgba(255, 255, 255, 0.94)',
                    }}
                  />
                  <div
                    style={{
                      position: 'absolute',
                      bottom: 18,
                      left: 0,
                      right: 0,
                      display: 'flex',
                      justifyContent: 'center',
                      alignItems: 'center',
                    }}
                  >
                    <CcSpeakerSvg level={volumePct} size={24} />
                  </div>
                </div>
              </div>
            )}
          </>
        )
      })()}

      {/* Native Telegram Push Notification Overlay (works across all modes) */}
      <NativeTelegramPushBanner config={telegramPush} timeSec={timeSec} scale={1} />
    </div>
  )
}
