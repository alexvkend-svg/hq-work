import React, { useEffect, useState } from 'react'
import { Plus, RefreshCw, Trash2, X } from 'lucide-react'
import { UptimeResult, WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'

interface UptimeNodeCardProps {
  node: WorkspaceNode
  onChange: (updated: WorkspaceNode) => void
  onDelete: (id: string) => void
}

export const UptimeNodeCard: React.FC<UptimeNodeCardProps> = ({ node, onChange, onDelete }) => {
  const urls = node.uptimeUrls || ['https://google.com']
  const [newUrl, setNewUrl] = useState('')
  const [results, setResults] = useState<UptimeResult[]>([])
  const [checking, setChecking] = useState(false)

  const checkAll = async (list = urls) => {
    if (!list.length) return
    setChecking(true)
    try {
      const res = await apiRequest<{ results: UptimeResult[] }>('/api/uptime/check', {
        method: 'POST',
        body: JSON.stringify({ urls: list }),
      })
      setResults(res.results || [])
    } catch {
      // ignore
    } finally {
      setChecking(false)
    }
  }

  useEffect(() => {
    checkAll()
  }, [])

  const addUrl = () => {
    const clean = newUrl.trim()
    if (!clean) return
    const next = [...urls, clean]
    onChange({ ...node, uptimeUrls: next })
    setNewUrl('')
    checkAll(next)
  }

  const removeUrl = (u: string) => {
    const next = urls.filter((x) => x !== u)
    onChange({ ...node, uptimeUrls: next })
    setResults((r) => r.filter((x) => x.url !== u))
  }

  return (
    <div
      className="flex flex-col gap-2.5 h-full min-h-0 text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between">
        <span className="font-mono-num text-[10px] text-zinc-500">
          {urls.length} хост(ов)
        </span>
        <button
          type="button"
          onClick={() => checkAll()}
          disabled={checking}
          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-[#18181B] border border-white/10 text-[10.5px] text-zinc-300 hover:text-white"
        >
          <RefreshCw className={`w-3 h-3 ${checking ? 'animate-spin' : ''}`} />
          Пинг
        </button>
      </div>

      <div className="space-y-1 flex-1 min-h-[96px] overflow-y-auto nowheel">
        {urls.map((u) => {
          const r = results.find((x) => x.url === u)
          return (
            <div
              key={u}
              className="flex items-center justify-between gap-2 bg-[#09090B] border border-white/[0.07] rounded-lg px-2.5 py-1.5"
            >
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                    !r ? 'bg-zinc-600' : r.up ? 'bg-emerald-400/90' : 'bg-rose-400/90'
                  }`}
                />
                <span className="font-mono-num text-[11px] text-zinc-200 truncate">{u}</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono-num text-[10px] text-zinc-400">
                  {r ? `${r.latency_ms}ms` : '—'}
                </span>
                <button
                  type="button"
                  onClick={() => removeUrl(u)}
                  className="text-zinc-600 hover:text-zinc-200"
                >
                  <X className="w-3 h-3" />
                </button>
              </div>
            </div>
          )
        })}
      </div>

      <div className="flex items-center gap-1.5">
        <input
          value={newUrl}
          onChange={(e) => setNewUrl(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && addUrl()}
          placeholder="https://my-site.com"
          className="flex-1 bg-[#09090B] border border-white/10 rounded px-2 py-1 font-mono-num text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
        />
        <button
          type="button"
          onClick={addUrl}
          className="p-1.5 rounded bg-[#18181B] border border-white/10 text-zinc-300 hover:text-white"
        >
          <Plus className="w-3.5 h-3.5" />
        </button>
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
