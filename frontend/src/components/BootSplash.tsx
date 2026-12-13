import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { checkBackendReady } from '../services/api'
import { AsciiEdgeEffect } from './AsciiEdgeEffect'

interface BootSplashProps {
  onReady: () => void
}

const MIN_SPLASH_MS = 3200

const STAGES = [
  { threshold: 35, label: 'Инициализация OBHOD Core...' },
  { threshold: 72, label: 'Запуск локального ядра...' },
  { threshold: 100, label: 'Сборка паутины...' },
]

export const BootSplash: React.FC<BootSplashProps> = ({ onReady }) => {
  const [visible, setVisible] = useState(true)
  const [progress, setProgress] = useState(4)
  const [backendOk, setBackendOk] = useState(false)

  useEffect(() => {
    let alive = true
    const startMs = performance.now()

    const poll = async () => {
      const ok = await checkBackendReady()
      if (alive && ok) setBackendOk(true)
    }
    poll()
    const pollTimer = window.setInterval(poll, 350)

    const progTimer = window.setInterval(() => {
      const elapsed = performance.now() - startMs
      const timeFrac = Math.min(1, elapsed / MIN_SPLASH_MS)
      setProgress((prev) => {
        if (elapsed >= MIN_SPLASH_MS && backendOk) {
          return 100
        }
        // Smooth progression over the guaranteed 3.2s window
        const target = backendOk
          ? Math.min(96, Math.round(timeFrac * 96))
          : Math.min(82, Math.round(timeFrac * 82))
        return Math.max(prev, target)
      })
    }, 60)

    return () => {
      alive = false
      window.clearInterval(pollTimer)
      window.clearInterval(progTimer)
    }
  }, [backendOk])

  useEffect(() => {
    if (progress >= 100) {
      const t = window.setTimeout(() => {
        setVisible(false)
        window.setTimeout(onReady, 400)
      }, 140)
      return () => window.clearTimeout(t)
    }
  }, [progress, onReady])

  const statusText =
    STAGES.find((s) => progress <= s.threshold)?.label || 'Сборка паутины...'

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] bg-[#09090B] flex flex-col items-center justify-center overflow-hidden select-none"
        >
          <AsciiEdgeEffect active intensity={0.24} />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="relative z-10 flex flex-col items-center gap-5 w-80"
          >
            {/* Geometric O Monogram + OBHOD SPACE */}
            <div className="flex flex-col items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-[#111114] border border-white/[0.16] flex items-center justify-center shadow-[0_0_32px_rgba(255,255,255,0.06)]">
                <div className="w-6 h-6 rounded-full border-[3.5px] border-zinc-200 flex items-center justify-center">
                  <span className="w-1.5 h-1.5 rounded-full bg-zinc-200" />
                </div>
              </div>
              <div className="text-2xl font-semibold tracking-[0.26em] text-zinc-100">
                OBHOD SPACE
              </div>
            </div>

            <div className="w-full space-y-2">
              <div className="w-full h-[2px] rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  style={{ width: `${progress}%` }}
                  className="h-full bg-zinc-100 transition-all duration-150"
                />
              </div>
              <div className="flex items-center justify-between text-[10.5px]">
                <span className="text-zinc-400 font-mono-num">{statusText}</span>
                <span className="font-dot-matrix text-zinc-300">{progress}%</span>
              </div>
            </div>
          </motion.div>

          <div className="absolute bottom-7 left-1/2 -translate-x-1/2 z-10 font-mono-num text-xs tracking-[0.28em] text-zinc-400 uppercase">
            by OBHOD STUDIO
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
