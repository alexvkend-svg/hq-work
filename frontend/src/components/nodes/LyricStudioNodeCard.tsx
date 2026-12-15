import React, { useEffect, useState } from 'react'
import { Film, ExternalLink, Trash2 } from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { api, HealthInfo } from '../../modules/lyric_studio/api'
import { sound } from '../../services/sound'

interface LyricStudioNodeCardProps {
  node: WorkspaceNode
  lastRenderName?: string | null
  onOpenStudio: () => void
  onDelete: (id: string) => void
}

export const LyricStudioNodeCard: React.FC<LyricStudioNodeCardProps> = React.memo(({
  node,
  lastRenderName,
  onOpenStudio,
  onDelete,
}) => {
  const [health, setHealth] = useState<HealthInfo | null>(null)

  useEffect(() => {
    api.health().then(setHealth).catch(() => {})
  }, [lastRenderName])

  const latest = lastRenderName || health?.lastRender || null

  return (
    <div
      className="space-y-2.5 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2.5 space-y-1.5">
        <div className="flex items-center justify-between font-mono-num text-[10px]">
          <span className="text-zinc-500">TIKTOK STUDIO ENGINE</span>
          <span className="inline-flex items-center gap-1 text-zinc-300">
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                health ? 'bg-emerald-400/90' : 'bg-zinc-600'
              }`}
            />
            {health ? 'READY' : 'OFFLINE'}
          </span>
        </div>
        <div className="text-[11px] text-zinc-300 truncate">
          {latest ? `Последний рендер: ${latest}` : 'Lyric Studio 60fps · AI Carousels'}
        </div>
      </div>

      <button
        type="button"
        onClick={() => {
          sound.playExpand()
          onOpenStudio()
        }}
        className="w-full h-8 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 font-medium text-xs inline-flex items-center justify-center gap-1.5"
      >
        <Film className="w-3.5 h-3.5" />
        <span>Открыть студию</span>
        <ExternalLink className="w-3 h-3 opacity-60" />
      </button>

      <div className="flex justify-end">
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
})
