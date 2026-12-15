import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import {
  Radar,
  Flame,
  Film,
  Sparkles,
  TrendingUp,
  Download,
  ClipboardList,
  Rocket,
  Headphones,
  Activity,
  FolderKanban,
  FileText,
  Layers,
  ChevronRight,
  ChevronDown,
  Globe,
  Compass,
  Pencil,
  Trash2,
  X,
  LocateFixed,
  Unlink,
  CalendarRange,
  Settings,
  Cpu,
  Gift,
} from 'lucide-react'
import {
  MediaProgress,
  NodeKind,
  RadarOrder,
  RadarSourceStatus,
  WarmerState,
  WeeklyReview,
  WorkspaceEdge,
  WorkspaceNode,
} from '../types'
import { Scenario } from '../modules/lyric_studio/types/scenario'
import { AsciiEdgeEffect } from './AsciiEdgeEffect'
import { AsciiBackdropMode, AsciiCanvasBackdrop } from './AsciiCanvasBackdrop'
import { RadarNodeCard } from './nodes/RadarNodeCard'
import { WarmerNodeCard } from './nodes/WarmerNodeCard'
import { LyricStudioNodeCard } from './nodes/LyricStudioNodeCard'
import { LyricWorkspaceNodeCard } from './nodes/LyricWorkspaceNodeCard'
import { AIWorkspaceNodeCard } from './nodes/AIWorkspaceNodeCard'
import { LocalAINodeCard } from './nodes/LocalAINodeCard'
import { MarketsNodeCard } from './nodes/MarketsNodeCard'
import { GiftsNodeCard } from './nodes/GiftsNodeCard'
import { MediaNodeCard } from './nodes/MediaNodeCard'
import { VaultNodeCard } from './nodes/VaultNodeCard'
import { LauncherNodeCard } from './nodes/LauncherNodeCard'
import { FocusAmbientNodeCard } from './nodes/FocusAmbientNodeCard'
import { UptimeNodeCard } from './nodes/UptimeNodeCard'
import { CustomNodeCard } from './nodes/CustomNodeCard'
import { WeeklyBranchNodeCard } from './nodes/WeeklyBranchNodeCard'
import { SettingsBranchNodeCard } from './nodes/SettingsBranchNodeCard'
import { DarkBrowserNodeCard } from './nodes/DarkBrowserNodeCard'
import { sound } from '../services/sound'

type Side = 'top' | 'right' | 'bottom' | 'left'
type ResizeEdge = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se'

interface NodeSize {
  w: number
  h: number
}

interface ComputedEdge {
  id: string
  source: string
  target: string
  custom?: boolean
  pathD: string
  midX: number
  midY: number
}

interface NodeCanvasProps {
  nodes: WorkspaceNode[]
  edges: WorkspaceEdge[]
  onNodesChange: (nodes: WorkspaceNode[]) => void
  onEdgesChange: (edges: WorkspaceEdge[]) => void
  onDisconnectEdge: (sourceId: string, targetId: string) => void
  warmerState: WarmerState
  onWarmerUpdate: (s: WarmerState) => void
  mediaProgress: MediaProgress
  onMediaProgressUpdate: (p: MediaProgress) => void
  radarOrders: RadarOrder[]
  radarSources: RadarSourceStatus[]
  onRadarUpdate: (orders: RadarOrder[], sources: RadarSourceStatus[]) => void
  onSendOrderToAI: (order: RadarOrder) => void
  onBranchAIReply: (parentNode: WorkspaceNode, replyText: string) => void
  onOpenLyricStudio: () => void
  onCloseLyricWorkspace: (nodeId: string) => void
  lyricScenario: Scenario
  onLyricScenarioChange: (s: Scenario) => void
  onLyricRenderDone: (filename: string) => void
  lastLyricRender?: string | null
  onAddNodeAt: (kind: NodeKind, worldX: number, worldY: number) => void
  onNotify: (text: string) => void
  asciiMode?: AsciiBackdropMode
  asciiPinned?: boolean
  throttled?: boolean
  userName?: string
  initialWeeklyReview?: WeeklyReview | null
  onCloseWeeklyBranch?: (nodeId: string) => void
  onCloseSettingsBranch?: (nodeId: string) => void
  focusRequest?: { nodeId: string; ts: number } | null
  restoreViewportRequest?: { ts: number } | null
  localAiOnline?: boolean
  localAiModelId?: string
  localAiModelName?: string
}

const NODE_ICONS: Record<NodeKind, React.ReactNode> = {
  root: <span className="w-2 h-2 rounded-full bg-zinc-100" />,
  branch: <Layers className="w-3.5 h-3.5 text-zinc-400" />,
  radar: <Radar className="w-3.5 h-3.5 text-zinc-300" />,
  warmer: <Flame className="w-3.5 h-3.5 text-zinc-300" />,
  lyric: <Film className="w-3.5 h-3.5 text-zinc-200" />,
  'lyric-workspace': <Film className="w-3.5 h-3.5 text-zinc-100" />,
  'weekly-branch': <CalendarRange className="w-3.5 h-3.5 text-zinc-100" />,
  'settings-branch': <Settings className="w-3.5 h-3.5 text-zinc-100" />,
  browser: <Globe className="w-3.5 h-3.5 text-zinc-200" />,
  ai: <Sparkles className="w-3.5 h-3.5 text-zinc-200" />,
  'ai-local': <Cpu className="w-3.5 h-3.5 text-emerald-300" />,
  markets: <TrendingUp className="w-3.5 h-3.5 text-zinc-300" />,
  gifts: <Gift className="w-3.5 h-3.5 text-zinc-300" />,
  media: <Download className="w-3.5 h-3.5 text-zinc-300" />,
  vault: <ClipboardList className="w-3.5 h-3.5 text-zinc-300" />,
  launcher: <Rocket className="w-3.5 h-3.5 text-zinc-300" />,
  focus: <Headphones className="w-3.5 h-3.5 text-zinc-300" />,
  uptime: <Activity className="w-3.5 h-3.5 text-zinc-300" />,
  project: <FolderKanban className="w-3.5 h-3.5 text-zinc-400" />,
  note: <FileText className="w-3.5 h-3.5 text-zinc-400" />,
}

function getMinBounds(node: WorkspaceNode): { minW: number; minH: number } {
  if (node.kind === 'root') return { minW: 180, minH: 60 }
  if (node.kind === 'branch') return { minW: 170, minH: 48 }
  if (!node.expanded) return { minW: 190, minH: 48 }
  if (node.kind === 'lyric-workspace') return { minW: 480, minH: 420 }
  if (node.kind === 'weekly-branch') return { minW: 480, minH: 380 }
  if (node.kind === 'settings-branch') return { minW: 380, minH: 360 }
  if (node.kind === 'browser') return { minW: 340, minH: 260 }
  if (node.kind === 'ai') return { minW: 280, minH: 260 }
  if (node.kind === 'ai-local') return { minW: 300, minH: 300 }
  if (node.kind === 'radar') return { minW: 290, minH: 230 }
  if (node.kind === 'warmer') return { minW: 270, minH: 220 }
  return { minW: 250, minH: 160 }
}

const DEFAULT_WIDTH = (node: WorkspaceNode) => {
  if (node.kind === 'root') return node.width || 210
  if (node.kind === 'branch') return node.width || 200
  if (node.kind === 'lyric-workspace') return node.width || 880
  if (node.kind === 'weekly-branch') return node.width || 640
  if (node.kind === 'settings-branch') return node.width || 500
  if (!node.expanded) return 232
  if (node.width) return node.width
  if (node.kind === 'browser') return 520
  return 344
}

const DEFAULT_HEIGHT = (node: WorkspaceNode) => {
  if (node.kind === 'root') return node.height || 68
  if (node.kind === 'branch') return node.height || 58
  if (node.kind === 'lyric-workspace') return node.height || 520
  if (node.kind === 'weekly-branch') return node.height || 500
  if (node.kind === 'settings-branch') return node.height || 480
  if (!node.expanded) return 58
  if (node.height) return node.height
  if (node.kind === 'browser') return 420
  if (node.kind === 'ai' || node.kind === 'ai-local') return 420
  if (node.kind === 'radar') return 330
  if (node.kind === 'lyric') return 215
  if (node.kind === 'markets') return 370
  if (node.kind === 'gifts') return 390
  if (node.kind === 'warmer') return 340
  return 300
}

const COLLISION_PAD = 28

// Exact cubic-bezier(0.22, 1, 0.36, 1) ease-out for 60fps JS node+edge animation
function easeOutCubicBezier(t: number): number {
  if (t <= 0) return 0
  if (t >= 1) return 1
  const p1x = 0.22
  const p1y = 1
  const p2x = 0.36
  const p2y = 1
  const sampleX = (u: number) =>
    (((1 - 3 * p2x + 3 * p1x) * u + (3 * p2x - 6 * p1x)) * u + 3 * p1x) * u
  const sampleY = (u: number) =>
    (((1 - 3 * p2y + 3 * p1y) * u + (3 * p2y - 6 * p1y)) * u + 3 * p1y) * u
  let lo = 0
  let hi = 1
  let u = t
  for (let i = 0; i < 12; i++) {
    u = (lo + hi) * 0.5
    if (sampleX(u) < t) lo = u
    else hi = u
  }
  return sampleY(u)
}

function getBoxForCollision(
  node: WorkspaceNode,
  sizes: Record<string, NodeSize>,
  anchorId: string,
): { w: number; h: number } {
  const isSpecialBranch =
    node.kind === 'lyric-workspace' ||
    node.kind === 'weekly-branch' ||
    node.kind === 'settings-branch'
  const measured = sizes[node.id]

  if (node.id === anchorId) {
    const w = Math.max(DEFAULT_WIDTH(node), measured && node.expanded ? measured.w : 0)
    const h = Math.max(DEFAULT_HEIGHT(node), measured && node.expanded ? measured.h : 0)
    return { w, h }
  }

  if (!node.expanded && !isSpecialBranch) {
    const w = DEFAULT_WIDTH(node)
    const h =
      measured && measured.h >= 36 && measured.h <= 110 ? measured.h : DEFAULT_HEIGHT(node)
    return { w, h }
  }

  return {
    w: measured && measured.w > 120 ? measured.w : DEFAULT_WIDTH(node),
    h: measured && measured.h > 100 ? measured.h : DEFAULT_HEIGHT(node),
  }
}

