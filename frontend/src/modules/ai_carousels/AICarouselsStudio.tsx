import React, { useCallback, useEffect, useState } from 'react'
import {
  Calendar,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Loader2,
  Newspaper,
  Radio,
  RefreshCw,
  Send,
  Sparkles,
  Wand2,
  Zap,
} from 'lucide-react'
import { apiRequest } from '../../services/api'
import { sound } from '../../services/sound'

const API_BASE = 'http://127.0.0.1:8765'

type PeriodMode = 'week' | 'month' | 'topic'
type SlideCount = 5 | 6 | 8 | 10

interface NewsItem {
  title: string
  link: string
  summary: string
  source: string
  date: string
}

interface CarouselLatest {
  run_id: string
  slides: string[]
  caption: string
  cover_title: string
  cover_subtitle: string
  engine: string
  period_mode?: PeriodMode
  slide_count?: number
  theme_mode: string
  tg_tag: string
  generated_at: number
}

interface CarouselStateResponse {
  ok: boolean
  generating: boolean
  status_message: string
  settings: {
    brain_mode: 'gemini' | 'local' | 'fast'
    theme_mode: 'auto' | 'lime' | 'orange'
    period_mode?: PeriodMode
    slide_count?: SlideCount
    tg_tag: string
    autopilot_enabled: boolean
    autopilot_interval_hours: 4 | 6 | 8
    owner_chat_id: string
  }
  stats: {
    seen_count: number
    carousels_count: number
  }
  autopilot_running: boolean
  autopilot_next_run: number
  latest: CarouselLatest | null
  news: NewsItem[]
  bot_configured: boolean
}

interface AICarouselsStudioProps {
  onNotify?: (msg: string) => void
}

function getSlideLabel(idx: number, total: number): string {
  const num = String(idx + 1).padStart(2, '0')
  if (idx === 0) return `${num} · Обложка`
  if (idx === total - 1) return `${num} · Итог и CTA`
  return `${num} · Карточка ${idx}`
}

const TOPIC_EXAMPLES = [
  'Что умеет новый Claude 4 и чем он лучше ChatGPT',
  'Новые ИИ-агенты 2026: как заменяют разработчиков',
  'DeepSeek vs ChatGPT: где бесплатный интеллект лучше',
]

