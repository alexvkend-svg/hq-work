import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import {
  Play,
  Square,
  Save,
  SlidersHorizontal,
  ShieldBan,
  Terminal,
  Copy,
  Check,
  Wifi,
  FlaskConical,
} from 'lucide-react'
import { WarmerConfig, WarmerState } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'
import { sound } from '../../services/sound'

interface WarmerNodeCardProps {
  state: WarmerState
  onUpdate: (s: WarmerState) => void
}

interface BridgeHealth {
  ok: boolean
  bridge: string
  version?: string
  port?: number
  running: boolean
  connected: boolean
  mode: string
  browser_ready: boolean
}

const BRIDGE_CANDIDATES = ['http://127.0.0.1:8765', 'http://127.0.0.1:8766'] as const
const BRIDGE_DEFAULT_BASE = BRIDGE_CANDIDATES[0]
const BRIDGE_BAT_PATH = 'C:\\Users\\rodio\\OneDrive\\Desktop\\tiktok\\start_tiktok_bridge.bat'
const BRIDGE_COPY_CMD = `"${BRIDGE_BAT_PATH}"`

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
    tiktok_target: c.tiktok_target || 'chromium-persistent',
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
    if (r < 0.30) {
      return { sec: Number((0.75 + (1.55 - 0.75) * shaped()).toFixed(3)), label: 'скип', instant: true }
    }
    return { sec: Number((2.8 + (6.2 - 2.8) * shaped()).toFixed(3)), label: 'быстрый', instant: false }
  }
  if (r < 0.22) {
    return { sec: Number((0.75 + (1.55 - 0.75) * shaped()).toFixed(3)), label: 'скип', instant: true }
  }
  if (r < 0.54) {
    return { sec: Number((2.8 + (6.2 - 2.8) * shaped()).toFixed(3)), label: 'быстрый', instant: false }
  }
  if (r < 0.86) {
    return { sec: Number((11.5 + (19.5 - 11.5) * shaped()).toFixed(3)), label: 'обычный', instant: false }
  }
  return { sec: Number((26.0 + (45.0 - 26.0) * shaped()).toFixed(3)), label: 'длинный', instant: false }
}

function pickAdSkipSec(): number {
  const shaped = (Math.random() + Math.random()) / 2
  return Number((0.6 + (1.5 - 0.6) * shaped).toFixed(3))
}

async function bridgeFetch<T>(
  baseUrl: string,
  path: string,
  init?: RequestInit,
  timeoutMs = 4000
): Promise<T> {
  const ctrl = new AbortController()
  const timer = window.setTimeout(() => ctrl.abort(), timeoutMs)
  try {
    const res = await fetch(`${baseUrl}${path}`, {
      ...init,
      signal: ctrl.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(init?.headers || {}),
      },
    })
    if (!res.ok) {
      throw new Error(`Bridge HTTP ${res.status}`)
    }
    return (await res.json()) as T
  } finally {
    window.clearTimeout(timer)
  }
}

