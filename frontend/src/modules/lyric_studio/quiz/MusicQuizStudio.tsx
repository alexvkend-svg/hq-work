import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Check,
  ChevronDown,
  ChevronUp,
  Download,
  Eye,
  Film,
  ImagePlus,
  Loader2,
  Music,
  Pause,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Search,
  Send,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  VolumeX,
  Wand2,
  X,
} from 'lucide-react'
import { sound } from '../../../services/sound'
import {
  hasGenuineMp4Header,
  prepareArtistQuizRounds,
  QuizDiscographyTrack,
  searchArtistTracks,
  transcodeQuizVideoToMp4,
} from './quizApi'
import {
  createExportAudioSession,
  detectLoudestHookStartSec,
  QuizLiveAudioEngine,
} from './quizAudio'
import { QuizAssetStore, renderQuizFrame } from './QuizCanvasRenderer'
import {
  createDefaultQuizConfig,
  createSampleRound,
  getQuizRoundsSpanSec,
  getQuizTotalDurationSec,
  getScenarioMeta,
  GUESS_DURATION_SEC,
  loadPersistedQuizState,
  MAX_QUIZ_ROUNDS,
  MIN_QUIZ_ROUNDS,
  normalizeTelegramHandle,
  QUIZ_DIFFICULTIES,
  QUIZ_HEIGHT,
  QUIZ_SCENARIOS,
  QUIZ_WIDTH,
  QuizConfig,
  QuizDifficulty,
  QuizRound,
  QuizScenarioId,
  resolveQuizTimeline,
  ROUND_DURATION_SEC,
  ROUND_STEP_SEC,
  savePersistedQuizState,
  saveTelegramHandle,
} from './quizTypes'

import { TelegramPushConfig } from '../viral/viralTypes'

interface MusicQuizStudioProps {
  isActive?: boolean
  telegramPush?: TelegramPushConfig
  onExportDone?: (filename: string) => void
}

function fmtSecShort(sec: number): string {
  const s = Math.max(0, sec)
  const m = Math.floor(s / 60)
  const r = Math.floor(s % 60)
  return `${String(m).padStart(2, '0')}:${String(r).padStart(2, '0')}`
}

function pickSupportedRecorderMime(): { mimeType: string; ext: 'mp4' | 'webm' } {
  // Prefer reliable WebM for MediaRecorder capture; backend ffmpeg transcodes to genuine H.264+AAC MP4.
  const candidates: Array<{ mimeType: string; ext: 'mp4' | 'webm' }> = [
    { mimeType: 'video/webm;codecs=vp9,opus', ext: 'webm' },
    { mimeType: 'video/webm;codecs=vp8,opus', ext: 'webm' },
    { mimeType: 'video/webm', ext: 'webm' },
    { mimeType: 'video/mp4;codecs=avc1,mp4a.40.2', ext: 'mp4' },
    { mimeType: 'video/mp4', ext: 'mp4' },
  ]
  if (typeof MediaRecorder === 'undefined') {
    return { mimeType: 'video/webm', ext: 'webm' }
  }
  for (const c of candidates) {
    try {
      if (MediaRecorder.isTypeSupported(c.mimeType)) return c
    } catch {
      // continue
    }
  }
  return { mimeType: '', ext: 'webm' }
}

