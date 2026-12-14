export type QuizScenarioId = 'car' | 'metro' | 'wall' | 'phone' | 'mall' | 'clean'

export type QuizDifficulty = 'ЛЕГКО' | 'СРЕДНЕ' | 'СЛОЖНО' | 'ХАРД'

export interface QuizScenarioMeta {
  id: QuizScenarioId
  title: string
  subtitle: string
  badge: string
  dspHint: string
}

export interface QuizOption {
  id: string
  title: string
  coverUrl?: string | null
  accentHex: string
}

export interface QuizRound {
  id: string
  difficulty: QuizDifficulty
  scenarioId: QuizScenarioId
  audioUrl?: string | null
  audioFileName?: string
  audioDurationSec?: number
  startSec: number
  roundCoverUrl?: string | null
  options: [QuizOption, QuizOption, QuizOption]
  correctIndex: 0 | 1 | 2
}

export interface QuizConfig {
  topTitle: string
  artistName: string
  subtitle: string
  telegramHandle: string
  rounds: QuizRound[]
}

export const QUIZ_TG_STORAGE_KEY = 'obhod_quiz_tg_handle'
export const QUIZ_STATE_STORAGE_KEY = 'obhod_music_quiz_state_v1'
export const DEFAULT_TG_HANDLE = '@obhodpay'

export const QUIZ_WIDTH = 1080
export const QUIZ_HEIGHT = 1920

export const ROUND_GUESS_SEC = 3.0
export const ROUND_REVEAL_SEC = 2.0
export const ROUND_TOTAL_SEC = ROUND_GUESS_SEC + ROUND_REVEAL_SEC // 5.0s
export const OUTRO_SEC = 2.5

export const MIN_QUIZ_ROUNDS = 3
export const MAX_QUIZ_ROUNDS = 5

export const QUIZ_DIFFICULTIES: QuizDifficulty[] = ['ЛЕГКО', 'СРЕДНЕ', 'СЛОЖНО', 'ХАРД']

export const QUIZ_SCENARIOS: QuizScenarioMeta[] = [
  {
    id: 'car',
    title: 'ИЗ МАШИНЫ',
    subtitle: 'на светофоре',
    badge: 'АВТО',
    dspHint: 'LP ~260Hz + Bass +9dB',
  },
  {
    id: 'metro',
    title: 'В МЕТРО',
    subtitle: 'из наушников соседа',
    badge: 'МЕТРО',
    dspHint: 'HP 1800Hz + Peak 3.4kHz',
  },
  {
    id: 'wall',
    title: 'ЗА СТЕНОЙ',
    subtitle: 'у соседа в 3 ночи',
    badge: 'СТЕНА',
    dspHint: 'Dual LP ~180Hz',
  },
  {
    id: 'phone',
    title: 'С ТЕЛЕФОНА',
    subtitle: 'у школьника в маршрутке',
    badge: 'ТЕЛЕФОН',
    dspHint: 'BP 1600Hz + HP 450Hz',
  },
  {
    id: 'mall',
    title: 'В ТЦ',
    subtitle: 'из колонки в фудкорте',
    badge: 'ФУДКОРТ',
    dspHint: 'Reverb + PA Bandpass',
  },
  {
    id: 'clean',
    title: 'ЧИСТЫЙ ЗВУК',
    subtitle: 'оригинал',
    badge: 'ОРИГИНАЛ',
    dspHint: 'Без фильтра',
  },
]

export function getScenarioMeta(id: QuizScenarioId): QuizScenarioMeta {
  return QUIZ_SCENARIOS.find((s) => s.id === id) ?? QUIZ_SCENARIOS[0]
}

export function getQuizTotalDurationSec(roundsCount: number): number {
  return Math.max(1, roundsCount) * ROUND_TOTAL_SEC + OUTRO_SEC
}

export function loadSavedTelegramHandle(): string {
  try {
    const saved = window.localStorage.getItem(QUIZ_TG_STORAGE_KEY)
    if (saved && saved.trim().length > 0) {
      return saved.trim()
    }
  } catch {
    // ignore storage errors
  }
  return DEFAULT_TG_HANDLE
}

export function saveTelegramHandle(handle: string): void {
  try {
    const clean = handle.trim() || DEFAULT_TG_HANDLE
    window.localStorage.setItem(QUIZ_TG_STORAGE_KEY, clean)
  } catch {
    // ignore storage errors
  }
}