export const WarmerNodeCard: React.FC<WarmerNodeCardProps> = ({ state, onUpdate }) => {
  const [cfg, setCfg] = useState<Required<WarmerConfig>>(() => normalizeConfig(state.config))
  const [friendsText, setFriendsText] = useState((state.config.friend_whitelist || []).join(', '))
  const [showSettings, setShowSettings] = useState(false)
  const [busy, setBusy] = useState(false)

  // Local TikTok Bridge (http://127.0.0.1:8765, or :8766 fallback if hq-os backend occupies :8765)
  const [bridgeOnline, setBridgeOnline] = useState(false)
  const [bridgeUrl, setBridgeUrl] = useState<string>(BRIDGE_DEFAULT_BASE)
  const [bridgeHealth, setBridgeHealth] = useState<BridgeHealth | null>(null)
  const [showBridgeHelp, setShowBridgeHelp] = useState(false)
  const [copiedCmd, setCopiedCmd] = useState(false)

  // Explicit opt-in client simulation mode (never silently fakes a real browser)
  const [simEnabled, setSimEnabled] = useState(false)
  const [simRunning, setSimRunning] = useState(false)

  const stateRef = useRef(state)
  stateRef.current = state
  const cfgRef = useRef(cfg)
  cfgRef.current = cfg
  const onUpdateRef = useRef(onUpdate)
  onUpdateRef.current = onUpdate
  const logBoxRef = useRef<HTMLDivElement | null>(null)

  // Keep drawer form synchronized with live state when drawer is closed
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

  // Auto-poll http://127.0.0.1:8765/health (and :8766 fallback) every 3s
  useEffect(() => {
    let alive = true

    const probe = async () => {
      for (const candidate of BRIDGE_CANDIDATES) {
        try {
          const h = await bridgeFetch<BridgeHealth>(candidate, '/health', { method: 'GET' }, 1600)
          if (!alive) return
          if (h && h.ok && h.bridge === 'tiktok-warmer') {
            setBridgeOnline(true)
            setBridgeUrl(candidate)
            setBridgeHealth(h)
            setShowBridgeHelp(false)
            setSimRunning(false)
            return
          }
        } catch {
          // Try next candidate
        }
      }
      if (!alive) return
      setBridgeOnline(false)
      setBridgeHealth(null)
    }

    probe()
    const timer = window.setInterval(probe, 3000)
    return () => {
      alive = false
      window.clearInterval(timer)
    }
  }, [])

  // When Bridge is online: fetch /state immediately, connect SSE /events, plus fallback 3s state poll
  useEffect(() => {
    if (!bridgeOnline) return
    let active = true

    const pullState = () => {
      bridgeFetch<WarmerState>(bridgeUrl, '/state', { method: 'GET' }, 2200)
        .then((next) => {
          if (active && next && next.stats) {
            onUpdateRef.current(next)
          }
        })
        .catch(() => {})
    }

    pullState()

    let es: EventSource | null = null
    try {
      es = new EventSource(`${bridgeUrl}/events`)
      const handlePayload = (ev: MessageEvent) => {
        if (!active || !ev.data) return
        try {
          const parsed = JSON.parse(ev.data) as WarmerState
          if (parsed && parsed.stats) {
            onUpdateRef.current(parsed)
          }
        } catch {}
      }
      es.addEventListener('state', handlePayload as EventListener)
      es.onmessage = handlePayload
    } catch {
      es = null
    }

    const pollTimer = window.setInterval(pullState, 3000)

    return () => {
      active = false
      window.clearInterval(pollTimer)
      if (es) {
        try {
          es.close()
        } catch {}
      }
    }
  }, [bridgeOnline, bridgeUrl])

  // Poll existing backend /api/warmer/state when bridge is offline and running on backend
  useEffect(() => {
    if (bridgeOnline || !state.running || simRunning) return
    const t = window.setInterval(() => {
      apiRequest<WarmerState>('/api/warmer/state')
        .then((next) => onUpdateRef.current(next))
        .catch(() => {})
    }, 1500)
    return () => window.clearInterval(t)
  }, [bridgeOnline, state.running, simRunning])

  // Explicit client-side simulation loop (only runs when user opts into Simulation mode offline)
  useEffect(() => {
    if (bridgeOnline || !simRunning || !state.running) return
    let cancelled = false
    let timer = 0
    let firstVideo = true
    let lastWasLiked = false

    const step = () => {
      if (cancelled) return
      const liveCfg = normalizeConfig(stateRef.current.config || cfgRef.current)

      if (liveCfg.skip_ads && !firstVideo && Math.random() < 0.15) {
        const skipSec = pickAdSkipSec()
        timer = window.setTimeout(() => {
          if (cancelled) return
          const prev = stateRef.current
          const advertiser = DEMO_ADVERTISERS[Math.floor(Math.random() * DEMO_ADVERTISERS.length)]
          const prevAds = prev.stats.ads_skipped ?? 0
          onUpdateRef.current({
            ...prev,
            running: true,
            cdp_connected: true,
            connection_mode: 'SIM',
            status_label: 'SIMULATION',
            stats: {
              ...prev.stats,
              ads_skipped: prevAds + 1,
            },
            logs: [
              ...prev.logs.slice(-55),
              {
                ts: nowTimeStr(),
                msg: `[SIM] Пропущена реклама: ${advertiser} (${skipSec.toFixed(3)}s)`,
                level: 'warn',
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
          ...prev.logs.slice(-55),
          {
            ts: nowTimeStr(),
            msg: `[SIM] Просмотр ${sec.toFixed(3)}s (${label})`,
            level: 'info',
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
          const allowLike =
            lastWasLiked && curCfg.like_chance < 70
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
            msg: `[SIM] ${actions.join(' + ')}`,
            level: 'ok',
          })
        }

        if (!instant && !repostedNow && curCfg.enable_shares && curCfg.share_chance > 0 && Math.random() < curCfg.share_chance / 100) {
          const pool = curCfg.friend_whitelist.length > 0 ? curCfg.friend_whitelist : DEMO_FRIENDS
          const friend = pool[Math.floor(Math.random() * pool.length)]
          shares += 1
          newLogs.push({
            ts: nowTimeStr(),
            msg: `[SIM] Отправлено другу: ${friend}`,
            level: 'ok',
          })
        }

        onUpdateRef.current({
          ...prev,
          running: true,
          cdp_connected: true,
          connection_mode: 'SIM',
          status_label: 'SIMULATION',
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
  }, [bridgeOnline, simRunning, state.running])

  const copyBridgeCommand = async () => {
    sound.playClick()
    try {
      await navigator.clipboard.writeText(BRIDGE_COPY_CMD)
    } catch {
      try {
        const ta = document.createElement('textarea')
        ta.value = BRIDGE_COPY_CMD
        ta.style.position = 'fixed'
        ta.style.opacity = '0'
        document.body.appendChild(ta)
        ta.select()
        document.execCommand('copy')
        document.body.removeChild(ta)
      } catch {}
    }
    setCopiedCmd(true)
    window.setTimeout(() => setCopiedCmd(false), 2000)
  }

  const toggleRun = async () => {
    if (busy) return
    sound.playClick()
    setBusy(true)
    try {
      // 1) Primary path: Local Real-Browser TikTok Bridge (http://127.0.0.1:8765 / :8766)
      if (bridgeOnline) {
        const path = state.running ? '/stop' : '/start'
        try {
          const next = await bridgeFetch<WarmerState>(bridgeUrl, path, { method: 'POST' }, 8000)
          setSimRunning(false)
          onUpdate(next)
          return
        } catch {
          setBridgeOnline(false)
          setBridgeHealth(null)
          setShowBridgeHelp(true)
          onUpdate({
            ...state,
            running: false,
            cdp_connected: false,
            connection_mode: '',
            status_label: 'BRIDGE OFFLINE',
            logs: [
              ...state.logs.slice(-55),
              {
                ts: nowTimeStr(),
                msg: `Мост ${bridgeUrl} перестал отвечать. Перезапустите start_tiktok_bridge.bat.`,
                level: 'error',
              },
            ],
          })
          return
        }
      }

      // 2) Stop active offline simulation if running
      if (simRunning && state.running) {
        setSimRunning(false)
        onUpdate({
          ...state,
          running: false,
          cdp_connected: false,
          connection_mode: '',
          status_label: 'IDLE',
          logs: [...state.logs.slice(-55), { ts: nowTimeStr(), msg: '[SIM] Симуляция остановлена.', level: 'warn' }],
        })
        return
      }

      // 3) Explicit opt-in simulation mode when bridge is offline
      if (simEnabled && !state.running) {
        setSimRunning(true)
        onUpdate({
          ...state,
          running: true,
          cdp_connected: true,
          connection_mode: 'SIM',
          status_label: 'SIMULATION',
          logs: [
            ...state.logs.slice(-55),
            {
              ts: nowTimeStr(),
              msg: '[SIM] Запущена локальная симуляция (без реального браузера). Для реального TikTok запустите Bridge.',
              level: 'warn',
            },
          ],
        })
        return
      }

      // 4) Graceful fallback to existing backend /api/warmer/*
      try {
        const endpoint = state.running ? '/api/warmer/stop' : '/api/warmer/start'
        const next = await apiRequest<WarmerState>(endpoint, { method: 'POST' })
        setSimRunning(false)
        onUpdate(next)
      } catch {
        // Backend also unavailable — prompt cleanly to start local bridge (do NOT fake a real browser)
        setShowBridgeHelp(true)
        onUpdate({
          ...state,
          running: false,
          cdp_connected: false,
          connection_mode: '',
          status_label: 'BRIDGE OFFLINE',
          logs: [
            ...state.logs.slice(-55),
            {
              ts: nowTimeStr(),
              msg: `Локальный TikTok Bridge не запущен. Запустите ${BRIDGE_BAT_PATH} для реального Chrome-прогрева.`,
              level: 'warn',
            },
          ],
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

    if (bridgeOnline) {
      try {
        const res = await bridgeFetch<{ ok: boolean; config: WarmerConfig; state?: WarmerState }>(
          bridgeUrl,
          '/config',
          {
            method: 'POST',
            body: JSON.stringify(payload),
          },
          5000
        )
        if (res.state) {
          onUpdate(res.state)
        } else {
          onUpdate({ ...state, config: res.config || payload })
        }
        setShowSettings(false)
        return
      } catch {
        setBridgeOnline(false)
      }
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
  const activeModeLabel = bridgeOnline
    ? state.connection_mode || bridgeHealth?.mode || 'BRIDGE'
    : state.connection_mode || 'OK'

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Header Status Bar + Bridge Status Badge + Ads Badge + Controls */}
      <div className="flex items-center justify-between gap-2 bg-[#09090B] border border-white/[0.07] rounded-lg px-2.5 py-2">
        <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
          <span
            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
              connectedActive
                ? 'bg-emerald-400 animate-pulse'
                : state.running
                ? 'bg-amber-400/80 animate-pulse'
                : bridgeOnline
                ? 'bg-emerald-500/70'
                : 'bg-zinc-600'
            }`}
          />
          <span className="font-mono-num text-[10.5px] text-zinc-300 truncate">
            {connectedActive
              ? `ACTIVE [${activeModeLabel}]`
              : state.status_label || 'IDLE'}
          </span>

          {bridgeOnline ? (
            <span
              title={`TikTok Bridge v${bridgeHealth?.version || '2.0'} подключён (${bridgeUrl})`}
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/15 border border-emerald-400/35 text-emerald-300 font-mono-num text-[9px] font-medium leading-none shrink-0"
            >
              <Wifi className="w-2.5 h-2.5" />
              <span>BRIDGE ONLINE</span>
            </span>
          ) : (
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setShowBridgeHelp((v) => !v)
              }}
              title="Нажмите, чтобы увидеть команду запуска локального TikTok Bridge"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-amber-500/15 border border-amber-400/35 text-amber-300 hover:bg-amber-500/25 transition-colors font-mono-num text-[9px] font-medium leading-none shrink-0 cursor-pointer"
            >
              <Terminal className="w-2.5 h-2.5" />
              <span>START BRIDGE</span>
            </button>
          )}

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

      {/* Expandable 1-Click Local Bridge Helper Box (when Bridge is offline) */}
      <AnimatePresence initial={false}>
        {!bridgeOnline && showBridgeHelp && (
          <motion.div
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            transition={{ type: 'spring', stiffness: 380, damping: 32, mass: 0.8 }}
            className="overflow-hidden"
          >
            <div className="bg-[#09090B] border border-amber-400/25 rounded-lg p-2.5 space-y-2 text-[10.5px]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-amber-300 font-medium flex items-center gap-1.5">
                  <Terminal className="w-3.5 h-3.5 shrink-0" />
                  <span>Запустите локальный TikTok Bridge для реального Chrome</span>
                </span>
              </div>

              <div className="flex items-center gap-1.5 bg-[#111114] border border-white/10 rounded px-2 py-1.5">
                <code className="font-mono-num text-[9.5px] text-zinc-200 select-all truncate flex-1">
                  {BRIDGE_BAT_PATH}
                </code>
                <button
                  type="button"
                  onClick={copyBridgeCommand}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded bg-zinc-100 text-zinc-950 hover:bg-white text-[10px] font-medium shrink-0 cursor-pointer"
                >
                  {copiedCmd ? (
                    <>
                      <Check className="w-3 h-3 text-emerald-700" />
                      <span>Скопировано</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3" />
                      <span>Копировать команду</span>
                    </>
                  )}
                </button>
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5 text-[9.5px] text-zinc-500">
                <span>После запуска статус станет BRIDGE ONLINE автоматически.</span>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setSimEnabled((v) => !v)
                  }}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded border transition-colors shrink-0 cursor-pointer ${
                    simEnabled
                      ? 'bg-zinc-200 text-zinc-950 border-white/25'
                      : 'bg-[#18181B] text-zinc-400 border-white/10 hover:text-zinc-200'
                  }`}
                  title="Разрешить тестовую локальную симуляцию без запуска браузера"
                >
                  <FlaskConical className="w-2.5 h-2.5" />
                  <span>{simEnabled ? 'Симуляция: ВКЛ' : 'Симуляция'}</span>
                </button>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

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

              {/* Target Profile & CDP Port */}
              <div className="grid grid-cols-3 gap-1.5">
                <div className="col-span-2">
                  <label className="block text-[9.5px] text-zinc-500 mb-0.5">
                    Профиль / Цель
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
                  label="Сохранить"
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
            {bridgeOnline
              ? `TikTok Bridge v2.0 подключён (${bridgeUrl.replace('http://', '')}) · Нажмите «Старт» для запуска реального Chrome`
              : 'TikTok Bridge не запущен · Нажмите START BRIDGE или запустите start_tiktok_bridge.bat'}
          </div>
        ) : (
          state.logs.slice(-60).map((l, idx) => (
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
