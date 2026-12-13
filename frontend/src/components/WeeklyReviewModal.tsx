import React, { useEffect, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Download, RefreshCw, X } from 'lucide-react'
import { WeeklyReview } from '../types'
import { apiRequest } from '../services/api'
import { MorphButton } from './MorphButton'
import { AsciiEdgeEffect } from './AsciiEdgeEffect'
import { exportWeeklyReviewPng } from '../utils/exportWeeklyPng'

interface WeeklyReviewModalProps {
  open: boolean
  onClose: () => void
  userName: string
  initialReview?: WeeklyReview | null
}

export const WeeklyReviewModal: React.FC<WeeklyReviewModalProps> = ({
  open,
  onClose,
  userName,
  initialReview,
}) => {
  const [review, setReview] = useState<WeeklyReview | null>(initialReview || null)

  const refresh = async () => {
    const data = await apiRequest<WeeklyReview>('/api/tracker/weekly-review')
    setReview(data)
  }

  useEffect(() => {
    if (open) {
      refresh().catch(() => {})
    }
  }, [open])

  const maxDayHours = review
    ? Math.max(
        1,
        ...review.daily_breakdown.map((d) => Math.max(d.work_hours, d.wasted_hours)),
      )
    : 1

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-2xl flex items-center justify-center p-6"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ type: 'spring', stiffness: 360, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-3xl max-h-[88vh] overflow-y-auto rounded-2xl bg-[#111114] border border-white/[0.1] shadow-2xl"
          >
            {/* Header Banner with clean edge ASCII */}
            <div className="relative px-7 py-5 border-b border-white/[0.08] flex items-center justify-between overflow-hidden">
              <AsciiEdgeEffect active intensity={0.22} />
              <div className="relative z-10">
                <div className="font-mono-num text-[10px] tracking-widest uppercase text-zinc-500">
                  OBHOD SPACE // WEEKLY REVIEW
                </div>
                <h2 className="text-lg font-semibold text-zinc-100 mt-0.5">
                  Итоги недели — {userName}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                className="relative z-10 w-8 h-8 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {!review ? (
              <div className="p-12 text-center text-xs text-zinc-500 font-mono-num">
                Анализ фоновой телеметрии...
              </div>
            ) : (
              <div className="p-7 space-y-6">
                {/* Main Dot-Matrix KPIs */}
                <div className="grid grid-cols-4 gap-3">
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">В фокусе</div>
                    <div className="font-dot-matrix text-3xl text-white mt-1.5">
                      {review.work_hours}h
                    </div>
                  </div>
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">Продуктивность</div>
                    <div className="font-dot-matrix text-3xl text-white mt-1.5">
                      {review.focus_score}%
                    </div>
                  </div>
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">К прошлой неделе</div>
                    <div
                      className={`font-dot-matrix text-3xl mt-1.5 ${
                        review.prev_week_delta >= 0 ? 'text-zinc-100' : 'text-zinc-400'
                      }`}
                    >
                      {review.prev_week_delta >= 0 ? `+${review.prev_week_delta}%` : `${review.prev_week_delta}%`}
                    </div>
                  </div>
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500">Пиковые часы</div>
                    <div className="font-dot-matrix text-2xl text-zinc-200 mt-2">
                      {review.peak_hours.split(' - ')[0]}
                    </div>
                  </div>
                </div>

                {/* Honest Verdict */}
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl px-4 py-3.5 text-sm text-zinc-200 leading-relaxed">
                  {review.verdict}
                </div>

                {/* Mon-Sun Chart */}
                <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4">
                  <div className="flex items-center justify-between mb-4">
                    <span className="text-[11px] uppercase tracking-wider text-zinc-500 font-mono-num">
                      Пн — Вс: Работа vs Потери
                    </span>
                    <div className="flex items-center gap-4 text-[10px] font-mono-num text-zinc-400">
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-sm bg-zinc-200" /> Работа
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <span className="w-2 h-2 rounded-sm bg-zinc-600" /> Слито
                      </span>
                    </div>
                  </div>
                  <div className="grid grid-cols-7 gap-3 items-end h-32 pt-2">
                    {review.daily_breakdown.map((d) => {
                      const wPct = Math.max(4, Math.round((d.work_hours / maxDayHours) * 100))
                      const lPct = Math.max(4, Math.round((d.wasted_hours / maxDayHours) * 100))
                      return (
                        <div key={d.day} className="flex flex-col items-center gap-2 h-full justify-end">
                          <div className="w-full flex items-end justify-center gap-1 h-24">
                            <div
                              style={{ height: `${wPct}%` }}
                              title={`Работа: ${d.work_hours}h`}
                              className="w-3 rounded-t bg-zinc-200/90"
                            />
                            <div
                              style={{ height: `${lPct}%` }}
                              title={`Слито: ${d.wasted_hours}h`}
                              className="w-3 rounded-t bg-zinc-700"
                            />
                          </div>
                          <span className="font-mono-num text-[11px] text-zinc-500">{d.day}</span>
                        </div>
                      )
                    })}
                  </div>
                </div>

                {/* Top Apps & What to improve */}
                <div className="grid grid-cols-2 gap-4">
                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4 space-y-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono-num">
                      Топ приложений
                    </div>
                    {review.top_apps.length === 0 ? (
                      <div className="text-xs text-zinc-600">Пока нет данных</div>
                    ) : (
                      review.top_apps.slice(0, 5).map((app) => (
                        <div key={app.process} className="flex items-center justify-between text-xs">
                          <span className="text-zinc-300 truncate">{app.process}</span>
                          <span className="font-mono-num text-zinc-400">{app.minutes}m</span>
                        </div>
                      ))
                    )}
                  </div>

                  <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-4 space-y-2.5">
                    <div className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono-num">
                      Что подтянуть
                    </div>
                    <div className="space-y-2 text-xs text-zinc-300 leading-snug">
                      {(review.weak_spots || review.recommendations).map((item, idx) => (
                        <div key={idx}>· {item}</div>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Footer Actions */}
                <div className="flex items-center justify-between pt-2 border-t border-white/[0.08]">
                  <MorphButton
                    label="Обновить данные"
                    variant="secondary"
                    icon={<RefreshCw className="w-3.5 h-3.5" />}
                    onAction={refresh}
                  />
                  <MorphButton
                    label="Экспорт карточки 9:16 PNG"
                    icon={<Download className="w-3.5 h-3.5" />}
                    onAction={() => exportWeeklyReviewPng(review, userName)}
                  />
                </div>
              </div>
            )}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
