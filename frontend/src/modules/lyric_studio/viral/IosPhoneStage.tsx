import React from 'react'
import {
  appleSpring,
  clamp01,
  easeAppleOut,
  easeAppleSheet,
  IOS_FONT_DISPLAY,
  IOS_FONT_TEXT,
  IOS_ICONS,
  renderWithAppleEmojis,
} from '../../../utils/iosAssets'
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
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:') || url.startsWith('blob:')) {
    return url
  }
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

function fmtMmSs(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

interface MobilePlayerCardProps {
  title: string
  artist: string
  coverUrl: string
  progressPct: number
  elapsedSec: number
  remainingSec: number
  style?: React.CSSProperties
}

/**
 * Clean Unbranded Mobile Player Card (strictly NO Spotify or third-party branding).
 */
const MobilePlayerCard: React.FC<MobilePlayerCardProps> = React.memo(
  ({ title, artist, coverUrl, progressPct, elapsedSec, remainingSec, style }) => {
    const resolvedCover = resolveMediaUrl(coverUrl)
    return (
      <div
        style={{
          width: 312,
          borderRadius: 24,
          padding: 18,
          background: 'rgba(28, 28, 30, 0.72)',
          backdropFilter: 'blur(28px) saturate(180%)',
          WebkitBackdropFilter: 'blur(28px) saturate(180%)',
          border: '0.5px solid rgba(255, 255, 255, 0.16)',
          boxShadow: 'inset 0 0.5px 0 rgba(255, 255, 255, 0.22), 0 18px 40px rgba(0, 0, 0, 0.45)',
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          willChange: 'transform, opacity',
          ...style,
        }}
      >
        <div
          style={{
            width: '100%',
            aspectRatio: '1 / 1',
            borderRadius: 16,
            overflow: 'hidden',
            background: 'linear-gradient(145deg, #252734, #14151c)',
            boxShadow: '0 14px 32px rgba(0,0,0,0.48)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {resolvedCover ? (
            <img
              src={resolvedCover}
              alt=""
              draggable={false}
              style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
            />
          ) : (
            <div
              style={{
                width: 64,
                height: 64,
                borderRadius: 18,
                background: 'rgba(255,255,255,0.06)',
                border: '0.5px solid rgba(255,255,255,0.12)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontFamily: IOS_FONT_DISPLAY,
                fontSize: 22,
                fontWeight: 700,
                color: 'rgba(255,255,255,0.45)',
              }}
            >
              ♪
            </div>
          )}
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 3, padding: '0 2px' }}>
          <div
            style={{
              fontFamily: IOS_FONT_DISPLAY,
              fontWeight: 700,
              fontSize: 18,
              lineHeight: 1.2,
              letterSpacing: '-0.02em',
              color: '#FFFFFF',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {renderWithAppleEmojis(title || 'Untitled Track')}
          </div>
          <div
            style={{
              fontFamily: IOS_FONT_TEXT,
              fontWeight: 500,
              fontSize: 14,
              lineHeight: 1.25,
              letterSpacing: '-0.01em',
              color: 'rgba(255, 255, 255, 0.68)',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {renderWithAppleEmojis(artist || 'Artist')}
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, padding: '0 2px' }}>
          <div
            style={{
              width: '100%',
              height: 3.5,
              borderRadius: 999,
              background: 'rgba(255, 255, 255, 0.18)',
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${Math.max(2, Math.min(100, progressPct)).toFixed(2)}%`,
                borderRadius: 999,
                background: '#FFFFFF',
              }}
            />
          </div>
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              fontFamily: IOS_FONT_TEXT,
              fontSize: 10.5,
              fontWeight: 500,
              fontVariantNumeric: 'tabular-nums',
              color: 'rgba(255, 255, 255, 0.48)',
            }}
          >
            <span>{fmtMmSs(elapsedSec)}</span>
            <span>-{fmtMmSs(remainingSec)}</span>
          </div>
        </div>

        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 36,
            padding: '2px 0',
          }}
        >
          <img src={IOS_ICONS.prev} alt="" draggable={false} style={{ width: 22, height: 18, opacity: 0.9 }} />
          <img src={IOS_ICONS.pause} alt="" draggable={false} style={{ width: 24, height: 24 }} />
          <img src={IOS_ICONS.next} alt="" draggable={false} style={{ width: 22, height: 18, opacity: 0.9 }} />
        </div>
      </div>
    )
  },
)

export interface IosPhoneStageProps {
  mode: ViralModeId
  monthConfig: MonthTrackConfig
  shazamConfig: ShazamPovConfig
  dndConfig: DndModeConfig
  telegramPush: TelegramPushConfig
  timeSec: number
  /** Container display height in px (logical stage is 360x640, scaled cleanly) */
  displayHeight?: number
}

export const IosPhoneStage: React.FC<IosPhoneStageProps> = ({
  mode,
  monthConfig,
  shazamConfig,
  dndConfig,
  telegramPush,
  timeSec,
  displayHeight = 416,
}) => {
  const scaleFactor = displayHeight / 640
  const displayWidth = Math.round(360 * scaleFactor)

  const statusTime =
    mode === 'month'
      ? monthConfig.statusTime
      : mode === 'shazam'
      ? shazamConfig.statusTime
      : dndConfig.statusTime

  // Compute current active backdrop cover + opacity
  let backdropCover = ''
  let backdropOpacity = 1
  let shazamListening = false

  if (mode === 'month') {
    const intro = Math.max(0, monthConfig.introSec || 0)
    const clip = Math.max(0.6, monthConfig.clipDurationSec || 1.6)
    const rel = Math.max(0, timeSec - intro)
    const idx = Math.min(Math.max(0, monthConfig.months.length - 1), Math.floor(rel / clip))
    backdropCover = monthConfig.months[idx]?.coverUrl || ''
    backdropOpacity = timeSec < intro ? 0.65 : 1
  } else if (mode === 'shazam') {
    backdropCover = shazamConfig.coverUrl
    shazamListening = timeSec < shazamConfig.revealTimeSec
    if (shazamListening) {
      backdropOpacity = 0.25
    } else {
      backdropOpacity = 0.25 + 0.75 * easeAppleOut((timeSec - shazamConfig.revealTimeSec) / 0.5)
    }
  } else {
    backdropCover = dndConfig.coverUrl
    backdropOpacity = 1
  }

  const resolvedBackdrop = resolveMediaUrl(backdropCover)

  return (
    <div
      style={{
        width: displayWidth,
        height: displayHeight,
        position: 'relative',
        overflow: 'hidden',
        borderRadius: Math.round(28 * scaleFactor),
        border: '1px solid rgba(255,255,255,0.14)',
        boxShadow: '0 22px 54px rgba(0,0,0,0.68)',
        background: '#06070B',
        flexShrink: 0,
      }}
    >
      <div
        style={{
          width: 360,
          height: 640,
          position: 'relative',
          overflow: 'hidden',
          transform: `scale(${scaleFactor})`,
          transformOrigin: 'top left',
          background: '#08090D',
          fontFamily: IOS_FONT_TEXT,
          color: '#FFFFFF',
          userSelect: 'none',
        }}
      >
        {/* Dynamic Ambient Blurred Artwork Backdrop */}
        <div style={{ position: 'absolute', inset: -40, overflow: 'hidden', zIndex: 0 }}>
          {resolvedBackdrop ? (
            <img
              src={resolvedBackdrop}
              alt=""
              draggable={false}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                filter: 'blur(55px) saturate(140%) brightness(0.42)',
                transform: 'scale(1.25)',
                opacity: backdropOpacity,
              }}
            />
          ) : (
            <div
              style={{
                width: '100%',
                height: '100%',
                background: 'radial-gradient(circle at 30% 25%, #272c45 0%, #10121a 55%, #06070a 100%)',
              }}
            />
          )}
        </div>
        <div
          style={{
            position: 'absolute',
            inset: 0,
            background: 'radial-gradient(circle at 50% 42%, rgba(0,0,0,0.08) 0%, rgba(0,0,0,0.58) 100%)',
            zIndex: 1,
          }}
        />

        {/* iOS Status Bar + Dynamic Island (exact 44px height) */}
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
            zIndex: 30,
          }}
        >
          <div
            style={{
              fontFamily: IOS_FONT_TEXT,
              fontWeight: 600,
              fontSize: 13.5,
              letterSpacing: '-0.01em',
              fontVariantNumeric: 'tabular-nums',
              width: 64,
            }}
          >
            {statusTime || '03:17'}
          </div>

          <div
            style={{
              position: 'absolute',
              left: '50%',
              top: 8,
              transform: 'translate3d(-50%, 0, 0)',
              width: 96,
              height: 28,
              borderRadius: 999,
              background: '#000000',
              boxShadow: '0 2px 10px rgba(0,0,0,0.6), inset 0 0.5px 0 rgba(255,255,255,0.08)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              padding: '0 10px',
            }}
          >
            <div
              style={{
                width: 8,
                height: 8,
                borderRadius: '50%',
                background: 'radial-gradient(circle at 35% 35%, #1d2842 0%, #090b12 75%)',
              }}
            />
            {shazamListening && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 2, height: 12 }}>
                {[0, 1, 2, 3].map((b) => (
                  <div
                    key={b}
                    style={{
                      width: 2,
                      borderRadius: 2,
                      background: '#38BDF8',
                      height: 3 + Math.abs(Math.sin(timeSec * 9.5 + b * 1.4)) * 9,
                    }}
                  />
                ))}
              </div>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
            <img src={IOS_ICONS.signal} alt="" style={{ width: 15, height: 10 }} />
            <span style={{ fontSize: 10.5, fontWeight: 600, letterSpacing: '-0.02em' }}>5G</span>
            <img src={IOS_ICONS.wifi} alt="" style={{ width: 14, height: 10 }} />
            <img src={IOS_ICONS.battery} alt="" style={{ width: 23, height: 11 }} />
          </div>
        </div>

        {/* MODE 1: Месяц = Трек */}
        {mode === 'month' && (() => {
          const intro = Math.max(0, monthConfig.introSec || 0)
          const clip = Math.max(0.6, monthConfig.clipDurationSec || 1.6)
          const months = monthConfig.months
          const inIntro = timeSec < intro
          const rel = Math.max(0, timeSec - intro)
          const idx = Math.min(Math.max(0, months.length - 1), Math.floor(rel / clip))
          const localT = rel - idx * clip
          const slot = months[idx] || months[0]

          const pillSpring = appleSpring(localT, 340, 22)
          const cardEase = easeAppleOut(localT / Math.min(0.45, clip))
          const cardZoom = 1.04 - 0.04 * cardEase
          const introP = inIntro ? easeAppleOut(timeSec / Math.max(0.25, intro * 0.45)) : 1

          return (
            <div
              style={{
                position: 'absolute',
                inset: 0,
                padding: '58px 24px 28px 24px',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'space-between',
                zIndex: 10,
              }}
            >
              <div
                style={{
                  fontFamily: IOS_FONT_DISPLAY,
                  fontWeight: 700,
                  fontSize: 20,
                  lineHeight: 1.22,
                  letterSpacing: '-0.02em',
                  textAlign: 'center',
                  color: '#FFFFFF',
                  textShadow: '0 4px 18px rgba(0, 0, 0, 0.65)',
                  maxWidth: 312,
                  transform: inIntro
                    ? `translate3d(0, ${180 * (1 - introP * 0.15)}px, 0) scale(1.12)`
                    : 'translate3d(0, 0, 0) scale(1)',
                }}
              >
                {renderWithAppleEmojis(monthConfig.topTitle)}
              </div>

              {!inIntro && slot && (
                <>
                  <div
                    style={{
                      padding: '7px 18px',
                      borderRadius: 999,
                      background: 'rgba(28, 28, 30, 0.72)',
                      backdropFilter: 'blur(24px) saturate(180%)',
                      WebkitBackdropFilter: 'blur(24px) saturate(180%)',
                      border: '0.5px solid rgba(255, 255, 255, 0.22)',
                      boxShadow: 'inset 0 0.5px 0 rgba(255,255,255,0.28), 0 10px 26px rgba(0,0,0,0.4)',
                      fontFamily: IOS_FONT_DISPLAY,
                      fontWeight: 700,
                      fontSize: 14,
                      letterSpacing: '0.08em',
                      textTransform: 'uppercase',
                      color: '#FFFFFF',
                      opacity: clamp01(localT / 0.12),
                      transform: `translate3d(0, ${(1 - pillSpring) * -10}px, 0) scale(${0.86 + 0.14 * pillSpring})`,
                    }}
                  >
                    {renderWithAppleEmojis(slot.month)}
                  </div>

                  <MobilePlayerCard
                    title={slot.title}
                    artist={slot.artist}
                    coverUrl={slot.coverUrl}
                    progressPct={20 + (localT / clip) * 55}
                    elapsedSec={(slot.startSec || 0) + localT}
                    remainingSec={Math.max(5, 190 - ((slot.startSec || 0) + localT))}
                    style={{
                      opacity: clamp01(localT / 0.1),
                      transform: `translate3d(0, 0, 0) scale(${cardZoom.toFixed(4)})`,
                    }}
                  />
                </>
              )}
            </div>
          )
        })()}

        {/* MODE 2: Shazam POV */}
        {mode === 'shazam' && (() => {
          const rev = shazamConfig.revealTimeSec
          const listening = timeSec < rev
          const dt = Math.max(0, timeSec - rev)
          const orbOut = listening ? 0 : easeAppleOut(dt / 0.34)
          const breathe = 1.0 + 0.035 * (1 - Math.cos(timeSec * 2.8))
          const sp = listening ? 0 : appleSpring(dt, 260, 22)
          const cardOp = listening ? 0 : clamp01(dt / 0.22)
          const dur = Math.max(4, shazamConfig.totalDurationSec)

          return (
            <>
              {orbOut < 0.99 && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    flexDirection: 'column',
                    alignItems: 'center',
                    justifyContent: 'center',
                    zIndex: 12,
                    opacity: Math.max(0, 1 - orbOut * 1.3),
                    transform: `translate3d(0, 0, 0) scale(${(1 - orbOut * 0.32).toFixed(4)})`,
                  }}
                >
                  <div
                    style={{
                      position: 'relative',
                      width: 144,
                      height: 144,
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    {[0, 1, 2].map((i) => {
                      const phase = (timeSec * 0.58 + i / 3) % 1
                      const sc = 0.96 + phase * 1.45
                      const op = (1 - phase) * (1 - phase) * 0.72
                      return (
                        <div
                          key={i}
                          style={{
                            position: 'absolute',
                            width: 120,
                            height: 120,
                            borderRadius: '50%',
                            border: '1.5px solid rgba(56, 174, 255, 0.55)',
                            background: 'radial-gradient(circle, rgba(0, 136, 255, 0.14) 0%, rgba(0, 136, 255, 0.02) 70%)',
                            transform: `translate3d(0,0,0) scale(${sc.toFixed(4)})`,
                            opacity: op,
                          }}
                        />
                      )
                    })}
                    <img
                      src={IOS_ICONS.shazam}
                      alt="Shazam"
                      draggable={false}
                      style={{
                        position: 'relative',
                        zIndex: 2,
                        width: 112,
                        height: 112,
                        borderRadius: '50%',
                        boxShadow: '0 16px 42px rgba(0, 110, 255, 0.45), inset 0 1px 1px rgba(255,255,255,0.35)',
                        transform: `translate3d(0,0,0) scale(${breathe.toFixed(4)})`,
                      }}
                    />
                  </div>
                  <div
                    style={{
                      marginTop: 30,
                      fontFamily: IOS_FONT_DISPLAY,
                      fontWeight: 600,
                      fontSize: 20,
                      letterSpacing: '-0.02em',
                    }}
                  >
                    {renderWithAppleEmojis(shazamConfig.listeningText)}
                  </div>
                  {shazamConfig.showSubLabel && shazamConfig.subLabel && (
                    <div
                      style={{
                        marginTop: 8,
                        fontSize: 12.5,
                        color: 'rgba(255,255,255,0.58)',
                        textAlign: 'center',
                        maxWidth: 260,
                        lineHeight: 1.35,
                      }}
                    >
                      {renderWithAppleEmojis(shazamConfig.subLabel)}
                    </div>
                  )}
                </div>
              )}

              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '56px 24px 28px 24px',
                  zIndex: 10,
                  opacity: cardOp,
                  transform: `translate3d(0, ${((1 - sp) * 32).toFixed(2)}px, 0) scale(${(0.84 + 0.16 * sp).toFixed(4)})`,
                }}
              >
                <MobilePlayerCard
                  title={shazamConfig.title}
                  artist={shazamConfig.artist}
                  coverUrl={shazamConfig.coverUrl}
                  progressPct={15 + (timeSec / dur) * 65}
                  elapsedSec={(shazamConfig.startSec || 0) + timeSec}
                  remainingSec={Math.max(5, 195 - ((shazamConfig.startSec || 0) + timeSec))}
                />
              </div>
            </>
          )
        })()}

        {/* MODE 3: Не беспокоить (DND + Brightness Dim + Synced Volume Ramp) */}
        {mode === 'dnd' && (() => {
          const dur = Math.max(4, dndConfig.totalDurationSec)
          const dndDt = timeSec - dndConfig.dndTriggerSec
          const dndSp = dndDt >= 0 ? appleSpring(dndDt, 270, 23) : 0
          const dndOp = dndDt >= 0 ? clamp01(dndDt / 0.18) : 0

          const rs = dndConfig.rampStartSec
          const re = Math.max(rs + 0.4, dndConfig.rampEndSec)
          const enterStart = Math.max(0, rs - 0.42)
          const exitStart = re + 0.85
          const exitEnd = exitStart + 0.42

          let sliderVis = 0
          let sliderScale = 0.9
          let sliderY = 18
          if (timeSec >= enterStart && timeSec < exitEnd) {
            if (timeSec < rs) {
              const p = easeAppleSheet((timeSec - enterStart) / Math.max(0.01, rs - enterStart))
              sliderVis = p
              sliderScale = 0.9 + 0.1 * p
              sliderY = (1 - p) * 18
            } else if (timeSec <= exitStart) {
              sliderVis = 1
              sliderScale = 1
              sliderY = 0
            } else {
              const p = easeAppleSheet((timeSec - exitStart) / Math.max(0.01, exitEnd - exitStart))
              sliderVis = 1 - p
              sliderScale = 1 - 0.08 * p
              sliderY = p * 14
            }
          }

          const rampP = timeSec <= rs ? 0 : timeSec >= re ? 1 : easeAppleOut((timeSec - rs) / (re - rs))
          const brightPct = 85 - 50 * rampP
          const volPct = dndConfig.startVolumePct + (dndConfig.targetVolumePct - dndConfig.startVolumePct) * rampP
          const dimAlpha = (Math.min(62, dndConfig.targetDimPct) / 100) * rampP

          return (
            <>
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  padding: '56px 24px 28px 24px',
                  zIndex: 10,
                }}
              >
                <MobilePlayerCard
                  title={dndConfig.title}
                  artist={dndConfig.artist}
                  coverUrl={dndConfig.coverUrl}
                  progressPct={18 + (timeSec / dur) * 62}
                  elapsedSec={(dndConfig.startSec || 0) + timeSec}
                  remainingSec={Math.max(5, 195 - ((dndConfig.startSec || 0) + timeSec))}
                />
              </div>

              {/* Smooth Screen Dimming Overlay (capped so player stays stylishly readable) */}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: '#000000',
                  opacity: dimAlpha,
                  pointerEvents: 'none',
                  zIndex: 16,
                }}
              />

              {/* Focus / Do Not Disturb Pill */}
              <div
                style={{
                  position: 'absolute',
                  top: 52,
                  left: '50%',
                  transform: `translate3d(-50%, ${((1 - dndSp) * -56).toFixed(2)}px, 0) scale(${(0.9 + 0.1 * dndSp).toFixed(4)})`,
                  opacity: dndOp,
                  padding: '8px 16px',
                  borderRadius: 999,
                  background: 'rgba(28, 28, 30, 0.84)',
                  backdropFilter: 'blur(28px) saturate(180%)',
                  WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                  border: '0.5px solid rgba(255, 255, 255, 0.18)',
                  boxShadow: '0 14px 34px rgba(0, 0, 0, 0.5), inset 0 0.5px 0 rgba(255,255,255,0.22)',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  zIndex: 22,
                  whiteSpace: 'nowrap',
                }}
              >
                <img src={IOS_ICONS.dndMoon} alt="" style={{ width: 16, height: 16 }} />
                <span style={{ fontWeight: 600, fontSize: 13, letterSpacing: '-0.01em', color: '#FFFFFF' }}>
                  {renderWithAppleEmojis(dndConfig.dndTitle)}
                </span>
                <span style={{ color: 'rgba(255,255,255,0.35)' }}>•</span>
                <span style={{ fontWeight: 500, fontSize: 12, color: '#8E8CF7' }}>
                  {renderWithAppleEmojis(dndConfig.dndSubLabel)}
                </span>
              </div>

              {/* Control Center Sliders (Brightness Down + Volume Up) */}
              {sliderVis > 0.01 && (
                <div
                  style={{
                    position: 'absolute',
                    inset: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    gap: 22,
                    zIndex: 24,
                    pointerEvents: 'none',
                    opacity: sliderVis,
                    transform: `translate3d(0, ${sliderY.toFixed(2)}px, 0) scale(${sliderScale.toFixed(4)})`,
                  }}
                >
                  {/* Brightness Slider */}
                  <div
                    style={{
                      position: 'relative',
                      width: 68,
                      height: 176,
                      borderRadius: 22,
                      overflow: 'hidden',
                      background: 'rgba(255, 255, 255, 0.18)',
                      backdropFilter: 'blur(28px) saturate(180%)',
                      WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                      border: '0.5px solid rgba(255, 255, 255, 0.22)',
                      boxShadow: '0 20px 44px rgba(0, 0, 0, 0.52)',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: `${brightPct.toFixed(2)}%`,
                        background: '#FFFFFF',
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        left: '50%',
                        bottom: 16,
                        transform: 'translateX(-50%)',
                        width: 24,
                        height: 24,
                        zIndex: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: brightPct > 24 ? '#1C1C1E' : '#FFFFFF',
                      }}
                    >
                      <svg width="22" height="22" viewBox="0 0 24 24" fill="none">
                        <circle cx="12" cy="12" r="4.6" fill="currentColor" />
                        <g stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                          <line x1="12" y1="2.2" x2="12" y2="4.6" />
                          <line x1="12" y1="19.4" x2="12" y2="21.8" />
                          <line x1="2.2" y1="12" x2="4.6" y2="12" />
                          <line x1="19.4" y1="12" x2="21.8" y2="12" />
                          <line x1="5.07" y1="5.07" x2="6.77" y2="6.77" />
                          <line x1="17.23" y1="17.23" x2="18.93" y2="18.93" />
                          <line x1="18.93" y1="5.07" x2="17.23" y2="6.77" />
                          <line x1="6.77" y1="17.23" x2="5.07" y2="18.93" />
                        </g>
                      </svg>
                    </div>
                  </div>

                  {/* Volume Slider */}
                  <div
                    style={{
                      position: 'relative',
                      width: 68,
                      height: 176,
                      borderRadius: 22,
                      overflow: 'hidden',
                      background: 'rgba(255, 255, 255, 0.18)',
                      backdropFilter: 'blur(28px) saturate(180%)',
                      WebkitBackdropFilter: 'blur(28px) saturate(180%)',
                      border: '0.5px solid rgba(255, 255, 255, 0.22)',
                      boxShadow: '0 20px 44px rgba(0, 0, 0, 0.52)',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: 0,
                        right: 0,
                        bottom: 0,
                        height: `${volPct.toFixed(2)}%`,
                        background: '#FFFFFF',
                      }}
                    />
                    <div
                      style={{
                        position: 'absolute',
                        left: '50%',
                        bottom: 16,
                        transform: 'translateX(-50%)',
                        width: 24,
                        height: 24,
                        zIndex: 2,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: volPct > 24 ? '#1C1C1E' : '#FFFFFF',
                      }}
                    >
                      <svg width="24" height="20" viewBox="0 0 28 24" fill="none">
                        <path
                          d="M2.5 9.2H6.4L11.8 4.4C12.5 3.8 13.5 4.3 13.5 5.2V18.8C13.5 19.7 12.5 20.2 11.8 19.6L6.4 14.8H2.5C1.7 14.8 1 14.1 1 13.3V10.7C1 9.9 1.7 9.2 2.5 9.2Z"
                          fill="currentColor"
                        />
                        <path d="M16.8 8.6C18.1 9.6 18.8 10.7 18.8 12C18.8 13.3 18.1 14.4 16.8 15.4" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                        <path d="M19.6 6.1C21.6 7.7 22.7 9.7 22.7 12C22.7 14.3 21.6 16.3 19.6 17.9" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                        <path d="M22.4 3.7C25.1 5.9 26.6 8.7 26.6 12C26.6 15.3 25.1 18.1 22.4 20.3" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
                      </svg>
                    </div>
                  </div>
                </div>
              )}
            </>
          )
        })()}

        {/* Native iOS Telegram Push Overlay */}
        <NativeTelegramPushBanner push={telegramPush} timeSec={timeSec} scale={1} />

        {/* Home Indicator */}
        <div
          style={{
            position: 'absolute',
            bottom: 8,
            left: '50%',
            transform: 'translateX(-50%)',
            width: 120,
            height: 4,
            borderRadius: 999,
            background: 'rgba(255, 255, 255, 0.35)',
            zIndex: 50,
          }}
        />
      </div>
    </div>
  )
}
