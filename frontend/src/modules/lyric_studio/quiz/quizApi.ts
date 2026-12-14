import { QuizDifficulty, QuizRound, QuizScenarioId } from './quizTypes'

const ENGINE_BASE = 'http://127.0.0.1:8765'

export interface QuizDiscographyTrack {
  id: string
  title: string
  artist: string
  coverUrl: string
  proxyCoverUrl?: string
  previewUrl: string
  proxyPreviewUrl?: string
  webpageUrl?: string
  durationSec: number
  source: 'itunes' | 'deezer' | 'youtube' | string
}

export interface SearchArtistResponse {
  artist: string
  tracks: QuizDiscographyTrack[]
  via: 'backend' | 'itunes-direct'
}

export interface PrepareRoundsResponse {
  artist: string
  rounds: QuizRound[]
  via: 'backend' | 'client-fallback'
}

export function resolveQuizBackendUrl(url: string | null | undefined): string | null {
  if (!url) return null
  if (
    url.startsWith('http://') ||
    url.startsWith('https://') ||
    url.startsWith('blob:') ||
    url.startsWith('data:')
  ) {
    return url
  }
  return `${ENGINE_BASE}${url.startsWith('/') ? url : `/${url}`}`
}

function normalizeTitleKey(text: string): string {
  return (text || '')
    .toLowerCase()
    .replace(/\s*[(\[].*?[)\]]/g, '')
    .replace(/\b(feat\.?|ft\.?|prod\.?)\b.*$/g, '')
    .replace(/[^a-zа-яё0-9]+/g, ' ')
    .trim()
}

function upgradeItunesArtwork(url: string): string {
  if (!url) return ''
  return url.replace(/\/\d+x\d+bb\./, '/600x600bb.')
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController()
  const timer = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    window.clearTimeout(timer)
  }
}

/**
 * Direct browser fallback to iTunes Search API when local OBHOD backend is offline.
 */