function findNearestFreeSlot(
  allNodes: WorkspaceNode[],
  visibleIds: Set<string>,
  targetNode: WorkspaceNode,
  homeX: number,
  homeY: number,
  currentX: number,
  currentY: number,
  sizes: Record<string, NodeSize>,
  pad = COLLISION_PAD,
): { x: number; y: number } {
  const box = getBoxForCollision(targetNode, sizes, targetNode.id)
  const others: Array<{ x: number; y: number; w: number; h: number }> = []
  let rootCx = 625

  for (const n of allNodes) {
    if (!visibleIds.has(n.id)) continue
    const nb = getBoxForCollision(n, sizes, targetNode.id)
    if (n.kind === 'root') {
      rootCx = n.x + nb.w / 2
    }
    if (n.id === targetNode.id) continue
    others.push({ x: n.x, y: n.y, w: nb.w, h: nb.h })
  }

  const isFree = (cx: number, cy: number): boolean => {
    for (const o of others) {
      const ox = Math.min(cx + box.w + pad - o.x, o.x + o.w + pad - cx)
      const oy = Math.min(cy + box.h + pad - o.y, o.y + o.h + pad - cy)
      if (ox > 0 && oy > 0) return false
    }
    return true
  }

  // Fast path: already collision-free at current spot (zero jitter on resize/growth)
  if (isFree(currentX, currentY)) {
    return { x: Math.round(currentX), y: Math.round(currentY) }
  }
  if ((currentX !== homeX || currentY !== homeY) && isFree(homeX, homeY)) {
    return { x: Math.round(homeX), y: Math.round(homeY) }
  }

  const homeCx = homeX + box.w / 2
  const outwardSign = homeCx >= rootCx ? 1 : -1

  let best: { x: number; y: number; score: number } | null = null
  const consider = (cx: number, cy: number) => {
    const rx = Math.round(cx)
    const ry = Math.round(cy)
    if (!isFree(rx, ry)) return
    const dist = Math.hypot(rx - homeX, ry - homeY)
    const dxFromHome = rx - homeX
    const inwardPenalty =
      Math.abs(dxFromHome) > 24 && Math.sign(dxFromHome) !== outwardSign ? 48 : 0
    const score = dist + inwardPenalty
    if (!best || score < best.score) {
      best = { x: rx, y: ry, score }
    }
  }

  // 1) Exact-flush edge & corner slots around visible nodes for crisp 28px clearance
  for (const o of others) {
    consider(o.x + o.w + pad, homeY)
    consider(o.x - box.w - pad, homeY)
    consider(homeX, o.y + o.h + pad)
    consider(homeX, o.y - box.h - pad)
    consider(o.x + o.w + pad, o.y)
    consider(o.x - box.w - pad, o.y)
    consider(o.x + o.w + pad, o.y + o.h - box.h)
    consider(o.x - box.w - pad, o.y + o.h - box.h)
    consider(o.x, o.y + o.h + pad)
    consider(o.x, o.y - box.h - pad)
  }

  // 2) Concentric radial / spiral search expanding outward from (homeX, homeY)
  const radii: number[] = []
  for (let r = 28; r <= 448; r += 28) radii.push(r)
  for (let r = 496; r <= 1600; r += 48) radii.push(r)

  const angleSteps = 24
  for (const r of radii) {
    if (best && r > best.score + 64) break
    for (let k = 0; k < angleSteps; k++) {
      const a = (k / angleSteps) * Math.PI * 2
      consider(homeX + Math.cos(a) * r, homeY + Math.sin(a) * r)
    }
  }

  if (best) return { x: best.x, y: best.y }

  return {
    x: Math.round(homeX + outwardSign * (box.w + pad * 2)),
    y: Math.round(homeY),
  }
}

function getAnchors(node: WorkspaceNode, size?: NodeSize): Record<Side, { x: number; y: number; nx: number; ny: number }> {
  const w = size?.w || DEFAULT_WIDTH(node)
  const h = size?.h || DEFAULT_HEIGHT(node)
  return {
    top: { x: node.x + w / 2, y: node.y, nx: 0, ny: -1 },
    right: { x: node.x + w, y: node.y + h / 2, nx: 1, ny: 0 },
    bottom: { x: node.x + w / 2, y: node.y + h, nx: 0, ny: 1 },
    left: { x: node.x, y: node.y + h / 2, nx: -1, ny: 0 },
  }
}

function computeAutoRoutedBezier(
  src: WorkspaceNode,
  dst: WorkspaceNode,
  sizes: Record<string, NodeSize>,
): { pathD: string; midX: number; midY: number } {
  const srcA = getAnchors(src, sizes[src.id])
  const dstA = getAnchors(dst, sizes[dst.id])
  const sides: Side[] = ['top', 'right', 'bottom', 'left']

  let bestDist = Infinity
  let bestS = srcA.right
  let bestD = dstA.left

  for (const s of sides) {
    for (const d of sides) {
      const a = srcA[s]
      const b = dstA[d]
      const dist = Math.hypot(b.x - a.x, b.y - a.y)
      if (dist < bestDist) {
        bestDist = dist
        bestS = a
        bestD = b
      }
    }
  }

  const handleLen = Math.max(48, Math.min(180, bestDist * 0.42))
  const c1x = bestS.x + bestS.nx * handleLen
  const c1y = bestS.y + bestS.ny * handleLen
  const c2x = bestD.x + bestD.nx * handleLen
  const c2y = bestD.y + bestD.ny * handleLen

  const midX = 0.125 * bestS.x + 0.375 * c1x + 0.375 * c2x + 0.125 * bestD.x
  const midY = 0.125 * bestS.y + 0.375 * c1y + 0.375 * c2y + 0.125 * bestD.y

  return {
    pathD: `M ${bestS.x} ${bestS.y} C ${c1x} ${c1y}, ${c2x} ${c2y}, ${bestD.x} ${bestD.y}`,
    midX,
    midY,
  }
}

// Lazy-mount wrapper using requestAnimationFrame so opening heavy panels starts at 60fps with zero click freeze
const DeferredNodeBody: React.FC<{ immediate?: boolean; children: React.ReactNode }> = React.memo(
  ({ immediate = false, children }) => {
    const [mounted, setMounted] = useState(immediate)
    useEffect(() => {
      if (immediate) return
      let cancelled = false
      const raf = requestAnimationFrame(() => {
        if (!cancelled) setMounted(true)
      })
      return () => {
        cancelled = true
        cancelAnimationFrame(raf)
      }
    }, [immediate])

    if (!mounted) {
      return (
        <div className="flex-1 min-h-[120px] flex items-center justify-center">
          <div className="w-4 h-4 rounded-full border border-white/25 border-t-zinc-200 animate-spin" />
        </div>
      )
    }
    return <>{children}</>
  },
)

