import React, { useEffect, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Player, PlayerRef } from '@remotion/player'
import {
  Disc3,
  Download,
  Film,
  Headphones,
  Layers,
  Loader2,
  Monitor,
  Music2,
  RefreshCw,
  Search,
  SlidersHorizontal,
  Smartphone,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { api, RenderStatus, SearchTrackItem, TrackLoadedResponse } from '../../modules/lyric_studio/api'
import { ScenarioEditor } from '../../modules/lyric_studio/components/ScenarioEditor'
import { MusicQuizStudio } from '../../modules/lyric_studio/quiz/MusicQuizStudio'
import { ViralModesStudio } from '../../modules/lyric_studio/viral/ViralModesStudio'
import { DEFAULT_TELEGRAM_PUSH, TelegramPushConfig, ViralModeId } from '../../modules/lyric_studio/viral/viralTypes'
import { AICarouselsStudio } from '../../modules/ai_carousels/AICarouselsStudio'
import { LyricDashboard } from '../../modules/lyric_studio/remotion/LyricDashboard'
import { MusicMixNodeCard } from './MusicMixNodeCard'
import { VideoPreviewFrame } from '../../modules/lyric_studio/components/VideoPreviewFrame'
import { AspectRatio, LyricWord, Scenario } from '../../modules/lyric_studio/types/scenario'
import {
  autoAlignLyricsByEnergy,
  buildWordsForLine,
  groupLyricsIntoLines,
} from '../../modules/lyric_studio/utils/lyricSync'
import { WorkspaceNode } from '../../types'
import { sound } from '../../services/sound'

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 30, mass: 0.8 }

type EditorTab = 'lyrics' | 'widgets' | 'pushes' | 'design'
type TopStudioTab = 'lyric-studio' | 'ai-carousels'
type StudioMode = 'lyric' | 'quiz' | 'music-mix' | ViralModeId

interface LyricWorkspaceNodeCardProps {
  node: WorkspaceNode
  scenario: Scenario
  onScenarioChange: (next: Scenario) => void
  onRenderDone: (filename: string) => void
  onCloseBranch: (nodeId: string) => void
  onNotify?: (msg: string) => void
}

function killAllMediaElements() {
  try {
    document.querySelectorAll('audio, video').forEach((el) => {
      const m = el as HTMLMediaElement
      m.pause()
      m.currentTime = 0
      m.removeAttribute('src')
      m.load()
    })
  } catch {
    // ignore
  }
}

