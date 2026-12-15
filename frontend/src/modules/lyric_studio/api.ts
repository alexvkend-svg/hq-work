import { AspectRatio, LyricWord, Scenario } from './types/scenario'

const ENGINE_BASE = 'http://127.0.0.1:8765'

export function resolveLyricMediaUrl(url: string): string {
  if (!url) return ''
  if (url.startsWith('http://') || url.startsWith('https://') || url.startsWith('data:')) return url
  return `${ENGINE_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

export interface HealthInfo {
  status: string
  ffmpeg: string
  demucsAvailable: boolean
  lastRender?: string | null
  renderCount?: number
  whisper: { model: string; device: string; computeType: string }
  ai: {
    defaultProvider: 'local' | 'openai' | 'gemini'
    openaiConfigured: boolean
    openaiBaseUrl: string
    openaiModel: string
    geminiConfigured: boolean
    geminiModel: string
  }
}

export interface SearchTrackItem {
  id: string
  title: string
  artist: string
  durationSec?: number
  thumbnail: string
  webpageUrl: string
  platform: string
}

export interface TrackLoadedResponse {
  trackId: string
  title: string
  artist: string
  coverUrl: string
  fullAudioUrl: string
  durationMs: number
  suggestedDropStartMs: number
  suggestedDropEndMs: number
  energyCurve: number[]
  cached: boolean
}

export interface ClipProcessResponse {
  trackId: string
  clipAudioUrl: string
  clipStartMs: number
  clipEndMs: number
  durationMs: number
  lyricsSource: string
  alignmentMethod: string
  demucsUsed: boolean
  plainLyrics: string
  words: LyricWord[]
}

export interface RenderStatus {
  jobId: string
  status: 'queued' | 'rendering' | 'done' | 'error'
  progress: number
  stage: string
  outputUrl?: string | null
  error?: string | null
}

async function req<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${ENGINE_BASE}${path}`, init)
  if (!res.ok) {
    let msg = `HTTP ${res.status}`
    try {
      const data = await res.json()
      msg = data.detail || data.message || msg
    } catch {
      // ignore
    }
    throw new Error(msg)
  }
  return res.json()
}

export const api = {
  health: () => req<HealthInfo>('/api/lyric/health'),

  searchTracks: (query: string, platform: 'ytmusic' | 'soundcloud' | 'url', limit = 45) =>
    req<SearchTrackItem[]>('/api/lyric/tracks/search', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ query, platform, limit }),
    }),

  downloadTrack: async (item: { url: string; title?: string; artist?: string; thumbnail?: string }) => {
    const res = await req<TrackLoadedResponse>('/api/lyric/tracks/download', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(item),
    })
    return {
      ...res,
      coverUrl: resolveLyricMediaUrl(res.coverUrl),
      fullAudioUrl: resolveLyricMediaUrl(res.fullAudioUrl),
    }
  },

  uploadTrack: async (file: File, title?: string, artist?: string) => {
    const fd = new FormData()
    fd.append('file', file)
    if (title) fd.append('title', title)
    if (artist) fd.append('artist', artist)
    const res = await req<TrackLoadedResponse>('/api/lyric/tracks/upload', { method: 'POST', body: fd })
    return {
      ...res,
      coverUrl: resolveLyricMediaUrl(res.coverUrl),
      fullAudioUrl: resolveLyricMediaUrl(res.fullAudioUrl),
    }
  },

  uploadBackground: async (file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    const res = await req<{ url: string; type: 'video' | 'image' }>('/api/lyric/media/background', {
      method: 'POST',
      body: fd,
    })
    return { ...res, url: resolveLyricMediaUrl(res.url) }
  },

  processClip: async (payload: {
    trackId: string
    startMs: number
    endMs: number
    useDemucs: boolean
    customLyrics?: string
    language?: string
  }) => {
    const res = await req<ClipProcessResponse>('/api/lyric/clips/process', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })
    return { ...res, clipAudioUrl: resolveLyricMediaUrl(res.clipAudioUrl) }
  },

  processClipAsync: async (
    payload: {
      trackId: string
      startMs: number
      endMs: number
      useDemucs: boolean
      customLyrics?: string
      language?: string
    },
    onProgress?: (prog: { step: number; totalSteps: number; percent: number; label: string }) => void,
  ): Promise<ClipProcessResponse & { bpm?: number; beatTimesMs?: number[] }> => {
    const start = await req<{
      jobId: string
      status: string
      step: number
      totalSteps: number
      percent: number
      label: string
      result?: ClipProcessResponse & { bpm?: number; beatTimesMs?: number[] }
      error?: string
    }>('/api/lyric/clips/process-async', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    })

    onProgress?.({
      step: start.step,
      totalSteps: start.totalSteps,
      percent: start.percent,
      label: start.label,
    })

    for (let i = 0; i < 180; i++) {
      await new Promise((r) => setTimeout(r, 600))
      const job = await req<typeof start>(`/api/lyric/clips/job/${start.jobId}`)
      onProgress?.({
        step: job.step,
        totalSteps: job.totalSteps,
        percent: job.percent,
        label: job.label,
      })
      if (job.status === 'done' && job.result) {
        return { ...job.result, clipAudioUrl: resolveLyricMediaUrl(job.result.clipAudioUrl) }
      }
      if (job.status === 'error') {
        throw new Error(job.error || 'Clip processing failed')
      }
    }
    throw new Error('Таймаут обработки трека')
  },

  generateDirector: (payload: {
    trackId: string
    title: string
    artist: string
    lyrics: LyricWord[]
    durationMs: number
    provider?: 'local' | 'openai' | 'gemini'
    apiKey?: string
    baseUrl?: string
    model?: string
    watermark?: string
  }) =>
    req<{
      directorUsed: string
      theme: Scenario['theme']
      lyrics: LyricWord[]
      widgets: Scenario['widgets']
      pushes: Scenario['pushes']
      promoSlot: Scenario['promoSlot']
    }>('/api/lyric/director/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  startRender: (scenario: Scenario, aspectRatio: AspectRatio, crf = 20) =>
    req<RenderStatus>('/api/lyric/render', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scenario, aspectRatio, crf }),
    }),

  renderStatus: async (jobId: string) => {
    const st = await req<RenderStatus>(`/api/lyric/render/${jobId}`)
    return {
      ...st,
      outputUrl: st.outputUrl ? resolveLyricMediaUrl(st.outputUrl) : st.outputUrl,
    }
  },
}
