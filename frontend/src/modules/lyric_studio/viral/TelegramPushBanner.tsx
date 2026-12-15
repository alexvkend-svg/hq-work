import React from 'react'
import { Send } from 'lucide-react'
import {
  appleSpring,
  clamp01,
  easeAppleSheet,
  IOS_FONT_TEXT,
  IOS_ICONS,
  renderWithAppleEmojis,
} from '../../../utils/iosAssets'
import { TELEGRAM_PUSH_PRESETS, TelegramPushConfig } from './viralTypes'

interface NativeTelegramPushBannerProps {
  push: TelegramPushConfig
  timeSec: number
  /** Scale multiplier: 1 for 360x640 logical iPhone viewport, 3 for 1080x1920 Remotion canvas */
  scale?: number
}

/**
 * 100% authentic iOS Lock/Banner Telegram Push Notification.
 * Deterministic pure function of `timeSec` — zero jitter, Apple spring overshoot.
 */
export const NativeTelegramPushBanner: React.FC<NativeTelegramPushBannerProps> = React.memo(
  ({ push, timeSec, scale = 1 }) => {
    if (!push.enabled) return null

    const tIn = Math.max(0, push.triggerSec)
    const tOut = tIn + Math.max(1, push.durationSec)

    if (timeSec < tIn || timeSec > tOut + 0.38) return null

    let translateYPct = 0
    let opacity = 1

    if (timeSec < tIn + 0.45) {
      const dt = timeSec - tIn
      const sp = appleSpring(dt, 290, 22)
      opacity = clamp01(dt / 0.14)
      translateYPct = (1 - sp) * -135
    } else if (timeSec > tOut) {
      const p = easeAppleSheet((timeSec - tOut) / 0.35)
      opacity = Math.max(0, 1 - p)
      translateYPct = p * -135
    }

    const s = scale
    return (
      <div
        style={{
          position: 'absolute',
          top: 52 * s,
          left: 12 * s,
          right: 12 * s,
          borderRadius: 22 * s,
          padding: `${12 * s}px ${14 * s}px`,
          background: 'rgba(36, 36, 38, 0.84)',
          backdropFilter: `blur(${30 * s}px) saturate(190%)`,
          WebkitBackdropFilter: `blur(${30 * s}px) saturate(190%)`,
          border: `${Math.max(0.5, 0.5 * s)}px solid rgba(255, 255, 255, 0.18)`,
          boxShadow: `inset 0 ${0.5 * s}px 0 rgba(255,255,255,0.22), 0 ${18 * s}px ${42 * s}px rgba(0, 0, 0, 0.55)`,
          display: 'flex',
          alignItems: 'center',
          gap: 11 * s,
          zIndex: 60,
          pointerEvents: 'none',
          opacity,
          transform: `translate3d(0, ${translateYPct.toFixed(2)}%, 0)`,
          willChange: 'transform, opacity',
          fontFamily: IOS_FONT_TEXT,
        }}
      >
        <img
          src={IOS_ICONS.telegram}
          alt="Telegram"
          draggable={false}
          style={{
            width: 38 * s,
            height: 38 * s,
            borderRadius: 9 * s,
            flexShrink: 0,
            display: 'block',
          }}
        />
        <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 2 * s }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: 8 * s,
            }}
          >
            <div
              style={{
                fontWeight: 600,
                fontSize: 14 * s,
                letterSpacing: '-0.015em',
                color: '#FFFFFF',
                whiteSpace: 'nowrap',
                overflow: 'hidden',
                textOverflow: 'ellipsis',
              }}
            >
              {renderWithAppleEmojis(push.sender || 'OBHOD SPACE')}
            </div>
            <div
              style={{
                fontWeight: 400,
                fontSize: 12 * s,
                color: 'rgba(255, 255, 255, 0.5)',
                flexShrink: 0,
              }}
            >
              {renderWithAppleEmojis(push.timeLabel || 'сейчас')}
            </div>
          </div>
          <div
            style={{
              fontWeight: 400,
              fontSize: 13.5 * s,
              lineHeight: 1.28,
              letterSpacing: '-0.01em',
              color: 'rgba(255, 255, 255, 0.92)',
              overflow: 'hidden',
              display: '-webkit-box',
              WebkitLineClamp: 2,
              WebkitBoxOrient: 'vertical',
            }}
          >
            {renderWithAppleEmojis(push.message || '⚡ Собрано в OBHOD SPACE')}
          </div>
        </div>
      </div>
    )
  },
)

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
  return (
    <div
      className={`rounded-xl bg-[#09090B] border border-white/[0.09] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="w-4 h-4 rounded bg-[#2AABEE]/20 border border-[#2AABEE]/40 flex items-center justify-center">
            <Send className="w-2.5 h-2.5 text-[#38BDF8]" />
          </span>
          <span className="text-[11px] font-semibold text-zinc-100">Нативный пуш Telegram</span>
        </div>
        <label className="inline-flex items-center gap-1.5 text-[10.5px] text-zinc-300 cursor-pointer">
          <input
            type="checkbox"
            checked={value.enabled}
            onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
            className="accent-sky-400"
          />
          <span>{value.enabled ? 'Вкл' : 'Выкл'}</span>
        </label>
      </div>

      {value.enabled && (
        <div className="space-y-2">
          <div className="grid grid-cols-3 gap-1.5">
            <label className="col-span-2 flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
              <span>Отправитель / Канал</span>
              <input
                type="text"
                value={value.sender}
                onChange={(e) => onChange({ ...value, sender: e.target.value })}
                placeholder="OBHOD SPACE"
                className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
              <span>Время</span>
              <input
                type="text"
                value={value.timeLabel}
                onChange={(e) => onChange({ ...value, timeLabel: e.target.value })}
                placeholder="сейчас"
                className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-200 focus:outline-none focus:border-white/25"
              />
            </label>
          </div>

          <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
            <span>Текст уведомления (поддержка Apple Emoji)</span>
            <input
              type="text"
              value={value.message}
              onChange={(e) => onChange({ ...value, message: e.target.value })}
              placeholder="⚡ Собрано в OBHOD SPACE"
              className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1.5 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
            />
          </label>

          {/* Quick editable presets */}
          <div className="flex flex-wrap gap-1">
            {TELEGRAM_PUSH_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => onChange({ ...value, message: preset })}
                className="px-2 py-0.5 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/[0.08] text-[9.5px] text-zinc-300 hover:text-white transition-colors"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-1.5">
            <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
              <span>Появление на сек ({value.triggerSec.toFixed(1)}s)</span>
              <input
                type="number"
                step={0.1}
                min={0}
                max={45}
                value={value.triggerSec}
                onChange={(e) =>
                  onChange({ ...value, triggerSec: Math.max(0, Number(e.target.value) || 0) })
                }
                className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200 focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
              <span>Длительность, сек ({value.durationSec.toFixed(1)}s)</span>
              <input
                type="number"
                step={0.1}
                min={1}
                max={15}
                value={value.durationSec}
                onChange={(e) =>
                  onChange({ ...value, durationSec: Math.max(1, Number(e.target.value) || 3.8) })
                }
                className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200 focus:outline-none"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