export const AICarouselsStudio: React.FC<AICarouselsStudioProps> = React.memo(({ onNotify }) => {
  const [periodMode, setPeriodMode] = useState<PeriodMode>('week')
  const [slideCount, setSlideCount] = useState<SlideCount>(8)
  const [engine, setEngine] = useState<'gemini' | 'local' | 'fast'>('gemini')
  const [themeMode, setThemeMode] = useState<'auto' | 'lime' | 'orange'>('auto')
  const [tgTag, setTgTag] = useState('@obhodpay')
  const [chatId, setChatId] = useState('')
  const [customText, setCustomText] = useState('')

  const [autopilotEnabled, setAutopilotEnabled] = useState(false)
  const [autopilotHours, setAutopilotHours] = useState<4 | 6 | 8>(6)
  const [autopilotNextRun, setAutopilotNextRun] = useState(0)

  const [news, setNews] = useState<NewsItem[]>([])
  const [selectedNewsLink, setSelectedNewsLink] = useState<string | null>(null)
  const [loadingNews, setLoadingNews] = useState(false)

  const [generating, setGenerating] = useState(false)
  const [sendingTg, setSendingTg] = useState(false)
  const [statusMsg, setStatusMsg] = useState('Готов · За неделю · 100% RU + логотипы ИИ')
  const [errorMsg, setErrorMsg] = useState('')
  const [stats, setStats] = useState({ seen_count: 0, carousels_count: 0 })

  const [latest, setLatest] = useState<CarouselLatest | null>(null)
  const [captionDraft, setCaptionDraft] = useState('')
  const [activeSlideIdx, setActiveSlideIdx] = useState(0)
  const [copiedCaption, setCopiedCaption] = useState(false)
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null)

  const loadState = useCallback(async () => {
    try {
      const res = await apiRequest<CarouselStateResponse>('/api/carousels/state')
      if (!res?.ok) return
      setGenerating(Boolean(res.generating))
      setStatusMsg(res.status_message || 'Готов к генерации каруселей')
      setEngine(res.settings.brain_mode || 'gemini')
      setThemeMode(res.settings.theme_mode || 'auto')
      if (res.settings.period_mode) setPeriodMode(res.settings.period_mode)
      if (res.settings.slide_count && [5, 6, 8, 10].includes(res.settings.slide_count)) {
        setSlideCount(res.settings.slide_count)
      }
      setTgTag(res.settings.tg_tag || '@obhodpay')
      setAutopilotEnabled(Boolean(res.settings.autopilot_enabled))
      const h = res.settings.autopilot_interval_hours
      setAutopilotHours(h === 4 || h === 8 ? h : 6)
      setAutopilotNextRun(res.autopilot_next_run || 0)
      if (res.settings.owner_chat_id) setChatId(res.settings.owner_chat_id)
      setStats(res.stats || { seen_count: 0, carousels_count: 0 })
      if (res.news?.length) setNews(res.news)
      if (res.latest) {
        setLatest(res.latest)
        setCaptionDraft(res.latest.caption || '')
      }
    } catch {
      // backend might be booting
    }
  }, [])

  useEffect(() => {
    loadState()
  }, [loadState])

  const saveSettings = async (patch: Record<string, any>) => {
    try {
      const res = await apiRequest<CarouselStateResponse>('/api/carousels/settings', {
        method: 'POST',
        body: JSON.stringify(patch),
      })
      if (res?.ok) {
        setAutopilotEnabled(Boolean(res.settings.autopilot_enabled))
        const h = res.settings.autopilot_interval_hours
        setAutopilotHours(h === 4 || h === 8 ? h : 6)
        setAutopilotNextRun(res.autopilot_next_run || 0)
      }
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось сохранить настройки')
    }
  }

  const handleRefreshNews = async (targetPeriod?: PeriodMode) => {
    const pm = targetPeriod || periodMode
    if (pm === 'topic') return
    sound.playClick()
    setLoadingNews(true)
    setErrorMsg('')
    try {
      const res = await apiRequest<{
        ok: boolean
        items: NewsItem[]
        stats: { seen_count: number; carousels_count: number }
      }>(`/api/carousels/news?limit=12&period_mode=${pm}`)
      setNews(res.items || [])
      if (res.stats) setStats(res.stats)
      setStatusMsg(`Найдено ${res.items?.length || 0} AI-событий (${pm === 'month' ? 'за месяц' : 'за неделю'})`)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка загрузки новостей')
    } finally {
      setLoadingNews(false)
    }
  }

  const handleGenerate = async () => {
    if (generating) return
    if (periodMode === 'topic' && customText.trim().length < 5) {
      setErrorMsg('Введите тему или запрос для карусели (минимум 5 символов)')
      return
    }
    sound.playClick()
    setGenerating(true)
    setErrorMsg('')
    setStatusMsg(
      periodMode === 'topic'
        ? `AI-генерация карусели (${slideCount} слайдов) по вашей теме...`
        : `Подбор новостей (${periodMode === 'month' ? 'за месяц' : 'за неделю'}) + рендер ${slideCount} слайдов...`,
    )
    try {
      const res = await apiRequest<
        CarouselLatest & { ok: boolean; stats?: { seen_count: number; carousels_count: number } }
      >('/api/carousels/generate', {
        method: 'POST',
        body: JSON.stringify({
          mode: periodMode === 'topic' ? 'custom' : 'news',
          period_mode: periodMode,
          slide_count: slideCount,
          engine,
          theme_mode: themeMode,
          tg_tag: tgTag,
          custom_text: periodMode === 'topic' ? customText : '',
          priority_link: periodMode !== 'topic' ? selectedNewsLink : null,
          ignore_seen: false,
        }),
      })
      setLatest(res)
      setCaptionDraft(res.caption || '')
      setActiveSlideIdx(0)
      if (res.stats) setStats(res.stats)
      setStatusMsg(`Готово: ${res.slides?.length || slideCount} слайдов (${res.engine})`)
      sound.playSuccess()
      onNotify?.(`Карусель из ${res.slides?.length || slideCount} слайдов готова!`)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Ошибка генерации карусели')
    } finally {
      setGenerating(false)
    }
  }

  const handleCopyCaption = async () => {
    const txt = captionDraft.trim()
    if (!txt) return
    try {
      await navigator.clipboard.writeText(txt)
      sound.playClick()
      setCopiedCaption(true)
      onNotify?.('Описание карусели скопировано')
      setTimeout(() => setCopiedCaption(false), 1800)
    } catch {
      setErrorMsg('Не удалось скопировать в буфер обмена')
    }
  }

  const handleSendTelegram = async () => {
    if (sendingTg || !latest?.slides?.length) return
    sound.playClick()
    setSendingTg(true)
    setErrorMsg('')
    try {
      const res = await apiRequest<{ ok: boolean; chat_id: string; slides_sent: number }>(
        '/api/carousels/send-telegram',
        {
          method: 'POST',
          body: JSON.stringify({
            chat_id: chatId.trim() || undefined,
            caption: captionDraft,
            run_id: latest.run_id,
          }),
        },
      )
      sound.playSuccess()
      setStatusMsg(`Отправлено ${res.slides_sent} слайдов в Telegram`)
      onNotify?.(`Карусель отправлена в Telegram (${res.slides_sent} слайдов)`)
    } catch (err: any) {
      setErrorMsg(err?.message || 'Не удалось отправить в Telegram')
    } finally {
      setSendingTg(false)
    }
  }

  const slides = latest?.slides || []
  const currentSlideUrl = slides[activeSlideIdx] ? `${API_BASE}${slides[activeSlideIdx]}` : null

  return (
    <div
      className="flex-1 min-h-0 flex gap-3 overflow-hidden text-xs"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* LEFT CONTROLS COLUMN */}
      <div className="w-[322px] shrink-0 flex flex-col gap-2 min-h-0 overflow-y-auto pr-1 nowheel">
        {/* Status strip */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] px-2.5 py-2 space-y-1">
          <div className="flex items-center justify-between gap-2">
            <span className={`font-mono-num text-[10px] truncate ${errorMsg ? 'text-rose-300' : 'text-zinc-300'}`}>
              {errorMsg || statusMsg}
            </span>
            <span className="font-mono-num text-[9.5px] text-zinc-500 shrink-0">
              DB: {stats.seen_count} · #{stats.carousels_count}
            </span>
          </div>
        </div>

        {/* Period Switcher: За неделю / За месяц / Своя тема */}
        <div className="grid grid-cols-3 gap-1 p-0.5 rounded-xl bg-[#09090B] border border-white/[0.08]">
          {(
            [
              { id: 'week', label: 'За неделю', Icon: Newspaper },
              { id: 'month', label: 'За месяц', Icon: Calendar },
              { id: 'topic', label: 'Своя тема', Icon: Wand2 },
            ] as const
          ).map(({ id, label, Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => {
                sound.playClick()
                setPeriodMode(id)
                saveSettings({ period_mode: id })
              }}
              className={`py-1.5 rounded-lg text-[10.5px] font-medium inline-flex items-center justify-center gap-1 transition-colors ${
                periodMode === id
                  ? 'bg-zinc-100 text-zinc-950'
                  : 'text-zinc-400 hover:text-zinc-100'
              }`}
            >
              <Icon className="w-3 h-3" />
              <span>{label}</span>
            </button>
          ))}
        </div>

        {/* Slide Count Selector (5, 6, 8, 10) */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] px-2.5 py-2 flex items-center justify-between gap-2">
          <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
            Слайдов в карусели
          </span>
          <div className="inline-flex items-center gap-1">
            {([5, 6, 8, 10] as const).map((cnt) => (
              <button
                key={cnt}
                type="button"
                onClick={() => {
                  sound.playClick()
                  setSlideCount(cnt)
                  saveSettings({ slide_count: cnt })
                }}
                className={`px-2 py-0.5 rounded-md font-mono-num text-[10.5px] border transition-colors ${
                  slideCount === cnt
                    ? 'bg-zinc-100 text-zinc-950 border-white/30 font-semibold'
                    : 'bg-[#111114] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                }`}
              >
                {cnt}
              </button>
            ))}
          </div>
        </div>

        {/* Source Input Block: Weekly/Monthly RSS Radar OR Custom Topic Generator */}
        {periodMode !== 'topic' ? (
          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                {periodMode === 'month' ? 'Лучшее за 30 дней' : 'Топ-новости за 7 дней'}
              </span>
              <button
                type="button"
                disabled={loadingNews}
                onClick={() => handleRefreshNews()}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[10px] text-zinc-300"
              >
                <RefreshCw className={`w-2.5 h-2.5 ${loadingNews ? 'animate-spin' : ''}`} />
                <span>Обновить</span>
              </button>
            </div>
            {news.length === 0 ? (
              <div className="text-[10px] text-zinc-500 py-2 text-center">
                Нажмите «Сгенерировать» для авто-отбора лучших историй (без корпоративной воды, строго на русском).
              </div>
            ) : (
              <div className="max-h-28 overflow-y-auto space-y-1 pr-0.5 nowheel">
                {news.slice(0, 8).map((item) => {
                  const isPicked = selectedNewsLink === item.link
                  return (
                    <button
                      key={item.link}
                      type="button"
                      onClick={() => {
                        sound.playClick()
                        setSelectedNewsLink(isPicked ? null : item.link)
                      }}
                      className={`w-full text-left px-2 py-1.5 rounded-lg border transition-colors ${
                        isPicked
                          ? 'bg-[#18181B] border-white/30 text-white'
                          : 'bg-[#111114] border-white/[0.05] text-zinc-300 hover:border-white/15'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1 font-mono-num text-[8.5px] text-zinc-500">
                        <span>{item.source}</span>
                        <span>{item.date}</span>
                      </div>
                      <div className="text-[10.5px] leading-snug line-clamp-2 mt-0.5">{item.title}</div>
                    </button>
                  )
                })}
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5">
            <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
              Своя тема для AI-разбора
            </div>
            <textarea
              value={customText}
              onChange={(e) => setCustomText(e.target.value)}
              rows={3}
              placeholder="Например: «Новости про ChatGPT Astra 6.3» или «Что умеет новый Claude 4 и чем он лучше GPT»..."
              className="w-full select-text bg-[#111114] border border-white/10 rounded-lg p-2 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25 resize-none"
            />
            <div className="flex flex-wrap gap-1">
              {TOPIC_EXAMPLES.map((ex) => (
                <button
                  key={ex}
                  type="button"
                  onClick={() => setCustomText(ex)}
                  className="px-1.5 py-0.5 rounded bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.07] text-[9px] text-zinc-400 hover:text-zinc-200 truncate max-w-full"
                >
                  {ex}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Engine & Source Handle */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5">
          <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
            Движок сценария (100% RU)
          </div>
          <div className="grid grid-cols-3 gap-1">
            {(
              [
                { id: 'gemini', label: 'Gemini Pro' },
                { id: 'local', label: 'Local LLM' },
                { id: 'fast', label: 'Авто RU' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  sound.playClick()
                  setEngine(opt.id)
                  saveSettings({ brain_mode: opt.id })
                }}
                className={`py-1.5 px-1.5 rounded-lg text-[10px] font-medium border transition-colors ${
                  engine === opt.id
                    ? 'bg-zinc-100 text-zinc-950 border-white/25'
                    : 'bg-[#111114] text-zinc-400 border-white/[0.07] hover:text-zinc-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5 pt-1">
            <div className="flex items-center gap-1">
              {(
                [
                  { id: 'auto', label: 'Auto', dot: 'bg-zinc-300' },
                  { id: 'lime', label: 'Lime', dot: 'bg-[#B8FF00]' },
                  { id: 'orange', label: 'Alert', dot: 'bg-[#FF5E1A]' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setThemeMode(t.id)
                    saveSettings({ theme_mode: t.id })
                  }}
                  className={`px-2 py-1 rounded-md text-[9.5px] border inline-flex items-center gap-1 ${
                    themeMode === t.id
                      ? 'bg-[#18181B] border-white/25 text-zinc-100'
                      : 'bg-[#111114] border-white/[0.06] text-zinc-500 hover:text-zinc-300'
                  }`}
                >
                  <span className={`w-1.5 h-1.5 rounded-full ${t.dot}`} />
                  {t.label}
                </button>
              ))}
            </div>
            <input
              type="text"
              value={tgTag}
              onChange={(e) => setTgTag(e.target.value)}
              onBlur={() => saveSettings({ tg_tag: tgTag })}
              className="flex-1 min-w-0 select-text bg-[#111114] border border-white/10 rounded-md px-2 py-1 font-mono-num text-[10px] text-zinc-200 focus:outline-none"
              placeholder="@obhodpay"
              title="Источник и вотермарк на всех слайдах"
            />
          </div>
        </div>

        {/* Main Generate Action */}
        <button
          type="button"
          disabled={generating}
          onClick={handleGenerate}
          className="w-full py-2.5 rounded-xl bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 font-semibold text-xs inline-flex items-center justify-center gap-2 transition-colors shadow-lg"
        >
          {generating ? (
            <>
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Генерация {slideCount} слайдов...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-3.5 h-3.5" />
              <span>Сгенерировать карусель ({slideCount} PNG)</span>
            </>
          )}
        </button>

        {/* Autopilot 24/7 Control */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Radio className={`w-3.5 h-3.5 ${autopilotEnabled ? 'text-emerald-400' : 'text-zinc-500'}`} />
              <span className="text-[11px] font-medium text-zinc-200">Автопилот 24/7</span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autopilotEnabled}
              onClick={() => {
                sound.play(autopilotEnabled ? 'toggleOff' : 'toggleOn')
                const next = !autopilotEnabled
                setAutopilotEnabled(next)
                saveSettings({ autopilot_enabled: next, autopilot_interval_hours: autopilotHours })
                onNotify?.(next ? `Автопилот 24/7 включён (каждые ${autopilotHours}ч)` : 'Автопилот 24/7 выключен')
              }}
              className={`relative w-9 h-5 rounded-full border transition-colors ${
                autopilotEnabled
                  ? 'bg-emerald-500/80 border-emerald-400/60'
                  : 'bg-[#18181B] border-white/15'
              }`}
            >
              <span
                className={`absolute top-0.5 w-3.5 h-3.5 rounded-full bg-white transition-transform ${
                  autopilotEnabled ? 'translate-x-4' : 'translate-x-0.5'
                }`}
              />
            </button>
          </div>
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[10px] text-zinc-500">Интервал:</span>
            <div className="flex items-center gap-1">
              {([4, 6, 8] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setAutopilotHours(h)
                    saveSettings({ autopilot_interval_hours: h, autopilot_enabled: autopilotEnabled })
                  }}
                  className={`px-2.5 py-0.5 rounded-md font-mono-num text-[10px] border transition-colors ${
                    autopilotHours === h
                      ? 'bg-zinc-100 text-zinc-950 border-white/25 font-medium'
                      : 'bg-[#111114] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                  }`}
                >
                  {h}ч
                </button>
              ))}
            </div>
          </div>
          {autopilotEnabled && autopilotNextRun > 0 && (
            <div className="font-mono-num text-[9.5px] text-emerald-400/80">
              Следующий выпуск: {new Date(autopilotNextRun * 1000).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
            </div>
          )}
        </div>

        {/* Telegram Delivery */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5">
          <div className="flex items-center gap-1.5">
            <input
              type="text"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              onBlur={() => saveSettings({ owner_chat_id: chatId })}
              placeholder="Telegram Chat ID (авто из бота)"
              className="flex-1 min-w-0 select-text bg-[#111114] border border-white/10 rounded-lg px-2 py-1 font-mono-num text-[10px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none"
            />
          </div>
          <button
            type="button"
            disabled={sendingTg || slides.length === 0}
            onClick={handleSendTelegram}
            className="w-full py-2 rounded-lg bg-[#18181B] hover:bg-zinc-800 disabled:opacity-40 border border-white/15 text-zinc-100 font-medium text-[11px] inline-flex items-center justify-center gap-1.5 transition-colors"
          >
            {sendingTg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Send className="w-3.5 h-3.5" />}
            <span>{sendingTg ? 'Отправка альбома...' : 'Отправить в Telegram-бота'}</span>
          </button>
        </div>
      </div>

      {/* RIGHT GALLERY & CAPTION COLUMN */}
      <div className="flex-1 min-w-0 flex flex-col gap-2 min-h-0 overflow-hidden">
        <div className="flex-1 min-h-0 rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 flex flex-col gap-2 overflow-hidden">
          <div className="flex items-center justify-between gap-2 shrink-0">
            <div className="flex items-center gap-2">
              <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                {slides.length > 0 ? getSlideLabel(activeSlideIdx, slides.length) : 'Галерея слайдов (1080×1350)'}
              </span>
              {latest?.engine && (
                <span className="px-1.5 py-0.5 rounded bg-white/[0.06] border border-white/[0.09] font-mono-num text-[9px] text-zinc-400">
                  {latest.engine}
                </span>
              )}
            </div>
            {slides.length > 0 && (
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setActiveSlideIdx((i) => (i - 1 + slides.length) % slides.length)}
                  className="w-6 h-6 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                </button>
                <span className="font-mono-num text-[10px] text-zinc-400 px-1">
                  {activeSlideIdx + 1} / {slides.length}
                </span>
                <button
                  type="button"
                  onClick={() => setActiveSlideIdx((i) => (i + 1) % slides.length)}
                  className="w-6 h-6 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300"
                >
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
                {currentSlideUrl && (
                  <a
                    href={currentSlideUrl}
                    download={`obhod_slide_${String(activeSlideIdx + 1).padStart(2, '0')}.png`}
                    className="w-6 h-6 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 flex items-center justify-center text-zinc-300 ml-1"
                    title="Скачать PNG"
                  >
                    <Download className="w-3 h-3" />
                  </a>
                )}
              </div>
            )}
          </div>

          {slides.length === 0 ? (
            <div className="flex-1 flex flex-col items-center justify-center text-center gap-2 border border-dashed border-white/[0.07] rounded-xl p-4">
              <Zap className="w-6 h-6 text-zinc-600" />
              <div className="text-xs font-medium text-zinc-300">AI Carousels · ОБХОД AI</div>
              <div className="text-[10.5px] text-zinc-500 max-w-xs leading-relaxed">
                Собирает вирусные AI-истории за неделю/месяц или по вашей теме, переводит на живой русский без обрыва фраз, ставит логотипы нейросетей и бренд @obhodpay.
              </div>
            </div>
          ) : (
            <>
              <div className="flex-1 min-h-0 flex items-center justify-center bg-[#060608] rounded-xl border border-white/[0.06] overflow-hidden p-1.5">
                {currentSlideUrl && (
                  <img
                    src={currentSlideUrl}
                    alt={`Slide ${activeSlideIdx + 1}`}
                    onClick={() => setLightboxUrl(currentSlideUrl)}
                    className="max-h-full max-w-full object-contain rounded-lg cursor-zoom-in shadow-2xl"
                  />
                )}
              </div>

              <div
                style={{ gridTemplateColumns: `repeat(${slides.length}, minmax(0, 1fr))` }}
                className="grid gap-1.5 shrink-0"
              >
                {slides.map((url, idx) => {
                  const active = idx === activeSlideIdx
                  return (
                    <button
                      key={url}
                      type="button"
                      onClick={() => {
                        sound.playClick()
                        setActiveSlideIdx(idx)
                      }}
                      className={`relative aspect-[4/5] rounded-md overflow-hidden border transition-all ${
                        active
                          ? 'border-white/70 ring-1 ring-white/40 scale-[1.03]'
                          : 'border-white/10 opacity-65 hover:opacity-100'
                      }`}
                    >
                      <img
                        src={`${API_BASE}${url}`}
                        alt={`Thumb ${idx + 1}`}
                        loading="lazy"
                        className="w-full h-full object-cover"
                      />
                      <span className="absolute bottom-0.5 right-0.5 px-1 rounded bg-black/75 font-mono-num text-[8px] text-zinc-200">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                    </button>
                  )
                })}
              </div>
            </>
          )}
        </div>

        {/* TikTok Caption + Copy Button */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2 shrink-0 space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
              Описание для TikTok / Reels
            </span>
            <button
              type="button"
              disabled={!captionDraft.trim()}
              onClick={handleCopyCaption}
              className="px-2.5 py-1 rounded-lg bg-[#18181B] hover:bg-zinc-800 disabled:opacity-40 border border-white/10 text-[10px] text-zinc-200 inline-flex items-center gap-1"
            >
              {copiedCaption ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
              <span>{copiedCaption ? 'Скопировано' : 'Копировать описание'}</span>
            </button>
          </div>
          <textarea
            value={captionDraft}
            onChange={(e) => setCaptionDraft(e.target.value)}
            rows={2}
            placeholder="После генерации здесь появится готовое виральное описание с рекламой @obhodpay и хештегами..."
            className="w-full select-text bg-[#111114] border border-white/[0.08] rounded-lg p-1.5 text-[10.5px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none resize-none"
          />
        </div>
      </div>

      {/* Fullscreen Lightbox on slide click */}
      {lightboxUrl && (
        <div
          onClick={() => setLightboxUrl(null)}
          className="fixed inset-0 z-[100] bg-black/85 flex items-center justify-center p-6 cursor-zoom-out"
        >
          <img
            src={lightboxUrl}
            alt="Full slide preview"
            className="max-h-[90vh] max-w-[90vw] object-contain rounded-2xl border border-white/15 shadow-2xl"
          />
        </div>
      )}
    </div>
  )
})
