import React from 'react'
import { AbsoluteFill, Audio, interpolate, useCurrentFrame, useVideoConfig } from 'remotion'
import { Scenario } from '../types/scenario'
import { KineticLyrics } from './components/KineticLyrics'
import { MediaPromoSlot } from './components/MediaPromoSlot'
import { MiniPlayer } from './components/MiniPlayer'
import { PushNotificationOverlay } from './components/PushNotification'
import { StatusBarIsland } from './components/StatusBarIsland'
import { WidgetHost } from './widgets/WidgetHost'
import { NativeTelegramPushBanner } from '../viral/TelegramPushBanner'

export const LyricDashboard: React.FC<Scenario> = (scenario) => {
  const frame = useCurrentFrame()
  const { fps, width, height, durationInFrames } = useVideoConfig()
  const isHorizontal = width > height
  const t = frame / fps

  const { theme, track, lyrics, widgets, pushes, promoSlot, backgroundMedia, durationMs } = scenario
  const fadeStartFrame = Math.max(0, durationInFrames - Math.round(fps * 2.0))
  const bpm = theme.bpm || 120
  const beat = Math.pow(0.5 + 0.5 * Math.sin(t * (bpm / 60) * Math.PI * 2), 4)
  const hasCustomMedia =
    (backgroundMedia.type === 'video' || backgroundMedia.type === 'image') &&
    Boolean(backgroundMedia.url)

  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(155deg, ${theme.backgroundStart || '#09090B'} 0%, ${theme.backgroundEnd || '#141419'} 100%)`,
        fontFamily: '-apple-system, BlinkMacSystemFont, "SF Pro Display", "Inter", system-ui, sans-serif',
        color: '#fff',
        overflow: 'hidden',
      }}
    >
      {/* BPM Beat-Pulse Atmospheric Light (subtle visionOS depth) */}
      <div
        style={{
          position: 'absolute',
          inset: 0,
          background: `radial-gradient(68% 58% at ${24 + Math.sin(t * 0.45) * 10}% ${20 + Math.cos(t * 0.4) * 8}%, rgba(255,255,255,${(0.06 + beat * 0.05).toFixed(3)}) 0%, transparent 65%), radial-gradient(62% 55% at ${76 + Math.cos(t * 0.4) * 10}% ${78 + Math.sin(t * 0.45) * 8}%, ${theme.accent}${Math.round(20 + beat * 24).toString(16).padStart(2, '0')} 0%, transparent 65%)`,
          pointerEvents: 'none',
        }}
      />

      {/* Audio with smooth 2.0s Fade-Out */}
      {track.audioUrl ? (
        <Audio
          src={track.audioUrl}
          volume={(f) =>
            interpolate(f, [fadeStartFrame, durationInFrames], [1, 0], {
              extrapolateLeft: 'clamp',
              extrapolateRight: 'clamp',
            })
          }
        />
      ) : null}

      <PushNotificationOverlay pushes={pushes} accent={theme.accent} />
      {scenario.telegramPush?.enabled && (
        <NativeTelegramPushBanner
          config={scenario.telegramPush}
          timeSec={t}
          scale={isHorizontal ? 2 : 3}
        />
      )}

      {/* Strict Dense Apple Grid: 28px (16:9) / 24px (9:16), 16px gap, ZERO empty black voids */}
      {isHorizontal ? (
        <div
          style={{
            position: 'relative',
            zIndex: 10,
            width: '100%',
            height: '100%',
            padding: 28,
            display: 'flex',
            flexDirection: 'column',
            gap: 16,
          }}
        >
          <StatusBarIsland
            time={theme.statusTime}
            trackTitle={track.title}
            watermark={theme.watermark}
            accent={theme.accent}
            secondaryAccent={theme.secondaryAccent}
            compact
          />

          <div
            style={{
              flex: 1,
              display: 'grid',
              gridTemplateColumns: '1.14fr 0.86fr',
              gap: 16,
              minHeight: 0,
            }}
          >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 0 }}>
              <div style={{ flex: 1, minHeight: 0 }}>
                <KineticLyrics
                  lyrics={lyrics}
                  accent={theme.accent}
                  secondaryAccent={theme.secondaryAccent}
                  mode={theme.typographyMode}
                  syncOffsetMs={theme.syncOffsetMs ?? 100}
                  isHorizontal
                />
              </div>
              <MiniPlayer
                track={track}
                durationMs={durationMs}
                accent={theme.accent}
                secondaryAccent={theme.secondaryAccent}
                bpm={bpm}
              />
            </div>

            <div style={{ display: 'flex', flexDirection: 'column', gap: 16, minHeight: 0 }}>
              <div style={{ flex: hasCustomMedia ? 1.15 : 0, flexShrink: 0 }}>
                <MediaPromoSlot
                  backgroundMedia={backgroundMedia}
                  promoSlot={promoSlot}
                  accent={theme.accent}
                  secondaryAccent={theme.secondaryAccent}
                />
              </div>
              <div style={{ flex: 1, minHeight: 220 }}>
                <WidgetHost
                  widgets={widgets}
                  accent={theme.accent}
                  secondaryAccent={theme.secondaryAccent}
                />
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div
          style={{
            position: 'relative',
            zIndex: 10,
            width: '100%',
            height: '100%',
            padding: 24,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'space-between',
            gap: 16,
          }}
        >
          <StatusBarIsland
            time={theme.statusTime}
            trackTitle={track.title}
            watermark={theme.watermark}
            accent={theme.accent}
            secondaryAccent={theme.secondaryAccent}
          />

          {/* Compact Promo Card OR Media Slot (no 70% empty box!) */}
          <div style={{ height: hasCustomMedia ? 420 : 'auto', flexShrink: 0 }}>
            <MediaPromoSlot
              backgroundMedia={backgroundMedia}
              promoSlot={promoSlot}
              accent={theme.accent}
              secondaryAccent={theme.secondaryAccent}
            />
          </div>

          {/* Center Kinetic Typography fills cleanly without dead space */}
          <div style={{ flex: 1, minHeight: 320 }}>
            <KineticLyrics
              lyrics={lyrics}
              accent={theme.accent}
              secondaryAccent={theme.secondaryAccent}
              mode={theme.typographyMode}
              syncOffsetMs={theme.syncOffsetMs ?? 100}
            />
          </div>

          {/* Dense Contextual iOS Widget */}
          <div style={{ height: 210, flexShrink: 0 }}>
            <WidgetHost
              widgets={widgets}
              accent={theme.accent}
              secondaryAccent={theme.secondaryAccent}
            />
          </div>

          {/* Full-Track Mini Player */}
          <div style={{ flexShrink: 0 }}>
            <MiniPlayer
              track={track}
              durationMs={durationMs}
              accent={theme.accent}
              secondaryAccent={theme.secondaryAccent}
              bpm={bpm}
            />
          </div>
        </div>
      )}
    </AbsoluteFill>
  )
}
