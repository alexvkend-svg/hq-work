export type ViralModeId = 'month' | 'shazam' | 'dnd'

export type MufflePreset = 'light' | 'car' | 'heavy'

export interface TelegramPushConfig {
  enabled: boolean
  sender: string
  message: string
  timeLabel: string
  triggerSec: number
  durationSec: number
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
  clockTime: string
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
  revealTimeSec: number // Total listening+searching time before Shazam Match Sheet + Clean Audio drops (default 4.0s)
  searchingStartSec: number // Time when "Слушаю музыку" -> "Поиск..." (default 3.0s)
  yandexSwitchSec: number // Time when Shazam Match Sheet morphs into Yandex Music Player (default 6.8s)
  listeningText: string
  searchingText: string
  searchingSubText: string
  subLabel: string
  showSubLabel: boolean
  shazamGenreYear: string
  shazamCtaText: string
  vibeSubtitle: string
  vibeMood: string
  mufflePreset: MufflePreset
  clockTime: string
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
  airplaneMode: boolean
  vibeSubtitle: string
  vibeMood: string
  clockTime: string
  dndTriggerSec: number // Focus pill activates (default 0.8s)
  rampStartSec: number // Brightness down + Volume up start (default 1.8s)
  rampEndSec: number // Brightness down + Volume up end (default 5.2s)
  ccDismissSec: number // iOS 18 Control Center glides away revealing Yandex Music (default 5.8s)
  startVolumePct: number // default 20%
  targetVolumePct: number // default 100%
  targetDimPct: number // default 40%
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
  sender: 'OBHOD SPACE',
  message: '⚡ Собрано в OBHOD SPACE',
  timeLabel: 'сейчас',
  triggerSec: 4.5,
  durationSec: 3.8,
}

export const TELEGRAM_PUSH_PRESETS = [
  '⚡ Собрано в OBHOD SPACE',
  '✅ Новый дроп уже доступен',
  '🔥 Переходи в наш Telegram',
] as const

export function buildDefaultMonthConfig(): MonthTrackConfig {
  return {
    artistName: 'CUPSIZE',
    topTitle: 'Какая ты песня "CUPSIZE" по месяцу рождения?',
    introDurationSec: 2.4,
    clipDurationSec: 2.6,
    clockTime: '20:56',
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
  yandexSwitchSec: 6.8,
  shazamGenreYear: '73 · Hip-Hop/Rap · 2026',
  shazamCtaText: 'Слушать целиком',
  vibeSubtitle: 'Моя волна',
  vibeMood: 'Энергичное',
  mufflePreset: 'car',
  clockTime: '20:54',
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
  airplaneMode: true,
  vibeSubtitle: 'Моя волна',
  vibeMood: 'Энергичное',
  clockTime: '20:58',
  dndTriggerSec: 0.8,
  rampStartSec: 1.8,
  rampEndSec: 5.2,
  ccDismissSec: 5.8,
  startVolumePct: 20,
  targetVolumePct: 100,
  targetDimPct: 40,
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
