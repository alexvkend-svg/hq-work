import React, { useEffect, useRef, useState } from 'react'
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

function resolveNodeCollisions(
  allNodes: WorkspaceNode[],
  visibleIds: Set<string>,
  anchorId: string,
  sizes: Record<string, NodeSize>,
  pad = COLLISION_PAD,
): WorkspaceNode[] {
  const result = allNodes.map((n) => ({ ...n }))
  const anchor = result.find((n) => n.id === anchorId)
  if (!anchor) return result

  const movable = result.filter((n) => visibleIds.has(n.id))
  const boxMap = new Map<string, { w: number; h: number }>()
  for (const n of movable) {
    boxMap.set(n.id, getBoxForCollision(n, sizes, anchorId))
  }

  const anchorBox = boxMap.get(anchorId)!
  const anchorLeft = anchor.x
  const anchorRight = anchor.x + anchorBox.w
  const anchorCx = anchor.x + anchorBox.w / 2
  const anchorHeaderCy = anchor.y + Math.min(anchorBox.h, 58) / 2

  // Phase 1: Identify same-column nodes and cascade strictly vertically (ZERO horizontal drift!)
  const sameColumnIds = new Set<string>([anchorId])
  const sameColumnOthers: WorkspaceNode[] = []
  for (const n of movable) {
    if (n.id === anchorId || n.kind === 'root') continue
    const nb = boxMap.get(n.id)!
    const horizAligned = Math.abs(n.x - anchor.x) < 120
    const sameBranchAndOverlappingX =
      Boolean(anchor.parentId && anchor.parentId !== 'root' && n.parentId === anchor.parentId) &&
      n.x < anchorRight + pad &&
      n.x + nb.w > anchorLeft - pad
    if (horizAligned || sameBranchAndOverlappingX) {
      sameColumnIds.add(n.id)
      sameColumnOthers.push(n)
    }
  }

  // Split by header vertical order relative to anchor (anchor expands downward from anchor.y)
  const above: WorkspaceNode[] = []
  const below: WorkspaceNode[] = []
  for (const n of sameColumnOthers) {
    const nb = boxMap.get(n.id)!
    const nCy = n.y + nb.h / 2
    if (n.y < anchor.y || (n.y === anchor.y && nCy < anchorHeaderCy)) {
      above.push(n)
    } else {
      below.push(n)
    }
  }

  // Sort above bottom-to-top (closest to anchor first), below top-to-bottom (closest to anchor first)
  above.sort((a, b) => b.y - a.y)
  below.sort((a, b) => a.y - b.y)

  const enforceColumnCascade = () => {
    let ceilingY = anchor.y - pad
    for (const n of above) {
      const nb = boxMap.get(n.id)!
      if (n.y + nb.h > ceilingY) {
        n.y = Math.round(ceilingY - nb.h)
      }
      ceilingY = n.y - pad
    }

    let floorY = anchor.y + anchorBox.h + pad
    for (const n of below) {
      const nb = boxMap.get(n.id)!
      if (n.y < floorY) {
        n.y = Math.round(floorY)
      }
      floorY = n.y + nb.h + pad
    }
  }

  enforceColumnCascade()

  // Helper to check if placing `node` at (nx, ny) would collide with any pinned node (anchor or root)
  const pinnedNodes = movable.filter((n) => n.id === anchorId || n.kind === 'root')
  const wouldCollideWithPinned = (node: WorkspaceNode, nx: number, ny: number): boolean => {
    const nb = boxMap.get(node.id)!
    for (const pin of pinnedNodes) {
      if (pin.id === node.id) continue
      const pb = boxMap.get(pin.id)!
      const ox = Math.min(nx + nb.w + pad - pin.x, pin.x + pb.w + pad - nx)
      const oy = Math.min(ny + nb.h + pad - pin.y, pin.y + pb.h + pad - ny)
      if (ox > 0 && oy > 0) return true
    }
    return false
  }

  // Phase 2: Clean multi-pass outward AABB push for remaining cross-column overlaps
  // Keeps anchor & root fixed, and never drifts same-column nodes horizontally.
  const anchorCy = anchor.y + anchorBox.h / 2
  const getPriority = (n: WorkspaceNode, box: { w: number; h: number }) => {
    if (n.id === anchorId) return -3
    if (n.kind === 'root') return -2
    if (sameColumnIds.has(n.id)) return -1
    return Math.hypot(n.x + box.w / 2 - anchorCx, n.y + box.h / 2 - anchorCy)
  }

  for (let pass = 0; pass < 20; pass++) {
    let movedAny = false

    for (let i = 0; i < movable.length; i++) {
      for (let j = i + 1; j < movable.length; j++) {
        const a = movable[i]
        const b = movable[j]
        const ba = boxMap.get(a.id)!
        const bb = boxMap.get(b.id)!

        const penX = Math.min(a.x + ba.w + pad - b.x, b.x + bb.w + pad - a.x)
        const penY = Math.min(a.y + ba.h + pad - b.y, b.y + bb.h + pad - a.y)
        if (penX <= 0 || penY <= 0) continue

        let fixed = a
        let mover = b
        let fb = ba
        let mb = bb
        if (getPriority(b, bb) < getPriority(a, ba)) {
          fixed = b
          mover = a
          fb = bb
          mb = ba
        }

        if (mover.id === anchorId || mover.kind === 'root') continue

        const fCx = fixed.x + fb.w / 2
        const fCy = fixed.y + fb.h / 2
        const mCx = mover.x + mb.w / 2
        const mCy = mover.y + mb.h / 2

        const moverInAnchorCol = sameColumnIds.has(mover.id)
        const alignedVertically = Math.abs(mCx - fCx) < (fb.w + mb.w) * 0.45

        const pushVertically = () => {
          const refY = fixed.id === anchorId ? anchorHeaderCy : fCy
          const dirY = mCy >= refY ? 1 : -1
          mover.y = Math.round(
            dirY > 0 ? fixed.y + fb.h + pad : fixed.y - mb.h - pad,
          )
        }

        if (moverInAnchorCol || alignedVertically || penY <= penX) {
          pushVertically()
        } else {
          const dirX = mCx >= anchorCx ? 1 : -1
          let candidateX = Math.round(
            dirX > 0 ? fixed.x + fb.w + pad : fixed.x - mb.w - pad,
          )
          // Verify candidateX actually clears fixed along X
          const clearsFixed =
            dirX > 0
              ? candidateX >= fixed.x + fb.w + pad
              : candidateX + mb.w + pad <= fixed.x
          if (!clearsFixed) {
            const fallbackDirX = mCx >= fCx ? 1 : -1
            candidateX = Math.round(
              fallbackDirX > 0 ? fixed.x + fb.w + pad : fixed.x - mb.w - pad,
            )
          }

          // Avoid horizontal sandwich oscillation between anchor and root
          if (wouldCollideWithPinned(mover, candidateX, mover.y)) {
            pushVertically()
          } else {
            mover.x = candidateX
          }
        }

        movedAny = true
      }
    }

    if (movedAny) {
      enforceColumnCascade()
    } else {
      break
    }
  }

  return result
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
  const nodeAnimRef = useRef<number>(0)
  const expandWatchRef = useRef<{ id: string; until: number } | null>(null)
  const prevNodeSizesRef = useRef<Record<string, NodeSize>>({})

  const animateDisplacedNodes = (
    beforeNodes: WorkspaceNode[],
    afterNodes: WorkspaceNode[],
    duration = 440,
  ) => {
    if (nodeAnimRef.current) cancelAnimationFrame(nodeAnimRef.current)
    const beforeMap = new Map(beforeNodes.map((n) => [n.id, { x: n.x, y: n.y }]))
    const currentVisual = animCoordsRef.current
    const pairs: Array<{ id: string; sx: number; sy: number; tx: number; ty: number }> = []
    for (const n of afterNodes) {
      const prev = currentVisual[n.id] ?? beforeMap.get(n.id)
      if (prev && (Math.abs(prev.x - n.x) > 0.5 || Math.abs(prev.y - n.y) > 0.5)) {
        pairs.push({ id: n.id, sx: prev.x, sy: prev.y, tx: n.x, ty: n.y })
      }
    }
    if (pairs.length === 0) return

    const startTime = performance.now()
    const step = (now: number) => {
      const p = Math.min(1, (now - startTime) / duration)
      const ease = easeOutCubicBezier(p)
      if (p < 1) {
        const next: Record<string, { x: number; y: number }> = {}
        for (const item of pairs) {
          next[item.id] = {
            x: item.sx + (item.tx - item.sx) * ease,
            y: item.sy + (item.ty - item.sy) * ease,
          }
        }
        animCoordsRef.current = next
        setAnimCoords(next)
        nodeAnimRef.current = requestAnimationFrame(step)
      } else {
        animCoordsRef.current = {}
        setAnimCoords({})
        nodeAnimRef.current = 0
      }
    }
    nodeAnimRef.current = requestAnimationFrame(step)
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
          n.id === resizing.id ? { ...n, x: nextX, y: nextY, width: nextW, height: nextH } : n,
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
        dragStartRef.current.moved = true
      }
      const nextX = dragStartRef.current.nodeX + dx
      const nextY = dragStartRef.current.nodeY + dy
      onNodesChange(
        nodes.map((n) => (n.id === draggingId ? { ...n, x: nextX, y: nextY } : n)),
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
    const nextZoom = Math.min(2.5, Math.max(0.04, zoom * factor))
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

    const toggled = nodes.map((n) => (n.id === id ? { ...n, expanded: willExpand } : n))
    if (willExpand) {
      expandWatchRef.current = { id, until: performance.now() + 750 }
      const resolved = resolveNodeCollisions(toggled, visibleIds, id, nodeSizes, COLLISION_PAD)
      animateDisplacedNodes(toggled, resolved, 440)
      onNodesChange(resolved)
    } else {
      if (expandWatchRef.current?.id === id) expandWatchRef.current = null
      onNodesChange(toggled)
    }
  }

  // Continuously observe nodeSizes for 750ms after expand (and when an expanded card grows dynamically)
  // so smooth height animation & async content always maintain an exact 28px collision gap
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

    const resolved = resolveNodeCollisions(nodes, visibleIds, anchorId, nodeSizes, COLLISION_PAD)
    const changed = resolved.some(
      (n, idx) => Math.abs(n.x - nodes[idx].x) > 0.5 || Math.abs(n.y - nodes[idx].y) > 0.5,
    )
    if (changed) {
      animateDisplacedNodes(nodes, resolved, 440)
      onNodesChange(resolved)
    }
  }, [nodeSizes])

  const toggleChildrenCollapse = (e: React.MouseEvent, id: string) => {
    e.stopPropagation()
    sound.playClick()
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
      <AsciiCanvasBackdrop mode={asciiMode} pinned={asciiPinned} pan={pan} zoom={zoom} />
      <div
        className={`hq-canvas-world absolute z-10 top-0 left-0 origin-top-left ${
          zoom < 0.85 ? 'hq-low-zoom' : ''
        }`}
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          willChange: 'auto',
        }}
      >
        <svg className="overflow-visible absolute top-0 left-0" width="1" height="1">
          {computedEdges.map((edge) => {
            const dst = visibleNodes.find((n) => n.id === edge.target)
            const isWarmerRunningEdge =
              dst?.kind === 'warmer' && warmerState.running && warmerState.cdp_connected
            const active = (dst && isNodeActive(dst)) || edge.custom
            const isHovered = hoveredEdgeId === edge.id
            const isSelected = selectedEdge?.id === edge.id

            const strokeColor = isSelected
              ? 'rgba(255, 255, 255, 0.72)'
              : isWarmerRunningEdge
              ? 'rgba(16, 185, 129, 0.55)'
              : isHovered
              ? 'rgba(255, 255, 255, 0.48)'
              : active
              ? 'rgba(255, 255, 255, 0.22)'
              : 'rgba(255, 255, 255, 0.09)'

            return (
              <g
                key={edge.id}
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
                <path
                  pathLength={1}
                  strokeDasharray="1"
                  style={{ animation: 'hq-draw-edge 400ms cubic-bezier(0.22, 1, 0.36, 1) both' }}
                  d={edge.pathD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected || isWarmerRunningEdge ? 1.5 : 1}
                  className="pointer-events-none"
                />
                {!isSelected && (
                  <circle
                    r="1.9"
                    fill={
                      isWarmerRunningEdge
                        ? 'rgba(52, 211, 153, 0.95)'
                        : active
                        ? 'rgba(255, 255, 255, 0.85)'
                        : 'rgba(255, 255, 255, 0.42)'
                    }
                    style={{ animation: 'hq-dot-fade 520ms ease-out both' }}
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

        {visibleNodes.map((node, idx) => {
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
          const cardHeight =
            node.expanded && node.height
              ? node.height
              : isSpecialBranch
              ? DEFAULT_HEIGHT(node)
              : undefined
          const showAscii = isRoot || hoveredId === node.id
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
                left: node.x,
                top: node.y,
                width: cardWidth,
                height: cardHeight,
                zIndex: nodeZIndex,
                transition:
                  resizing?.id === node.id
                    ? undefined
                    : 'width 360ms cubic-bezier(0.22, 1, 0.36, 1)',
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
                  ? 'liquid-glass bg-[#0b0b0f]/80 border-emerald-400/25'
                  : node.kind === 'radar'
                  ? 'liquid-glass bg-[#0b0b0f]/[0.82] border-white/[0.16]'
                  : isWarmerActive
                  ? 'bg-[#111114] border-emerald-500/55'
                  : active
                  ? 'bg-[#111114] border-white/[0.16]'
                  : 'bg-[#111114] border-white/[0.08] hover:border-white/[0.14]'
              }`}
            >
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

              {/* Inner animated content wrapper (keeps outer node x/y transform 100% synced with SVG edges) */}
              <motion.div
                initial={isRoot ? false : { opacity: 0, scale: 0.92 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{
                  duration: 0.35,
                  ease: [0.22, 1, 0.36, 1],
                  delay: isRoot ? 0 : 0.3 + Math.min(idx * 0.03, 0.16),
                }}
                className="flex flex-col flex-1 min-h-0"
              >
              {/* Node Header */}
              <div
                onClick={() => !isRoot && !isBranch && !isSpecialBranch && toggleExpandNode(node.id)}
                className={`relative overflow-hidden flex items-center justify-between gap-2 px-3.5 shrink-0 ${
                  isRoot ? 'py-4' : 'py-2.5 cursor-pointer'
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

              {/* Adaptive Node Body (butter-smooth expand/collapse) */}
              <AnimatePresence initial={false}>
                {(node.expanded || isSpecialBranch) && !isRoot && !isBranch && (
                  <motion.div
                    key="node-body"
                    initial={isSpecialBranch ? false : { height: 0, opacity: 0 }}
                    animate={{ height: 'auto', opacity: 1 }}
                    exit={{ height: 0, opacity: 0 }}
                    transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
                    className="overflow-hidden flex-1 min-h-0 flex flex-col"
                  >
                    <div
                      onWheel={(e) => e.stopPropagation()}
                      className="border-t border-white/[0.07] p-3 flex-1 min-h-0 overflow-y-auto flex flex-col"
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
                    </div>
                  </motion.div>
                )}
              </AnimatePresence>
              </motion.div>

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
              ['lyric', 'iOS Lyric Studio (Liquid Glass)'],
              ['ai', 'AI Workspace (Без ключей)'],
              ['warmer', 'TikTok Warmer Pro'],
              ['media', 'Media Downloader'],
              ['markets', 'Markets & Converter'],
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
