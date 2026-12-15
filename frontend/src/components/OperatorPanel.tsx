import React, { useEffect, useMemo, useRef, useState } from 'react'
import {
  Activity,
  Ban,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LogOut,
  RefreshCw,
  RotateCcw,
  Search,
  Shield,
  ShieldCheck,
  Sliders,
  X,
} from 'lucide-react'
import { WeeklyReview } from '../types'
import { apiRequest } from '../services/api'
import { sound } from '../services/sound'

interface OperatorAccount {
  id: string
  email?: string
  tg_username: string
  full_name: string
  tier: string
  role?: 'op' | 'user'
  is_operator: boolean
  is_root_owner?: boolean
  is_banned?: boolean
  ban_reason?: string
  has_subscription: boolean
  online?: boolean
  last_seen?: number
  plain_password?: string
  session_version?: number
  registered?: boolean
  is_test_account?: boolean
  created_at: number
}

interface OperatorPanelProps {
  operatorUsername: string
  onNotify: (msg: string) => void
  onDetailOpenChange?: (open: boolean) => void
}

function getBadgeInfo(acc: OperatorAccount): { label: string; cls: string } {
  if (acc.is_banned || acc.tier === 'banned') {
    return { label: 'BANNED', cls: 'bg-rose-500/15 text-rose-300 border border-rose-500/30' }
  }
  if (acc.is_operator || acc.role === 'op') {
    return { label: 'OP', cls: 'bg-zinc-100/15 text-zinc-100 border border-white/25' }
  }
  const t = (acc.tier || 'free').toLowerCase()
  if (t === 'pro' || t === 'team') {
    return { label: t.toUpperCase(), cls: 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/25' }
  }
  if (t === 'trial') {
    return { label: 'TRIAL', cls: 'bg-amber-500/15 text-amber-300 border border-amber-500/25' }
  }
  return { label: 'FREE', cls: 'bg-white/[0.05] text-zinc-400 border border-white/[0.08]' }
}

export const OperatorPanel: React.FC<OperatorPanelProps> = ({
  operatorUsername,
  onNotify,
  onDetailOpenChange,
}) => {
  const [accounts, setAccounts] = useState<OperatorAccount[]>([])
  const [search, setSearch] = useState('')
  const [hideTestAccounts, setHideTestAccounts] = useState(true)
  const [loading, setLoading] = useState(false)
  const [collapsed, setCollapsed] = useState(false)
  const [selected, setSelected] = useState<OperatorAccount | null>(null)
  const [activeTab, setActiveTab] = useState<'manage' | 'activity'>('manage')
  const [weekly, setWeekly] = useState<WeeklyReview | null>(null)

  const [showPassword, setShowPassword] = useState(false)
  const [copiedPwd, setCopiedPwd] = useState(false)
  const [busyAction, setBusyAction] = useState<string | null>(null)
  const [confirmReset, setConfirmReset] = useState(false)
  const [banReasonInput, setBanReasonInput] = useState('')

  // Viewport tracking for adaptive scaling & strict non-overlap with left GlassySidebar
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1440,
    h: typeof window !== 'undefined' ? window.innerHeight : 900,
  }))

  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight })
    window.addEventListener('resize', onResize, { passive: true })
    return () => window.removeEventListener('resize', onResize)
  }, [])

  useEffect(() => {
    onDetailOpenChange?.(Boolean(selected))
  }, [selected, onDetailOpenChange])

  // Resizable user admin card dimensions
  const [popupSize, setPopupSize] = useState({ w: 408, h: 486 })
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
      const list = res.accounts || []
      setAccounts(list)
      setSelected((prev) => {
        if (!prev) return null
        const fresh = list.find((a) => a.id === prev.id || a.tg_username === prev.tg_username)
        return fresh ? { ...prev, ...fresh } : prev
      })
    } catch {
      // ignore
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    fetchAccounts()
    const timer = window.setInterval(fetchAccounts, 6000)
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
      const maxW = Math.max(320, Math.min(680, viewport.w - 320))
      const maxH = Math.max(300, Math.min(680, viewport.h - 68))
      setPopupSize((prev) => ({
        w: r.edge === 'e' || r.edge === 'se' ? Math.max(310, Math.min(maxW, Math.round(r.ow + dx))) : prev.w,
        h: r.edge === 's' || r.edge === 'se' ? Math.max(300, Math.min(maxH, Math.round(r.oh + dy))) : prev.h,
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
  }, [viewport.w, viewport.h])

  const openUserCard = async (acc: OperatorAccount) => {
    sound.playClick()
    setSelected(acc)
    setActiveTab('manage')
    setShowPassword(false)
    setConfirmReset(false)
    setBanReasonInput(acc.ban_reason || '')
    setWeekly(null)
    try {
      const res = await apiRequest<{ ok: boolean; account?: OperatorAccount; review: WeeklyReview }>(
        `/api/auth/operator/user-weekly/${encodeURIComponent(acc.id)}?operator=${encodeURIComponent(operatorUsername)}`,
      )
      setWeekly(res.review)
      if (res.account) {
        setSelected((prev) => (prev ? { ...prev, ...res.account } : acc))
      }
    } catch {
      onNotify('Не удалось загрузить данные пользователя')
    }
  }

  const applyAccountUpdate = (updated?: Partial<OperatorAccount>) => {
    if (!updated) return
    setSelected((prev) => (prev ? { ...prev, ...updated } : null))
    setAccounts((prev) =>
      prev.map((a) =>
        a.id === updated.id || a.tg_username === updated.tg_username ? { ...a, ...updated } : a,
      ),
    )
  }

  const handleResetPassword = async () => {
    if (!selected || busyAction) return
    setBusyAction('reset-pwd')
    try {
      const res = await apiRequest<{ ok: boolean; new_password: string; account?: OperatorAccount }>(
        '/api/auth/operator/reset-password',
        {
          method: 'POST',
          body: JSON.stringify({
            operator: operatorUsername,
            user_id: selected.id,
            tg_username: selected.tg_username,
          }),
        },
      )
      sound.playClick()
      applyAccountUpdate({ ...res.account, plain_password: res.new_password })
      setShowPassword(true)
      try {
        await navigator.clipboard.writeText(res.new_password)
      } catch {
        // ignore
      }
      onNotify(`Новый пароль для @${selected.tg_username}: ${res.new_password} (скопирован)`)
    } catch (err: any) {
      onNotify(err.message || 'Ошибка сброса пароля')
    } finally {
      setBusyAction(null)
    }
  }

  const handleSetPlan = async (tier?: string, role?: 'op' | 'user') => {
    if (!selected || busyAction) return
    setBusyAction(`plan-${tier || role}`)
    try {
      const res = await apiRequest<{ ok: boolean; account?: OperatorAccount }>(
        '/api/auth/operator/set-plan',
        {
          method: 'POST',
          body: JSON.stringify({
            operator: operatorUsername,
            user_id: selected.id,
            tg_username: selected.tg_username,
            tier,
            role,
          }),
        },
      )
      sound.playClick()
      if (res.account) applyAccountUpdate(res.account)
      await fetchAccounts()
      onNotify(
        role
          ? `Роль @${selected.tg_username} изменена на ${role.toUpperCase()}`
          : `Тариф @${selected.tg_username} → ${(tier || '').toUpperCase()}`,
      )
    } catch (err: any) {
      onNotify(err.message || 'Ошибка изменения тарифа')
    } finally {
      setBusyAction(null)
    }
  }

  const handleForceLogout = async () => {
    if (!selected || busyAction) return
    setBusyAction('force-logout')
    try {
      const res = await apiRequest<{ ok: boolean; account?: OperatorAccount }>(
        '/api/auth/operator/force-logout',
        {
          method: 'POST',
          body: JSON.stringify({
            operator: operatorUsername,
            user_id: selected.id,
            tg_username: selected.tg_username,
          }),
        },
      )
      sound.playClick()
      if (res.account) applyAccountUpdate(res.account)
      onNotify(`Сессия @${selected.tg_username} принудительно завершена`)
    } catch (err: any) {
      onNotify(err.message || 'Ошибка принудительного выхода')
    } finally {
      setBusyAction(null)
    }
  }

  const handleResetAccount = async () => {
    if (!selected || busyAction) return
    setBusyAction('reset-account')
    try {
      const res = await apiRequest<{ ok: boolean; account?: OperatorAccount }>(
        '/api/auth/operator/reset-account',
        {
          method: 'POST',
          body: JSON.stringify({
            operator: operatorUsername,
            user_id: selected.id,
            tg_username: selected.tg_username,
          }),
        },
      )
      sound.playClick()
      setConfirmReset(false)
      if (res.account) applyAccountUpdate(res.account)
      onNotify(`Аккаунт @${selected.tg_username} сброшен (настройки и статистика обнулены)`)
    } catch (err: any) {
      onNotify(err.message || 'Ошибка сброса аккаунта')
    } finally {
      setBusyAction(null)
    }
  }

  const handleToggleBan = async () => {
    if (!selected || busyAction) return
    const nextBanned = !selected.is_banned
    setBusyAction('ban')
    try {
      const res = await apiRequest<{ ok: boolean; account?: OperatorAccount }>(
        '/api/auth/operator/ban',
        {
          method: 'POST',
          body: JSON.stringify({
            operator: operatorUsername,
            user_id: selected.id,
            tg_username: selected.tg_username,
            banned: nextBanned,
            reason: nextBanned ? banReasonInput.trim() || 'Нарушение правил OBHOD Space' : '',
          }),
        },
      )
      sound.playClick()
      if (res.account) applyAccountUpdate(res.account)
      await fetchAccounts()
      onNotify(
        nextBanned
          ? `Пользователь @${selected.tg_username} забанен`
          : `Пользователь @${selected.tg_username} разбанен`,
      )
    } catch (err: any) {
      onNotify(err.message || 'Ошибка блокировки')
    } finally {
      setBusyAction(null)
    }
  }

  const isBannedAccount = (a: OperatorAccount) => Boolean(a.is_banned || a.tier === 'banned')

  const testAccountsCount = useMemo(
    () => accounts.filter((a) => a.is_test_account).length,
    [accounts],
  )

  const visibleAccounts = useMemo(
    () => (hideTestAccounts ? accounts.filter((a) => !a.is_test_account) : accounts),
    [accounts, hideTestAccounts],
  )

  const defaultAccounts = useMemo(
    () => visibleAccounts.filter((a) => !isBannedAccount(a)),
    [visibleAccounts],
  )

  const onlineCount = useMemo(
    () => defaultAccounts.filter((a) => a.online).length,
    [defaultAccounts],
  )

  const filteredAccounts = useMemo(() => {
    const q = search.trim().replace(/^@/, '').toLowerCase()
    if (!q) return defaultAccounts
    return visibleAccounts.filter(
      (a) =>
        a.tg_username.toLowerCase().includes(q) ||
        a.full_name.toLowerCase().includes(q) ||
        (a.email || '').toLowerCase().includes(q),
    )
  }, [defaultAccounts, visibleAccounts, search])

  const handlePurgeTestAccounts = async () => {
    if (busyAction) return
    setBusyAction('purge-tests')
    try {
      const res = await apiRequest<{ ok: boolean; removed: number }>(
        '/api/auth/operator/purge-test-accounts',
        {
          method: 'POST',
          body: JSON.stringify({ operator: operatorUsername }),
        },
      )
      sound.playClick()
      await fetchAccounts()
      onNotify(`Удалено тестовых аккаунтов: ${res.removed ?? 0}`)
    } catch (err: any) {
      onNotify(err.message || 'Ошибка очистки тестовых аккаунтов')
    } finally {
      setBusyAction(null)
    }
  }

  const maxDayHours = weekly
    ? Math.max(1, ...weekly.daily_breakdown.map((d) => Math.max(d.work_hours, d.wasted_hours)))
    : 1

  // Strict non-overlap geometry with left vertical GlassySidebar (left: 16px, width: 52px, centered vertically ~250px tall)
  const sidebarTopY = Math.floor(viewport.h / 2 - 138)
  const headerBottomY = 46
  const spaceAboveSidebar = sidebarTopY - headerBottomY - 12
  const shiftRightOfSidebar = spaceAboveSidebar < 175
  const leftOffset = shiftRightOfSidebar ? 78 : 16
  const menuWidth = Math.round(Math.max(188, Math.min(238, viewport.w * 0.165)))
  const menuMaxH = shiftRightOfSidebar
    ? Math.max(180, Math.min(340, viewport.h - headerBottomY - 18))
    : Math.max(150, Math.min(290, spaceAboveSidebar))
  const listMaxH = Math.max(64, menuMaxH - 86)

  const effectivePopupW = Math.max(300, Math.min(popupSize.w, viewport.w - leftOffset - menuWidth - 28))
  const effectivePopupH = Math.max(300, Math.min(popupSize.h, viewport.h - headerBottomY - 18))

  const selectedBadge = selected ? getBadgeInfo(selected) : null

  return (
    <div
      style={{
        top: headerBottomY,
        left: 0,
        transform: `translate3d(${leftOffset}px, 0, 0)`,
        transition: 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)',
        willChange: 'transform',
      }}
      className="fixed z-40 flex items-start gap-2.5 select-none pointer-events-none"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Top-Left OWNER MENU Window */}
      <div
        style={{
          width: menuWidth,
          maxHeight: collapsed ? 40 : menuMaxH,
        }}
        className="pointer-events-auto rounded-2xl bg-[#111114]/92 border border-white/[0.12] shadow-[0_20px_50px_rgba(0,0,0,0.72),inset_0_1px_0_rgba(255,255,255,0.08)] p-2 flex flex-col gap-1.5 overflow-hidden"
      >
        <div className="flex items-center justify-between gap-1.5 px-1 shrink-0">
          <button
            type="button"
            onClick={() => {
              sound.playClick()
              setCollapsed((v) => !v)
            }}
            className="flex items-center gap-1.5 min-w-0 text-left group"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shrink-0" />
            <span className="font-mono-num text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-200 group-hover:text-white truncate">
              OWNER MENU
            </span>
            <span className="text-zinc-500 group-hover:text-zinc-300">
              {collapsed ? <ChevronDown className="w-3 h-3" /> : <ChevronUp className="w-3 h-3" />}
            </span>
          </button>
          <div className="flex items-center gap-1 shrink-0">
            {onlineCount > 0 && (
              <span
                title="Сейчас онлайн"
                className="font-mono-num text-[9px] text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-1.5 py-0.5 rounded"
              >
                {onlineCount} онл
              </span>
            )}
            <span className="font-mono-num text-[9px] text-zinc-500 mr-0.5">{defaultAccounts.length}</span>
            <button
              type="button"
              onClick={fetchAccounts}
              title="Обновить список"
              className="p-1 rounded-md hover:bg-white/[0.06] text-zinc-400 hover:text-zinc-100"
            >
              <RefreshCw className={`w-3 h-3 ${loading ? 'animate-spin' : ''}`} />
            </button>
          </div>
        </div>

        {!collapsed && (
          <>
            {/* Search input */}
            <div className="relative shrink-0">
              <Search className="w-3 h-3 text-zinc-500 absolute left-2.5 top-2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Поиск @юза или имени..."
                className="w-full select-text bg-[#09090B] border border-white/10 rounded-lg pl-7 pr-2.5 py-1 font-mono-num text-[10.5px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
            </div>

            {/* Scrollable Accounts List */}
            <div
              onWheel={(e) => e.stopPropagation()}
              style={{ maxHeight: listMaxH, scrollbarGutter: 'stable' }}
              className="nowheel overflow-y-auto pr-0.5 space-y-1 min-h-0"
            >
              {filteredAccounts.length === 0 ? (
                <div className="text-[10px] text-zinc-600 text-center py-3 font-mono-num">
                  Аккаунты не найдены
                </div>
              ) : (
                filteredAccounts.map((acc) => {
                  const isSel = selected?.id === acc.id
                  const badge = getBadgeInfo(acc)
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => openUserCard(acc)}
                      className={`w-full text-left px-2 py-1.5 rounded-lg border flex items-center justify-between gap-1.5 transition-colors ${
                        isSel
                          ? 'bg-[#18181B] border-white/25 text-white'
                          : 'bg-[#09090B] border-white/[0.06] text-zinc-300 hover:border-white/15 hover:text-white'
                      }`}
                    >
                      <div className="min-w-0 flex items-center gap-1.5">
                        <span
                          className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                            acc.is_banned
                              ? 'bg-rose-500'
                              : acc.online
                              ? 'bg-emerald-400'
                              : 'bg-zinc-700'
                          }`}
                        />
                        <div className="min-w-0">
                          <div className="font-mono-num text-[10.5px] font-medium truncate">
                            @{acc.tg_username}
                          </div>
                          <div className="text-[9px] text-zinc-500 truncate">{acc.full_name}</div>
                        </div>
                      </div>
                      <span
                        className={`font-mono-num text-[8.5px] uppercase px-1.5 py-0.5 rounded shrink-0 ${badge.cls}`}
                      >
                        {badge.label}
                      </span>
                    </button>
                  )
                })
              )}
            </div>

            {testAccountsCount > 0 && (
              <div className="shrink-0 flex items-center justify-between gap-1 pt-1 border-t border-white/[0.06]">
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setHideTestAccounts((v) => !v)
                  }}
                  className="font-mono-num text-[9px] text-zinc-500 hover:text-zinc-300 transition-colors"
                >
                  {hideTestAccounts ? `+ Тестовые (${testAccountsCount})` : `Скрыть тесты (${testAccountsCount})`}
                </button>
                <button
                  type="button"
                  disabled={busyAction === 'purge-tests'}
                  onClick={handlePurgeTestAccounts}
                  className="font-mono-num text-[9px] text-rose-400/80 hover:text-rose-300 disabled:opacity-50 transition-colors"
                >
                  {busyAction === 'purge-tests' ? '...' : 'Очистить'}
                </button>
              </div>
            )}
          </>
        )}
      </div>

      {/* Full Owner Admin Card to the right */}
      {selected && (
        <div
          style={{ width: effectivePopupW, height: effectivePopupH }}
          className="pointer-events-auto relative rounded-2xl bg-[#111114]/95 border border-white/[0.14] shadow-[0_24px_60px_rgba(0,0,0,0.82),inset_0_1px_0_rgba(255,255,255,0.08)] p-3 flex flex-col gap-2.5 overflow-hidden"
        >
          {/* Card Header */}
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="min-w-0 flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-[#18181B] border border-white/10 flex items-center justify-center font-mono-num text-xs font-semibold text-zinc-200 shrink-0">
                {(selected.tg_username || 'U').slice(0, 2).toUpperCase()}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold text-zinc-100 truncate">
                    {selected.full_name}
                  </span>
                  {selectedBadge && (
                    <span className={`font-mono-num text-[8.5px] uppercase px-1.5 py-0.5 rounded ${selectedBadge.cls}`}>
                      {selectedBadge.label}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2 font-mono-num text-[10px] text-zinc-500">
                  <span className="truncate">@{selected.tg_username}</span>
                  <span className="inline-flex items-center gap-1">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        selected.online ? 'bg-emerald-400' : 'bg-zinc-600'
                      }`}
                    />
                    {selected.online ? 'Онлайн' : 'Оффлайн'}
                  </span>
                </div>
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

          {/* Segmented Control Tabs: Управление (default) | Активность */}
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[#09090B] border border-white/[0.08] shrink-0">
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setActiveTab('manage')
              }}
              className={`py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'manage'
                  ? 'bg-[#1D1D22] text-white border border-white/[0.12]'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Sliders className="w-3 h-3" />
              <span>Управление</span>
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setActiveTab('activity')
              }}
              className={`py-1.5 rounded-lg text-[11px] font-medium inline-flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'activity'
                  ? 'bg-[#1D1D22] text-white border border-white/[0.12]'
                  : 'text-zinc-400 hover:text-zinc-200 border border-transparent'
              }`}
            >
              <Activity className="w-3 h-3" />
              <span>Активность</span>
            </button>
          </div>

          {/* TAB 1: Управление */}
          {activeTab === 'manage' ? (
            <div
              onWheel={(e) => e.stopPropagation()}
              className="nowheel flex-1 min-h-0 overflow-y-auto pr-1 space-y-2.5"
            >
              {selected.is_banned && (
                <div className="rounded-xl bg-rose-500/10 border border-rose-500/25 px-2.5 py-2 text-[10.5px] text-rose-300">
                  <div className="font-semibold">Аккаунт заблокирован</div>
                  {selected.ban_reason && (
                    <div className="text-rose-300/80 mt-0.5">Причина: {selected.ban_reason}</div>
                  )}
                </div>
              )}

              {/* Section 1: Аккаунт и доступ */}
              <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5 space-y-2">
                <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                  Аккаунт и доступ
                </div>
                <div className="grid grid-cols-2 gap-1.5 text-[10.5px]">
                  <div className="rounded-lg bg-[#111114] border border-white/[0.06] px-2 py-1.5 min-w-0">
                    <div className="text-[9px] text-zinc-500">Логин / Email</div>
                    <div className="font-mono-num text-zinc-200 truncate">{selected.email || selected.tg_username}</div>
                  </div>
                  <div className="rounded-lg bg-[#111114] border border-white/[0.06] px-2 py-1.5 min-w-0">
                    <div className="text-[9px] text-zinc-500">Telegram</div>
                    <div className="font-mono-num text-zinc-200 truncate">@{selected.tg_username}</div>
                  </div>
                </div>

                {/* Password field with Show/Hide + Copy + Reset */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[9.5px] text-zinc-500">
                    <span>Пароль</span>
                    {selected.session_version && (
                      <span className="font-mono-num">Сессия v{selected.session_version}</span>
                    )}
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="flex-1 min-w-0 flex items-center bg-[#111114] border border-white/10 rounded-lg px-2 py-1.5 gap-1.5">
                      <span className="font-mono-num text-[11px] text-zinc-200 truncate flex-1 select-text">
                        {showPassword
                          ? selected.plain_password || 'Скрыт (сбросьте для генерации)'
                          : selected.plain_password
                          ? '••••••••••••'
                          : '••••••••'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        title={showPassword ? 'Скрыть пароль' : 'Показать пароль'}
                        className="text-zinc-400 hover:text-zinc-100 shrink-0"
                      >
                        {showPassword ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                      </button>
                      {selected.plain_password && (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              await navigator.clipboard.writeText(selected.plain_password || '')
                              setCopiedPwd(true)
                              setTimeout(() => setCopiedPwd(false), 1400)
                            } catch {
                              // ignore
                            }
                          }}
                          title="Скопировать пароль"
                          className="text-zinc-400 hover:text-zinc-100 shrink-0"
                        >
                          {copiedPwd ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                        </button>
                      )}
                    </div>
                    <button
                      type="button"
                      disabled={busyAction !== null || selected.registered === false}
                      onClick={handleResetPassword}
                      className="h-8 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 disabled:opacity-45 border border-white/10 text-[10.5px] text-zinc-200 inline-flex items-center gap-1 shrink-0 transition-colors"
                    >
                      <KeyRound className="w-3 h-3" />
                      <span>{busyAction === 'reset-pwd' ? '...' : 'Сбросить'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Section 2: Управление тарифом и ролью */}
              <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                    Управление тарифом
                  </span>
                  <span className="font-mono-num text-[9.5px] text-zinc-400">
                    Роль: {(selected.role || (selected.is_operator ? 'op' : 'user')).toUpperCase()}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleSetPlan('pro')}
                    className={`py-1.5 px-2 rounded-lg text-[10.5px] font-medium border transition-colors ${
                      selected.tier === 'pro' && !selected.is_banned
                        ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-200'
                        : 'bg-[#111114] border-white/[0.08] text-zinc-300 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    Выдать PRO
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleSetPlan('trial')}
                    className={`py-1.5 px-2 rounded-lg text-[10.5px] font-medium border transition-colors ${
                      selected.tier === 'trial' && !selected.is_banned
                        ? 'bg-amber-500/20 border-amber-500/40 text-amber-200'
                        : 'bg-[#111114] border-white/[0.08] text-zinc-300 hover:border-white/20 hover:text-white'
                    }`}
                  >
                    Выдать TRIAL
                  </button>
                  <button
                    type="button"
                    disabled={busyAction !== null || selected.is_root_owner}
                    onClick={() => handleSetPlan('free')}
                    className={`py-1.5 px-2 rounded-lg text-[10.5px] font-medium border transition-colors disabled:opacity-40 ${
                      selected.tier === 'free'
                        ? 'bg-white/10 border-white/25 text-white'
                        : 'bg-[#111114] border-white/[0.08] text-zinc-400 hover:border-white/20 hover:text-zinc-200'
                    }`}
                  >
                    Убрать
                  </button>
                </div>

                {!selected.is_root_owner && selected.registered !== false && (
                  <button
                    type="button"
                    disabled={busyAction !== null}
                    onClick={() => handleSetPlan(undefined, selected.is_operator ? 'user' : 'op')}
                    className="w-full py-1.5 px-2.5 rounded-lg bg-[#111114] hover:bg-[#18181B] border border-white/[0.08] text-[10.5px] text-zinc-300 hover:text-white inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    {selected.is_operator ? <Shield className="w-3 h-3" /> : <ShieldCheck className="w-3 h-3" />}
                    <span>{selected.is_operator ? 'Снять роль OP (сделать USER)' : 'Выдать роль OP (админ)'}</span>
                  </button>
                )}
              </div>

              {/* Section 3: Экстренные действия */}
              <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5 space-y-2">
                <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                  Экстренные действия
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={busyAction !== null || selected.registered === false}
                    onClick={handleForceLogout}
                    className="py-2 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 disabled:opacity-40 border border-white/10 text-[10.5px] text-zinc-200 font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <LogOut className="w-3.5 h-3.5 text-amber-300 shrink-0" />
                    <span className="truncate">Выкинуть из проги</span>
                  </button>

                  {!confirmReset ? (
                    <button
                      type="button"
                      disabled={busyAction !== null || selected.registered === false}
                      onClick={() => setConfirmReset(true)}
                      className="py-2 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 disabled:opacity-40 border border-white/10 text-[10.5px] text-zinc-200 font-medium inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <RotateCcw className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
                      <span className="truncate">Сбросить аккаунт</span>
                    </button>
                  ) : (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={busyAction !== null}
                        onClick={handleResetAccount}
                        className="flex-1 py-2 px-2 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 border border-amber-500/40 text-[10px] text-amber-200 font-semibold"
                      >
                        Точно?
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmReset(false)}
                        className="py-2 px-2 rounded-lg bg-[#18181B] border border-white/10 text-[10px] text-zinc-400 hover:text-white"
                      >
                        Нет
                      </button>
                    </div>
                  )}
                </div>

                {/* Ban / Unban with reason */}
                {!selected.is_root_owner && (
                  <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
                    {!selected.is_banned && (
                      <input
                        type="text"
                        value={banReasonInput}
                        onChange={(e) => setBanReasonInput(e.target.value)}
                        placeholder="Причина бана (необязательно)..."
                        className="w-full select-text bg-[#111114] border border-white/10 rounded-lg px-2.5 py-1.5 text-[10.5px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-rose-500/40"
                      />
                    )}
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={handleToggleBan}
                      className={`w-full py-2 rounded-xl font-semibold text-[11px] inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-45 ${
                        selected.is_banned
                          ? 'bg-emerald-600/85 hover:bg-emerald-500 text-white'
                          : 'bg-rose-600/85 hover:bg-rose-500 text-white'
                      }`}
                    >
                      <Ban className="w-3.5 h-3.5" />
                      <span>
                        {busyAction === 'ban'
                          ? 'Выполнение...'
                          : selected.is_banned
                          ? 'Разбанить пользователя'
                          : 'Забанить пользователя'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          ) : (
            /* TAB 2: Активность */
            !weekly ? (
              <div className="flex-1 flex items-center justify-center text-[11px] text-zinc-500 font-mono-num">
                Загрузка статистики...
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
                  <div className="grid grid-cols-7 gap-1.5 items-end h-20">
                    {weekly.daily_breakdown.map((d) => {
                      const wPct = Math.max(6, Math.round((d.work_hours / maxDayHours) * 100))
                      const lPct = Math.max(6, Math.round((d.wasted_hours / maxDayHours) * 100))
                      return (
                        <div key={d.day} className="flex flex-col items-center gap-1 h-full justify-end">
                          <div className="w-full flex items-end justify-center gap-0.5 h-14">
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
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-2.5 space-y-1.5">
                    <div className="text-[9.5px] uppercase tracking-wider text-zinc-500 font-mono-num">
                      Топ программ
                    </div>
                    {weekly.top_apps.slice(0, 6).map((app) => (
                      <div key={app.process} className="flex items-center justify-between text-[10.5px]">
                        <span className="text-zinc-300 truncate">{app.process}</span>
                        <span className="font-mono-num text-zinc-400">{app.minutes}m</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )
          )}

          {/* Resize Handles */}
          <div
            onPointerDown={(e) => {
              e.stopPropagation()
              resizeRef.current = { edge: 'e', sx: e.clientX, sy: e.clientY, ow: effectivePopupW, oh: effectivePopupH }
            }}
            className="absolute -right-1 top-2 bottom-3 w-2.5 cursor-ew-resize z-20"
          />
          <div
            onPointerDown={(e) => {
              e.stopPropagation()
              resizeRef.current = { edge: 's', sx: e.clientX, sy: e.clientY, ow: effectivePopupW, oh: effectivePopupH }
            }}
            className="absolute -bottom-1 left-2 right-3 h-2.5 cursor-ns-resize z-20"
          />
          <div
            onPointerDown={(e) => {
              e.stopPropagation()
              resizeRef.current = { edge: 'se', sx: e.clientX, sy: e.clientY, ow: effectivePopupW, oh: effectivePopupH }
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
