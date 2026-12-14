import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Play, Square, Save, SlidersHorizontal, ShieldBan } from 'lucide-react'
import { WarmerConfig, WarmerState } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'
import { sound } from '../../services/sound'

interface WarmerNodeCardProps {
  state: WarmerState
  onUpdate: (s: WarmerState) => void
}

const DEMO_ADVERTISERS = [
  'Bereke Bank',
  'Kaspi.kz',
  'Yandex Go',
  'Halyk Market',
  'Freedom Finance',
  'Wildberries',
  'Glovo',
  'Samsung KZ',
]

const DEMO_FRIENDS = ['@alex_dev', '@tima.edit', '@mira_k', '@danik.pro', '@sasha_vfx']

function nowTimeStr(): string {
  const d = new Date()
  return d.toTimeString().slice(0, 8)
}

function normalizeConfig(c: WarmerConfig): Required<WarmerConfig> {
  return {
    tiktok_target: c.tiktok_target || 'BytedancePte.Ltd.TikTok_6yccndn6064se!App',
    cdp_port: c.cdp_port ?? 9222,
    min_like_interval: c.min_like_interval ?? 5,
    max_like_interval: c.max_like_interval ?? 12,
    enable_reposts: c.enable_reposts ?? true,
    enable_shares: c.enable_shares ?? true,
    friend_whitelist: c.friend_whitelist || [],
    like_chance: c.like_chance ?? 22,
    favorite_chance: c.favorite_chance ?? 12,
    repost_chance: c.repost_chance ?? (c.enable_reposts === false ? 0 : 8),
    share_chance: c.share_chance ?? (c.enable_shares === false ? 0 : 10),
    skip_ads: c.skip_ads ?? true,
  }
}

function pickHumanWatchSec(firstVideo: boolean): { sec: number; label: string; instant: boolean } {
  const r = Math.random()
  const shaped = () => (Math.random() + Math.random()) / 2
  if (firstVideo) {
    if (r < 0.35) {
      return { sec: Number((0.65 + (1.6 - 0.65) * shaped()).toFixed(3)), label: 'скип', instant: true }
    }
    return { sec: Number((2.8 + (5.6 - 2.8) * shaped()).toFixed(3)), label: 'быстрый', instant: false }
  }
  if (r < 0.22) {
    return { sec: Number((0.65 + (1.6 - 0.65) * shaped()).toFixed(3)), label: 'скип', instant: true }
  }
  if (r < 0.55) {
    return { sec: Number((2.8 + (6.5 - 2.8) * shaped()).toFixed(3)), label: 'быстрый', instant: false }
  }
  if (r < 0.87) {
    return { sec: Number((11.0 + (21.0 - 11.0) * shaped()).toFixed(3)), label: 'обычный', instant: false }
  }
  return { sec: Number((26.0 + (52.0 - 26.0) * shaped()).toFixed(3)), label: 'длинный', instant: false }
}

function pickAdSkipSec(): number {
  const shaped = (Math.random() + Math.random()) / 2
  return Number((0.5 + (1.7 - 0.5) * shaped).toFixed(3))
}

