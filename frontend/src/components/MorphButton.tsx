import React, { useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { sound } from '../services/sound'

interface MorphButtonProps {
  label: string
  doneLabel?: string
  onAction: () => Promise<void> | void
  variant?: 'primary' | 'secondary'
  icon?: React.ReactNode
  disabled?: boolean
  className?: string
}

type Phase = 'idle' | 'loading' | 'success'

export const MorphButton: React.FC<MorphButtonProps> = ({
  label,
  doneLabel,
  onAction,
  variant = 'primary',
  icon,
  disabled = false,
  className = '',
}) => {
  const [phase, setPhase] = useState<Phase>('idle')

  const handleClick = async (e: React.MouseEvent) => {
    e.stopPropagation()
    if (phase !== 'idle' || disabled) return
    sound.playClick()
    setPhase('loading')
    try {
      await onAction()
      setPhase('success')
      sound.playSuccess()
      setTimeout(() => {
        setPhase('idle')
      }, 650)
    } catch {
      setPhase('idle')
    }
  }

  const isCompact = phase === 'loading' || phase === 'success'

  const baseStyles =
    variant === 'primary'
      ? 'bg-zinc-100 text-zinc-950 hover:bg-white border border-white/20'
      : 'bg-[#18181B] text-zinc-200 hover:bg-zinc-800 border border-white/10'

  // NO framer-motion `layout` prop and NO `transition-transform` so button stays locked to card during drag/zoom
  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || phase !== 'idle'}
      className={`relative h-[32px] inline-flex items-center justify-center rounded-full text-xs font-medium tracking-tight select-none overflow-hidden disabled:opacity-45 ${
        isCompact ? 'w-[32px] px-0' : 'px-3.5'
      } ${baseStyles} ${className}`}
    >
      <AnimatePresence mode="wait" initial={false}>
        {phase === 'idle' && (
          <motion.span
            key="idle"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
            className="inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            {icon}
            <span>{label}</span>
          </motion.span>
        )}

        {phase === 'loading' && (
          <motion.svg
            key="loading"
            viewBox="0 0 24 24"
            className="w-4 h-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke="currentColor"
              strokeOpacity="0.22"
              strokeWidth="2.2"
            />
            <motion.circle
              cx="12"
              cy="12"
              r="9"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeDasharray="56.5"
              initial={{ strokeDashoffset: 56.5, rotate: -90 }}
              animate={{ strokeDashoffset: 12, rotate: 270 }}
              transition={{ duration: 0.55, ease: 'easeInOut', repeat: Infinity }}
              style={{ transformOrigin: '12px 12px' }}
            />
          </motion.svg>
        )}

        {phase === 'success' && (
          <motion.svg
            key="success"
            viewBox="0 0 24 24"
            className="w-4 h-4"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.12 }}
          >
            <motion.path
              d="M5 12.5L9.5 17L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeDasharray="24"
              initial={{ strokeDashoffset: 24 }}
              animate={{ strokeDashoffset: 0 }}
              transition={{ duration: 0.25, ease: 'easeOut' }}
            />
          </motion.svg>
        )}
      </AnimatePresence>
      {doneLabel && phase === 'success' ? <span className="sr-only">{doneLabel}</span> : null}
    </button>
  )
}
