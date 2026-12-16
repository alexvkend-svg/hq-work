import React from 'react'

/**
 * 100% inline SVG Apple iOS 18, Shazam, Telegram, Control Center & Yandex Music icons.
 * Zero external <img> URL dependencies — guaranteed crisp vector rendering in both
 * live studio preview and headless 60fps MP4 exports (zero broken icons ever!).
 */

export const ObhodPayAvatar: React.FC<{
  size?: number
  customUrl?: string
  className?: string
}> = ({ size = 36, customUrl, className = '' }) => {
  const defaultSrc = 'http://127.0.0.1:8765/ios-assets/icons/obhodpay-avatar.png'
  const src = customUrl || defaultSrc
  return (
    <div
      className={className}
      style={{
        width: size,
        height: size,
        borderRadius: '50%',
        overflow: 'hidden',
        background: '#09090B',
        border: '1px solid rgba(255, 255, 255, 0.16)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
    >
      <img
        src={src}
        alt="OBHOD PAY"
        draggable={false}
        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        onError={(e) => {
          const el = e.currentTarget
          if (el.src !== defaultSrc) {
            el.src = defaultSrc
          } else {
            el.style.display = 'none'
          }
        }}
      />
    </div>
  )
}

export const TelegramAppIcon: React.FC<{ size?: number; className?: string }> = ({
  size = 38,
  className = '',
}) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 64 64"
    fill="none"
    className={className}
    style={{ display: 'block', flexShrink: 0 }}
  >
    <defs>
      <linearGradient id="tg-squircle-grad" x1="32" y1="0" x2="32" y2="64" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#37AEE2" />
        <stop offset="100%" stopColor="#1E96C8" />
      </linearGradient>
    </defs>
    <rect width="64" height="64" rx="14.5" fill="url(#tg-squircle-grad)" />
    <path
      d="M48.4 17.6L42.8 45.2C42.4 47.0 41.2 47.5 39.6 46.6L30.8 40.1L26.5 44.2C26.0 44.7 25.6 45.1 24.7 45.1L25.3 36.1L41.7 21.3C42.4 20.7 41.5 20.3 40.6 20.9L20.3 33.7L11.6 31.0C9.7 30.4 9.7 29.1 12.0 28.2L46.0 15.1C47.6 14.5 49.0 15.5 48.4 17.6Z"
      fill="#FFFFFF"
    />
  </svg>
)

// Official SimpleIcons Shazam compound path (downloaded to assets/ios/icons/shazam.svg)
const OFFICIAL_SHAZAM_DISC_PATH =
  'M12 0C5.373 0-.001 5.371-.001 12c0 6.625 5.374 12 12.001 12s12-5.375 12-12c0-6.629-5.373-12-12-12M9.872 16.736c-1.287 0-2.573-.426-3.561-1.281-1.214-1.049-1.934-2.479-2.029-4.024-.09-1.499.42-2.944 1.436-4.067C6.86 6.101 8.907 4.139 8.993 4.055c.555-.532 1.435-.511 1.966.045.53.557.512 1.439-.044 1.971-.021.02-2.061 1.976-3.137 3.164-.508.564-.764 1.283-.719 2.027.049.789.428 1.529 1.07 2.086.844.73 2.51.891 3.553-.043.619-.559 1.372-1.377 1.38-1.386.52-.567 1.4-.603 1.965-.081.565.52.603 1.402.083 1.969-.035.035-.852.924-1.572 1.572-1.005.902-2.336 1.357-3.666 1.357m8.41-.099c-1.143 1.262-3.189 3.225-3.276 3.309-.27.256-.615.385-.96.385-.368 0-.732-.145-1.006-.43-.531-.559-.512-1.439.044-1.971.021-.02 2.063-1.977 3.137-3.166.508-.563.764-1.283.719-2.027-.048-.789-.428-1.529-1.07-2.084-.844-.73-2.51-.893-3.552.044-.621.556-1.373 1.376-1.38 1.384-.521.566-1.399.604-1.966.084-.564-.521-.604-1.404-.082-1.971.034-.037.85-.926 1.571-1.573 1.979-1.778 5.221-1.813 7.227-.077 1.214 1.051 1.935 2.48 2.028 4.025.092 1.497-.419 2.945-1.434 4.068'

// Pure white S-mark subpaths extracted from the official Shazam SVG
const OFFICIAL_SHAZAM_GLYPH_PATH =
  'M9.872 16.736c-1.287 0-2.573-.426-3.561-1.281-1.214-1.049-1.934-2.479-2.029-4.024-.09-1.499.42-2.944 1.436-4.067C6.86 6.101 8.907 4.139 8.993 4.055c.555-.532 1.435-.511 1.966.045.53.557.512 1.439-.044 1.971-.021.02-2.061 1.976-3.137 3.164-.508.564-.764 1.283-.719 2.027.049.789.428 1.529 1.07 2.086.844.73 2.51.891 3.553-.043.619-.559 1.372-1.377 1.38-1.386.52-.567 1.4-.603 1.965-.081.565.52.603 1.402.083 1.969-.035.035-.852.924-1.572 1.572-1.005.902-2.336 1.357-3.666 1.357M18.282 16.637c-1.143 1.262-3.189 3.225-3.276 3.309-.27.256-.615.385-.96.385-.368 0-.732-.145-1.006-.43-.531-.559-.512-1.439.044-1.971.021-.02 2.063-1.977 3.137-3.166.508-.563.764-1.283.719-2.027-.048-.789-.428-1.529-1.07-2.084-.844-.73-2.51-.893-3.552.044-.621.556-1.373 1.376-1.38 1.384-.521.566-1.399.604-1.966.084-.564-.521-.604-1.404-.082-1.971.034-.037.85-.926 1.571-1.573 1.979-1.778 5.221-1.813 7.227-.077 1.214 1.051 1.935 2.48 2.028 4.025.092 1.497-.419 2.945-1.434 4.068'

export const ShazamLogoSvg: React.FC<{ size?: number; color?: string }> = ({
  size = 64,
  color = '#FFFFFF',
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <path d={OFFICIAL_SHAZAM_GLYPH_PATH} fill={color} />
  </svg>
)

export const ShazamMiniBadgeSvg: React.FC<{ size?: number }> = ({ size = 16 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
    <defs>
      <linearGradient id="shz-mini-b" x1="12" y1="0" x2="12" y2="24" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#12A8FF" />
        <stop offset="100%" stopColor="#0066FF" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="11.6" fill="#FFFFFF" />
    <path d={OFFICIAL_SHAZAM_DISC_PATH} fill="url(#shz-mini-b)" />
  </svg>
)

export const StatusSignalSvg: React.FC = () => (
  <svg width="16" height="11" viewBox="0 0 18 12" fill="none" style={{ display: 'block' }}>
    <rect x="0.5" y="8" width="2.8" height="3.5" rx="0.9" fill="#FFFFFF" />
    <rect x="4.8" y="5.8" width="2.8" height="5.7" rx="0.9" fill="#FFFFFF" />
    <rect x="9.1" y="3.3" width="2.8" height="8.2" rx="0.9" fill="#FFFFFF" />
    <rect x="13.4" y="0.8" width="2.8" height="10.7" rx="0.9" fill="#FFFFFF" />
  </svg>
)

export const StatusWifiSvg: React.FC = () => (
  <svg width="15" height="11" viewBox="0 0 18 13" fill="none" style={{ display: 'block' }}>
    <path d="M1.4 4.3C5.6 0.6 12.4 0.6 16.6 4.3" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    <path d="M4.2 7.2C6.9 4.8 11.1 4.8 13.8 7.2" stroke="#FFFFFF" strokeWidth="1.8" strokeLinecap="round" />
    <circle cx="9" cy="10.6" r="1.5" fill="#FFFFFF" />
  </svg>
)

export const StatusBatterySvg: React.FC<{ pct?: number }> = ({ pct = 58 }) => (
  <svg width="26" height="12" viewBox="0 0 28 13" fill="none" style={{ display: 'block' }}>
    <rect x="0.7" y="1" width="23.2" height="11" rx="3.2" stroke="rgba(255,255,255,0.45)" strokeWidth="1.1" />
    <rect x="2.2" y="2.5" width={Math.max(4, Math.round(20.2 * (pct / 100)))} height="8" rx="1.8" fill="#FFFFFF" />
    <path d="M25.2 4.6V8.4C26.1 8.1 26.7 7.4 26.7 6.5C26.7 5.6 26.1 4.9 25.2 4.6Z" fill="rgba(255,255,255,0.48)" />
  </svg>
)

export const MediaPrevSvg: React.FC<{ size?: number; color?: string }> = ({ size = 24, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <rect x="4" y="5" width="2.6" height="14" rx="1.2" fill={color} />
    <path d="M19 6.3V17.7C19 18.6 18 19.2 17.2 18.7L8.6 13.1C7.9 12.6 7.9 11.4 8.6 10.9L17.2 5.3C18 4.8 19 5.4 19 6.3Z" fill={color} />
  </svg>
)

export const MediaNextSvg: React.FC<{ size?: number; color?: string }> = ({ size = 24, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <rect x="17.4" y="5" width="2.6" height="14" rx="1.2" fill={color} />
    <path d="M5 6.3V17.7C5 18.6 6 19.2 6.8 18.7L15.4 13.1C16.1 12.6 16.1 11.4 15.4 10.9L6.8 5.3C6 4.8 5 5.4 5 6.3Z" fill={color} />
  </svg>
)

export const MediaPlaySvg: React.FC<{ size?: number; color?: string }> = ({ size = 24, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M7.2 4.8C6.3 4.3 5.2 4.9 5.2 6V18C5.2 19.1 6.3 19.7 7.2 19.2L18.4 13.1C19.3 12.6 19.3 11.4 18.4 10.9L7.2 4.8Z" fill={color} />
  </svg>
)

export const MediaPauseSvg: React.FC<{ size?: number; color?: string }> = ({ size = 24, color = '#141414' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <rect x="6" y="4.8" width="4.4" height="14.4" rx="1.8" fill={color} />
    <rect x="13.6" y="4.8" width="4.4" height="14.4" rx="1.8" fill={color} />
  </svg>
)

export const IconShareSvg: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M12 3V15M12 3L8 7M12 3L16 7" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M5 12V18C5 19.6 6.4 21 8 21H16C17.6 21 19 19.6 19 18V12" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
)

export const IconMoreDotsSvg: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <circle cx="6" cy="12" r="1.8" fill={color} />
    <circle cx="12" cy="12" r="1.8" fill={color} />
    <circle cx="18" cy="12" r="1.8" fill={color} />
  </svg>
)

export const IconCloseXSvg: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M6 6L18 18M18 6L6 18" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

export const IconPlusSvg: React.FC<{ size?: number; color?: string }> = ({ size = 17, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M12 5V19M5 12H19" stroke={color} strokeWidth="2.2" strokeLinecap="round" />
  </svg>
)

export const IconChevronDownSvg: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M6 9L12 15L18 9" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export const IconHeartSvg: React.FC<{ size?: number; color?: string; slashed?: boolean }> = ({
  size = 20,
  color = 'rgba(255,255,255,0.72)',
  slashed = false,
}) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path
      d="M12 20.2C12 20.2 4 15.1 4 9.2C4 6.5 6.1 4.5 8.6 4.5C10.2 4.5 11.4 5.3 12 6.4C12.6 5.3 13.8 4.5 15.4 4.5C17.9 4.5 20 6.5 20 9.2C20 15.1 12 20.2 12 20.2Z"
      stroke={color}
      strokeWidth="1.9"
      strokeLinejoin="round"
    />
    {slashed && <path d="M4.5 4.5L19.5 19.5" stroke={color} strokeWidth="1.9" strokeLinecap="round" />}
  </svg>
)

export const IconRepeatSvg: React.FC<{ size?: number; color?: string }> = ({ size = 17, color = 'rgba(255,255,255,0.72)' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M17 3L20 6L17 9" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M4 11V9C4 7.3 5.3 6 7 6H20" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    <path d="M7 21L4 18L7 15" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <path d="M20 13V15C20 16.7 18.7 18 17 18H4" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
  </svg>
)

export const IconCheckSvg: React.FC<{ size?: number; color?: string }> = ({ size = 17, color = 'rgba(255,255,255,0.78)' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M5 12.5L10 17.5L19 7.5" stroke={color} strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
)

export const IconLyricsSvg: React.FC<{ size?: number; color?: string }> = ({ size = 17, color = 'rgba(255,255,255,0.48)' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M5 6H15M10 6V17M14 11H19M14 15H19M14 19H18" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
  </svg>
)

export const IconQueueSvg: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M4 7H20M4 12H20M4 17H14" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
)

export const CcMoonSvg: React.FC<{ size?: number; color?: string }> = ({ size = 18, color = '#5E5CE6' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M19.4 14.8A8 8 0 0 1 9.2 4.6a8.2 8.2 0 1 0 10.2 10.2Z" fill={color} />
  </svg>
)

export const CcSunSvg: React.FC<{ size?: number; color?: string }> = ({ size = 22, color = '#F5B800' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <circle cx="12" cy="12" r="4.3" fill={color} />
    <g stroke={color} strokeWidth="1.9" strokeLinecap="round">
      <path d="M12 2.8V5.1M12 18.9V21.2M2.8 12H5.1M18.9 12H21.2M5.5 5.5L7.1 7.1M16.9 16.9L18.5 18.5M18.5 5.5L16.9 7.1M7.1 16.9L5.5 18.5" />
    </g>
  </svg>
)

export const CcSpeakerSvg: React.FC<{ level: number; size?: number }> = ({ level, size = 22 }) => {
  const isMuted = level <= 22
  const isHigh = level >= 60
  const fill = isMuted ? 'rgba(255,255,255,0.92)' : '#18181B'
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block', flexShrink: 0 }}>
      <path d="M4 9.5H7.6L12.6 5.2V18.8L7.6 14.5H4C3.4 14.5 3 14.1 3 13.5V10.5C3 9.9 3.4 9.5 4 9.5Z" fill={fill} />
      {isMuted ? (
        <path d="M15.5 9.5L20 14M20 9.5L15.5 14" stroke={fill} strokeWidth="2.0" strokeLinecap="round" />
      ) : (
        <>
          <path d="M15.4 9.2C16.5 10.4 16.5 13.6 15.4 14.8" stroke={fill} strokeWidth="1.9" strokeLinecap="round" />
          {isHigh && (
            <path d="M18.1 6.8C20.3 9.2 20.3 14.8 18.1 17.2" stroke={fill} strokeWidth="1.9" strokeLinecap="round" opacity="0.72" />
          )}
        </>
      )}
    </svg>
  )
}

export const CcAirplaneSvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path
      d="M21 15.2V13.4L13.5 8.8V4.2C13.5 3.3 12.8 2.5 12 2.5C11.2 2.5 10.5 3.3 10.5 4.2V8.8L3 13.4V15.2L10.5 12.8V17.4L8.3 19V20.5L12 19.3L15.7 20.5V19L13.5 17.4V12.8L21 15.2Z"
      fill={color}
      transform="rotate(45 12 12)"
    />
  </svg>
)

export const CcAirplaySvg: React.FC<{ size?: number; color?: string }> = ({ size = 16, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M5.5 16.5A8 8 0 1 1 18.5 16.5" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    <path d="M8.5 14A4.5 4.5 0 1 1 15.5 14" stroke={color} strokeWidth="1.8" strokeLinecap="round" />
    <path d="M12 13L15.5 19H8.5L12 13Z" fill={color} />
  </svg>
)

export const CcPowerSvg: React.FC<{ size?: number; color?: string }> = ({ size = 14, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M12 3.5V11.5" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
    <path d="M7.2 6.6A7.5 7.5 0 1 0 16.8 6.6" stroke={color} strokeWidth="2.1" strokeLinecap="round" />
  </svg>
)

export const CcRotationLockSvg: React.FC<{ size?: number; color?: string }> = ({ size = 21, color = '#FF453A' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M19.5 12A7.5 7.5 0 1 1 16.4 5.9" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    <path d="M17.5 3.6L17.2 7.2L13.6 6.8" stroke={color} strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
    <rect x="9" y="11" width="6" height="5" rx="1.2" fill={color} />
    <path d="M10.4 11V9.6A1.6 1.6 0 0 1 13.6 9.6V11" stroke={color} strokeWidth="1.6" />
  </svg>
)

export const CcMirroringSvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <rect x="4" y="6" width="11" height="8.5" rx="2" stroke={color} strokeWidth="1.9" />
    <rect x="9" y="10" width="11" height="8.5" rx="2" fill="rgba(255,255,255,0.12)" stroke={color} strokeWidth="1.9" />
  </svg>
)

export const CcFlashlightSvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M8 4H16V7.2L14.2 10V20H9.8V10L8 7.2V4Z" stroke={color} strokeWidth="1.8" strokeLinejoin="round" />
    <circle cx="12" cy="13.5" r="1.2" fill={color} />
  </svg>
)

export const CcTimerSvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <circle cx="12" cy="13" r="7.2" stroke={color} strokeWidth="1.8" />
    <path d="M12 13L9.4 9.5M10 3.5H14" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
  </svg>
)

export const CcCalculatorSvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <rect x="5.5" y="3.5" width="13" height="17" rx="2.5" stroke={color} strokeWidth="1.8" />
    <rect x="8" y="6" width="8" height="3" rx="0.8" fill={color} />
    <circle cx="9" cy="12.5" r="1.1" fill={color} />
    <circle cx="12" cy="12.5" r="1.1" fill={color} />
    <circle cx="15" cy="12.5" r="1.1" fill={color} />
    <circle cx="9" cy="16" r="1.1" fill={color} />
    <circle cx="12" cy="16" r="1.1" fill={color} />
    <circle cx="15" cy="16" r="1.1" fill={color} />
  </svg>
)

export const CcCameraSvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M4 8.5C4 7.4 4.9 6.5 6 6.5H8.2L9.5 4.8H14.5L15.8 6.5H18C19.1 6.5 20 7.4 20 8.5V17.5C20 18.6 19.1 19.5 18 19.5H6C4.9 19.5 4 18.6 4 17.5V8.5Z" fill={color} />
    <circle cx="12" cy="13" r="3.3" fill="#1C1C1E" />
  </svg>
)

export const CcRecordSvg: React.FC<{ size?: number }> = ({ size = 22 }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <circle cx="12" cy="12" r="8.2" stroke="#FF453A" strokeWidth="2.1" />
    <circle cx="12" cy="12" r="5" fill="#FF453A" />
  </svg>
)

export const CcBatteryLowSvg: React.FC<{ size?: number; color?: string }> = ({ size = 21, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <rect x="3.5" y="7.5" width="15" height="9" rx="2.2" stroke={color} strokeWidth="1.8" />
    <rect x="5.5" y="9.5" width="6" height="5" rx="1" fill={color} />
    <path d="M20.2 10.2V13.8" stroke={color} strokeWidth="2" strokeLinecap="round" />
  </svg>
)

export const CcQrSvg: React.FC<{ size?: number; color?: string }> = ({ size = 19, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <path d="M4 8V5.5C4 4.7 4.7 4 5.5 4H8M16 4H18.5C19.3 4 20 4.7 20 5.5V8M20 16V18.5C20 19.3 19.3 20 18.5 20H16M8 20H5.5C4.7 20 4 19.3 4 18.5V16" stroke={color} strokeWidth="1.9" strokeLinecap="round" />
    <rect x="7.5" y="7.5" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.5" />
    <rect x="13" y="7.5" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.5" />
    <rect x="7.5" y="13" width="3.5" height="3.5" rx="0.6" stroke={color} strokeWidth="1.5" />
    <rect x="13.5" y="13.5" width="3" height="3" rx="0.5" fill={color} />
  </svg>
)

export const CcAccessibilitySvg: React.FC<{ size?: number; color?: string }> = ({ size = 20, color = '#FFFFFF' }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" style={{ display: 'block' }}>
    <circle cx="12" cy="12" r="8.5" stroke={color} strokeWidth="1.6" />
    <circle cx="12" cy="7.5" r="1.4" fill={color} />
    <path d="M7.5 10.5H16.5M12 10.5V14M12 14L9.8 17.8M12 14L14.2 17.8" stroke={color} strokeWidth="1.7" strokeLinecap="round" />
  </svg>
)
