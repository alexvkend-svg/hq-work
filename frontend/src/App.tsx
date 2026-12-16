import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Volume2, VolumeX, Snowflake, LogOut, Search, Check, SlidersHorizontal, Sparkles, Wind } from 'lucide-react'
import {
  MediaProgress,
  NodeKind,
  RadarOrder,
  RadarSourceStatus,
  UserProfile,
  WarmerState,
  WeeklyReview,
  WorkspaceEdge,
  WorkspaceNode,
} from './types'
import { apiRequest, connectEngineWS } from './services/api'
import {
  formatRecordedKeybind,
  getPaletteKeybind,
  getTidyKeybind,
  isEditableElement,
  KEYBINDS_CHANGED_EVENT,
  matchesKeybind,
  setPaletteKeybindStorage,
  setTidyKeybindStorage,
} from './services/keybinds'
import { checkLocalAiHealth, LOCAL_AI_URL_CHANGED_EVENT } from './services/localAi'
import { sound } from './services/sound'
import { AsciiEdgeEffect } from './components/AsciiEdgeEffect'
import { AuthOnboarding, REGIONAL_RADAR_NODES, buildDefaultNodes } from './components/AuthOnboarding'
import { NodeCanvas } from './components/NodeCanvas'
import { CommandPalette } from './components/CommandPalette'
import { ObhodPayPopup } from './components/ObhodPayPopup'
import { CatMascotOverlay } from './components/mascot/CatMascotOverlay'
import { GlassySidebar, SidebarAction } from './components/GlassySidebar'
import { WeeklyReviewModal } from './components/WeeklyReviewModal'
import { SettingsModal } from './components/SettingsModal'
import { SnowOverlay } from './components/SnowOverlay'
import { AsciiBackdropMode } from './components/AsciiCanvasBackdrop'
import { ToastBar, ToastItem } from './components/ToastBar'
import { UpdateBanner } from './components/UpdateBanner'
import { BootSplash } from './components/BootSplash'
import { OperatorPanel } from './components/OperatorPanel'
import { TikTokStudioModal } from './components/TikTokStudioModal'
import { DEMO_SCENARIO, Scenario } from './modules/lyric_studio/types/scenario'

const DEFAULT_WARMER: WarmerState = {
  running: false,
  cdp_connected: false,
  connection_mode: '',
  status_label: 'IDLE',
  config: {
    tiktok_target: 'BytedancePte.Ltd.TikTok_6yccndn6064se!App',
    cdp_port: 9222,
    min_like_interval: 5,
    max_like_interval: 12,
    enable_reposts: true,
    enable_shares: true,
    friend_whitelist: [],
  },
  stats: {
    videos_watched: 0,
    likes_sent: 0,
    double_likes: 0,
    reposts_sent: 0,
    shares_friends: 0,
    favorites_saved: 0,
  },
  logs: [],
}

const DEFAULT_MEDIA: MediaProgress = {
  status: 'idle',
  percent: 0,
  speed: '',
  filename: '',
  error: '',
  output_dir: '',
}

const NODE_META: Record<NodeKind, { title: string; subtitle: string }> = {
  root: { title: 'OBHOD SPACE', subtitle: 'by OBHOD STUDIO' },
  branch: { title: 'Ветка', subtitle: 'Группа узлов' },
  radar: { title: 'Заказы • Казахстан', subtitle: 'KZ · Онлайн' },
  warmer: { title: 'TikTok Warmer Pro', subtitle: 'Фоновый прогрев' },
  lyric: { title: 'TikTok Studio', subtitle: 'Lyrics · AI Carousels · 60fps' },
  'lyric-workspace': { title: 'TikTok Studio', subtitle: 'Lyrics · AI Carousels · 60fps' },
  'music-mix': { title: 'Music Mix', subtitle: 'Переходы · 2 трека · EQ & FX' },
  'weekly-branch': { title: 'Итоги недели', subtitle: 'Телеметрия · Пн–Вс' },
  'settings-branch': { title: 'Настройки OBHOD Space', subtitle: 'AI · Телеметрия · GitHub' },
  ai: { title: 'AI Workspace', subtitle: 'Gemini · GPT · DeepSeek · Claude' },
  'ai-local': { title: 'ИИ Локал', subtitle: 'llama-server · Local' },
  markets: { title: 'Markets & Converter', subtitle: 'Fiat · Crypto Live' },
  gifts: { title: 'TG NFT Подарки', subtitle: 'Рынок · Floor · Редкость' },
  media: { title: 'Media Downloader', subtitle: 'TikTok No-WM · YT' },
  vault: { title: 'Буфер и Сниппеты', subtitle: 'Буфер + Шаблоны' },
  browser: { title: 'Тёмный браузер', subtitle: 'Webview · Dark Mode' },
  launcher: { title: 'Workspace Launcher', subtitle: 'Сцены запуска ПК' },
  focus: { title: 'Focus & Ambient', subtitle: 'Таймер + Шум' },
  uptime: { title: 'Uptime Monitor', subtitle: 'Пинг хостов и ботов' },
  project: { title: 'Проект', subtitle: 'Рабочий узел' },
  note: { title: 'Заметка / Чеклист', subtitle: 'Быстрые задачи' },
}

const STARTER_BRANCHES = ['content', 'orders', 'tools']

const SINGLETON_KINDS = new Set<NodeKind>([
  'root',
  'markets',
  'warmer',
  'media',
  'lyric',
  'music-mix',
  'ai-local',
  'vault',
  'launcher',
  'focus',
  'uptime',
])

function deduplicateWorkspaceNodes(list: WorkspaceNode[]): WorkspaceNode[] {
  const seenIds = new Set<string>()
  const seenKeys = new Map<string, number>()
  const out: WorkspaceNode[] = []

  for (const node of list) {
    if (!node || !node.id || seenIds.has(node.id)) continue
    seenIds.add(node.id)

    let dedupKey: string | null = null
    if (node.kind === 'radar') {
      dedupKey = `radar:${(node.countryFilter || 'KZ').toUpperCase()}`
    } else if (SINGLETON_KINDS.has(node.kind)) {
      dedupKey = `kind:${node.kind}`
    }

    if (dedupKey) {
      const existingIdx = seenKeys.get(dedupKey)
      if (existingIdx !== undefined) {
        const existing = out[existingIdx]
        // Prefer the node attached to a branch over an orphan duplicate
        const existingHasBranch = existing.parentId?.startsWith('branch-')
        const currentHasBranch = node.parentId?.startsWith('branch-')
        if (!existingHasBranch && currentHasBranch) {
          out[existingIdx] = node
        }
        continue
      }
      seenKeys.set(dedupKey, out.length)
    }

    out.push(node)
  }

  return out
}

function sanitizeWorkspaceNodes(raw: any[]): WorkspaceNode[] {
  // Remove deprecated nodes and stale closed lyric-workspace snapshots on startup
  const filtered = (raw || []).filter(
    (n) =>
      n.kind !== 'sysmon' &&
      n.kind !== 'tracker' &&
      n.kind !== 'weekly' &&
      n.kind !== 'lyric-workspace' &&
      n.kind !== 'weekly-branch' &&
      n.kind !== 'settings-branch',
  )
  const hasLyric = filtered.some((n) => n.kind === 'lyric')
  if (!filtered.length || !hasLyric) {
    return buildDefaultNodes(STARTER_BRANCHES)
  }

  const hadOrdersSection = filtered.some(
    (n) => n.id === 'branch-orders' || n.kind === 'radar',
  )

  // Drop legacy unified `radar` or `radar-ua` nodes; preserve any user-added custom radar nodes that have a non-legacy countryFilter
  let migrated: WorkspaceNode[] = filtered
    .filter(
      (n) =>
        n.id !== 'radar' &&
        n.id !== 'radar-ua' &&
        !(n.kind === 'radar' && (n.countryFilter === 'UA' || !n.countryFilter)),
    )
    .map((n) => {
      if (n.kind === 'root') {
        return { ...n, title: 'OBHOD SPACE', subtitle: 'by OBHOD STUDIO' }
      }
      if (n.kind === 'lyric') {
        return { ...n, title: 'TikTok Studio', subtitle: 'Lyrics · AI Carousels · 60fps' }
      }
      if (n.id === 'branch-orders') {
        return {
          ...n,
          parentId: 'root',
          kind: 'branch',
          title: 'Заказы',
          subtitle: 'KZ · RU · BY · Global',
        }
      }
      const regional = REGIONAL_RADAR_NODES.find((r) => r.id === n.id)
      if (regional) {
        return {
          ...n,
          parentId: 'branch-orders',
          kind: 'radar',
          title: regional.title,
          subtitle: regional.subtitle,
          countryFilter: regional.countryFilter,
        }
      }
      return n
    })

  if (hadOrdersSection) {
    if (!migrated.some((n) => n.id === 'branch-orders')) {
      migrated.push({
        id: 'branch-orders',
        parentId: 'root',
        kind: 'branch',
        title: 'Заказы',
        subtitle: 'KZ · RU · BY · Global',
        x: 680,
        y: 65,
        expanded: false,
      })
    }
    for (const regional of REGIONAL_RADAR_NODES) {
      if (!migrated.some((n) => n.id === regional.id)) {
        migrated.push({ ...regional })
      }
    }
  }

  if (
    migrated.some((n) => n.id === 'branch-tools') &&
    !migrated.some((n) => n.kind === 'gifts')
  ) {
    const toolsBranch = migrated.find((n) => n.id === 'branch-tools')
    migrated.push({
      id: 'gifts-main',
      parentId: 'branch-tools',
      kind: 'gifts',
      title: 'TG NFT Подарки',
      subtitle: 'Рынок · Floor · Редкость',
      x: (toolsBranch?.x ?? 830) + 265,
      y: (toolsBranch?.y ?? 479) + 129,
      expanded: false,
    })
  }

  if (
    migrated.some((n) => n.id === 'branch-content') &&
    !migrated.some((n) => n.kind === 'music-mix')
  ) {
    const contentBranch = migrated.find((n) => n.id === 'branch-content')
    migrated.push({
      id: 'music-mix',
      parentId: 'branch-content',
      kind: 'music-mix',
      title: 'Music Mix',
      subtitle: 'Переходы · 2 трека · EQ & FX',
      x: (contentBranch?.x ?? 220) - 295,
      y: (contentBranch?.y ?? 325) + 215,
      expanded: false,
    })
  }

  return deduplicateWorkspaceNodes(migrated)
}

