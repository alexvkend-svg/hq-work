import React, { useEffect, useMemo, useState } from 'react'
import { ArrowLeft, ExternalLink, Gift, RefreshCw, Search, Trash2 } from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { sound } from '../../services/sound'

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

interface GiftsNodeCardProps {
  node: WorkspaceNode
  onDelete: (id: string) => void
}

export const GiftsNodeCard: React.FC<GiftsNodeCardProps> = ({ node, onDelete }) => {
  const [gifts, setGifts] = useState<TelegramGiftItem[]>([])
  const [sortMode, setSortMode] = useState<SortMode>('all')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [err, setErr] = useState('')
  const [selected, setSelected] = useState<TelegramGiftItem | null>(null)
  const [details, setDetails] = useState<GiftDetails | null>(null)
  const [detailsLoading, setDetailsLoading] = useState(false)

  const loadGifts = async (forceRefresh = false) => {
    setLoading(true)
    setErr('')
    try {
      const res = await apiRequest<{ ok: boolean; items: TelegramGiftItem[] }>(
        `/api/gifts/list?refresh=${forceRefresh ? 'true' : 'false'}`,
      )
      setGifts(res.items || [])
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
    return (
      <div
        className="flex flex-col gap-2.5 text-xs h-full min-h-0"
        onPointerDown={(e) => e.stopPropagation()}
        onWheel={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              sound.playClick()
              setSelected(null)
            }}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 text-[11px] text-zinc-300"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>К списку</span>
          </button>

          <button
            type="button"
            onClick={() => openExternal(selected.fragment_url)}
            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-[#09090B] hover:bg-[#18181B] border border-white/10 font-mono-num text-[10px] text-zinc-300"
          >
            <span>Fragment</span>
            <ExternalLink className="w-3 h-3" />
          </button>
        </div>

        <div className="flex items-center gap-3 bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5 shrink-0">
          <div className="w-14 h-14 rounded-xl bg-[#18181B] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
            {selected.photo_url ? (
              <img
                src={selected.photo_url}
                alt={selected.name}
                className="w-full h-full object-contain p-1"
              />
            ) : (
              <Gift className="w-6 h-6 text-zinc-500" />
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold text-zinc-100 truncate">{selected.name}</div>
            <div className="font-mono-num text-[10px] text-zinc-500 truncate">
              @{selected.short_name} {selected.tg_id ? `· #${selected.tg_id}` : ''}
            </div>
            <div className="flex flex-wrap gap-1 mt-1">
              {selected.is_new && (
                <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-500/30 font-mono-num text-[9px] text-emerald-300">
                  NEW
                </span>
              )}
              {selected.is_premarket && (
                <span className="px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 font-mono-num text-[9px] text-amber-300">
                  PREMARKET
                </span>
              )}
              {selected.is_crafted && (
                <span className="px-1.5 py-0.5 rounded bg-white/10 font-mono-num text-[9px] text-zinc-300">
                  CRAFTED
                </span>
              )}
            </div>
          </div>
        </div>

        <div
          onWheel={(e) => e.stopPropagation()}
          className="nowheel flex-1 min-h-0 max-h-[250px] overflow-y-auto space-y-2 pr-1"
        >
          <div className="grid grid-cols-3 gap-1.5">
            <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2">
              <div className="text-[9px] uppercase text-zinc-500">Floor</div>
              <div className="font-mono-num text-xs font-semibold text-zinc-100 mt-0.5">
                {selected.floor_price} TON
              </div>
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
                      {details.models.slice(0, 14).map((m) => (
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
                      {details.backdrops.slice(0, 14).map((b) => (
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
                      {details.symbols.slice(0, 14).map((s) => (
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

      {/* Gifts Grid with square thumbnail + name */}
      <div
        onWheel={(e) => e.stopPropagation()}
        className="nowheel flex-1 min-h-[160px] max-h-[290px] overflow-y-auto grid grid-cols-2 gap-1.5 pr-1 content-start"
      >
        {filteredAndSorted.length === 0 ? (
          <div className="col-span-2 text-[11px] text-zinc-600 text-center py-6 font-mono-num">
            {loading ? 'Загрузка рынка подарков...' : 'Подарки не найдены'}
          </div>
        ) : (
          filteredAndSorted.map((g) => (
            <button
              key={g.id}
              type="button"
              onClick={() => openGiftDetails(g)}
              className="text-left bg-[#09090B] hover:bg-[#16161B] border border-white/[0.08] hover:border-white/20 rounded-xl p-2 flex items-center gap-2 transition-colors"
            >
              <div className="w-10 h-10 rounded-lg bg-[#18181B] border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                {g.photo_url ? (
                  <img
                    src={g.photo_url}
                    alt={g.name}
                    loading="lazy"
                    className="w-full h-full object-contain p-0.5"
                  />
                ) : (
                  <Gift className="w-4 h-4 text-zinc-500" />
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-medium text-zinc-100 truncate">{g.name}</div>
                <div className="font-mono-num text-[9.5px] text-zinc-400 truncate">
                  {g.floor_price} TON
                </div>
                <div className="font-mono-num text-[9px] text-zinc-600 truncate">
                  {g.sales_24h_count} прод./24ч
                </div>
              </div>
            </button>
          ))
        )}
      </div>

      <div className="flex items-center justify-between pt-1 mt-auto shrink-0">
        <span className="font-mono-num text-[9.5px] text-zinc-500">
          Показано: {filteredAndSorted.length}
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
