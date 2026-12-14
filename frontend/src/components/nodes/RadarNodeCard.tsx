import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ExternalLink, Radar, Sparkles, SlidersHorizontal } from 'lucide-react'
import { RadarOrder, RadarSourceStatus } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'

const NICHES = [
  { id: 'sites', label: 'Сайты' },
  { id: 'bots', label: 'Боты' },
  { id: 'scripts', label: 'Скрипты' },
  { id: 'design', label: 'Дизайн' },
  { id: 'editing', label: 'Монтаж' },
  { id: 'smm', label: 'SMM' },
]

const BOILERPLATE_FIELD_RE =
  /(?:^|[\n|•·/])\s*(?:компания|город|локация|зарплата|занятость|формат(?:\s+работы)?|опыт(?:\s+работы)?)\s*:\s*[^\n|•·/]+/gi
const DECOR_EMOJI_RE =
  /[💼🏢📍🔥⚡🚀💰📌📢✅❗🔴🟢👉💻🌐🎯🆕⭐🌟💎🛠⚙️🧩📝💬📣🔎📲🤖🖥🏷💳💵💸]\ufe0f?/gu
const BUDGET_PAREN_RE = /\(\s*Бюджет\s*:[^)]*\)/gi
const FOR_ALL_RE = /\(\s*для\s+всех\s*\)/gi

function cleanCardText(raw: string, stripBudgetParen = false): string {
  if (!raw) return ''
  let text = raw
    .replace(/<[^>]+>/g, ' ')
    .replace(/&#8381;/g, '₽')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&')
    .replace(DECOR_EMOJI_RE, ' ')
    .trim()
    .replace(BOILERPLATE_FIELD_RE, ' ')
  if (stripBudgetParen) {
    text = text.replace(BUDGET_PAREN_RE, '').replace(FOR_ALL_RE, '')
  }
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[\s\-–—|/·:,;•]+|[\s\-–—|/·:,;•]+$/g, '')
}

function getCleanSummary(title: string, description: string): string {
  const cleanDesc = cleanCardText(description)
  if (!cleanDesc || cleanDesc.length < 10) return ''
  const normTitle = title.toLowerCase().slice(0, 40)
  const normDesc = cleanDesc.toLowerCase()
  if (normTitle && normDesc.startsWith(normTitle)) {
    const rest = cleanDesc.slice(title.length).replace(/^[\s\-–—|/·:,;.]+/, '').trim()
    return rest.length >= 12 ? rest : ''
  }
  if (normDesc === title.toLowerCase()) return ''
  return cleanDesc
}

interface BudgetBadgeStyle {
  label: string
  className: string
  isKzt: boolean
}

