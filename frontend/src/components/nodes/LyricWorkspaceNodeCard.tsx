import React, { useEffect, useMemo, useRef, useState } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { Player, PlayerRef } from '@remotion/player'
import {
  Download,
  Film,
  Loader2,
  Monitor,
  Search,
  SlidersHorizontal,
  Smartphone,
  Upload,
  Wand2,
  X,
} from 'lucide-react'
import { AspectRatio, Scenario } from '../../modules/lyric_studio/types/scenario'
import {
  api,
  HealthInfo,
  RenderStatus,
  SearchTrackItem,
  TrackLoadedResponse,
} from '../../modules/lyric_studio/api'
import { LyricDashboard } from '../../modules/lyric_studio/remotion/LyricDashboard'
import { ScenarioEditor } from '../../modules/lyric_studio/components/ScenarioEditor'
import { WaveformTrimmer } from '../../modules/lyric_studio/components/WaveformTrimmer'
import { WorkspaceNode } from '../../types'
import { sound } from '../../services/sound'

interface LyricWorkspaceNodeCardProps {
  node: WorkspaceNode
  scenario: Scenario
  onScenarioChange: (next: Scenario) => void
  onCloseBranch: (nodeId: string) => void
  onRenderDone?: (filename: string) => void
}

const SPRING = { type: 'spring' as const, stiffness: 380, damping: 30, mass: 0.8 }

function fmtClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000))
  const m = Math.floor(s / 60)
  return `${String(m).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`
}

function killAllMediaElements() {
  document.querySelectorAll('audio, video').forEach((el) => {
    try {
      const m = el as HTMLMediaElement
      m.pause()
      m.currentTime = 0
      m.src = ''
      m.removeAttribute('src')
      m.load()
    } catch {
      // ignore
    }
  })
}

