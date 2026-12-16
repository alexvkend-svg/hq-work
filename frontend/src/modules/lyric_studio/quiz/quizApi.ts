import { QuizDifficulty, QuizRound, QuizScenarioId } from './quizTypes'

const ENGINE_BASE = 'http://127.0.0.1:8765'

export interface QuizDiscographyTrack {
  id: string
  title: string
  artist: string
  genre?: string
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
  let out = url.replace(/\/\d+x\d+bb([^/]*)\./i, '/1000x1000bb$1.')
  if (/sndcdn\.com/i.test(out)) {
    out = out.replace(/-(?:large|t200x200|t300x300)\.(jpg|jpeg|png|webp)/i, '-t500x500.$1')
  }
  return out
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
 * Checks whether a Blob's binary header genuinely contains an ISO BMFF `ftyp` MP4 box.
 * Guarantees we NEVER save WebM bytes under a fake `.mp4` filename.
 */
export async function hasGenuineMp4Header(blob: Blob): Promise<boolean> {
  try {
    const head = new Uint8Array(await blob.slice(0, 32).arrayBuffer())
    for (let i = 0; i <= head.length - 4; i++) {
      // ASCII 'f' 't' 'y' 'p'
      if (head[i] === 0x66 && head[i + 1] === 0x74 && head[i + 2] === 0x79 && head[i + 3] === 0x70) {
        return true
      }
    }
    return false
  } catch {
    return false
  }
}

/**
 * Pipes recorded MediaRecorder video blob to backend ffmpeg (/api/music-quiz/export-mp4)
 * to produce a 100% genuine standard H.264 + AAC MP4 playable on Windows Media Player,
 * QuickTime, Telegram, TikTok, and Reels. Returns null if backend is offline.
 */
export async function transcodeQuizVideoToMp4(recordedBlob: Blob): Promise<Blob | null> {
  try {
    const ext = recordedBlob.type.includes('mp4') ? 'mp4' : 'webm'
    const form = new FormData()
    form.append('file', recordedBlob, `quiz_recording.${ext}`)

    const res = await fetchWithTimeout(
      `${ENGINE_BASE}/api/music-quiz/export-mp4`,
      {
        method: 'POST',
        body: form,
      },
      120000,
    )
    if (!res.ok) return null

    const mp4Buf = await res.arrayBuffer()
    const mp4Blob = new Blob([mp4Buf], { type: 'video/mp4' })
    const valid = await hasGenuineMp4Header(mp4Blob)
    return valid ? mp4Blob : null
  } catch {
    return null
  }
}

const CIS_ARTIST_ALIASES: Record<string, string[]> = {
  капсайз: ['cupsize'],
  cupsize: ['капсайз'],
  мадкид: ['madk1d', 'madkid'],
  madk1d: ['мадкид', 'madkid'],
  madkid: ['мадкид', 'madk1d'],
  жанулька: ['zhanulka'],
  zhanulka: ['жанулька'],
  'бейби мело': ['baby melo'],
  'baby melo': ['бейби мело'],
  моргенштерн: ['morgenshtern'],
  фейс: ['face'],
  фараон: ['pharaoh'],
  кизару: ['kizaru'],
  макан: ['macan'],
  скриптонит: ['skryptonite'],
  платина: ['platina'],
}

const CYR_TO_LAT: Record<string, string> = {
  а: 'a',
  б: 'b',
  в: 'v',
  г: 'g',
  д: 'd',
  е: 'e',
  ё: 'e',
  ж: 'zh',
  з: 'z',
  и: 'i',
  й: 'y',
  к: 'k',
  л: 'l',
  м: 'm',
  н: 'n',
  о: 'o',
  п: 'p',
  р: 'r',
  с: 's',
  т: 't',
  у: 'u',
  ф: 'f',
  х: 'h',
  ц: 'ts',
  ч: 'ch',
  ш: 'sh',
  щ: 'sch',
  ъ: '',
  ы: 'y',
  ь: '',
  э: 'e',
  ю: 'yu',
  я: 'ya',
}

function buildSearchTermVariants(query: string): string[] {
  const clean = query.trim()
  const lower = clean.toLowerCase()
  const variants = new Set<string>([clean])

  const aliases = CIS_ARTIST_ALIASES[lower]
  if (aliases) {
    aliases.forEach((a) => variants.add(a))
  }

  // Generate general Cyrillic -> Latin transliteration if query contains Cyrillic
  if (/[а-яё]/i.test(lower)) {
    const translit = Array.from(lower)
      .map((ch) => (ch in CYR_TO_LAT ? CYR_TO_LAT[ch] : ch))
      .join('')
      .trim()
    if (translit && translit !== lower) {
      variants.add(translit)
    }
  }

  return Array.from(variants).slice(0, 3)
}

interface RawItunesItem {
  trackId?: number
  trackName?: string
  artistName?: string
  primaryGenreName?: string
  artworkUrl100?: string
  artworkUrl60?: string
  previewUrl?: string
  trackViewUrl?: string
  trackTimeMillis?: number
}

async function fetchItunesStorefront(term: string, country: string, limit = 40): Promise<RawItunesItem[]> {
  const url = `https://itunes.apple.com/search?term=${encodeURIComponent(term)}&entity=song&country=${country}&limit=${limit}`
  const res = await fetchWithTimeout(url, undefined, 9000)
  if (!res.ok) return []
  const data = (await res.json()) as { results?: RawItunesItem[] }
  return data.results || []
}

/**
 * Direct browser fallback to iTunes Multi-Storefront Search API (`RU` + `KZ` + `US`)
 * plus automatic Cyrillic <-> Latin transliteration variants in parallel when local backend is offline.
 */
async function searchItunesDirect(artist: string, limit = 50): Promise<SearchArtistResponse> {
  const variants = buildSearchTermVariants(artist)
  const requests: Array<Promise<RawItunesItem[]>> = []

  // Query RU + KZ + US storefronts for primary query, plus RU + US for transliteration variants
  for (const country of ['RU', 'KZ', 'US']) {
    requests.push(fetchItunesStorefront(variants[0], country, 40))
  }
  for (let i = 1; i < variants.length; i++) {
    requests.push(fetchItunesStorefront(variants[i], 'RU', 35))
    requests.push(fetchItunesStorefront(variants[i], 'US', 35))
  }

  const settled = await Promise.allSettled(requests)
  const allRaw: RawItunesItem[] = []
  for (const s of settled) {
    if (s.status === 'fulfilled' && Array.isArray(s.value)) {
      allRaw.push(...s.value)
    }
  }

  const normVariants = variants.map((v) => normalizeTitleKey(v)).filter(Boolean)
  const dedup = new Map<string, QuizDiscographyTrack & { _score: number }>()

  for (const item of allRaw) {
    const title = (item.trackName || '').trim()
    if (!title) continue
    const key = normalizeTitleKey(title)
    if (!key) continue

    const itemArtist = (item.artistName || artist).trim()
    const normArtist = normalizeTitleKey(itemArtist)
    let score = 0
    for (const nv of normVariants) {
      if (normArtist === nv) {
        score = Math.max(score, 100)
      } else if (normArtist.includes(nv) || nv.includes(normArtist)) {
        score = Math.max(score, 68)
      }
    }
    if (item.previewUrl) score += 30
    if (item.artworkUrl100) score += 15

    const existing = dedup.get(key)
    if (!existing || score > existing._score) {
      dedup.set(key, {
        id: `itunes_${item.trackId || key}`,
        title,
        artist: itemArtist,
        genre: (item.primaryGenreName || '').trim(),
        coverUrl: upgradeItunesArtwork(item.artworkUrl100 || item.artworkUrl60 || ''),
        previewUrl: item.previewUrl || '',
        webpageUrl: item.trackViewUrl || '',
        durationSec: Math.round(Math.max(10, (item.trackTimeMillis || 30000) / 1000)),
        source: 'itunes',
        _score: score,
      })
    } else if (!existing.previewUrl && item.previewUrl) {
      existing.previewUrl = item.previewUrl
      existing._score += 25
    }
  }

  const sorted = Array.from(dedup.values())
    .sort((a, b) => b._score - a._score)
    .slice(0, limit)
    .map(({ _score: _ignored, ...track }) => track)

  const canonical =
    sorted.length > 0 && normVariants.some((nv) => normalizeTitleKey(sorted[0].artist).includes(nv))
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
  limit = 25,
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

  return searchItunesDirect(clean, Math.max(limit, 30))
}

const CLIENT_DIFFICULTIES: QuizDifficulty[] = ['ЛЕГКО', 'СРЕДНЕ', 'СЛОЖНО', 'СЛОЖНО', 'ХАРД']
const CLIENT_SCENARIOS: QuizScenarioId[] = ['car', 'metro', 'wall', 'phone', 'mall']
const CLIENT_ACCENTS = ['#EC4899', '#6366F1', '#14B8A6', '#3B82F6', '#8B5CF6', '#F43F5E', '#10B981', '#F59E0B']
const CLIENT_FALLBACK_TITLES = [
  'Ночной проспект',
  'Тёмный свет',
  'Последний кадр',
  'Без тебя',
  'Эхо улиц',
  'Не звони',
  'Холодный ветер',
  'Огни квартала',
  'Пустой вокзал',
  'Северный мост',
  'Белый шум',
  'До рассвета',
  'Тишина в зале',
  'Линия горизонта',
  'Зеркала',
]

/**
 * Client-side fallback round builder guaranteeing strictly 3 distinct tracks per round
 * with ZERO duplicates across ALL rounds (3 rounds = 9 unique tracks, 4 = 12, 5 = 15).
 */
async function buildRoundsClientSide(
  artist: string,
  roundCount: number,
  tracks: QuizDiscographyTrack[],
  selectedTracks?: QuizDiscographyTrack[],
): Promise<PrepareRoundsResponse> {
  const count = Math.max(3, Math.min(5, roundCount))
  const usedTrackKeys = new Set<string>()
  const usedTrackIds = new Set<string>()

  const isUsed = (t: QuizDiscographyTrack): boolean => {
    const k = normalizeTitleKey(t.title)
    if (!k || usedTrackKeys.has(k)) return true
    if (t.id && usedTrackIds.has(t.id)) return true
    return false
  }
  const markUsed = (t: QuizDiscographyTrack): void => {
    const k = normalizeTitleKey(t.title)
    if (k) usedTrackKeys.add(k)
    if (t.id) usedTrackIds.add(t.id)
  }

  // 1. Reserve `count` unique winners upfront so NO winner ever appears as a distractor
  const winners: QuizDiscographyTrack[] = []
  for (const t of selectedTracks || []) {
    if (!isUsed(t)) {
      markUsed(t)
      winners.push(t)
    }
    if (winners.length >= count) break
  }
  for (const t of tracks) {
    if (winners.length >= count) break
    if (t.previewUrl && !isUsed(t)) {
      markUsed(t)
      winners.push(t)
    }
  }
  for (const t of tracks) {
    if (winners.length >= count) break
    if (!isUsed(t)) {
      markUsed(t)
      winners.push(t)
    }
  }

  // 2. Build strictly unique distractor pool across all rounds
  const distractorPool: QuizDiscographyTrack[] = tracks.filter((t) => !isUsed(t))
  const neededDistractors = count * 2

  if (distractorPool.length < neededDistractors) {
    const detectedGenre =
      winners.find((w) => w.genre)?.genre || tracks.find((t) => t.genre)?.genre || 'russian pop'
    const relatedQueries = [detectedGenre, 'russian pop', 'hip-hop']
    for (const rq of relatedQueries) {
      if (distractorPool.length >= neededDistractors) break
      try {
        const extra = await searchItunesDirect(rq, 40)
        for (const cand of extra.tracks) {
          if (
            !isUsed(cand) &&
            !distractorPool.some((d) => normalizeTitleKey(d.title) === normalizeTitleKey(cand.title))
          ) {
            distractorPool.push(cand)
          }
          if (distractorPool.length >= neededDistractors + 4) break
        }
      } catch {
        // ignore network errors on related genre fetch
      }
    }
  }

  let dCursor = 0
  let fbCursor = 0

  const rounds: QuizRound[] = winners.map((win, idx) => {
    const distractors: QuizDiscographyTrack[] = []
    while (dCursor < distractorPool.length && distractors.length < 2) {
      const cand = distractorPool[dCursor++]
      if (!isUsed(cand)) {
        markUsed(cand)
        distractors.push(cand)
      }
    }
    while (distractors.length < 2) {
      let title = CLIENT_FALLBACK_TITLES[fbCursor % CLIENT_FALLBACK_TITLES.length]
      fbCursor++
      if (usedTrackKeys.has(normalizeTitleKey(title))) {
        title = `${title} #${fbCursor}`
      }
      const fb: QuizDiscographyTrack = {
        id: `fb_${idx}_${distractors.length}_${fbCursor}`,
        title,
        artist,
        coverUrl: '',
        previewUrl: '',
        durationSec: 30,
        source: 'itunes',
      }
      markUsed(fb)
      distractors.push(fb)
    }

    const correctSlot = ((idx * 2 + 1) % 3) as 0 | 1 | 2
    const ordered: [QuizDiscographyTrack, QuizDiscographyTrack, QuizDiscographyTrack] = [
      distractors[0],
      distractors[1],
      win,
    ]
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
 * caches high-res covers + audio previews, runs server RMS chorus hook detection, guarantees
 * strictly unique tracks across all rounds, and generates CORS-safe URLs), seamlessly falling
 * back to client-side assembly if backend is offline.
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
  if (pool.length < count * 3) {
    const search = await searchItunesDirect(clean, 50)
    pool = search.tracks
    resolvedArtist = search.artist || clean
  }
  if (!pool.length) {
    throw new Error(`Не удалось найти треки для артиста «${clean}»`)
  }
  return buildRoundsClientSide(resolvedArtist, count, pool, params.selectedTracks)
}
