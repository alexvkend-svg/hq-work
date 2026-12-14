import React, { useEffect, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  ArrowUpRight,
  Coins,
  CreditCard,
  Flame,
  Gift,
  Megaphone,
  Radio,
  Sparkles,
  Star,
  TrendingUp,
  Users,
  X,
  Zap,
} from 'lucide-react'

const OBHOD_BOT_URL = 'https://t.me/obhodpaybot'
const OBHOD_CHANNEL_URL = 'https://t.me/obhodpay'
const DEFAULT_SUPPORT_URL = 'https://t.me/obhodpay_support'

const INITIAL_DELAY_MS = 65000 // ~65s
const REPEAT_INTERVAL_MS = 450000 // ~7.5 min
const AUTO_HIDE_MS = 22000 // 22s

type PromoKind = 'bot' | 'channel' | 'ad'

interface PromoVariant {
  id: string
  kind: PromoKind
  badge: string
  title: string
  description: string
  handle?: string
  url?: string
  cta: string
  icon: React.ReactNode
  dotClass: string
}

function getSupportUrl(): string {
  try {
    const custom = localStorage.getItem('obhod_support_url')?.trim()
    if (custom) return custom
  } catch {
    // ignore storage errors
  }
  return DEFAULT_SUPPORT_URL
}

function deriveHandleFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    const seg = parsed.pathname.replace(/^\/+/, '').split('/')[0]
    if (seg && (parsed.hostname.includes('t.me') || parsed.hostname.includes('telegram.me'))) {
      return `@${seg.replace(/^@/, '')}`
    }
  } catch {
    // ignore invalid URL
  }
  return '@obhodpay_support'
}