async function searchItunesDirect(artist: string, limit = 15): Promise<SearchArtistResponse> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(artist)}&entity=song&limit=25`
  const res = await fetchWithTimeout(url, undefined, 10000)
  if (!res.ok) {
    throw new Error(`iTunes API HTTP ${res.status}`)
  }
  const data = (await res.json()) as {
    results?: Array<{
      trackId?: number
      trackName?: string
      artistName?: string
      artworkUrl100?: string
      artworkUrl60?: string
      previewUrl?: string
      trackViewUrl?: string
      trackTimeMillis?: number
    }>
  }

  const normQuery = normalizeTitleKey(artist)
  const dedup = new Map<string, QuizDiscographyTrack & { _score: number }>()

  for (const item of data.results || []) {
    const title = (item.trackName || '').trim()
    if (!title) continue
    const key = normalizeTitleKey(title)
    if (!key) continue

    const itemArtist = (item.artistName || artist).trim()
    const normArtist = normalizeTitleKey(itemArtist)
    let score = 0
    if (normArtist === normQuery) score += 100
    else if (normArtist.includes(normQuery) || normQuery.includes(normArtist)) score += 65
    if (item.previewUrl) score += 30
    if (item.artworkUrl100) score += 15

    const existing = dedup.get(key)
    if (!existing || score > existing._score) {
      dedup.set(key, {
        id: `itunes_${item.trackId || key}`,
        title,
        artist: itemArtist,
        coverUrl: upgradeItunesArtwork(item.artworkUrl100 || item.artworkUrl60 || ''),
        previewUrl: item.previewUrl || '',
        webpageUrl: item.trackViewUrl || '',
        durationSec: Math.round(Math.max(10, (item.trackTimeMillis || 30000) / 1000)),
        source: 'itunes',
        _score: score,
      })
    }
  }

  const sorted = Array.from(dedup.values())
    .sort((a, b) => b._score - a._score)
    .slice(0, limit)
    .map(({ _score: _ignored, ...track }) => track)

  const canonical =
    sorted.length > 0 && normalizeTitleKey(sorted[0].artist).includes(normQuery)
      ? sorted[0].artist
      : artist

  return {
    artist: canonical,
    tracks: sorted,
    via: 'itunes-direct',
  }
}

/**
 * Searches real artist discography via backend (/api/music-quiz/search-artist: iTunes + Deezer + yt-dlp),
 * seamlessly falling back to direct browser iTunes Search API if backend is offline.
 */
export async function searchArtistTracks(
  artist: string,
  limit = 15,
): Promise<SearchArtistResponse> {
  const clean = artist.trim()
  if (!clean) {
    return { artist: '', tracks: [], via: 'backend' }
  }

  try {
    const res = await fetchWithTimeout(
      `${ENGINE_BASE}/api/music-quiz/search-artist?query=${encodeURIComponent(clean)}&limit=${limit}`,
      { method: 'GET' },
      14000,
    )
    if (res.ok) {
      const data = (await res.json()) as { artist?: string; tracks?: QuizDiscographyTrack[] }
      const tracks = (data.tracks || []).map((t) => ({
        ...t,
        proxyCoverUrl: resolveQuizBackendUrl(t.proxyCoverUrl) || t.coverUrl,
        proxyPreviewUrl: resolveQuizBackendUrl(t.proxyPreviewUrl) || t.previewUrl,
      }))
      return {
        artist: data.artist || clean,
        tracks,
        via: 'backend',
      }
    }
  } catch {
    // Backend unavailable — seamlessly fall back to direct browser iTunes API
  }

  return searchItunesDirect(clean, limit)
}

const CLIENT_DIFFICULTIES: QuizDifficulty[] = ['ЛЕГКО', 'СРЕДНЕ', 'СЛОЖНО', 'СЛОЖНО', 'ХАРД']
const CLIENT_SCENARIOS: QuizScenarioId[] = ['car', 'metro', 'wall', 'phone', 'mall']
const CLIENT_ACCENTS = ['#EC4899', '#6366F1', '#14B8A6', '#3B82F6', '#8B5CF6', '#F43F5E', '#10B981', '#F59E0B']

function buildRoundsClientSide(
  artist: string,
  roundCount: number,
  tracks: QuizDiscographyTrack[],
  selectedTracks?: QuizDiscographyTrack[],
): PrepareRoundsResponse {
  const count = Math.max(3, Math.min(5, roundCount))
  const winners: QuizDiscographyTrack[] = []
  const seen = new Set<string>()

  for (const t of selectedTracks || []) {
    const k = normalizeTitleKey(t.title)
    if (k && !seen.has(k)) {
      seen.add(k)
      winners.push(t)
    }
    if (winners.length >= count) break
  }

  for (const t of tracks) {
    if (winners.length >= count) break
    const k = normalizeTitleKey(t.title)
    if (k && !seen.has(k) && t.previewUrl) {
      seen.add(k)
      winners.push(t)
    }
  }
  for (const t of tracks) {
    if (winners.length >= count) break
    const k = normalizeTitleKey(t.title)
    if (k && !seen.has(k)) {
      seen.add(k)
      winners.push(t)
    }
  }

  const rounds: QuizRound[] = winners.map((win, idx) => {
    const winKey = normalizeTitleKey(win.title)
    const distractors = tracks.filter((t) => normalizeTitleKey(t.title) !== winKey).slice(idx, idx + 2)
    while (distractors.length < 2) {
      const extra = tracks.find(
        (t) =>
          normalizeTitleKey(t.title) !== winKey &&
          !distractors.some((d) => normalizeTitleKey(d.title) === normalizeTitleKey(t.title)),
      )
      if (extra) distractors.push(extra)
      else {
        distractors.push({
          id: `fb_${idx}_${distractors.length}`,
          title: `Трек #${idx + distractors.length + 2}`,
          artist,
          coverUrl: win.coverUrl,
          previewUrl: '',
          durationSec: 30,
          source: 'itunes',
        })
      }
    }

    const correctSlot = ((idx * 2 + 1) % 3) as 0 | 1 | 2
    const ordered: [QuizDiscographyTrack, QuizDiscographyTrack, QuizDiscographyTrack] = [
      distractors[0],
      distractors[1],
      win,
    ]
    // Place winner at correctSlot
    if (correctSlot === 0) {
      ordered[0] = win
      ordered[1] = distractors[0]
      ordered[2] = distractors[1]
    } else if (correctSlot === 1) {
      ordered[0] = distractors[0]
      ordered[1] = win
      ordered[2] = distractors[1]
    }

    const uid = `cli_r${idx + 1}_${Math.random().toString(36).slice(2, 6)}`
    return {
      id: uid,
      difficulty: CLIENT_DIFFICULTIES[idx % CLIENT_DIFFICULTIES.length],
      scenarioId: CLIENT_SCENARIOS[idx % CLIENT_SCENARIOS.length],
      audioUrl: win.proxyPreviewUrl || win.previewUrl || null,
      audioFileName: `${win.title} (${win.source})`,
      audioDurationSec: Math.max(10, Math.round(win.durationSec || 30)),
      startSec: 8,
      roundCoverUrl: win.proxyCoverUrl || win.coverUrl || null,
      correctIndex: correctSlot,
      options: [
        {
          id: `${uid}_o0`,
          title: ordered[0].title,
          coverUrl: ordered[0].proxyCoverUrl || ordered[0].coverUrl || null,
          accentHex: CLIENT_ACCENTS[(idx * 3 + 0) % CLIENT_ACCENTS.length],
        },
        {
          id: `${uid}_o1`,
          title: ordered[1].title,
          coverUrl: ordered[1].proxyCoverUrl || ordered[1].coverUrl || null,
          accentHex: CLIENT_ACCENTS[(idx * 3 + 1) % CLIENT_ACCENTS.length],
        },
        {
          id: `${uid}_o2`,
          title: ordered[2].title,
          coverUrl: ordered[2].proxyCoverUrl || ordered[2].coverUrl || null,
          accentHex: CLIENT_ACCENTS[(idx * 3 + 2) % CLIENT_ACCENTS.length],
        },
      ],
    }
  })

  return { artist, rounds, via: 'client-fallback' }
}