function fmtSec(sec: number): string {
  const s = Math.max(0, Math.floor(sec))
  const m = Math.floor(s / 60)
  const r = s % 60
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

export const LyricWorkspaceNodeCard: React.FC<LyricWorkspaceNodeCardProps> = ({
  node,
  scenario,
  onScenarioChange,
  onRenderDone,
  onCloseBranch,
  onNotify,
}) => {
  const playerRef = useRef<PlayerRef | null>(null)
  const [topTab, setTopTab] = useState<TopStudioTab>('lyric-studio')
  const [studioMode, setStudioMode] = useState<StudioMode>('lyric')
  const [lastViralMode, setLastViralMode] = useState<ViralModeId>('shazam')
  const isViralMode = studioMode === 'month' || studioMode === 'shazam' || studioMode === 'dnd'
  const telegramPush: TelegramPushConfig = scenario.telegramPush || DEFAULT_TELEGRAM_PUSH
  const handleTelegramPushChange = (next: TelegramPushConfig) => {
    onScenarioChange({ ...scenario, telegramPush: next })
  }
  const [platform, setPlatform] = useState<'ytmusic' | 'soundcloud' | 'url'>('ytmusic')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<SearchTrackItem[]>([])
  const [loadedTrack, setLoadedTrack] = useState<TrackLoadedResponse | null>(null)
  const [pipelineBusy, setPipelineBusy] = useState(false)
  const [pipelineProgress, setPipelineProgress] = useState<{
    step: number
    totalSteps: number
    percent: number
    label: string
  } | null>(null)
  const [statusMsg, setStatusMsg] = useState('Готов к работе · Lyric Sync 3.0')
  const [errorMsg, setErrorMsg] = useState('')
  const [showSettings, setShowSettings] = useState(false)
  const [activeTab, setActiveTab] = useState<EditorTab>('lyrics')
  const [editableLyrics, setEditableLyrics] = useState(() =>
    scenario.lyrics
      .reduce<string[][]>((acc, w) => {
        if (!acc[w.lineIndex]) acc[w.lineIndex] = []
        acc[w.lineIndex].push(w.word)
        return acc
      }, [])
      .map((line) => line.join(' '))
      .join('\n'),
  )
  const [renderJob, setRenderJob] = useState<RenderStatus | null>(null)
  const [tapMode, setTapMode] = useState(false)
  const [tapLineIdx, setTapLineIdx] = useState(0)
  const [aligningEnergy, setAligningEnergy] = useState(false)

  const fps = scenario.fps || 30
  const durationInFrames = Math.max(90, Math.round(((scenario.durationMs || 22000) / 1000) * fps))
  const isVertical = scenario.aspectRatio === '9:16'
  const syncOffsetMs = scenario.theme.syncOffsetMs ?? 80
  const lineGroups = React.useMemo(() => groupLyricsIntoLines(scenario.lyrics), [scenario.lyrics])

  const handleAutoBeatAlign = async () => {
    const text = editableLyrics.trim()
    if (!text) return
    sound.playClick()
    setAligningEnergy(true)
    try {
      const res = await autoAlignLyricsByEnergy(
        text,
        scenario.track?.audioUrl,
        (scenario.durationMs || 22000) / 1000,
      )
      if (res.words.length > 0) {
        onScenarioChange({
          ...scenario,
          lyrics: res.words,
          theme: { ...scenario.theme, bpm: res.bpmEstimate },
        })
        sound.playSuccess()
        setStatusMsg(`Авто-тайминг: ${res.bpmEstimate} BPM (${res.method})`)
      }
    } finally {
      setAligningEnergy(false)
    }
  }

  const handleTapBeat = () => {
    const rawLines = editableLyrics
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean)
    if (rawLines.length === 0) return

    const player = playerRef.current
    if (player && !player.isPlaying()) {
      try {
        player.play()
      } catch {
        // ignore
      }
    }
    const frameNow = player ? player.getCurrentFrame() : 0
    const nowMs = Math.max(0, Math.round((frameNow / fps) * 1000))
    const idx = Math.min(tapLineIdx, rawLines.length - 1)
    const totalMs = scenario.durationMs || 22000

    // Ensure baseline line groups exist for all editable lines
    const baseGroups = rawLines.map((lineText, i) => {
      const existing = lineGroups.find((g) => g.lineIndex === i)
      const fallbackStart = Math.round((i / rawLines.length) * totalMs)
      const fallbackEnd = Math.round(((i + 1) / rawLines.length) * totalMs)
      return {
        lineIndex: i,
        text: lineText,
        startMs: existing ? existing.startMs : fallbackStart,
        endMs: existing ? existing.endMs : fallbackEnd,
      }
    })

    if (idx > 0) {
      baseGroups[idx - 1].endMs = Math.max(baseGroups[idx - 1].startMs + 260, nowMs - 40)
    }
    baseGroups[idx].startMs = nowMs
    const nextLineStart = baseGroups[idx + 1]?.startMs
    baseGroups[idx].endMs =
      nextLineStart && nextLineStart > nowMs + 320
        ? nextLineStart - 40
        : Math.min(totalMs, nowMs + 2200)

    const rebuilt: LyricWord[] = []
    for (const g of baseGroups) {
      rebuilt.push(...buildWordsForLine(g.text, g.lineIndex, g.startMs, g.endMs))
    }

    sound.playClick()
    onScenarioChange({ ...scenario, lyrics: rebuilt })
    if (idx + 1 < rawLines.length) {
      setTapLineIdx(idx + 1)
      setStatusMsg(`Бит #${idx + 1}: ${(nowMs / 1000).toFixed(2)}s → жми Пробел для следующей`)
    } else {
      setTapMode(false)
      setTapLineIdx(0)
      sound.playSuccess()
      setStatusMsg('Все строки отбиты по битам!')
    }
  }

  useEffect(() => {
    if (!tapMode || activeTab !== 'lyrics') return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space') return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'TEXTAREA' || tag === 'INPUT') return
      e.preventDefault()
      handleTapBeat()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [tapMode, activeTab, tapLineIdx, editableLyrics, scenario, lineGroups])

  // Stop & detach any audio/video on unmount so ghost audio can never leak
  useEffect(() => {
    return () => {
      try {
        playerRef.current?.pause()
      } catch {
        // ignore
      }
      killAllMediaElements()
    }
  }, [])

  // Poll render status
  useEffect(() => {
    if (!renderJob || renderJob.status === 'done' || renderJob.status === 'error') return
    const timer = window.setInterval(() => {
      api
        .renderStatus(renderJob.jobId)
        .then((next) => {
          setRenderJob(next)
          if (next.status === 'done') {
            sound.playSuccess()
            const name = next.outputUrl ? next.outputUrl.split('/').pop() || 'render.mp4' : 'render.mp4'
            onRenderDone(name)
          } else if (next.status === 'error') {
            setErrorMsg(next.error || 'Ошибка рендера')
          }
        })
        .catch(() => {})
    }, 1000)
    return () => window.clearInterval(timer)
  }, [renderJob?.jobId, renderJob?.status])

  const handleCloseSafe = () => {
    try {
      playerRef.current?.pause()
    } catch {
      // ignore
    }
    killAllMediaElements()
    onCloseBranch(node.id)
  }

  const handleSwitchMode = (nextMode: StudioMode) => {
    if (nextMode === studioMode) return
    sound.playClick()
    if (studioMode === 'lyric') {
      try {
        playerRef.current?.pause()
      } catch {
        // ignore
      }
    }
    if (nextMode === 'month' || nextMode === 'shazam' || nextMode === 'dnd') {
      setLastViralMode(nextMode)
    }
    setStudioMode(nextMode)
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (!q) return
    setErrorMsg('')
    setSearching(true)
    try {
      if (platform === 'url' || /^https?:\/\//i.test(q)) {
        setResults([])
        setStatusMsg('Загрузка трека по URL...')
        const track = await api.downloadTrack({ url: q })
        setLoadedTrack(track)
        await runFullPipelineForTrack(track)
      } else {
        const items = await api.searchTracks(q, platform)
        setResults(items)
        if (!items.length) setStatusMsg('Треки не найдены')
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка поиска')
    } finally {
      setSearching(false)
    }
  }

  const handleSelectTrack = async (item: SearchTrackItem) => {
    setResults([])
    setErrorMsg('')
    setPipelineBusy(true)
    setStatusMsg(`Скачивание: ${item.title}...`)
    try {
      const track = await api.downloadTrack({
        url: item.webpageUrl,
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
      })
      setLoadedTrack(track)
      await runFullPipelineForTrack(track)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки трека')
      setPipelineBusy(false)
    }
  }

  const handleLocalUpload = async (file: File | null) => {
    if (!file) return
    setErrorMsg('')
    setPipelineBusy(true)
    setPipelineProgress({ step: 1, totalSteps: 4, percent: 8, label: 'Загрузка файла...' })
    setStatusMsg(`Импорт ${file.name}...`)
    try {
      const track = await api.uploadTrack(file)
      setLoadedTrack(track)
      await runFullPipelineForTrack(track)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта файла')
      setPipelineBusy(false)
    }
  }

  const runFullPipelineForTrack = async (track: TrackLoadedResponse, customLyricsText?: string) => {
    setPipelineBusy(true)
    setErrorMsg('')
    const clipStart = track.suggestedDropStartMs || 0
    const clipEnd = Math.min(
      track.durationMs,
      Math.max(clipStart + 16000, track.suggestedDropEndMs || clipStart + 22000),
    )

    try {
      setPipelineProgress({ step: 1, totalSteps: 4, percent: 15, label: '1/4 Очистка текста...' })
      const proc = await api.processClipAsync(
        {
          trackId: track.trackId,
          startMs: clipStart,
          endMs: clipEnd,
          useDemucs: false,
          customLyrics: customLyricsText,
        },
        (prog) => {
          setPipelineProgress(prog)
          setStatusMsg(prog.label)
        },
      )

      if (proc.plainLyrics) {
        setEditableLyrics(proc.plainLyrics)
      }

      const directed = await api.generateDirector({
        trackId: track.trackId,
        title: track.title,
        artist: track.artist,
        lyrics: proc.words,
        durationMs: proc.durationMs,
        watermark: scenario.theme.watermark || 'OBHOD Space',
      })

      const bpmVal = proc.bpm || directed.theme?.bpm || scenario.theme.bpm || 124
      onScenarioChange({
        ...scenario,
        track: {
          ...scenario.track,
          id: track.trackId,
          title: track.title,
          artist: track.artist,
          coverUrl: track.coverUrl || scenario.track.coverUrl,
          audioUrl: proc.clipAudioUrl,
          fullAudioUrl: track.fullAudioUrl,
          durationMs: proc.durationMs,
          fullDurationMs: track.durationMs,
          clipStartMs: clipStart,
          clipEndMs: clipEnd,
        },
        durationMs: proc.durationMs,
        theme: { ...directed.theme, bpm: bpmVal, syncOffsetMs },
        lyrics: directed.lyrics.length ? directed.lyrics : proc.words,
        widgets: directed.widgets,
        pushes: directed.pushes,
        promoSlot: directed.promoSlot,
      })

      sound.playSuccess()
      setPipelineProgress({ step: 4, totalSteps: 4, percent: 100, label: '4/4 Сборка сцен и битов — готово' })
      setStatusMsg(
        `Готово: ${track.title} · ${bpmVal} BPM · ${proc.alignmentMethod} (${fmtSec(clipStart / 1000)}–${fmtSec(clipEnd / 1000)})`,
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка обработки клипа')
    } finally {
      setPipelineBusy(false)
    }
  }

  const handleRebuildScenario = async () => {
    if (!loadedTrack) {
      setStatusMsg('Сначала загрузите или выберите трек')
      return
    }
    await runFullPipelineForTrack(loadedTrack, editableLyrics.trim() || undefined)
  }

  const handleStartRender = async () => {
    setErrorMsg('')
    try {
      sound.playClick()
      const job = await api.startRender(scenario, scenario.aspectRatio, 16)
      setRenderJob(job)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось запустить рендер')
    }
  }

  const isRendering = renderJob && (renderJob.status === 'queued' || renderJob.status === 'rendering')

  return (
    <div
      data-testid="lyric-studio-branch"
      className="flex flex-col gap-2.5 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Top TikTok Studio Tabs: [ Lyric Studio ] | [ AI Carousels ] + Sub-mode + Close (×) */}
      <div className="flex items-center justify-between gap-2 shrink-0 pb-2 border-b border-white/[0.08]">
        <div className="flex items-center gap-2 flex-wrap">
          <div
            role="tablist"
            aria-label="Раздел TikTok Studio"
            className="inline-flex items-center rounded-xl bg-[#09090B] border border-white/[0.12] p-0.5 gap-0.5"
          >
            <button
              type="button"
              role="tab"
              aria-selected={topTab === 'lyric-studio'}
              data-testid="tiktok-tab-lyric"
              onClick={() => {
                sound.playClick()
                setTopTab('lyric-studio')
              }}
              className={`h-7 px-3 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-all ${
                topTab === 'lyric-studio'
                  ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
              }`}
            >
              <Music2 className="w-3 h-3" />
              <span>Lyric Studio</span>
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={topTab === 'ai-carousels'}
              data-testid="tiktok-tab-carousels"
              onClick={() => {
                sound.playClick()
                if (topTab === 'lyric-studio') {
                  try {
                    playerRef.current?.pause()
                  } catch {
                    // ignore
                  }
                }
                setTopTab('ai-carousels')
              }}
              className={`h-7 px-3 rounded-lg text-[11px] font-medium inline-flex items-center gap-1.5 transition-all ${
                topTab === 'ai-carousels'
                  ? 'bg-zinc-100 text-zinc-950 shadow-sm'
                  : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.05]'
              }`}
            >
              <Layers className="w-3 h-3" />
              <span>AI Carousels</span>
            </button>
          </div>

          {topTab === 'lyric-studio' && (
            <div
              role="tablist"
              aria-label="Режим Lyric Studio"
              className="inline-flex items-center flex-wrap rounded-lg bg-[#09090B]/80 border border-white/[0.08] p-0.5 gap-0.5"
            >
              <button
                type="button"
                role="tab"
                aria-selected={studioMode === 'lyric'}
                data-testid="studio-mode-lyric"
                onClick={() => handleSwitchMode('lyric')}
                className={`h-6 px-2.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 transition-all ${
                  studioMode === 'lyric'
                    ? 'bg-white/[0.12] text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Film className="w-2.5 h-2.5" />
                <span>Лирик-видео</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioMode === 'quiz'}
                data-testid="studio-mode-quiz"
                onClick={() => handleSwitchMode('quiz')}
                className={`h-6 px-2.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 transition-all ${
                  studioMode === 'quiz'
                    ? 'bg-white/[0.12] text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Headphones className="w-2.5 h-2.5" />
                <span>Угадай трек (Quiz)</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioMode === 'music-mix'}
                data-testid="studio-mode-music-mix"
                onClick={() => handleSwitchMode('music-mix')}
                className={`h-6 px-2.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 transition-all ${
                  studioMode === 'music-mix'
                    ? 'bg-white/[0.12] text-zinc-100'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <Disc3 className="w-2.5 h-2.5" />
                <span>Music Mix</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioMode === 'month'}
                data-testid="studio-mode-month"
                onClick={() => handleSwitchMode('month')}
                className={`h-6 px-2.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 transition-all ${
                  studioMode === 'month'
                    ? 'bg-white/[0.14] text-white shadow-sm'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <span>🗓 Месяц = Трек</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioMode === 'shazam'}
                data-testid="studio-mode-shazam"
                onClick={() => handleSwitchMode('shazam')}
                className={`h-6 px-2.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 transition-all ${
                  studioMode === 'shazam'
                    ? 'bg-[#0088FF]/25 text-sky-200 border border-[#0088FF]/35'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <span>🔍 Shazam POV</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={studioMode === 'dnd'}
                data-testid="studio-mode-dnd"
                onClick={() => handleSwitchMode('dnd')}
                className={`h-6 px-2.5 rounded-md text-[10px] font-medium inline-flex items-center gap-1 transition-all ${
                  studioMode === 'dnd'
                    ? 'bg-[#5E5CE6]/25 text-indigo-200 border border-[#5E5CE6]/35'
                    : 'text-zinc-500 hover:text-zinc-200'
                }`}
              >
                <span>🌙 Не беспокоить</span>
              </button>
            </div>
          )}
        </div>

        <div className="flex items-center gap-2">
          {topTab === 'ai-carousels' && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono-num text-[9.5px] text-zinc-400">
              <span>ОБХОД AI</span>
              <span className="text-zinc-600">•</span>
              <span>1080×1350</span>
              <span className="text-zinc-600">•</span>
              <span>PNG</span>
            </span>
          )}
          {topTab === 'lyric-studio' && studioMode === 'quiz' && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono-num text-[9.5px] text-zinc-400">
              <span>9:16</span>
              <span className="text-zinc-600">•</span>
              <span>1080×1920</span>
              <span className="text-zinc-600">•</span>
              <span>Web Audio DSP</span>
            </span>
          )}
          {topTab === 'lyric-studio' && studioMode === 'music-mix' && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono-num text-[9.5px] text-zinc-400">
              <span>2 Tracks</span>
              <span className="text-zinc-600">•</span>
              <span>EQ & FX</span>
              <span className="text-zinc-600">•</span>
              <span>Web Audio DSP</span>
            </span>
          )}
          {topTab === 'lyric-studio' && isViralMode && (
            <span className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white/[0.05] border border-white/[0.09] font-mono-num text-[9.5px] text-zinc-400">
              <span>9:16 Apple Motion</span>
              <span className="text-zinc-600">•</span>
              <span>1080×1920</span>
              <span className="text-zinc-600">•</span>
              <span>60fps</span>
            </span>
          )}
          <button
            type="button"
            data-testid="lyric-studio-close"
            onClick={handleCloseSafe}
            title="Закрыть студию"
            className="h-7 w-7 rounded-lg bg-[#18181B] hover:bg-rose-500/25 border border-white/10 flex items-center justify-center text-zinc-400 hover:text-white"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* TAB 2: AI Carousels (mounted on demand, preserved across tab switches) */}
      {topTab === 'ai-carousels' && (
        <AICarouselsStudio onNotify={onNotify} />
      )}

      {/* Keep MusicQuizStudio mounted across tab switches so state, uploads, and rendered video NEVER reset */}
      <div
        className={
          topTab === 'lyric-studio' && studioMode === 'quiz'
            ? 'flex-1 min-h-0 flex overflow-hidden'
            : 'hidden'
        }
        aria-hidden={topTab !== 'lyric-studio' || studioMode !== 'quiz'}
      >
        <MusicQuizStudio
          isActive={topTab === 'lyric-studio' && studioMode === 'quiz'}
          onExportDone={onRenderDone}
          telegramPush={telegramPush}
        />
      </div>

      {/* Keep MusicMix mounted across tab switches inside TikTok Studio */}
      <div
        className={
          topTab === 'lyric-studio' && studioMode === 'music-mix'
            ? 'flex-1 min-h-0 flex overflow-hidden'
            : 'hidden'
        }
        aria-hidden={topTab !== 'lyric-studio' || studioMode !== 'music-mix'}
      >
        <MusicMixNodeCard
          embedded
          isActive={topTab === 'lyric-studio' && studioMode === 'music-mix'}
        />
      </div>

      {/* Keep ViralModesStudio mounted across tab switches so Month / Shazam / DND state NEVER resets */}
      <div
        className={
          topTab === 'lyric-studio' && isViralMode
            ? 'flex-1 min-h-0 flex overflow-hidden'
            : 'hidden'
        }
        aria-hidden={topTab !== 'lyric-studio' || !isViralMode}
      >
        <ViralModesStudio
          mode={isViralMode ? studioMode : lastViralMode}
          isActive={topTab === 'lyric-studio' && isViralMode}
          telegramPush={telegramPush}
          onTelegramPushChange={handleTelegramPushChange}
          onRenderDone={onRenderDone}
          onNotify={onNotify}
        />
      </div>

      <div
        className={
          topTab === 'lyric-studio' && studioMode === 'lyric'
            ? 'flex-1 min-h-0 flex flex-col gap-2.5 overflow-hidden'
            : 'hidden'
        }
        aria-hidden={topTab !== 'lyric-studio' || studioMode !== 'lyric'}
      >
        {/* Top Toolbar: Source · Search · Найти · MP3/WAV · 9:16/16:9 */}
        <div className="flex flex-wrap items-center gap-1.5 relative shrink-0 pb-2 border-b border-white/[0.07]">
        <form onSubmit={handleSearch} className="flex-1 min-w-[260px] flex items-center gap-1.5">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as 'ytmusic' | 'soundcloud' | 'url')}
            className="h-7 rounded-lg bg-[#09090B] border border-white/10 px-2 text-[10.5px] text-zinc-200 focus:outline-none"
          >
            <option value="ytmusic">YouTube</option>
            <option value="soundcloud">SoundCloud</option>
            <option value="url">URL</option>
          </select>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Название трека, артист или ссылка (lmusic.kz / mp3)..."
            className="flex-1 h-7 rounded-lg bg-[#09090B] border border-white/10 px-2.5 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
          />
          <button
            type="submit"
            disabled={searching || pipelineBusy}
            className="h-7 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-45"
          >
            {searching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
            <span>Найти</span>
          </button>
        </form>

        <label className="h-7 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer">
          {pipelineBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
          <span>MP3/WAV</span>
          <input
            type="file"
            accept=".mp3,.wav,.m4a,.flac,.ogg,audio/*"
            className="hidden"
            onChange={(e) => handleLocalUpload(e.target.files?.[0] || null)}
          />
        </label>

        <div className="inline-flex rounded-lg bg-[#09090B] border border-white/10 p-0.5">
          {(['9:16', '16:9'] as AspectRatio[]).map((ratio) => {
            const active = scenario.aspectRatio === ratio
            return (
              <button
                key={ratio}
                type="button"
                onClick={() => onScenarioChange({ ...scenario, aspectRatio: ratio })}
                className={`px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1 ${
                  active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {ratio === '9:16' ? <Smartphone className="w-2.5 h-2.5" /> : <Monitor className="w-2.5 h-2.5" />}
                {ratio}
              </button>
            )
          })}
        </div>

        {/* Search Results Dropdown */}
        <AnimatePresence>
          {results.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={SPRING}
              className="absolute left-0 right-0 top-9 z-30 rounded-xl bg-[#111114]/[0.98] backdrop-blur-xl border border-white/15 shadow-2xl p-1.5 max-h-52 overflow-y-auto space-y-1"
            >
              <div className="flex items-center justify-between px-2 py-0.5 text-[9.5px] font-mono-num text-zinc-500">
                <span>РЕЗУЛЬТАТЫ ПОИСКА</span>
                <button type="button" onClick={() => setResults([])} className="hover:text-zinc-200">
                  Закрыть
                </button>
              </div>
              {results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTrack(item)}
                  className="w-full text-left px-2 py-1.5 rounded-lg hover:bg-white/[0.06] flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-medium text-zinc-100 truncate">{item.title}</div>
                    <div className="text-[10px] text-zinc-500 truncate">{item.artist}</div>
                  </div>
                  <span className="font-mono-num text-[10px] text-zinc-400 shrink-0">
                    {item.durationSec ? fmtSec(item.durationSec) : ''}
                  </span>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Main 2-Column Body (Sketch Layout: Left Workspace + Right Vertical Player & Render) */}
      <div className="flex-1 min-h-0 flex gap-3 overflow-hidden">
        {/* LEFT COLUMN: Pipeline Status, Hidden/Expandable Tabs, Bottom Actions */}
        <div className="flex-1 min-w-0 flex flex-col gap-2 min-h-0">
          {/* Status + 4-Stage Progress Bar */}
          <div className="rounded-xl bg-[#09090B] border border-white/[0.08] px-3 py-2 shrink-0 space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span
                className={`font-mono-num text-[10.5px] truncate ${
                  errorMsg ? 'text-rose-300' : 'text-zinc-200'
                }`}
              >
                {errorMsg || statusMsg}
              </span>
              {pipelineProgress && (
                <span className="font-mono-num text-[10px] text-zinc-400 shrink-0">
                  {pipelineProgress.percent}%
                </span>
              )}
            </div>
            {(pipelineBusy || pipelineProgress) && (
              <div className="w-full h-1.5 rounded-full bg-white/[0.08] overflow-hidden">
                <div
                  style={{ width: `${pipelineProgress?.percent ?? 12}%` }}
                  className="h-full bg-zinc-100 rounded-full transition-all duration-300"
                />
              </div>
            )}
          </div>

          {/* Collapsible Settings & Tabs Header (always clickable to expand) */}
          <div className="flex flex-wrap items-center gap-1 shrink-0">
            {(
              [
                { id: 'lyrics', label: 'Текст и тайминги' },
                { id: 'widgets', label: 'Виджеты' },
                { id: 'pushes', label: 'Пуши' },
                { id: 'design', label: 'Реклама / Дизайн' },
              ] as const
            ).map((t) => {
              const active = showSettings && activeTab === t.id
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (showSettings && activeTab === t.id) {
                      setShowSettings(false)
                    } else {
                      setActiveTab(t.id)
                      setShowSettings(true)
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[10.5px] border ${
                    active
                      ? 'bg-zinc-100 text-zinc-950 border-white/20 font-medium'
                      : 'bg-[#09090B] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                  }`}
                >
                  {t.label}
                </button>
              )
            })}
          </div>

          {/* Expandable Tab Content Area */}
          <div className="flex-1 min-h-0 overflow-y-auto pr-1">
            {!showSettings ? (
              <div className="h-full min-h-[140px] rounded-xl border border-dashed border-white/[0.08] bg-[#09090B]/60 p-4 flex flex-col justify-between">
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-zinc-200">
                    {scenario.track.title} — {scenario.track.artist}
                  </div>
                  <div className="font-mono-num text-[10px] text-zinc-500">
                    {scenario.theme.bpm || 124} BPM · {scenario.lyrics.length} слов · Упреждение{' '}
                    {syncOffsetMs > 0 ? `+${syncOffsetMs}` : syncOffsetMs} мс · Отрывок{' '}
                    {fmtSec((scenario.track.clipStartMs ?? 65000) / 1000)} /{' '}
                    {fmtSec((scenario.track.fullDurationMs ?? 220000) / 1000)}
                  </div>
                </div>
                <div className="text-[10.5px] text-zinc-500 leading-relaxed">
                  Нажмите на любую вкладку выше или кнопку «Настройки» снизу, чтобы отредактировать
                  очищенный текст, подкрутить тайминги, виджеты, пуши или рекламный блок.
                </div>
              </div>
            ) : activeTab === 'lyrics' ? (
              <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono-num text-[10px] text-zinc-400">
                    Сдвиг текста: {syncOffsetMs > 0 ? `+${syncOffsetMs}` : syncOffsetMs} мс
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        onScenarioChange({
                          ...scenario,
                          theme: { ...scenario.theme, syncOffsetMs: Math.max(-500, syncOffsetMs - 50) },
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/10 font-mono-num text-[9.5px] text-zinc-300 hover:text-white"
                    >
                      -50ms
                    </button>
                    <input
                      type="range"
                      min={-500}
                      max={500}
                      step={10}
                      value={syncOffsetMs}
                      onChange={(e) =>
                        onScenarioChange({
                          ...scenario,
                          theme: { ...scenario.theme, syncOffsetMs: Number(e.target.value) },
                        })
                      }
                      className="w-28 accent-zinc-100"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        onScenarioChange({
                          ...scenario,
                          theme: { ...scenario.theme, syncOffsetMs: Math.min(500, syncOffsetMs + 50) },
                        })
                      }
                      className="px-1.5 py-0.5 rounded bg-[#18181B] border border-white/10 font-mono-num text-[9.5px] text-zinc-300 hover:text-white"
                    >
                      +50ms
                    </button>
                  </div>
                </div>
                <textarea
                  value={editableLyrics}
                  onChange={(e) => setEditableLyrics(e.target.value)}
                  rows={4}
                  placeholder="Очищенный текст песни (каждая строка — отдельный блок)..."
                  className="w-full rounded-lg bg-[#111114] border border-white/10 p-2 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25 resize-y"
                />
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={aligningEnergy || !editableLyrics.trim()}
                      onClick={handleAutoBeatAlign}
                      className="h-7 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-zinc-200 text-[10.5px] font-medium inline-flex items-center gap-1 disabled:opacity-45"
                    >
                      {aligningEnergy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Wand2 className="w-3 h-3" />}
                      <span>Авто-тайминг по битам</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        if (!tapMode) {
                          setTapMode(true)
                          setTapLineIdx(0)
                          handleTapBeat()
                        } else {
                          handleTapBeat()
                        }
                      }}
                      className={`h-7 px-2.5 rounded-lg text-[10.5px] font-medium inline-flex items-center gap-1 border ${
                        tapMode
                          ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                          : 'bg-[#18181B] hover:bg-zinc-800 border-white/10 text-zinc-200'
                      }`}
                    >
                      <span>{tapMode ? `Поймать бит (#${tapLineIdx + 1} · Space)` : 'Поймать бит (Space)'}</span>
                    </button>
                  </div>

                  <button
                    type="button"
                    disabled={pipelineBusy || !loadedTrack}
                    onClick={() =>
                      loadedTrack &&
                      runFullPipelineForTrack(loadedTrack, editableLyrics.trim() || undefined)
                    }
                    className="h-7 px-3 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-[10.5px] font-medium inline-flex items-center gap-1 disabled:opacity-45"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Пересинхронизировать</span>
                  </button>
                </div>

                {/* Interactive Line Timecode List */}
                {lineGroups.length > 0 && (
                  <div className="max-h-32 overflow-y-auto space-y-1 pr-1 border-t border-white/[0.06] pt-2">
                    {lineGroups.map((lg, i) => (
                      <button
                        key={lg.lineIndex}
                        type="button"
                        onClick={() => {
                          setTapMode(true)
                          setTapLineIdx(i)
                        }}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1 rounded text-left text-[10.5px] transition-colors ${
                          tapMode && tapLineIdx === i
                            ? 'bg-emerald-500/15 border border-emerald-400/35 text-white'
                            : 'bg-[#111114] border border-white/[0.05] text-zinc-300 hover:border-white/15'
                        }`}
                      >
                        <span className="truncate">{lg.text}</span>
                        <span className="font-mono-num text-[9.5px] text-zinc-500 shrink-0">
                          {(lg.startMs / 1000).toFixed(2)}s–{(lg.endMs / 1000).toFixed(2)}s
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <ScenarioEditor
                scenario={scenario}
                onChange={onScenarioChange}
                controlledTab={activeTab}
                hideTabBar
              />
            )}
          </div>

          {/* Bottom Left Controls: Настройки + Пересобрать сценарий */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-white/[0.07] shrink-0">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                data-testid="lyric-studio-settings-btn"
                onClick={() => {
                  sound.playClick()
                  setShowSettings((v) => !v)
                }}
                className={`h-7 px-3 rounded-full text-[11px] font-medium inline-flex items-center gap-1.5 border ${
                  showSettings
                    ? 'bg-zinc-100 text-zinc-950 border-white/20'
                    : 'bg-[#18181B] text-zinc-200 border-white/10 hover:bg-zinc-800'
                }`}
              >
                <SlidersHorizontal className="w-3 h-3" />
                <span>Настройки</span>
              </button>

              <button
                type="button"
                disabled={pipelineBusy}
                onClick={handleRebuildScenario}
                className="h-7 px-3 rounded-full bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[11px] text-zinc-300 inline-flex items-center gap-1.5 disabled:opacity-45"
              >
                <Wand2 className="w-3 h-3" />
                <span>Пересобрать сценарий</span>
              </button>
            </div>

            {renderJob && (
              <span className="font-mono-num text-[10px] text-zinc-400">
                {renderJob.progress.toFixed(0)}%
                {renderJob.status === 'done' && renderJob.outputUrl && (
                  <a
                    href={renderJob.outputUrl}
                    download
                    className="ml-1.5 inline-flex items-center gap-1 text-emerald-300 underline"
                  >
                    <Download className="w-2.5 h-2.5" /> MP4
                  </a>
                )}
              </span>
            )}
          </div>
        </div>

        {/* RIGHT COLUMN: True 9:16 Aspect-Ratio Preview Player + Рендер MP4 button underneath */}
        <div className="w-[330px] lg:w-[372px] shrink-0 flex flex-col gap-2 min-h-0">
          <VideoPreviewFrame
            aspectRatio={isVertical ? '9:16' : '16:9'}
            logicalWidth={isVertical ? 1080 : 1920}
            logicalHeight={isVertical ? 1920 : 1080}
            borderRadius={14}
            testId="lyric-preview-frame"
          >
            <Player
              ref={playerRef}
              component={LyricDashboard}
              inputProps={scenario}
              durationInFrames={durationInFrames}
              compositionWidth={isVertical ? 1080 : 1920}
              compositionHeight={isVertical ? 1920 : 1080}
              fps={fps}
              controls
              loop
              style={{ width: '100%', height: '100%', objectFit: 'contain' }}
            />
          </VideoPreviewFrame>

          <button
            type="button"
            disabled={isRendering}
            onClick={handleStartRender}
            className="h-8 w-full rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-45 shrink-0"
          >
            {isRendering ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Film className="w-3.5 h-3.5" />}
            <span>{isRendering ? `Рендер ${renderJob.progress.toFixed(0)}%` : 'Рендер MP4'}</span>
          </button>
        </div>
      </div>
      </div>
    </div>
  )
}
