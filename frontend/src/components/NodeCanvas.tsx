import React, { useEffect, useRef, useState } from 'react'
import { motion } from 'framer-motion'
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
  LocateFixed,
  Unlink,
  CalendarRange,
  Settings,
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
import { MarketsNodeCard } from './nodes/MarketsNodeCard'
import { MediaNodeCard } from './nodes/MediaNodeCard'
import { VaultNodeCard } from './nodes/VaultNodeCard'
import { LauncherNodeCard } from './nodes/LauncherNodeCard'
import { FocusAmbientNodeCard } from './nodes/FocusAmbientNodeCard'
import { UptimeNodeCard } from './nodes/UptimeNodeCard'
import { CustomNodeCard } from './nodes/CustomNodeCard'
import { WeeklyBranchNodeCard } from './nodes/WeeklyBranchNodeCard'
import { SettingsBranchNodeCard } from './nodes/SettingsBranchNodeCard'
import { sound } from '../services/sound'

type Side = 'top' | 'right' | 'bottom' | 'left'
type ResizeEdge = 'e' | 's' | 'se'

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
  userName?: string
  initialWeeklyReview?: WeeklyReview | null
  onCloseWeeklyBranch?: (nodeId: string) => void
  onCloseSettingsBranch?: (nodeId: string) => void
  focusRequest?: { nodeId: string; ts: number } | null
  restoreViewportRequest?: { ts: number } | null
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
  ai: <Sparkles className="w-3.5 h-3.5 text-zinc-200" />,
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
  if (node.kind === 'ai') return { minW: 280, minH: 260 }
  if (node.kind === 'radar') return { minW: 290, minH: 230 }
  if (node.kind === 'warmer') return { minW: 270, minH: 220 }
  return { minW: 250, minH: 160 }
}

const DEFAULT_WIDTH = (node: WorkspaceNode) => {
  if (node.width) return node.width
  if (node.kind === 'root') return 210
  if (node.kind === 'branch') return 200
  if (node.kind === 'lyric-workspace') return 880
  if (node.kind === 'weekly-branch') return 640
  if (node.kind === 'settings-branch') return 500
  return node.expanded ? 344 : 232
}