export const NodeCanvas: React.FC<NodeCanvasProps> = ({
  nodes,
  edges,
  onNodesChange,
  onEdgesChange,
  onDisconnectEdge,
  warmerState,
  onWarmerUpdate,
  mediaProgress,
  onMediaProgressUpdate,
  radarOrders,
  radarSources,
  onRadarUpdate,
  onSendOrderToAI,
  onBranchAIReply,
  onOpenLyricStudio,
  onCloseLyricWorkspace,
  lyricScenario,
  onLyricScenarioChange,
  onLyricRenderDone,
  lastLyricRender,
  onAddNodeAt,
  onNotify,
  asciiMode = 'mix',
  asciiPinned = false,
  throttled = false,
  userName = '',
  initialWeeklyReview,
  onCloseWeeklyBranch,
  onCloseSettingsBranch,
  focusRequest,
  restoreViewportRequest,
  localAiOnline = false,
  localAiModelId = '',
  localAiModelName = '',
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null)
  const [pan, setPan] = useState({ x: 265, y: 120 })
  const [zoom, setZoom] = useState(0.88)
  const panRef = useRef(pan)
  panRef.current = pan
  const zoomRef = useRef(zoom)
  zoomRef.current = zoom
  const camAnimRef = useRef<number>(0)
  const prevViewportRef = useRef<{ x: number; y: number; zoom: number } | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 })

  const [draggingId, setDraggingId] = useState<string | null>(null)
  const dragStartRef = useRef({ mouseX: 0, mouseY: 0, nodeX: 0, nodeY: 0, moved: false })

  const [resizing, setResizing] = useState<{
    id: string
    edge: ResizeEdge
    sx: number
    sy: number
    ox: number
    oy: number
    ow: number
    oh: number
  } | null>(null)
  const [nodeCtxMenu, setNodeCtxMenu] = useState<{
    nodeId: string
    screenX: number
    screenY: number
  } | null>(null)
  const [editingNodeId, setEditingNodeId] = useState<string | null>(null)
  const [editingTitle, setEditingTitle] = useState('')
  const [confirmDeleteNode, setConfirmDeleteNode] = useState<WorkspaceNode | null>(null)

  const [hoveredId, setHoveredId] = useState<string | null>(null)
  const [focusedId, setFocusedId] = useState<string | null>(null)
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null)
  const [selectedEdge, setSelectedEdge] = useState<{ id: string; source: string; target: string } | null>(null)
  const [revealEpoch, setRevealEpoch] = useState(1)
  const [revealActive, setRevealActive] = useState(true)
  const revealTimerRef = useRef<number | null>(null)

  const triggerCascadeReveal = () => {
    setRevealEpoch((e) => e + 1)
    setRevealActive(true)
    if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current)
    revealTimerRef.current = window.setTimeout(() => setRevealActive(false), 820)
  }

  useEffect(() => {
    revealTimerRef.current = window.setTimeout(() => setRevealActive(false), 820)
    return () => {
      if (revealTimerRef.current) window.clearTimeout(revealTimerRef.current)
    }
  }, [])

  const nodeDepthMap = useMemo(() => {
    const byId = new Map(nodes.map((n) => [n.id, n]))
    const depths = new Map<string, number>()
    for (const n of nodes) {
      let d = 0
      let curr: WorkspaceNode | undefined = n
      let guard = 0
      while (curr && curr.parentId && guard < 8) {
        const p = byId.get(curr.parentId)
        if (!p) break
        d += 1
        curr = p
        guard += 1
      }
      depths.set(n.id, d)
    }
    return depths
  }, [nodes])

  const [nodeSizes, setNodeSizes] = useState<Record<string, NodeSize>>({})
  const nodeElsRef = useRef<Record<string, HTMLDivElement | null>>({})

  const [connecting, setConnecting] = useState<{
    sourceId: string
    side: Side
    mouseWorldX: number
    mouseWorldY: number
  } | null>(null)

  const [ctxMenu, setCtxMenu] = useState<{ screenX: number; screenY: number; worldX: number; worldY: number } | null>(null)
  const [edgeCtxMenu, setEdgeCtxMenu] = useState<{
    screenX: number
    screenY: number
    source: string
    target: string
  } | null>(null)

  const resetInteractions = () => {
    setIsPanning(false)
    setDraggingId(null)
    setResizing(null)
    setConnecting(null)
  }

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) resetInteractions()
    }
    window.addEventListener('pointerup', resetInteractions)
    window.addEventListener('pointercancel', resetInteractions)
    window.addEventListener('blur', resetInteractions)
    document.addEventListener('visibilitychange', onVisibility)
    document.documentElement.addEventListener('mouseleave', resetInteractions)
    return () => {
      window.removeEventListener('pointerup', resetInteractions)
      window.removeEventListener('pointercancel', resetInteractions)
      window.removeEventListener('blur', resetInteractions)
      document.removeEventListener('visibilitychange', onVisibility)
      document.documentElement.removeEventListener('mouseleave', resetInteractions)
    }
  }, [])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (selectedEdge && (e.key === 'Delete' || e.key === 'Backspace')) {
        e.preventDefault()
        sound.play('wireDisconnect')
        onDisconnectEdge(selectedEdge.source, selectedEdge.target)
        setSelectedEdge(null)
        return
      }
      if (['0', '1', '2', '3', '4', '5'].includes(e.key) && !e.ctrlKey && !e.altKey && !e.metaKey && containerRef.current) {
        let target: WorkspaceNode | undefined
        if (e.key === '0') target = nodes.find((n) => n.kind === 'root')
        else if (e.key === '1') target = nodes.find((n) => n.id === 'branch-content' || n.kind === 'warmer' || n.kind === 'lyric')
        else if (e.key === '2') target = nodes.find((n) => n.id === 'branch-orders' || n.kind === 'radar')
        else if (e.key === '3') target = nodes.find((n) => n.kind === 'ai')
        else if (e.key === '4') target = nodes.find((n) => n.kind === 'markets')
        else if (e.key === '5') target = nodes.find((n) => n.kind === 'vault' || n.kind === 'browser' || n.kind === 'note')
        if (!target) return
        e.preventDefault()
        sound.play('branchOpen')
        const rect = containerRef.current.getBoundingClientRect()
        const nw = DEFAULT_WIDTH(target)
        const nh = DEFAULT_HEIGHT(target)
        const z = 0.92
        animateCameraTo(
          {
            x: Math.round(rect.width / 2 - (target.x + nw / 2) * z),
            y: Math.round(rect.height / 2 - (target.y + nh / 2) * z),
          },
          z,
          480,
        )
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedEdge, onDisconnectEdge, nodes])

  useEffect(() => {
    const ro = new ResizeObserver((entries) => {
      setNodeSizes((prev) => {
        let changed = false
        const next = { ...prev }
        for (const entry of entries) {
          const id = (entry.target as HTMLElement).dataset.nodeId
          if (!id) continue
          const w = Math.round((entry.target as HTMLElement).offsetWidth)
          const h = Math.round((entry.target as HTMLElement).offsetHeight)
          if (!prev[id] || prev[id].w !== w || prev[id].h !== h) {
            next[id] = { w, h }
            changed = true
          }
        }
        return changed ? next : prev
      })
    })
    Object.values(nodeElsRef.current).forEach((el) => {
      if (el) ro.observe(el)
    })
    return () => ro.disconnect()
  }, [nodes.length, nodes.map((n) => `${n.id}:${n.expanded}`).join(',')])

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = containerRef.current?.getBoundingClientRect()
    const sx = clientX - (rect?.left || 0)
    const sy = clientY - (rect?.top || 0)
    return {
      x: (sx - pan.x) / zoom,
      y: (sy - pan.y) / zoom,
    }
  }

  const isNodeVisible = (node: WorkspaceNode): boolean => {
    if (node.kind === 'ai-local' && !localAiOnline) return false
    let curr: WorkspaceNode | undefined = node
    while (curr && curr.parentId) {
      const parent = nodes.find((n) => n.id === curr!.parentId)
      if (!parent) break
      if (parent.collapsedChildren) return false
      curr = parent
    }
    return true
  }

  const [animCoords, setAnimCoords] = useState<Record<string, { x: number; y: number }>>({})
  const animCoordsRef = useRef<Record<string, { x: number; y: number }>>({})
  const activeGlidesRef = useRef<
    Map<
      string,
      { sx: number; sy: number; tx: number; ty: number; startTime: number; duration: number }
    >
  >(new Map())
  const nodeAnimRef = useRef<number>(0)
  const expandWatchRef = useRef<{ id: string; until: number } | null>(null)
  const prevNodeSizesRef = useRef<Record<string, NodeSize>>({})

  const startGlideLoop = () => {
    if (nodeAnimRef.current) return
    const step = (now: number) => {
      const glides = activeGlidesRef.current
      if (glides.size === 0) {
        animCoordsRef.current = {}
        setAnimCoords({})
        nodeAnimRef.current = 0
        return
      }
      const next: Record<string, { x: number; y: number }> = {}
      for (const [id, g] of Array.from(glides.entries())) {
        const p = Math.min(1, (now - g.startTime) / g.duration)
        if (p < 1) {
          const ease = easeOutCubicBezier(p)
          next[id] = {
            x: g.sx + (g.tx - g.sx) * ease,
            y: g.sy + (g.ty - g.sy) * ease,
          }
        } else {
          glides.delete(id)
        }
      }
      animCoordsRef.current = next
      setAnimCoords(next)
      if (glides.size > 0) {
        nodeAnimRef.current = requestAnimationFrame(step)
      } else {
        nodeAnimRef.current = 0
      }
    }
    nodeAnimRef.current = requestAnimationFrame(step)
  }

  const glideNodeTo = (
    id: string,
    fromX: number,
    fromY: number,
    toX: number,
    toY: number,
    duration = 380,
  ) => {
    const live = animCoordsRef.current[id]
    const sx = live ? live.x : fromX
    const sy = live ? live.y : fromY
    if (Math.abs(sx - toX) <= 0.5 && Math.abs(sy - toY) <= 0.5) {
      cancelNodeGlide(id)
      return
    }
    activeGlidesRef.current.set(id, {
      sx,
      sy,
      tx: toX,
      ty: toY,
      startTime: performance.now(),
      duration,
    })
    const seeded = { ...animCoordsRef.current, [id]: { x: sx, y: sy } }
    animCoordsRef.current = seeded
    setAnimCoords(seeded)
    startGlideLoop()
  }

  const cancelNodeGlide = (id: string) => {
    if (activeGlidesRef.current.delete(id)) {
      const next = { ...animCoordsRef.current }
      delete next[id]
      animCoordsRef.current = next
      setAnimCoords(next)
    }
  }

  useEffect(() => {
    return () => {
      if (nodeAnimRef.current) cancelAnimationFrame(nodeAnimRef.current)
    }
  }, [])

  const visibleNodes = nodes.filter(isNodeVisible).map((n) => {
    const anim = animCoords[n.id]
    return anim ? { ...n, x: anim.x, y: anim.y } : n
  })
  const visibleIds = new Set(visibleNodes.map((n) => n.id))

  const computedEdges: ComputedEdge[] = []
  const edgeKeys = new Set<string>()

  const pushEdge = (id: string, source: string, target: string, custom = false) => {
    const key = `${source}->${target}`
    if (edgeKeys.has(key) || !visibleIds.has(source) || !visibleIds.has(target)) return
    const src = visibleNodes.find((n) => n.id === source)
    const dst = visibleNodes.find((n) => n.id === target)
    if (!src || !dst) return
    edgeKeys.add(key)
    const { pathD, midX, midY } = computeAutoRoutedBezier(src, dst, nodeSizes)
    computedEdges.push({ id, source, target, custom, pathD, midX, midY })
  }

  for (const n of visibleNodes) {
    if (n.parentId) pushEdge(`tree-${n.parentId}->${n.id}`, n.parentId, n.id, false)
  }
  for (const e of edges) {
    pushEdge(e.id, e.source, e.target, true)
  }

  const animateCameraTo = (targetPan: { x: number; y: number }, targetZoom: number, duration = 520) => {
    if (camAnimRef.current) cancelAnimationFrame(camAnimRef.current)
    const startPan = { ...panRef.current }
    const startZoom = zoomRef.current
    const startTime = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - startTime) / duration)
      const ease = 1 - Math.pow(1 - p, 3)
      setPan({
        x: startPan.x + (targetPan.x - startPan.x) * ease,
        y: startPan.y + (targetPan.y - startPan.y) * ease,
      })
      setZoom(startZoom + (targetZoom - startZoom) * ease)
      if (p < 1) {
        camAnimRef.current = requestAnimationFrame(step)
      } else {
        camAnimRef.current = 0
      }
    }
    camAnimRef.current = requestAnimationFrame(step)
  }

  useEffect(() => {
    if (!focusRequest || !containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()

    if (focusRequest.nodeId === '__fit__') {
      const targetNodes = visibleNodes.length > 0 ? visibleNodes : nodes
      if (targetNodes.length === 0) return
      let minX = Infinity
      let minY = Infinity
      let maxX = -Infinity
      let maxY = -Infinity
      for (const n of targetNodes) {
        const w = nodeSizes[n.id]?.w || DEFAULT_WIDTH(n)
        const h = nodeSizes[n.id]?.h || DEFAULT_HEIGHT(n)
        if (n.x < minX) minX = n.x
        if (n.y < minY) minY = n.y
        if (n.x + w > maxX) maxX = n.x + w
        if (n.y + h > maxY) maxY = n.y + h
      }
      const graphW = Math.max(200, maxX - minX)
      const graphH = Math.max(160, maxY - minY)
      const pad = 110
      const fitZoom = Math.min(
        0.96,
        Math.max(0.45, Math.min((rect.width - pad) / graphW, (rect.height - pad) / graphH)),
      )
      const cx = (minX + maxX) / 2
      const cy = (minY + maxY) / 2
      const targetPan = {
        x: Math.round(rect.width / 2 - cx * fitZoom),
        y: Math.round(rect.height / 2 - cy * fitZoom),
      }
      animateCameraTo(targetPan, fitZoom, 560)
      return () => {
        if (camAnimRef.current) cancelAnimationFrame(camAnimRef.current)
      }
    }

    const target = nodes.find((n) => n.id === focusRequest.nodeId)
    if (!target) return

    if (!prevViewportRef.current) {
      prevViewportRef.current = { x: panRef.current.x, y: panRef.current.y, zoom: zoomRef.current }
    }

    const nw = DEFAULT_WIDTH(target)
    const nh = DEFAULT_HEIGHT(target)
    const startZoom = zoomRef.current
    const targetZoom = Math.min(1.04, Math.max(0.82, startZoom < 0.75 || startZoom > 1.15 ? 0.94 : Math.max(startZoom, 0.94)))
    const targetPan = {
      x: Math.round(rect.width / 2 - (target.x + nw / 2) * targetZoom),
      y: Math.round(rect.height / 2 - (target.y + nh / 2) * targetZoom),
    }

    animateCameraTo(targetPan, targetZoom, 520)
    return () => {
      if (camAnimRef.current) cancelAnimationFrame(camAnimRef.current)
    }
  }, [focusRequest?.ts])

  useEffect(() => {
    if (!restoreViewportRequest || !prevViewportRef.current) return
    const prev = prevViewportRef.current
    prevViewportRef.current = null
    sound.playClose()
    animateCameraTo({ x: prev.x, y: prev.y }, prev.zoom, 520)
  }, [restoreViewportRequest?.ts])

  const handleCanvasPointerDown = (e: React.PointerEvent) => {
    if (camAnimRef.current) {
      cancelAnimationFrame(camAnimRef.current)
      camAnimRef.current = 0
    }
    if (ctxMenu) setCtxMenu(null)
    if (edgeCtxMenu) setEdgeCtxMenu(null)
    setSelectedEdge(null)
    if (e.button !== 0) return
    setIsPanning(true)
    panStartRef.current = { x: e.clientX, y: e.clientY, panX: pan.x, panY: pan.y }
  }

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if ((isPanning || draggingId || resizing || connecting) && (e.buttons & 1) === 0) {
      resetInteractions()
      return
    }
    if (resizing) {
      const dx = (e.clientX - resizing.sx) / zoom
      const dy = (e.clientY - resizing.sy) / zoom
      const target = nodes.find((n) => n.id === resizing.id)
      if (!target) return
      const { minW, minH } = getMinBounds(target)
      const edge = resizing.edge

      let nextX = target.x
      let nextY = target.y
      let nextW = target.width ?? resizing.ow
      let nextH = target.height ?? resizing.oh

      if (edge.includes('e')) {
        nextW = Math.max(minW, Math.round(resizing.ow + dx))
      }
      if (edge.includes('s')) {
        nextH = Math.max(minH, Math.round(resizing.oh + dy))
      }
      if (edge.includes('w')) {
        const rawW = Math.round(resizing.ow - dx)
        nextW = Math.max(minW, rawW)
        nextX = Math.round(resizing.ox + (resizing.ow - nextW))
      }
      if (edge.includes('n')) {
        const rawH = Math.round(resizing.oh - dy)
        nextH = Math.max(minH, rawH)
        nextY = Math.round(resizing.oy + (resizing.oh - nextH))
      }

      onNodesChange(
        nodes.map((n) =>
          n.id === resizing.id
            ? {
                ...n,
                homeX: n.homeX ?? n.x,
                homeY: n.homeY ?? n.y,
                x: nextX,
                y: nextY,
                width: nextW,
                height: nextH,
              }
            : n,
        ),
      )
      return
    }
    if (connecting) {
      const w = screenToWorld(e.clientX, e.clientY)
      setConnecting({ ...connecting, mouseWorldX: w.x, mouseWorldY: w.y })
      return
    }
    if (draggingId) {
      const dx = (e.clientX - dragStartRef.current.mouseX) / zoom
      const dy = (e.clientY - dragStartRef.current.mouseY) / zoom
      if (Math.abs(dx) > 2 || Math.abs(dy) > 2) {
        if (!dragStartRef.current.moved) {
          cancelNodeGlide(draggingId)
        }
        dragStartRef.current.moved = true
      }
      if (!dragStartRef.current.moved) return
      const nextX = dragStartRef.current.nodeX + dx
      const nextY = dragStartRef.current.nodeY + dy
      onNodesChange(
        nodes.map((n) =>
          n.id === draggingId
            ? {
                ...n,
                x: nextX,
                y: nextY,
                ...(n.expanded ? {} : { homeX: nextX, homeY: nextY }),
              }
            : n,
        ),
      )
      return
    }
    if (isPanning) {
      setPan({
        x: panStartRef.current.panX + (e.clientX - panStartRef.current.x),
        y: panStartRef.current.panY + (e.clientY - panStartRef.current.y),
      })
    }
  }

  const handleCanvasPointerUp = (e: React.PointerEvent) => {
    if (resizing) {
      setResizing(null)
    }
    if (connecting) {
      const w = screenToWorld(e.clientX, e.clientY)
      const targetNode = visibleNodes.find((n) => {
        if (n.id === connecting.sourceId) return false
        const sz = nodeSizes[n.id]
        const nw = sz?.w || DEFAULT_WIDTH(n)
        const nh = sz?.h || DEFAULT_HEIGHT(n)
        return w.x >= n.x - 16 && w.x <= n.x + nw + 16 && w.y >= n.y - 16 && w.y <= n.y + nh + 16
      })
      if (targetNode) {
        const exists = edges.some(
          (ed) => ed.source === connecting.sourceId && ed.target === targetNode.id,
        )
        if (!exists) {
          sound.play('wireConnect')
          onEdgesChange([
            ...edges,
            { id: `edge-${Date.now()}`, source: connecting.sourceId, target: targetNode.id },
          ])
          onNotify(`Связано → ${targetNode.title}`)
        }
      }
      setConnecting(null)
    }
    setIsPanning(false)
    setDraggingId(null)
  }

  const handleWheel = (e: React.WheelEvent) => {
    if (camAnimRef.current) {
      cancelAnimationFrame(camAnimRef.current)
      camAnimRef.current = 0
    }
    if (!containerRef.current) return
    const rect = containerRef.current.getBoundingClientRect()
    const mouseX = e.clientX - rect.left
    const mouseY = e.clientY - rect.top
    const factor = e.deltaY < 0 ? 1.09 : 0.91
    const rawNext = Math.min(2.5, Math.max(0.04, zoom * factor))
    let nextZoom = Math.round(rawNext * 100) / 100
    if (e.deltaY < 0 && nextZoom <= zoom && zoom < 2.5) {
      nextZoom = Math.min(2.5, Math.round((zoom + 0.02) * 100) / 100)
    } else if (e.deltaY > 0 && nextZoom >= zoom && zoom > 0.04) {
      nextZoom = Math.max(0.04, Math.round((zoom - 0.02) * 100) / 100)
    }
    const scaleRatio = nextZoom / zoom
    setPan({
      x: mouseX - (mouseX - pan.x) * scaleRatio,
      y: mouseY - (mouseY - pan.y) * scaleRatio,
    })
    setZoom(nextZoom)
  }

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault()
    setEdgeCtxMenu(null)
    const w = screenToWorld(e.clientX, e.clientY)
    setCtxMenu({ screenX: e.clientX, screenY: e.clientY, worldX: w.x, worldY: w.y })
  }

  const toggleExpandNode = (id: string) => {
    if (dragStartRef.current.moved) return
    const cur = nodes.find((n) => n.id === id)
    if (!cur) return
    const willExpand = !cur.expanded
    if (willExpand) sound.playExpand()
    else sound.playClose()

    if (willExpand) {
      const homeX = cur.homeX ?? cur.x
      const homeY = cur.homeY ?? cur.y
      const expandedCandidate: WorkspaceNode = { ...cur, expanded: true, homeX, homeY }
      const slot = findNearestFreeSlot(
        nodes,
        visibleIds,
        expandedCandidate,
        homeX,
        homeY,
        homeX,
        homeY,
        nodeSizes,
        COLLISION_PAD,
      )
      expandWatchRef.current = { id, until: performance.now() + 600 }
      glideNodeTo(id, cur.x, cur.y, slot.x, slot.y, 380)
      onNodesChange(
        nodes.map((n) =>
          n.id === id ? { ...n, expanded: true, homeX, homeY, x: slot.x, y: slot.y } : n,
        ),
      )
    } else {
      if (expandWatchRef.current?.id === id) expandWatchRef.current = null
      const homeX = cur.homeX ?? cur.x
      const homeY = cur.homeY ?? cur.y
      glideNodeTo(id, cur.x, cur.y, homeX, homeY, 380)
      onNodesChange(
        nodes.map((n) =>
          n.id === id ? { ...n, expanded: false, homeX, homeY, x: homeX, y: homeY } : n,
        ),
      )
    }
  }

  // Observe nodeSizes for ~600ms after expand (and if an open card grows taller)
  // Self-relocates ONLY the growing card to the nearest free slot; all other nodes stay 100% stationary
  useEffect(() => {
    const prevSizes = prevNodeSizesRef.current
    prevNodeSizesRef.current = nodeSizes

    if (draggingId || resizing) return

    const now = performance.now()
    let anchorId: string | null = null

    if (expandWatchRef.current) {
      if (now <= expandWatchRef.current.until) {
        anchorId = expandWatchRef.current.id
      } else {
        expandWatchRef.current = null
      }
    }

    if (!anchorId) {
      for (const n of nodes) {
        if (!n.expanded) continue
        const prev = prevSizes[n.id]
        const cur = nodeSizes[n.id]
        if (prev && cur && (cur.h > prev.h + 4 || cur.w > prev.w + 4)) {
          anchorId = n.id
          break
        }
      }
    }

    if (!anchorId) return
    const anchor = nodes.find((n) => n.id === anchorId && n.expanded)
    if (!anchor || !nodeSizes[anchorId]) return

    const homeX = anchor.homeX ?? anchor.x
    const homeY = anchor.homeY ?? anchor.y
    const slot = findNearestFreeSlot(
      nodes,
      visibleIds,
      anchor,
      homeX,
      homeY,
      anchor.x,
      anchor.y,
      nodeSizes,
      COLLISION_PAD,
    )
    if (Math.abs(slot.x - anchor.x) > 0.5 || Math.abs(slot.y - anchor.y) > 0.5) {
      glideNodeTo(anchor.id, anchor.x, anchor.y, slot.x, slot.y, 380)
      onNodesChange(
        nodes.map((n) => (n.id === anchor.id ? { ...n, x: slot.x, y: slot.y } : n)),
      )
    }
  }, [nodeSizes])

  const toggleChildrenCollapse = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    sound.playClick()
    const target = nodes.find((n) => n.id === id)
    if (!target) return
    const willExpand = Boolean(target.collapsedChildren)

    if (target.kind === 'root' && willExpand) {
      // Full reveal of OBHOD SPACE: unfold root + level-1 branches simultaneously in 3 synchronized waves
      sound.playExpand()
      triggerCascadeReveal()
      onNodesChange(
        nodes.map((n) => {
          if (n.id === id) return { ...n, collapsedChildren: false }
          if (n.parentId === id && n.kind === 'branch') return { ...n, collapsedChildren: false }
          return n
        }),
      )
      return
    }

    if (willExpand) {
      triggerCascadeReveal()
    }
    onNodesChange(
      nodes.map((n) => (n.id === id ? { ...n, collapsedChildren: !n.collapsedChildren } : n)),
    )
  }

  const resetCameraManual = () => {
    sound.playClick()
    const root = nodes.find((n) => n.kind === 'root')
    if (root && containerRef.current) {
      const rect = containerRef.current.getBoundingClientRect()
      setPan({ x: Math.round(rect.width / 2 - (root.x + 105)), y: Math.round(rect.height / 2 - (root.y + 34)) })
      setZoom(1)
    }
  }

  const isNodeActive = (node: WorkspaceNode): boolean => {
    if (node.kind === 'warmer' && warmerState.running && warmerState.cdp_connected) return true
    if (node.kind === 'lyric-workspace' || node.kind === 'weekly-branch' || node.kind === 'settings-branch') return true
    if (node.kind === 'root') return (warmerState.running && warmerState.cdp_connected) || hoveredId === node.id
    return !!node.expanded
  }

  const isConnectedToRadar = (nodeId: string): boolean => {
    const radarIds = new Set(nodes.filter((n) => n.kind === 'radar').map((n) => n.id))
    return computedEdges.some(
      (e) =>
        (radarIds.has(e.source) && e.target === nodeId) ||
        (radarIds.has(e.target) && e.source === nodeId),
    )
  }

  const deleteNode = (id: string) => {
    const toRemove = new Set<string>([id])
    let added = true
    while (added) {
      added = false
      for (const n of nodes) {
        if (n.parentId && toRemove.has(n.parentId) && !toRemove.has(n.id)) {
          toRemove.add(n.id)
          added = true
        }
      }
    }
    onNodesChange(nodes.filter((n) => !toRemove.has(n.id)))
    onEdgesChange(edges.filter((e) => !toRemove.has(e.source) && !toRemove.has(e.target)))
  }

  return (
    <div
      ref={containerRef}
      onPointerDown={handleCanvasPointerDown}
      onPointerMove={handleCanvasPointerMove}
      onPointerUp={handleCanvasPointerUp}
      onWheel={handleWheel}
      onContextMenu={handleContextMenu}
      className={`relative w-full h-full overflow-hidden bg-[#09090B] select-none ${
        isPanning ? 'cursor-grabbing' : 'cursor-grab'
      }`}
      style={
        asciiMode === 'off'
          ? {
              backgroundImage: 'radial-gradient(rgba(255, 255, 255, 0.055) 1px, transparent 1px)',
              backgroundSize: `${28 * zoom}px ${28 * zoom}px`,
              backgroundPosition: `${pan.x}px ${pan.y}px`,
            }
          : undefined
      }
    >
      <AsciiCanvasBackdrop mode={asciiMode} pinned={asciiPinned} pan={pan} zoom={zoom} throttled={throttled} />
      <div
        className={`hq-canvas-world absolute z-10 top-0 left-0 origin-top-left ${
          zoom < 0.85 ? 'hq-low-zoom' : ''
        }`}
        style={{
          transform: `translate3d(${Math.round(pan.x)}px, ${Math.round(pan.y)}px, 0) scale(${Number(zoom.toFixed(2))})`,
          willChange: isPanning ? 'transform' : 'auto',
        }}
      >
        <svg className="overflow-visible absolute top-0 left-0" width="1" height="1">
          {computedEdges.map((edge) => {
            const dst = visibleNodes.find((n) => n.id === edge.target)
            const isWarmerRunningEdge =
              dst?.kind === 'warmer' && warmerState.running && warmerState.cdp_connected
            const active = (dst && isNodeActive(dst)) || edge.custom
            const isBranchHovered =
              hoveredId !== null && (hoveredId === edge.source || hoveredId === edge.target)
            const isBranchFocused =
              focusedId !== null && (focusedId === edge.source || focusedId === edge.target)
            const isHovered = hoveredEdgeId === edge.id || isBranchHovered
            const isSelected = selectedEdge?.id === edge.id || isBranchFocused

            const strokeColor = isSelected || isHovered
              ? 'rgba(255, 255, 255, 0.75)'
              : isWarmerRunningEdge
              ? 'rgba(52, 211, 153, 0.68)'
              : active
              ? 'rgba(255, 255, 255, 0.42)'
              : 'rgba(255, 255, 255, 0.34)'

            const glowStroke = isSelected || isHovered
              ? 'rgba(235, 240, 255, 0.22)'
              : isWarmerRunningEdge
              ? 'rgba(52, 211, 153, 0.22)'
              : 'rgba(228, 232, 245, 0.10)'

            const mainWidth = isSelected || isHovered || isWarmerRunningEdge ? 2.0 : active ? 1.75 : 1.6
            const dstDepth = nodeDepthMap.get(edge.target) ?? 1
            // Wave 1 (0–250ms): Root -> Level 1 | Wave 3 (420–620ms): Level 1 -> Level 2+
            const edgeAnim = revealActive
              ? dstDepth <= 1
                ? 'hq-draw-edge 250ms cubic-bezier(0.22, 1, 0.36, 1) 0ms both'
                : 'hq-draw-edge 200ms cubic-bezier(0.22, 1, 0.36, 1) 420ms both'
              : undefined

            return (
              <g
                key={`${edge.id}-${revealEpoch}`}
                onMouseEnter={() => setHoveredEdgeId(edge.id)}
                onMouseLeave={() => setHoveredEdgeId((prev) => (prev === edge.id ? null : prev))}
                onPointerDown={(e) => {
                  e.stopPropagation()
                  if (e.button === 0) {
                    setSelectedEdge({ id: edge.id, source: edge.source, target: edge.target })
                  }
                }}
                onContextMenu={(e) => {
                  e.preventDefault()
                  e.stopPropagation()
                  setCtxMenu(null)
                  setEdgeCtxMenu({
                    screenX: e.clientX,
                    screenY: e.clientY,
                    source: edge.source,
                    target: edge.target,
                  })
                }}
              >
                <path
                  d={edge.pathD}
                  fill="none"
                  stroke="transparent"
                  strokeWidth={14}
                  className="cursor-pointer pointer-events-auto"
                />
                {/* Subtle clean light/glass under-glow halo */}
                <path
                  pathLength={1}
                  strokeDasharray="1"
                  style={edgeAnim ? { animation: edgeAnim } : undefined}
                  d={edge.pathD}
                  fill="none"
                  stroke={glowStroke}
                  strokeWidth={isSelected || isHovered ? 5.2 : 3.8}
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
                <path
                  pathLength={1}
                  strokeDasharray="1"
                  style={edgeAnim ? { animation: edgeAnim } : undefined}
                  d={edge.pathD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={mainWidth}
                  strokeLinecap="round"
                  className="pointer-events-none"
                />
                {!isSelected && !throttled && (
                  <circle
                    r="2.1"
                    fill={
                      isWarmerRunningEdge
                        ? 'rgba(52, 211, 153, 0.95)'
                        : active || isHovered
                        ? 'rgba(255, 255, 255, 0.92)'
                        : 'rgba(255, 255, 255, 0.65)'
                    }
                    style={
                      revealActive
                        ? {
                            animation:
                              dstDepth <= 1
                                ? 'hq-dot-fade 320ms ease-out 220ms both'
                                : 'hq-dot-fade 320ms ease-out 600ms both',
                          }
                        : undefined
                    }
                    className="pointer-events-none"
                  >
                    <animateMotion dur="2.6s" repeatCount="indefinite" path={edge.pathD} />
                  </circle>
                )}
                {(isHovered || isSelected) && (
                  <g
                    transform={`translate(${edge.midX}, ${edge.midY})`}
                    className="cursor-pointer pointer-events-auto"
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      sound.play('wireDisconnect')
                      onDisconnectEdge(edge.source, edge.target)
                      setSelectedEdge(null)
                      setHoveredEdgeId(null)
                    }}
                  >
                    <circle r="9" fill="#111114" stroke="rgba(255,255,255,0.35)" strokeWidth="1" />
                    <path
                      d="M -3 -3 L 3 3 M 3 -3 L -3 3"
                      stroke="#FAFAFA"
                      strokeWidth="1.3"
                      strokeLinecap="round"
                    />
                  </g>
                )}
              </g>
            )
          })}

          {connecting && (() => {
            const src = visibleNodes.find((n) => n.id === connecting.sourceId)
            if (!src) return null
            const a = getAnchors(src, nodeSizes[src.id])[connecting.side]
            const dx = connecting.mouseWorldX - a.x
            const dy = connecting.mouseWorldY - a.y
            const len = Math.max(40, Math.hypot(dx, dy) * 0.4)
            const d = `M ${a.x} ${a.y} C ${a.x + a.nx * len} ${a.y + a.ny * len}, ${connecting.mouseWorldX} ${connecting.mouseWorldY}, ${connecting.mouseWorldX} ${connecting.mouseWorldY}`
            return (
              <path
                d={d}
                fill="none"
                stroke="rgba(255, 255, 255, 0.48)"
                strokeWidth={1.2}
                strokeDasharray="4 4"
                className="pointer-events-none"
              />
            )
          })()}
        </svg>

        {visibleNodes.map((node) => {
          const hasChildren = nodes.some((n) => n.parentId === node.id)
          const active = isNodeActive(node)
          const isRoot = node.kind === 'root'
          const isBranch = node.kind === 'branch'
          const isLyricWorkspace = node.kind === 'lyric-workspace'
          const isSpecialBranch =
            isLyricWorkspace || node.kind === 'weekly-branch' || node.kind === 'settings-branch'
          const isWarmerActive =
            node.kind === 'warmer' && warmerState.running && warmerState.cdp_connected
          const cardWidth = DEFAULT_WIDTH(node)
          const cardHeight = isSpecialBranch ? DEFAULT_HEIGHT(node) : undefined
          const cardBorderRadius = node.expanded || isSpecialBranch ? 12 : 16
          const showAscii = (isRoot || hoveredId === node.id) && !throttled
          const depth = nodeDepthMap.get(node.id) ?? 0
          const measuredSz = nodeSizes[node.id]
          const traceW = Math.max(40, measuredSz?.w || cardWidth)
          const traceH = Math.max(40, measuredSz?.h || (cardHeight ?? DEFAULT_HEIGHT(node)))

          // Simultaneous wave timings by depth (Wave 2: 220-450ms for Level 1 | Wave 3: 500-700ms for Level 2+)
          const borderAnim =
            revealActive && !isRoot
              ? depth <= 1
                ? 'hq-draw-border 230ms cubic-bezier(0.22, 1, 0.36, 1) 220ms both'
                : 'hq-draw-border 200ms cubic-bezier(0.22, 1, 0.36, 1) 500ms both'
              : undefined
          const shellAnim =
            revealActive && !isRoot
              ? depth <= 1
                ? 'hq-node-shell-in 170ms cubic-bezier(0.22, 1, 0.36, 1) 280ms both'
                : 'hq-node-shell-in 160ms cubic-bezier(0.22, 1, 0.36, 1) 545ms both'
              : undefined
          const contentAnim =
            revealActive && !isRoot
              ? depth <= 1
                ? 'hq-node-content-in 170ms cubic-bezier(0.22, 1, 0.36, 1) 285ms both'
                : 'hq-node-content-in 160ms cubic-bezier(0.22, 1, 0.36, 1) 550ms both'
              : undefined

          const nodeZIndex =
            draggingId === node.id || resizing?.id === node.id
              ? 40
              : focusedId === node.id
              ? 30
              : hoveredId === node.id
              ? 20
              : active
              ? 10
              : 1

          return (
            <div
              key={node.id}
              data-node-id={node.id}
              data-snow-surface
              data-world-x={node.x}
              data-world-y={node.y}
              ref={(el) => {
                nodeElsRef.current[node.id] = el
              }}
              style={{
                left: 0,
                top: 0,
                transform: `translate3d(${Math.round(node.x)}px, ${Math.round(node.y)}px, 0)`,
                width: cardWidth,
                height: cardHeight,
                borderRadius: cardBorderRadius,
                zIndex: nodeZIndex,
                willChange: draggingId === node.id || revealActive ? 'transform, opacity' : 'auto',
                ...(shellAnim ? { animation: shellAnim } : {}),
                ...(isWarmerActive
                  ? {
                      borderColor: 'rgba(16, 185, 129, 0.55)',
                      boxShadow: '0 0 28px rgba(16, 185, 129, 0.14)',
                    }
                  : {}),
              }}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
              onContextMenu={(e) => {
                if (isRoot) return
                e.preventDefault()
                e.stopPropagation()
                setCtxMenu(null)
                setEdgeCtxMenu(null)
                setNodeCtxMenu({ nodeId: node.id, screenX: e.clientX, screenY: e.clientY })
              }}
              onPointerDown={(e) => {
                e.stopPropagation()
                setNodeCtxMenu(null)
                setFocusedId(node.id)
                if (e.button !== 0) return
                setDraggingId(node.id)
                dragStartRef.current = {
                  mouseX: e.clientX,
                  mouseY: e.clientY,
                  nodeX: node.x,
                  nodeY: node.y,
                  moved: false,
                }
              }}
              className={`group/node absolute rounded-xl border flex flex-col ${
                node.kind === 'ai-local'
                  ? 'bg-[#111114] border-emerald-400/25'
                  : node.kind === 'radar'
                  ? 'bg-[#111114] border-white/[0.16]'
                  : isWarmerActive
                  ? 'bg-[#111114] border-emerald-500/55'
                  : active
                  ? 'bg-[#111114] border-white/[0.16]'
                  : 'bg-[#111114] border-white/[0.08] hover:border-white/[0.14]'
              }`}
            >
              {/* SVG Perimeter Border Trace Overlay (Wave 2 & Wave 3 — non-blocking, pointer-events-none) */}
              {borderAnim && (
                <svg
                  key={`border-${node.id}-${revealEpoch}`}
                  width={traceW}
                  height={traceH}
                  viewBox={`0 0 ${traceW} ${traceH}`}
                  className="pointer-events-none absolute inset-0 w-full h-full overflow-visible z-30"
                >
                  <rect
                    x={0.75}
                    y={0.75}
                    width={Math.max(4, traceW - 1.5)}
                    height={Math.max(4, traceH - 1.5)}
                    rx={cardBorderRadius}
                    ry={cardBorderRadius}
                    fill="none"
                    stroke="rgba(255, 255, 255, 0.72)"
                    strokeWidth={1.6}
                    pathLength={1}
                    strokeDasharray="1"
                    style={{ animation: borderAnim }}
                  />
                </svg>
              )}

              {/* 4-Side Connection Handles */}
              {(
                [
                  ['top', '-top-1.5 left-1/2 -translate-x-1/2'],
                  ['right', 'top-1/2 -right-1.5 -translate-y-1/2'],
                  ['bottom', '-bottom-1.5 left-1/2 -translate-x-1/2'],
                  ['left', 'top-1/2 -left-1.5 -translate-y-1/2'],
                ] as const
              ).map(([side, posClass]) => (
                <div
                  key={side}
                  title="Протянуть связь"
                  onPointerDown={(e) => {
                    e.stopPropagation()
                    const w = screenToWorld(e.clientX, e.clientY)
                    setConnecting({
                      sourceId: node.id,
                      side,
                      mouseWorldX: w.x,
                      mouseWorldY: w.y,
                    })
                  }}
                  className={`absolute ${posClass} w-3 h-3 rounded-full bg-[#18181B] border border-white/30 opacity-0 group-hover/node:opacity-100 hover:bg-zinc-100 cursor-crosshair z-20`}
                />
              ))}

              {/* Inner animated content wrapper (GPU-only transform + opacity, synchronized with Wave 2/3) */}
              <div
                key={`content-${node.id}-${revealEpoch}`}
                style={contentAnim ? { animation: contentAnim, willChange: 'transform, opacity' } : undefined}
                className="flex flex-col flex-1 min-h-0"
              >
              {/* Node Header */}
              <div
                onClick={(e) => {
                  if (dragStartRef.current.moved) return
                  if (isRoot && hasChildren) {
                    toggleChildrenCollapse(e, node.id)
                  } else if (!isRoot && !isBranch && !isSpecialBranch) {
                    toggleExpandNode(node.id)
                  }
                }}
                className={`relative overflow-hidden flex items-center justify-between gap-2 px-3.5 shrink-0 ${
                  isRoot ? 'py-4 cursor-pointer' : 'py-2.5 cursor-pointer'
                } rounded-t-xl`}
              >
                {showAscii && (
                  <AsciiEdgeEffect active={active} intensity={isRoot ? 0.28 : 0.16} />
                )}

                <div className="relative z-10 flex items-center gap-2.5 min-w-0">
                  <div className="shrink-0">{NODE_ICONS[node.kind]}</div>
                  <div className="min-w-0">
                    {editingNodeId === node.id ? (
                      <input
                        autoFocus
                        value={editingTitle}
                        onChange={(e) => setEditingTitle(e.target.value)}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onBlur={() => {
                          const clean = editingTitle.trim()
                          if (clean) {
                            onNodesChange(nodes.map((n) => (n.id === node.id ? { ...n, title: clean } : n)))
                          }
                          setEditingNodeId(null)
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            const clean = editingTitle.trim()
                            if (clean) {
                              onNodesChange(nodes.map((n) => (n.id === node.id ? { ...n, title: clean } : n)))
                            }
                            setEditingNodeId(null)
                          } else if (e.key === 'Escape') {
                            setEditingNodeId(null)
                          }
                        }}
                        className="bg-[#09090B] border border-white/25 rounded px-1.5 py-0.5 text-xs text-white focus:outline-none w-36"
                      />
                    ) : (
                      <div
                        className={`font-medium tracking-tight truncate ${
                          isRoot ? 'text-sm font-semibold text-white' : 'text-xs text-zinc-100'
                        }`}
                      >
                        {node.title}
                      </div>
                    )}
                    {(node.subtitle || isRoot) && (
                      <div className="font-mono-num text-[10px] text-zinc-500 truncate">
                        {isRoot ? 'by OBHOD STUDIO' : node.subtitle}
                      </div>
                    )}
                  </div>
                </div>

                <div className="relative z-10 flex items-center gap-1.5 shrink-0">
                  {isWarmerActive && (
                    <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 font-mono-num text-[9px] text-emerald-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      ACTIVE
                    </span>
                  )}
                  {node.kind === 'ai-local' && (
                    <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/35 font-mono-num text-[9px] text-emerald-300">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                      ONLINE
                    </span>
                  )}
                  {node.kind === 'radar' && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-white/[0.07] border border-white/[0.14] font-mono-num text-[9px] text-zinc-200 tracking-wide">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-400/80" />
                      {(node.countryFilter || 'KZ').toUpperCase()}
                    </span>
                  )}
                  {hasChildren && (
                    <button
                      type="button"
                      onClick={(e) => toggleChildrenCollapse(e, node.id)}
                      title={node.collapsedChildren ? 'Развернуть ветку' : 'Свернуть ветку'}
                      className="p-1 rounded hover:bg-white/[0.06] text-zinc-500 hover:text-zinc-200"
                    >
                      {node.collapsedChildren ? (
                        <ChevronRight className="w-3.5 h-3.5" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5" />
                      )}
                    </button>
                  )}
                </div>
              </div>

              {/* GPU-accelerated Node Body (transform + opacity only, zero height layout thrash + rAF lazy mount) */}
              <AnimatePresence initial={false}>
                {(node.expanded || isSpecialBranch) && !isRoot && !isBranch && (
                  <motion.div
                    key="node-body"
                    initial={isSpecialBranch ? false : { opacity: 0, y: -6, scale: 0.985 }}
                    animate={{
                      opacity: 1,
                      y: 0,
                      scale: 1,
                      transition: { duration: 0.22, ease: [0.22, 1, 0.36, 1] },
                    }}
                    exit={{
                      opacity: 0,
                      y: -4,
                      scale: 0.985,
                      transition: { duration: 0.15, ease: 'easeOut' },
                    }}
                    onWheel={(e) => e.stopPropagation()}
                    style={{
                      willChange: 'transform, opacity',
                      ...(!isSpecialBranch && node.height
                        ? { height: Math.max(120, node.height - 58) }
                        : {}),
                    }}
                    className={`border-t border-white/[0.07] p-3 flex-1 min-h-0 overflow-y-auto flex flex-col ${
                      isSpecialBranch ? '' : ''
                    }`}
                  >
                    <DeferredNodeBody
                      immediate={
                        node.kind === 'note' ||
                        node.kind === 'project' ||
                        node.kind === 'vault' ||
                        node.kind === 'uptime'
                      }
                    >
                      {node.kind === 'radar' && (
                        <RadarNodeCard
                          countryFilter={node.countryFilter || 'KZ'}
                          orders={radarOrders}
                          sources={radarSources}
                          onOrdersUpdate={onRadarUpdate}
                          onSendOrderToAI={onSendOrderToAI}
                        />
                      )}
                      {node.kind === 'warmer' && (
                        <WarmerNodeCard state={warmerState} onUpdate={onWarmerUpdate} />
                      )}
                      {node.kind === 'lyric' && (
                        <LyricStudioNodeCard
                          node={node}
                          lastRenderName={lastLyricRender}
                          onOpenStudio={onOpenLyricStudio}
                          onDelete={deleteNode}
                        />
                      )}
                      {node.kind === 'lyric-workspace' && (
                        <LyricWorkspaceNodeCard
                          node={node}
                          scenario={lyricScenario}
                          onScenarioChange={onLyricScenarioChange}
                          onCloseBranch={onCloseLyricWorkspace}
                          onRenderDone={onLyricRenderDone}
                          onNotify={onNotify}
                        />
                      )}
                      {node.kind === 'weekly-branch' && (
                        <WeeklyBranchNodeCard
                          node={node}
                          userName={userName}
                          initialReview={initialWeeklyReview}
                          onClose={(id) => onCloseWeeklyBranch?.(id)}
                        />
                      )}
                      {node.kind === 'settings-branch' && (
                        <SettingsBranchNodeCard
                          node={node}
                          onClose={(id) => onCloseSettingsBranch?.(id)}
                          onSavedToast={onNotify}
                        />
                      )}
                      {node.kind === 'ai' && (
                        <AIWorkspaceNodeCard
                          node={node}
                          linkedRadarOrder={isConnectedToRadar(node.id) ? radarOrders[0] || null : null}
                          onChange={(updated) =>
                            onNodesChange(nodes.map((n) => (n.id === updated.id ? updated : n)))
                          }
                          onBranchReply={onBranchAIReply}
                          onDelete={deleteNode}
                        />
                      )}
                      {node.kind === 'ai-local' && (
                        <LocalAINodeCard
                          node={node}
                          modelId={localAiModelId}
                          modelName={localAiModelName}
                          onChange={(updated) =>
                            onNodesChange(nodes.map((n) => (n.id === updated.id ? updated : n)))
                          }
                        />
                      )}
                      {node.kind === 'markets' && (
                        <MarketsNodeCard node={node} onDelete={deleteNode} />
                      )}
                      {node.kind === 'gifts' && (
                        <GiftsNodeCard node={node} onDelete={deleteNode} />
                      )}
                      {node.kind === 'media' && (
                        <MediaNodeCard
                          node={node}
                          progress={mediaProgress}
                          onProgressUpdate={onMediaProgressUpdate}
                          onDelete={deleteNode}
                        />
                      )}
                      {node.kind === 'vault' && (
                        <VaultNodeCard node={node} onDelete={deleteNode} onCopied={onNotify} />
                      )}
                      {node.kind === 'launcher' && (
                        <LauncherNodeCard
                          node={node}
                          onChange={(updated) =>
                            onNodesChange(nodes.map((n) => (n.id === updated.id ? updated : n)))
                          }
                          onDelete={deleteNode}
                        />
                      )}
                      {node.kind === 'focus' && (
                        <FocusAmbientNodeCard node={node} onDelete={deleteNode} />
                      )}
                      {node.kind === 'uptime' && (
                        <UptimeNodeCard
                          node={node}
                          onChange={(updated) =>
                            onNodesChange(nodes.map((n) => (n.id === updated.id ? updated : n)))
                          }
                          onDelete={deleteNode}
                        />
                      )}
                      {node.kind === 'browser' && (
                        <DarkBrowserNodeCard
                          node={node}
                          onChange={(updated) =>
                            onNodesChange(nodes.map((n) => (n.id === updated.id ? updated : n)))
                          }
                          onDelete={deleteNode}
                        />
                      )}
                      {(node.kind === 'project' || node.kind === 'note') && (
                        <CustomNodeCard
                          node={node}
                          onChange={(updated) =>
                            onNodesChange(nodes.map((n) => (n.id === updated.id ? updated : n)))
                          }
                          onDelete={deleteNode}
                        />
                      )}
                    </DeferredNodeBody>
                  </motion.div>
                )}
              </AnimatePresence>
              </div>

              {/* 8-Way Interactive Resize Handles (4 Edges 8px + 4 Corners 12x12px) */}
              {!isRoot && !isBranch && (
                <>
                  {(
                    [
                      ['e', 'top-2 bottom-2 -right-1 w-2 cursor-ew-resize'],
                      ['w', 'top-2 bottom-2 -left-1 w-2 cursor-ew-resize'],
                      ...(node.expanded || isSpecialBranch
                        ? ([
                            ['s', 'left-2 right-2 -bottom-1 h-2 cursor-ns-resize'],
                            ['n', 'left-2 right-2 -top-1 h-2 cursor-ns-resize'],
                            ['nw', '-left-1 -top-1 w-3 h-3 cursor-nwse-resize'],
                            ['ne', '-right-1 -top-1 w-3 h-3 cursor-nesw-resize'],
                            ['sw', '-left-1 -bottom-1 w-3 h-3 cursor-nesw-resize'],
                            ['se', '-right-1 -bottom-1 w-3 h-3 cursor-nwse-resize'],
                          ] as const)
                        : []),
                    ] as const
                  ).map(([edgeKey, cls]) => (
                    <div
                      key={edgeKey}
                      onPointerDown={(e) => {
                        e.stopPropagation()
                        setFocusedId(node.id)
                        if (e.button !== 0) return
                        cancelNodeGlide(node.id)
                        const sz = nodeSizes[node.id]
                        setResizing({
                          id: node.id,
                          edge: edgeKey,
                          sx: e.clientX,
                          sy: e.clientY,
                          ox: node.x,
                          oy: node.y,
                          ow: sz?.w || DEFAULT_WIDTH(node),
                          oh: sz?.h || DEFAULT_HEIGHT(node),
                        })
                      }}
                      className={`absolute z-30 ${cls}`}
                    />
                  ))}
                </>
              )}
            </div>
          )
        })}
      </div>

      {/* Return Compass Pill when zoomed far out (<22%) or HQ WORK is offscreen */}
      {(() => {
        const rootNode = nodes.find((n) => n.kind === 'root')
        if (!rootNode) return null
        const vw = containerRef.current?.clientWidth || window.innerWidth
        const vh = containerRef.current?.clientHeight || window.innerHeight
        const rcx = pan.x + (rootNode.x + 105) * zoom
        const rcy = pan.y + (rootNode.y + 34) * zoom
        const offscreen = rcx < -40 || rcx > vw + 40 || rcy < -40 || rcy > vh + 40
        if (zoom >= 0.22 && !offscreen) return null
        const angleDeg = (Math.atan2(rcy - vh / 2, rcx - vw / 2) * 180) / Math.PI + 90
        return (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed bottom-5 left-1/2 -translate-x-1/2 z-40 rounded-full bg-[#111114]/92 border border-white/[0.14] px-3.5 py-1.5 shadow-2xl flex items-center gap-2.5 text-xs"
          >
            <Compass
              className="w-4 h-4 text-zinc-200 transition-transform duration-150"
              style={{ transform: `rotate(${Math.round(angleDeg)}deg)` }}
            />
            <button
              type="button"
              onClick={() => {
                sound.play('branchOpen')
                animateCameraTo(
                  {
                    x: Math.round(vw / 2 - (rootNode.x + 105) * 0.88),
                    y: Math.round(vh / 2 - (rootNode.y + 34) * 0.88),
                  },
                  0.88,
                  520,
                )
              }}
              className="text-zinc-100 hover:text-white font-medium"
            >
              Вернуться к паутине
            </button>
          </div>
        )
      })()}

      {/* Node Right-Click Context Menu (Rename / Delete) */}
      {nodeCtxMenu && (() => {
        const target = nodes.find((n) => n.id === nodeCtxMenu.nodeId)
        if (!target) return null
        return (
          <div
            style={{ left: nodeCtxMenu.screenX, top: nodeCtxMenu.screenY }}
            onPointerDown={(e) => e.stopPropagation()}
            className="fixed z-50 w-44 rounded-xl bg-[#111114]/95 border border-white/[0.12] p-1 shadow-2xl"
          >
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setEditingNodeId(target.id)
                setEditingTitle(target.title)
                setNodeCtxMenu(null)
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-[#18181B] flex items-center gap-2"
            >
              <Pencil className="w-3.5 h-3.5" />
              Переименовать
            </button>
            <button
              type="button"
              onClick={() => {
                sound.playClick()
                setConfirmDeleteNode(target)
                setNodeCtxMenu(null)
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-rose-400 hover:bg-rose-500/15 flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Удалить
            </button>
          </div>
        )
      })()}

      {/* Delete Confirmation Modal */}
      {confirmDeleteNode && (
        <div
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => setConfirmDeleteNode(null)}
          className="fixed inset-0 z-50 bg-black/65 flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-2xl bg-[#111114] border border-white/[0.12] p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="text-sm font-semibold text-zinc-100">Подтверждение удаления</div>
              <button
                type="button"
                onClick={() => setConfirmDeleteNode(null)}
                className="text-zinc-500 hover:text-zinc-200"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-zinc-400 leading-relaxed">
              Удалить узел «{confirmDeleteNode.title}» и его дочерние ветки?
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setConfirmDeleteNode(null)}
                className="h-8 px-3 rounded-lg bg-[#18181B] border border-white/10 text-xs text-zinc-300 hover:text-white"
              >
                Отмена
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.play('wireDisconnect')
                  deleteNode(confirmDeleteNode.id)
                  setConfirmDeleteNode(null)
                }}
                className="h-8 px-3.5 rounded-lg bg-rose-500/90 hover:bg-rose-500 text-white text-xs font-medium"
              >
                Удалить
              </button>
            </div>
          </div>
        </div>
      )}

      {edgeCtxMenu && (
        <div
          style={{ left: edgeCtxMenu.screenX, top: edgeCtxMenu.screenY }}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-40 rounded-xl bg-[#111114]/95 backdrop-blur-xl border border-white/[0.12] p-1 shadow-2xl"
        >
          <button
            type="button"
            onClick={() => {
              sound.playClick()
              onDisconnectEdge(edgeCtxMenu.source, edgeCtxMenu.target)
              setEdgeCtxMenu(null)
            }}
            className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-rose-400 hover:bg-[#18181B] flex items-center gap-2"
          >
            <Unlink className="w-3.5 h-3.5" />
            Разъединить
          </button>
        </div>
      )}

      {ctxMenu && (
        <div
          style={{ left: ctxMenu.screenX, top: ctxMenu.screenY }}
          onPointerDown={(e) => e.stopPropagation()}
          className="fixed z-50 w-56 rounded-xl bg-[#111114]/95 backdrop-blur-xl border border-white/[0.12] p-1.5 shadow-2xl"
        >
          <div className="px-2.5 py-1 font-mono-num text-[9.5px] uppercase text-zinc-500">
            Создать узел здесь
          </div>
          {(
            [
              ['lyric', 'TikTok Studio (Lyrics · AI Carousels)'],
              ['ai', 'AI Workspace (Без ключей)'],
              ['warmer', 'TikTok Warmer Pro'],
              ['media', 'Media Downloader'],
              ['markets', 'Markets & Converter'],
              ['gifts', 'TG NFT Подарки'],
              ['vault', 'Буфер и Сниппеты'],
              ['browser', 'Тёмный браузер'],
              ['launcher', 'Workspace Launcher'],
              ['focus', 'Focus & Ambient'],
              ['uptime', 'Uptime Monitor'],
              ['note', 'Заметка / Чеклист'],
            ] as [NodeKind, string][]
          ).map(([kind, label]) => (
            <button
              key={kind}
              type="button"
              onClick={() => {
                sound.playExpand()
                onAddNodeAt(kind, ctxMenu.worldX, ctxMenu.worldY)
                setCtxMenu(null)
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-[#18181B] hover:text-white flex items-center gap-2"
            >
              {NODE_ICONS[kind]}
              {label}
            </button>
          ))}
          <div className="my-1 border-t border-white/[0.08]" />
          {(
            [
              ['KZ', 'Заказы • Казахстан', 'KZ · Онлайн'],
              ['RU', 'Заказы • Россия', 'RU · Онлайн'],
              ['BY', 'Заказы • Беларусь', 'BY · Онлайн'],
              ['GLOBAL', 'Заказы • Зарубеж', 'Global · US / EU Remote'],
            ] as const
          ).map(([region, label, subtitle]) => (
            <button
              key={region}
              type="button"
              onClick={() => {
                sound.playExpand()
                const parentId = nodes.some((n) => n.id === 'branch-orders') ? 'branch-orders' : 'root'
                const newNode: WorkspaceNode = {
                  id: `radar-${region.toLowerCase()}-${Date.now()}`,
                  parentId,
                  kind: 'radar',
                  title: label,
                  subtitle,
                  x: Math.round(ctxMenu.worldX),
                  y: Math.round(ctxMenu.worldY),
                  width: 340,
                  height: 360,
                  expanded: true,
                  countryFilter: region,
                }
                onNodesChange([...nodes, newNode])
                setCtxMenu(null)
              }}
              className="w-full text-left px-2.5 py-1.5 rounded-lg text-xs text-zinc-300 hover:bg-[#18181B] hover:text-white flex items-center gap-2"
            >
              {NODE_ICONS.radar}
              <span className="truncate">{label}</span>
            </button>
          ))}
        </div>
      )}

      {/* Semi-transparent Graphite MiniMap + Zoom Controls */}
      <div
        className="absolute bottom-4 right-4 flex flex-col items-end gap-2 z-20"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <div
          onClick={(e) => {
            if (!containerRef.current) return
            const rect = e.currentTarget.getBoundingClientRect()
            const minX = -450
            const minY = -250
            const spanW = 1900
            const spanH = 1200
            const wx = minX + ((e.clientX - rect.left) / rect.width) * spanW
            const wy = minY + ((e.clientY - rect.top) / rect.height) * spanH
            const vw = containerRef.current.clientWidth
            const vh = containerRef.current.clientHeight
            animateCameraTo({ x: Math.round(vw / 2 - wx * zoom), y: Math.round(vh / 2 - wy * zoom) }, zoom, 320)
          }}
          title="Мини-карта паутины (клик для перелёта · 0-5 хоткеи)"
          className="w-40 h-24 rounded-xl bg-[#111114]/75 border border-white/[0.1] overflow-hidden cursor-pointer shadow-lg relative"
        >
          <svg viewBox="-450 -250 1900 1200" className="w-full h-full">
            {visibleNodes.map((n) => (
              <rect
                key={n.id}
                x={n.x}
                y={n.y}
                width={DEFAULT_WIDTH(n)}
                height={Math.max(46, DEFAULT_HEIGHT(n))}
                rx={12}
                fill={n.kind === 'root' ? 'rgba(244,244,245,0.8)' : 'rgba(161,161,170,0.35)'}
              />
            ))}
            {(() => {
              const vw = containerRef.current?.clientWidth || 1440
              const vh = containerRef.current?.clientHeight || 900
              return (
                <rect
                  x={-pan.x / zoom}
                  y={-pan.y / zoom}
                  width={vw / zoom}
                  height={vh / zoom}
                  fill="none"
                  stroke="rgba(255,255,255,0.45)"
                  strokeWidth={18}
                />
              )
            })()}
          </svg>
        </div>

        <button
          type="button"
          onClick={resetCameraManual}
          title="Центрировать полотно вручную (Клавиша 0)"
          className="h-8 px-2.5 rounded-lg bg-[#111114]/90 hover:bg-[#18181B] border border-white/10 text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1.5"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          <span className="font-mono-num">{Math.round(zoom * 100)}%</span>
        </button>
      </div>
    </div>
  )
}
