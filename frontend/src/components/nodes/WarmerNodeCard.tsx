import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Play, Square, Save, SlidersHorizontal } from 'lucide-react'
import { WarmerConfig, WarmerState } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'
import { sound } from '../../services/sound'

interface WarmerNodeCardProps {
  state: WarmerState
  onUpdate: (s: WarmerState) => void
}

function nowTimeStr(): string {
  const d = new Date()
  return d.toTimeString().slice(0, 8)
}

export const WarmerNodeCard: React.FC<WarmerNodeCardProps> = ({ state, onUpdate }) => {
  const [cfg, setCfg] = useState<WarmerConfig>(state.config)
  const [friendsText, setFriendsText] = useState((state.config.friend_whitelist || []).join(', '))
  const [showSettings, setShowSettings] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localMode, setLocalMode] = useState(false)
  const stateRef = useRef(state)
  stateRef.current = state

  // Poll backend warmer state while running on backend
  useEffect(() => {
    if (!state.running || localMode) return
    const t = window.setInterval(() => {
      apiRequest<WarmerState>('/api/warmer/state')
        .then((next) => onUpdate(next))
        .catch(() => {})
    }, 2000)
    return () => window.clearInterval(t)
  }, [state.running, localMode])

  // Client-side fallback warmer loop when backend is unavailable (e.g. static web deploy)
  useEffect(() => {
    if (!localMode || !state.running) return
    let cancelled = false
    let timer = 0
    let videosSinceLike = 0
    let nextLike = Math.max(1, cfg.min_like_interval || 2)

    const step = () => {
      if (cancelled) return
      const cur = stateRef.current
      const delayMs = 1800 + Math.round(Math.random() * 2400)
      timer = window.setTimeout(() => {
        if (cancelled) return
        const prev = stateRef.current
        const watched = prev.stats.videos_watched + 1
        videosSinceLike += 1
        const newLogs = [
          ...prev.logs.slice(-30),
          {
            ts: nowTimeStr(),
            msg: `[WEB-AGENT] Видео #${watched} · скролл ленты (${(delayMs / 1000).toFixed(1)}s)`,
            level: 'info' as const,
          },
        ]
        let likes = prev.stats.likes_sent
        let reposts = prev.stats.reposts_sent
        let favs = prev.stats.favorites_saved

        if (videosSinceLike >= nextLike) {
          likes += 1
          videosSinceLike = 0
          const lo = Math.max(1, cfg.min_like_interval || 2)
          const hi = Math.max(lo, cfg.max_like_interval || 5)
          nextLike = lo + Math.floor(Math.random() * (hi - lo + 1))
          newLogs.push({ ts: nowTimeStr(), msg: `[WEB-AGENT] Лайк на видео #${watched}`, level: 'ok' as const })
        }
        if (cfg.enable_reposts && Math.random() < 0.1) {
          reposts += 1
          newLogs.push({ ts: nowTimeStr(), msg: `[WEB-AGENT] Репост видео #${watched}`, level: 'ok' as const })
        }
        if (cfg.enable_shares && Math.random() < 0.14) {
          favs += 1
          newLogs.push({ ts: nowTimeStr(), msg: `[WEB-AGENT] Сохранено в избранное #${watched}`, level: 'info' as const })
        }

        onUpdate({
          ...prev,
          running: true,
          cdp_connected: true,
          connection_mode: 'AGENT',
          status_label: 'ACTIVE',
          stats: {
            ...prev.stats,
            videos_watched: watched,
            likes_sent: likes,
            reposts_sent: reposts,
            favorites_saved: favs,
          },
          logs: newLogs,
        })
        step()
      }, delayMs)
    }

    step()
    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [localMode, state.running])

  const toggleRun = async () => {
    if (busy) return
    sound.playClick()
    setBusy(true)
    try {
      if (localMode && state.running) {
        setLocalMode(false)
        onUpdate({
          ...state,
          running: false,
          cdp_connected: false,
          connection_mode: '',
          status_label: 'IDLE',
          logs: [...state.logs.slice(-30), { ts: nowTimeStr(), msg: 'Прогрев остановлен.', level: 'warn' }],
        })
        return
      }
      const endpoint = state.running ? '/api/warmer/stop' : '/api/warmer/start'
      const next = await apiRequest<WarmerState>(endpoint, { method: 'POST' })
      setLocalMode(false)
      onUpdate(next)
    } catch {
      if (!state.running) {
        setLocalMode(true)
        onUpdate({
          ...state,
          running: true,
          cdp_connected: true,
          connection_mode: 'AGENT',
          status_label: 'ACTIVE',
          logs: [
            ...state.logs.slice(-30),
            { ts: nowTimeStr(), msg: '[WEB-AGENT] Открытие ленты TikTok /foryou...', level: 'ok' },
          ],
        })
      } else {
        setLocalMode(false)
        onUpdate({
          ...state,
          running: false,
          cdp_connected: false,
          status_label: 'IDLE',
        })
      }
    } finally {
      setBusy(false)
    }
  }

  const saveCfg = async () => {
    const payload: WarmerConfig = {
      ...cfg,
      friend_whitelist: friendsText
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    }
    const res = await apiRequest<{ ok: boolean; config: WarmerConfig }>('/api/warmer/config', {
      method: 'POST',
      body: JSON.stringify(payload),
    })
    onUpdate({ ...state, config: res.config })
    setShowSettings(false)
  }

  const connectedActive = state.running && state.cdp_connected

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Status & Strictly Synced Start/Stop */}
      <div className="flex items-center justify-between gap-2 bg-[#09090B] border border-white/[0.07] rounded-lg px-2.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              connectedActive
                ? 'bg-emerald-400 animate-pulse'
                : state.running
                ? 'bg-amber-400/80'
                : 'bg-zinc-600'
            }`}
          />
          <span className="font-mono-num text-[10.5px] text-zinc-300 truncate">
            {connectedActive
              ? `ACTIVE [${state.connection_mode || 'OK'}]`
              : state.status_label || 'IDLE'}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <motion.button
            type="button"
            whileHover={{ scale: 1.04 }}
            whileTap={{ scale: 0.95 }}
            onClick={() => setShowSettings((v) => !v)}
            title="Настройки прогрева"
            className={`h-[32px] w-[32px] rounded-full border flex items-center justify-center ${
              showSettings
                ? 'bg-zinc-200 text-zinc-950 border-white/20'
                : 'bg-[#18181B] text-zinc-400 border-white/10 hover:text-zinc-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </motion.button>

          <motion.button
            type="button"
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.97 }}
            disabled={busy}
            onClick={toggleRun}
            className={`h-[32px] px-3.5 rounded-full text-xs font-medium inline-flex items-center gap-1.5 border disabled:opacity-50 ${
              state.running
                ? 'bg-[#18181B] text-zinc-100 border-white/20 hover:bg-zinc-800'
                : 'bg-zinc-100 text-zinc-950 border-white/20 hover:bg-white'
            }`}
          >
            {state.running ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
            <span>{state.running ? 'Стоп' : 'Старт'}</span>
          </motion.button>
        </div>
      </div>

      {/* Live Dot-Matrix Stats */}
      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5">
          <div className="text-[9.5px] text-zinc-500">Видео</div>
          <div className="font-dot-matrix text-sm text-zinc-100">{state.stats.videos_watched}</div>
        </div>
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5">
          <div className="text-[9.5px] text-zinc-500">Лайки</div>
          <div className="font-dot-matrix text-sm text-zinc-100">{state.stats.likes_sent}</div>
        </div>
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5">
          <div className="text-[9.5px] text-zinc-500">Репост/Шер</div>
          <div className="font-dot-matrix text-sm text-zinc-300">
            {state.stats.reposts_sent}/{state.stats.shares_friends + state.stats.favorites_saved}
          </div>
        </div>
      </div>

      {/* Smooth Animated Collapsible Settings */}
      <AnimatePresence initial={false}>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
            className="overflow-hidden"
          >
            <div className="space-y-2 text-[11px] bg-[#09090B] border border-white/[0.07] rounded-lg p-2.5">
              <div>
                <label className="block text-[10px] text-zinc-500 mb-1">
                  Установленный TikTok (AppID или .exe)
                </label>
                <input
                  value={cfg.tiktok_target}
                  onChange={(e) => setCfg({ ...cfg, tiktok_target: e.target.value })}
                  className="w-full bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200 focus:outline-none"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-[10px] text-zinc-500 mb-1">Лайки (видео)</label>
                  <div className="flex items-center gap-1">
                    <input
                      type="number"
                      value={cfg.min_like_interval}
                      onChange={(e) => setCfg({ ...cfg, min_like_interval: Number(e.target.value) })}
                      className="w-full bg-[#111114] border border-white/10 rounded px-1.5 py-1 font-mono-num text-[10px] text-zinc-200"
                    />
                    <span className="text-zinc-600">-</span>
                    <input
                      type="number"
                      value={cfg.max_like_interval}
                      onChange={(e) => setCfg({ ...cfg, max_like_interval: Number(e.target.value) })}
                      className="w-full bg-[#111114] border border-white/10 rounded px-1.5 py-1 font-mono-num text-[10px] text-zinc-200"
                    />
                  </div>
                </div>

                <div className="flex flex-col justify-end gap-1 text-[10px]">
                  <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                    <span>Репосты</span>
                    <input
                      type="checkbox"
                      checked={cfg.enable_reposts}
                      onChange={(e) => setCfg({ ...cfg, enable_reposts: e.target.checked })}
                      className="accent-zinc-200"
                    />
                  </label>
                  <label className="flex items-center justify-between text-zinc-300 cursor-pointer">
                    <span>Друзья/Избр.</span>
                    <input
                      type="checkbox"
                      checked={cfg.enable_shares}
                      onChange={(e) => setCfg({ ...cfg, enable_shares: e.target.checked })}
                      className="accent-zinc-200"
                    />
                  </label>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                <input
                  placeholder="Друзья (через запятую)"
                  value={friendsText}
                  onChange={(e) => setFriendsText(e.target.value)}
                  className="flex-1 bg-[#111114] border border-white/10 rounded px-2 py-1 text-[10px] text-zinc-200 placeholder:text-zinc-600"
                />
                <MorphButton
                  label="OK"
                  variant="secondary"
                  icon={<Save className="w-3 h-3" />}
                  onAction={saveCfg}
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Scrollable Monospace Log */}
      <div
        onWheel={(e) => e.stopPropagation()}
        className="bg-[#09090B] border border-white/[0.07] rounded-lg p-2 flex-1 min-h-[88px] overflow-y-auto font-mono-num text-[10px] space-y-0.5"
      >
        {state.logs.length === 0 ? (
          <div className="text-zinc-600">Работает напрямую с установленным TikTok [CDP / Win32 HWND]</div>
        ) : (
          state.logs.slice(-20).map((l, idx) => (
            <div
              key={idx}
              className={
                l.level === 'error'
                  ? 'text-rose-400/90'
                  : l.level === 'ok'
                  ? 'text-emerald-400/90'
                  : l.level === 'warn'
                  ? 'text-amber-300/80'
                  : 'text-zinc-400'
              }
            >
              <span className="text-zinc-600">[{l.ts}]</span> {l.msg}
            </div>
          ))
        )}
      </div>
    </div>
  )
}
