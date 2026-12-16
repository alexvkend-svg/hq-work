import React from 'react'
import { Upload, X } from 'lucide-react'
import {
  appleSpring,
  clamp01,
  easeAppleOut,
  IOS_FONT_TEXT,
  renderWithAppleEmojis,
} from '../../../utils/iosAssets'
import { ObhodPayAvatar } from '../../../utils/iosInlineIcons'
import {
  TELEGRAM_PUSH_PRESETS,
  TELEGRAM_SENDER_PRESETS,
  TelegramPushConfig,
} from './viralTypes'

interface NativeTelegramPushBannerProps {
  config: TelegramPushConfig
  timeSec: number
  /** Scale multiplier: 1 for 360×640 logical stage, 3 for 1080×1920 Remotion canvas */
  scale?: number
}

/**
 * Compact dark frosted-glass notification pill with circular OBHOD PAY black avatar.
 * Centered near top (max-width 84%, border-radius 28px), pure deterministic function of `timeSec`.
 */
export const NativeTelegramPushBanner: React.FC<NativeTelegramPushBannerProps> = () => {
  // Disabled: do not render overlay push notifications inside videos
  return null
}

interface NativeTelegramPushBannerDisabledUnusedProps {
  config: TelegramPushConfig
  timeSec: number
  scale?: number
}

