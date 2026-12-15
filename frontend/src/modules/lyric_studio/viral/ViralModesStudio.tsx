import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  Search,
  Sparkles,
  Upload,
} from 'lucide-react'
import { api, RenderStatus, SearchTrackItem, TrackLoadedResponse } from '../api'
import { apiRequest } from '../../../services/api'
import { sound } from '../../../services/sound'
import { IosPhoneStage } from './IosPhoneStage'
import { TelegramPushEditor } from './TelegramPushBanner'
import {
  buildDefaultMonthConfig,
  DEFAULT_DND_CONFIG,
  DEFAULT_SHAZAM_CONFIG,
  DndModeConfig,
  getViralTotalDuration,
  MonthTrackConfig,
  MufflePreset,
  ShazamPovConfig,
  TelegramPushConfig,
  ViralModeId,
} from './viralTypes'

const API_BASE = 'http://127.0.0.1:8765'

function resolveAudioUrl(url?: string): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('blob:')) return url
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

function parseMmSs(raw: string): number {
  const clean = raw.trim()
  if (clean.includes(':')) {
    const [m, s] = clean.split(':')
    return Math.max(0, (Number(m) || 0) * 60 + (Number(s) || 0))
  }
  return Math.max(0, Number(clean) || 0)
}

interface ViralModesStudioProps {
  mode: ViralModeId
  isActive: boolean
  telegramPush: TelegramPushConfig
  onTelegramPushChange: (next: TelegramPushConfig) => void
  onRenderDone: (filename: string) => void
  onNotify?: (msg: string) => void
}