export const LyricWorkspaceNodeCard: React.FC<LyricWorkspaceNodeCardProps> = ({
  node,
  scenario,
  onScenarioChange,
  onCloseBranch,
  onRenderDone,
}) => {
  const playerRef = useRef<PlayerRef | null>(null)

  const [showSettings, setShowSettings] = useState(false)
  const [health, setHealth] = useState<HealthInfo | null>(null)
  const [loadedTrack, setLoadedTrack] = useState<TrackLoadedResponse | null>(null)

  const [platform, setPlatform] = useState<'ytmusic' | 'soundcloud' | 'url'>('ytmusic')
  const [query, setQuery] = useState('')
  const [searching, setSearching] = useState(false)
  const [results, setResults] = useState<SearchTrackItem[]>([])
  const [pipelineBusy, setPipelineBusy] = useState(false)
  const [statusMsg, setStatusMsg] = useState<string | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [renderJob, setRenderJob] = useState<RenderStatus | null>(null)

  // Guarantee zero ghost audio on unmount
  useEffect(() => {
    api
      .health()
      .then((h) => {
        setHealth(h)
        setErrorMsg(null)
      })
      .catch(() => setErrorMsg('Бэкенд HQ Work недоступен на http://127.0.0.1:8765'))

    return () => {
      try {
        playerRef.current?.pause()
      } catch {
        // ignore
      }
      killAllMediaElements()
    }
  }, [])

  useEffect(() => {
    if (!renderJob || (renderJob.status !== 'queued' && renderJob.status !== 'rendering')) return
    const timer = window.setInterval(async () => {
      try {
        const next = await api.renderStatus(renderJob.jobId)
        setRenderJob(next)
        if (next.status === 'done' && next.outputUrl && onRenderDone) {
          onRenderDone(next.outputUrl.split('/').pop() || 'render.mp4')
        }
      } catch {
        // ignore
      }
    }, 900)
    return () => window.clearInterval(timer)
  }, [renderJob, onRenderDone])

  const handleCloseSafe = () => {
    try {
      playerRef.current?.pause()
    } catch {
      // ignore
    }
    killAllMediaElements()
    sound.playClick()
    onCloseBranch(node.id)
  }

  const runFullPipelineForTrack = async (
    track: TrackLoadedResponse,
    opts?: { startMs?: number; endMs?: number; useDemucs?: boolean; customLyrics?: string },
  ) => {
    setLoadedTrack(track)
    setResults([])
    setPipelineBusy(true)
    setErrorMsg(null)
    const startMs = opts?.startMs ?? track.suggestedDropStartMs
    const endMs = opts?.endMs ?? track.suggestedDropEndMs

    try {
      setStatusMsg(`1/2 Нарезка (${fmtClock(startMs)}–${fmtClock(endMs)}) + Lyric Sync 2.0...`)
      const clip = await api.processClip({
        trackId: track.trackId,
        startMs,
        endMs,
        useDemucs: opts?.useDemucs ?? false,
        customLyrics: opts?.customLyrics || undefined,
      })

      setStatusMsg(`2/2 Сборка сценария (${clip.words.length} слов, ${clip.alignmentMethod})...`)
      const directed = await api.generateDirector({
        trackId: track.trackId,
        title: track.title,
        artist: track.artist,
        lyrics: clip.words,
        durationMs: clip.durationMs,
        provider: 'local',
        watermark: scenario.theme.watermark,
      })

      onScenarioChange({
        ...scenario,
        durationMs: clip.durationMs,
        theme: {
          ...directed.theme,
          syncOffsetMs: scenario.theme.syncOffsetMs ?? 80,
        },
        track: {
          id: track.trackId,
          title: track.title,
          artist: track.artist,
          coverUrl: track.coverUrl,
          audioUrl: clip.clipAudioUrl,
          fullAudioUrl: track.fullAudioUrl,
          durationMs: clip.durationMs,
          fullDurationMs: track.durationMs,
          clipStartMs: clip.clipStartMs,
          clipEndMs: clip.clipEndMs,
        },
        lyrics: directed.lyrics,
        widgets: directed.widgets,
        pushes: directed.pushes,
        promoSlot: directed.promoSlot,
      })
      sound.playSuccess()
      setStatusMsg(
        `Готово: «${track.title}» (${fmtClock(clip.clipStartMs)} — ${fmtClock(clip.clipEndMs)} из ${fmtClock(track.durationMs)})`,
      )
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка обработки трека')
      setStatusMsg(null)
    } finally {
      setPipelineBusy(false)
    }
  }

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault()
    const q = query.trim()
    if (!q) return
    setErrorMsg(null)
    setSearching(true)
    try {
      const items = await api.searchTracks(q, platform)
      setResults(items)
      if (items.length === 0) setErrorMsg('Ничего не найдено — попробуй другой запрос или URL')
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка поиска')
    } finally {
      setSearching(false)
    }
  }

  const handleSelectTrack = async (item: SearchTrackItem) => {
    setPipelineBusy(true)
    setErrorMsg(null)
    setStatusMsg(`Скачивание «${item.title}» и анализ дропа...`)
    try {
      const loaded = await api.downloadTrack({
        url: item.webpageUrl,
        title: item.title,
        artist: item.artist,
        thumbnail: item.thumbnail,
      })
      await runFullPipelineForTrack(loaded)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка загрузки трека')
      setPipelineBusy(false)
    }
  }

  const handleLocalUpload = async (file: File | null) => {
    if (!file) return
    setPipelineBusy(true)
    setErrorMsg(null)
    setStatusMsg(`Импорт «${file.name}» · анализ энергии и дропа...`)
    try {
      const loaded = await api.uploadTrack(file)
      await runFullPipelineForTrack(loaded)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Ошибка импорта файла')
      setPipelineBusy(false)
    }
  }

  const handleStartRender = async () => {
    setErrorMsg(null)
    sound.playClick()
    try {
      const job = await api.startRender(scenario, scenario.aspectRatio, 20)
      setRenderJob(job)
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Не удалось запустить рендер')
    }
  }

  const isVertical = scenario.aspectRatio === '9:16'
  const fps = scenario.fps || 60
  const durationInFrames = useMemo(
    () => Math.max(60, Math.round((Math.max(3000, scenario.durationMs) / 1000) * fps)),
    [scenario.durationMs, fps],
  )
  const isRendering = renderJob?.status === 'queued' || renderJob?.status === 'rendering'
  const syncOffsetMs = scenario.theme.syncOffsetMs ?? 80

  return (
    <div
      data-testid="lyric-studio-branch"
      className="flex flex-col gap-2.5 text-xs h-full min-h-0"
      onPointerDown={(e) => e.stopPropagation()}
      onWheel={(e) => e.stopPropagation()}
    >
      {/* Compact Search / Import / Aspect Toolbar */}
      <div className="flex flex-wrap items-center gap-1.5 relative shrink-0">
        <form onSubmit={handleSearch} className="flex-1 min-w-[240px] flex items-center gap-1">
          <select
            value={platform}
            onChange={(e) => setPlatform(e.target.value as 'ytmusic' | 'soundcloud' | 'url')}
            className="h-7 rounded-lg bg-[#09090B] border border-white/10 px-1.5 text-[10.5px] text-zinc-300 focus:outline-none"
          >
            <option value="ytmusic">YT</option>
            <option value="soundcloud">SC</option>
            <option value="url">URL</option>
          </select>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Трек, артист или lmusic.kz / .mp3..."
            className="flex-1 h-7 rounded-lg bg-[#09090B] border border-white/10 px-2.5 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
          />
          <button
            type="submit"
            disabled={searching || pipelineBusy}
            className="h-7 px-2.5 rounded-lg bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-medium inline-flex items-center gap-1 disabled:opacity-45"
          >
            {searching ? <Loader2 className="w-3 h-3 animate-spin" /> : <Search className="w-3 h-3" />}
          </button>
        </form>

        <label className="h-7 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[11px] text-zinc-200 inline-flex items-center gap-1 cursor-pointer">
          {pipelineBusy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Upload className="w-3 h-3" />}
          <span>MP3</span>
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
                className={`px-2 py-0.5 rounded text-[10px] font-medium inline-flex items-center gap-1 transition-colors ${
                  active ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                {ratio === '9:16' ? <Smartphone className="w-2.5 h-2.5" /> : <Monitor className="w-2.5 h-2.5" />}
                {ratio}
              </button>
            )
          })}
        </div>

        <AnimatePresence>
          {results.length > 0 && (
            <motion.div
              initial={{ opacity: 0, y: -4 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -4 }}
              transition={SPRING}
              className="absolute left-0 right-0 top-8 z-30 rounded-xl bg-[#111114]/98 backdrop-blur-xl border border-white/15 shadow-2xl p-1.5 max-h-52 overflow-y-auto space-y-1"
            >
              <div className="flex items-center justify-between px-2 py-0.5 text-[9.5px] font-mono-num text-zinc-500">
                <span>РЕЗУЛЬТАТЫ</span>
                <button type="button" onClick={() => setResults([])} className="hover:text-zinc-200">
                  Закрыть
                </button>
              </div>
              {results.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleSelectTrack(item)}
                  className="w-full flex items-center gap-2 p-1.5 rounded-lg hover:bg-white/[0.08] text-left"
                >
                  {item.thumbnail ? (
                    <img src={item.thumbnail} alt="" className="w-8 h-8 rounded object-cover shrink-0" />
                  ) : (
                    <div className="w-8 h-8 rounded bg-white/10 flex items-center justify-center text-xs shrink-0">
                      ♪
                    </div>
                  )}
                  <div className="flex-1 min-w-0">
                    <div className="text-[11px] font-medium text-zinc-100 truncate">{item.title}</div>
                    <div className="text-[10px] text-zinc-400 truncate">{item.artist}</div>
                  </div>
                </button>
              ))}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Status / Error */}
      {(statusMsg || errorMsg) && (
        <div
          className={`px-2.5 py-1 rounded-lg text-[10.5px] border shrink-0 ${
            errorMsg
              ? 'bg-rose-500/15 border-rose-500/35 text-rose-300'
              : 'bg-[#09090B] border-white/10 text-zinc-300'
          }`}
        >
          {errorMsg || statusMsg}
        </div>
      )}

      {/* Adaptive Center Preview + Optional Slide-Out Settings */}
      <div className="flex-1 min-h-[240px] flex gap-2.5 overflow-hidden">
        <div className="flex-1 min-w-0 bg-[#09090B] border border-white/[0.07] rounded-xl p-2 flex items-center justify-center overflow-hidden">
          <div
            style={{
              height: isVertical ? '100%' : 'auto',
              width: isVertical ? 'auto' : '100%',
              maxHeight: '100%',
              maxWidth: '100%',
              aspectRatio: isVertical ? '9 / 16' : '16 / 9',
              borderRadius: 12,
              overflow: 'hidden',
            }}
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
              style={{ width: '100%', height: '100%' }}
            />
          </div>
        </div>

        <AnimatePresence initial={false}>
          {showSettings && (
            <motion.div
              initial={{ width: 0, opacity: 0 }}
              animate={{ width: 320, opacity: 1 }}
              exit={{ width: 0, opacity: 0 }}
              transition={SPRING}
              className="shrink-0 overflow-hidden"
            >
              <div className="w-[320px] h-full flex flex-col gap-2 overflow-y-auto pr-0.5">
                <div className="rounded-xl bg-[#09090B] border border-white/[0.08] p-2.5 space-y-1.5 shrink-0">
                  <div className="flex items-center justify-between text-[11px]">
                    <span className="text-zinc-300 font-medium">Сдвиг текста (мс)</span>
                    <span className="font-mono-num text-zinc-100">
                      {syncOffsetMs >= 0 ? `+${syncOffsetMs}ms` : `${syncOffsetMs}ms`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-500}
                    max={500}
                    step={20}
                    value={syncOffsetMs}
                    onChange={(e) =>
                      onScenarioChange({
                        ...scenario,
                        theme: { ...scenario.theme, syncOffsetMs: Number(e.target.value) },
                      })
                    }
                    className="w-full accent-zinc-100"
                  />
                </div>

                {loadedTrack && (
                  <WaveformTrimmer
                    track={loadedTrack}
                    demucsAvailable={Boolean(health?.demucsAvailable)}
                    processing={pipelineBusy}
                    onProcessClip={(opts) => runFullPipelineForTrack(loadedTrack, opts)}
                  />
                )}
                <ScenarioEditor scenario={scenario} onChange={onScenarioChange} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Bottom Controls */}
      <div className="flex items-center justify-between gap-2 pt-1 border-t border-white/[0.07] shrink-0">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            data-testid="lyric-studio-settings-btn"
            onClick={() => {
              sound.playClick()
              setShowSettings((v) => !v)
            }}
            className={`h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 border ${
              showSettings
                ? 'bg-zinc-100 text-zinc-950 border-white/20'
                : 'bg-[#18181B] text-zinc-200 border-white/10 hover:bg-zinc-800'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Настройки</span>
          </button>

          {loadedTrack && (
            <button
              type="button"
              disabled={pipelineBusy}
              onClick={() => runFullPipelineForTrack(loadedTrack)}
              className="h-7 px-2.5 rounded-full bg-[#18181B] hover:bg-zinc-800 border border-white/10 text-[11px] text-zinc-300 inline-flex items-center gap-1"
            >
              <Wand2 className="w-3 h-3" />
              <span>Sync</span>
            </button>
          )}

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

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={isRendering}
            onClick={handleStartRender}
            className="h-7 px-3 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-45"
          >
            {isRendering ? <Loader2 className="w-3 h-3 animate-spin" /> : <Film className="w-3 h-3" />}
            <span>{isRendering ? `${renderJob.progress.toFixed(0)}%` : 'Рендер MP4'}</span>
          </button>

          <button
            type="button"
            data-testid="lyric-studio-close"
            onClick={handleCloseSafe}
            className="h-7 px-2.5 rounded-full bg-[#18181B] hover:bg-rose-500/25 border border-white/10 text-[11px] text-zinc-300 hover:text-white inline-flex items-center gap-1"
          >
            <X className="w-3 h-3" />
            <span>Закрыть</span>
          </button>
        </div>
      </div>
    </div>
  )
}