const TelegramPlaneIcon: React.FC<{ className?: string }> = ({ className = 'w-3 h-3' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    aria-hidden="true"
    className={className}
  >
    <path d="M21.94 4.66c.29-1.22-.45-1.7-1.28-1.39L2.54 10.26c-1.23.49-1.22 1.19-.21 1.5l4.64 1.45 10.76-6.79c.51-.31.97-.14.59.2L9.6 14.5l-.33 4.86c.48 0 .69-.22.96-.48l2.31-2.25 4.8 3.55c.88.49 1.52.24 1.74-.82l2.86-14.7Z" />
  </svg>
)

// 12 distinct lively promo variations:
// - 5 for @obhodpaybot
// - 4 for @obhodpay
// - 3 native ad cards ("Тут могла быть ваша реклама")
const PROMO_VARIANTS: PromoVariant[] = [
  // 1) Bot #1 — Steam 0%
  {
    id: 'bot-steam',
    kind: 'bot',
    badge: 'OBHOD PAY',
    title: 'Пополнение Steam под 0%',
    description: 'Моментальное зачисление баланса Steam по логину — без лишних наценок и скрытых комиссий.',
    handle: '@obhodpaybot',
    url: OBHOD_BOT_URL,
    cta: 'Пополнить',
    icon: <Zap className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
    dotClass: 'bg-emerald-400',
  },
  // 2) Channel #1 — Live FX & crypto rates
  {
    id: 'channel-rates',
    kind: 'channel',
    badge: 'OBHOD КАНАЛ',
    title: 'Живые курсы валют и крипты',
    description: 'Свежие котировки USDT, USD, KZT и RUB каждый день — удобно следить за выгодным моментом.',
    handle: '@obhodpay',
    url: OBHOD_CHANNEL_URL,
    cta: 'Смотреть',
    icon: <TrendingUp className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
    dotClass: 'bg-sky-400',
  },
  // 3) Bot #2 — Foreign subscriptions
  {
    id: 'bot-subs',
    kind: 'bot',
    badge: 'OBHOD PAY',
    title: 'ChatGPT, Spotify и подписки',
    description: 'Оплата зарубежных сервисов, AI-инструментов и облачных подписок за пару минут прямо в Telegram.',
    handle: '@obhodpaybot',
    url: OBHOD_BOT_URL,
    cta: 'Оплатить',
    icon: <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
    dotClass: 'bg-emerald-400',
  },
  // 4) Ad #1 — Native placement
  {
    id: 'ad-workspace',
    kind: 'ad',
    badge: 'OBHOD SPACE · ADS',
    title: 'Тут могла быть ваша реклама',
    description: 'Разместите ваш сервис, продукт или Telegram-канал нативно внутри рабочего пространства OBHOD Space.',
    cta: 'Написать в поддержку',
    icon: <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
    dotClass: 'bg-amber-400',
  },
  // 5) Bot #3 — Telegram Stars
  {
    id: 'bot-stars',
    kind: 'bot',
    badge: 'OBHOD PAY',
    title: 'Telegram Stars без переплат',
    description: 'Быстрая покупка звёзд для подарков, ботов и Mini Apps — моментальная доставка на любой аккаунт.',
    handle: '@obhodpaybot',
    url: OBHOD_BOT_URL,
    cta: 'Купить Stars',
    icon: <Star className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
    dotClass: 'bg-emerald-400',
  },
  // 6) Channel #2 — Bonuses & giveaways
  {
    id: 'channel-giveaways',
    kind: 'channel',
    badge: 'OBHOD КАНАЛ',
    title: 'Розыгрыши, бонусы и промокоды',
    description: 'Регулярные дропы кэшбэка, подарочных карт и закрытых промокодов для подписчиков канала.',
    handle: '@obhodpay',
    url: OBHOD_CHANNEL_URL,
    cta: 'Забрать',
    icon: <Gift className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
    dotClass: 'bg-sky-400',
  },
  // 7) Bot #4 — Fast USDT / KZT / RUB exchange
  {
    id: 'bot-exchange',
    kind: 'bot',
    badge: 'OBHOD PAY',
    title: 'Обмен USDT · KZT · RUB',
    description: 'Быстрый и прозрачный обмен валют с честным курсом и без скрытых комиссий 24/7.',
    handle: '@obhodpaybot',
    url: OBHOD_BOT_URL,
    cta: 'Обменять',
    icon: <Coins className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
    dotClass: 'bg-emerald-400',
  },
  // 8) Ad #2 — Audience reach
  {
    id: 'ad-audience',
    kind: 'ad',
    badge: 'OBHOD SPACE · ADS',
    title: 'Тут могла быть ваша реклама',
    description: 'Покажите свой проект активной аудитории разработчиков, фрилансеров и креаторов в OBHOD Space.',
    cta: 'Написать в поддержку',
    icon: <Megaphone className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
    dotClass: 'bg-amber-400',
  },
  // 9) Channel #3 — Updates & drops
  {
    id: 'channel-updates',
    kind: 'channel',
    badge: 'OBHOD КАНАЛ',
    title: 'Обновления и дропы OBHOD',
    description: 'Узнавайте первыми о новых платёжных направлениях, функциях OBHOD Space и выгодных лимитах.',
    handle: '@obhodpay',
    url: OBHOD_CHANNEL_URL,
    cta: 'Подписаться',
    icon: <Radio className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
    dotClass: 'bg-sky-400',
  },
  // 10) Bot #5 — Digital gift cards
  {
    id: 'bot-gifts',
    kind: 'bot',
    badge: 'OBHOD PAY',
    title: 'Цифровые карты и ваучеры',
    description: 'App Store, PlayStation, Xbox, Netflix и игровые ключи с мгновенной выдачей сразу после оплаты.',
    handle: '@obhodpaybot',
    url: OBHOD_BOT_URL,
    cta: 'Выбрать',
    icon: <CreditCard className="w-3.5 h-3.5 text-emerald-300 shrink-0" />,
    dotClass: 'bg-emerald-400',
  },
  // 11) Channel #4 — Community perks
  {
    id: 'channel-community',
    kind: 'channel',
    badge: 'OBHOD КАНАЛ',
    title: 'Привилегии комьюнити OBHOD',
    description: 'Инсайды по зарубежным оплатам, полезные гайды и специальные условия для участников канала.',
    handle: '@obhodpay',
    url: OBHOD_CHANNEL_URL,
    cta: 'Открыть',
    icon: <Users className="w-3.5 h-3.5 text-sky-300 shrink-0" />,
    dotClass: 'bg-sky-400',
  },
  // 12) Ad #3 — Native workspace offer
  {
    id: 'ad-partner',
    kind: 'ad',
    badge: 'OBHOD SPACE · ADS',
    title: 'Тут могла быть ваша реклама',
    description: 'Нативный формат без баннерной слепоты: ваш оффер аккуратно появляется прямо в рабочем пространстве.',
    cta: 'Написать в поддержку',
    icon: <Flame className="w-3.5 h-3.5 text-amber-300 shrink-0" />,
    dotClass: 'bg-amber-400',
  },
]

export const ObhodPayPopup: React.FC = () => {
  const [visible, setVisible] = useState(false)
  const [promoIdx, setPromoIdx] = useState(0)
  const hasShownRef = useRef(false)
  const hideTimerRef = useRef<number | null>(null)

  const clearHideTimer = () => {
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current)
      hideTimerRef.current = null
    }
  }

  const dismiss = () => {
    clearHideTimer()
    setVisible(false)
  }

  useEffect(() => {
    const triggerPromo = () => {
      clearHideTimer()
      if (hasShownRef.current) {
        setPromoIdx((prev) => (prev + 1) % PROMO_VARIANTS.length)
      } else {
        hasShownRef.current = true
      }
      setVisible(true)
      hideTimerRef.current = window.setTimeout(() => {
        setVisible(false)
        hideTimerRef.current = null
      }, AUTO_HIDE_MS)
    }

    let repeatTimer: number | null = null
    const initialTimer = window.setTimeout(() => {
      triggerPromo()
      repeatTimer = window.setInterval(triggerPromo, REPEAT_INTERVAL_MS)
    }, INITIAL_DELAY_MS)

    return () => {
      window.clearTimeout(initialTimer)
      if (repeatTimer !== null) window.clearInterval(repeatTimer)
      clearHideTimer()
    }
  }, [])

  const promo = PROMO_VARIANTS[promoIdx] || PROMO_VARIANTS[0]
  const targetUrl = promo.kind === 'ad' ? getSupportUrl() : promo.url || OBHOD_BOT_URL
  const handleLabel =
    promo.kind === 'ad' ? deriveHandleFromUrl(targetUrl) : promo.handle || '@obhodpaybot'

  const openTarget = () => {
    if (window.hqElectron?.openExternal) {
      window.hqElectron.openExternal(targetUrl)
    } else {
      window.open(targetUrl, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          key={promo.id}
          role="button"
          tabIndex={0}
          onClick={openTarget}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openTarget()
            }
          }}
          initial={{ opacity: 0, x: -36, y: 12, scale: 0.95 }}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
          exit={{ opacity: 0, x: -32, y: 8, scale: 0.95 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'fixed',
            left: '24px',
            bottom: '24px',
            right: 'auto',
            zIndex: 9999,
            maxWidth: 'calc(100vw - 48px)',
          }}
          className="w-[336px] rounded-2xl liquid-glass bg-[#0b0d12]/[0.92] border border-white/[0.16] p-3.5 cursor-pointer select-none shadow-[0_24px_60px_rgba(0,0,0,0.72)] hover:border-white/30 transition-colors"
        >
          <div className="relative z-10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.15] font-mono-num text-[9.5px] font-semibold tracking-wider text-zinc-100 uppercase">
                <span className={`w-1.5 h-1.5 rounded-full ${promo.dotClass} animate-pulse`} />
                {promo.badge}
              </span>
              <button
                type="button"
                aria-label="Закрыть уведомление"
                onClick={(e) => {
                  e.stopPropagation()
                  dismiss()
                }}
                className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.12] transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-white leading-snug flex items-center gap-1.5">
                {promo.icon}
                <span>{promo.title}</span>
              </div>
              <p className="text-[11px] text-zinc-300 leading-relaxed">
                {promo.description}
              </p>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation()
                  openTarget()
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.11] hover:bg-white/[0.19] border border-white/[0.22] text-zinc-100 font-mono-num text-[10px] font-medium shadow-[inset_0_1px_0_rgba(255,255,255,0.14)] transition-colors min-w-0"
              >
                <TelegramPlaneIcon className="w-3 h-3 text-sky-300 shrink-0" />
                <span className="truncate">{handleLabel}</span>
              </button>

              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[10.5px] font-semibold shrink-0 whitespace-nowrap transition-colors">
                <span>{promo.cta}</span>
                <ArrowUpRight className="w-3 h-3 shrink-0" />
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