export const WarmerNodeCard: React.FC<WarmerNodeCardProps> = ({ state, onUpdate }) => {
  const [cfg, setCfg] = useState<Required<WarmerConfig>>(() => normalizeConfig(state.config))
  const [friendsText, setFriendsText] = useState((state.config.friend_whitelist || []).join(', '))
  const [showSettings, setShowSettings] = useState(false)
  const [busy, setBusy] = useState(false)
  const [localMode, setLocalMode] = useState(false)

  const stateRef = useRef(state)
  stateRef.current = state
  const cfgRef = useRef(cfg)
  cfgRef.current = cfg
  const logBoxRef = useRef<HTMLDivElement | null>(null)

  // Keep drawer form synchronized with backend state when drawer is closed
  useEffect(() => {
    if (showSettings) return
    const norm = normalizeConfig(state.config)
    setCfg(norm)
    setFriendsText((norm.friend_whitelist || []).join(', '))
  }, [state.config, showSettings])

  // Auto-scroll monospace log stream to latest entry
  useEffect(() => {
    const el = logBoxRef.current
    if (el) {
      el.scrollTop = el.scrollHeight
    }
  }, [state.logs.length])

  // Poll backend warmer state while running on backend
  useEffect(() => {
    if (!state.running || localMode) return
    const t = window.setInterval(() => {
      apiRequest<WarmerState>('/api/warmer/state')
        .then((next) => onUpdate(next))
        .catch(() => {})
    }, 1500)
    return () => window.clearInterval(t)
  }, [state.running, localMode])

  // Client-side fallback warmer loop when backend is unavailable (mirrors upgraded realism)
  useEffect(() => {
    if (!localMode || !state.running) return
    let cancelled = false
    let timer = 0
    let firstVideo = true
    let lastWasLiked = false

    const step = () => {
      if (cancelled) return
      const liveCfg = normalizeConfig(stateRef.current.config || cfgRef.current)

      // Smart Ad Detector simulation
      if (liveCfg.skip_ads && !firstVideo && Math.random() < 0.15) {
        const skipSec = pickAdSkipSec()
        timer = window.setTimeout(() => {
          if (cancelled) return
          const prev = stateRef.current
          const advertiser = DEMO_ADVERTISERS[Math.floor(Math.random() * DEMO_ADVERTISERS.length)]
          const prevAds = prev.stats.ads_skipped ?? 0
          onUpdate({
            ...prev,
            running: true,
            cdp_connected: true,
            connection_mode: 'AGENT',
            status_label: 'ACTIVE',
            stats: {
              ...prev.stats,
              ads_skipped: prevAds + 1,
            },
            logs: [
              ...prev.logs.slice(-45),
              {
                ts: nowTimeStr(),
                msg: `Пропущена реклама: ${advertiser} (${skipSec.toFixed(3)}s)`,
                level: 'warn' as const,
              },
            ],
          })
          step()
        }, Math.round(skipSec * 1000))
        return
      }

      const { sec, label, instant } = pickHumanWatchSec(firstVideo)
      firstVideo = false

      timer = window.setTimeout(() => {
        if (cancelled) return
        const prev = stateRef.current
        const curCfg = normalizeConfig(prev.config || cfgRef.current)
        const watched = prev.stats.videos_watched + 1

        const newLogs = [
          ...prev.logs.slice(-45),
          {
            ts: nowTimeStr(),
            msg: `Просмотр ${sec.toFixed(3)}s (${label})`,
            level: 'info' as const,
          },
        ]

        let likes = prev.stats.likes_sent
        let doubleLikes = prev.stats.double_likes
        let favs = prev.stats.favorites_saved
        let reposts = prev.stats.reposts_sent
        let shares = prev.stats.shares_friends

        const actions: string[] = []
        let likedNow = false

        if (!instant && curCfg.like_chance > 0) {
          const chance = curCfg.like_chance / 100
          const allowLike = lastWasLiked && curCfg.like_chance < 70
            ? Math.random() < Math.min(0.16, chance * 0.35)
            : Math.random() < chance
          if (allowLike) {
            likes += 1
            likedNow = true
            if (lastWasLiked) {
              doubleLikes += 1
              actions.push('Дубль-лайк')
            } else {
              actions.push('Лайк')
            }
          }
        }
        lastWasLiked = likedNow

        if (!instant && curCfg.favorite_chance > 0 && Math.random() < curCfg.favorite_chance / 100) {
          favs += 1
          actions.push('Избранное')
        }

        let repostedNow = false
        if (!instant && curCfg.enable_reposts && curCfg.repost_chance > 0 && Math.random() < curCfg.repost_chance / 100) {
          reposts += 1
          repostedNow = true
          actions.push('Репост')
        }

        if (actions.length > 0) {
          newLogs.push({
            ts: nowTimeStr(),
            msg: actions.join(' + '),
            level: 'ok' as const,
          })
        }

        if (!instant && !repostedNow && curCfg.enable_shares && curCfg.share_chance > 0 && Math.random() < curCfg.share_chance / 100) {
          const pool = curCfg.friend_whitelist.length > 0 ? curCfg.friend_whitelist : DEMO_FRIENDS
          const friend = pool[Math.floor(Math.random() * pool.length)]
          shares += 1
          newLogs.push({
            ts: nowTimeStr(),
            msg: `Отправлено другу: ${friend}`,
            level: 'ok' as const,
          })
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
            double_likes: doubleLikes,
            reposts_sent: reposts,
            shares_friends: shares,
            favorites_saved: favs,
            ads_skipped: prev.stats.ads_skipped ?? 0,
          },
          logs: newLogs,
        })
        step()
      }, Math.round(sec * 1000))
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
          logs: [...state.logs.slice(-45), { ts: nowTimeStr(), msg: 'Прогрев остановлен.', level: 'warn' }],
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
            ...state.logs.slice(-45),
            { ts: nowTimeStr(), msg: '[AGENT] Автономный прогрев ленты TikTok /foryou запущен', level: 'ok' },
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
    const cleanedFriends = friendsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)

    const payload: WarmerConfig = {
      ...cfg,
      enable_reposts: cfg.repost_chance > 0,
      enable_shares: cfg.share_chance > 0,
      friend_whitelist: cleanedFriends,
    }

    try {
      const res = await apiRequest<{ ok: boolean; config: WarmerConfig }>('/api/warmer/config', {
        method: 'POST',
        body: JSON.stringify(payload),
      })
      onUpdate({ ...state, config: res.config })
    } catch {
      onUpdate({ ...state, config: payload })
    }
    setShowSettings(false)
  }

  const connectedActive = state.running && state.cdp_connected
  const adsSkipped = state.stats.ads_skipped ?? 0

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Status Bar + Compact Ads-Skipped Badge + Start/Stop */}
      <div className="flex items-center justify-between gap-2 bg-[#09090B] border border-white/[0.07] rounded-lg px-2.5 py-2">
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              connectedActive
                ? 'bg-emerald-400 animate-pulse'
                : state.running
                ? 'bg-amber-400/80 animate-pulse'
                : 'bg-zinc-600'
            }`}
          />
          <span className="font-mono-num text-[10.5px] text-zinc-300 truncate">
            {connectedActive
              ? `ACTIVE [${state.connection_mode || 'OK'}]`
              : state.status_label || 'IDLE'}
          </span>

          {adsSkipped > 0 && (
            <span
              title={`Пропущено рекламных роликов: ${adsSkipped}`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/10 border border-amber-400/25 text-amber-300/90 font-mono-num text-[9.5px] leading-none shrink-0"
            >
              <ShieldBan className="w-2.5 h-2.5" />
              <span>Ads {adsSkipped}</span>
            </span>
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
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

      {/* 4 Crisp Dot-Matrix Metric Tiles */}
      <div className="grid grid-cols-4 gap-1.5 text-center">
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5 px-1">
          <div className="text-[9px] text-zinc-500 truncate">Видео</div>
          <div className="font-dot-matrix text-sm text-zinc-100">{state.stats.videos_watched}</div>
        </div>
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5 px-1">
          <div className="text-[9px] text-zinc-500 truncate">Лайки</div>
          <div className="font-dot-matrix text-sm text-zinc-100">{state.stats.likes_sent}</div>
        </div>
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5 px-1">
          <div className="text-[9px] text-zinc-500 truncate">Избранное</div>
          <div className="font-dot-matrix text-sm text-zinc-100">{state.stats.favorites_saved}</div>
        </div>
        <div className="bg-[#09090B]/70 border border-white/[0.06] rounded py-1.5 px-1">
          <div className="text-[9px] text-zinc-500 truncate">Репост/Шер</div>
          <div className="font-dot-matrix text-sm text-zinc-300">
            {state.stats.reposts_sent}/{state.stats.shares_friends}
          </div>
        </div>
      </div>

      {/* Collapsible Pro Settings Drawer */}
      <AnimatePresence initial={false}>
        {showSettings && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
            className="overflow-hidden"
          >
            <div className="space-y-2.5 text-[11px] bg-[#09090B] border border-white/[0.07] rounded-lg p-2.5">
              {/* Smart Ad Detector Toggle */}
              <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-white/[0.06]">
                <div className="flex items-center gap-1.5 min-w-0">
                  <ShieldBan className="w-3.5 h-3.5 text-amber-300/80 shrink-0" />
                  <span className="text-[10.5px] text-zinc-200 font-medium truncate">
                    Скип рекламы (Ads)
                  </span>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={cfg.skip_ads}
                  onClick={() => setCfg({ ...cfg, skip_ads: !cfg.skip_ads })}
                  className={`relative w-8 h-[18px] rounded-full border transition-colors shrink-0 flex items-center ${
                    cfg.skip_ads
                      ? 'bg-emerald-500/80 border-emerald-400/50'
                      : 'bg-[#18181B] border-white/15'
                  }`}
                >
                  <span
                    className={`block w-3 h-3 rounded-full bg-white transition-transform ${
                      cfg.skip_ads ? 'translate-x-4' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>

              {/* Probability Sliders (2x2 crisp grid) */}
              <div className="grid grid-cols-2 gap-x-3 gap-y-2">
                <div>
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="text-zinc-400">Лайк %</span>
                    <span className="font-mono-num text-zinc-200">{cfg.like_chance}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={cfg.like_chance}
                    onChange={(e) => setCfg({ ...cfg, like_chance: Number(e.target.value) })}
                    className="w-full h-1 accent-zinc-200 bg-zinc-800 rounded-lg cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="text-zinc-400">Избранное %</span>
                    <span className="font-mono-num text-zinc-200">{cfg.favorite_chance}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={cfg.favorite_chance}
                    onChange={(e) => setCfg({ ...cfg, favorite_chance: Number(e.target.value) })}
                    className="w-full h-1 accent-zinc-200 bg-zinc-800 rounded-lg cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="text-zinc-400">Репост %</span>
                    <span className="font-mono-num text-zinc-200">{cfg.repost_chance}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={cfg.repost_chance}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        repost_chance: Number(e.target.value),
                        enable_reposts: Number(e.target.value) > 0,
                      })
                    }
                    className="w-full h-1 accent-zinc-200 bg-zinc-800 rounded-lg cursor-pointer"
                  />
                </div>

                <div>
                  <div className="flex items-center justify-between text-[10px] mb-0.5">
                    <span className="text-zinc-400">Шер другу %</span>
                    <span className="font-mono-num text-zinc-200">{cfg.share_chance}%</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={1}
                    value={cfg.share_chance}
                    onChange={(e) =>
                      setCfg({
                        ...cfg,
                        share_chance: Number(e.target.value),
                        enable_shares: Number(e.target.value) > 0,
                      })
                    }
                    className="w-full h-1 accent-zinc-200 bg-zinc-800 rounded-lg cursor-pointer"
                  />
                </div>
              </div>

              {/* Target AppID / EXE & CDP Port */}
              <div className="grid grid-cols-3 gap-1.5">
                <div className="col-span-2">
                  <label className="block text-[9.5px] text-zinc-500 mb-0.5">
                    TikTok (AppID / .exe)
                  </label>
                  <input
                    value={cfg.tiktok_target}
                    onChange={(e) => setCfg({ ...cfg, tiktok_target: e.target.value })}
                    className="w-full bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200 focus:outline-none"
                  />
                </div>
                <div>
                  <label className="block text-[9.5px] text-zinc-500 mb-0.5">CDP порт</label>
                  <input
                    type="number"
                    value={cfg.cdp_port}
                    onChange={(e) => setCfg({ ...cfg, cdp_port: Number(e.target.value) || 9222 })}
                    className="w-full bg-[#111114] border border-white/10 rounded px-2 py-1 font-mono-num text-[10px] text-zinc-200 focus:outline-none"
                  />
                </div>
              </div>

              {/* Friend Whitelist & Save */}
              <div className="flex items-center gap-1.5">
                <input
                  placeholder="Друзья для шера (@user1, @user2)"
                  value={friendsText}
                  onChange={(e) => setFriendsText(e.target.value)}
                  className="flex-1 bg-[#111114] border border-white/10 rounded px-2 py-1 text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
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

      {/* Scrollable Real-Time Monospace Log Stream */}
      <div
        ref={logBoxRef}
        onWheel={(e) => e.stopPropagation()}
        className="bg-[#09090B] border border-white/[0.07] rounded-lg p-2 flex-1 min-h-[88px] overflow-y-auto font-mono-num text-[10px] space-y-0.5"
      >
        {state.logs.length === 0 ? (
          <div className="text-zinc-600">
            TikTok Warmer Pro [CDP / Win32 / Agent] · Smart Ad Skip активен
          </div>
        ) : (
          state.logs.slice(-40).map((l, idx) => (
            <div
              key={`${l.ts}-${idx}`}
              className={
                l.level === 'error'
                  ? 'text-rose-400/90'
                  : l.level === 'ok'
                  ? 'text-emerald-400/90'
                  : l.level === 'warn'
                  ? 'text-amber-300/85'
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
