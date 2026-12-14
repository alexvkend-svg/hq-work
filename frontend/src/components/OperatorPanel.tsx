import React, { useEffect, useMemo, useRef, useState } from 'react'
import { RefreshCw, Search, ShieldAlert, X } from 'lucide-react'
import { WeeklyReview } from '../types'
import { apiRequest } from '../services/api'
import { sound } from '../services/sound'

interface OperatorAccount {
  id: string
  tg_username: string
  full_name: string
  tier: string
  is_operator: boolean
  has_subscription: boolean
  created_at: number
}

interface OperatorPanelProps {
  operatorUsername: string
  onNotify: (msg: string) => void
}

export const OperatorPanel: React.FC<OperatorPanelProps> = ({
  operatorUsername,
  onNotify,
}) => {
  const [accounts, setAccounts] = useState<OperatorAccount[]>([])
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(false)
  const [selected, setSelected] = useState<OperatorAccount | null>(null)
  const [weekly, setWeekly] = useState<WeeklyReview | null>(null)
  const [revoking, setRevoking] = useState(false)

  // Resizable weekly popup size (width & height)
  const [popupSize, setPopupSize] = useState({ w: 360, h: 380 })
  const resizeRef = useRef<{
    edge: 'e' | 's' | 'se'
    sx: number
    sy: number
    ow: number
    oh: number
  } | null>(null)

  const fetchAccounts = async () => {
    setLoading(true)
    try {
      const res = await apiRequest<{ ok: boolean; accounts: OperatorAccount[] }>(
        `/api/auth/operator/accounts?operator=${encodeURIComponent(operatorUsername)}`,
      )
      setAccounts(res.accounts || [])
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAccounts()
    const timer = window.setInterval(fetchAccounts, 25000)
    return () => window.clearInterval(timer)
  }, [operatorUsername])

  useEffect(() => {
    const onMove = (e: PointerEvent) => {
      const r = resizeRef.current
      if (!r) return
      if ((e.buttons & 1) === 0) {
        resizeRef.current = null
        return
      }
      const dx = e.clientX - r.sx
      const dy = e.clientY - r.sy
      setPopupSize((prev) => ({
        w: r.edge === 'e' || r.edge === 'se' ? Math.max(300, Math.min(700, Math.round(r.ow + dx))) : prev.w,
        h: r.edge === 's' || r.edge === 'se' ? Math.max(280, Math.min(640, Math.round(r.oh + dy))) : prev.h,
      }))
    }
    const onUp = () => {
      resizeRef.current = null
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    window.addEventListener('blur', onUp)
    return () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      window.removeEventListener('blur', onUp)
    }
  }, [])

  const openUserWeekly = async (acc: OperatorAccount) => {
    sound.playClick()
    setSelected(acc)
    setWeekly(null)
    try {
      const res = await apiRequest<{ ok: boolean; review: WeeklyReview }>(
        `/api/auth/operator/user-weekly/${acc.id}?operator=${encodeURIComponent(operatorUsername)}`,
      )
      setWeekly(res.review)
    } catch {
      onNotify('Не удалось загрузить итоги недели')
    }
  }

  const revokeSubscription = async () => {
    if (!selected || revoking) return
    setRevoking(true)
    try {
      await apiRequest('/api/auth/operator/revoke', {
        method: 'POST',
        body: JSON.stringify({
          operator: operatorUsername,
          tg_username: selected.tg_username,
        }),
      })
      sound.playClick()
      onNotify(`Подписка отозвана и аккаунт @${selected.tg_username} удалён`)
      setAccounts((prev) => prev.filter((a) => a.tg_username !== selected.tg_username))
      setSelected(null)
      setWeekly(null)
      await fetchAccounts()
    } catch (err: any) {
      onNotify(err.message || 'Ошибка отзыва подписки')
    } finally {
      setRevoking(false)
    }
  }

  const filteredAccounts = useMemo(() => {
    const q = search.trim().replace(/^@/, '').toLowerCase()
    if (!q) return accounts
    return accounts.filter(
      (a) =>
        a.tg_username.toLowerCase().includes(q) ||
        a.full_name.toLowerCase().includes(q),
    )
  }, [accounts, search])

  const maxDayHours = weekly
    ? Math.max(1, ...weekly.daily_breakdown.map((d) => Math.max(d.work_hours, d.wasted_hours)))
    : 1

  return (
    <div
      className="fixed top-12 left-4 z-40 flex items-start gap-2.5 select-none"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Top-Left Operator Accounts Window */}
      <div className="w-60 rounded-2xl bg-[#111114]/95 border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.75)] p-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="flex items-center gap-1.5 min-w-0">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-300 truncate">
              Оператор · @{operatorUsername}
            </span>
          </div>
          <button
            type="button"
            onClick={fetchAccounts}
            title="Обновить список"
            className="p-1 rounded-md hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-100"
          >
            <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>

        {/* Search input */}
        <div className="relative">
          <Search className="w-3 h-3 text-zinc-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по @юзу..."
            className="w-full select-text bg-[#09090B] border border-white/10 rounded-lg pl-7 pr-2.5 py-1.5 font-mono-num text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
          />
        </div>

        {/* Scrollable Accounts List with visible scrollbar slider + wheel */}
        <div
          onWheel={(e) => e.stopPropagation()}
          className="nowheel max-h-52 overflow-y-scroll pr-1 space-y-1"
          style={{ scrollbarGutter: 'stable' }}
        >
          {filteredAccounts.length === 0 ? (
            <div className="text-[10.5px] text-zinc-600 text-center py-4 font-mono-num">
              Аккаунты не найдены
            </div>
          ) : (
            filteredAccounts.map((acc) => {
              const isSel = selected?.id === acc.id
              const isRevoked = acc.tier === 'revoked'
              return (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => openUserWeekly(acc)}
                  className={`w-full text-left px-2.5 py-1.5 rounded-lg border flex items-center justify-between gap-2 transition-colors ${
                    isSel
                      ? 'bg-[#18181B] border-white/25 text-white'
                      : 'bg-[#09090B] border-white/[0.06] text-zinc-300 hover:border-white/15 hover:text-white'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="font-mono-num text-[11px] font-medium truncate">
                      @{acc.tg_username}
                    </div>
                    <div className="text-[9.5px] text-zinc-500 truncate">{acc.full_name}</div>
                  </div>
                  <span
                    className={`font-mono-num text-[9px] uppercase px-1.5 py-0.5 rounded shrink-0 ${
                      isRevoked
                        ? 'bg-rose-500/15 text-rose-300 border border-rose-500/30'
                        : acc.is_operator
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/30'
                        : 'bg-white/[0.06] text-zinc-400'
                    }`}
                  >
                    {isRevoked ? 'REVOKED' : acc.is_operator ? 'OP' : acc.tier}
                  </span>
                </button>
              )
            })
          )}
        </div>
      </div>

      {/* Resizable Weekly Review Popup to the right */}
      {selected && (
        <div
          style={{ width: popupSize.w, height: popupSize.h }}
          className="relative rounded-2xl bg-[#111114]/95 border border-white/[0.14] shadow-[0_24px_60px_rgba(0,0,0,0.8)] p-3 flex flex-col gap-2.5"
        >
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0">
              <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                ИТОГИ НЕДЕЛИ · @{selected.tg_username}
              </div>
              <div className="text-xs font-semibold text-zinc-100 truncate">
                {selected.full_name}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSelected(null)}
              className="w-6 h-6 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100 shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {!weekly ? (
            <div className="flex-1 flex items-center justify-center text-[11px] text-zinc-500 font-mono-num">
              Загрузка итогов...
            </div>
          ) : (
            <div
              onWheel={(e) => e.stopPropagation()}
              className="nowheel flex-1 min-h-0 overflow-y-auto pr-1 space-y-2.5"
            >
              <div className="grid grid-cols-3 gap-1.5">
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5">
                  <div className="text-[9px] uppercase text-zinc-500">В фокусе</div>
                  <div className="font-dot-matrix text-xl text-white mt-0.5">{weekly.work_hours}h</div>
                </div>
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5">
                  <div className="text-[9px] uppercase text-zinc-500">Фокус</div>
                  <div className="font-dot-matrix text-xl text-white mt-0.5">{weekly.focus_score}%</div>
                </div>
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5">
                  <div className="text-[9px] uppercase text-zinc-500">Пик</div>
                  <div className="font-dot-matrix text-sm text-zinc-200 mt-1">
                    {weekly.peak_hours.split(' - ')[0]}
                  </div>
                </div>
              </div>

              <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5">
                <div className="text-[9.5px] uppercase tracking-wider text-zinc-500 font-mono-num mb-2">
                  Пн — Вс
                </div>
                <div className="grid grid-cols-7 gap-1.5 items-end h-16">
                  {weekly.daily_breakdown.map((d) => {
                    const wPct = Math.max(6, Math.round((d.work_hours / maxDayHours) * 100))
                    const lPct = Math.max(6, Math.round((d.wasted_hours / maxDayHours) * 100))
                    return (
                      <div key={d.day} className="flex flex-col items-center gap-1 h-full justify-end">
                        <div className="w-full flex items-end justify-center gap-0.5 h-12">
                          <div style={{ height: `${wPct}%` }} className="w-2 rounded-t bg-zinc-200/90" />
                          <div style={{ height: `${lPct}%` }} className="w-2 rounded-t bg-zinc-700" />
                        </div>
                        <span className="font-mono-num text-[9px] text-zinc-500">{d.day}</span>
                      </div>
                    )
                  })}
                </div>
              </div>

              {weekly.top_apps.length > 0 && (
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5 space-y-1">
                  <div className="text-[9.5px] uppercase tracking-wider text-zinc-500 font-mono-num">
                    Топ программ
                  </div>
                  {weekly.top_apps.slice(0, 4).map((app) => (
                    <div key={app.process} className="flex items-center justify-between text-[10.5px]">
                      <span className="text-zinc-300 truncate">{app.process}</span>
                      <span className="font-mono-num text-zinc-400">{app.minutes}m</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Big Red Revoke Subscription Button */}
          <button
            type="button"
            disabled={revoking || selected.is_operator || selected.tier === 'revoked'}
            onClick={revokeSubscription}
            className="w-full py-2.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-45 disabled:hover:bg-rose-600 text-white font-semibold text-xs inline-flex items-center justify-center gap-2 shrink-0 transition-colors"
          >
            <ShieldAlert className="w-4 h-4" />
            <span>
              {selected.tier === 'revoked'
                ? 'Подписка уже отозвана'
                : selected.is_operator
                ? 'Аккаунт оператора'
                : revoking
                ? 'Отзыв...'
                : 'Лишить подписки'}
            </span>
          </button>

          {/* Resize Handles (Right, Bottom, Bottom-Right Corner) */}
          <div
            onPointerDown={(e) => {
              e.stopPropagation()
              resizeRef.current = { edge: 'e', sx: e.clientX, sy: e.clientY, ow: popupSize.w, oh: popupSize.h }
            }}
            className="absolute -right-1 top-2 bottom-3 w-2.5 cursor-ew-resize z-20"
          />
          <div
            onPointerDown={(e) => {
              e.stopPropagation()
              resizeRef.current = { edge: 's', sx: e.clientX, sy: e.clientY, ow: popupSize.w, oh: popupSize.h }
            }}
            className="absolute -bottom-1 left-2 right-3 h-2.5 cursor-ns-resize z-20"
          />
          <div
            onPointerDown={(e) => {
              e.stopPropagation()
              resizeRef.current = { edge: 'se', sx: e.clientX, sy: e.clientY, ow: popupSize.w, oh: popupSize.h }
            }}
            className="absolute -right-1 -bottom-1 w-4 h-4 cursor-nwse-resize z-30 flex items-end justify-end p-1"
          >
            <span className="w-2 h-2 border-r-[1.5px] border-b-[1.5px] border-white/40 rounded-br-[2px]" />
          </div>
        </div>
      )}
    </div>
  )
}
