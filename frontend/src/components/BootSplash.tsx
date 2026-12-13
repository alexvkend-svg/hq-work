import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { checkBackendReady } from '../services/api'
import { AsciiEdgeEffect } from './AsciiEdgeEffect'

interface BootSplashProps {
  onReady: () => void
}

const STAGES = [
  { threshold: 32, label: 'Запуск локального ядра...' },
  { threshold: 68, label: 'Проверка модулей...' },
  { threshold: 100, label: 'Подготовка паутины...' },
]

export const BootSplash: React.FC<BootSplashProps> = ({ onReady }) => {
  const [visible, setVisible] = useState(true)
  const [progress, setProgress] = useState(14)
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
      setProgress((prev) => {
        if (backendOk || elapsed > 2800) {
          return Math.min(100, prev + 16)
        }
        return Math.min(82, prev + 6)
      })
    }, 80)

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
        window.setTimeout(onReady, 380)
      }, 160)
      return () => window.clearTimeout(t)
    }
  }, [progress, onReady])

  const statusText =
    STAGES.find((s) => progress <= s.threshold)?.label || 'Подготовка паутины...'

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1, scale: 1 }}
          exit={{ opacity: 0, scale: 1.03 }}
          transition={{ duration: 0.38, ease: [0.22, 1, 0.36, 1] }}
          className="fixed inset-0 z-[100] bg-[#09090B] flex flex-col items-center justify-center overflow-hidden select-none"
        >
          <AsciiEdgeEffect active intensity={0.22} />

          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            transition={{ type: 'spring', stiffness: 320, damping: 28 }}
            className="relative z-10 flex flex-col items-center gap-4 w-72"
          >
            <div className="flex items-center gap-2.5">
              <span className="w-2.5 h-2.5 rounded-full bg-zinc-100 shadow-[0_0_16px_rgba(255,255,255,0.4)]" />
              <span className="text-xl font-semibold tracking-[0.22em] text-zinc-100">
                HQ WORK
              </span>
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

          <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 font-mono-num text-[10.5px] tracking-[0.24em] text-zinc-500/80 uppercase">
            by OBHOD team
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