export const ViralModesStudio: React.FC<ViralModesStudioProps> = React.memo(
  ({ mode, isActive, telegramPush, onTelegramPushChange, onRenderDone, onNotify }) => {
    const [monthConfig, setMonthConfig] = useState<MonthTrackConfig>(() => buildDefaultMonthConfig())
    const [shazamConfig, setShazamConfig] = useState<ShazamPovConfig>(() => ({ ...DEFAULT_SHAZAM_CONFIG }))
    const [dndConfig, setDndConfig] = useState<DndModeConfig>(() => ({ ...DEFAULT_DND_CONFIG }))
    const [activeMonthIdx, setActiveMonthIdx] = useState(0)

    // Track Search / Upload state
    const [platform, setPlatform] = useState<'ytmusic' | 'soundcloud' | 'url'>('ytmusic')
    const [searchQuery, setSearchQuery] = useState('')
    const [searching, setSearching] = useState(false)
    const [loadingTrack, setLoadingTrack] = useState(false)
    const [searchResults, setSearchResults] = useState<SearchTrackItem[]>([])
    const [statusMsg, setStatusMsg] = useState('Готов · 1080×1920 @ 60fps Apple Engine')
    const [errorMsg, setErrorMsg] = useState('')

    // Live 60fps preview playback + Web Audio DSP
    const [playing, setPlaying] = useState(false)
    const [timeSec, setTimeSec] = useState(0)
    const rafRef = useRef<number>(0)
    const lastTsRef = useRef<number>(0)
    const timeRef = useRef<number>(0)
    timeRef.current = timeSec

    const audioElRef = useRef<HTMLAudioElement | null>(null)
    const audioCtxRef = useRef<AudioContext | null>(null)
    const lpNodeRef = useRef<BiquadFilterNode | null>(null)
    const gainNodeRef = useRef<GainNode | null>(null)
    const loadedSrcRef = useRef<string>('')

    // Render Job state
    const [renderJob, setRenderJob] = useState<RenderStatus | null>(null)

    const totalDurationSec = getViralTotalDuration(mode, monthConfig, shazamConfig, dndConfig)

    // Pause playback when switching away from this tab
    useEffect(() => {
      if (!isActive && playing) {
        setPlaying(false)
      }
    }, [isActive, playing])

    // Cleanup audio on unmount
    useEffect(() => {
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
        if (audioElRef.current) {
          audioElRef.current.pause()
          audioElRef.current.src = ''
        }
        try {
          audioCtxRef.current?.close()
        } catch {
          // ignore
        }
      }
    }, [])

    const ensureAudioGraph = useCallback(() => {
      if (!audioElRef.current) {
        const el = document.createElement('audio')
        el.crossOrigin = 'anonymous'
        el.preload = 'auto'
        audioElRef.current = el
      }
      if (!audioCtxRef.current) {
        const Ctx = window.AudioContext || (window as any).webkitAudioContext
        const ctx = new Ctx()
        const src = ctx.createMediaElementSource(audioElRef.current)
        const lp = ctx.createBiquadFilter()
        lp.type = 'lowpass'
        lp.frequency.value = 20000
        const gain = ctx.createGain()
        gain.gain.value = 1.0
        src.connect(lp)
        lp.connect(gain)
        gain.connect(ctx.destination)
        audioCtxRef.current = ctx
        lpNodeRef.current = lp
        gainNodeRef.current = gain
      }
      if (audioCtxRef.current.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {})
      }
    }, [])

    const syncLiveAudioAt = useCallback(
      (t: number, isPlayingNow: boolean) => {
        const el = audioElRef.current
        if (!isPlayingNow) {
          el?.pause()
          return
        }

        let targetUrl = ''
        let targetAudioTime = 0
        let lpFreq = 20000
        let gainVal = 1.0

        if (mode === 'shazam') {
          targetUrl = resolveAudioUrl(shazamConfig.audioUrl)
          targetAudioTime = (shazamConfig.startSec || 0) + t
          if (t < shazamConfig.revealTimeSec) {
            const p = shazamConfig.mufflePreset
            lpFreq = p === 'light' ? 950 : p === 'heavy' ? 420 : 650
            gainVal = p === 'light' ? 0.8 : p === 'heavy' ? 0.62 : 0.72
          }
        } else if (mode === 'dnd') {
          targetUrl = resolveAudioUrl(dndConfig.audioUrl)
          targetAudioTime = (dndConfig.startSec || 0) + t
          const rs = dndConfig.rampStartSec
          const re = Math.max(rs + 0.4, dndConfig.rampEndSec)
          const sv = dndConfig.startVolumePct / 100
          const tv = dndConfig.targetVolumePct / 100
          gainVal = t <= rs ? sv : t >= re ? tv : sv + ((tv - sv) * (t - rs)) / (re - rs)
        } else {
          const intro = Math.max(0, monthConfig.introSec || 0)
          const clip = Math.max(0.6, monthConfig.clipDurationSec || 1.6)
          if (t >= intro) {
            const rel = t - intro
            const idx = Math.min(monthConfig.months.length - 1, Math.floor(rel / clip))
            const slot = monthConfig.months[idx]
            targetUrl = resolveAudioUrl(slot?.audioUrl)
            targetAudioTime = (slot?.startSec || 0) + (rel - idx * clip)
          }
        }

        if (!targetUrl) {
          el?.pause()
          return
        }

        ensureAudioGraph()
        const audio = audioElRef.current!
        const ctx = audioCtxRef.current!
        if (lpNodeRef.current) lpNodeRef.current.frequency.setTargetAtTime(lpFreq, ctx.currentTime, 0.02)
        if (gainNodeRef.current) gainNodeRef.current.gain.setTargetAtTime(gainVal, ctx.currentTime, 0.02)

        if (loadedSrcRef.current !== targetUrl) {
          loadedSrcRef.current = targetUrl
          audio.src = targetUrl
          audio.currentTime = Math.max(0, targetAudioTime)
          audio.play().catch(() => {})
        } else {
          if (Math.abs(audio.currentTime - targetAudioTime) > 0.32) {
            audio.currentTime = Math.max(0, targetAudioTime)
          }
          if (audio.paused) {
            audio.play().catch(() => {})
          }
        }
      },
      [mode, shazamConfig, dndConfig, monthConfig, ensureAudioGraph],
    )

    // 60fps deterministic preview ticker
    useEffect(() => {
      if (!playing) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
        syncLiveAudioAt(timeRef.current, false)
        return
      }
      lastTsRef.current = performance.now()
      const step = (now: number) => {
        const dt = Math.min(0.05, Math.max(0, (now - lastTsRef.current) / 1000))
        lastTsRef.current = now
        let next = timeRef.current + dt
        if (next >= totalDurationSec) {
          next = 0
        }
        timeRef.current = next
        setTimeSec(next)
        syncLiveAudioAt(next, true)
        rafRef.current = requestAnimationFrame(step)
      }
      rafRef.current = requestAnimationFrame(step)
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
      }
    }, [playing, totalDurationSec, syncLiveAudioAt])

    // Poll render job status
    useEffect(() => {
      if (!renderJob || renderJob.status === 'done' || renderJob.status === 'error') return
      const timer = window.setInterval(async () => {
        try {
          const next = await apiRequest<RenderStatus>(`/api/lyric/viral/status/${renderJob.jobId}`)
          setRenderJob(next)
          if (next.status === 'done') {
            sound.playSuccess()
            const fname = next.outputUrl ? next.outputUrl.split('/').pop() || 'ios_video.mp4' : 'ios_video.mp4'
            onRenderDone(fname)
            onNotify?.(`MP4 готов (1080×1920 · 60fps): ${fname}`)
          } else if (next.status === 'error') {
            setErrorMsg(next.error || 'Ошибка рендера MP4')
          }
        } catch {
          // ignore
        }
      }, 800)
      return () => window.clearInterval(timer)
    }, [renderJob?.jobId, renderJob?.status, onRenderDone, onNotify])

    const applyLoadedTrack = (track: TrackLoadedResponse) => {
      const startSec = Math.round((track.suggestedDropStartMs || 0) / 1000)
      if (mode === 'shazam') {
        setShazamConfig((prev) => ({
          ...prev,
          trackId: track.trackId,
          audioUrl: track.fullAudioUrl,
          coverUrl: track.coverUrl || prev.coverUrl,
          title: track.title || prev.title,
          artist: track.artist || prev.artist,
          startSec,
        }))
      } else if (mode === 'dnd') {
        setDndConfig((prev) => ({
          ...prev,
          trackId: track.trackId,
          audioUrl: track.fullAudioUrl,
          coverUrl: track.coverUrl || prev.coverUrl,
          title: track.title || prev.title,
          artist: track.artist || prev.artist,
          startSec,
        }))
      } else {
        setMonthConfig((prev) => {
          const nextMonths = [...prev.months]
          const cur = nextMonths[activeMonthIdx]
          if (cur) {
            nextMonths[activeMonthIdx] = {
              ...cur,
              trackId: track.trackId,
              audioUrl: track.fullAudioUrl,
              coverUrl: track.coverUrl || cur.coverUrl,
              title: track.title || cur.title,
              artist: track.artist || cur.artist,
              startSec,
            }
          }
          return { ...prev, months: nextMonths }
        })
      }
      setStatusMsg(`Загружен трек: ${track.title} — ${track.artist}`)
      sound.playSuccess()
    }

    const handleSearchTracks = async (e: React.FormEvent) => {
      e.preventDefault()
      const q = searchQuery.trim()
      if (!q) return
      setErrorMsg('')
      setSearching(true)
      try {
        if (platform === 'url' || /^https?:\/\//i.test(q)) {
          setSearchResults([])
          setLoadingTrack(true)
          const loaded = await api.downloadTrack({ url: q })
          applyLoadedTrack(loaded)
        } else {
          const items = await api.searchTracks(q, platform)
          setSearchResults(items)
          if (!items.length) setStatusMsg('Треки не найдены')
        }
      } catch (err: any) {
        setErrorMsg(err?.message || 'Ошибка поиска трека')
      } finally {
        setSearching(false)
        setLoadingTrack(false)
      }
    }

    const handlePickResult = async (item: SearchTrackItem) => {
      setSearchResults([])
      setErrorMsg('')
      setLoadingTrack(true)
      setStatusMsg(`Загрузка: ${item.title}...`)
      try {
        const loaded = await api.downloadTrack({
          url: item.webpageUrl,
          title: item.title,
          artist: item.artist,
          thumbnail: item.thumbnail,
        })
        applyLoadedTrack(loaded)
      } catch (err: any) {
        setErrorMsg(err?.message || 'Ошибка загрузки трека')
      } finally {
        setLoadingTrack(false)
      }
    }

    const handleUploadAudio = async (file: File | null) => {
      if (!file) return
      setErrorMsg('')
      setLoadingTrack(true)
      setStatusMsg(`Импорт ${file.name}...`)
      try {
        const loaded = await api.uploadTrack(file)
        applyLoadedTrack(loaded)
      } catch (err: any) {
        setErrorMsg(err?.message || 'Ошибка загрузки аудио')
      } finally {
        setLoadingTrack(false)
      }
    }

    const handleUploadCover = async (file: File | null) => {
      if (!file) return
      try {
        const uploaded = await api.uploadBackground(file)
        if (mode === 'shazam') setShazamConfig((p) => ({ ...p, coverUrl: uploaded.url }))
        else if (mode === 'dnd') setDndConfig((p) => ({ ...p, coverUrl: uploaded.url }))
        else {
          setMonthConfig((p) => {
            const next = [...p.months]
            if (next[activeMonthIdx]) next[activeMonthIdx] = { ...next[activeMonthIdx], coverUrl: uploaded.url }
            return { ...p, months: next }
          })
        }
        sound.playClick()
      } catch (err: any) {
        setErrorMsg(err?.message || 'Не удалось загрузить обложку')
      }
    }

    const handleCopyArtistToAllMonths = () => {
      sound.playClick()
      const src = monthConfig.months[activeMonthIdx] || monthConfig.months[0]
      if (!src) return
      setMonthConfig((prev) => ({
        ...prev,
        months: prev.months.map((m, idx) => ({
          ...m,
          artist: src.artist,
          audioUrl: m.audioUrl || src.audioUrl,
          trackId: m.trackId || src.trackId,
          coverUrl: m.coverUrl || src.coverUrl,
          startSec: m.audioUrl ? m.startSec : Math.max(0, (src.startSec || 10) + idx * 5),
        })),
      }))
      onNotify?.(`Артист «${src.artist}» и демо-дропы применены ко всем 12 месяцам`)
    }

    const handleStartRender = async () => {
      setErrorMsg('')
      setPlaying(false)
      sound.playClick()
      const cfg = mode === 'month' ? monthConfig : mode === 'shazam' ? shazamConfig : dndConfig
      try {
        const job = await apiRequest<RenderStatus>('/api/lyric/viral/render', {
          method: 'POST',
          body: JSON.stringify({
            mode,
            fps: 60,
            crf: 17,
            preset: 'slow',
            config: cfg,
            telegramPush,
          }),
        })
        setRenderJob(job)
      } catch (err: any) {
        setErrorMsg(err?.message || 'Не удалось запустить 60fps рендер')
      }
    }

    const isRendering = renderJob && (renderJob.status === 'queued' || renderJob.status === 'rendering')
    const activeSlot = monthConfig.months[activeMonthIdx] || monthConfig.months[0]

    return (
      <div className="flex-1 min-h-0 flex gap-3 overflow-hidden text-xs">
        {/* LEFT CONTROL PANEL */}
        <div className="flex-1 min-w-0 flex flex-col gap-2 min-h-0 overflow-y-auto pr-1 nowheel">
          {/* Status bar */}
          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] px-2.5 py-1.5 flex items-center justify-between gap-2 shrink-0">
            <span className={`font-mono-num text-[10px] truncate ${errorMsg ? 'text-rose-300' : 'text-zinc-300'}`}>
              {errorMsg || statusMsg}
            </span>
            <span className="font-mono-num text-[9.5px] text-zinc-500 shrink-0">
              1080×1920 · 60fps
            </span>
          </div>

          {/* Universal Track Search / Upload Bar */}
          <div className="relative rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5 shrink-0">
            <div className="flex items-center justify-between text-[9.5px] font-mono-num text-zinc-500">
              <span>
                {mode === 'month'
                  ? `ТРЕК ДЛЯ СЛОТА: ${activeSlot?.month.toUpperCase()}`
                  : 'ИСТОЧНИК ТРЕКА (YOUTUBE / URL / MP3 / WAV)'}
              </span>
              <div className="flex items-center gap-1.5">
                <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-200">
                  <Upload className="w-2.5 h-2.5" />
                  <span>MP3/WAV</span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.m4a,.flac,.ogg,audio/*"
                    className="hidden"
                    onChange={(e) => handleUploadAudio(e.target.files?.[0] || null)}
                  />
                </label>
                <label className="cursor-pointer inline-flex items-center gap-1 px-2 py-0.5 rounded bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-200">
                  <ImageIcon className="w-2.5 h-2.5" />
                  <span>Обложка</span>
                  <input
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleUploadCover(e.target.files?.[0] || null)}
                  />
                </label>
              </div>
            </div>

            <form onSubmit={handleSearchTracks} className="flex items-center gap-1.5">
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as any)}
                className="h-7 rounded-lg bg-[#111114] border border-white/10 px-1.5 text-[10px] text-zinc-200 focus:outline-none"
              >
                <option value="ytmusic">YouTube</option>
                <option value="soundcloud">SoundCloud</option>
                <option value="url">URL</option>
              </select>
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Поиск трека, артиста или ссылка..."
                className="flex-1 h-7 select-text rounded-lg bg-[#111114] border border-white/10 px-2 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
              <button
                type="submit"
                disabled={searching || loadingTrack}
                className="h-7 px-2.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 font-medium text-[10.5px] inline-flex items-center gap-1 disabled:opacity-45"
              >
                {searching || loadingTrack ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                <span>Найти</span>
              </button>
            </form>

            {searchResults.length > 0 && (
              <div className="rounded-lg bg-[#111114] border border-white/15 p-1 max-h-36 overflow-y-auto space-y-0.5">
                {searchResults.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handlePickResult(item)}
                    className="w-full text-left px-2 py-1 rounded hover:bg-white/[0.06] flex items-center justify-between gap-2"
                  >
                    <div className="min-w-0">
                      <div className="text-[10.5px] text-zinc-100 truncate">{item.title}</div>
                      <div className="text-[9.5px] text-zinc-500 truncate">{item.artist}</div>
                    </div>
                    <span className="font-mono-num text-[9.5px] text-zinc-400 shrink-0">
                      {item.durationSec ? fmtSec(item.durationSec) : ''}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* MODE 1 CONTROLS: Месяц = Трек */}
          {mode === 'month' && (
            <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                  Настройки «Месяц = Трек»
                </span>
                <button
                  type="button"
                  onClick={handleCopyArtistToAllMonths}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[9.5px] text-zinc-200"
                >
                  <Copy className="w-2.5 h-2.5" />
                  <span>Скопировать артиста / демо на 12</span>
                </button>
              </div>

              <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                <span>Верхний заголовок хука (редактируемый)</span>
                <input
                  type="text"
                  value={monthConfig.topTitle}
                  onChange={(e) => setMonthConfig((p) => ({ ...p, topTitle: e.target.value }))}
                  className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1.5 text-[11px] text-zinc-100 focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Дроп / мес ({monthConfig.clipDurationSec}s)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={1.0}
                    max={3.0}
                    value={monthConfig.clipDurationSec}
                    onChange={(e) =>
                      setMonthConfig((p) => ({
                        ...p,
                        clipDurationSec: Math.max(1, Math.min(3, Number(e.target.value) || 1.6)),
                      }))
                    }
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Интро (0 или 1.2s)</span>
                  <input
                    type="number"
                    step={0.2}
                    min={0}
                    max={3}
                    value={monthConfig.introSec}
                    onChange={(e) =>
                      setMonthConfig((p) => ({ ...p, introSec: Math.max(0, Number(e.target.value) || 0) }))
                    }
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Часы iOS</span>
                  <input
                    type="text"
                    value={monthConfig.statusTime}
                    onChange={(e) => setMonthConfig((p) => ({ ...p, statusTime: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
              </div>

              {/* 12 Month Slot Selector Pills */}
              <div className="grid grid-cols-4 gap-1">
                {monthConfig.months.map((m, idx) => (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => {
                      sound.playClick()
                      setActiveMonthIdx(idx)
                      setTimeSec((monthConfig.introSec || 0) + idx * (monthConfig.clipDurationSec || 1.6) + 0.18)
                    }}
                    className={`px-1.5 py-1 rounded-lg text-[10px] border truncate transition-colors ${
                      activeMonthIdx === idx
                        ? 'bg-zinc-100 text-zinc-950 border-white/25 font-semibold'
                        : m.audioUrl
                        ? 'bg-emerald-500/10 text-emerald-200 border-emerald-500/25'
                        : 'bg-[#111114] text-zinc-400 border-white/[0.07] hover:text-zinc-200'
                    }`}
                  >
                    {m.month}
                  </button>
                ))}
              </div>

              {/* Active Month Slot Editor */}
              {activeSlot && (
                <div className="rounded-lg bg-[#111114] border border-white/[0.08] p-2 space-y-1.5">
                  <div className="grid grid-cols-2 gap-1.5">
                    <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                      <span>Подпись слота (Месяц / Знак)</span>
                      <input
                        type="text"
                        value={activeSlot.month}
                        onChange={(e) =>
                          setMonthConfig((p) => {
                            const next = [...p.months]
                            next[activeMonthIdx] = { ...next[activeMonthIdx], month: e.target.value }
                            return { ...p, months: next }
                          })
                        }
                        className="select-text rounded-md bg-[#09090B] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                      />
                    </label>
                    <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                      <span>Старт дропа (mm:ss)</span>
                      <input
                        type="text"
                        defaultValue={fmtSec(activeSlot.startSec)}
                        key={`st-${activeMonthIdx}-${activeSlot.startSec}`}
                        onBlur={(e) => {
                          const sec = parseMmSs(e.target.value)
                          setMonthConfig((p) => {
                            const next = [...p.months]
                            next[activeMonthIdx] = { ...next[activeMonthIdx], startSec: sec }
                            return { ...p, months: next }
                          })
                        }}
                        className="select-text rounded-md bg-[#09090B] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-2 gap-1.5">
                    <input
                      type="text"
                      value={activeSlot.title}
                      onChange={(e) =>
                        setMonthConfig((p) => {
                          const next = [...p.months]
                          next[activeMonthIdx] = { ...next[activeMonthIdx], title: e.target.value }
                          return { ...p, months: next }
                        })
                      }
                      placeholder="Название трека"
                      className="select-text rounded-md bg-[#09090B] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                    />
                    <input
                      type="text"
                      value={activeSlot.artist}
                      onChange={(e) =>
                        setMonthConfig((p) => {
                          const next = [...p.months]
                          next[activeMonthIdx] = { ...next[activeMonthIdx], artist: e.target.value }
                          return { ...p, months: next }
                        })
                      }
                      placeholder="Артист"
                      className="select-text rounded-md bg-[#09090B] border border-white/10 px-2 py-1 text-[11px] text-zinc-200"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* MODE 2 CONTROLS: Shazam POV */}
          {mode === 'shazam' && (
            <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
              <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                Настройки «Shazam POV»
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Название трека</span>
                  <input
                    type="text"
                    value={shazamConfig.title}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, title: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Артист</span>
                  <input
                    type="text"
                    value={shazamConfig.artist}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, artist: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Текст прослушки</span>
                  <input
                    type="text"
                    value={shazamConfig.listeningText}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, listeningText: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Старт аудио (сек)</span>
                  <input
                    type="number"
                    min={0}
                    value={shazamConfig.startSec}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, startSec: Math.max(0, Number(e.target.value) || 0) }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Часы iOS</span>
                  <input
                    type="text"
                    value={shazamConfig.statusTime}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, statusTime: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={shazamConfig.showSubLabel}
                  onChange={(e) => setShazamConfig((p) => ({ ...p, showSubLabel: e.target.checked }))}
                  className="accent-sky-400"
                />
                <input
                  type="text"
                  value={shazamConfig.subLabel}
                  onChange={(e) => setShazamConfig((p) => ({ ...p, subLabel: e.target.value }))}
                  placeholder="Подпись под кнопкой Shazam..."
                  className="flex-1 select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[10.5px] text-zinc-200"
                />
              </div>

              <div className="grid grid-cols-2 gap-2">
                <label className="flex flex-col gap-1 text-[9.5px] text-zinc-400">
                  <span>Момент раскрытия (дроп): <b className="text-zinc-100 font-mono-num">{shazamConfig.revealTimeSec.toFixed(1)}s</b></span>
                  <input
                    type="range"
                    min={1.5}
                    max={4.5}
                    step={0.1}
                    value={shazamConfig.revealTimeSec}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, revealTimeSec: Number(e.target.value) }))}
                    className="accent-sky-400"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[9.5px] text-zinc-400">
                  <span>Длительность: <b className="text-zinc-100 font-mono-num">{shazamConfig.totalDurationSec}s</b></span>
                  <input
                    type="range"
                    min={8}
                    max={25}
                    step={1}
                    value={shazamConfig.totalDurationSec}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, totalDurationSec: Number(e.target.value) }))}
                    className="accent-zinc-200"
                  />
                </label>
              </div>

              <div className="flex items-center justify-between gap-1.5">
                <span className="text-[9.5px] text-zinc-500">Глухость звука:</span>
                <div className="flex gap-1">
                  {(
                    [
                      ['light', 'Лёгкий'],
                      ['car', 'Из машины'],
                      ['heavy', 'Сильный'],
                    ] as [MufflePreset, string][]
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setShazamConfig((p) => ({ ...p, mufflePreset: id }))}
                      className={`px-2 py-0.5 rounded-md text-[10px] border ${
                        shazamConfig.mufflePreset === id
                          ? 'bg-zinc-100 text-zinc-950 border-white/25 font-medium'
                          : 'bg-[#111114] text-zinc-400 border-white/[0.08]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* MODE 3 CONTROLS: Не беспокоить (DND) */}
          {mode === 'dnd' && (
            <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
              <div className="font-mono-num text-[9.5px] uppercase tracking-wider text-zinc-500">
                Настройки «Не беспокоить»
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Название трека</span>
                  <input
                    type="text"
                    value={dndConfig.title}
                    onChange={(e) => setDndConfig((p) => ({ ...p, title: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Артист</span>
                  <input
                    type="text"
                    value={dndConfig.artist}
                    onChange={(e) => setDndConfig((p) => ({ ...p, artist: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Плашка DND</span>
                  <input
                    type="text"
                    value={dndConfig.dndTitle}
                    onChange={(e) => setDndConfig((p) => ({ ...p, dndTitle: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Статус</span>
                  <input
                    type="text"
                    value={dndConfig.dndSubLabel}
                    onChange={(e) => setDndConfig((p) => ({ ...p, dndSubLabel: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 text-[11px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Часы iOS</span>
                  <input
                    type="text"
                    value={dndConfig.statusTime}
                    onChange={(e) => setDndConfig((p) => ({ ...p, statusTime: e.target.value }))}
                    className="select-text rounded-lg bg-[#111114] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>DND старт (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.2}
                    value={dndConfig.dndTriggerSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, dndTriggerSec: Number(e.target.value) || 1.2 }))}
                    className="select-text rounded-md bg-[#111114] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Слайдер от (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={0.4}
                    value={dndConfig.rampStartSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, rampStartSec: Number(e.target.value) || 1.8 }))}
                    className="select-text rounded-md bg-[#111114] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>до (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={1.0}
                    value={dndConfig.rampEndSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, rampEndSec: Number(e.target.value) || 4.8 }))}
                    className="select-text rounded-md bg-[#111114] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Длит. (с)</span>
                  <input
                    type="number"
                    min={6}
                    max={30}
                    value={dndConfig.totalDurationSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, totalDurationSec: Math.max(6, Number(e.target.value) || 16) }))}
                    className="select-text rounded-md bg-[#111114] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-400">
                  <span>Громк. старт: <b className="text-zinc-100">{dndConfig.startVolumePct}%</b></span>
                  <input
                    type="range"
                    min={10}
                    max={80}
                    value={dndConfig.startVolumePct}
                    onChange={(e) => setDndConfig((p) => ({ ...p, startVolumePct: Number(e.target.value) }))}
                    className="accent-indigo-400"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-400">
                  <span>Громк. цель: <b className="text-zinc-100">{dndConfig.targetVolumePct}%</b></span>
                  <input
                    type="range"
                    min={50}
                    max={100}
                    value={dndConfig.targetVolumePct}
                    onChange={(e) => setDndConfig((p) => ({ ...p, targetVolumePct: Number(e.target.value) }))}
                    className="accent-indigo-400"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-400">
                  <span>Затемнение: <b className="text-zinc-100">{dndConfig.targetDimPct}%</b></span>
                  <input
                    type="range"
                    min={15}
                    max={60}
                    value={dndConfig.targetDimPct}
                    onChange={(e) => setDndConfig((p) => ({ ...p, targetDimPct: Number(e.target.value) }))}
                    className="accent-indigo-400"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Native iOS Telegram Push Editor (Shared across all modes) */}
          <TelegramPushEditor value={telegramPush} onChange={onTelegramPushChange} compact />
        </div>

        {/* RIGHT LIVE 60FPS PREVIEW + MP4 EXPORT COLUMN */}
        <div className="w-[244px] shrink-0 flex flex-col items-center justify-between gap-2 min-h-0">
          <IosPhoneStage
            mode={mode}
            monthConfig={monthConfig}
            shazamConfig={shazamConfig}
            dndConfig={dndConfig}
            telegramPush={telegramPush}
            timeSec={timeSec}
            displayHeight={376}
          />

          {/* Interactive Playback & Scrubber Bar */}
          <div className="w-full rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  sound.playClick()
                  setPlaying((v) => !v)
                }}
                className="w-7 h-7 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 flex items-center justify-center shrink-0"
              >
                {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
              </button>
              <button
                type="button"
                onClick={() => {
                  sound.playClick()
                  setTimeSec(0)
                }}
                title="В начало"
                className="w-7 h-7 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-300 flex items-center justify-center shrink-0"
              >
                <RotateCcw className="w-3 h-3" />
              </button>
              <input
                type="range"
                min={0}
                max={totalDurationSec}
                step={0.05}
                value={timeSec}
                onChange={(e) => {
                  const val = Number(e.target.value)
                  setTimeSec(val)
                  if (playing) syncLiveAudioAt(val, true)
                }}
                className="flex-1 accent-zinc-100 h-1.5"
              />
              <span className="font-mono-num text-[9.5px] text-zinc-400 shrink-0">
                {timeSec.toFixed(1)}s
              </span>
            </div>

            {/* 1-Click 1080x1920 60fps MP4 Render */}
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={Boolean(isRendering)}
                onClick={handleStartRender}
                className="flex-1 h-8 rounded-lg bg-zinc-100 hover:bg-white disabled:opacity-50 text-zinc-950 font-semibold text-[11px] inline-flex items-center justify-center gap-1.5 transition-colors"
              >
                {isRendering ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>{Math.round(renderJob?.progress || 0)}%</span>
                  </>
                ) : (
                  <>
                    <Film className="w-3.5 h-3.5" />
                    <span>Рендер MP4</span>
                  </>
                )}
              </button>
              {renderJob?.status === 'done' && renderJob.outputUrl && (
                <a
                  href={`${API_BASE}${renderJob.outputUrl}`}
                  download
                  className="h-8 px-2.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 inline-flex items-center justify-center"
                  title="Скачать MP4"
                >
                  <Download className="w-3.5 h-3.5" />
                </a>
              )}
            </div>

            {isRendering && renderJob?.stage && (
              <div className="space-y-1">
                <div className="font-mono-num text-[9px] text-zinc-400 truncate">{renderJob.stage}</div>
                <div className="w-full h-1 rounded-full bg-white/[0.08] overflow-hidden">
                  <div
                    style={{ width: `${renderJob.progress || 5}%` }}
                    className="h-full bg-zinc-100 rounded-full transition-all duration-200"
                  />
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    )
  },
)