export const MusicQuizStudio: React.FC<MusicQuizStudioProps> = ({
  isActive = true,
  telegramPush,
  onExportDone,
}) => {
  const telegramPushRef = useRef<TelegramPushConfig | undefined>(telegramPush)
  telegramPushRef.current = telegramPush
  const initialPersisted = useMemo(() => loadPersistedQuizState(), [])

  const [config, setConfig] = useState<QuizConfig>(
    () => initialPersisted?.config ?? createDefaultQuizConfig(),
  )
  const [activeRoundIdx, setActiveRoundIdx] = useState(
    () => initialPersisted?.activeRoundIdx ?? 0,
  )
  const [editingTg, setEditingTg] = useState(false)
  const [tgDraft, setTgDraft] = useState(() => config.telegramHandle)

  // 1-Click Artist Auto-Generator state (empty by default, persisted in localStorage)
  const [artistQuery, setArtistQuery] = useState(() => initialPersisted?.artistQuery ?? '')
  const [targetRoundCount, setTargetRoundCount] = useState<3 | 4 | 5>(
    () => initialPersisted?.targetRoundCount ?? 3,
  )
  const [autoBusy, setAutoBusy] = useState(false)
  const [autoStatus, setAutoStatus] = useState('')
  const [autoError, setAutoError] = useState('')
  const [foundTracks, setFoundTracks] = useState<QuizDiscographyTrack[]>(
    () => (initialPersisted?.foundTracks as QuizDiscographyTrack[] | undefined) ?? [],
  )
  const [selectedTrackIds, setSelectedTrackIds] = useState<string[]>(
    () => initialPersisted?.selectedTrackIds ?? [],
  )
  const [showTracksPicker, setShowTracksPicker] = useState(false)
  const [previewingTrackId, setPreviewingTrackId] = useState<string | null>(null)

  // Preview playback state
  const [previewMode, setPreviewMode] = useState<'full' | 'round'>('full')
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTimeSec, setCurrentTimeSec] = useState(1.15)
  const [auditioningRoundId, setAuditioningRoundId] = useState<string | null>(null)

  // Export & In-App Video Preview Modal state
  const [exporting, setExporting] = useState(false)
  const [exportProgress, setExportProgress] = useState(0)
  const [exportStatus, setExportStatus] = useState('')
  const [exportResult, setExportResult] = useState<{
    url: string
    filename: string
    ext: 'mp4' | 'webm'
    codecLabel: string
  } | null>(null)
  const [showVideoPreviewModal, setShowVideoPreviewModal] = useState(false)
  const [exportError, setExportError] = useState('')

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const tgInputRef = useRef<HTMLInputElement | null>(null)
  const audioEngineRef = useRef<QuizLiveAudioEngine | null>(null)
  const assetStoreRef = useRef<QuizAssetStore | null>(null)
  const createdObjectUrlsRef = useRef<Set<string>>(new Set())

  // Mutable refs for smooth 60fps animation loop without React re-render stalls
  const configRef = useRef(config)
  configRef.current = config
  const previewModeRef = useRef(previewMode)
  previewModeRef.current = previewMode
  const activeRoundIdxRef = useRef(activeRoundIdx)
  activeRoundIdxRef.current = activeRoundIdx
  const isPlayingRef = useRef(isPlaying)
  isPlayingRef.current = isPlaying
  const timeRef = useRef(currentTimeSec)
  const lastFrameMsRef = useRef<number | null>(null)
  const lastAudioRoundKeyRef = useRef<string>('')
  const chimePlayedForRoundRef = useRef<number>(-1)
  const exportCancelRef = useRef<(() => void) | null>(null)

  const totalDurationSec = useMemo(
    () => (previewMode === 'round' ? ROUND_DURATION_SEC : getQuizTotalDurationSec(config.rounds.length)),
    [previewMode, config.rounds.length],
  )
  const totalDurationRef = useRef(totalDurationSec)
  totalDurationRef.current = totalDurationSec

  const activeRound = config.rounds[Math.min(activeRoundIdx, config.rounds.length - 1)]

  // Lazily instantiate audio engine & asset store once
  if (!audioEngineRef.current) {
    audioEngineRef.current = new QuizLiveAudioEngine()
  }
  if (!assetStoreRef.current) {
    assetStoreRef.current = new QuizAssetStore()
  }

  // Track object URLs for clean disposal
  const registerObjectUrl = useCallback((url: string) => {
    createdObjectUrlsRef.current.add(url)
    return url
  }, [])

  // Preload cover images whenever config changes
  useEffect(() => {
    assetStoreRef.current?.preloadConfig(config)
  }, [config])

  // Persist complete quiz state to localStorage (`obhod_music_quiz_state_v1`)
  useEffect(() => {
    savePersistedQuizState({
      artistQuery,
      targetRoundCount,
      activeRoundIdx,
      config,
      foundTracks,
      selectedTrackIds,
    })
  }, [artistQuery, targetRoundCount, activeRoundIdx, config, foundTracks, selectedTrackIds])

  // Pause live quiz audio cleanly when user switches to the Lyric Video tab (without unmounting!)
  useEffect(() => {
    if (!isActive) {
      if (isPlayingRef.current) {
        setIsPlaying(false)
      }
      setAuditioningRoundId(null)
      setPreviewingTrackId(null)
      lastAudioRoundKeyRef.current = ''
      audioEngineRef.current?.stop()
    }
  }, [isActive])

  // Cleanup everything cleanly on unmount (no ghost audio or leaked blobs!)
  useEffect(() => {
    return () => {
      exportCancelRef.current?.()
      audioEngineRef.current?.dispose()
      createdObjectUrlsRef.current.forEach((u) => {
        try {
          URL.revokeObjectURL(u)
        } catch {
          // ignore
        }
      })
      createdObjectUrlsRef.current.clear()
    }
  }, [])

  // Sync TG input focus on 1-click edit
  useEffect(() => {
    if (editingTg) {
      tgInputRef.current?.focus()
      tgInputRef.current?.select()
    }
  }, [editingTg])

  const commitTgHandle = useCallback((rawValue: string) => {
    const normalized = normalizeTelegramHandle(rawValue)
    saveTelegramHandle(normalized)
    setTgDraft(normalized)
    setConfig((prev) => ({ ...prev, telegramHandle: normalized }))
    setEditingTg(false)
  }, [])

  // Update helper for active round
  const updateRound = useCallback((idx: number, updater: (r: QuizRound) => QuizRound) => {
    setConfig((prev) => ({
      ...prev,
      rounds: prev.rounds.map((r, i) => (i === idx ? updater(r) : r)),
    }))
  }, [])

  // Sync audio playback (with Wet/Dry DSP -> Clean Reveal lifecycle) to active timeline position
  const syncLiveAudioForTime = useCallback((tSec: number) => {
    const engine = audioEngineRef.current
    if (!engine) return

    const cfg = configRef.current
    const mode = previewModeRef.current
    const tl = resolveQuizTimeline(
      tSec,
      cfg.rounds.length,
      mode === 'round' ? activeRoundIdxRef.current : null,
    )

    if (tl.kind === 'outro' || tl.kind === 'transition') {
      if (lastAudioRoundKeyRef.current !== tl.kind) {
        lastAudioRoundKeyRef.current = tl.kind
        engine.stop()
      }
      return
    }

    const rIdx = tl.roundIndex
    const rTime = tl.roundLocalSec
    const round = cfg.rounds[rIdx]
    const roundKey = `${rIdx}:${round.id}:${round.scenarioId}:${round.audioUrl || 'synth'}:${round.startSec}`

    if (lastAudioRoundKeyRef.current !== roundKey) {
      lastAudioRoundKeyRef.current = roundKey
      chimePlayedForRoundRef.current = rTime >= GUESS_DURATION_SEC ? rIdx : -1
      void engine.playRoundSnippet({
        roundId: round.id,
        audioUrl: round.audioUrl,
        startSec: round.startSec,
        offsetWithinRoundSec: rTime,
        durationSec: Math.max(0.25, ROUND_DURATION_SEC - rTime),
        scenarioId: round.scenarioId,
        useSyntheticFallback: true,
      })
    }

    if (rTime >= GUESS_DURATION_SEC && chimePlayedForRoundRef.current !== rIdx) {
      chimePlayedForRoundRef.current = rIdx
      engine.triggerRevealChime()
    }
  }, [])

  // Continuous live canvas render loop (60fps when playing, crisp redraw on edits/scrubs)
  useEffect(() => {
    let rafId = 0
    let lastUiSyncMs = 0

    const tick = (nowMs: number) => {
      const canvas = previewCanvasRef.current
      const assets = assetStoreRef.current
      const engine = audioEngineRef.current

      if (isPlayingRef.current) {
        if (lastFrameMsRef.current !== null) {
          const dt = Math.min(0.1, (nowMs - lastFrameMsRef.current) / 1000)
          let nextT = timeRef.current + dt
          const dur = totalDurationRef.current
          if (nextT >= dur) {
            nextT = 0
            lastAudioRoundKeyRef.current = ''
            chimePlayedForRoundRef.current = -1
          }
          timeRef.current = nextT
        }
        lastFrameMsRef.current = nowMs
        syncLiveAudioForTime(timeRef.current)

        if (nowMs - lastUiSyncMs > 65) {
          lastUiSyncMs = nowMs
          setCurrentTimeSec(timeRef.current)
        }
      } else {
        lastFrameMsRef.current = null
      }

      if (canvas && assets && engine) {
        const ctx = canvas.getContext('2d')
        if (ctx) {
          const eqLevels = engine.getFrequencyLevels(
            18,
            isPlayingRef.current ? timeRef.current : nowMs / 1000,
            isPlayingRef.current || auditioningRoundId !== null || previewingTrackId !== null,
          )
          renderQuizFrame(ctx, assets, {
            config: configRef.current,
            timeSec: timeRef.current,
            frequencyLevels: eqLevels,
            singleRoundIndex: previewModeRef.current === 'round' ? activeRoundIdxRef.current : null,
            telegramPush: telegramPushRef.current,
          })
        }
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => window.cancelAnimationFrame(rafId)
  }, [syncLiveAudioForTime, auditioningRoundId, previewingTrackId])

  const togglePlay = () => {
    sound.playClick()
    if (auditioningRoundId) {
      setAuditioningRoundId(null)
    }
    if (previewingTrackId) {
      setPreviewingTrackId(null)
    }
    if (isPlaying) {
      setIsPlaying(false)
      lastAudioRoundKeyRef.current = ''
      audioEngineRef.current?.stop()
    } else {
      lastAudioRoundKeyRef.current = ''
      chimePlayedForRoundRef.current = -1
      setIsPlaying(true)
    }
  }

  const handleScrub = (nextSec: number) => {
    timeRef.current = nextSec
    setCurrentTimeSec(nextSec)
    if (isPlaying) {
      lastAudioRoundKeyRef.current = ''
      syncLiveAudioForTime(nextSec)
    }
  }

  const handleAuditionRound = async (round: QuizRound) => {
    sound.playClick()
    if (isPlaying) {
      setIsPlaying(false)
      lastAudioRoundKeyRef.current = ''
    }
    if (previewingTrackId) {
      setPreviewingTrackId(null)
    }
    if (auditioningRoundId === round.id) {
      audioEngineRef.current?.stop()
      setAuditioningRoundId(null)
      return
    }
    setAuditioningRoundId(round.id)
    await audioEngineRef.current?.auditionRound(round, () => {
      setAuditioningRoundId((curr) => (curr === round.id ? null : curr))
    })
  }

  /**
   * Runs client-side Web Audio RMS peak detection on newly prepared rounds (especially useful
   * when running in direct iTunes client-fallback mode without local backend).
   */
  const refineRoundsWithClientRms = useCallback(async (rounds: QuizRound[]) => {
    const engine = audioEngineRef.current
    if (!engine) return
    await Promise.all(
      rounds.map(async (r) => {
        if (!r.audioUrl) return
        const decoded = await engine.decodeAudioUrl(r.audioUrl)
        if (!decoded) return
        const bestStart = detectLoudestHookStartSec(decoded, ROUND_DURATION_SEC)
        const dur = Math.max(8, Math.round(decoded.duration))
        setConfig((prev) => ({
          ...prev,
          rounds: prev.rounds.map((item) =>
            item.id === r.id
              ? { ...item, startSec: bestStart, audioDurationSec: dur }
              : item,
          ),
        }))
      }),
    )
  }, [])

  const applyPreparedRounds = useCallback(
    (artistLabel: string, preparedRounds: QuizRound[], via: 'backend' | 'client-fallback') => {
      setConfig((prev) => ({
        ...prev,
        artistName: artistLabel.toUpperCase(),
        rounds: preparedRounds,
      }))
      setActiveRoundIdx(0)
      timeRef.current = 1.15
      setCurrentTimeSec(1.15)
      lastAudioRoundKeyRef.current = ''
      chimePlayedForRoundRef.current = -1

      if (via === 'client-fallback') {
        void refineRoundsWithClientRms(preparedRounds)
      }
    },
    [refineRoundsWithClientRms],
  )

  const handleAutoGenerateQuiz = async (overrideArtist?: string, overrideSelected?: QuizDiscographyTrack[]) => {
    const term = (overrideArtist ?? artistQuery).trim()
    if (!term || autoBusy) return
    sound.playClick()
    if (isPlaying) {
      setIsPlaying(false)
      audioEngineRef.current?.stop()
    }
    setAuditioningRoundId(null)
    setPreviewingTrackId(null)
    setAutoError('')
    setAutoBusy(true)

    try {
      let discography = foundTracks
      let resolvedArtist = term

      if (!overrideSelected) {
        setAutoStatus(`Поиск треков «${term}» (iTunes / Deezer / YT)...`)
        const searchRes = await searchArtistTracks(term, 25)
        if (!searchRes.tracks.length) {
          throw new Error(`По запросу «${term}» треки не найдены`)
        }
        discography = searchRes.tracks
        resolvedArtist = searchRes.artist || term
        setFoundTracks(discography)
        const initialSelected = discography
          .filter((t) => Boolean(t.previewUrl || t.source === 'youtube'))
          .slice(0, targetRoundCount)
          .map((t) => t.id)
        setSelectedTrackIds(
          initialSelected.length >= targetRoundCount
            ? initialSelected
            : discography.slice(0, targetRoundCount).map((t) => t.id),
        )
        setShowTracksPicker(true)
      }

      setAutoStatus(`Сборка ${targetRoundCount} раундов, обложек и RMS-припевов...`)
      const chosen =
        overrideSelected ??
        discography.filter((t) => selectedTrackIds.includes(t.id)).slice(0, targetRoundCount)

      const prepared = await prepareArtistQuizRounds({
        artist: resolvedArtist,
        roundCount: targetRoundCount,
        selectedTracks: overrideSelected ? chosen : undefined,
        tracks: discography,
      })

      applyPreparedRounds(prepared.artist || resolvedArtist, prepared.rounds, prepared.via)
      setAutoStatus(
        `Готово: ${prepared.artist || resolvedArtist} · ${prepared.rounds.length} раундов · RMS-хуки найдены`,
      )
      sound.playSuccess()
    } catch (err) {
      setAutoError(err instanceof Error ? err.message : 'Ошибка автогенерации квиза')
      setAutoStatus('')
    } finally {
      setAutoBusy(false)
    }
  }

  const handleToggleTrackSelection = (trackId: string) => {
    sound.playClick()
    setSelectedTrackIds((prev) => {
      if (prev.includes(trackId)) {
        return prev.filter((id) => id !== trackId)
      }
      if (prev.length >= targetRoundCount) {
        return [...prev.slice(1), trackId]
      }
      return [...prev, trackId]
    })
  }

  const handlePreviewDiscoveredTrack = async (track: QuizDiscographyTrack) => {
    const url = track.proxyPreviewUrl || track.previewUrl
    if (!url) return
    sound.playClick()
    if (isPlaying) {
      setIsPlaying(false)
      lastAudioRoundKeyRef.current = ''
    }
    setAuditioningRoundId(null)
    if (previewingTrackId === track.id) {
      audioEngineRef.current?.stop()
      setPreviewingTrackId(null)
      return
    }
    setPreviewingTrackId(track.id)
    await audioEngineRef.current?.previewTrackUrl(url, () => {
      setPreviewingTrackId((curr) => (curr === track.id ? null : curr))
    })
  }

  const handleAudioFileUpload = async (roundIdx: number, file: File | null) => {
    if (!file) return
    const url = registerObjectUrl(URL.createObjectURL(file))
    updateRound(roundIdx, (r) => ({
      ...r,
      audioUrl: url,
      audioFileName: file.name,
      startSec: 0,
    }))
    const decoded = await audioEngineRef.current?.decodeAudioUrl(url)
    if (decoded) {
      const dur = Math.max(8, Math.floor(decoded.duration))
      const hookStart = detectLoudestHookStartSec(decoded, ROUND_DURATION_SEC)
      updateRound(roundIdx, (r) => ({
        ...r,
        audioDurationSec: dur,
        startSec: Math.min(hookStart, Math.max(0, dur - ROUND_DURATION_SEC)),
      }))
    }
    sound.playSuccess()
  }

  const handleCoverUpload = (
    roundIdx: number,
    optionIdx: number | 'round',
    file: File | null,
  ) => {
    if (!file) return
    const url = registerObjectUrl(URL.createObjectURL(file))
    updateRound(roundIdx, (r) => {
      if (optionIdx === 'round') {
        return { ...r, roundCoverUrl: url }
      }
      const nextOpts = [...r.options] as [
        QuizRound['options'][0],
        QuizRound['options'][1],
        QuizRound['options'][2],
      ]
      nextOpts[optionIdx] = { ...nextOpts[optionIdx], coverUrl: url }
      return { ...r, options: nextOpts }
    })
  }

  const handleAddRound = () => {
    if (config.rounds.length >= MAX_QUIZ_ROUNDS) return
    sound.playClick()
    const nextIdx = config.rounds.length
    setConfig((prev) => ({
      ...prev,
      rounds: [...prev.rounds, createSampleRound(nextIdx)],
    }))
    setActiveRoundIdx(nextIdx)
  }

  const handleRemoveRound = (idx: number) => {
    if (config.rounds.length <= MIN_QUIZ_ROUNDS) return
    sound.playClick()
    setConfig((prev) => ({
      ...prev,
      rounds: prev.rounds.filter((_, i) => i !== idx),
    }))
    setActiveRoundIdx((prev) => Math.max(0, Math.min(prev, config.rounds.length - 2)))
  }

  /**
   * Exports real 1080x1920 9:16 vertical video with baked Web Audio DSP effects via MediaRecorder!
   */
  const handleStartExport = async () => {
    if (exporting) return
    setExportError('')
    setExportResult(null)
    setShowVideoPreviewModal(false)

    if (isPlaying) {
      setIsPlaying(false)
      audioEngineRef.current?.stop()
    }
    setAuditioningRoundId(null)
    setPreviewingTrackId(null)

    sound.playClick()
    setExporting(true)
    setExportProgress(2)
    setExportStatus('Подготовка ассетов и DSP-аудио...')

    let cancelled = false
    let recorder: MediaRecorder | null = null
    let audioSession: Awaited<ReturnType<typeof createExportAudioSession>> | null = null
    let exportRafId = 0

    exportCancelRef.current = () => {
      cancelled = true
      window.cancelAnimationFrame(exportRafId)
      try {
        if (recorder && recorder.state !== 'inactive') recorder.stop()
      } catch {
        // ignore
      }
      audioSession?.stop()
      setExporting(false)
      setExportStatus('')
    }

    try {
      const assets = assetStoreRef.current ?? new QuizAssetStore()
      await assets.preloadConfig(config)
      if (cancelled) return

      const offscreen = document.createElement('canvas')
      offscreen.width = QUIZ_WIDTH
      offscreen.height = QUIZ_HEIGHT
      const ctx = offscreen.getContext('2d')
      if (!ctx) throw new Error('Не удалось создать 2D контекст для экспорта')

      audioSession = await createExportAudioSession(config.rounds)
      if (cancelled) {
        audioSession.stop()
        return
      }

      const fps = 30
      const videoStream = offscreen.captureStream(fps)
      const combined = new MediaStream([
        ...videoStream.getVideoTracks(),
        ...audioSession.stream.getAudioTracks(),
      ])

      const { mimeType, ext: recExt } = pickSupportedRecorderMime()
      const recOpts: MediaRecorderOptions = {
        videoBitsPerSecond: 6_500_000,
        audioBitsPerSecond: 192_000,
      }
      if (mimeType) recOpts.mimeType = mimeType

      recorder = new MediaRecorder(combined, recOpts)
      const chunks: BlobPart[] = []
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data)
      }

      const recordingDone = new Promise<Blob>((resolve, reject) => {
        if (!recorder) return reject(new Error('Recorder missing'))
        recorder.onstop = () => {
          resolve(
            new Blob(chunks, {
              type: mimeType || (recExt === 'mp4' ? 'video/mp4' : 'video/webm'),
            }),
          )
        }
        recorder.onerror = () => reject(new Error('Ошибка записи MediaRecorder'))
      })

      const totalSec = getQuizTotalDurationSec(config.rounds.length)
      const snapshotConfig = config

      // Render initial frame at t = 0 before starting recorder
      renderQuizFrame(ctx, assets, {
        config: snapshotConfig,
        timeSec: 0,
        frequencyLevels: audioSession.getFrequencyLevels(18, 0),
        singleRoundIndex: null,
        telegramPush: telegramPushRef.current,
      })

      setExportStatus(`Запись 1080×1920 + DSP (${totalSec.toFixed(1)}s)...`)
      recorder.start(250)
      audioSession.startAt()
      const startPerfMs = performance.now()

      await new Promise<void>((resolve) => {
        const step = () => {
          if (cancelled) {
            resolve()
            return
          }
          const elapsedSec = (performance.now() - startPerfMs) / 1000
          const clampedT = Math.min(totalSec, elapsedSec)

          renderQuizFrame(ctx, assets, {
            config: snapshotConfig,
            timeSec: clampedT,
            frequencyLevels: audioSession!.getFrequencyLevels(18, clampedT),
            singleRoundIndex: null,
            telegramPush: telegramPushRef.current,
          })

          // Mirror live frame onto preview canvas so user watches the render happen in real time
          const previewCtx = previewCanvasRef.current?.getContext('2d')
          if (previewCtx) {
            previewCtx.drawImage(offscreen, 0, 0)
          }

          setExportProgress(Math.min(90, Math.round((clampedT / totalSec) * 90)))

          if (elapsedSec >= totalSec + 0.08) {
            resolve()
            return
          }
          exportRafId = window.requestAnimationFrame(step)
        }
        exportRafId = window.requestAnimationFrame(step)
      })

      if (cancelled) return

      setExportStatus('Кодирование H.264 + AAC (.mp4)...')
      setExportProgress(93)
      if (recorder.state !== 'inactive') {
        recorder.stop()
      }
      const recordedBlob = await recordingDone
      audioSession.stop()
      videoStream.getTracks().forEach((t) => t.stop())

      if (cancelled) return

      // Pipe recorded stream to backend ffmpeg for genuine H.264 + AAC MP4 (fixes Windows 0xC00D36C4!)
      let finalBlob: Blob = recordedBlob
      let finalExt: 'mp4' | 'webm' = 'webm'
      let codecLabel = 'WebM (локальный режим)'

      const transcodedMp4 = await transcodeQuizVideoToMp4(recordedBlob)
      if (cancelled) return

      if (transcodedMp4) {
        finalBlob = transcodedMp4
        finalExt = 'mp4'
        codecLabel = 'H.264 + AAC MP4'
      } else {
        // NEVER save WebM bytes with a fake .mp4 extension — verify real ftyp header!
        const genuineMp4 = await hasGenuineMp4Header(recordedBlob)
        finalExt = genuineMp4 ? 'mp4' : 'webm'
        codecLabel = genuineMp4 ? 'Native MP4' : 'WebM (бэкенд оффлайн)'
      }

      const blobUrl = registerObjectUrl(URL.createObjectURL(finalBlob))
      const slug = (snapshotConfig.artistName || 'quiz')
        .toLowerCase()
        .replace(/[^a-z0-9а-яё_-]+/gi, '_')
        .slice(0, 24)
      const filename = `obhod_quiz_${slug || 'track'}_${Date.now().toString().slice(-4)}.${finalExt}`

      setExportProgress(100)
      setExportStatus(`Готово! 1080×1920 (${codecLabel})`)
      setExportResult({ url: blobUrl, filename, ext: finalExt, codecLabel })
      setShowVideoPreviewModal(true)
      sound.playSuccess()
      onExportDone?.(filename)
    } catch (err) {
      audioSession?.stop()
      setExportError(err instanceof Error ? err.message : 'Ошибка экспорта видео')
    } finally {
      exportCancelRef.current = null
      setExporting(false)
    }
  }

  const maxStartSec = Math.max(5, Math.floor((activeRound.audioDurationSec || 30) - ROUND_DURATION_SEC))
  const activeScenario = getScenarioMeta(activeRound.scenarioId)

  return (
    <div
      data-testid="music-quiz-studio"
      className="flex-1 min-h-0 flex gap-3 overflow-hidden"
    >
      {/* LEFT COLUMN: Studio Controls */}
      <div className="flex-1 min-w-0 flex flex-col gap-2 min-h-0 overflow-y-auto pr-1">
        {/* 0. Prominent 1-Click Artist Auto-Generator Bar */}
        <div className="rounded-xl bg-[#09090B]/95 border border-white/[0.14] p-2.5 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5">
              <Wand2 className="w-3.5 h-3.5 text-zinc-100" />
              <span className="text-[10.5px] font-semibold text-zinc-100">
                1-Click Авто-генератор квиза по артисту
              </span>
            </div>
            <span className="text-[9.5px] font-mono-num text-zinc-500">
              iTunes · Deezer · YT · RMS
            </span>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault()
              void handleAutoGenerateQuiz()
            }}
            className="flex flex-wrap items-center gap-1.5"
          >
            <div className="relative flex-1 min-w-[175px]">
              <Search className="w-3.5 h-3.5 text-zinc-500 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                data-testid="quiz-artist-search-input"
                value={artistQuery}
                onChange={(e) => setArtistQuery(e.target.value)}
                placeholder="Например: CUPSIZE, мадкид, zhanulka..."
                className="w-full h-8 rounded-lg bg-[#111114] border border-white/[0.12] pl-8 pr-2.5 text-[11px] text-white placeholder:text-zinc-500 focus:outline-none focus:border-white/30"
              />
            </div>

            {/* Round count selector: 3 / 4 / 5 */}
            <div
              className="inline-flex items-center rounded-lg bg-[#111114] border border-white/[0.12] p-0.5"
              title="Количество раундов"
            >
              {([3, 4, 5] as const).map((cnt) => (
                <button
                  key={cnt}
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setTargetRoundCount(cnt)
                  }}
                  className={`h-7 px-2 rounded-md text-[10.5px] font-mono-num transition-colors ${
                    targetRoundCount === cnt
                      ? 'bg-zinc-100 text-zinc-950 font-semibold'
                      : 'text-zinc-400 hover:text-zinc-100'
                  }`}
                >
                  {cnt}р
                </button>
              ))}
            </div>

            <button
              type="submit"
              data-testid="quiz-auto-generate-btn"
              disabled={autoBusy || !artistQuery.trim()}
              className="h-8 px-3.5 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center gap-1.5 disabled:opacity-45 shrink-0 transition-colors"
            >
              {autoBusy ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>{autoBusy ? 'Собираем...' : 'Найти и собрать квиз'}</span>
            </button>
          </form>

          {(autoStatus || autoError) && (
            <div
              className={`text-[10px] font-mono-num px-2 py-1 rounded-lg border ${
                autoError
                  ? 'bg-rose-500/10 border-rose-400/25 text-rose-200'
                  : 'bg-white/[0.04] border-white/[0.08] text-zinc-300'
              }`}
            >
              {autoError || autoStatus}
            </div>
          )}

          {/* Collapsible Found Tracks Picker */}
          {foundTracks.length > 0 && (
            <div className="pt-1 border-t border-white/[0.07] space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setShowTracksPicker((v) => !v)}
                  className="inline-flex items-center gap-1.5 text-[10px] font-medium text-zinc-300 hover:text-white"
                >
                  {showTracksPicker ? (
                    <ChevronUp className="w-3.5 h-3.5" />
                  ) : (
                    <ChevronDown className="w-3.5 h-3.5" />
                  )}
                  <span>
                    Найденные треки ({foundTracks.length}) · выбрано {selectedTrackIds.length}/
                    {targetRoundCount}
                  </span>
                </button>

                {showTracksPicker && (
                  <button
                    type="button"
                    disabled={autoBusy || selectedTrackIds.length === 0}
                    onClick={() => {
                      const chosen = foundTracks.filter((t) => selectedTrackIds.includes(t.id))
                      void handleAutoGenerateQuiz(artistQuery, chosen)
                    }}
                    className="h-6 px-2.5 rounded-full bg-white/[0.10] hover:bg-white/[0.18] border border-white/15 text-[10px] font-medium text-white inline-flex items-center gap-1 disabled:opacity-45"
                  >
                    <RefreshCw className="w-2.5 h-2.5" />
                    <span>Пересобрать из выбранных</span>
                  </button>
                )}
              </div>

              {showTracksPicker && (
                <div className="max-h-36 overflow-y-auto space-y-1 pr-1">
                  {foundTracks.map((tr) => {
                    const isSelected = selectedTrackIds.includes(tr.id)
                    const isPrevPlaying = previewingTrackId === tr.id
                    const hasPreview = Boolean(tr.proxyPreviewUrl || tr.previewUrl)
                    return (
                      <div
                        key={tr.id}
                        className={`flex items-center gap-2 px-2 py-1 rounded-lg border transition-colors ${
                          isSelected
                            ? 'bg-white/[0.09] border-white/25'
                            : 'bg-[#111114] border-white/[0.06] hover:border-white/15'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => handleToggleTrackSelection(tr.id)}
                          className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 transition-colors ${
                            isSelected
                              ? 'bg-zinc-100 border-white text-zinc-950'
                              : 'bg-transparent border-white/25 text-transparent hover:border-white/50'
                          }`}
                          title="Включить трек в квиз"
                        >
                          <Check className="w-2.5 h-2.5 stroke-[3]" />
                        </button>

                        <div className="w-7 h-7 rounded-md bg-zinc-900 border border-white/10 overflow-hidden shrink-0">
                          {tr.proxyCoverUrl || tr.coverUrl ? (
                            <img
                              src={tr.proxyCoverUrl || tr.coverUrl}
                              alt=""
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-zinc-600">
                              <Music className="w-3 h-3" />
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0">
                          <div className="text-[10.5px] font-medium text-zinc-100 truncate">
                            {tr.title}
                          </div>
                          <div className="text-[9.5px] text-zinc-500 truncate">{tr.artist}</div>
                        </div>

                        <span className="text-[8.5px] font-mono-num uppercase px-1.5 py-[1px] rounded bg-white/[0.06] text-zinc-400 shrink-0">
                          {tr.source}
                        </span>

                        {hasPreview && (
                          <button
                            type="button"
                            onClick={() => void handlePreviewDiscoveredTrack(tr)}
                            title={isPrevPlaying ? 'Остановить превью' : 'Прослушать припев'}
                            className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                              isPrevPlaying
                                ? 'bg-emerald-500/25 border-emerald-400/45 text-emerald-200'
                                : 'bg-white/[0.07] hover:bg-white/[0.15] border-white/15 text-zinc-200'
                            }`}
                          >
                            {isPrevPlaying ? (
                              <Square className="w-2.5 h-2.5 fill-current" />
                            ) : (
                              <Play className="w-2.5 h-2.5 fill-current" />
                            )}
                          </button>
                        )}
                      </div>
                    )
                  })}
                </div>
              )}
            </div>
          )}
        </div>

        {/* 1. Header, Artist & 1-Click Telegram Handle Settings */}
        <div className="rounded-xl bg-[#09090B]/90 border border-white/[0.09] p-2.5 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[10px] font-mono-num uppercase tracking-wider text-zinc-400">
              Заголовок и брендинг
            </span>

            {/* Instant 1-Click Editable Telegram Handle Pill */}
            <div className="flex items-center gap-1.5">
              <span className="text-[9.5px] text-zinc-500">Вотермарка TG:</span>
              {editingTg ? (
                <form
                  onSubmit={(e) => {
                    e.preventDefault()
                    commitTgHandle(tgDraft)
                  }}
                  className="inline-flex items-center gap-1 rounded-full bg-white/[0.10] border border-sky-400/50 px-2 py-0.5"
                >
                  <Send className="w-2.5 h-2.5 text-sky-400 shrink-0" />
                  <input
                    ref={tgInputRef}
                    data-testid="quiz-tg-handle-input"
                    value={tgDraft}
                    onChange={(e) => {
                      const val = e.target.value
                      setTgDraft(val)
                      const previewHandle = val.trim() ? (val.startsWith('@') ? val : `@${val}`) : '@obhodpay'
                      saveTelegramHandle(previewHandle)
                      setConfig((prev) => ({ ...prev, telegramHandle: previewHandle }))
                    }}
                    onBlur={() => commitTgHandle(tgDraft)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        setTgDraft(config.telegramHandle)
                        setEditingTg(false)
                      }
                    }}
                    placeholder="@obhodpay"
                    className="w-24 bg-transparent text-[10.5px] font-semibold text-white focus:outline-none"
                  />
                  <button
                    type="submit"
                    className="text-emerald-400 hover:text-emerald-300"
                    title="Сохранить"
                  >
                    <Check className="w-2.5 h-2.5" />
                  </button>
                </form>
              ) : (
                <button
                  type="button"
                  data-testid="quiz-tg-handle-btn"
                  onClick={() => {
                    sound.playClick()
                    setTgDraft(config.telegramHandle)
                    setEditingTg(true)
                  }}
                  title="Нажмите для мгновенного редактирования Telegram-ника"
                  className="group inline-flex items-center gap-1.5 rounded-full bg-white/[0.08] hover:bg-white/[0.14] border border-white/15 px-2.5 py-0.5 text-[10.5px] font-semibold text-white transition-colors"
                >
                  <Send className="w-2.5 h-2.5 text-sky-400" />
                  <span>{config.telegramHandle}</span>
                  <Pencil className="w-2.5 h-2.5 text-zinc-400 group-hover:text-white" />
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            <label className="space-y-0.5">
              <span className="text-[9.5px] text-zinc-500">Заголовок</span>
              <input
                value={config.topTitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, topTitle: e.target.value }))}
                placeholder="УГАДАЙ ТРЕК"
                className="w-full h-7 rounded-lg bg-[#111114] border border-white/10 px-2 text-[11px] text-zinc-100 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[9.5px] text-zinc-500">Артист</span>
              <input
                value={config.artistName}
                onChange={(e) => setConfig((prev) => ({ ...prev, artistName: e.target.value }))}
                placeholder="Имя артиста..."
                className="w-full h-7 rounded-lg bg-[#111114] border border-white/10 px-2 text-[11px] font-semibold text-white placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
            </label>
            <label className="space-y-0.5">
              <span className="text-[9.5px] text-zinc-500">Подзаголовок</span>
              <input
                value={config.subtitle}
                onChange={(e) => setConfig((prev) => ({ ...prev, subtitle: e.target.value }))}
                placeholder="если его слышно..."
                className="w-full h-7 rounded-lg bg-[#111114] border border-white/10 px-2 text-[11px] text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-white/25"
              />
            </label>
          </div>
        </div>

        {/* 2. Multi-Round Selector Strip (3 to 5 rounds) */}
        <div className="flex items-center gap-1.5 flex-wrap shrink-0">
          {config.rounds.map((r, idx) => {
            const active = idx === activeRoundIdx
            const scen = getScenarioMeta(r.scenarioId)
            return (
              <div key={r.id} className="inline-flex items-center">
                <button
                  type="button"
                  onClick={() => {
                    sound.playClick()
                    setActiveRoundIdx(idx)
                    if (previewMode === 'full') {
                      handleScrub(idx * ROUND_STEP_SEC + 1.0)
                    } else {
                      handleScrub(1.0)
                    }
                  }}
                  className={`h-7 px-2.5 rounded-lg text-[10.5px] border inline-flex items-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-zinc-100 text-zinc-950 border-white/30 font-semibold'
                      : 'bg-[#09090B] text-zinc-400 border-white/[0.08] hover:text-zinc-100 hover:border-white/20'
                  }`}
                >
                  <span>Раунд {idx + 1}</span>
                  <span
                    className={`text-[9px] font-mono-num px-1 py-[1px] rounded ${
                      active ? 'bg-zinc-900/15 text-zinc-900' : 'bg-white/[0.06] text-zinc-400'
                    }`}
                  >
                    {scen.badge}
                  </span>
                </button>
                {active && config.rounds.length > MIN_QUIZ_ROUNDS && (
                  <button
                    type="button"
                    onClick={() => handleRemoveRound(idx)}
                    title="Удалить раунд"
                    className="ml-1 h-7 w-6 rounded-lg bg-[#18181B] hover:bg-rose-500/25 border border-white/10 text-zinc-400 hover:text-rose-200 flex items-center justify-center"
                  >
                    <Trash2 className="w-3 h-3" />
                  </button>
                )}
              </div>
            )
          })}

          {config.rounds.length < MAX_QUIZ_ROUNDS && (
            <button
              type="button"
              onClick={handleAddRound}
              className="h-7 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-dashed border-white/15 text-[10.5px] text-zinc-300 hover:text-white inline-flex items-center gap-1"
            >
              <Plus className="w-3 h-3" />
              <span>Раунд ({config.rounds.length}/{MAX_QUIZ_ROUNDS})</span>
            </button>
          )}
        </div>

        {/* 3. Active Round Configuration Card */}
        <div className="rounded-xl bg-[#09090B]/90 border border-white/[0.09] p-2.5 space-y-2.5 shrink-0">
          {/* Difficulty + Audition DSP Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <span className="text-[10px] text-zinc-500 mr-1">Сложность:</span>
              {QUIZ_DIFFICULTIES.map((diff) => {
                const selected = activeRound.difficulty === diff
                return (
                  <button
                    key={diff}
                    type="button"
                    onClick={() => {
                      sound.playClick()
                      updateRound(activeRoundIdx, (r) => ({ ...r, difficulty: diff }))
                    }}
                    className={`px-2 py-0.5 rounded-md text-[10px] font-mono-num border transition-colors ${
                      selected
                        ? 'bg-zinc-100 text-zinc-950 border-white/30 font-semibold'
                        : 'bg-[#111114] text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                    }`}
                  >
                    {diff}
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={() => handleAuditionRound(activeRound)}
              className={`h-6 px-2.5 rounded-full text-[10px] font-medium border inline-flex items-center gap-1.5 transition-colors ${
                auditioningRoundId === activeRound.id
                  ? 'bg-emerald-500/20 border-emerald-400/45 text-emerald-200'
                  : 'bg-white/[0.07] hover:bg-white/[0.12] border-white/15 text-zinc-100'
              }`}
            >
              {auditioningRoundId === activeRound.id ? (
                <>
                  <VolumeX className="w-3 h-3" />
                  <span>Стоп DSP</span>
                </>
              ) : (
                <>
                  <Volume2 className="w-3 h-3" />
                  <span>Тест DSP ({activeScenario.badge})</span>
                </>
              )}
            </button>
          </div>

          {/* 6 Sound Scenarios / DSP Filters */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[9.5px] text-zinc-500">
              <span>Сценарий и Web Audio DSP-фильтр</span>
              <span className="font-mono-num text-zinc-400">{activeScenario.dspHint}</span>
            </div>
            <div className="grid grid-cols-3 gap-1.5">
              {QUIZ_SCENARIOS.map((sc) => {
                const active = activeRound.scenarioId === sc.id
                return (
                  <button
                    key={sc.id}
                    type="button"
                    onClick={() => {
                      sound.playClick()
                      updateRound(activeRoundIdx, (r) => ({ ...r, scenarioId: sc.id }))
                      lastAudioRoundKeyRef.current = ''
                    }}
                    className={`text-left px-2 py-1.5 rounded-lg border transition-all ${
                      active
                        ? 'bg-white/[0.14] border-white/35 text-white shadow-sm'
                        : 'bg-[#111114] border-white/[0.07] text-zinc-400 hover:text-zinc-200 hover:border-white/15'
                    }`}
                  >
                    <div className="text-[10.5px] font-semibold leading-tight truncate">
                      {sc.title}
                    </div>
                    <div className="text-[9.5px] text-zinc-500 truncate mt-0.5">{sc.subtitle}</div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Audio Upload + Start Snippet Selector + Round Cover */}
          <div className="grid grid-cols-[1fr_auto] gap-2 items-center pt-1 border-t border-white/[0.06]">
            <div className="space-y-1.5 min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <label className="h-7 px-2.5 rounded-lg bg-[#18181B] hover:bg-zinc-800 border border-white/[0.12] text-[10.5px] text-zinc-100 inline-flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Music className="w-3 h-3 text-zinc-300" />
                  <span>{activeRound.audioFileName ? 'Заменить аудио' : 'Аудио (.mp3/.wav)'}</span>
                  <input
                    type="file"
                    accept=".mp3,.wav,.m4a,.ogg,audio/*"
                    className="hidden"
                    onChange={(e) => handleAudioFileUpload(activeRoundIdx, e.target.files?.[0] || null)}
                  />
                </label>

                {activeRound.audioFileName ? (
                  <div className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-400/25 text-[10px] text-emerald-200 min-w-0 max-w-[180px]">
                    <span className="truncate">{activeRound.audioFileName}</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateRound(activeRoundIdx, (r) => ({
                          ...r,
                          audioUrl: null,
                          audioFileName: '',
                          startSec: 0,
                        }))
                      }
                      className="text-emerald-300/70 hover:text-white shrink-0"
                    >
                      <X className="w-2.5 h-2.5" />
                    </button>
                  </div>
                ) : (
                  <span className="text-[10px] text-zinc-500">
                    Без файла: встроенный синт-бит для теста DSP
                  </span>
                )}
              </div>

              {/* Start Timestamp Snippet Selector (startSec -> startSec + 7.3s) */}
              <div className="flex items-center gap-2">
                <span className="text-[10px] text-zinc-400 shrink-0 font-mono-num">
                  Отрезок: {fmtSecShort(activeRound.startSec)}–{fmtSecShort(activeRound.startSec + ROUND_DURATION_SEC)}
                </span>
                <input
                  type="range"
                  min={0}
                  max={maxStartSec}
                  step={0.5}
                  value={Math.min(activeRound.startSec, maxStartSec)}
                  onChange={(e) => {
                    const val = Number(e.target.value)
                    updateRound(activeRoundIdx, (r) => ({ ...r, startSec: val }))
                    lastAudioRoundKeyRef.current = ''
                  }}
                  className="flex-1 accent-zinc-100 h-1"
                />
                <input
                  type="number"
                  min={0}
                  max={Math.max(300, maxStartSec)}
                  step={1}
                  value={Math.round(activeRound.startSec)}
                  onChange={(e) => {
                    const val = Math.max(0, Number(e.target.value) || 0)
                    updateRound(activeRoundIdx, (r) => ({ ...r, startSec: val }))
                    lastAudioRoundKeyRef.current = ''
                  }}
                  className="w-12 h-6 rounded bg-[#111114] border border-white/10 px-1.5 text-[10px] font-mono-num text-zinc-200 text-center focus:outline-none"
                  title="Секунда старта сниппета"
                />
              </div>
            </div>

            {/* Optional Round Cover Art Upload */}
            <div className="flex flex-col items-center gap-1">
              <label
                className="relative w-12 h-12 rounded-xl bg-[#111114] border border-white/15 hover:border-white/35 overflow-hidden flex flex-col items-center justify-center cursor-pointer group"
                title="Обложка раунда (задаёт цвет фона)"
              >
                {activeRound.roundCoverUrl ? (
                  <img
                    src={activeRound.roundCoverUrl}
                    alt="Обложка раунда"
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <>
                    <ImagePlus className="w-3.5 h-3.5 text-zinc-400 group-hover:text-white" />
                    <span className="text-[8px] text-zinc-500 mt-0.5">Фон</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => handleCoverUpload(activeRoundIdx, 'round', e.target.files?.[0] || null)}
                />
              </label>
              {activeRound.roundCoverUrl && (
                <button
                  type="button"
                  onClick={() => updateRound(activeRoundIdx, (r) => ({ ...r, roundCoverUrl: null }))}
                  className="text-[9px] text-zinc-500 hover:text-rose-300"
                >
                  Сброс
                </button>
              )}
            </div>
          </div>

          {/* 3 Track Options (1 Correct + 2 Distractors, Per-Option Cover Art) */}
          <div className="space-y-1.5 pt-1 border-t border-white/[0.06]">
            <div className="flex items-center justify-between text-[9.5px] text-zinc-500">
              <span>3 варианта трека (выберите 1 верный)</span>
              <span className="font-mono-num">Обложка опциональна</span>
            </div>

            {activeRound.options.map((opt, oIdx) => {
              const isCorrect = activeRound.correctIndex === oIdx
              return (
                <div
                  key={opt.id}
                  className={`flex items-center gap-2 p-1.5 rounded-lg border transition-colors ${
                    isCorrect
                      ? 'bg-emerald-500/[0.08] border-emerald-400/35'
                      : 'bg-[#111114] border-white/[0.07]'
                  }`}
                >
                  {/* Correct Radio / Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      sound.playClick()
                      updateRound(activeRoundIdx, (r) => ({
                        ...r,
                        correctIndex: oIdx as 0 | 1 | 2,
                      }))
                    }}
                    title="Отметить как верный трек"
                    className={`w-6 h-6 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                      isCorrect
                        ? 'bg-emerald-500 border-emerald-300 text-zinc-950'
                        : 'bg-[#18181B] border-white/15 text-zinc-500 hover:border-white/35'
                    }`}
                  >
                    {isCorrect ? (
                      <Check className="w-3.5 h-3.5 stroke-[3]" />
                    ) : (
                      <span className="font-mono-num text-[9.5px]">{oIdx + 1}</span>
                    )}
                  </button>

                  {/* Per-Option Cover Art Upload */}
                  <label
                    className="relative w-8 h-8 rounded-lg overflow-hidden border border-white/15 hover:border-white/35 flex items-center justify-center cursor-pointer shrink-0"
                    style={{
                      background: opt.coverUrl
                        ? undefined
                        : `linear-gradient(135deg, ${opt.accentHex}, #09090B)`,
                    }}
                    title="Загрузить обложку для варианта"
                  >
                    {opt.coverUrl ? (
                      <img src={opt.coverUrl} alt="" className="w-full h-full object-cover" />
                    ) : (
                      <ImagePlus className="w-3 h-3 text-white/80" />
                    )}
                    <input
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={(e) =>
                        handleCoverUpload(activeRoundIdx, oIdx, e.target.files?.[0] || null)
                      }
                    />
                  </label>

                  {/* Track Title Input */}
                  <input
                    value={opt.title}
                    onChange={(e) => {
                      const val = e.target.value
                      updateRound(activeRoundIdx, (r) => {
                        const nextOpts = [...r.options] as QuizRound['options']
                        nextOpts[oIdx] = { ...nextOpts[oIdx], title: val }
                        return { ...r, options: nextOpts }
                      })
                    }}
                    placeholder={`Название трека #${oIdx + 1}`}
                    className="flex-1 h-7 bg-transparent text-[11px] font-medium text-zinc-100 placeholder:text-zinc-600 focus:outline-none min-w-0"
                  />

                  {opt.coverUrl && (
                    <button
                      type="button"
                      onClick={() =>
                        updateRound(activeRoundIdx, (r) => {
                          const nextOpts = [...r.options] as QuizRound['options']
                          nextOpts[oIdx] = { ...nextOpts[oIdx], coverUrl: null }
                          return { ...r, options: nextOpts }
                        })
                      }
                      title="Удалить обложку варианта"
                      className="text-zinc-500 hover:text-rose-300 px-1"
                    >
                      <X className="w-3 h-3" />
                    </button>
                  )}

                  <span
                    className={`text-[9px] font-mono-num px-1.5 py-0.5 rounded shrink-0 ${
                      isCorrect
                        ? 'bg-emerald-500/20 text-emerald-300'
                        : 'bg-white/[0.04] text-zinc-500'
                    }`}
                  >
                    {isCorrect ? 'ВЕРНЫЙ' : 'ЛОЖНЫЙ'}
                  </span>
                </div>
              )
            })}
          </div>
        </div>
      </div>

      {/* RIGHT COLUMN: Live 9:16 Vertical Preview Canvas + Controls + Video Export */}
      <div className="w-[266px] shrink-0 flex flex-col gap-2 min-h-0">
        {/* 9:16 Canvas Viewport */}
        <div className="flex-1 min-h-0 bg-[#09090B] border border-white/[0.09] rounded-xl p-2 flex flex-col items-center justify-center overflow-hidden relative">
          <div
            className="relative flex items-center justify-center"
            style={{
              height: '100%',
              maxHeight: '100%',
              maxWidth: '100%',
              aspectRatio: '9 / 16',
              borderRadius: 14,
              overflow: 'hidden',
              boxShadow: '0 14px 36px rgba(0,0,0,0.55)',
              border: '1px solid rgba(255,255,255,0.12)',
            }}
          >
            <canvas
              ref={previewCanvasRef}
              width={QUIZ_WIDTH}
              height={QUIZ_HEIGHT}
              className="w-full h-full block bg-[#07070A]"
            />

            {exporting && (
              <div className="absolute inset-x-2 bottom-2 rounded-xl bg-black/80 backdrop-blur-md border border-white/15 px-2.5 py-2 space-y-1">
                <div className="flex items-center justify-between text-[10px] font-mono-num text-zinc-100">
                  <span className="truncate">{exportStatus}</span>
                  <span>{exportProgress}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-white/15 overflow-hidden">
                  <div
                    style={{ width: `${exportProgress}%` }}
                    className="h-full bg-white rounded-full transition-all duration-150"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Transport & Scrubber Bar */}
        <div className="rounded-xl bg-[#09090B] border border-white/[0.08] px-2.5 py-2 space-y-1.5 shrink-0">
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              disabled={exporting}
              onClick={togglePlay}
              className="h-7 px-2.5 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[10.5px] font-semibold inline-flex items-center gap-1 disabled:opacity-45"
            >
              {isPlaying ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
              <span>{isPlaying ? 'Пауза' : 'Превью'}</span>
            </button>

            <div className="inline-flex rounded-lg bg-[#111114] border border-white/10 p-0.5">
              <button
                type="button"
                onClick={() => {
                  setPreviewMode('full')
                  handleScrub(0)
                }}
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium ${
                  previewMode === 'full' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Весь
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewMode('round')
                  handleScrub(0)
                }}
                className={`px-1.5 py-0.5 rounded text-[9.5px] font-medium ${
                  previewMode === 'round' ? 'bg-zinc-100 text-zinc-950' : 'text-zinc-400 hover:text-zinc-200'
                }`}
              >
                Раунд {activeRoundIdx + 1}
              </button>
            </div>

            <span className="font-mono-num text-[9.5px] text-zinc-400">
              {currentTimeSec.toFixed(1)}s / {totalDurationSec.toFixed(1)}s
            </span>
          </div>

          <input
            type="range"
            min={0}
            max={totalDurationSec}
            step={0.05}
            disabled={exporting}
            value={Math.min(currentTimeSec, totalDurationSec)}
            onChange={(e) => handleScrub(Number(e.target.value))}
            className="w-full accent-zinc-100 h-1 cursor-pointer"
          />

          {/* Quick phase jump pills for instant inspection */}
          <div className="flex items-center justify-between gap-1 text-[9px] font-mono-num">
            <button
              type="button"
              onClick={() => handleScrub(0.8)}
              className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.11] text-zinc-400 hover:text-white"
            >
              0.8s Старт
            </button>
            <button
              type="button"
              onClick={() => handleScrub(2.4)}
              className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.11] text-zinc-400 hover:text-white"
            >
              2.4s TG-пилл
            </button>
            <button
              type="button"
              onClick={() => handleScrub(5.2)}
              className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.11] text-zinc-400 hover:text-white"
            >
              5.2s Ответ
            </button>
            {previewMode === 'full' && (
              <button
                type="button"
                onClick={() => handleScrub(getQuizRoundsSpanSec(config.rounds.length) + 1.0)}
                className="px-1.5 py-0.5 rounded bg-white/[0.05] hover:bg-white/[0.11] text-zinc-400 hover:text-white"
              >
                Аутро
              </button>
            )}
          </div>
        </div>

        {/* Export Error / Ready Download Link */}
        {exportError && (
          <div className="text-[10px] text-rose-300 bg-rose-500/10 border border-rose-400/25 rounded-lg px-2 py-1 shrink-0">
            {exportError}
          </div>
        )}

        {exportResult && !exporting && (
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              data-testid="quiz-open-preview-modal-btn"
              onClick={() => {
                sound.playClick()
                setShowVideoPreviewModal(true)
              }}
              className="h-7 px-2.5 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-zinc-100 text-[10.5px] font-medium inline-flex items-center justify-center gap-1 shrink-0"
            >
              <Eye className="w-3 h-3" />
              <span>Предпросмотр</span>
            </button>
            <a
              href={exportResult.url}
              download={exportResult.filename}
              className="h-7 flex-1 min-w-0 px-2.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-400/35 text-emerald-200 text-[10.5px] font-medium inline-flex items-center justify-center gap-1"
            >
              <Download className="w-3 h-3 shrink-0" />
              <span className="truncate">Скачать .{exportResult.ext}</span>
            </a>
          </div>
        )}

        {/* Primary 1080x1920 Video Export Button */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            data-testid="quiz-generate-video-btn"
            disabled={exporting}
            onClick={handleStartExport}
            className="h-8 flex-1 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5 disabled:opacity-55 transition-colors"
          >
            {exporting ? (
              <>
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                <span>Рендер {exportProgress}%</span>
              </>
            ) : (
              <>
                <Film className="w-3.5 h-3.5" />
                <span>Сгенерировать видео</span>
                <Sparkles className="w-3 h-3 opacity-70" />
              </>
            )}
          </button>

          {exporting && (
            <button
              type="button"
              onClick={() => exportCancelRef.current?.()}
              title="Отменить экспорт"
              className="h-8 w-8 rounded-full bg-[#18181B] hover:bg-rose-500/25 border border-white/15 text-zinc-300 hover:text-white flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* In-App Rendered Video Preview Modal (<video controls playsInline>) */}
      {showVideoPreviewModal && exportResult && (
        <div
          data-testid="quiz-video-preview-modal"
          className="fixed inset-0 z-50 bg-black/80 backdrop-blur-md flex items-center justify-center p-4"
          onClick={() => setShowVideoPreviewModal(false)}
        >
          <div
            className="w-full max-w-[360px] max-h-[90vh] rounded-2xl bg-[#0D0D11] border border-white/15 shadow-2xl p-3 flex flex-col gap-2.5 overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="text-[12px] font-semibold text-white truncate">
                  Готовое видео · 1080×1920
                </div>
                <div className="text-[10px] font-mono-num text-zinc-400 truncate">
                  {exportResult.codecLabel} · {exportResult.filename}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowVideoPreviewModal(false)}
                className="h-7 w-7 rounded-lg bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-zinc-300 hover:text-white flex items-center justify-center shrink-0"
                title="Закрыть предпросмотр"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div
              className="w-full flex items-center justify-center bg-black rounded-xl overflow-hidden border border-white/10"
              style={{ maxHeight: '64vh' }}
            >
              <video
                src={exportResult.url}
                controls
                playsInline
                autoPlay
                className="max-h-[64vh] w-auto rounded-xl bg-black"
              />
            </div>

            <div className="flex items-center gap-2">
              <a
                href={exportResult.url}
                download={exportResult.filename}
                data-testid="quiz-modal-download-btn"
                className="h-8 flex-1 rounded-full bg-zinc-100 hover:bg-white text-zinc-950 text-[11px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                <Download className="w-3.5 h-3.5" />
                <span>Скачать .{exportResult.ext}</span>
              </a>
              <button
                type="button"
                onClick={() => setShowVideoPreviewModal(false)}
                className="h-8 px-3.5 rounded-full bg-white/[0.08] hover:bg-white/[0.15] border border-white/15 text-[11px] text-zinc-200 font-medium"
              >
                Закрыть
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