function getBudgetBadge(rawBudget: string, region: string): BudgetBadgeStyle {
  const raw = (rawBudget || '').replace(/&#8381;/g, '₽').trim()
  const lower = raw.toLowerCase()
  const isKzt =
    raw.includes('₸') ||
    lower.includes('тенге') ||
    lower.includes('kzt') ||
    lower.includes('kaspi') ||
    lower.includes('каспи')

  if (isKzt) {
    const label = raw.includes('₸') ? raw : `${raw} · ₸`
    return {
      label,
      className:
        'bg-emerald-500/[0.18] text-emerald-200 border-emerald-400/40 shadow-[0_0_12px_rgba(16,185,129,0.16)] font-semibold',
      isKzt: true,
    }
  }

  const isNegotiable =
    !raw ||
    lower === 'договорная' ||
    lower === 'в сообщении' ||
    lower === 'remote / negotiable'

  if (isNegotiable) {
    return {
      label: region === 'GLOBAL' ? 'Negotiable' : 'Договорная',
      className: 'bg-white/[0.04] text-zinc-400 border-white/[0.09] font-normal',
      isKzt: false,
    }
  }

  return {
    label: raw,
    className: 'bg-white/[0.09] text-zinc-100 border-white/20 font-medium',
    isKzt: false,
  }
}

interface RadarNodeCardProps {
  countryFilter?: string
  orders: RadarOrder[]
  sources: RadarSourceStatus[]
  onOrdersUpdate: (orders: RadarOrder[], sources: RadarSourceStatus[]) => void
  onSendOrderToAI: (order: RadarOrder) => void
}

export const RadarNodeCard: React.FC<RadarNodeCardProps> = ({
  countryFilter,
  orders,
  sources,
  onOrdersUpdate,
  onSendOrderToAI,
}) => {
  const region = (countryFilter || 'KZ').toUpperCase()
  const storageKey = `hq_radar_filters_${region}`
  const savedFilters = (() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}')
    } catch {
      return {}
    }
  })()

  const [niches, setNiches] = useState<string[]>(savedFilters.niches || ['sites', 'bots', 'scripts'])
  const [keywords, setKeywords] = useState<string>(savedFilters.keywords || '')
  const [stopWords, setStopWords] = useState<string>(savedFilters.stopWords || '')
  const [minBudget, setMinBudget] = useState<number>(savedFilters.minBudget || 0)
  const [channels, setChannels] = useState<string>(savedFilters.channels || '')
  const [showFilters, setShowFilters] = useState(false)
  const [regionSources, setRegionSources] = useState<RadarSourceStatus[]>([])

  useEffect(() => {
    try {
      localStorage.setItem(
        storageKey,
        JSON.stringify({ niches, keywords, stopWords, minBudget, channels }),
      )
    } catch {
      // ignore
    }
  }, [storageKey, niches, keywords, stopWords, minBudget, channels])

  const runScan = async () => {
    const res = await apiRequest<{ orders: RadarOrder[]; sources: RadarSourceStatus[] }>('/api/radar/scan', {
      method: 'POST',
      body: JSON.stringify({
        countries: [region],
        niches,
        keywords: keywords.split(',').map((s) => s.trim()).filter(Boolean),
        stop_words: stopWords.split(',').map((s) => s.trim()).filter(Boolean),
        min_budget: Number(minBudget) || 0,
        telegram_channels: channels.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    })
    const regionOrders = (res.orders || []).filter(
      (o) => (o.country || '').toUpperCase() === region,
    )
    const otherOrders = orders.filter((o) => (o.country || '').toUpperCase() !== region)
    setRegionSources(res.sources || [])
    onOrdersUpdate([...regionOrders, ...otherOrders], res.sources || [])
  }

  useEffect(() => {
    let cancelled = false
    apiRequest<{ orders: RadarOrder[]; sources: RadarSourceStatus[] }>('/api/radar/orders')
      .then((res) => {
        if (cancelled) return
        const cached = res.orders || []
        const forRegion = cached.filter((o) => (o.country || '').toUpperCase() === region)
        if (forRegion.length > 0) {
          const otherOrders = orders.filter((o) => (o.country || '').toUpperCase() !== region)
          onOrdersUpdate([...forRegion, ...otherOrders], res.sources || [])
        } else {
          runScan().catch(() => {})
        }
      })
      .catch(() => {
        if (!cancelled) runScan().catch(() => {})
      })

    const timer = window.setInterval(() => {
      runScan().catch(() => {})
    }, 180000)

    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [region])

  const toggleItem = (list: string[], val: string, setter: (next: string[]) => void) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val])
  }

  const openUrl = (url: string) => {
    if (window.hqElectron?.openExternal) {
      window.hqElectron.openExternal(url)
    } else {
      window.open(url, '_blank')
    }
  }

  const visibleOrders = orders.filter(
    (o) =>
      (o.country || '').toUpperCase() === region &&
      o.source !== '@it_kz_jobs',
  )

  const displaySources = regionSources.length > 0 ? regionSources : sources
  const budgetPlaceholder = region === 'KZ' ? 'Мин ₸/₽' : region === 'GLOBAL' ? 'Мин $' : 'Мин ₽'

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Strictly isolated regional header (no country toggle buttons) */}
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.06] border border-white/[0.12] font-mono-num text-[10px] font-medium tracking-wide text-zinc-200">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
            {region}
          </span>
          {visibleOrders.length > 0 && (
            <span className="font-mono-num text-[10px] text-zinc-500">
              {visibleOrders.length}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5">
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setShowFilters((v) => !v)}
            title="Фильтры"
            className={`h-[32px] w-[32px] rounded-full border flex items-center justify-center ${
              showFilters
                ? 'bg-zinc-200 text-zinc-950 border-white/20'
                : 'bg-[#18181B] text-zinc-400 border-white/10 hover:text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </motion.button>
          <MorphButton
            label="Скан"
            icon={<Radar className="w-3.5 h-3.5" />}
            onAction={runScan}
          />
        </div>
      </div>

      {/* Smooth Collapsible Filters */}
      <AnimatePresence initial={false}>
        {showFilters && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
            className="overflow-hidden"
          >
            <div className="space-y-2 bg-[#09090B] border border-white/[0.07] rounded-lg p-2.5">
              <div className="flex flex-wrap gap-1">
                {NICHES.map((n) => {
                  const active = niches.includes(n.id)
                  return (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => toggleItem(niches, n.id, setNiches)}
                      className={`px-2 py-0.5 rounded text-[10px] border ${
                        active
                          ? 'bg-[#18181B] text-zinc-100 border-white/25'
                          : 'bg-transparent text-zinc-500 border-white/[0.06] hover:text-zinc-300'
                      }`}
                    >
                      {n.label}
                    </button>
                  )
                })}
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <input
                  placeholder="Ключевые"
                  value={keywords}
                  onChange={(e) => setKeywords(e.target.value)}
                  className="bg-[#111114] border border-white/10 rounded px-2 py-1 text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                />
                <input
                  placeholder="Стоп-слова"
                  value={stopWords}
                  onChange={(e) => setStopWords(e.target.value)}
                  className="bg-[#111114] border border-white/10 rounded px-2 py-1 text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                />
                <input
                  type="number"
                  placeholder={budgetPlaceholder}
                  value={minBudget || ''}
                  onChange={(e) => setMinBudget(Number(e.target.value))}
                  className="bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
                />
              </div>
              <input
                placeholder="TG-каналы (@channel1, @channel2)"
                value={channels}
                onChange={(e) => setChannels(e.target.value)}
                className="w-full bg-[#111114] border border-white/10 rounded px-2 py-1 text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {displaySources.length > 0 && (
        <div className="flex flex-wrap gap-1 text-[9px] font-mono-num">
          {displaySources.slice(0, 6).map((s) => (
            <span
              key={s.source}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#09090B] border border-white/[0.06] text-zinc-400"
            >
              <span className={`w-1.5 h-1.5 rounded-full ${s.status === 'ok' ? 'bg-emerald-400/80' : 'bg-rose-400/70'}`} />
              {s.source}
            </span>
          ))}
        </div>
      )}

      {/* Staggered Orders Feed (wheel-scrollable) */}
      <div
        onWheel={(e) => e.stopPropagation()}
        className="nowheel flex-1 min-h-[140px] max-h-[296px] overflow-y-auto space-y-1.5 pr-1"
      >
        {visibleOrders.length === 0 ? (
          <div className="text-[11px] text-zinc-600 text-center py-4 border border-dashed border-white/[0.07] rounded-lg">
            Нажми «Скан» для поиска онлайн-заказов
          </div>
        ) : (
          visibleOrders.slice(0, 20).map((ord) => {
            const cleanTitle = cleanCardText(ord.title, true) || ord.title
            const cleanSummary = getCleanSummary(cleanTitle, ord.description || '')
            const budgetBadge = getBudgetBadge(ord.budget, region)

            return (
              <div
                key={ord.id}
                className="bg-[#09090B]/90 hover:bg-[#141419] border border-white/[0.08] hover:border-white/[0.15] rounded-lg p-2.5 transition-colors"
              >
                {/* Top row: Source / Region tag + Prominent Budget Badge */}
                <div className="flex items-center justify-between gap-2 mb-1.5">
                  <span className="inline-flex items-center gap-1.5 font-mono-num text-[9.5px] text-zinc-400 min-w-0 truncate">
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80 shrink-0" />
                    <span className="px-1.5 py-[1px] rounded bg-white/[0.05] border border-white/[0.09] text-zinc-300 shrink-0">
                      {ord.country}
                    </span>
                    <span className="truncate text-zinc-500">{ord.source}</span>
                  </span>

                  <span
                    className={`inline-flex items-center px-2 py-0.5 rounded-md border font-mono-num text-[10px] leading-tight whitespace-nowrap shrink-0 ${budgetBadge.className}`}
                  >
                    {budgetBadge.label}
                  </span>
                </div>

                {/* Clean Task Title & Summary */}
                <button
                  type="button"
                  onClick={() => openUrl(ord.url)}
                  className="block w-full text-left text-[11.5px] text-zinc-100 hover:text-white font-medium leading-snug line-clamp-2"
                >
                  {cleanTitle}
                </button>
                {cleanSummary && (
                  <p className="mt-1 text-[10px] text-zinc-500 leading-snug line-clamp-1">
                    {cleanSummary}
                  </p>
                )}

                {/* Bottom row: Meta timestamp + Crisp Quick-Reply / AI-node actions */}
                <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-white/[0.05]">
                  <span className="font-mono-num text-[9px] text-zinc-600 truncate">
                    {ord.published_at || 'Онлайн'}
                  </span>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => openUrl(ord.url)}
                      className="inline-flex items-center justify-center h-[22px] w-[22px] rounded-md bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-400 hover:text-zinc-100 transition-colors"
                      title="Открыть заказ"
                    >
                      <ExternalLink className="w-3 h-3" />
                    </button>
                    <motion.button
                      type="button"
                      whileHover={{ scale: 1.03 }}
                      whileTap={{ scale: 0.96 }}
                      onClick={() => onSendOrderToAI(ord)}
                      className="inline-flex items-center gap-1 h-[22px] px-2 rounded-md bg-zinc-100/10 hover:bg-zinc-100 hover:text-zinc-950 border border-white/15 text-[9.5px] font-medium text-zinc-100 transition-colors"
                    >
                      <Sparkles className="w-2.5 h-2.5" />
                      В AI-узел
                    </motion.button>
                  </div>
                </div>
              </div>
            )
          })
        )}
      </div>
    </div>
  )
}
