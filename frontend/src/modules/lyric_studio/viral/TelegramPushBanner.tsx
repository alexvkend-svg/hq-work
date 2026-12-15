import React from 'react'
import {
  appleSpring,
  clamp01,
  easeAppleOut,
  IOS_FONT_TEXT,
  renderWithAppleEmojis,
} from '../../../utils/iosAssets'
import { TelegramAppIcon } from '../../../utils/iosInlineIcons'
import { TELEGRAM_PUSH_PRESETS, TelegramPushConfig } from './viralTypes'

interface NativeTelegramPushBannerProps {
  config: TelegramPushConfig
  timeSec: number
  /** Scale multiplier: 1 for 360×640 logical iPhone stage, 3 for 1080×1920 Remotion canvas */
  scale?: number
}

/**
 * Authentic iOS 18 Lock/Banner Telegram Push Notification.
 * Uses inline Telegram squircle SVG + real cached Apple Emoji PNGs (zero broken images!).
 * Pure deterministic function of `timeSec` for zero-jitter 60fps rendering.
 */
export const NativeTelegramPushBanner: React.FC<NativeTelegramPushBannerProps> = ({
  config,
  timeSec,
  scale = 1,
}) => {
  if (!config?.enabled) return null

  const trigger = Math.max(0, Number(config.triggerSec) || 0)
  const holdDur = Math.max(1.0, Number(config.durationSec) || 3.8)
  const inDur = 0.45
  const outDur = 0.35
  const endTime = trigger + holdDur

  if (timeSec < trigger - 0.02 || timeSec > endTime + outDur + 0.02) {
    return null
  }

  let translatePct = 0
  let opacity = 1

  if (timeSec < trigger + inDur) {
    const dt = Math.max(0, timeSec - trigger)
    const sp = appleSpring(dt, 280, 22)
    translatePct = -140 * (1 - sp)
    opacity = clamp01(dt / 0.16)
  } else if (timeSec > endTime) {
    const dt = Math.max(0, timeSec - endTime)
    const p = easeAppleOut(dt / outDur)
    translatePct = -140 * p
    opacity = clamp01(1 - p * 1.15)
  }

  const s = scale

  return (
    <div
      style={{
        position: 'absolute',
        top: 56 * s,
        left: 12 * s,
        right: 12 * s,
        borderRadius: 22 * s,
        padding: `${11 * s}px ${14 * s}px`,
        background: 'rgba(34, 34, 38, 0.86)',
        backdropFilter: `blur(${28 * s}px) saturate(180%)`,
        WebkitBackdropFilter: `blur(${28 * s}px) saturate(180%)`,
        border: `${Math.max(0.5, 0.5 * s)}px solid rgba(255, 255, 255, 0.16)`,
        boxShadow: `inset 0 ${0.5 * s}px 0 rgba(255, 255, 255, 0.24), 0 ${18 * s}px ${40 * s}px rgba(0, 0, 0, 0.52)`,
        display: 'flex',
        alignItems: 'center',
        gap: 11 * s,
        zIndex: 60,
        opacity,
        transform: `translate3d(0, ${translatePct.toFixed(2)}%, 0)`,
        willChange: 'transform, opacity',
        pointerEvents: 'none',
      }}
    >
      <TelegramAppIcon size={Math.round(38 * s)} />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 2 * s,
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'baseline',
            justifyContent: 'space-between',
            gap: 8 * s,
          }}
        >
          <span
            style={{
              fontFamily: IOS_FONT_TEXT,
              fontWeight: 600,
              fontSize: 14 * s,
              lineHeight: 1.2,
              letterSpacing: '-0.015em',
              color: '#FFFFFF',
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
          >
            {renderWithAppleEmojis(config.sender || 'OBHOD SPACE')}
          </span>
          <span
            style={{
              fontFamily: IOS_FONT_TEXT,
              fontWeight: 400,
              fontSize: 12 * s,
              color: 'rgba(255, 255, 255, 0.48)',
              flexShrink: 0,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {config.timeLabel || 'сейчас'}
          </span>
        </div>
        <div
          style={{
            fontFamily: IOS_FONT_TEXT,
            fontWeight: 400,
            fontSize: 13.5 * s,
            lineHeight: 1.26,
            letterSpacing: '-0.01em',
            color: 'rgba(255, 255, 255, 0.92)',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {renderWithAppleEmojis(config.message || '⚡ Собрано в OBHOD SPACE')}
        </div>
      </div>
    </div>
  )
}

interface TelegramPushEditorProps {
  value: TelegramPushConfig
  onChange: (next: TelegramPushConfig) => void
  compact?: boolean
}

export const TelegramPushEditor: React.FC<TelegramPushEditorProps> = ({
  value,
  onChange,
  compact = false,
}) => {
  const patch = (p: Partial<TelegramPushConfig>) => onChange({ ...value, ...p })

  return (
    <div
      className={`rounded-xl border border-white/[0.09] bg-[#0B0B0F] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <TelegramAppIcon size={20} />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-zinc-100 leading-tight">
              Нативный пуш Telegram (iOS 18)
            </div>
            <div className="text-[9.5px] text-zinc-500 truncate">
              Apple Emoji PNG · работа во всех 5 режимах
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="toggle-telegram-push"
          onClick={() => patch({ enabled: !value.enabled })}
          className={`h-6 px-2.5 rounded-full text-[10px] font-medium border transition-all ${
            value.enabled
              ? 'bg-[#2AABEE]/20 border-[#2AABEE]/50 text-sky-200'
              : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {value.enabled ? 'Вкл' : 'Выкл'}
        </button>
      </div>

      {value.enabled && (
        <div className="space-y-2 pt-1 border-t border-white/[0.06]">
          <div className="grid grid-cols-[1fr_92px] gap-1.5">
            <label className="block space-y-0.5">
              <span className="text-[9.5px] text-zinc-500">Отправитель / канал</span>
              <input
                type="text"
                value={value.sender}
                onChange={(e) => patch({ sender: e.target.value })}
                placeholder="OBHOD SPACE"
                className="w-full h-7 rounded-lg bg-[#141418] border border-white/10 px-2 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="text-[9.5px] text-zinc-500">Время</span>
              <input
                type="text"
                value={value.timeLabel}
                onChange={(e) => patch({ timeLabel: e.target.value })}
                placeholder="сейчас"
                className="w-full h-7 rounded-lg bg-[#141418] border border-white/10 px-2 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
              />
            </label>
          </div>

          <label className="block space-y-0.5">
            <span className="text-[9.5px] text-zinc-500">Текст уведомления</span>
            <input
              type="text"
              value={value.message}
              onChange={(e) => patch({ message: e.target.value })}
              placeholder="⚡ Собрано в OBHOD SPACE"
              className="w-full h-7 rounded-lg bg-[#141418] border border-white/10 px-2 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
            />
          </label>

          <div className="flex flex-wrap gap-1">
            {TELEGRAM_PUSH_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => patch({ message: preset })}
                className="px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[9.5px] text-zinc-300 transition-colors"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="block space-y-0.5">
              <span className="flex items-center justify-between text-[9.5px] text-zinc-500">
                <span>Появление, сек</span>
                <span className="font-mono-num text-zinc-300">{value.triggerSec.toFixed(1)}s</span>
              </span>
              <input
                type="range"
                min={0.2}
                max={20}
                step={0.1}
                value={value.triggerSec}
                onChange={(e) => patch({ triggerSec: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="flex items-center justify-between text-[9.5px] text-zinc-500">
                <span>Длительность, сек</span>
                <span className="font-mono-num text-zinc-300">{value.durationSec.toFixed(1)}s</span>
              </span>
              <input
                type="range"
                min={1.2}
                max={8}
                step={0.1}
                value={value.durationSec}
                onChange={(e) => patch({ durationSec: Number(e.target.value) })}
                className="w-full accent-sky-400"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
