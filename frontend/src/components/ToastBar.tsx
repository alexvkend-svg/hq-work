import React from 'react'
import { motion, AnimatePresence } from 'framer-motion'

export interface ToastItem {
  id: string
  text: string
  actionLabel?: string
  onAction?: () => void
  secondaryLabel?: string
  onSecondary?: () => void
}

interface ToastBarProps {
  toast: ToastItem | null
  onDismiss: () => void
}

export const ToastBar: React.FC<ToastBarProps> = ({ toast, onDismiss }) => {
  return (
    <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-50 pointer-events-none">
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 18, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="pointer-events-auto flex items-center gap-3 px-4 py-2.5 rounded-2xl bg-[#111114]/85 backdrop-blur-2xl border border-white/[0.12] shadow-[0_14px_40px_rgba(0,0,0,0.6),inset_0_1px_0_rgba(255,255,255,0.12)]"
          >
            <span className="w-1.5 h-1.5 rounded-full bg-zinc-200 shrink-0" />
            <span className="text-xs text-zinc-200 whitespace-nowrap">{toast.text}</span>
            {toast.actionLabel && (
              <button
                type="button"
                onClick={() => {
                  toast.onAction?.()
                  onDismiss()
                }}
                className="px-2.5 py-1 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-medium transition-colors"
              >
                {toast.actionLabel}
              </button>
            )}
            {toast.secondaryLabel && (
              <button
                type="button"
                onClick={() => {
                  toast.onSecondary?.()
                  onDismiss()
                }}
                className="px-2 py-1 rounded-lg bg-[#18181B] hover:bg-zinc-800 text-zinc-400 hover:text-zinc-200 text-[11px] transition-colors"
              >
                {toast.secondaryLabel}
              </button>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
