import React from 'react'
import { Img, Loop, OffthreadVideo, useCurrentFrame, useVideoConfig } from 'remotion'
import { BackgroundMedia, PromoSlot } from '../../types/scenario'
import { LiquidGlassSheen, liquidGlassSurface } from '../widgets/shared'

interface MediaPromoSlotProps {
  backgroundMedia: BackgroundMedia
  promoSlot: PromoSlot
  accent: string
  secondaryAccent: string
}

export const MediaPromoSlot: React.FC<MediaPromoSlotProps> = ({
  backgroundMedia,
  promoSlot,
  accent,
}) => {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const t = frame / fps

  const hasCustomMedia =
    (backgroundMedia.type === 'video' || backgroundMedia.type === 'image') &&
    Boolean(backgroundMedia.url)

  // Compact, dense Apple Liquid Glass promo card (zero empty black void!) when no custom video
  if (!hasCustomMedia) {
    return (
      <div
        className="liquid-glass"
        style={{
          ...liquidGlassSurface(28, '16px 20px'),
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 16,
        }}
      >
        <LiquidGlassSheen />

        {/* Left: Avatar / Icon */}
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            width: 54,
            height: 54,
            borderRadius: 16,
            background: `linear-gradient(135deg, ${accent || '#ffffff'}44, rgba(255,255,255,0.12))`,
            border: '1px solid rgba(255, 255, 255, 0.25)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            fontSize: 22,
            fontWeight: 800,
            color: '#fff',
            flexShrink: 0,
          }}
        >
          {(promoSlot.badge || 'TG').slice(0, 2).toUpperCase()}
        </div>

        {/* Center: Badge + Title + Link */}
        <div style={{ position: 'relative', zIndex: 1, flex: 1, minWidth: 0 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span
              style={{
                padding: '3px 10px',
                borderRadius: 9999,
                background: 'rgba(255, 255, 255, 0.14)',
                border: '1px solid rgba(255, 255, 255, 0.22)',
                fontSize: 12,
                fontWeight: 700,
                letterSpacing: '0.06em',
                color: '#fff',
              }}
            >
              {promoSlot.badge || 'TELEGRAM'}
            </span>
          </div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: '#FFFFFF',
              marginTop: 4,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {promoSlot.title || 'Новый трек уже в канале'}
          </div>
          <div
            style={{
              fontSize: 15,
              color: 'rgba(255, 255, 255, 0.65)',
              marginTop: 2,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {promoSlot.subtitle || 't.me/your_channel'}
          </div>
        </div>

        {/* Right: Pill CTA */}
        <div
          style={{
            position: 'relative',
            zIndex: 1,
            padding: '10px 18px',
            borderRadius: 9999,
            background: '#FFFFFF',
            color: '#09090B',
            fontSize: 15,
            fontWeight: 700,
            flexShrink: 0,
          }}
        >
          Открыть
        </div>
      </div>
    )
  }

  return (
    <div
      className="liquid-glass"
      style={{
        ...liquidGlassSurface(28, '0px'),
        width: '100%',
        height: '100%',
      }}
    >
      {backgroundMedia.type === 'video' ? (
        <Loop durationInFrames={fps * 15}>
          <OffthreadVideo
            src={backgroundMedia.url}
            muted
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              opacity: backgroundMedia.opacity ?? 0.92,
            }}
          />
        </Loop>
      ) : (
        <Img
          src={backgroundMedia.url}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            opacity: backgroundMedia.opacity ?? 0.92,
            transform: `scale(${1 + Math.sin(t * 0.5) * 0.03})`,
          }}
        />
      )}
      <LiquidGlassSheen />
    </div>
  )
}