/**
 * Prepares 3..5 ready-to-play quiz rounds via backend (/api/music-quiz/prepare-rounds:
 * caches high-res covers + audio previews, runs server RMS chorus hook detection, and generates
 * CORS-safe URLs), seamlessly falling back to client-side assembly if backend is offline.
 */
export async function prepareArtistQuizRounds(params: {
  artist: string
  roundCount: number
  selectedTracks?: QuizDiscographyTrack[]
  tracks?: QuizDiscographyTrack[]
}): Promise<PrepareRoundsResponse> {
  const clean = params.artist.trim()
  const count = Math.max(3, Math.min(5, params.roundCount))

  try {
    const res = await fetchWithTimeout(
      `${ENGINE_BASE}/api/music-quiz/prepare-rounds`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          artist: clean,
          roundCount: count,
          selectedTracks: params.selectedTracks,
          tracks: params.tracks,
        }),
      },
      45000,
    )
    if (res.ok) {
      const data = (await res.json()) as {
        artist?: string
        rounds?: Array<QuizRound & { bestStartSec?: number }>
      }
      const normalizedRounds: QuizRound[] = (data.rounds || []).map((r) => ({
        ...r,
        audioUrl: resolveQuizBackendUrl(r.audioUrl),
        roundCoverUrl: resolveQuizBackendUrl(r.roundCoverUrl),
        startSec: typeof r.bestStartSec === 'number' ? r.bestStartSec : r.startSec,
        options: [
          { ...r.options[0], coverUrl: resolveQuizBackendUrl(r.options[0].coverUrl) },
          { ...r.options[1], coverUrl: resolveQuizBackendUrl(r.options[1].coverUrl) },
          { ...r.options[2], coverUrl: resolveQuizBackendUrl(r.options[2].coverUrl) },
        ],
      }))
      if (normalizedRounds.length > 0) {
        return {
          artist: data.artist || clean,
          rounds: normalizedRounds,
          via: 'backend',
        }
      }
    }
  } catch {
    // Fall back to direct client-side builder below
  }

  let pool = params.tracks || []
  let resolvedArtist = clean
  if (pool.length < count) {
    const search = await searchItunesDirect(clean, 15)
    pool = search.tracks
    resolvedArtist = search.artist || clean
  }
  if (!pool.length) {
    throw new Error(`Не удалось найти треки для артиста «${clean}»`)
  }
  return buildRoundsClientSide(resolvedArtist, count, pool, params.selectedTracks)
}
