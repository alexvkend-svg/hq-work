export type ViralModeId = 'month' | 'shazam' | 'dnd'

export type MufflePreset = 'light' | 'car' | 'heavy'

export interface TelegramPushConfig {
  enabled: boolean
  sender: string
  message: string
  triggerSec: number
  durationSec: number
  scalePct?: number // 75..110, default 92
  avatarUrl?: string // optional custom uploaded circular avatar data URL
}

export interface MonthSlotConfig {
  month: string
  trackId: string
  audioUrl: string
  coverUrl: string
  title: string
  artist: string
  startSec: number
}

export interface MonthTrackConfig {
  artistName: string
  topTitle: string
  introDurationSec: number
  clipDurationSec: number
  cardScale: number // 0.65..1.10, default 0.82
  months: MonthSlotConfig[]
}

export interface ShazamPovConfig {
  trackId: string
  audioUrl: string
  coverUrl: string
  title: string
  artist: string
  explicit: boolean
  audioStartSec: number
  totalDurationSec: number
  revealTimeSec: number
  searchingStartSec: number
  listeningText: string
  searchingText: string
  searchingSubText: string
  subLabel: string
  showSubLabel: boolean
  shazamGenreYear: string
  shazamCtaText: string
  mufflePreset: MufflePreset
  cardScale: number // 0.65..1.10, default 0.88
}

export interface DndModeConfig {
  trackId: string
  audioUrl: string
  coverUrl: string
  title: string
  artist: string
  explicit: boolean
  audioStartSec: number
  totalDurationSec: number
  dndTitle: string
  dndSubLabel: string
  dndTriggerSec: number
  rampStartSec: number
  rampEndSec: number
  ccDismissSec: number
  startVolumePct: number
  targetVolumePct: number
  targetDimPct: number
  cardScale: number // 0.65..1.10, default 0.88
}

export const DEFAULT_MONTH_NAMES = [
  'Январь',
  'Февраль',
  'Март',
  'Апрель',
  'Май',
  'Июнь',
  'Июль',
  'Август',
  'Сентябрь',
  'Октябрь',
  'Ноябрь',
  'Декабрь',
] as const

export const DEFAULT_TELEGRAM_PUSH: TelegramPushConfig = {
  enabled: false,
  sender: 'OBHOD PAY',
  message: 'ChatGPT, Claude и Steam без границ → @obhodpay',
  triggerSec: 4.5,
  durationSec: 3.8,
  scalePct: 92,
  avatarUrl: '',
}

export const TELEGRAM_SENDER_PRESETS = [
  'OBHOD PAY',
  'Всё о OBHOD PAY 📊',
  'OBHOD • Доступ',
] as const

export const TELEGRAM_PUSH_PRESETS = [
  'ChatGPT, Claude и Steam без границ → @obhodpay',
  'Пополнил Steam без переплат за 2 минуты ⚡',
  'Подписки, нейросети и Steam — всё в @obhodpay',
  'Зачислено: +45.00 USDT за просмотры в TikTok',
] as const

export function buildDefaultMonthConfig(): MonthTrackConfig {
  return {
    artistName: 'CUPSIZE',
    topTitle: 'Какая ты песня "CUPSIZE" по месяцу рождения?',
    introDurationSec: 2.4,
    clipDurationSec: 2.6,
    cardScale: 0.82,
    months: DEFAULT_MONTH_NAMES.map((month, idx) => ({
      month,
      trackId: '',
      audioUrl: '',
      coverUrl: '',
      title: `Трек #${idx + 1}`,
      artist: 'CUPSIZE',
      startSec: 30,
    })),
  }
}

export const DEFAULT_SHAZAM_CONFIG: ShazamPovConfig = {
  trackId: '',
  audioUrl: '',
  coverUrl: '',
  title: 'крещендо',
  artist: 'CUPSIZE',
  explicit: true,
  audioStartSec: 25,
  totalDurationSec: 16.0,
  listeningText: 'Слушаю музыку',
  searchingText: 'Поиск...',
  searchingSubText: 'Подождите',
  subLabel: 'Убедитесь, что устройство слышит песню',
  showSubLabel: true,
  searchingStartSec: 3.0,
  revealTimeSec: 4.0,
  shazamGenreYear: '73 · Hip-Hop/Rap · 2026',
  shazamCtaText: 'Shazam',
  mufflePreset: 'car',
  cardScale: 0.88,
}

export const DEFAULT_DND_CONFIG: DndModeConfig = {
  trackId: '',
  audioUrl: '',
  coverUrl: '',
  title: 'Fever',
  artist: 'CUPSIZE',
  explicit: true,
  audioStartSec: 20,
  totalDurationSec: 16.0,
  dndTitle: 'Не беспокоить',
  dndSubLabel: 'Вкл.',
  dndTriggerSec: 0.8,
  rampStartSec: 1.8,
  rampEndSec: 5.2,
  ccDismissSec: 5.8,
  startVolumePct: 20,
  targetVolumePct: 100,
  targetDimPct: 40,
  cardScale: 0.88,
}

export function getViralTotalDuration(
  mode: ViralModeId,
  monthCfg: MonthTrackConfig,
  shazamCfg: ShazamPovConfig,
  dndCfg: DndModeConfig,
): number {
  if (mode === 'month') {
    const intro = Math.max(0, monthCfg.introDurationSec || 0)
    const clip = Math.max(1.2, monthCfg.clipDurationSec || 2.6)
    return intro + clip * Math.max(1, monthCfg.months.length)
  }
  if (mode === 'shazam') return Math.max(8, shazamCfg.totalDurationSec || 16)
  return Math.max(8, dndCfg.totalDurationSec || 16)
}