export function normalizeTelegramHandle(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return DEFAULT_TG_HANDLE
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`
}

const SAMPLE_ROUND_TEMPLATES: Array<{
  difficulty: QuizDifficulty
  scenarioId: QuizScenarioId
  options: [string, string, string]
  accents: [string, string, string]
  correctIndex: 0 | 1 | 2
}> = [
  {
    difficulty: 'ЛЕГКО',
    scenarioId: 'car',
    options: ['Ночной проспект', 'Неоновый дождь', 'Пульс города'],
    accents: ['#EC4899', '#6366F1', '#14B8A6'],
    correctIndex: 0,
  },
  {
    difficulty: 'СРЕДНЕ',
    scenarioId: 'metro',
    options: ['Последний поезд', 'Линия горизонта', 'Огни квартала'],
    accents: ['#3B82F6', '#8B5CF6', '#F43F5E'],
    correctIndex: 1,
  },
  {
    difficulty: 'СЛОЖНО',
    scenarioId: 'wall',
    options: ['Тишина в зале', 'Белый шум', 'До рассвета'],
    accents: ['#10B981', '#F59E0B', '#A855F7'],
    correctIndex: 2,
  },
  {
    difficulty: 'СЛОЖНО',
    scenarioId: 'phone',
    options: ['Холодный ветер', 'Северный мост', 'Последний танец'],
    accents: ['#F97316', '#06B6D4', '#E11D48'],
    correctIndex: 0,
  },
  {
    difficulty: 'ХАРД',
    scenarioId: 'mall',
    options: ['Зеркала', 'Осколки ночи', 'Эхо улиц'],
    accents: ['#8B5CF6', '#22C55E', '#38BDF8'],
    correctIndex: 1,
  },
]

export function createSampleRound(index: number): QuizRound {
  const tpl = SAMPLE_ROUND_TEMPLATES[index % SAMPLE_ROUND_TEMPLATES.length]
  const uid = `r_${index + 1}_${Math.random().toString(36).slice(2, 6)}`
  return {
    id: uid,
    difficulty: tpl.difficulty,
    scenarioId: tpl.scenarioId,
    audioUrl: null,
    audioFileName: '',
    audioDurationSec: 30,
    startSec: 15,
    roundCoverUrl: null,
    correctIndex: tpl.correctIndex,
    options: [
      { id: `${uid}_o0`, title: tpl.options[0], coverUrl: null, accentHex: tpl.accents[0] },
      { id: `${uid}_o1`, title: tpl.options[1], coverUrl: null, accentHex: tpl.accents[1] },
      { id: `${uid}_o2`, title: tpl.options[2], coverUrl: null, accentHex: tpl.accents[2] },
    ],
  }
}

export function createDefaultQuizConfig(): QuizConfig {
  return {
    topTitle: 'УГАДАЙ ТРЕК',
    artistName: '',
    subtitle: 'если его слышно...',
    telegramHandle: loadSavedTelegramHandle(),
    rounds: [createSampleRound(0), createSampleRound(1), createSampleRound(2)],
  }
}

export interface PersistedQuizTrackSummary {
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
  source: string
}

export interface PersistedQuizState {
  artistQuery: string
  targetRoundCount: 3 | 4 | 5
  activeRoundIdx: number
  config: QuizConfig
  foundTracks: PersistedQuizTrackSummary[]
  selectedTrackIds: string[]
}

function stripTransientBlobUrl(url: string | null | undefined): string | null {
  if (!url) return null
  if (url.startsWith('blob:')) return null
  return url
}

export function savePersistedQuizState(state: PersistedQuizState): void {
  try {
    const sanitizedRounds: QuizRound[] = state.config.rounds.map((r) => ({
      ...r,
      audioUrl: stripTransientBlobUrl(r.audioUrl),
      roundCoverUrl: stripTransientBlobUrl(r.roundCoverUrl),
      options: [
        { ...r.options[0], coverUrl: stripTransientBlobUrl(r.options[0].coverUrl) },
        { ...r.options[1], coverUrl: stripTransientBlobUrl(r.options[1].coverUrl) },
        { ...r.options[2], coverUrl: stripTransientBlobUrl(r.options[2].coverUrl) },
      ],
    }))
    const payload: PersistedQuizState = {
      artistQuery: state.artistQuery,
      targetRoundCount: state.targetRoundCount,
      activeRoundIdx: state.activeRoundIdx,
      config: {
        ...state.config,
        rounds: sanitizedRounds,
      },
      foundTracks: state.foundTracks.slice(0, 30),
      selectedTrackIds: state.selectedTrackIds.slice(0, 10),
    }
    window.localStorage.setItem(QUIZ_STATE_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // ignore storage quota/privacy errors
  }
}

export function loadPersistedQuizState(): PersistedQuizState | null {
  try {
    const raw = window.localStorage.getItem(QUIZ_STATE_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<PersistedQuizState>
    if (!parsed || !parsed.config || !Array.isArray(parsed.config.rounds) || parsed.config.rounds.length < MIN_QUIZ_ROUNDS) {
      return null
    }
    const validRounds = parsed.config.rounds.slice(0, MAX_QUIZ_ROUNDS).filter(
      (r) => r && Array.isArray(r.options) && r.options.length === 3,
    )
    if (validRounds.length < MIN_QUIZ_ROUNDS) return null

    const cnt = parsed.targetRoundCount === 4 || parsed.targetRoundCount === 5 ? parsed.targetRoundCount : 3
    return {
      artistQuery: typeof parsed.artistQuery === 'string' ? parsed.artistQuery : '',
      targetRoundCount: cnt,
      activeRoundIdx: Math.max(0, Math.min(validRounds.length - 1, Number(parsed.activeRoundIdx) || 0)),
      config: {
        topTitle: typeof parsed.config.topTitle === 'string' ? parsed.config.topTitle : 'УГАДАЙ ТРЕК',
        artistName: typeof parsed.config.artistName === 'string' ? parsed.config.artistName : '',
        subtitle: typeof parsed.config.subtitle === 'string' ? parsed.config.subtitle : 'если его слышно...',
        telegramHandle:
          typeof parsed.config.telegramHandle === 'string' && parsed.config.telegramHandle.trim()
            ? parsed.config.telegramHandle
            : loadSavedTelegramHandle(),
        rounds: validRounds,
      },
      foundTracks: Array.isArray(parsed.foundTracks) ? parsed.foundTracks : [],
      selectedTrackIds: Array.isArray(parsed.selectedTrackIds) ? parsed.selectedTrackIds : [],
    }
  } catch {
    return null
  }
}