function loadLocalSnapshot(userId: string): {
  nodes?: WorkspaceNode[]
  edges?: WorkspaceEdge[]
  lyricScenario?: Scenario
  ts?: number
} | null {
  try {
    const raw = localStorage.getItem(`hq_workspace_v2_${userId}`)
    return raw ? JSON.parse(raw) : null
  } catch {
    return null
  }
}

export const App: React.FC = () => {
  const [user, setUser] = useState<UserProfile | null>(null)
  const [nodes, setNodes] = useState<WorkspaceNode[]>([])
  const [edges, setEdges] = useState<WorkspaceEdge[]>([])
  const [lyricScenario, setLyricScenario] = useState<Scenario>(DEMO_SCENARIO)
  const [saveBadgeVisible, setSaveBadgeVisible] = useState(false)

  const [engineOnline, setEngineOnline] = useState(false)
  const [localAiOnline, setLocalAiOnline] = useState(false)
  const [localAiModelId, setLocalAiModelId] = useState('')
  const [localAiModelName, setLocalAiModelName] = useState('')
  const [warmerState, setWarmerState] = useState<WarmerState>(DEFAULT_WARMER)
  const [mediaProgress, setMediaProgress] = useState<MediaProgress>(DEFAULT_MEDIA)
  const [radarOrders, setRadarOrders] = useState<RadarOrder[]>([])
  const [radarSources, setRadarSources] = useState<RadarSourceStatus[]>([])
  const [radarOnline, setRadarOnline] = useState(false)
  const [radarLastUpdatedAt, setRadarLastUpdatedAt] = useState<number | null>(null)
  const [radarError, setRadarError] = useState<string | null>(null)
  const [tiktokStudioOpen, setTiktokStudioOpen] = useState(false)

  const [muted, setMuted] = useState(sound.isMuted())
  const [snowEnabled, setSnowEnabled] = useState<boolean>(() => {
    try {
      return localStorage.getItem('hq_snow') !== '0'
    } catch {
      return true
    }
  })

  const [visualSettings, setVisualSettings] = useState<{
    snowIntensity: number
    snowMaxPile: number
    snowSpeed: number
    asciiMode: AsciiBackdropMode
    asciiPinned?: boolean
    currency: 'KZT' | 'RUB' | 'BYN' | 'USD'
  }>(() => {
    try {
      const raw = localStorage.getItem('hq_work_visual_settings_v1')
      if (raw) {
        const parsed = JSON.parse(raw)
        return {
          snowIntensity: typeof parsed.snowIntensity === 'number' ? parsed.snowIntensity : 60,
          snowMaxPile: typeof parsed.snowMaxPile === 'number' ? parsed.snowMaxPile : 6,
          snowSpeed: typeof parsed.snowSpeed === 'number' ? parsed.snowSpeed : 1.0,
          asciiMode: parsed.asciiMode || 'mix',
          asciiPinned: Boolean(parsed.asciiPinned),
          currency: (['KZT', 'RUB', 'BYN', 'USD'].includes(parsed.currency) ? parsed.currency : 'KZT') as
            | 'KZT'
            | 'RUB'
            | 'BYN'
            | 'USD',
        }
      }
    } catch {
      // ignore
    }
    return {
      snowIntensity: 60,
      snowMaxPile: 6,
      snowSpeed: 1.0,
      asciiMode: 'mix' as AsciiBackdropMode,
      asciiPinned: false,
      currency: 'KZT' as const,
    }
  })
  const [snowShakeToken, setSnowShakeToken] = useState(0)
  const [visualPopoverOpen, setVisualPopoverOpen] = useState(false)
  const [bootDone, setBootDone] = useState(false)
  const [confirmClearWeb, setConfirmClearWeb] = useState(false)
  const [recordingKeybind, setRecordingKeybind] = useState(false)
  const [paletteKeybind, setPaletteKeybind] = useState<string>(() => getPaletteKeybind())
  const [recordingTidyKeybind, setRecordingTidyKeybind] = useState(false)
  const [tidyKeybind, setTidyKeybind] = useState<string>(() => getTidyKeybind())

  const updateVisualSettings = (
    patch: Partial<{
      snowIntensity: number
      snowMaxPile: number
      snowSpeed: number
      asciiMode: AsciiBackdropMode
      asciiPinned: boolean
      currency: 'KZT' | 'RUB' | 'BYN' | 'USD'
    }>,
  ) => {
    setVisualSettings((prev) => {
      const next = { ...prev, ...patch }
      try {
        localStorage.setItem('hq_work_visual_settings_v1', JSON.stringify(next))
      } catch {
        // ignore
      }
      return next
    })
  }

  const [sidebarActive, setSidebarActive] = useState<SidebarAction>('canvas')
  const [paletteOpen, setPaletteOpen] = useState(false)
  const [weeklyOpen, setWeeklyOpen] = useState(false)
  const [weeklyData, setWeeklyData] = useState<WeeklyReview | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [focusRequest, setFocusRequest] = useState<{ nodeId: string; ts: number } | null>(null)
  const [restoreViewportRequest, setRestoreViewportRequest] = useState<{ ts: number } | null>(null)
  const [soundVolume, setSoundVolume] = useState<number>(() => Math.round(sound.getVolume() * 100))
  const [lastLyricRender, setLastLyricRender] = useState<string | null>(null)
  const [addCatalogOpen, setAddCatalogOpen] = useState(false)
  const [sidebarExpanded, setSidebarExpanded] = useState(false)
  const [toast, setToast] = useState<ToastItem | null>(null)
  const [updateInfo, setUpdateInfo] = useState<{ count: number; summary: string } | null>(null)
  const [updating, setUpdating] = useState(false)
  const [updateStage, setUpdateStage] = useState('')
  const [appVersion, setAppVersion] = useState<string>(() =>
    typeof __APP_VERSION__ !== 'undefined' && __APP_VERSION__ ? __APP_VERSION__ : '1.01',
  )
  const [logoutReason, setLogoutReason] = useState('')
  const [ownerDetailOpen, setOwnerDetailOpen] = useState(false)
  const userRef = useRef<UserProfile | null>(null)
  userRef.current = user

  const saveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const saveBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  useEffect(() => {
    const offAvail = window.hqElectron?.onUpdateAvailable?.((payload) => {
      sound.playNotify()
      setUpdateInfo({ count: payload.count, summary: payload.summary })
    })
    const offProg = window.hqElectron?.onUpdateProgress?.((payload) => {
      setUpdateStage(payload.stage)
    })
    const offBackendErr = window.hqElectron?.onBackendError?.((msg) => {
      if (msg) {
        sound.playError()
        showToast(msg, 6500)
      }
    })
    window.hqElectron?.getBackendError?.().then((msg) => {
      if (msg) {
        sound.playError()
        showToast(msg, 6500)
      }
    })
    return () => {
      offAvail?.()
      offProg?.()
      offBackendErr?.()
    }
  }, [])

  const handleApplyUpdate = async () => {
    if (!window.hqElectron?.applyUpdate) return
    setUpdating(true)
    setUpdateStage('Скачивание изменений...')
    try {
      const res = await window.hqElectron.applyUpdate()
      if (!res.ok) {
        setUpdating(false)
        setUpdateStage('')
        showToast(res.error || 'Не удалось установить обновление', 4500)
      }
    } catch {
      setUpdating(false)
      setUpdateStage('')
      showToast('Ошибка при обновлении OBHOD Space', 4500)
    }
  }

  const lyricStudioBranchOpen = tiktokStudioOpen

  const hasHeavyPanelOpen = useMemo(
    () =>
      tiktokStudioOpen ||
      ownerDetailOpen ||
      nodes.some(
        (n) =>
          (n.kind === 'radar' && n.expanded) ||
          n.kind === 'lyric-workspace' ||
          (n.kind === 'lyric' && n.expanded) ||
          n.kind === 'weekly-branch',
      ),
    [tiktokStudioOpen, ownerDetailOpen, nodes],
  )

  const showToast = (text: string, duration = 2600) => {
    const id = String(Date.now())
    setToast({ id, text })
    setTimeout(() => {
      setToast((curr) => (curr?.id === id ? null : curr))
    }, duration)
  }

  const hydrateUserWorkspace = (u: UserProfile) => {
    const localSnap = loadLocalSnapshot(u.id)
    const serverNodes = u.workspace?.nodes || []
    const serverEdges = u.workspace?.edges || []
    const serverScenario = (u.workspace as any)?.lyricScenario

    const chosenNodes = localSnap?.nodes?.length ? localSnap.nodes : serverNodes
    const chosenEdges = localSnap?.edges ? localSnap.edges : serverEdges
    const chosenScenario = localSnap?.lyricScenario || serverScenario || DEMO_SCENARIO

    setUser(u)
    setNodes(sanitizeWorkspaceNodes(chosenNodes))
    setEdges(chosenEdges)
    setLyricScenario(chosenScenario)
  }

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        apiRequest<WarmerState>('/api/warmer/state').then(setWarmerState).catch(() => {})
      }
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [])

  useEffect(() => {
    const savedId = localStorage.getItem('hq_user_id')
    const savedToken = localStorage.getItem('hq_session_token') || ''
    if (savedId) {
      const qs = savedToken ? `?session_token=${encodeURIComponent(savedToken)}` : ''
      apiRequest<{ ok: boolean; user: UserProfile }>(`/api/auth/user/${savedId}${qs}`)
        .then((res) => {
          if (res.user?.session_token) {
            localStorage.setItem('hq_session_token', res.user.session_token)
          }
          hydrateUserWorkspace(res.user)
        })
        .catch((err) => {
          localStorage.removeItem('hq_user_id')
          localStorage.removeItem('hq_session_token')
          if (err?.message) setLogoutReason(err.message)
        })
    }
  }, [])

  // Periodic session heartbeat (updates online status & enforces Force Logout / Ban)
  useEffect(() => {
    if (!user?.id) return
    let active = true
    const doPing = async () => {
      try {
        const sessionToken = localStorage.getItem('hq_session_token') || user.session_token || ''
        const res = await apiRequest<{ ok: boolean; user: UserProfile }>('/api/auth/ping', {
          method: 'POST',
          body: JSON.stringify({ user_id: user.id, session_token: sessionToken }),
        })
        if (!active) return
        if (res?.user) {
          if (res.user.session_token) {
            localStorage.setItem('hq_session_token', res.user.session_token)
          }
          setUser((prev) =>
            prev && prev.id === res.user.id
              ? {
                  ...prev,
                  tier: res.user.tier,
                  role: res.user.role,
                  is_operator: res.user.is_operator,
                  is_banned: res.user.is_banned,
                  ban_reason: res.user.ban_reason,
                  session_token: res.user.session_token,
                }
              : prev,
          )
        }
      } catch (err: any) {
        if (!active) return
        const msg = String(err?.message || '')
        // Only force logout on explicit auth/ban/session revocation (ignore transient offline)
        if (
          msg.includes('заблокирован') ||
          msg.includes('завершена') ||
          msg.includes('отозвана') ||
          msg.includes('удалён') ||
          msg.includes('401') ||
          msg.includes('403')
        ) {
          localStorage.removeItem('hq_user_id')
          localStorage.removeItem('hq_session_token')
          setLogoutReason(msg || 'Сессия завершена')
          setUser(null)
        }
      }
    }
    doPing()
    const timer = window.setInterval(doPing, 8000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [user?.id])

  useEffect(() => {
    const disconnect = connectEngineWS(
      (msg) => {
        if (msg.type === 'auth:force_logout') {
          const curr = userRef.current
          if (
            curr &&
            (msg.data?.user_id === curr.id ||
              (msg.data?.tg_username && msg.data.tg_username === curr.tg_username))
          ) {
            localStorage.removeItem('hq_user_id')
            localStorage.removeItem('hq_session_token')
            setLogoutReason(msg.data?.reason || 'Сессия завершена владельцем')
            setUser(null)
          }
        }
        if (msg.type === 'auth:account_reset') {
          const curr = userRef.current
          if (curr && msg.data?.user_id === curr.id) {
            try {
              localStorage.removeItem(`hq_workspace_v2_${curr.id}`)
            } catch {
              // ignore
            }
            setNodes(buildDefaultNodes(STARTER_BRANCHES))
            setEdges([])
            showToast('Владелец сбросил настройки и статистику аккаунта', 4000)
          }
        }
        if (msg.type === 'warmer:state') setWarmerState(msg.data)
        if (msg.type === 'media:progress') {
          setMediaProgress(msg.data)
          if (msg.data.status === 'done' && msg.data.filename) {
            showToast(`Скачано: ${msg.data.filename}`)
          } else if (msg.data.status === 'error' && msg.data.error) {
            showToast(msg.data.error, 3500)
          }
        }
        if (msg.type === 'radar:update') {
          const updatedCountries: string[] = (msg.data.countries || []).map((c: string) =>
            String(c).toUpperCase(),
          )
          const incoming: RadarOrder[] = msg.data.orders || []
          if (updatedCountries.length > 0) {
            setRadarOrders((prev) => {
              const kept = prev.filter(
                (o) => !updatedCountries.includes((o.country || '').toUpperCase()),
              )
              return [...incoming, ...kept]
            })
          } else if (incoming.length > 0) {
            setRadarOrders(incoming)
          }
          setRadarSources(msg.data.sources || [])
          setRadarOnline(true)
          setRadarError(null)
          setRadarLastUpdatedAt(
            msg.data.scanned_at ? Number(msg.data.scanned_at) * 1000 : Date.now(),
          )
        }
      },
      (connected) => setEngineOnline(connected),
    )
    return disconnect
  }, [])

  // Auto-run initial live radar connectivity & feed check on startup so Orders immediately show Онлайн
  useEffect(() => {
    let cancelled = false
    const syncRadarOnBoot = async () => {
      try {
        const res = await apiRequest<{
          online?: boolean
          orders: RadarOrder[]
          sources: RadarSourceStatus[]
          scanned_at?: number
        }>('/api/radar/orders')
        if (cancelled) return
        setRadarOnline(true)
        setRadarError(null)
        const tsMs = res.scanned_at ? res.scanned_at * 1000 : Date.now()
        setRadarLastUpdatedAt(tsMs)
        if (res.orders?.length) setRadarOrders(res.orders)
        if (res.sources?.length) setRadarSources(res.sources)
        if (!res.orders || res.orders.length === 0) {
          const scanRes = await apiRequest<{
            online?: boolean
            orders: RadarOrder[]
            sources: RadarSourceStatus[]
            scanned_at?: number
          }>('/api/radar/scan', {
            method: 'POST',
            body: JSON.stringify({ countries: ['KZ', 'RU', 'BY', 'GLOBAL'] }),
          })
          if (cancelled) return
          setRadarOnline(true)
          setRadarError(null)
          setRadarLastUpdatedAt(scanRes.scanned_at ? scanRes.scanned_at * 1000 : Date.now())
          if (scanRes.orders?.length) setRadarOrders(scanRes.orders)
          if (scanRes.sources?.length) setRadarSources(scanRes.sources)
        }
      } catch (err) {
        if (cancelled) return
        setRadarOnline(false)
        setRadarError(err instanceof Error ? err.message : 'Сканер заказов недоступен')
      }
    }
    syncRadarOnBoot()
    const timer = window.setInterval(syncRadarOnBoot, 180000)
    return () => {
      cancelled = true
      window.clearInterval(timer)
    }
  }, [engineOnline])

  useEffect(() => {
    if (!engineOnline) return
    apiRequest<{ ok: boolean; version: string }>('/api/version')
      .then((res) => {
        if (res?.version) setAppVersion(res.version)
      })
      .catch(() => {})
  }, [engineOnline])

  useEffect(() => {
    if (!user || !engineOnline) return
    const dismissedDate = localStorage.getItem('hq_weekly_dismissed')
    const today = new Date().toISOString().slice(0, 10)

    apiRequest<WeeklyReview>('/api/tracker/weekly-review')
      .then((data) => {
        setWeeklyData(data)
        if (data.should_prompt && dismissedDate !== today) {
          setToast({
            id: 'weekly-prompt',
            text: 'Вышли итоги недели. Посмотреть разбор?',
            actionLabel: 'Открыть',
            onAction: () => {
              openWeeklyBranch()
              setSidebarActive('weekly')
            },
            secondaryLabel: 'Позже',
            onSecondary: () => localStorage.setItem('hq_weekly_dismissed', today),
          })
        }
      })
      .catch(() => {})
  }, [user?.id, engineOnline])

  useEffect(() => {
    const syncBinds = () => {
      setPaletteKeybind(getPaletteKeybind())
      setTidyKeybind(getTidyKeybind())
    }
    window.addEventListener(KEYBINDS_CHANGED_EVENT, syncBinds)
    return () => window.removeEventListener(KEYBINDS_CHANGED_EVENT, syncBinds)
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (recordingTidyKeybind) {
        e.preventDefault()
        if (e.key === 'Escape') {
          setRecordingTidyKeybind(false)
          return
        }
        const { bind, error } = formatRecordedKeybind(e)
        if (error) {
          showToast(error)
          return
        }
        if (!bind) return
        setTidyKeybind(setTidyKeybindStorage(bind))
        setRecordingTidyKeybind(false)
        sound.play('toggleOn')
        showToast(`Хоткей «Причесать паутину»: ${bind}`)
        return
      }

      if (recordingKeybind) {
        e.preventDefault()
        if (e.key === 'Escape') {
          setRecordingKeybind(false)
          return
        }
        const { bind, error } = formatRecordedKeybind(e)
        if (error) {
          showToast(error)
          return
        }
        if (!bind) return
        setPaletteKeybind(setPaletteKeybindStorage(bind))
        setRecordingKeybind(false)
        sound.play('toggleOn')
        showToast(`Хоткей окна команд: ${bind}`)
        return
      }

      if (e.key === 'Escape') {
        setPaletteOpen(false)
        setAddCatalogOpen(false)
        setVisualPopoverOpen(false)
        return
      }

      const typing = isEditableElement(e.target)
      const isFnKey = /^F([1-9]|1[0-2])$/i.test(e.key)
      const isBareSpace = e.code === 'Space' && !e.ctrlKey && !e.metaKey && !e.altKey
      if (isBareSpace) return
      if (typing && !isFnKey && !e.ctrlKey && !e.metaKey && !e.altKey) return

      if (matchesKeybind(e, tidyKeybind) && !typing) {
        e.preventDefault()
        tidyWebTree()
        return
      }

      if (
        matchesKeybind(e, paletteKeybind) ||
        ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k')
      ) {
        e.preventDefault()
        sound.playClick()
        setPaletteOpen((v) => !v)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [paletteKeybind, recordingKeybind, tidyKeybind, recordingTidyKeybind, nodes])

  // Silent background health check for local llama-server (every 15s when tab is active)
  useEffect(() => {
    let active = true
    const probe = async () => {
      try {
        const res = await checkLocalAiHealth()
        if (!active) return
        setLocalAiOnline(res.ok)
        setLocalAiModelId(res.modelId)
        setLocalAiModelName(res.modelName)
      } catch {
        if (!active) return
        setLocalAiOnline(false)
      }
    }

    probe()
    const interval = setInterval(() => {
      if (!document.hidden) {
        probe()
      }
    }, 15000)

    const onUrlChanged = () => {
      probe()
    }
    const onVisibilityChange = () => {
      if (!document.hidden) {
        probe()
      }
    }

    window.addEventListener(LOCAL_AI_URL_CHANGED_EVENT, onUrlChanged)
    document.addEventListener('visibilitychange', onVisibilityChange)
    return () => {
      active = false
      clearInterval(interval)
      window.removeEventListener(LOCAL_AI_URL_CHANGED_EVENT, onUrlChanged)
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
  }, [])

  // Ensure the hidden-by-default 'ИИ Локал' node exists in workspace once local server responds 200 OK
  useEffect(() => {
    if (!localAiOnline || !user) return
    setNodes((prev) => {
      if (!prev.length || prev.some((n) => n.kind === 'ai-local')) return prev
      const aiNode = prev.find((n) => n.kind === 'ai')
      const rootNode = prev.find((n) => n.kind === 'root')
      const localNode: WorkspaceNode = {
        id: 'ai-local-main',
        parentId: aiNode?.parentId || rootNode?.id || 'root',
        kind: 'ai-local',
        title: 'ИИ Локал',
        subtitle: localAiModelName || 'llama-server',
        x: aiNode ? aiNode.x + 380 : (rootNode?.x || 380) + 360,
        y: aiNode ? aiNode.y : (rootNode?.y || 200) + 120,
        width: 360,
        height: 440,
        expanded: true,
        aiMessages: [],
      }
      return [...prev, localNode]
    })
  }, [localAiOnline, localAiModelName, user])

  const persistWorkspace = (
    nextNodes: WorkspaceNode[],
    nextEdges: WorkspaceEdge[],
    nextScenario: Scenario = lyricScenario,
  ) => {
    if (!user) return
    const persistNodes = nextNodes.filter(
      (n) => n.kind !== 'lyric-workspace' && n.kind !== 'weekly-branch' && n.kind !== 'settings-branch',
    )
    if (saveTimerRef.current) clearTimeout(saveTimerRef.current)
    saveTimerRef.current = setTimeout(() => {
      try {
        localStorage.setItem(
          `hq_workspace_v2_${user.id}`,
          JSON.stringify({ nodes: persistNodes, edges: nextEdges, lyricScenario: nextScenario, ts: Date.now() }),
        )
      } catch {
        // ignore
      }
      apiRequest('/api/auth/workspace', {
        method: 'POST',
        body: JSON.stringify({
          user_id: user.id,
          onboarding_done: true,
          workspace: {
            ...user.workspace,
            nodes: persistNodes,
            edges: nextEdges,
            lyricScenario: nextScenario,
          },
        }),
      })
        .then(() => {
          setSaveBadgeVisible(true)
          if (saveBadgeTimerRef.current) clearTimeout(saveBadgeTimerRef.current)
          saveBadgeTimerRef.current = setTimeout(() => setSaveBadgeVisible(false), 1600)
        })
        .catch(() => {})
    }, 300)
  }

  const handleNodesChange = (nextNodes: WorkspaceNode[]) => {
    setNodes(nextNodes)
    persistWorkspace(nextNodes, edges, lyricScenario)
  }

  const handleEdgesChange = (nextEdges: WorkspaceEdge[]) => {
    setEdges(nextEdges)
    persistWorkspace(nodes, nextEdges, lyricScenario)
  }

  const handleLyricScenarioChange = (nextScenario: Scenario) => {
    setLyricScenario(nextScenario)
    persistWorkspace(nodes, edges, nextScenario)
  }

  const handleDisconnectEdge = (sourceId: string, targetId: string) => {
    const nextEdges = edges.filter(
      (e) => !(e.source === sourceId && e.target === targetId),
    )
    const nextNodes = nodes.map((n) =>
      n.id === targetId && n.parentId === sourceId ? { ...n, parentId: null } : n,
    )
    setNodes(nextNodes)
    setEdges(nextEdges)
    persistWorkspace(nextNodes, nextEdges, lyricScenario)
    showToast('Связь разъединена')
  }

  // Helper to push overlapping nodes aside when opening a downward branch
  const placeBranchWithoutOverlap = (branchNode: WorkspaceNode, currentNodes: WorkspaceNode[]): WorkspaceNode[] => {
    const bw = branchNode.width || 560
    const bh = branchNode.height || 480
    const gap = 28
    const bCenterX = branchNode.x + bw / 2
    const bCenterY = branchNode.y + bh / 2

    const shifted = currentNodes.map((n) => {
      if (n.kind === 'root' || n.id === branchNode.id) return n
      const nw = n.width || (n.kind === 'branch' ? 200 : n.expanded ? 344 : 232)
      const nh = n.height || (n.expanded ? 240 : 52)

      const overlapX = Math.min(branchNode.x + bw + gap, n.x + nw) - Math.max(branchNode.x - gap, n.x)
      const overlapY = Math.min(branchNode.y + bh + gap, n.y + nh) - Math.max(branchNode.y - gap, n.y)

      if (overlapX > 0 && overlapY > 0) {
        const nCenterX = n.x + nw / 2
        const nCenterY = n.y + nh / 2
        // Push downward if node is below branch top, or horizontally away from center
        if (nCenterY >= branchNode.y + bh * 0.35 && overlapY <= overlapX + 60) {
          return { ...n, y: Math.round(branchNode.y + bh + gap) }
        }
        if (nCenterX < bCenterX) {
          return { ...n, x: Math.round(branchNode.x - nw - gap) }
        }
        return { ...n, x: Math.round(branchNode.x + bw + gap) }
      }
      return n
    })

    return [...shifted, branchNode]
  }

  // Open or close TikTok Studio via root-level Portal modal (always visible on top of everything)
  const openLyricStudioBranch = () => {
    sound.playExpand()
    setTiktokStudioOpen(true)
  }

  const closeLyricStudioBranch = (_nodeId?: string) => {
    setTiktokStudioOpen(false)
    setNodes((prev) => prev.filter((n) => n.kind !== 'lyric-workspace'))
    setSidebarActive('canvas')
  }

  const openWeeklyBranch = () => {
    const existing = nodes.find((n) => n.kind === 'weekly-branch')
    if (existing) {
      setFocusRequest({ nodeId: existing.id, ts: Date.now() })
      return
    }
    const root = nodes.find((n) => n.kind === 'root')
    const rx = root ? root.x : 380
    const ry = root ? root.y : 200
    const otherOpen = nodes.find((n) => n.kind === 'settings-branch' || n.kind === 'lyric-workspace')
    const w = 640
    const h = 500
    const x = otherOpen
      ? Math.round(otherOpen.x + (otherOpen.width || 500) + 36)
      : Math.round(rx + 105 - w / 2)
    const y = Math.round(ry + 165)

    const branchNode: WorkspaceNode = {
      id: `weekly-branch-${Date.now()}`,
      parentId: root ? root.id : 'root',
      kind: 'weekly-branch',
      title: 'Итоги недели',
      subtitle: 'Телеметрия · Пн–Вс',
      x,
      y,
      width: w,
      height: h,
      expanded: true,
    }
    sound.playExpand()
    setNodes(placeBranchWithoutOverlap(branchNode, nodes))
    setFocusRequest({ nodeId: branchNode.id, ts: Date.now() })
  }

  const closeWeeklyBranch = (nodeId?: string) => {
    setNodes((prev) => prev.filter((n) => (nodeId ? n.id !== nodeId : n.kind !== 'weekly-branch')))
    setSidebarActive('canvas')
    setRestoreViewportRequest({ ts: Date.now() })
  }

  const openSettingsBranch = () => {
    const existing = nodes.find((n) => n.kind === 'settings-branch')
    if (existing) {
      setFocusRequest({ nodeId: existing.id, ts: Date.now() })
      return
    }
    const root = nodes.find((n) => n.kind === 'root')
    const rx = root ? root.x : 380
    const ry = root ? root.y : 200
    const otherOpen = nodes.find((n) => n.kind === 'weekly-branch' || n.kind === 'lyric-workspace')
    const w = 500
    const h = 480
    const x = otherOpen
      ? Math.round(otherOpen.x + (otherOpen.width || 640) + 36)
      : Math.round(rx + 105 - w / 2)
    const y = Math.round(ry + 165)

    const branchNode: WorkspaceNode = {
      id: `settings-branch-${Date.now()}`,
      parentId: root ? root.id : 'root',
      kind: 'settings-branch',
      title: 'Настройки OBHOD Space',
      subtitle: 'AI · Телеметрия · GitHub',
      x,
      y,
      width: w,
      height: h,
      expanded: true,
    }
    sound.playExpand()
    setNodes(placeBranchWithoutOverlap(branchNode, nodes))
    setFocusRequest({ nodeId: branchNode.id, ts: Date.now() })
  }

  const closeSettingsBranch = (nodeId?: string) => {
    setNodes((prev) => prev.filter((n) => (nodeId ? n.id !== nodeId : n.kind !== 'settings-branch')))
    setSidebarActive('canvas')
    setRestoreViewportRequest({ ts: Date.now() })
  }

  const handleAddNodeAt = (kind: NodeKind, worldX: number, worldY: number) => {
    if (kind === 'lyric-workspace') {
      openLyricStudioBranch()
      return
    }
    const meta = NODE_META[kind]
    const newNode: WorkspaceNode = {
      id: kind === 'music-mix' ? 'music-mix' : `${kind}-${Date.now()}`,
      parentId:
        kind === 'music-mix' && nodes.some((n) => n.id === 'branch-content')
          ? 'branch-content'
          : 'root',
      kind,
      title: meta.title,
      subtitle: meta.subtitle,
      x: Math.round(worldX),
      y: Math.round(worldY),
      expanded: true,
      countryFilter: kind === 'radar' ? 'KZ' : undefined,
      aiModelPreset: kind === 'ai' ? 'gemini' : undefined,
      aiMessages: kind === 'ai' ? [] : undefined,
      launcherItems: kind === 'launcher' ? [] : undefined,
      uptimeUrls: kind === 'uptime' ? ['https://google.com'] : undefined,
      checklist: kind === 'note' ? [{ id: '1', text: 'Первая задача', done: false }] : undefined,
    }
    handleNodesChange([...nodes, newNode])
  }

  const handleSendOrderToAI = (order: RadarOrder) => {
    const existingAI = nodes.find((n) => n.kind === 'ai')
    const radarNode = nodes.find((n) => n.kind === 'radar')

    if (existingAI) {
      const nextNodes = nodes.map((n) =>
        n.id === existingAI.id ? { ...n, expanded: true, linkedOrder: order } : n,
      )
      const nextEdges =
        radarNode && !edges.some((e) => e.source === radarNode.id && e.target === existingAI.id)
          ? [...edges, { id: `edge-${Date.now()}`, source: radarNode.id, target: existingAI.id }]
          : edges
      setNodes(nextNodes)
      setEdges(nextEdges)
      persistWorkspace(nextNodes, nextEdges, lyricScenario)
      showToast('Заказ передан в AI Workspace')
      return
    }

    const aiNode: WorkspaceNode = {
      id: `ai-${Date.now()}`,
      parentId: radarNode ? radarNode.id : 'root',
      kind: 'ai',
      title: 'AI Отклик',
      subtitle: order.source,
      x: (radarNode?.x || 1030) + 390,
      y: radarNode?.y || 120,
      expanded: true,
      aiModelPreset: 'gemini',
      aiMessages: [],
      linkedOrder: order,
    }
    handleNodesChange([...nodes, aiNode])
    showToast('Создан AI-узел для отклика')
  }

  const handleBranchAIReply = (parentNode: WorkspaceNode, replyText: string) => {
    sound.playExpand()
    const childNode: WorkspaceNode = {
      id: `ai-${Date.now()}`,
      parentId: parentNode.id,
      kind: 'ai',
      title: 'AI Ветка',
      subtitle: 'Продолжение контекста',
      x: parentNode.x + 390,
      y: parentNode.y + 40,
      expanded: true,
      aiModelPreset: parentNode.aiModelPreset || 'gemini',
      aiMessages: [{ id: `ctx-${Date.now()}`, role: 'assistant', content: replyText }],
    }
    handleNodesChange([...nodes, childNode])
  }

  const handleSidebarSelect = (action: SidebarAction) => {
    setSidebarActive(action)
    if (action === 'canvas') {
      setWeeklyOpen(false)
      setSettingsOpen(false)
      setAddCatalogOpen(false)
    } else if (action === 'add') {
      setAddCatalogOpen((v) => !v)
    } else if (action === 'lyric') {
      if (lyricStudioBranchOpen) closeLyricStudioBranch()
      else openLyricStudioBranch()
    } else if (action === 'weekly') {
      const hasWeekly = nodes.some((n) => n.kind === 'weekly-branch')
      if (hasWeekly) closeWeeklyBranch()
      else openWeeklyBranch()
    } else if (action === 'notes') {
      const existingNote = nodes.find((n) => n.kind === 'note')
      if (existingNote) {
        handleNodesChange(
          nodes.map((n) => (n.id === existingNote.id ? { ...n, expanded: true } : n)),
        )
        setFocusRequest({ nodeId: existingNote.id, ts: Date.now() })
      } else {
        handleAddNodeAt('note', 420, 480)
      }
      setSidebarActive('canvas')
    } else if (action === 'settings') {
      const hasSettings = nodes.some((n) => n.kind === 'settings-branch')
      if (hasSettings) closeSettingsBranch()
      else openSettingsBranch()
    }
  }

  const tidyWebTree = () => {
    const deduped = deduplicateWorkspaceNodes(nodes)
    const root = deduped.find((n) => n.kind === 'root')
    if (!root) return

    const rx = 520
    const ry = 320
    const PILL_H = 58
    const LEAF_GAP = 28
    const STEP_Y = PILL_H + LEAF_GAP // height + 28px
    const GROUP_GAP = 48 // strict 48px separation between branch groups

    const updated = deduped.map((n) => {
      const isSpecial =
        n.kind === 'root' ||
        n.kind === 'branch' ||
        n.kind === 'lyric-workspace' ||
        n.kind === 'weekly-branch' ||
        n.kind === 'settings-branch'
      return {
        ...n,
        homeX: undefined,
        homeY: undefined,
        expanded: isSpecial ? n.expanded : false,
        collapsedChildren: n.kind === 'root' || n.kind === 'branch' ? false : n.collapsedChildren,
      }
    })

    const byId = new Map(updated.map((n) => [n.id, n]))
    const rNode = byId.get(root.id)
    if (rNode) {
      rNode.x = rx
      rNode.y = ry
    }

    const regionOrder: Record<string, number> = { KZ: 0, RU: 1, BY: 2, GLOBAL: 3 }
    const toolOrder: Record<string, number> = { ai: 0, markets: 1, 'ai-local': 2, gifts: 3 }

    const getOrderedChildren = (br: WorkspaceNode): WorkspaceNode[] => {
      const list = updated.filter((c) => c.parentId === br.id)
      if (br.id === 'branch-orders') {
        return [...list].sort(
          (a, b) =>
            (regionOrder[(a.countryFilter || 'KZ').toUpperCase()] ?? 99) -
            (regionOrder[(b.countryFilter || 'KZ').toUpperCase()] ?? 99),
        )
      }
      if (br.id === 'branch-tools') {
        return [...list].sort(
          (a, b) => (toolOrder[a.kind] ?? 50) - (toolOrder[b.kind] ?? 50),
        )
      }
      return list
    }

    const topBranches = updated.filter((n) => n.parentId === root.id && n.kind === 'branch')
    const leftBranchIds = new Set(['branch-content'])
    const leftBranches = topBranches.filter((b) => leftBranchIds.has(b.id))
    const rightBranchPriority: Record<string, number> = { 'branch-orders': 0, 'branch-tools': 1 }
    const rightBranches = topBranches
      .filter((b) => !leftBranchIds.has(b.id))
      .sort((a, b) => (rightBranchPriority[a.id] ?? 50) - (rightBranchPriority[b.id] ?? 50))

    // Single unified vertical cursor per side so branch groups can NEVER overlap
    const layoutColumnSide = (branchList: WorkspaceNode[], side: 'left' | 'right') => {
      if (branchList.length === 0) return { minY: ry, maxY: ry + 68 }

      let currentY = 0
      const positioned: WorkspaceNode[] = []
      const branchX = side === 'left' ? rx - 300 : rx + 310
      const leafX = side === 'left' ? branchX - 295 : branchX + 265

      branchList.forEach((br, brIdx) => {
        if (brIdx > 0) currentY += GROUP_GAP
        const children = getOrderedChildren(br)
        const groupTop = currentY

        if (children.length === 0) {
          br.x = branchX
          br.y = currentY
          positioned.push(br)
          currentY += STEP_Y
        } else {
          children.forEach((ch) => {
            ch.x = leafX
            ch.y = currentY
            positioned.push(ch)
            currentY += STEP_Y
          })
          const groupBottom = currentY - LEAF_GAP
          br.x = branchX
          br.y = Math.round((groupTop + groupBottom) / 2 - PILL_H / 2)
          positioned.push(br)
        }
      })

      const totalH = Math.max(PILL_H, currentY - LEAF_GAP)
      const shiftY = Math.round(ry + 34 - totalH / 2)
      let minY = Infinity
      let maxY = -Infinity
      for (const n of positioned) {
        n.y += shiftY
        minY = Math.min(minY, n.y)
        maxY = Math.max(maxY, n.y + PILL_H)
      }
      return { minY, maxY }
    }

    const leftBounds = layoutColumnSide(leftBranches, 'left')
    const rightBounds = layoutColumnSide(rightBranches, 'right')

    // Place orphan custom nodes neatly below the entire tree without overlaps
    const placed = new Set<string>([root.id, ...topBranches.map((b) => b.id)])
    topBranches.forEach((b) =>
      updated.filter((c) => c.parentId === b.id).forEach((c) => placed.add(c.id)),
    )
    const orphans = updated.filter(
      (n) =>
        !placed.has(n.id) &&
        n.kind !== 'lyric-workspace' &&
        n.kind !== 'weekly-branch' &&
        n.kind !== 'settings-branch',
    )
    const baseOrphanY = Math.max(ry + 150, leftBounds.maxY + 64, rightBounds.maxY + 64)
    const cols = Math.min(3, Math.max(1, orphans.length))
    const colPitch = 276
    orphans.forEach((n, idx) => {
      const col = idx % cols
      const row = Math.floor(idx / cols)
      const rowCols = Math.min(cols, orphans.length - row * cols)
      const startX = rx + 105 - ((rowCols - 1) * colPitch + 232) / 2
      n.x = Math.round(startX + col * colPitch)
      n.y = Math.round(baseOrphanY + row * STEP_Y)
    })

    sound.play('branchOpen')
    handleNodesChange(updated)
    setFocusRequest({ nodeId: '__fit__', ts: Date.now() })
    showToast('Паутина выровнена и очищена от дублей')
  }

  const handleQuickAction = async (action: string) => {
    if (action === 'act:weekly') openWeeklyBranch()
    else if (action === 'act:settings') openSettingsBranch()
    else if (action === 'act:add-browser') handleAddNodeAt('browser', 380, 420)
    else if (action === 'act:add-vault') handleAddNodeAt('vault', 140, 420)
    else if (action === 'act:add-ai') handleAddNodeAt('ai', 920, 220)
    else if (action === 'act:add-music-mix') handleAddNodeAt('music-mix', -75, 540)
    else if (action === 'act:add-markets') handleAddNodeAt('markets', 920, 345)
    else if (action === 'act:add-launcher') handleAddNodeAt('launcher', 420, 40)
    else if (action === 'act:add-note') handleAddNodeAt('note', 420, 480)
    else if (action === 'act:tidy-tree') tidyWebTree()
    else if (action === 'act:ascii-money') {
      updateVisualSettings({ asciiMode: 'money' })
      showToast('Фон: Капитал / Бабки')
    } else if (action === 'act:customize') setVisualPopoverOpen(true)
    else if (action === 'act:warmer') {
      const endpoint = warmerState.running ? '/api/warmer/stop' : '/api/warmer/start'
      const next = await apiRequest<WarmerState>(endpoint, { method: 'POST' })
      setWarmerState(next)
    }
  }

  const toggleMute = () => {
    const next = !muted
    sound.setMuted(next)
    setMuted(next)
    if (!next) sound.play('toggleOn')
  }

  const toggleSnow = () => {
    const next = !snowEnabled
    sound.play(next ? 'toggleOn' : 'toggleOff')
    setSnowEnabled(next)
    try {
      localStorage.setItem('hq_snow', next ? '1' : '0')
    } catch {
      // ignore
    }
  }

  const handleAuthComplete = (u: UserProfile) => {
    localStorage.setItem('hq_user_id', u.id)
    if (u.session_token) {
      localStorage.setItem('hq_session_token', u.session_token)
    }
    setLogoutReason('')
    hydrateUserWorkspace(u)
  }

  if (!user) {
    return (
      <>
        {!bootDone && <BootSplash onReady={() => setBootDone(true)} />}
        <AuthOnboarding onComplete={handleAuthComplete} initialError={logoutReason} />
      </>
    )
  }

  return (
    <div className="w-full h-full flex flex-col bg-[#09090B] text-zinc-100 relative overflow-hidden select-none">
      {!bootDone && <BootSplash onReady={() => setBootDone(true)} />}
      <SnowOverlay
        enabled={snowEnabled}
        intensity={visualSettings.snowIntensity}
        maxPile={visualSettings.snowMaxPile}
        speed={visualSettings.snowSpeed}
        shakeToken={snowShakeToken}
        throttled={hasHeavyPanelOpen}
      />

      <header
        data-snow-surface
        className="relative h-9 shrink-0 border-b border-white/[0.08] bg-[#09090B] flex items-center justify-between px-4 pr-36 app-drag overflow-hidden z-40 select-none"
      >
        <AsciiEdgeEffect active={engineOnline} intensity={0.18} />

        <div className="relative z-10 flex items-center gap-3 app-no-drag">
          <div className="w-4 h-4 rounded bg-[#111114] border border-white/20 flex items-center justify-center shrink-0">
            <span className="w-2 h-2 rounded-full border-[1.5px] border-zinc-200" />
          </div>
          <span className="font-mono-num text-xs font-semibold tracking-wider text-zinc-100">
            OBHOD SPACE
          </span>
          <span className="inline-flex items-center gap-1.5 text-[10px] font-mono-num text-zinc-400">
            <span className={`w-1.5 h-1.5 rounded-full ${engineOnline ? 'bg-emerald-400/80' : 'bg-rose-400/80'}`} />
            {engineOnline ? 'ENGINE LIVE' : 'OFFLINE'}
          </span>
          <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-[#111114] border border-white/[0.08] text-zinc-400 uppercase">
            {user.tier}
          </span>
          <span
            className="font-mono-num select-none leading-none"
            style={{ color: '#6b7280', opacity: 0.4, fontSize: '11px' }}
          >
            v{appVersion}
          </span>
          <AnimatePresence>
            {saveBadgeVisible && (
              <motion.span
                initial={{ opacity: 0, y: -3 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="inline-flex items-center gap-1 text-[10px] font-mono-num text-emerald-400/90"
              >
                <Check className="w-3 h-3" />
                Сохранено
              </motion.span>
            )}
          </AnimatePresence>
        </div>

        <div className="relative z-10 flex items-center gap-1.5 app-no-drag">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur()
              setPaletteOpen(true)
            }}
            className="h-6 px-2.5 rounded-md bg-[#111114] hover:bg-[#18181B] border border-white/[0.08] text-[11px] text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-2"
          >
            <Search className="w-3 h-3" />
            <span>Команды</span>
            <span className="font-mono-num text-[10px] text-zinc-500">{paletteKeybind}</span>
          </button>

          <div className="flex items-center gap-0.5">
            <button
              type="button"
              onClick={toggleSnow}
              title={snowEnabled ? 'Выключить снег' : 'Включить снег'}
              className={`h-6 w-6 rounded-l-md border flex items-center justify-center ${
                snowEnabled
                  ? 'bg-zinc-200 text-zinc-950 border-white/25'
                  : 'bg-[#111114] text-zinc-500 border-white/[0.08] hover:text-zinc-200'
              }`}
            >
              <Snowflake className="w-3 h-3" />
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setVisualPopoverOpen((v) => !v)
              }}
              title="Кастомизация (Снег, Фоны, Звук, Паутина)"
              className={`h-6 px-2 rounded-r-md border flex items-center gap-1 text-[10.5px] ${
                visualPopoverOpen
                  ? 'bg-zinc-200 text-zinc-950 border-white/25 font-medium'
                  : 'bg-[#111114] text-zinc-300 border-white/[0.08] hover:text-white'
              }`}
            >
              <SlidersHorizontal className="w-2.5 h-2.5" />
              <span>Кастомизация</span>
            </button>
          </div>

          <button
            type="button"
            onClick={toggleMute}
            title={muted ? 'Включить звук' : 'Выключить звук'}
            className="h-6 w-6 rounded-md bg-[#111114] hover:bg-[#18181B] border border-white/[0.08] flex items-center justify-center text-zinc-400 hover:text-zinc-200"
          >
            {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
          </button>

          <button
            type="button"
            onClick={() => {
              localStorage.removeItem('hq_user_id')
              localStorage.removeItem('hq_session_token')
              setLogoutReason('')
              setUser(null)
            }}
            title="Сменить аккаунт"
            className="h-6 px-2 rounded-md bg-[#111114] hover:bg-[#18181B] border border-white/[0.08] flex items-center gap-1.5 text-[11px] text-zinc-400 hover:text-zinc-200"
          >
            <span className="truncate max-w-[84px]">{user.full_name}</span>
            <LogOut className="w-3 h-3" />
          </button>
        </div>
      </header>

      {(user.is_operator || user.tg_username === 'jesplo' || user.tg_username === 'sizhqa') && (
        <OperatorPanel
          operatorUsername={user.tg_username || user.email}
          onNotify={(msg) => showToast(msg)}
          onDetailOpenChange={setOwnerDetailOpen}
        />
      )}

      <AnimatePresence>
        {visualPopoverOpen && (
          <motion.div
            initial={{ opacity: 0, y: -8, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed top-11 right-4 z-50 w-72 rounded-2xl bg-[#111114]/92 backdrop-blur-2xl border border-white/[0.12] shadow-[0_24px_60px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.14)] p-3.5 space-y-3 text-xs select-none"
          >
            <div className="flex items-center justify-between">
              <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                Настройки снега и фона
              </span>
              <button
                type="button"
                onClick={toggleSnow}
                className={`px-2 py-0.5 rounded-full text-[10px] font-mono-num border ${
                  snowEnabled
                    ? 'bg-zinc-100 text-zinc-950 border-white/25 font-medium'
                    : 'bg-[#18181B] text-zinc-400 border-white/10'
                }`}
              >
                {snowEnabled ? 'Снег: ВКЛ' : 'Снег: ВЫКЛ'}
              </button>
            </div>

            <div className="space-y-2">
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-300">
                  <span>Интенсивность снегопада</span>
                  <span className="font-mono-num text-zinc-400">{visualSettings.snowIntensity}%</span>
                </div>
                <input
                  type="range"
                  min={10}
                  max={100}
                  step={5}
                  value={visualSettings.snowIntensity}
                  onChange={(e) => updateVisualSettings({ snowIntensity: Number(e.target.value) })}
                  className="w-full accent-zinc-200 h-1.5 bg-[#18181B] rounded-lg cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-300">
                  <span>Макс. высота сугробов</span>
                  <span className="font-mono-num text-zinc-400">{visualSettings.snowMaxPile}px</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={18}
                  step={1}
                  value={visualSettings.snowMaxPile}
                  onChange={(e) => updateVisualSettings({ snowMaxPile: Number(e.target.value) })}
                  className="w-full accent-zinc-200 h-1.5 bg-[#18181B] rounded-lg cursor-pointer"
                />
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-zinc-300">
                  <span>Скорость и ветер</span>
                  <span className="font-mono-num text-zinc-400">{visualSettings.snowSpeed.toFixed(1)}x</span>
                </div>
                <input
                  type="range"
                  min={0.5}
                  max={2.0}
                  step={0.1}
                  value={visualSettings.snowSpeed}
                  onChange={(e) => updateVisualSettings({ snowSpeed: Number(e.target.value) })}
                  className="w-full accent-zinc-200 h-1.5 bg-[#18181B] rounded-lg cursor-pointer"
                />
              </div>

              <button
                type="button"
                onClick={() => {
                  sound.playClick()
                  setSnowShakeToken((n) => n + 1)
                }}
                className="w-full py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center justify-center gap-1.5"
              >
                <Wind className="w-3 h-3" />
                Стряхнуть весь снег
              </button>
            </div>

            <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
              <div className="flex items-center justify-between font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                <span className="inline-flex items-center gap-1.5">
                  <Sparkles className="w-3 h-3" />
                  <span>Фон рабочего стола</span>
                </span>
                <span className="text-emerald-400/85">60 FPS</span>
              </div>
              <div className="grid grid-cols-2 gap-1">
                {(
                  [
                    ['dots', 'Точечная сетка'],
                    ['obsidian', 'Чистый Obsidian'],
                    ['mesh', 'Мягкий Mesh'],
                    ['matrix', 'Символы / ASCII'],
                    ['money', 'Капитал / Бабки'],
                    ['space', 'Космос'],
                  ] as [AsciiBackdropMode, string][]
                ).map(([mId, mLabel]) => {
                  const active =
                    visualSettings.asciiMode === mId ||
                    (mId === 'dots' && visualSettings.asciiMode === 'off') ||
                    (mId === 'matrix' && visualSettings.asciiMode === 'mix')
                  return (
                    <button
                      key={mId}
                      type="button"
                      onClick={() => {
                        sound.play('toggleOn')
                        updateVisualSettings({ asciiMode: mId })
                      }}
                      className={`py-1 px-1.5 rounded-lg text-[10px] font-medium border transition-colors truncate ${
                        active
                          ? 'bg-zinc-100 text-zinc-950 border-white/25'
                          : 'bg-[#09090B] text-zinc-400 border-white/[0.07] hover:text-zinc-200'
                      }`}
                    >
                      {mLabel}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
              <div className="flex items-center justify-between text-[10.5px] text-zinc-300">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                  Окно команд
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRecordingTidyKeybind(false)
                    setRecordingKeybind((v) => !v)
                  }}
                  className={`px-2 py-0.5 rounded font-mono-num text-[10px] border ${
                    recordingKeybind
                      ? 'bg-zinc-100 text-zinc-950 border-white/30'
                      : 'bg-[#09090B] text-zinc-300 border-white/10'
                  }`}
                >
                  {recordingKeybind ? 'Нажми клавиши...' : paletteKeybind}
                </button>
              </div>
              <div className="flex items-center justify-between text-[10.5px] text-zinc-300">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                  Паутина и Хоткей
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setRecordingKeybind(false)
                    setRecordingTidyKeybind((v) => !v)
                  }}
                  className={`px-2 py-0.5 rounded font-mono-num text-[10px] border ${
                    recordingTidyKeybind
                      ? 'bg-zinc-100 text-zinc-950 border-white/30'
                      : 'bg-[#09090B] text-zinc-300 border-white/10'
                  }`}
                >
                  {recordingTidyKeybind ? 'Нажми клавиши...' : tidyKeybind}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    tidyWebTree()
                    setVisualPopoverOpen(false)
                  }}
                  className="py-1.5 px-2 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[10.5px] text-zinc-200 font-medium"
                >
                  Причесать паутину
                </button>
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setConfirmClearWeb(true)
                    setVisualPopoverOpen(false)
                  }}
                  className="py-1.5 px-2 rounded-lg bg-[#18181B] hover:bg-rose-500/20 border border-white/10 text-[10.5px] text-rose-300"
                >
                  Очистить паутину
                </button>
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
              <div className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                Валюта (NFT Подарки)
              </div>
              <div className="grid grid-cols-4 gap-1">
                {(
                  [
                    ['KZT', 'KZT ₸'],
                    ['RUB', 'RUB ₽'],
                    ['BYN', 'BYN Br'],
                    ['USD', 'USD $'],
                  ] as const
                ).map(([cId, cLabel]) => {
                  const active = visualSettings.currency === cId
                  return (
                    <button
                      key={cId}
                      type="button"
                      onClick={() => {
                        sound.playClick()
                        updateVisualSettings({ currency: cId })
                      }}
                      className={`py-1 px-1 rounded-lg text-[10px] font-mono-num border transition-colors ${
                        active
                          ? 'bg-zinc-100 text-zinc-950 border-white/25 font-medium'
                          : 'bg-[#09090B] text-zinc-400 border-white/[0.07] hover:text-zinc-200'
                      }`}
                    >
                      {cLabel}
                    </button>
                  )
                })}
              </div>
            </div>

            <div className="pt-2 border-t border-white/[0.08] space-y-1.5">
              <div className="flex items-center justify-between text-[11px] text-zinc-300">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                  Звук интерфейса
                </span>
                <span className="font-mono-num text-[10px] text-zinc-400">
                  {muted ? 'MUTE' : `${soundVolume}%`}
                </span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={toggleMute}
                  className="h-6 w-6 rounded-md bg-[#18181B] border border-white/10 flex items-center justify-center text-zinc-300 hover:text-white shrink-0"
                  title={muted ? 'Включить звук' : 'Выключить звук'}
                >
                  {muted ? <VolumeX className="w-3 h-3" /> : <Volume2 className="w-3 h-3" />}
                </button>
                <input
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={muted ? 0 : soundVolume}
                  onChange={(e) => {
                    const v = Number(e.target.value)
                    setSoundVolume(v)
                    sound.setVolume(v / 100)
                    if (v > 0 && muted) {
                      sound.setMuted(false)
                      setMuted(false)
                    } else if (v === 0 && !muted) {
                      sound.setMuted(true)
                      setMuted(true)
                    }
                  }}
                  onPointerUp={() => sound.playClick()}
                  className="w-full accent-zinc-200 h-1.5 bg-[#18181B] rounded-lg cursor-pointer"
                />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      <div
        className="fixed left-4 top-1/2 -translate-y-1/2 z-40 flex items-center gap-2"
        onMouseEnter={() => setSidebarExpanded(true)}
        onMouseLeave={() => {
          setSidebarExpanded(false)
          if (addCatalogOpen) {
            setAddCatalogOpen(false)
            setSidebarActive('canvas')
          }
        }}
      >
        <GlassySidebar
          activeItem={lyricStudioBranchOpen ? 'lyric' : sidebarActive}
          onSelect={handleSidebarSelect}
          hasWeeklyBadge={!!weeklyData?.should_prompt}
          expanded={sidebarExpanded}
        />

        <AnimatePresence>
          {addCatalogOpen && (
            <motion.div
              initial={{ opacity: 0, x: -8, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={{ opacity: 0, x: -8, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
              onWheel={(e) => e.stopPropagation()}
              className="w-60 max-h-[75vh] overflow-y-auto rounded-2xl bg-[#111114]/95 backdrop-blur-2xl border border-white/[0.12] p-2 shadow-2xl space-y-1"
            >
            <div className="px-2.5 py-1 font-mono-num text-[10px] uppercase text-zinc-500">
              Каталог узлов
            </div>
            {(
              [
                ['lyric', 'TikTok Studio (Lyrics · AI Carousels)', -230, 310],
                ['music-mix', 'Music Mix (Сведение треков)', -75, 540],
                ['ai', 'AI Workspace (Без ключей)', 1030, 310],
                ['radar', 'Заказы • Казахстан (KZ)', 1030, 120],
                ['warmer', 'TikTok Warmer Pro', -230, 60],
                ['media', 'Media Downloader', -230, 185],
                ['markets', 'Markets & Converter', 1030, 440],
                ['gifts', 'TG NFT Подарки', 1030, 560],
                ['vault', 'Буфер и Сниппеты', 420, 480],
                ['browser', 'Тёмный браузер', 380, 420],
                ['launcher', 'Workspace Launcher', 420, 40],
                ['focus', 'Focus & Ambient', 420, 560],
                ['uptime', 'Uptime Monitor', 420, -40],
                ['note', 'Заметка / Чеклист', 420, 420],
              ] as [NodeKind, string, number, number][]
            ).map(([kind, label, wx, wy]) => (
              <motion.button
                key={kind}
                type="button"
                whileHover={{ x: 2 }}
                whileTap={{ scale: 0.98 }}
                onClick={() => {
                  sound.playExpand()
                  handleAddNodeAt(
                    kind,
                    wx + Math.round(Math.random() * 40),
                    wy + Math.round(Math.random() * 40),
                  )
                  setAddCatalogOpen(false)
                  setSidebarActive('canvas')
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-xl text-xs text-zinc-200 hover:bg-white/[0.08]"
              >
                {label}
              </motion.button>
            ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      <main className="flex-1 min-h-0 relative">
        <NodeCanvas
          nodes={nodes}
          edges={edges}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onDisconnectEdge={handleDisconnectEdge}
          warmerState={warmerState}
          onWarmerUpdate={setWarmerState}
          mediaProgress={mediaProgress}
          onMediaProgressUpdate={setMediaProgress}
          radarOrders={radarOrders}
          radarSources={radarSources}
          radarOnline={radarOnline || engineOnline}
          radarLastUpdatedAt={radarLastUpdatedAt}
          radarError={radarError}
          onRadarUpdate={(o, s, scannedAt) => {
            setRadarOrders(o)
            setRadarSources(s)
            setRadarOnline(true)
            setRadarError(null)
            setRadarLastUpdatedAt(scannedAt || Date.now())
          }}
          onSendOrderToAI={handleSendOrderToAI}
          onBranchAIReply={handleBranchAIReply}
          onOpenLyricStudio={openLyricStudioBranch}
          onCloseLyricWorkspace={closeLyricStudioBranch}
          lyricScenario={lyricScenario}
          onLyricScenarioChange={handleLyricScenarioChange}
          onLyricRenderDone={(fname) => {
            setLastLyricRender(fname)
            showToast(`Рендер готов: ${fname}`)
          }}
          lastLyricRender={lastLyricRender}
          onAddNodeAt={handleAddNodeAt}
          onNotify={(txt) => showToast(txt)}
          asciiMode={visualSettings.asciiMode}
          asciiPinned={Boolean(visualSettings.asciiPinned)}
          snowEnabled={snowEnabled}
          snowMaxPile={visualSettings.snowMaxPile}
          throttled={hasHeavyPanelOpen}
          userName={user.full_name}
          initialWeeklyReview={weeklyData}
          onCloseWeeklyBranch={closeWeeklyBranch}
          onCloseSettingsBranch={closeSettingsBranch}
          focusRequest={focusRequest}
          restoreViewportRequest={restoreViewportRequest}
          localAiOnline={localAiOnline}
          localAiModelId={localAiModelId}
          localAiModelName={localAiModelName}
          giftCurrency={visualSettings.currency}
        />
      </main>

      <TikTokStudioModal
        open={tiktokStudioOpen}
        scenario={lyricScenario}
        onScenarioChange={handleLyricScenarioChange}
        onRenderDone={(fname) => {
          setLastLyricRender(fname)
          showToast(`Рендер готов: ${fname}`)
        }}
        onClose={() => closeLyricStudioBranch()}
        onNotify={(txt) => showToast(txt)}
      />

      <CatMascotOverlay />

      <WeeklyReviewModal
        open={weeklyOpen}
        onClose={() => {
          setWeeklyOpen(false)
          setSidebarActive('canvas')
        }}
        userName={user.full_name}
        initialReview={weeklyData}
      />

      <SettingsModal
        open={settingsOpen}
        onClose={() => {
          setSettingsOpen(false)
          setSidebarActive('canvas')
        }}
        onSavedToast={(msg) => showToast(msg)}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        nodes={nodes}
        onSelectNode={(id) => {
          handleNodesChange(nodes.map((n) => (n.id === id ? { ...n, expanded: true } : n)))
        }}
        onQuickAction={handleQuickAction}
      />

      <UpdateBanner
        update={updateInfo}
        updating={updating}
        stage={updateStage}
        onApply={handleApplyUpdate}
        onDismiss={() => setUpdateInfo(null)}
      />

      <ObhodPayPopup />

      {confirmClearWeb && (
        <div
          onClick={() => setConfirmClearWeb(false)}
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#111114] border border-white/[0.12] p-5 space-y-4 shadow-2xl"
          >
            <div className="text-sm font-semibold text-zinc-100">Очистить паутину?</div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Все дополнительные ветки и узлы будут удалены, останется только центральный хаб OBHOD Space.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmClearWeb(false)}
                className="h-8 px-3 rounded-lg bg-[#18181B] border border-white/10 text-xs text-zinc-300 hover:text-white"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.play('wireDisconnect')
                  const rootOnly = nodes.filter((n) => n.kind === 'root')
                  handleNodesChange(rootOnly.length ? rootOnly : buildDefaultNodes([]))
                  handleEdgesChange([])
                  setConfirmClearWeb(false)
                  showToast('Паутина очищена')
                }}
                className="h-8 px-3.5 rounded-lg bg-rose-500/90 hover:bg-rose-500 text-white text-xs font-medium"
              >
                Очистить
              </button>
            </div>
          </div>
        </div>
      )}

      <ToastBar toast={toast} onDismiss={() => setToast(null)} />
    </div>
  )
}

export default App
