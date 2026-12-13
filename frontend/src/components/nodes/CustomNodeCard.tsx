import React, { useState } from 'react'
import { Plus, Trash2, CheckSquare, Square, Check } from 'lucide-react'
import { WorkspaceNode } from '../../types'

interface CustomNodeCardProps {
  node: WorkspaceNode
  onChange: (updated: WorkspaceNode) => void
  onDelete: (id: string) => void
}

export const CustomNodeCard: React.FC<CustomNodeCardProps> = ({ node, onChange, onDelete }) => {
  const [newTask, setNewTask] = useState('')
  const [justSaved, setJustSaved] = useState(false)

  const commitChange = (updated: WorkspaceNode) => {
    onChange(updated)
    setJustSaved(true)
    window.setTimeout(() => setJustSaved(false), 1200)
  }

  const addChecklistItem = () => {
    if (!newTask.trim()) return
    const next = [
      ...(node.checklist || []),
      { id: String(Date.now()), text: newTask.trim(), done: false },
    ]
    commitChange({ ...node, checklist: next })
    setNewTask('')
  }

  const toggleItem = (id: string) => {
    const next = (node.checklist || []).map((item) =>
      item.id === id ? { ...item, done: !item.done } : item,
    )
    commitChange({ ...node, checklist: next })
  }

  return (
    <div
      className="space-y-2.5 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <textarea
        rows={3}
        data-testid={`note-textarea-${node.id}`}
        value={node.content || ''}
        onChange={(e) => commitChange({ ...node, content: e.target.value })}
        placeholder="Заметки, идеи, контекст..."
        className="w-full bg-[#09090B] border border-white/10 rounded-lg p-2 text-xs text-zinc-200 placeholder:text-zinc-600 resize-none focus:outline-none focus:border-white/25"
      />

      <div className="space-y-1.5">
        <div className="space-y-1 max-h-32 overflow-y-auto" onWheel={(e) => e.stopPropagation()}>
          {(node.checklist || []).map((item) => (
            <div
              key={item.id}
              onClick={() => toggleItem(item.id)}
              className="flex items-center gap-2 px-2 py-1 rounded bg-[#09090B] border border-white/[0.06] cursor-pointer hover:border-white/15"
            >
              {item.done ? (
                <CheckSquare className="w-3.5 h-3.5 text-zinc-300 shrink-0" />
              ) : (
                <Square className="w-3.5 h-3.5 text-zinc-500 shrink-0" />
              )}
              <span className={item.done ? 'line-through text-zinc-500' : 'text-zinc-200'}>
                {item.text}
              </span>
            </div>
          ))}
        </div>
        <div className="flex items-center gap-1.5">
          <input
            value={newTask}
            onChange={(e) => setNewTask(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && addChecklistItem()}
            placeholder="Добавить задачу..."
            className="flex-1 bg-[#09090B] border border-white/10 rounded px-2 py-1 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
          />
          <button
            type="button"
            onClick={addChecklistItem}
            className="p-1.5 rounded bg-[#18181B] border border-white/10 text-zinc-300 hover:text-white"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <div className="flex items-center justify-between pt-0.5">
        <span
          className={`inline-flex items-center gap-1 font-mono-num text-[9.5px] transition-opacity ${
            justSaved ? 'opacity-100 text-emerald-400/90' : 'opacity-45 text-zinc-500'
          }`}
        >
          <Check className="w-2.5 h-2.5" />
          Сохранено
        </span>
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
}
