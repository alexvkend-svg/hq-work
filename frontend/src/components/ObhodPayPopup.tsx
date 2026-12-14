import React, { useEffect, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUpRight, Sparkles, X } from 'lucide-react'

const OBHOD_PAY_URL = 'https://t.me/obhodpaybot'
const INITIAL_DELAY_MS = 12000
const REPEAT_INTERVAL_MS = 150000 // 2.5 minutes

export const ObhodPayPopup: React.FC = () => {
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    const initialTimer = window.setTimeout(() => {
      setVisible(true)
    }, INITIAL_DELAY_MS)

    const repeatTimer = window.setInterval(() => {
      setVisible(true)
    }, REPEAT_INTERVAL_MS)

    return () => {
      window.clearTimeout(initialTimer)
      window.clearInterval(repeatTimer)
    }
  }, [])

  const openBot = () => {
    if (window.hqElectron?.openExternal) {
      window.hqElectron.openExternal(OBHOD_PAY_URL)
    } else {
      window.open(OBHOD_PAY_URL, '_blank', 'noopener,noreferrer')
    }
  }

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          role="button"
          tabIndex={0}
          onClick={openBot}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              openBot()
            }
          }}
          initial={{ opacity: 0, x: 42, y: 12, scale: 0.95 }}
          animate={{ opacity: 1, x: 0, y: 0, scale: 1 }}
          exit={{ opacity: 0, x: 36, scale: 0.95 }}
          transition={{ duration: 0.36, ease: [0.22, 1, 0.36, 1] }}
          style={{
            position: 'fixed',
            right: '24px',
            bottom: '164px',
            left: 'auto',
            zIndex: 9999,
            maxWidth: 'calc(100vw - 48px)',
          }}
          className="w-[304px] rounded-2xl liquid-glass bg-[#0b0d12]/90 border border-white/[0.16] p-3.5 cursor-pointer select-none shadow-[0_24px_60px_rgba(0,0,0,0.68)] hover:border-white/30 transition-colors"
        >
          <div className="relative z-10 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-white/[0.08] border border-white/[0.15] font-mono-num text-[9.5px] font-semibold tracking-wider text-zinc-100 uppercase">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                OBHOD PAY
              </span>
              <button
                type="button"
                aria-label="Закрыть уведомление OBHOD PAY"
                onClick={(e) => {
                  e.stopPropagation()
                  setVisible(false)
                }}
                className="p-1 rounded-full text-zinc-400 hover:text-white hover:bg-white/[0.1] transition-colors"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="space-y-1">
              <div className="text-xs font-semibold text-white leading-snug flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-emerald-300 shrink-0" />
                <span>Пополнение Steam 0%</span>
              </div>
              <p className="text-[11px] text-zinc-300 leading-relaxed">
                Оплата ChatGPT, Spotify, зарубежных подписок и обмен без лишних комиссий.
              </p>
            </div>

            <div className="flex items-center justify-between pt-0.5">
              <span className="font-mono-num text-[10px] text-zinc-400">@obhodpaybot</span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-zinc-100 text-zinc-950 text-[10.5px] font-semibold">
                <span>Открыть</span>
                <ArrowUpRight className="w-3 h-3" />
              </span>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
