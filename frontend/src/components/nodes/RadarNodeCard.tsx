import React, { useCallback, useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronUp, ExternalLink, Radar, Sparkles, SlidersHorizontal } from 'lucide-react'
import { RadarOrder, RadarSourceStatus } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'
import { buildShortTaskSummary, formatRelativeTimeRu } from '../../utils/orderSummary'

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

interface OrderCardItemProps {
  ord: RadarOrder
  region: string
  onOpenUrl: (url: string) => void
  onSendOrderToAI: (order: RadarOrder) => void
}

const OrderCardItem: React.FC<OrderCardItemProps> = React.memo(
  ({ ord, region, onOpenUrl, onSendOrderToAI }) => {
    const [expandedFull, setExpandedFull] = useState(false)
    const cleanTitle = cleanCardText(ord.title, true) || ord.title
    const budgetBadge = getBudgetBadge(ord.budget, region)
    const parsed = useMemo(
      () => buildShortTaskSummary(ord.description || '', cleanTitle, ord.budget || ''),
      [ord.description, cleanTitle, ord.budget],
    )

    return (
      <div className="bg-[#0B0C10] hover:bg-[#13151C] border border-white/[0.08] hover:border-white/[0.15] rounded-lg p-2.5 transition-colors">
        <div className="flex items-center justify-between gap-2 mb-1.5">
          <span className="inline-flex items-center gap-1.5 font-mono-num text-[9.5px] text-zinc-400 min-w-0 truncate">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/85 shrink-0" />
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

        <button
          type="button"
          onClick={() => onOpenUrl(ord.url)}
          className="block w-full text-left text-[12px] text-zinc-100 hover:text-white font-semibold tracking-tight leading-snug line-clamp-1"
        >
          {cleanTitle}
        </button>

        {/* Structured "Кратко о задаче" block */}
        <div className="mt-1.5 rounded-md bg-white/[0.025] border border-white/[0.06] px-2 py-1.5 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-num text-[8.5px] uppercase tracking-wider text-zinc-500">
              Кратко о задаче
            </span>
            {parsed.hasMore && (
              <button
                type="button"
                onClick={() => setExpandedFull((v) => !v)}
                className="inline-flex items-center gap-0.5 text-[9.5px] text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                <span>{expandedFull ? 'Свернуть' : 'Развернуть текст'}</span>
                {expandedFull ? (
                  <ChevronUp className="w-2.5 h-2.5" />
                ) : (
                  <ChevronDown className="w-2.5 h-2.5" />
                )}
              </button>
            )}
          </div>

          <p className="text-[10.5px] text-zinc-300 leading-relaxed whitespace-pre-line">
            {expandedFull ? parsed.fullText : parsed.summary}
          </p>

          {parsed.tags.length > 0 && (
            <div className="flex flex-wrap gap-1 pt-0.5">
              {parsed.tags.map((tag) => {
                const toneCls =
                  tag.tone === 'emerald'
                    ? 'bg-emerald-500/10 text-emerald-300 border-emerald-400/25'
                    : tag.tone === 'sky'
                    ? 'bg-sky-500/10 text-sky-300 border-sky-400/25'
                    : tag.tone === 'amber'
                    ? 'bg-amber-500/10 text-amber-200 border-amber-400/25'
                    : 'bg-white/[0.04] text-zinc-400 border-white/[0.08]'
                return (
                  <span
                    key={tag.label}
                    className={`inline-flex items-center px-1.5 py-[1px] rounded border font-mono-num text-[8.5px] leading-tight ${toneCls}`}
                  >
                    {tag.label}
                  </span>
                )
              })}
            </div>
          )}
        </div>

        <div className="flex items-center justify-between gap-2 mt-2 pt-1.5 border-t border-white/[0.05]">
          <span className="font-mono-num text-[9px] text-zinc-500 truncate">
            {ord.published_at || 'Онлайн'}
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => onOpenUrl(ord.url)}
              className="inline-flex items-center justify-center h-[22px] w-[22px] rounded-md bg-white/[0.03] hover:bg-white/[0.09] border border-white/[0.08] text-zinc-400 hover:text-zinc-100 transition-colors"
              title="Открыть заказ"
            >
              <ExternalLink className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => onSendOrderToAI(ord)}
              className="inline-flex items-center gap-1 h-[22px] px-2 rounded-md bg-zinc-100/10 hover:bg-zinc-100 hover:text-zinc-950 border border-white/15 text-[9.5px] font-medium text-zinc-100 transition-colors active:scale-95"
            >
              <Sparkles className="w-2.5 h-2.5" />
              В AI-узел
            </button>
          </div>
        </div>
      </div>
    )
  },
)

