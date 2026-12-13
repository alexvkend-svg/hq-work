import React, { useEffect, useState } from 'react'
import { motion } from 'framer-motion'
import { Download, FolderOpen, Trash2 } from 'lucide-react'
import { MediaProgress, WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'

interface MediaNodeCardProps {
  node: WorkspaceNode
  progress: MediaProgress
  onProgressUpdate: (p: MediaProgress) => void
  onDelete: (id: string) => void
}

export const MediaNodeCard: React.FC<MediaNodeCardProps> = ({
  node,
  progress,
  onProgressUpdate,
  onDelete,
}) => {
  const [url, setUrl] = useState('')
  const [fmt, setFmt] = useState<'mp4' | 'mp3'>('mp4')
  const [outDir, setOutDir] = useState(progress.output_dir || '')

  // Poll /api/media/status/{job_id} while downloading so progress bar is always fluid
  useEffect(() => {
    if (progress.status !== 'downloading') return
    const timer = window.setInterval(() => {
      const path = progress.job_id ? `/api/media/status/${progress.job_id}` : '/api/media/state'
      apiRequest<MediaProgress>(path)
        .then(onProgressUpdate)
        .catch(() => {})
    }, 350)
    return () => window.clearInterval(timer)
  }, [progress.status, progress.job_id])

  const startDownload = async () => {
    if (!url.trim()) return
    const res = await apiRequest<MediaProgress>('/api/media/download', {
      method: 'POST',
      body: JSON.stringify({
        url: url.trim(),
        fmt,
        output_dir: outDir.trim() || undefined,
      }),
    })
    onProgressUpdate(res)
  }

  const openFolder = async () => {
    await apiRequest('/api/media/open-folder', {
      method: 'POST',
      body: JSON.stringify({ output_dir: outDir.trim() || progress.output_dir || undefined }),
    })
  }

  const mbLabel =
    progress.total_mb && progress.total_mb > 0
      ? `${(progress.downloaded_mb || 0).toFixed(1)}/${progress.total_mb.toFixed(1)} MB`
      : progress.downloaded_mb && progress.downloaded_mb > 0
      ? `${progress.downloaded_mb.toFixed(1)} MB`
      : ''

  return (
    <div
      className="flex flex-col gap-2.5 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <input
        value={url}
        onChange={(e) => setUrl(e.target.value)}
        placeholder="TikTok (без водяного знака), YouTube, Reels, Shorts..."
        className="w-full bg-[#09090B] border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
      />

      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          {(['mp4', 'mp3'] as const).map((f) => (
            <motion.button
              key={f}
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => setFmt(f)}
              className={`px-2 py-1 rounded text-[10px] font-mono-num border ${
                fmt === f
                  ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
                  : 'bg-[#09090B] text-zinc-500 border-white/10 hover:text-zinc-300'
              }`}
            >
              {f === 'mp4' ? 'MP4 HD' : 'MP3 Audio'}
            </motion.button>
          ))}
        </div>

        <MorphButton
          label="Скачать"
          disabled={!url.trim() || progress.status === 'downloading'}
          icon={<Download className="w-3 h-3" />}
          onAction={startDownload}
        />
      </div>

      <input
        value={outDir}
        onChange={(e) => setOutDir(e.target.value)}
        placeholder="Папка (по умолчанию Downloads\HQWork)"
        className="w-full bg-[#09090B] border border-white/[0.08] rounded px-2 py-1 font-mono-num text-[10px] text-zinc-400 placeholder:text-zinc-600 focus:outline-none"
      />

      {/* Fluid Live Progress Bar */}
      {progress.status !== 'idle' && (
        <motion.div
          initial={{ opacity: 0, y: 4 }}
          animate={{ opacity: 1, y: 0 }}
          className="bg-[#09090B] border border-white/[0.08] rounded-lg p-2.5 space-y-1.5"
        >
          <div className="flex items-center justify-between font-mono-num text-[10px] gap-2">
            <span className="text-zinc-300 truncate">
              {progress.filename || (progress.status === 'downloading' ? 'Подключение...' : progress.status.toUpperCase())}
            </span>
            <span className="text-zinc-400 shrink-0">
              {progress.percent}% {mbLabel ? `· ${mbLabel}` : ''} {progress.speed ? `· ${progress.speed}` : ''}
            </span>
          </div>
          <div className="w-full h-1.5 bg-[#18181B] rounded-full overflow-hidden">
            <motion.div
              animate={{ width: `${Math.max(2, Math.min(100, progress.percent))}%` }}
              transition={{ duration: 0.25 }}
              className={`h-full rounded-full ${
                progress.status === 'error'
                  ? 'bg-rose-400'
                  : progress.status === 'done'
                  ? 'bg-emerald-400'
                  : 'bg-zinc-100'
              }`}
            />
          </div>
          {progress.error && (
            <div className="text-[10px] text-rose-400/90 leading-snug">{progress.error}</div>
          )}
          {progress.status === 'done' && (
            <motion.button
              type="button"
              whileHover={{ scale: 1.02 }}
              whileTap={{ scale: 0.97 }}
              onClick={openFolder}
              className="w-full mt-1 py-1.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center justify-center gap-1.5"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Открыть папку
            </motion.button>
          )}
        </motion.div>
      )}

      <div className="flex justify-end mt-auto pt-1">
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
