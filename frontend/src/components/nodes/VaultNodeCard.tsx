import React, { useEffect, useState } from 'react'
import { Copy, Pin, Plus, Trash2, X } from 'lucide-react'
import { VaultItem, WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { sound } from '../../services/sound'

interface VaultNodeCardProps {
  node: WorkspaceNode
  onDelete: (id: string) => void
  onCopied: (msg: string) => void
}

export const VaultNodeCard: React.FC<VaultNodeCardProps> = ({ node, onDelete, onCopied }) => {
  const [tab, setTab] = useState<'history' | 'pinned'>('history')
  const [pinned, setPinned] = useState<VaultItem[]>([])
  const [history, setHistory] = useState<VaultItem[]>([])
  const [newLabel, setNewLabel] = useState('')
  const [newText, setNewText] = useState('')

  const load = () => {
    apiRequest<{ pinned: VaultItem[]; history: VaultItem[] }>('/api/vault/items')
      .then((d) => {
        setPinned(d.pinned || [])
        setHistory(d.history || [])
      })
      .catch(() => {})
  }

  useEffect(() => {
    load()
    const t = setInterval(load, 4000)
    return () => clearInterval(t)
  }, [])

  const copyText = (txt: string) => {
    sound.playClick()
    navigator.clipboard.writeText(txt).catch(() => {})
    onCopied('Скопировано в буфер')
  }

  const pinNew = async () => {
    if (!newText.trim()) return
    const res = await apiRequest<{ pinned: VaultItem[]; history: VaultItem[] }>('/api/vault/pin', {
      method: 'POST',
      body: JSON.stringify({ label: newLabel, text: newText, pinned: true }),
    })
    setPinned(res.pinned || [])
    setHistory(res.history || [])
    setNewLabel('')
    setNewText('')
  }

  const removeItem = async (id: string) => {
    const res = await apiRequest<{ pinned: VaultItem[]; history: VaultItem[] }>(`/api/vault/item/${id}`, {
      method: 'DELETE',
    })
    setPinned(res.pinned || [])
    setHistory(res.history || [])
  }

  const list = tab === 'pinned' ? pinned : history

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="grid grid-cols-2 gap-1 bg-[#09090B] p-1 rounded-lg border border-white/[0.07]">
        <button
          type="button"
          onClick={() => setTab('history')}
          className={`py-1 rounded text-[10.5px] font-mono-num ${
            tab === 'history' ? 'bg-[#18181B] text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Буфер ({history.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('pinned')}
          className={`py-1 rounded text-[10.5px] font-mono-num ${
            tab === 'pinned' ? 'bg-[#18181B] text-zinc-100' : 'text-zinc-500 hover:text-zinc-300'
          }`}
        >
          Шаблоны ({pinned.length})
        </button>
      </div>

      {tab === 'pinned' && (
        <div className="space-y-1.5">
          <input
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder="Название (напр. Реквизиты / Промпт)"
            className="w-full bg-[#09090B] border border-white/10 rounded px-2 py-1 text-[10.5px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
          />
          <div className="flex items-center gap-1.5">
            <input
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && pinNew()}
              placeholder="Текст сниппета..."
              className="flex-1 bg-[#09090B] border border-white/10 rounded px-2 py-1 text-[10.5px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
            />
            <button
              type="button"
              onClick={pinNew}
              className="p-1.5 rounded bg-[#18181B] border border-white/10 text-zinc-200 hover:bg-zinc-800"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      <div className="flex-1 min-h-[120px] overflow-y-auto space-y-1 pr-0.5">
        {list.length === 0 ? (
          <div className="text-[11px] text-zinc-600 text-center py-4">Пусто</div>
        ) : (
          list.map((item) => (
            <div
              key={item.id}
              className="group bg-[#09090B] hover:bg-[#151519] border border-white/[0.07] rounded-lg px-2.5 py-1.5 flex items-center justify-between gap-2"
            >
              <button
                type="button"
                onClick={() => copyText(item.text)}
                className="text-left min-w-0 flex-1"
              >
                {item.label && (
                  <div className="font-mono-num text-[9.5px] text-zinc-500 flex items-center gap-1">
                    <Pin className="w-2.5 h-2.5" /> {item.label}
                  </div>
                )}
                <div className="text-[11px] text-zinc-200 truncate">{item.text}</div>
              </button>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => copyText(item.text)}
                  className="text-zinc-500 hover:text-zinc-100"
                  title="Копировать"
                >
                  <Copy className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  onClick={() => removeItem(item.id)}
                  className="text-zinc-600 hover:text-rose-400"
                  title="Удалить"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          ))
        )}
      </div>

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
}