const _NativeTelegramPushBannerUnused: React.FC<NativeTelegramPushBannerDisabledUnusedProps> = ({
  config,
  timeSec,
  scale = 1,
}) => {
  if (!config?.enabled) return null

  const trigger = Math.max(0, Number(config.triggerSec) || 0)
  const holdDur = Math.max(1.0, Number(config.durationSec) || 3.8)
  const inDur = 0.48
  const outDur = 0.36
  const endTime = trigger + holdDur

  if (timeSec < trigger - 0.02 || timeSec > endTime + outDur + 0.02) {
    return null
  }

  let translateYPx = 0
  let opacity = 1
  const s = scale
  const userScale = Math.max(0.75, Math.min(1.1, (config.scalePct ?? 92) / 100))

  if (timeSec < trigger + inDur) {
    const dt = Math.max(0, timeSec - trigger)
    const sp = appleSpring(dt, 260, 22)
    translateYPx = -96 * s * (1 - sp)
    opacity = clamp01(dt / 0.16)
  } else if (timeSec > endTime) {
    const dt = Math.max(0, timeSec - endTime)
    const p = easeAppleOut(dt / outDur)
    translateYPx = -96 * s * p
    opacity = clamp01(1 - p * 1.15)
  }

  const eff = s * userScale

  return (
    <div
      style={{
        position: 'absolute',
        top: 28 * s,
        left: '50%',
        width: 'max-content',
        maxWidth: '90%',
        borderRadius: 28 * eff,
        padding: `${9 * eff}px ${13 * eff}px`,
        background: 'rgba(38, 38, 42, 0.78)',
        backdropFilter: `blur(${26 * eff}px) saturate(160%)`,
        WebkitBackdropFilter: `blur(${26 * eff}px) saturate(160%)`,
        border: `${Math.max(0.8, 1 * s)}px solid rgba(255, 255, 255, 0.18)`,
        boxShadow: `inset 0 ${0.5 * s}px 0 rgba(255, 255, 255, 0.22), 0 ${16 * eff}px ${36 * eff}px rgba(0, 0, 0, 0.48)`,
        display: 'flex',
        alignItems: 'center',
        gap: 11 * eff,
        zIndex: 60,
        opacity,
        transform: `translate3d(-50%, ${translateYPx.toFixed(2)}px, 0)`,
        willChange: 'transform, opacity',
        pointerEvents: 'none',
      }}
    >
      <ObhodPayAvatar size={Math.round(36 * eff)} customUrl={config.avatarUrl} />
      <div
        style={{
          flex: 1,
          minWidth: 0,
          display: 'flex',
          flexDirection: 'column',
          gap: 1.5 * eff,
        }}
      >
        <div
          style={{
            fontFamily: IOS_FONT_TEXT,
            fontWeight: 700,
            fontSize: 13.5 * eff,
            lineHeight: 1.2,
            letterSpacing: '-0.015em',
            color: '#FFFFFF',
            whiteSpace: 'nowrap',
            overflow: 'hidden',
            textOverflow: 'ellipsis',
          }}
        >
          {renderWithAppleEmojis(config.sender || 'OBHOD PAY')}
        </div>
        <div
          style={{
            fontFamily: IOS_FONT_TEXT,
            fontWeight: 400,
            fontSize: 11.4 * eff,
            lineHeight: 1.24,
            letterSpacing: '-0.015em',
            color: 'rgba(255, 255, 255, 0.88)',
            whiteSpace: 'normal',
            display: '-webkit-box',
            WebkitLineClamp: 2,
            WebkitBoxOrient: 'vertical',
            overflow: 'hidden',
          }}
        >
          {renderWithAppleEmojis(config.message || 'ChatGPT, Claude и Steam без границ → @obhodpay')}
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
  const scalePct = value.scalePct ?? 92

  const handleAvatarUpload = (file: File | null) => {
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        patch({ avatarUrl: reader.result })
      }
    }
    reader.readAsDataURL(file)
  }

  return (
    <div
      className={`rounded-xl border border-white/[0.09] bg-[#0B0B0F] ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ObhodPayAvatar size={22} customUrl={value.avatarUrl} />
          <div className="min-w-0">
            <div className="text-[11px] font-semibold text-zinc-100 leading-tight">
              Уведомление OBHOD PAY
            </div>
            <div className="text-[9.5px] text-zinc-500 truncate">
              Компактная стеклянная капсула · 5 режимов
            </div>
          </div>
        </div>
        <button
          type="button"
          data-testid="toggle-telegram-push"
          onClick={() => patch({ enabled: !value.enabled })}
          className={`h-6 px-2.5 rounded-full text-[10px] font-medium border transition-all ${
            value.enabled
              ? 'bg-zinc-100 border-white/30 text-zinc-950'
              : 'bg-white/[0.04] border-white/[0.08] text-zinc-400 hover:text-zinc-200'
          }`}
        >
          {value.enabled ? 'Вкл' : 'Выкл'}
        </button>
      </div>

      {value.enabled && (
        <div className="space-y-2 pt-1.5 border-t border-white/[0.06]">
          {/* Avatar + Sender */}
          <div className="flex items-end gap-1.5">
            <label
              title="Загрузить свою аватарку"
              className="h-7 px-2 rounded-lg bg-[#141418] hover:bg-zinc-800 border border-white/10 text-[10px] text-zinc-300 inline-flex items-center gap-1 cursor-pointer shrink-0"
            >
              <Upload className="w-3 h-3" />
              <span>Ава</span>
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleAvatarUpload(e.target.files?.[0] || null)}
              />
            </label>
            {value.avatarUrl && (
              <button
                type="button"
                onClick={() => patch({ avatarUrl: '' })}
                title="Сбросить аватарку на OBHOD PAY"
                className="h-7 w-7 rounded-lg bg-[#141418] hover:bg-rose-500/20 border border-white/10 text-zinc-400 hover:text-rose-300 inline-flex items-center justify-center shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            )}
            <label className="flex-1 min-w-0 block space-y-0.5">
              <span className="text-[9.5px] text-zinc-500">Заголовок отправителя</span>
              <input
                type="text"
                value={value.sender}
                onChange={(e) => patch({ sender: e.target.value })}
                placeholder="OBHOD PAY"
                className="w-full h-7 rounded-lg bg-[#141418] border border-white/10 px-2 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-1">
            {TELEGRAM_SENDER_PRESETS.map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => patch({ sender: sp })}
                className={`px-2 py-0.5 rounded-md border text-[9.5px] transition-colors ${
                  value.sender === sp
                    ? 'bg-zinc-100 text-zinc-950 border-white/30 font-medium'
                    : 'bg-white/[0.04] hover:bg-white/[0.1] border-white/[0.08] text-zinc-300'
                }`}
              >
                {sp}
              </button>
            ))}
          </div>

          <label className="block space-y-0.5">
            <span className="text-[9.5px] text-zinc-500">Текст уведомления</span>
            <input
              type="text"
              value={value.message}
              onChange={(e) => patch({ message: e.target.value })}
              placeholder="ChatGPT, Claude и Steam без границ → @obhodpay"
              className="w-full h-7 rounded-lg bg-[#141418] border border-white/10 px-2 text-[11px] text-zinc-100 focus:outline-none focus:border-white/25"
            />
          </label>

          <div className="flex flex-wrap gap-1">
            {TELEGRAM_PUSH_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => patch({ message: preset })}
                className="px-2 py-0.5 rounded-md bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-[9.5px] text-zinc-300 transition-colors truncate max-w-full"
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-3 gap-2">
            <label className="block space-y-0.5">
              <span className="flex items-center justify-between text-[9px] text-zinc-500">
                <span>Старт</span>
                <span className="font-mono-num text-zinc-300">{value.triggerSec.toFixed(1)}s</span>
              </span>
              <input
                type="range"
                min={0.2}
                max={20}
                step={0.1}
                value={value.triggerSec}
                onChange={(e) => patch({ triggerSec: Number(e.target.value) })}
                className="w-full accent-zinc-100"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="flex items-center justify-between text-[9px] text-zinc-500">
                <span>Показ</span>
                <span className="font-mono-num text-zinc-300">{value.durationSec.toFixed(1)}s</span>
              </span>
              <input
                type="range"
                min={1.2}
                max={8}
                step={0.1}
                value={value.durationSec}
                onChange={(e) => patch({ durationSec: Number(e.target.value) })}
                className="w-full accent-zinc-100"
              />
            </label>
            <label className="block space-y-0.5">
              <span className="flex items-center justify-between text-[9px] text-zinc-500">
                <span>Масштаб уведы</span>
                <span className="font-mono-num text-zinc-300">{scalePct}%</span>
              </span>
              <input
                type="range"
                min={75}
                max={110}
                step={1}
                value={scalePct}
                onChange={(e) => patch({ scalePct: Number(e.target.value) })}
                className="w-full accent-zinc-100"
              />
            </label>
          </div>
        </div>
      )}
    </div>
  )
}
