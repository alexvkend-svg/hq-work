import React, { useEffect, useState } from 'react'
import { Download, RefreshCw, X } from 'lucide-react'
import { WeeklyReview, WorkspaceNode } from '../../types'
import { apiRequest } from '../../services/api'
import { MorphButton } from '../MorphButton'
import { exportWeeklyReviewPng } from '../../utils/exportWeeklyPng'

interface WeeklyBranchNodeCardProps {
  node: WorkspaceNode
  userName: string
  initialReview?: WeeklyReview | null
  onClose: (nodeId: string) => void
}

export const WeeklyBranchNodeCard: React.FC<WeeklyBranchNodeCardProps> = ({
  node,
  userName,
  initialReview,
  onClose,
}) => {
  const [review, setReview] = useState<WeeklyReview | null>(initialReview || null)

  const refresh = async () => {
    const data = await apiRequest<WeeklyReview>('/api/tracker/weekly-review')
    setReview(data)
  }

  useEffect(() => {
    refresh().catch(() => {})
  }, [])

  const maxDayHours = review
    ? Math.max(1, ...review.daily_breakdown.map((d) => Math.max(d.work_hours, d.wasted_hours)))
    : 1

  return (
    <div
      className="flex flex-col gap-3 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between gap-2 shrink-0">
        <div className="font-mono-num text-[10px] tracking-widest uppercase text-zinc-500">
          OBHOD SPACE // WEEKLY REVIEW · {userName}
        </div>
        <button
          type="button"
          onClick={() => onClose(node.id)}
          title="Закрыть ветку"
          className="w-6 h-6 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-zinc-100"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {!review ? (
        <div className="flex-1 flex items-center justify-center text-xs text-zinc-500 font-mono-num">
          Анализ фоновой телеметрии...
        </div>
      ) : (
        <div className="flex-1 min-h-0 overflow-y-auto nowheel space-y-3 pr-1">
          <div className="grid grid-cols-4 gap-2">
            <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3">
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500">В фокусе</div>
              <div className="font-dot-matrix text-2xl text-white mt-1">{review.work_hours}h</div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3">
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500">Продуктивность</div>
              <div className="font-dot-matrix text-2xl text-white mt-1">{review.focus_score}%</div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3">
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500">К прошлой</div>
              <div
                className={`font-dot-matrix text-2xl mt-1 ${
                  review.prev_week_delta >= 0 ? 'text-zinc-100' : 'text-zinc-400'
                }`}
              >
                {review.prev_week_delta >= 0 ? `+${review.prev_week_delta}%` : `${review.prev_week_delta}%`}
              </div>
            </div>
            <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3">
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500">Пиковые часы</div>
              <div className="font-dot-matrix text-lg text-zinc-200 mt-1.5">
                {review.peak_hours.split(' - ')[0]}
              </div>
            </div>
          </div>

          <div className="bg-[#09090B] border border-white/[0.08] rounded-xl px-3.5 py-2.5 text-xs text-zinc-200 leading-relaxed">
            {review.verdict}
          </div>

          <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3">
            <div className="flex items-center justify-between mb-3">
              <span className="text-[10px] uppercase tracking-wider text-zinc-500 font-mono-num">
                Пн — Вс: Работа vs Потери
              </span>
              <div className="flex items-center gap-3 text-[10px] font-mono-num text-zinc-400">
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-zinc-200" /> Работа
                </span>
                <span className="inline-flex items-center gap-1">
                  <span className="w-2 h-2 rounded-sm bg-zinc-600" /> Слито
                </span>
              </div>
            </div>
            <div className="grid grid-cols-7 gap-2 items-end h-24 pt-1">
              {review.daily_breakdown.map((d) => {
                const wPct = Math.max(5, Math.round((d.work_hours / maxDayHours) * 100))
                const lPct = Math.max(5, Math.round((d.wasted_hours / maxDayHours) * 100))
                return (
                  <div key={d.day} className="flex flex-col items-center gap-1.5 h-full justify-end">
                    <div className="w-full flex items-end justify-center gap-1 h-18">
                      <div
                        style={{ height: `${wPct}%` }}
                        title={`Работа: ${d.work_hours}h`}
                        className="w-2.5 rounded-t bg-zinc-200/90"
                      />
                      <div
                        style={{ height: `${lPct}%` }}
                        title={`Слито: ${d.wasted_hours}h`}
                        className="w-2.5 rounded-t bg-zinc-700"
                      />
                    </div>
                    <span className="font-mono-num text-[10px] text-zinc-500">{d.day}</span>
                  </div>
                )
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3 space-y-1.5">
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500 font-mono-num">
                Топ приложений
              </div>
              {review.top_apps.length === 0 ? (
                <div className="text-[11px] text-zinc-600">Пока нет данных</div>
              ) : (
                review.top_apps.slice(0, 5).map((app) => (
                  <div key={app.process} className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300 truncate">{app.process}</span>
                    <span className="font-mono-num text-zinc-400">{app.minutes}m</span>
                  </div>
                ))
              )}
            </div>

            <div className="bg-[#09090B] border border-white/[0.08] rounded-xl p-3 space-y-1.5">
              <div className="text-[9.5px] uppercase tracking-wider text-zinc-500 font-mono-num">
                Что подтянуть
              </div>
              <div className="space-y-1 text-[11px] text-zinc-300 leading-snug">
                {(review.weak_spots || review.recommendations).map((item, idx) => (
                  <div key={idx}>· {item}</div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {review && (
        <div className="flex items-center justify-between pt-2 border-t border-white/[0.08] shrink-0">
          <MorphButton
            label="Обновить"
            variant="secondary"
            icon={<RefreshCw className="w-3 h-3" />}
            onAction={refresh}
          />
          <MorphButton
            label="Экспорт 9:16 PNG"
            icon={<Download className="w-3 h-3" />}
            onAction={() => exportWeeklyReviewPng(review, userName)}
          />
        </div>
      )}
    </div>
  )
}
