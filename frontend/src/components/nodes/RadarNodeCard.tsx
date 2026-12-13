import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ExternalLink, Radar, Sparkles, SlidersHorizontal } from 'lucide-react'
import { RadarOrder, RadarSourceStatus } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'

const COUNTRIES = ['KZ', 'RU', 'BY', 'UA']
const NICHES = [
  { id: 'sites', label: 'Сайты' },
  { id: 'bots', label: 'Боты' },
  { id: 'scripts', label: 'Скрипты' },
  { id: 'design', label: 'Дизайн' },
  { id: 'editing', label: 'Монтаж' },
  { id: 'smm', label: 'SMM' },
]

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
  const storageKey = countryFilter ? `hq_radar_filters_${countryFilter}` : 'hq_radar_filters'
  const savedFilters = (() => {
    try {
      return JSON.parse(localStorage.getItem(storageKey) || '{}')
    } catch {
      return {}
    }
  })()

  const [countries, setCountries] = useState<string[]>(
    countryFilter ? [countryFilter] : savedFilters.countries || ['KZ', 'RU', 'BY', 'UA'],
  )
  const [niches, setNiches] = useState<string[]>(savedFilters.niches || ['sites', 'bots', 'scripts'])
  const [keywords, setKeywords] = useState<string>(savedFilters.keywords || '')
  const [stopWords, setStopWords] = useState<string>(savedFilters.stopWords || '')
  const [minBudget, setMinBudget] = useState<number>(savedFilters.minBudget || 0)
  const [channels, setChannels] = useState<string>(savedFilters.channels || '')
  const [showFilters, setShowFilters] = useState(false)

  useEffect(() => {
    try {
      localStorage.setItem(
        'hq_radar_filters',
        JSON.stringify({ countries, niches, keywords, stopWords, minBudget, channels }),
      )
    } catch {
      // ignore
    }
  }, [countries, niches, keywords, stopWords, minBudget, channels])

  useEffect(() => {
    apiRequest<{ orders: RadarOrder[]; sources: RadarSourceStatus[] }>('/api/radar/orders')
      .then((res) => onOrdersUpdate(res.orders || [], res.sources || []))
      .catch(() => {})
  }, [])

  const toggleItem = (list: string[], val: string, setter: (next: string[]) => void) => {
    setter(list.includes(val) ? list.filter((x) => x !== val) : [...list, val])
  }

  const runScan = async () => {
    const res = await apiRequest<{ orders: RadarOrder[]; sources: RadarSourceStatus[] }>('/api/radar/scan', {
      method: 'POST',
      body: JSON.stringify({
        countries,
        niches,
        keywords: keywords.split(',').map((s) => s.trim()).filter(Boolean),
        stop_words: stopWords.split(',').map((s) => s.trim()).filter(Boolean),
        min_budget: Number(minBudget) || 0,
        telegram_channels: channels.split(',').map((s) => s.trim()).filter(Boolean),
      }),
    })
    onOrdersUpdate(res.orders || [], res.sources || [])
  }

  const openUrl = (url: string) => {
    if (window.hqElectron?.openExternal) {
      window.hqElectron.openExternal(url)
    } else {
      window.open(url, '_blank')
    }
  }

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-1.5">
        <div className="flex items-center gap-1">
          {COUNTRIES.map((c) => {
            const active = countries.includes(c)
            return (
              <motion.button
                key={c}
                type="button"
                whileHover={{ scale: 1.04 }}
                whileTap={{ scale: 0.95 }}
                onClick={() => toggleItem(countries, c, setCountries)}
                className={`px-1.5 py-1 rounded text-[10px] font-mono-num border ${
                  active
                    ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
                    : 'bg-[#09090B] text-zinc-500 border-white/10 hover:text-zinc-300'
                }`}
              >
                {c}
              </motion.button>
            )
          })}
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
                  placeholder="Мин ₽"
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

      {sources.length > 0 && (
        <div className="flex flex-wrap gap-1 text-[9px] font-mono-num">
          {sources.slice(0, 6).map((s) => (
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
        {(() => {
          const visibleOrders = countryFilter
            ? orders.filter((o) => o.country === countryFilter)
            : orders
          if (visibleOrders.length === 0) {
            return (
              <div className="text-[11px] text-zinc-600 text-center py-4 border border-dashed border-white/[0.07] rounded-lg">
                Нажми «Скан» для поиска онлайн-заказов
              </div>
            )
          }
          return visibleOrders.slice(0, 20).map((ord, idx) => (
            <motion.div
              key={ord.id}
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30, delay: Math.min(idx * 0.025, 0.25) }}
              className="bg-[#09090B] hover:bg-[#151519] border border-white/[0.07] rounded-lg p-2"
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => openUrl(ord.url)}
                  className="text-left text-[11px] text-zinc-200 hover:text-white font-medium leading-snug line-clamp-2"
                >
                  {ord.title}
                </button>
                <button
                  type="button"
                  onClick={() => openUrl(ord.url)}
                  className="text-zinc-600 hover:text-zinc-200 shrink-0 mt-0.5"
                  title="Открыть заказ"
                >
                  <ExternalLink className="w-3 h-3" />
                </button>
              </div>
              <div className="flex items-center justify-between mt-1.5 pt-1 border-t border-white/[0.05]">
                <span className="font-mono-num text-[9.5px] text-zinc-500 inline-flex items-center gap-1.5">
                  <span className="px-1 py-0.2 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[8.5px]">
                    ONLINE
                  </span>
                  {ord.country} · {ord.source} · <span className="text-zinc-300">{ord.budget}</span>
                </span>
                <motion.button
                  type="button"
                  whileHover={{ scale: 1.03 }}
                  whileTap={{ scale: 0.96 }}
                  onClick={() => onSendOrderToAI(ord)}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#18181B] hover:bg-zinc-700 border border-white/10 text-[9.5px] text-zinc-200"
                >
                  <Sparkles className="w-2.5 h-2.5" />
                  В AI-узел
                </motion.button>
              </div>
            </motion.div>
          ))
        })()}
      </div>
    </div>
  )
}
