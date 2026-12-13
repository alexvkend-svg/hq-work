import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { ArrowDownToLine, Loader2, X } from 'lucide-react'

interface UpdateBannerProps {
  update: { count: number; summary: string } | null
  updating: boolean
  stage: string
  onApply: () => void
  onDismiss: () => void
}

export const UpdateBanner: React.FC<UpdateBannerProps> = ({
  update,
  updating,
  stage,
  onApply,
  onDismiss,
}) => {
  return (
    <AnimatePresence>
      {(update || updating) && (
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 20, scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30, mass: 0.8 }}
          className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 max-w-md w-[92vw] rounded-2xl bg-[#111114]/90 backdrop-blur-2xl border border-white/[0.14] shadow-[0_24px_60px_rgba(0,0,0,0.75),inset_0_1px_0_rgba(255,255,255,0.16)] px-4 py-3 flex items-center justify-between gap-3"
        >
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse shrink-0" />
              <span className="text-xs font-semibold text-zinc-100">
                {updating ? 'Обновление HQ Work' : 'Доступно обновление'}
              </span>
              {!updating && update && update.count > 1 && (
                <span className="font-mono-num text-[10px] px-1.5 py-0.5 rounded-full bg-white/10 text-zinc-300">
                  +{update.count}
                </span>
              )}
            </div>
            <div className="mt-0.5 text-[11px] text-zinc-400 truncate font-mono-num">
              {updating ? stage || 'Скачивание изменений...' : update?.summary}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <motion.button
              type="button"
              disabled={updating}
              whileHover={updating ? undefined : { scale: 1.03 }}
              whileTap={updating ? undefined : { scale: 0.96 }}
              onClick={onApply}
              className="h-7 px-3 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-65"
            >
              {updating ? (
                <Loader2 className="w-3 h-3 animate-spin" />
              ) : (
                <ArrowDownToLine className="w-3 h-3" />
              )}
              <span>{updating ? 'Идёт...' : 'Обновить'}</span>
            </motion.button>

            {!updating && (
              <button
                type="button"
                onClick={onDismiss}
                title="Позже"
                className="w-7 h-7 rounded-full bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