interface RadarNodeCardProps {
  countryFilter?: string
  orders: RadarOrder[]
  sources: RadarSourceStatus[]
  backendOnline?: boolean
  lastUpdatedAt?: number | null
  backendError?: string | null
  onOrdersUpdate: (orders: RadarOrder[], sources: RadarSourceStatus[], scannedAt?: number) => void
  onSendOrderToAI: (order: RadarOrder) => void
}

interface RadarApiResponse {
  online?: boolean
  orders: RadarOrder[]
  sources: RadarSourceStatus[]
  scanned_at?: number
}

export const RadarNodeCard: React.FC<RadarNodeCardProps> = React.memo(
  ({
    countryFilter,
    orders,
    sources,
    backendOnline = true,
    lastUpdatedAt = null,
    backendError = null,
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
    const [localOnline, setLocalOnline] = useState<boolean>(backendOnline)
    const [localUpdatedAt, setLocalUpdatedAt] = useState<number | null>(lastUpdatedAt)
    const [localError, setLocalError] = useState<string | null>(backendError)
    const [, setClockTick] = useState(0)

    useEffect(() => {
      const iv = window.setInterval(() => setClockTick((t) => t + 1), 30000)
      return () => window.clearInterval(iv)
    }, [])

    useEffect(() => {
      if (backendOnline) {
        setLocalOnline(true)
        setLocalError(null)
      }
      if (lastUpdatedAt) {
        setLocalUpdatedAt(lastUpdatedAt)
      }
    }, [backendOnline, lastUpdatedAt])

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
      try {
        const res = await apiRequest<RadarApiResponse>('/api/radar/scan', {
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
        const tsMs = res.scanned_at ? res.scanned_at * 1000 : Date.now()
        setRegionSources(res.sources || [])
        setLocalOnline(true)
        setLocalUpdatedAt(tsMs)
        setLocalError(null)
        onOrdersUpdate([...regionOrders, ...otherOrders], res.sources || [], tsMs)
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Не удалось подключиться к сканеру заказов'
        setLocalOnline(false)
        setLocalError(msg)
        throw err
      }
    }

    useEffect(() => {
      let cancelled = false
      apiRequest<RadarApiResponse>(`/api/radar/orders?country=${encodeURIComponent(region)}`)
        .then((res) => {
          if (cancelled) return
          setLocalOnline(true)
          setLocalError(null)
          const tsMs = res.scanned_at ? res.scanned_at * 1000 : Date.now()
          setLocalUpdatedAt(tsMs)
          const cached = res.orders || []
          const forRegion = cached.filter((o) => (o.country || '').toUpperCase() === region)
          if (res.sources?.length) setRegionSources(res.sources)
          if (forRegion.length > 0) {
            const otherOrders = orders.filter((o) => (o.country || '').toUpperCase() !== region)
            onOrdersUpdate([...forRegion, ...otherOrders], res.sources || [], tsMs)
          } else {
            runScan().catch(() => {})
          }
        })
        .catch((err) => {
          if (cancelled) return
          const msg = err instanceof Error ? err.message : 'Сервер заказов недоступен'
          setLocalOnline(false)
          setLocalError(msg)
          runScan().catch(() => {})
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

    const openUrl = useCallback((url: string) => {
      if (window.hqElectron?.openExternal) {
        window.hqElectron.openExternal(url)
      } else {
        window.open(url, '_blank')
      }
    }, [])

    const visibleOrders = useMemo(
      () =>
        orders.filter(
          (o) =>
            (o.country || '').toUpperCase() === region &&
            o.source !== '@it_kz_jobs',
        ),
      [orders, region],
    )

    const displaySources = regionSources.length > 0 ? regionSources : sources
    const hasHealthySource = displaySources.some((s) => s.status === 'ok')
    const isOnline = localOnline || backendOnline || hasHealthySource || visibleOrders.length > 0
    const updatedLabel = formatRelativeTimeRu(localUpdatedAt || lastUpdatedAt)
    const budgetPlaceholder = region === 'KZ' ? 'Мин ₸/₽' : region === 'GLOBAL' ? 'Мин $' : 'Мин ₽'

    return (
      <div
        className="flex flex-col gap-2.5 h-full min-h-0"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* Live Regional Status Header (Online + Last Updated timestamp) */}
        <div className="flex items-center justify-between gap-1.5">
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              title={
                isOnline
                  ? `Радар ${region} активен · обновлено ${updatedLabel}`
                  : localError || backendError || 'Нет подключения к бэкенду сканера'
              }
              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full border font-mono-num text-[10px] font-medium tracking-wide whitespace-nowrap ${
                isOnline
                  ? 'bg-emerald-500/12 border-emerald-400/30 text-emerald-200'
                  : 'bg-rose-500/10 border-rose-400/30 text-rose-300'
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  isOnline ? 'bg-emerald-400' : 'bg-rose-400'
                }`}
              />
              <span>{isOnline ? `Онлайн • ${updatedLabel}` : 'Офлайн'}</span>
            </span>
            {visibleOrders.length > 0 && (
              <span className="font-mono-num text-[10px] text-zinc-500 shrink-0">
                {visibleOrders.length}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => setShowFilters((v) => !v)}
              title="Фильтры"
              className={`h-[32px] w-[32px] rounded-full border flex items-center justify-center transition-transform active:scale-95 ${
                showFilters
                  ? 'bg-zinc-200 text-zinc-950 border-white/20'
                  : 'bg-[#18181B] text-zinc-400 border-white/10 hover:text-zinc-200'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
            <MorphButton
              label="Скан"
              icon={<Radar className="w-3.5 h-3.5" />}
              onAction={runScan}
            />
          </div>
        </div>

        {/* Zero-jank GPU-friendly Filters Drawer */}
        {showFilters && (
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
        )}

        {displaySources.length > 0 && (
          <div className="flex flex-wrap gap-1 text-[9px] font-mono-num">
            {displaySources.slice(0, 6).map((s) => (
              <span
                key={s.source}
                title={s.status === 'ok' ? `${s.source}: ${s.count} постов` : s.error || 'Источник недоступен'}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#09090B] border border-white/[0.06] text-zinc-400"
              >
                <span className={`w-1.5 h-1.5 rounded-full ${s.status === 'ok' ? 'bg-emerald-400/80' : 'bg-rose-400/70'}`} />
                {s.source}
              </span>
            ))}
          </div>
        )}

        {/* Orders Feed (React.memo cards, zero layout thrash) */}
        <div
          onWheel={(e) => e.stopPropagation()}
          className="nowheel flex-1 min-h-[150px] max-h-[340px] overflow-y-auto space-y-2 pr-1"
        >
          {visibleOrders.length === 0 ? (
            <div className="text-[11px] text-zinc-500 text-center py-5 border border-dashed border-white/[0.08] rounded-lg">
              Нажми «Скан» для поиска онлайн-заказов
            </div>
          ) : (
            visibleOrders.slice(0, 20).map((ord) => (
              <OrderCardItem
                key={ord.id}
                ord={ord}
                region={region}
                onOpenUrl={openUrl}
                onSendOrderToAI={onSendOrderToAI}
              />
            ))
          )}
        </div>
      </div>
    )
  },
)
