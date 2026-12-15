import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ExternalLink, Gift, RefreshCw, Search, Trash2 } from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { sound } from '../../services/sound'

export type GiftCurrency = 'KZT' | 'RUB' | 'BYN' | 'USD'

export interface TelegramGiftItem {
  id: string
  tg_id: string
  name: string
  short_name: string
  photo_url: string
  floor_price: number
  day_volume: number
  volume: number
  market_cap: number
  supply: number
  listed_count: number
  sales_24h_count: number
  is_new: boolean
  is_premarket: boolean
  is_crafted: boolean
  fragment_url: string
}

interface GiftAttr {
  name: string
  rarity: number | null
  center_hex?: string | null
}

interface GiftDetails {
  name: string
  models: GiftAttr[]
  backdrops: GiftAttr[]
  symbols: GiftAttr[]
}

type SortMode = 'all' | 'expensive' | 'cheap' | 'top_sales' | 'low_sales' | 'rare'

const SORT_TABS: { id: SortMode; label: string }[] = [
  { id: 'all', label: 'Все' },
  { id: 'expensive', label: 'Дорогие' },
  { id: 'cheap', label: 'Дешёвые' },
  { id: 'top_sales', label: 'Топ продаж' },
  { id: 'low_sales', label: 'Мало продаж' },
  { id: 'rare', label: 'Редкие' },
]

const CURRENCY_SYM: Record<GiftCurrency, string> = {
  KZT: '₸',
  RUB: '₽',
  BYN: 'Br',
  USD: '$',
}

const FALLBACK_BACKDROPS = [
  '#4c3b6e',
  '#2f5d62',
  '#6b4423',
  '#384c6b',
  '#5e3a4d',
  '#3e5c45',
  '#6b5328',
]

function getFallbackTint(name: string): string {
  let h = 0
  for (let i = 0; i < name.length; i++) {
    h = (h * 31 + name.charCodeAt(i)) | 0
  }
  return FALLBACK_BACKDROPS[Math.abs(h) % FALLBACK_BACKDROPS.length]
}

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '')
  if (clean.length !== 6) return `rgba(82, 82, 91, ${alpha})`
  const r = parseInt(clean.slice(0, 2), 16)
  const g = parseInt(clean.slice(2, 4), 16)
  const b = parseInt(clean.slice(4, 6), 16)
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

function formatConverted(tonAmount: number, currency: GiftCurrency, rates: Record<string, number>): string {
  const rate = rates[currency] || 0
  if (!rate || tonAmount <= 0) return ''
  const val = tonAmount * rate
  const sym = CURRENCY_SYM[currency]
  if (currency === 'USD') return `~$${val.toFixed(2)}`
  if (currency === 'BYN') return `~${val.toFixed(1)} ${sym}`
  return `~${Math.round(val).toLocaleString('ru-RU')} ${sym}`
}

interface GiftsNodeCardProps {
  node: WorkspaceNode
  currency?: GiftCurrency
  onDelete: (id: string) => void
}