const DEFAULT_HEIGHT = (node: WorkspaceNode) => {
  if (node.height) return node.height
  if (node.kind === 'root') return 68
  if (node.kind === 'lyric-workspace') return 520
  if (node.kind === 'weekly-branch') return 500
  if (node.kind === 'settings-branch') return 480
  return 52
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
  userName = '',
  initialWeeklyReview,
  onCloseWeeklyBranch,
  onCloseSettingsBranch,
  focusRequest,
  restoreViewportRequest,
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
    ow: number
    oh: number
  } | null>(null)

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
      if (!selectedEdge) return
      const tag = (e.target as HTMLElement)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault()
        sound.playClick()
        onDisconnectEdge(selectedEdge.source, selectedEdge.target)
        setSelectedEdge(null)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [selectedEdge, onDisconnectEdge])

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
    let curr: WorkspaceNode | undefined = node
    while (curr && curr.parentId) {
      const parent = nodes.find((n) => n.id === curr!.parentId)
      if (!parent) break
      if (parent.collapsedChildren) return false
      curr = parent
    }
    return true
  }

  const visibleNodes = nodes.filter(isNodeVisible)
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
    const target = nodes.find((n) => n.id === focusRequest.nodeId)
    if (!target) return

    if (!prevViewportRef.current) {
      prevViewportRef.current = { x: panRef.current.x, y: panRef.current.y, zoom: zoomRef.current }
    }

    const rect = containerRef.current.getBoundingClientRect()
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
      const nextW =
        resizing.edge === 'e' || resizing.edge === 'se'
          ? Math.max(minW, Math.round(resizing.ow + dx))
          : (target.width ?? resizing.ow)
      const nextH =
        resizing.edge === 's' || resizing.edge === 'se'
          ? Math.max(minH, Math.round(resizing.oh + dy))
          : (target.height ?? (target.expanded ? resizing.oh : undefined))

      onNodesChange(
        nodes.map((n) =>
          n.id === resizing.id ? { ...n, width: nextW, height: nextH } : n,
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
    const nextZoom = Math.min(2.0, Math.max(0.35, zoom * factor))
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
    if (cur?.expanded) sound.playClose()
    else sound.playExpand()
    onNodesChange(nodes.map((n) => (n.id === id ? { ...n, expanded: !n.expanded } : n)))
  }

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
    onNodesChange(nodes.filter((n) => n.id !== id))
    onEdgesChange(edges.filter((e) => e.source !== id && e.target !== id))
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
      <AsciiCanvasBackdrop mode={asciiMode} />
      <div
        className="absolute z-10 top-0 left-0 origin-top-left"
        style={{
          transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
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
                  style={{ animation: 'hq-draw-edge 260ms cubic-bezier(0.22, 1, 0.36, 1)' }}
                  d={edge.pathD}
                  fill="none"
                  stroke={strokeColor}
                  strokeWidth={isSelected || isWarmerRunningEdge ? 1.5 : 1}
                  className="pointer-events-none"
                />
                {(active || isWarmerRunningEdge) && !isSelected && (
                  <circle
                    r="1.9"
                    fill={isWarmerRunningEdge ? 'rgba(52, 211, 153, 0.95)' : 'rgba(255, 255, 255, 0.85)'}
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
                ...(isWarmerActive
                  ? {
                      borderColor: 'rgba(16, 185, 129, 0.55)',
                      boxShadow: '0 0 28px rgba(16, 185, 129, 0.14)',
                    }
                  : {}),
              }}
              onMouseEnter={() => setHoveredId(node.id)}
              onMouseLeave={() => setHoveredId((prev) => (prev === node.id ? null : prev))}
              onPointerDown={(e) => {
                e.stopPropagation()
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
              className={`group/node absolute rounded-xl border flex flex-col bg-[#111114] ${
                isWarmerActive
                  ? 'border-emerald-500/55'
                  : active
                  ? 'border-white/[0.16]'
                  : 'border-white/[0.08] hover:border-white/[0.14]'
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
                initial={isRoot ? false : { opacity: 0, scale: 0.94 }}
                animate={{ opacity: 1, scale: 1 }}
                transition={{
                  type: 'spring',
                  stiffness: 360,
                  damping: 28,
                  delay: isRoot ? 0 : Math.min(idx * 0.045, 0.24),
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
                    <div
                      className={`font-medium tracking-tight truncate ${
                        isRoot ? 'text-sm font-semibold text-white' : 'text-xs text-zinc-100'
                      }`}
                    >
                      {node.title}
                    </div>
                    {node.subtitle && (
                      <div className="font-mono-num text-[10px] text-zinc-500 truncate">
                        {node.subtitle}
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

              {/* Adaptive Node Body */}
              {(node.expanded || isSpecialBranch) && !isRoot && !isBranch && (
                <div
                  onWheel={(e) => e.stopPropagation()}
                  className="border-t border-white/[0.07] p-3 flex-1 min-h-0 overflow-y-auto flex flex-col"
                >
                  {node.kind === 'radar' && (
                    <RadarNodeCard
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
              )}
              </motion.div>

              {/* 3-Edge Interactive Resize Handles (Right, Bottom, Bottom-Right Corner) */}
              {!isRoot && !isBranch && (
                <>
                  <div
                    onPointerDown={(e) => {
                      e.stopPropagation()
                      setFocusedId(node.id)
                      if (e.button !== 0) return
                      const sz = nodeSizes[node.id]
                      setResizing({
                        id: node.id,
                        edge: 'e',
                        sx: e.clientX,
                        sy: e.clientY,
                        ow: sz?.w || DEFAULT_WIDTH(node),
                        oh: sz?.h || DEFAULT_HEIGHT(node),
                      })
                    }}
                    className="absolute -right-1 top-2 bottom-3 w-2.5 cursor-ew-resize z-20"
                  />
                  { (node.expanded || isSpecialBranch) && (
                    <>
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          setFocusedId(node.id)
                          if (e.button !== 0) return
                          const sz = nodeSizes[node.id]
                          setResizing({
                            id: node.id,
                            edge: 's',
                            sx: e.clientX,
                            sy: e.clientY,
                            ow: sz?.w || DEFAULT_WIDTH(node),
                            oh: sz?.h || DEFAULT_HEIGHT(node),
                          })
                        }}
                        className="absolute -bottom-1 left-2 right-3 h-2.5 cursor-ns-resize z-20"
                      />
                      <div
                        onPointerDown={(e) => {
                          e.stopPropagation()
                          setFocusedId(node.id)
                          if (e.button !== 0) return
                          const sz = nodeSizes[node.id]
                          setResizing({
                            id: node.id,
                            edge: 'se',
                            sx: e.clientX,
                            sy: e.clientY,
                            ow: sz?.w || DEFAULT_WIDTH(node),
                            oh: sz?.h || DEFAULT_HEIGHT(node),
                          })
                        }}
                        className="absolute -right-1 -bottom-1 w-4 h-4 cursor-nwse-resize z-30 flex items-end justify-end p-1 opacity-0 group-hover/node:opacity-100 transition-opacity"
                      >
                        <span className="w-2 h-2 border-r-[1.5px] border-b-[1.5px] border-white/40 rounded-br-[2px]" />
                      </div>
                    </>
                  )}
                </>
              )}
            </div>
          )
        })}
      </div>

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
              ['radar', 'Радар заказов (СНГ)'],
              ['warmer', 'TikTok Warmer Pro'],
              ['media', 'Media Downloader'],
              ['markets', 'Markets & Converter'],
              ['vault', 'Quick Vault & Clipboard'],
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
        </div>
      )}

      <div
        className="absolute bottom-4 right-4 flex items-center gap-2 z-20"
        onPointerDown={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={resetCameraManual}
          title="Центрировать полотно вручную"
          className="h-8 px-2.5 rounded-lg bg-[#111114]/90 backdrop-blur-md hover:bg-[#18181B] border border-white/10 text-xs text-zinc-400 hover:text-zinc-200 inline-flex items-center gap-1.5"
        >
          <LocateFixed className="w-3.5 h-3.5" />
          <span className="font-mono-num">{Math.round(zoom * 100)}%</span>
        </button>
      </div>
    </div>
  )
}
