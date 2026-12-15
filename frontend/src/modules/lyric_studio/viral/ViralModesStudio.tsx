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
  Wand2,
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

/** Uniformly scaled 9:16 iPhone preview wrapper — NEVER squishes horizontally or vertically! */
const ScaledPhoneViewport: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const boxRef = useRef<HTMLDivElement | null>(null)
  const [scale, setScale] = useState(0.75)

  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const update = () => {
      const w = Math.max(120, el.clientWidth - 8)
      const h = Math.max(200, el.clientHeight - 8)
      const next = Math.min(w / 360, h / 640, 1.05)
      setScale(Number(Math.max(0.35, next).toFixed(4)))
    }
    update()
    const ro = new ResizeObserver(update)
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  const dispW = Math.round(360 * scale)
  const dispH = Math.round(640 * scale)

  return (
    <div
      ref={boxRef}
      className="flex-1 min-h-0 w-full flex items-center justify-center overflow-hidden rounded-2xl bg-[#07080B] border border-white/[0.08] p-1"
    >
      <div
        data-testid="viral-phone-preview-frame"
        style={{
          width: dispW,
          height: dispH,
          position: 'relative',
          borderRadius: Math.round(34 * scale),
          overflow: 'hidden',
          boxShadow: '0 22px 54px rgba(0, 0, 0, 0.72), 0 0 0 1px rgba(255, 255, 255, 0.14)',
          flexShrink: 0,
        }}
      >
        <div
          style={{
            width: 360,
            height: 640,
            transformOrigin: 'top left',
            transform: `scale(${scale})`,
          }}
        >
          {children}
        </div>
      </div>
    </div>
  )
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

    // Track Search / Upload / 1-click Artist Auto-Fill state
    const [platform, setPlatform] = useState<'ytmusic' | 'soundcloud' | 'url'>('soundcloud')
    const [searchQuery, setSearchQuery] = useState('')
    const [searching, setSearching] = useState(false)
    const [loadingTrack, setLoadingTrack] = useState(false)
    const [autoFillingMonths, setAutoFillingMonths] = useState(false)
    const [searchResults, setSearchResults] = useState<SearchTrackItem[]>([])
    const [statusMsg, setStatusMsg] = useState('Готов · 1080×1920 @ 60fps iOS 18 Engine')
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

    useEffect(() => {
      setTimeSec(0)
      setPlaying(false)
      if (audioElRef.current) {
        audioElRef.current.pause()
      }
    }, [mode])

    useEffect(() => {
      if (!isActive) {
        setPlaying(false)
        if (audioElRef.current) audioElRef.current.pause()
      }
    }, [isActive])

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
        const el = new Audio()
        el.crossOrigin = 'anonymous'
        el.preload = 'auto'
        audioElRef.current = el
      }
      if (!audioCtxRef.current && audioElRef.current) {
        try {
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
        } catch {
          // fallback to native audio element
        }
      }
      if (audioCtxRef.current?.state === 'suspended') {
        audioCtxRef.current.resume().catch(() => {})
      }
    }, [])

    const getActiveAudioSpec = useCallback(
      (t: number): { url: string; offsetSec: number } => {
        if (mode === 'shazam') {
          return { url: resolveAudioUrl(shazamConfig.audioUrl), offsetSec: (shazamConfig.audioStartSec || 0) + t }
        }
        if (mode === 'dnd') {
          return { url: resolveAudioUrl(dndConfig.audioUrl), offsetSec: (dndConfig.audioStartSec || 0) + t }
        }
        const intro = Math.max(0, monthConfig.introDurationSec || 0)
        if (t < intro) return { url: '', offsetSec: 0 }
        const clip = Math.max(1.2, monthConfig.clipDurationSec || 2.6)
        const idx = Math.min(monthConfig.months.length - 1, Math.floor((t - intro) / clip))
        const slot = monthConfig.months[idx]
        if (!slot?.audioUrl) return { url: '', offsetSec: 0 }
        return { url: resolveAudioUrl(slot.audioUrl), offsetSec: (slot.startSec || 0) + (t - intro - idx * clip) }
      },
      [mode, monthConfig, shazamConfig, dndConfig],
    )

    const applyLiveDsp = useCallback(
      (t: number) => {
        const lp = lpNodeRef.current
        const gain = gainNodeRef.current
        const ctx = audioCtxRef.current
        if (!lp || !gain || !ctx) return
        const now = ctx.currentTime

        if (mode === 'shazam') {
          const muffled = t < shazamConfig.revealTimeSec
          const cutoff =
            shazamConfig.mufflePreset === 'light'
              ? 1250
              : shazamConfig.mufflePreset === 'heavy'
              ? 430
              : 650
          lp.frequency.setTargetAtTime(muffled ? cutoff : 20000, now, 0.025)
          gain.gain.setTargetAtTime(muffled ? 0.72 : 1.0, now, 0.025)
        } else if (mode === 'dnd') {
          lp.frequency.setTargetAtTime(20000, now, 0.02)
          const s = dndConfig.rampStartSec
          const e = Math.max(s + 0.3, dndConfig.rampEndSec)
          const v0 = Math.max(0.05, Math.min(1, (dndConfig.startVolumePct ?? 20) / 100))
          const v1 = Math.max(v0, Math.min(1, (dndConfig.targetVolumePct ?? 100) / 100))
          let gVal = v0
          if (t >= e) gVal = v1
          else if (t > s) gVal = v0 + (v1 - v0) * ((t - s) / (e - s))
          gain.gain.setTargetAtTime(gVal, now, 0.03)
        } else {
          lp.frequency.setTargetAtTime(20000, now, 0.02)
          gain.gain.setTargetAtTime(1.0, now, 0.02)
        }
      },
      [mode, shazamConfig, dndConfig],
    )

    const syncLiveAudioAt = useCallback(
      (t: number, forceSeek = false) => {
        const spec = getActiveAudioSpec(t)
        const el = audioElRef.current
        if (!spec.url) {
          if (el && !el.paused) el.pause()
          return
        }
        ensureAudioGraph()
        const activeEl = audioElRef.current
        if (!activeEl) return
        if (loadedSrcRef.current !== spec.url) {
          loadedSrcRef.current = spec.url
          activeEl.src = spec.url
          activeEl.currentTime = Math.max(0, spec.offsetSec)
          activeEl.play().catch(() => {})
        } else {
          if (forceSeek || Math.abs(activeEl.currentTime - spec.offsetSec) > 0.35) {
            activeEl.currentTime = Math.max(0, spec.offsetSec)
          }
          if (activeEl.paused) {
            activeEl.play().catch(() => {})
          }
        }
        applyLiveDsp(t)
      },
      [getActiveAudioSpec, ensureAudioGraph, applyLiveDsp],
    )

    useEffect(() => {
      if (!playing) {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
        if (audioElRef.current && !audioElRef.current.paused) audioElRef.current.pause()
        return
      }
      lastTsRef.current = performance.now()
      syncLiveAudioAt(timeRef.current, true)

      const loop = (now: number) => {
        const dt = Math.min(0.08, (now - lastTsRef.current) / 1000)
        lastTsRef.current = now
        let nextT = timeRef.current + dt
        if (nextT >= totalDurationSec) nextT = 0
        timeRef.current = nextT
        setTimeSec(nextT)
        syncLiveAudioAt(nextT, false)
        rafRef.current = requestAnimationFrame(loop)
      }
      rafRef.current = requestAnimationFrame(loop)
      return () => {
        if (rafRef.current) cancelAnimationFrame(rafRef.current)
      }
    }, [playing, totalDurationSec, syncLiveAudioAt])

    // Poll render status
    useEffect(() => {
      if (!renderJob || renderJob.status === 'done' || renderJob.status === 'error') return
      const timer = window.setInterval(() => {
        apiRequest<RenderStatus>(`/api/lyric/viral/status/${renderJob.jobId}`)
          .then((next) => {
            setRenderJob(next)
            if (next.status === 'done') {
              sound.playSuccess()
              const fname = next.outputUrl ? next.outputUrl.split('/').pop() || 'ios_viral.mp4' : 'ios_viral.mp4'
              setStatusMsg(`Готово (1080×1920 @ 60fps): ${fname}`)
              onRenderDone(fname)
            } else if (next.status === 'error') {
              setErrorMsg(next.error || 'Ошибка рендера MP4')
            }
          })
          .catch(() => {})
      }, 900)
      return () => window.clearInterval(timer)
    }, [renderJob?.jobId, renderJob?.status, onRenderDone])

    const applyTrackToCurrentMode = (track: TrackLoadedResponse) => {
      const startSec = Math.round((track.suggestedDropStartMs || 25000) / 1000)
      if (mode === 'shazam') {
        setShazamConfig((prev) => ({
          ...prev,
          trackId: track.trackId,
          audioUrl: track.fullAudioUrl,
          coverUrl: track.coverUrl || prev.coverUrl,
          title: track.title || prev.title,
          artist: track.artist || prev.artist,
          audioStartSec: startSec,
        }))
      } else if (mode === 'dnd') {
        setDndConfig((prev) => ({
          ...prev,
          trackId: track.trackId,
          audioUrl: track.fullAudioUrl,
          coverUrl: track.coverUrl || prev.coverUrl,
          title: track.title || prev.title,
          artist: track.artist || prev.artist,
          audioStartSec: startSec,
        }))
      } else {
        setMonthConfig((prev) => ({
          ...prev,
          months: prev.months.map((m, idx) =>
            idx === activeMonthIdx
              ? {
                  ...m,
                  trackId: track.trackId,
                  audioUrl: track.fullAudioUrl,
                  coverUrl: track.coverUrl || m.coverUrl,
                  title: track.title || m.title,
                  artist: track.artist || m.artist,
                  startSec,
                }
              : m,
          ),
        }))
      }
      sound.playSuccess()
      setStatusMsg(`Трек загружен: ${track.artist} — ${track.title}`)
    }

    const handleSearch = async (e: React.FormEvent) => {
      e.preventDefault()
      const q = searchQuery.trim()
      if (!q) return
      setErrorMsg('')
      setSearching(true)
      try {
        if (platform === 'url' || /^https?:\/\//i.test(q)) {
          setSearchResults([])
          setLoadingTrack(true)
          const track = await api.downloadTrack({ url: q })
          applyTrackToCurrentMode(track)
        } else {
          const items = await api.searchTracks(q, platform, 45)
          setSearchResults(items)
          setStatusMsg(items.length ? `Найдено треков: ${items.length}` : 'Треки не найдены')
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка поиска')
      } finally {
        setSearching(false)
        setLoadingTrack(false)
      }
    }

    const handlePickSearchItem = async (item: SearchTrackItem) => {
      setErrorMsg('')
      setLoadingTrack(true)
      setStatusMsg(`Загрузка: ${item.artist} — ${item.title}...`)
      try {
        const track = await api.downloadTrack({
          url: item.webpageUrl,
          title: item.title,
          artist: item.artist,
          thumbnail: item.thumbnail,
        })
        applyTrackToCurrentMode(track)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Не удалось скачать трек')
      } finally {
        setLoadingTrack(false)
      }
    }

    /** 1-Click Auto-Fill all 12 months with 12 distinct real tracks + HD covers from an artist */
    const handleAutoFill12Months = async () => {
      const artistQuery = (searchQuery.trim() || monthConfig.artistName.trim() || 'CUPSIZE').trim()
      if (!artistQuery) return
      setErrorMsg('')
      setAutoFillingMonths(true)
      setStatusMsg(`Поиск каталога ${artistQuery} (до 50 треков)...`)
      try {
        const items = await api.searchTracks(artistQuery, platform === 'url' ? 'soundcloud' : platform, 45)
        if (!items.length) {
          setErrorMsg(`Не найдено треков для «${artistQuery}»`)
          return
        }
        setSearchResults(items)
        const picked = items.slice(0, 12)
        // Immediately populate all 12 titles & HD covers so preview updates instantly!
        setMonthConfig((prev) => ({
          ...prev,
          artistName: artistQuery,
          topTitle: `Какая ты песня "${artistQuery}" по месяцу рождения?`,
          months: prev.months.map((m, idx) => {
            const it = picked[idx % picked.length]
            return {
              ...m,
              title: it.title,
              artist: it.artist || artistQuery,
              coverUrl: it.thumbnail || m.coverUrl,
            }
          }),
        }))

        // Download audio tracks in small batches of 3 so all 12 months have real playable audio
        for (let i = 0; i < picked.length; i += 3) {
          const chunk = picked.slice(i, i + 3)
          setStatusMsg(`Загрузка треков ${Math.min(12, i + chunk.length)}/12 (${artistQuery})...`)
          const downloaded = await Promise.all(
            chunk.map(async (it, offset) => {
              try {
                const tr = await api.downloadTrack({
                  url: it.webpageUrl,
                  title: it.title,
                  artist: it.artist,
                  thumbnail: it.thumbnail,
                })
                return { idx: i + offset, tr }
              } catch {
                return null
              }
            }),
          )
          setMonthConfig((prev) => ({
            ...prev,
            months: prev.months.map((m, mIdx) => {
              const found = downloaded.find((d) => d && d.idx === mIdx)
              if (!found) return m
              return {
                ...m,
                trackId: found.tr.trackId,
                audioUrl: found.tr.fullAudioUrl,
                coverUrl: found.tr.coverUrl || m.coverUrl,
                title: found.tr.title || m.title,
                artist: found.tr.artist || m.artist,
                startSec: Math.round((found.tr.suggestedDropStartMs || 25000) / 1000),
              }
            }),
          }))
        }

        sound.playSuccess()
        setStatusMsg(`12 месяцев заполнены реальными треками ${artistQuery}!`)
        onNotify?.(`Заполнено 12 треков ${artistQuery}`)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка автозаполнения 12 месяцев')
      } finally {
        setAutoFillingMonths(false)
      }
    }

    const handleUploadAudio = async (file: File | null) => {
      if (!file) return
      setErrorMsg('')
      setLoadingTrack(true)
      setStatusMsg(`Импорт ${file.name}...`)
      try {
        const track = await api.uploadTrack(file)
        applyTrackToCurrentMode(track)
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки файла')
      } finally {
        setLoadingTrack(false)
      }
    }

    const handleUploadCover = async (file: File | null) => {
      if (!file) return
      try {
        const up = await api.uploadBackground(file)
        const coverUrl = up.url.startsWith('http') ? up.url : `${API_BASE}${up.url}`
        if (mode === 'shazam') setShazamConfig((p) => ({ ...p, coverUrl }))
        else if (mode === 'dnd') setDndConfig((p) => ({ ...p, coverUrl }))
        else {
          setMonthConfig((p) => ({
            ...p,
            months: p.months.map((m, idx) => (idx === activeMonthIdx ? { ...m, coverUrl } : m)),
          }))
        }
        sound.playSuccess()
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки обложки')
      }
    }

    const handleCopyArtistToAllMonths = () => {
      sound.playClick()
      const cur = monthConfig.months[activeMonthIdx]
      setMonthConfig((prev) => ({
        ...prev,
        artistName: cur.artist || prev.artistName,
        months: prev.months.map((m) => ({
          ...m,
          artist: cur.artist || prev.artistName,
          coverUrl: m.coverUrl || cur.coverUrl,
        })),
      }))
      onNotify?.('Артист и обложка применены ко всем 12 месяцам')
    }

    const handleStartRender = async () => {
      setErrorMsg('')
      setPlaying(false)
      if (audioElRef.current) audioElRef.current.pause()
      try {
        sound.playClick()
        const configPayload =
          mode === 'month' ? monthConfig : mode === 'shazam' ? shazamConfig : dndConfig
        const job = await apiRequest<RenderStatus>('/api/lyric/viral/render', {
          method: 'POST',
          body: JSON.stringify({
            mode,
            fps: 60,
            crf: 17,
            preset: 'slow',
            config: configPayload,
            telegramPush,
          }),
        })
        setRenderJob(job)
        setStatusMsg('Рендер 1080×1920 @ 60fps запущен...')
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : 'Не удалось запустить рендер')
      }
    }

    const isRendering = renderJob && (renderJob.status === 'queued' || renderJob.status === 'rendering')
    const activeSlot = monthConfig.months[activeMonthIdx] || monthConfig.months[0]

    return (
      <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
        {/* LEFT CONTROLS COLUMN */}
        <div className="flex-1 min-w-0 flex flex-col gap-2.5 overflow-y-auto pr-1">
          {/* Universal Track Search / Upload Bar (35-50+ tracks!) */}
          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
            <form onSubmit={handleSearch} className="flex items-center gap-1.5">
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as 'ytmusic' | 'soundcloud' | 'url')}
                className="h-7 rounded-lg bg-[#141418] border border-white/10 px-2 text-[10.5px] text-zinc-200 focus:outline-none"
              >
                <option value="soundcloud">SoundCloud</option>
                <option value="ytmusic">YouTube</option>
                <option value="url">URL</option>
              </select>
              <input
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder={
                  mode === 'month'
                    ? `Артист или трек для «${activeSlot.month}» (до 50 треков)...`
                    : 'Поиск артиста или трека (CUPSIZE, madk1d, URL)...'
                }
                className="flex-1 h-7 rounded-lg bg-[#141418] border border-white/10 px-2.5 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
              <button
                type="submit"
                disabled={searching || loadingTrack}
                className="h-7 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-[10.5px] font-medium inline-flex items-center gap-1 disabled:opacity-45"
              >
                {searching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
                <span>Найти</span>
              </button>
              <label className="h-7 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[10.5px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer">
                {loadingTrack ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
                <span>MP3</span>
                <input
                  type="file"
                  accept="audio/*,.mp3,.wav,.m4a"
                  className="hidden"
                  onChange={(e) => handleUploadAudio(e.target.files?.[0] || null)}
                />
              </label>
              <label
                title="Загрузить обложку"
                className="h-7 px-2 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[10.5px] text-zinc-300 inline-flex items-center gap-1 cursor-pointer"
              >
                <ImageIcon className="w-3 h-3" />
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleUploadCover(e.target.files?.[0] || null)}
                />
              </label>
            </form>

            {searchResults.length > 0 && (
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[9.5px] font-mono-num text-zinc-500 px-1">
                  <span>Найдено треков: {searchResults.length}</span>
                  <button
                    type="button"
                    onClick={() => setSearchResults([])}
                    className="text-zinc-400 hover:text-zinc-200"
                  >
                    Скрыть
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto divide-y divide-white/[0.06] rounded-lg border border-white/[0.08] bg-[#0D0E12]">
                  {searchResults.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => handlePickSearchItem(item)}
                      className="w-full flex items-center gap-2 px-2 py-1.5 hover:bg-white/[0.07] text-left transition-colors"
                    >
                      {item.thumbnail ? (
                        <img src={item.thumbnail} alt="" className="w-7 h-7 rounded object-cover shrink-0" />
                      ) : (
                        <div className="w-7 h-7 rounded bg-white/[0.06] shrink-0" />
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="text-[11px] font-medium text-zinc-100 truncate">{item.title}</div>
                        <div className="text-[9.5px] text-zinc-500 truncate">{item.artist}</div>
                      </div>
                      {item.durationSec ? (
                        <span className="font-mono-num text-[9.5px] text-zinc-500 shrink-0">
                          {fmtSec(item.durationSec)}
                        </span>
                      ) : null}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between gap-2 text-[10px]">
              <span className="font-mono-num text-zinc-400 truncate">{statusMsg}</span>
              {errorMsg && <span className="text-rose-400 truncate">{errorMsg}</span>}
            </div>
          </div>

          {/* =============================================================== */}
          {/* MODE 1 CONTROLS: 🗓 Месяц = Трек                               */}
          {/* =============================================================== */}
          {mode === 'month' && (
            <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-1.5">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-zinc-400">
                  🗓 Месяц = Трек · {totalDurationSec.toFixed(1)}s
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={autoFillingMonths}
                    onClick={handleAutoFill12Months}
                    className="h-6 px-2.5 rounded-md bg-zinc-100 hover:bg-white text-zinc-950 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                  >
                    {autoFillingMonths ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Wand2 className="w-3 h-3" />
                    )}
                    <span>Заполнить 12 месяцев треками артиста</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopyArtistToAllMonths}
                    className="h-6 px-2 rounded-md bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-[9.5px] text-zinc-200 inline-flex items-center gap-1"
                  >
                    <Copy className="w-2.5 h-2.5" />
                    <span>Артиста на все 12</span>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-[130px_1fr] gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Исполнитель</span>
                  <input
                    type="text"
                    value={monthConfig.artistName}
                    onChange={(e) => {
                      const val = e.target.value
                      setMonthConfig((p) => ({
                        ...p,
                        artistName: val,
                        topTitle: `Какая ты песня "${val}" по месяцу рождения?`,
                      }))
                    }}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Заголовок интро / хук (редактируется)</span>
                  <input
                    type="text"
                    value={monthConfig.topTitle}
                    onChange={(e) => setMonthConfig((p) => ({ ...p, topTitle: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-400">
                  <span>Интро: <b className="text-zinc-100">{monthConfig.introDurationSec.toFixed(1)}s</b></span>
                  <input
                    type="range"
                    min={0}
                    max={4.0}
                    step={0.2}
                    value={monthConfig.introDurationSec}
                    onChange={(e) => setMonthConfig((p) => ({ ...p, introDurationSec: Number(e.target.value) }))}
                    className="accent-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-400">
                  <span>На месяц: <b className="text-zinc-100">{monthConfig.clipDurationSec.toFixed(1)}s</b></span>
                  <input
                    type="range"
                    min={1.5}
                    max={4.0}
                    step={0.1}
                    value={monthConfig.clipDurationSec}
                    onChange={(e) => setMonthConfig((p) => ({ ...p, clipDurationSec: Number(e.target.value) }))}
                    className="accent-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Часы iOS</span>
                  <input
                    type="text"
                    value={monthConfig.clockTime}
                    onChange={(e) => setMonthConfig((p) => ({ ...p, clockTime: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-200"
                  />
                </label>
              </div>

              {/* 12 Month Slot Pills */}
              <div className="grid grid-cols-4 sm:grid-cols-6 gap-1">
                {monthConfig.months.map((slot, idx) => {
                  const sel = idx === activeMonthIdx
                  const hasAudio = Boolean(slot.audioUrl)
                  return (
                    <button
                      key={idx}
                      type="button"
                      onClick={() => {
                        setActiveMonthIdx(idx)
                        const intro = Math.max(0, monthConfig.introDurationSec || 0)
                        setTimeSec(intro + idx * monthConfig.clipDurationSec + 0.4)
                      }}
                      className={`px-2 py-1 rounded-lg text-[10px] font-medium border truncate flex items-center justify-between gap-1 ${
                        sel
                          ? 'bg-zinc-100 text-zinc-950 border-white/30'
                          : 'bg-[#141418] text-zinc-300 border-white/[0.08] hover:border-white/20'
                      }`}
                    >
                      <span className="truncate">{slot.month}</span>
                      <span
                        className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                          hasAudio ? 'bg-emerald-400' : 'bg-zinc-600'
                        }`}
                      />
                    </button>
                  )
                })}
              </div>

              {/* Active Month Slot Editor */}
              <div className="rounded-lg bg-[#111217] border border-white/[0.07] p-2 space-y-1.5">
                <div className="grid grid-cols-3 gap-1.5">
                  <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                    <span>Месяц / метка</span>
                    <input
                      type="text"
                      value={activeSlot.month}
                      onChange={(e) =>
                        setMonthConfig((p) => ({
                          ...p,
                          months: p.months.map((m, i) => (i === activeMonthIdx ? { ...m, month: e.target.value } : m)),
                        }))
                      }
                      className="select-text rounded bg-[#181920] border border-white/10 px-2 py-1 text-[10.5px] text-zinc-100"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                    <span>Название трека</span>
                    <input
                      type="text"
                      value={activeSlot.title}
                      onChange={(e) =>
                        setMonthConfig((p) => ({
                          ...p,
                          months: p.months.map((m, i) => (i === activeMonthIdx ? { ...m, title: e.target.value } : m)),
                        }))
                      }
                      className="select-text rounded bg-[#181920] border border-white/10 px-2 py-1 text-[10.5px] text-zinc-100"
                    />
                  </label>
                  <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                    <span>Старт (мм:сс)</span>
                    <input
                      type="text"
                      value={fmtSec(activeSlot.startSec)}
                      onChange={(e) =>
                        setMonthConfig((p) => ({
                          ...p,
                          months: p.months.map((m, i) =>
                            i === activeMonthIdx ? { ...m, startSec: parseMmSs(e.target.value) } : m,
                          ),
                        }))
                      }
                      className="select-text rounded bg-[#181920] border border-white/10 px-2 py-1 font-mono-num text-[10.5px] text-zinc-100"
                    />
                  </label>
                </div>
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* MODE 2 CONTROLS: 🔍 Shazam POV -> Match Sheet -> Yandex Music  */}
          {/* =============================================================== */}
          {mode === 'shazam' && (
            <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-sky-300/90">
                  🔍 Shazam POV → Match Sheet → Яндекс Музыка
                </span>
                <label className="inline-flex items-center gap-1.5 text-[10px] text-zinc-300 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={shazamConfig.explicit}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, explicit: e.target.checked }))}
                    className="accent-sky-400"
                  />
                  <span>Бейдж [E]</span>
                </label>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Название трека</span>
                  <input
                    type="text"
                    value={shazamConfig.title}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, title: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Артист</span>
                  <input
                    type="text"
                    value={shazamConfig.artist}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, artist: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Текст «Слушаю»</span>
                  <input
                    type="text"
                    value={shazamConfig.listeningText}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, listeningText: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Текст «Поиск»</span>
                  <input
                    type="text"
                    value={shazamConfig.searchingText}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, searchingText: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Часы iOS</span>
                  <input
                    type="text"
                    value={shazamConfig.clockTime}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, clockTime: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Жанр / год (Shazam)</span>
                  <input
                    type="text"
                    value={shazamConfig.shazamGenreYear}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, shazamGenreYear: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Волна (Яндекс)</span>
                  <input
                    type="text"
                    value={shazamConfig.vibeSubtitle}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, vibeSubtitle: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Настроение</span>
                  <input
                    type="text"
                    value={shazamConfig.vibeMood}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, vibeMood: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[10.5px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Дроп / Match (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={1.8}
                    max={8}
                    value={shazamConfig.revealTimeSec}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, revealTimeSec: Number(e.target.value) || 4.0 }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Яндекс с (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    min={3.5}
                    max={14}
                    value={shazamConfig.yandexSwitchSec}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, yandexSwitchSec: Number(e.target.value) || 6.8 }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Старт аудио</span>
                  <input
                    type="text"
                    value={fmtSec(shazamConfig.audioStartSec)}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, audioStartSec: parseMmSs(e.target.value) }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Длит. (с)</span>
                  <input
                    type="number"
                    min={8}
                    max={30}
                    value={shazamConfig.totalDurationSec}
                    onChange={(e) => setShazamConfig((p) => ({ ...p, totalDurationSec: Math.max(8, Number(e.target.value) || 16) }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <span className="text-[9.5px] text-zinc-500">Приглушение:</span>
                {(
                  [
                    ['light', 'Лёгкий'],
                    ['car', 'Из машины / колонки'],
                    ['heavy', 'Сильный'],
                  ] as [MufflePreset, string][]
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setShazamConfig((p) => ({ ...p, mufflePreset: id }))}
                    className={`px-2 py-0.5 rounded-md text-[9.5px] border ${
                      shazamConfig.mufflePreset === id
                        ? 'bg-sky-500/20 border-sky-400/40 text-sky-200'
                        : 'bg-[#141418] border-white/[0.08] text-zinc-400'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* =============================================================== */}
          {/* MODE 3 CONTROLS: 🌙 Не беспокоить (iOS 18 CC -> Yandex Music)  */}
          {/* =============================================================== */}
          {mode === 'dnd' && (
            <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="font-mono-num text-[10px] uppercase tracking-wider text-indigo-300/90">
                  🌙 iOS 18 Control Center → Яндекс Музыка
                </span>
                <div className="flex items-center gap-3 text-[10px] text-zinc-300">
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dndConfig.airplaneMode}
                      onChange={(e) => setDndConfig((p) => ({ ...p, airplaneMode: e.target.checked }))}
                      className="accent-amber-400"
                    />
                    <span>Авиарежим</span>
                  </label>
                  <label className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dndConfig.explicit}
                      onChange={(e) => setDndConfig((p) => ({ ...p, explicit: e.target.checked }))}
                      className="accent-indigo-400"
                    />
                    <span>[E]</span>
                  </label>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Название трека</span>
                  <input
                    type="text"
                    value={dndConfig.title}
                    onChange={(e) => setDndConfig((p) => ({ ...p, title: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Артист</span>
                  <input
                    type="text"
                    value={dndConfig.artist}
                    onChange={(e) => setDndConfig((p) => ({ ...p, artist: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Фокус-режим</span>
                  <input
                    type="text"
                    value={dndConfig.dndTitle}
                    onChange={(e) => setDndConfig((p) => ({ ...p, dndTitle: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Настроение (Яндекс)</span>
                  <input
                    type="text"
                    value={dndConfig.vibeMood}
                    onChange={(e) => setDndConfig((p) => ({ ...p, vibeMood: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 text-[11px] text-zinc-100"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9.5px] text-zinc-500">
                  <span>Часы iOS</span>
                  <input
                    type="text"
                    value={dndConfig.clockTime}
                    onChange={(e) => setDndConfig((p) => ({ ...p, clockTime: e.target.value }))}
                    className="select-text rounded-lg bg-[#141418] border border-white/10 px-2 py-1 font-mono-num text-[11px] text-zinc-100"
                  />
                </label>
              </div>

              <div className="grid grid-cols-4 gap-1.5">
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Фокус (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={dndConfig.dndTriggerSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, dndTriggerSec: Number(e.target.value) || 0.8 }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Слайдер от (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={dndConfig.rampStartSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, rampStartSec: Number(e.target.value) || 1.8 }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>до (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={dndConfig.rampEndSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, rampEndSec: Number(e.target.value) || 5.2 }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
                  />
                </label>
                <label className="flex flex-col gap-0.5 text-[9px] text-zinc-500">
                  <span>Закрыть CC (с)</span>
                  <input
                    type="number"
                    step={0.1}
                    value={dndConfig.ccDismissSec}
                    onChange={(e) => setDndConfig((p) => ({ ...p, ccDismissSec: Number(e.target.value) || 5.8 }))}
                    className="select-text rounded-md bg-[#141418] border border-white/10 px-1.5 py-1 font-mono-num text-[10.5px] text-zinc-200"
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
                    max={48}
                    value={dndConfig.targetDimPct}
                    onChange={(e) => setDndConfig((p) => ({ ...p, targetDimPct: Number(e.target.value) }))}
                    className="accent-indigo-400"
                  />
                </label>
              </div>
            </div>
          )}

          {/* Shared Native iOS 18 Telegram Push Notification Editor */}
          <TelegramPushEditor value={telegramPush} onChange={onTelegramPushChange} compact />
        </div>

        {/* RIGHT LIVE 60FPS TRUE 9:16 PREVIEW + MP4 EXPORT COLUMN */}
        <div className="w-[330px] lg:w-[372px] shrink-0 flex flex-col gap-2 min-h-0">
          <ScaledPhoneViewport>
            <IosPhoneStage
              mode={mode}
              monthConfig={monthConfig}
              shazamConfig={shazamConfig}
              dndConfig={dndConfig}
              telegramPush={telegramPush}
              timeSec={timeSec}
            />
          </ScaledPhoneViewport>

          {/* Interactive Scrubber + 1-Click 1080x1920 60fps MP4 Export */}
          <div className="w-full rounded-xl bg-[#09090B] border border-white/[0.08] p-2 space-y-1.5 shrink-0">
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
                {timeSec.toFixed(1)}s / {totalDurationSec.toFixed(0)}s
              </span>
            </div>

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
                    <span>Рендер MP4 (1080×1920 · 60fps)</span>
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