export const GiftsNodeCard: React.FC<GiftsNodeCardProps> = ({
  node,
  currency = 'KZT',
  onDelete,
}) => {
  const [gifts, setGifts] = useState<TelegramGiftItem[]>([])
  const [rates, setRates] = useState<Record<string, number>>({
    USD: 1.0,
    RUB: 83.0,
    KZT: 470.0,
    BYN: 3.03,
  })
  const [sortMode, setSortMode] = useState<SortMode>('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [selected, setSelected] = useState<TelegramGiftItem | null>(null)
  const [details, setDetails] = useState<GiftDetails | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)
  const [scrollY, setScrollY] = useState(0)

  const loadGifts = async (forceRefresh = false) => {
    setLoading(true)
    setErr('')
    try {
      const [listRes, ratesRes] = await Promise.all([
        apiRequest<{ ok: boolean; items: TelegramGiftItem[] }>(
          `/api/gifts/list?refresh=${forceRefresh ? 'true' : 'false'}`,
        ),
        apiRequest<{ ok: boolean; rates: Record<string, number> }>('/api/gifts/rates').catch(
          () => null,
        ),
      ])
      setGifts(listRes.items || [])
      if (ratesRes?.rates) setRates(ratesRes.rates)
    } catch (e: any) {
      setErr(e.message || 'Ошибка загрузки подарков')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    loadGifts(false)
  }, [])

  const openGiftDetails = async (item: TelegramGiftItem) => {
    sound.playClick()
    setSelected(item)
    setScrollY(0)
    setDetails(null)
    setDetailsLoading(true)
    try {
      const res = await apiRequest<GiftDetails & { ok: boolean }>(
        `/api/gifts/details/${encodeURIComponent(item.name)}`,
      )
      setDetails({
        name: res.name,
        models: res.models || [],
        backdrops: res.backdrops || [],
        symbols: res.symbols || [],
      })
    } catch {
      setDetails({ name: item.name, models: [], backdrops: [], symbols: [] })
    } finally {
      setDetailsLoading(false)
    }
  }

  const openExternal = (url: string) => {
    if (window.hqElectron?.openExternal) window.hqElectron.openExternal(url)
    else window.open(url, '_blank')
  }

  const filteredAndSorted = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = q
      ? gifts.filter(
          (g) =>
            g.name.toLowerCase().includes(q) || g.short_name.toLowerCase().includes(q),
        )
      : [...gifts]

    if (sortMode === 'expensive') {
      list.sort((a, b) => b.floor_price - a.floor_price)
    } else if (sortMode === 'cheap') {
      list = list.filter((g) => g.floor_price > 0).sort((a, b) => a.floor_price - b.floor_price)
    } else if (sortMode === 'top_sales') {
      list.sort((a, b) => b.sales_24h_count - a.sales_24h_count || b.day_volume - a.day_volume)
    } else if (sortMode === 'low_sales') {
      list.sort((a, b) => a.sales_24h_count - b.sales_24h_count || a.day_volume - b.day_volume)
    } else if (sortMode === 'rare') {
      list = list
        .filter((g) => g.supply > 0)
        .sort((a, b) => a.supply - b.supply || b.floor_price - a.floor_price)
    }
    return list
  }, [gifts, search, sortMode])

  if (selected) {
    const backdropHex = details?.backdrops?.[0]?.center_hex || getFallbackTint(selected.name)
    const collapseT = Math.min(1, Math.max(0, scrollY / 95))
    const imgSize = Math.round(78 - collapseT * 42) // 78px -> 36px
    const headerBgAlpha = (0.42 - collapseT * 0.22).toFixed(3) // dims smoothly on scroll
    const darkMix = (0.15 + collapseT * 0.72).toFixed(3)
    const floorFiat = formatConverted(selected.floor_price, currency, rates)

    return (
      <div
        className="flex flex-col text-xs h-full min-h-0"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        {/* Collapsing Telegram-style Gift Hero Header */}
        <div
          className="relative rounded-xl border border-white/[0.08] overflow-hidden shrink-0 transition-colors duration-150"
          style={{
            background: `linear-gradient(180deg, ${hexToRgba(backdropHex, Number(headerBgAlpha))} 0%, rgba(9, 9, 11, ${darkMix}) 100%)`,
          }}
        >
          <div className="flex items-center justify-between gap-2 px-2.5 pt-2 pb-1">
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setSelected(null)
              }}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#09090B]/70 hover:bg-[#18181B] border border-white/10 text-[10.5px] text-zinc-200 z-10"
            >
              <ArrowLeft className="w-3 h-3" />
              <span>К списку</span>
            </button>

            {/* Mini inline title when scrolled */}
            {collapseT > 0.65 && (
              <span className="font-medium text-[11px] text-zinc-100 truncate">
                {selected.name}
              </span>
            )}

            <button
              type="button"
              onClick={() => openExternal(selected.fragment_url)}
              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#09090B]/70 hover:bg-[#18181B] border border-white/10 font-mono-num text-[10px] text-zinc-200 z-10"
            >
              <span>Fragment</span>
              <ExternalLink className="w-3 h-3" />
            </button>
          </div>

          <div
            className="flex flex-col items-center justify-center px-3 transition-all duration-100"
            style={{
              paddingTop: `${Math.round(4 - collapseT * 4)}px`,
              paddingBottom: `${Math.round(12 - collapseT * 6)}px`,
            }}
          >
            <div
              className="rounded-xl flex items-center justify-center overflow-hidden transition-all duration-100"
              style={{
                width: imgSize,
                height: imgSize,
                background: `radial-gradient(circle, ${hexToRgba(backdropHex, 0.36)} 0%, transparent 72%)`,
              }}
            >
              {selected.photo_url ? (
                <img
                  src={selected.photo_url}
                  alt={selected.name}
                  className="w-full h-full object-contain p-0.5 drop-shadow-[0_6px_14px_rgba(0,0,0,0.65)]"
                />
              ) : (
                <Gift className="w-6 h-6 text-zinc-300" />
              )}
            </div>

            {collapseT < 0.75 && (
              <div
                className="text-center mt-1.5 transition-opacity duration-100"
                style={{ opacity: Math.max(0, 1 - collapseT * 1.45) }}
              >
                <div className="text-sm font-semibold text-zinc-100 leading-tight">
                  {selected.name}
                </div>
                <div className="font-mono-num text-[10px] text-zinc-400 mt-0.5">
                  @{selected.short_name} {selected.tg_id ? `· #${selected.tg_id}` : ''}
                </div>
                {(selected.is_new || selected.is_premarket || selected.is_crafted) && (
                  <div className="flex justify-center gap-1 mt-1">
                    {selected.is_new && (
                      <span className="px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-500/35 font-mono-num text-[9px] text-emerald-300">
                        NEW
                      </span>
                    )}
                    {selected.is_premarket && (
                      <span className="px-1.5 py-0.5 rounded bg-amber-500/20 border border-amber-500/35 font-mono-num text-[9px] text-amber-300">
                        PREMARKET
                      </span>
                    )}
                    {selected.is_crafted && (
                      <span className="px-1.5 py-0.5 rounded bg-white/10 font-mono-num text-[9px] text-zinc-200">
                        CRAFTED
                      </span>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Scrollable Info & Telegram Attributes */}
        <div
          onScroll={(e) => setScrollY(e.currentTarget.scrollTop)}
          onWheel={(e) => e.stopPropagation()}
          className="nowheel flex-1 min-h-0 overflow-y-auto space-y-2 pr-1 pt-2"
        >
          <div className="grid grid-cols-3 gap-1.5">
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Floor</div>
              <div className="font-mono-num text-xs font-semibold text-zinc-100 mt-0.5">
                {selected.floor_price} TON
              </div>
              {floorFiat && (
                <div className="font-mono-num text-[10px] text-emerald-400/90 mt-0.5">
                  {floorFiat}
                </div>
              )}
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Продажи 24ч</div>
              <div className="font-mono-num text-xs font-semibold text-zinc-100 mt-0.5">
                {selected.sales_24h_count}
              </div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Саплай</div>
              <div className="font-mono-num text-xs font-semibold text-zinc-100 mt-0.5">
                {selected.supply.toLocaleString('ru-RU')}
              </div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Объём 24ч</div>
              <div className="font-mono-num text-[11px] text-zinc-200 mt-0.5">
                {selected.day_volume.toLocaleString('ru-RU')} TON
              </div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Листингов</div>
              <div className="font-mono-num text-[11px] text-zinc-200 mt-0.5">
                {selected.listed_count.toLocaleString('ru-RU')}
              </div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Капа</div>
              <div className="font-mono-num text-[11px] text-zinc-200 mt-0.5">
                {Math.round(selected.market_cap).toLocaleString('ru-RU')} TON
              </div>
            </div>
          </div>

          {detailsLoading ? (
            <div className="text-[11px] text-zinc-500 font-mono-num text-center py-3">
              Загрузка атрибутов Telegram...
            </div>
          ) : (
            details && (
              <div className="space-y-2">
                {details.models.length > 0 && (
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2 space-y-1">
                    <div className="font-mono-num text-[9.5px] uppercase text-zinc-500">
                      Модели ({details.models.length})
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {details.models.slice(0, 16).map((m) => (
                        <span
                          key={m.name}
                          className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/[0.07] font-mono-num text-[9.5px] text-zinc-300"
                        >
                          {m.name}
                          {m.rarity !== null ? ` · ${m.rarity}%` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {details.backdrops.length > 0 && (
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2 space-y-1">
                    <div className="font-mono-num text-[9.5px] uppercase text-zinc-500">
                      Фоны ({details.backdrops.length})
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {details.backdrops.slice(0, 16).map((b) => (
                        <span
                          key={b.name}
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#18181B] border border-white/[0.07] font-mono-num text-[9.5px] text-zinc-300"
                        >
                          {b.center_hex && (
                            <span
                              className="w-2 h-2 rounded-full shrink-0"
                              style={{ backgroundColor: b.center_hex }}
                            />
                          )}
                          {b.name}
                          {b.rarity !== null ? ` · ${b.rarity}%` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {details.symbols.length > 0 && (
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2 space-y-1">
                    <div className="font-mono-num text-[9.5px] uppercase text-zinc-500">
                      Узоры ({details.symbols.length})
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {details.symbols.slice(0, 16).map((s) => (
                        <span
                          key={s.name}
                          className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/[0.07] font-mono-num text-[9.5px] text-zinc-300"
                        >
                          {s.name}
                          {s.rarity !== null ? ` · ${s.rarity}%` : ''}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            )
          )}
        </div>
      </div>
    )
  }

  return (
    <div
      className="flex flex-col gap-2 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Search + Refresh */}
      <div className="flex items-center gap-1.5 shrink-0">
        <div className="relative flex-1">
          <Search className="w-3 h-3 text-zinc-500 absolute left-2.5 top-2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск подарка..."
            className="w-full bg-[#09090B] border border-white/10 rounded-lg pl-7 pr-2.5 py-1 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
          />
        </div>
        <button
          type="button"
          onClick={() => {
            sound.playClick()
            loadGifts(true)
          }}
          disabled={loading}
          title="Обновить список подарков"
          className="h-7 px-2.5 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-[10.5px] text-zinc-300 inline-flex items-center gap-1 shrink-0 disabled:opacity-50"
        >
          <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          <span>Обновить</span>
        </button>
      </div>

      {/* Classification / Sort Tabs */}
      <div className="flex flex-wrap gap-1 shrink-0">
        {SORT_TABS.map((t) => {
          const active = sortMode === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                sound.playClick()
                setSortMode(t.id)
              }}
              className={`px-2 py-0.5 rounded-md text-[10px] font-mono-num border transition-colors ${
                active
                  ? 'bg-zinc-100 text-zinc-950 border-white/25 font-medium'
                  : 'bg-[#09090B] text-zinc-400 border-white/[0.07] hover:text-zinc-200'
              }`}
            >
              {t.label}
            </button>
          )
        })}
      </div>

      {err && (
        <div className="text-[10.5px] text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-2.5 py-1.5">
          {err}
        </div>
      )}

      {/* Adaptive 2x3+ Gifts Grid */}
      <div
        onWheel={(e) => e.stopPropagation()}
        className="nowheel flex-1 min-h-0 overflow-y-auto grid grid-cols-[repeat(auto-fill,minmax(155px,1fr))] gap-1.5 pr-1 content-start"
      >
        {filteredAndSorted.length === 0 ? (
          <div className="col-span-full text-[11px] text-zinc-600 text-center py-6 font-mono-num">
            {loading ? 'Загрузка рынка подарков...' : 'Подарки не найдены'}
          </div>
        ) : (
          filteredAndSorted.map((g) => {
            const tint = getFallbackTint(g.name)
            const fiatPrice = formatConverted(g.floor_price, currency, rates)
            return (
              <button
                key={g.id}
                type="button"
                onClick={() => openGiftDetails(g)}
                className="text-left bg-[#09090B] hover:bg-[#16161B] border border-white/[0.08] hover:border-white/20 rounded-xl p-2 flex items-center gap-2 transition-colors"
              >
                <div
                  className="w-11 h-11 rounded-lg border border-white/10 overflow-hidden flex items-center justify-center shrink-0"
                  style={{
                    background: `radial-gradient(circle at 50% 45%, ${hexToRgba(tint, 0.45)} 0%, #111114 95%)`,
                  }}
                >
                  {g.photo_url ? (
                    <img
                      src={g.photo_url}
                      alt={g.name}
                      loading="lazy"
                      className="w-full h-full object-contain p-0.5 drop-shadow-[0_2px_6px_rgba(0,0,0,0.6)]"
                    />
                  ) : (
                    <Gift className="w-4 h-4 text-zinc-400" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11px] font-medium text-zinc-100 truncate">{g.name}</div>
                  <div className="font-mono-num text-[9.5px] text-zinc-300 truncate">
                    {g.floor_price} TON
                  </div>
                  {fiatPrice && (
                    <div className="font-mono-num text-[9px] text-emerald-400/85 truncate">
                      {fiatPrice}
                    </div>
                  )}
                  <div className="font-mono-num text-[8.5px] text-zinc-600 truncate">
                    {g.sales_24h_count} прод./24ч
                  </div>
                </div>
              </button>
            )
          })
        )}
      </div>

      <div className="flex items-center justify-between pt-1 mt-auto shrink-0">
        <span className="font-mono-num text-[9.5px] text-zinc-500">
          {currency} · Показано: {filteredAndSorted.length}
        </span>
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center gap-1 text-[10px] text-zinc-600 hover:text-rose-400"
        >
          <Trash2 className="w-3 h-3" />
          Удалить
        </button>
      </div>
    </div>
  )
}
