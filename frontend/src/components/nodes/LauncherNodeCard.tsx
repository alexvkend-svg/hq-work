import React, { useState } from 'react'
import { Play, Plus, Trash2, X } from 'lucide-react'
import { WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'

interface LauncherNodeCardProps {
  node: WorkspaceNode
  onChange: (updated: WorkspaceNode) => void
  onDelete: (id: string) => void
}

export const LauncherNodeCard: React.FC<LauncherNodeCardProps> = ({
  node,
  onChange,
  onDelete,
}) => {
  const [label, setLabel] = useState('')
  const [target, setTarget] = useState('')

  const items = node.launcherItems || []

  const addItem = () => {
    if (!target.trim()) return
    const next = [
      ...items,
      {
        id: String(Date.now()),
        label: label.trim() || target.trim().slice(0, 24),
        target: target.trim(),
      },
    ]
    onChange({ ...node, launcherItems: next })
    setLabel('')
    setTarget('')
  }

  const removeItem = (id: string) => {
    onChange({ ...node, launcherItems: items.filter((i) => i.id !== id) })
  }

  const runScene = async () => {
    await apiRequest('/api/launcher/run', {
      method: 'POST',
      body: JSON.stringify({ targets: items.map((i) => i.target) }),
    })
  }

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono-num text-[10px] text-zinc-500">
          {items.length} объект(ов) в сцене
        </span>
        <MorphButton
          label="Запустить сцену"
          disabled={items.length === 0}
          icon={<Play className="w-3 h-3" />}
          onAction={runScene}
        />
      </div>

      {/* Items */}
      <div className="space-y-1 flex-1 min-h-[96px] overflow-y-auto nowheel">
        {items.length === 0 ? (
          <div className="text-[11px] text-zinc-600 text-center py-3 border border-dashed border-white/[0.08] rounded-lg">
            Добавь .exe, .lnk или URL
          </div>
        ) : (
          items.map((item) => (
            <div
              key={item.id}
              className="flex items-center justify-between gap-2 bg-[#09090B] border border-white/[0.07] rounded-lg px-2.5 py-1.5"
            >
              <div className="min-w-0">
                <div className="text-zinc-200 truncate">{item.label}</div>
                <div className="font-mono-num text-[9px] text-zinc-500 truncate">{item.target}</div>
              </div>
              <button
                type="button"
                onClick={() => removeItem(item.id)}
                className="text-zinc-600 hover:text-zinc-200 shrink-0"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          ))
        )}
      </div>

      {/* Add form */}
      <div className="space-y-1.5 pt-1 border-t border-white/[0.07]">
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          placeholder="Название (напр. Figma / VS Code)"
          className="w-full bg-[#09090B] border border-white/10 rounded px-2 py-1 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
        />
        <div className="flex items-center gap-1.5">
          <input
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addItem()}
            placeholder="C:\path\app.exe или https://..."
            className="flex-1 bg-[#09090B] border border-white/10 rounded px-2 py-1 font-mono-num text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={addItem}
            className="p-1.5 rounded bg-[#18181B] border border-white/10 text-zinc-300 hover:text-white"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => onDelete(node.id)}
          className="inline-flex items-center gap-1 text-[10px] text-zinc-600 hover:text-rose-400 transition-colors"
        >
          <Trash2 className="w-3 h-3" />
          Удалить
        </button>
      </div>
    </div>
  )
}
