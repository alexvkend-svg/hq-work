export type ViralModeId = 'month' | 'shazam' | 'dnd'

export interface TelegramPushConfig {
  enabled: boolean
  sender: string
  message: string
  timeLabel: string
  triggerSec: number
  durationSec: number
}

export const TELEGRAM_PUSH_PRESETS = [
  '⚡ Собрано в OBHOD SPACE',
  '✅ Новый дроп уже доступен',
  '🔥 Переходи в наш Telegram',
  '💎 Подписки и нейросети в @obhodpay',
] as const

export const DEFAULT_TELEGRAM_PUSH: TelegramPushConfig = {
  enabled: true,
  sender: 'OBHOD SPACE',
  message: '⚡ Собрано в OBHOD SPACE',
  timeLabel: 'сейчас',
  triggerSec: 4.5,
  durationSec: 3.8,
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
  topTitle: string
  introSec: number
  clipDurationSec: number
  statusTime: string
  months: MonthSlotConfig[]
}

export type MufflePreset = 'light' | 'car' | 'heavy'

export interface ShazamPovConfig {
  trackId: string
  audioUrl: string
  coverUrl: string
  title: string
  artist: string
  startSec: number
  totalDurationSec: number
  revealTimeSec: number
  listeningText: string
  subLabel: string
  showSubLabel: boolean
  mufflePreset: MufflePreset
  statusTime: string
}

export interface DndModeConfig {
  trackId: string
  audioUrl: string
  coverUrl: string
  title: string
  artist: string
  startSec: number
  totalDurationSec: number
  dndTitle: string
  dndSubLabel: string
  statusTime: string
  dndTriggerSec: number
  rampStartSec: number
  rampEndSec: number
  startVolumePct: number
  targetVolumePct: number
  targetDimPct: number
}

export const RU_MONTHS_12 = [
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

const DEMO_TRACK_TITLES = [
  'Ночной пульс',
  'Холодный неон',
  'Тишина 3:00',
  'Сквозь дождь',
  'Зеркала',
  'На скорости',
  'Белый шум',
  'Сигнал',
  'Северный ветер',
  'Пустой проспект',
  'Километры',
  'До рассвета',
]

export function buildDefaultMonthConfig(): MonthTrackConfig {
  return {
    topTitle: 'Какая ты песня по месяцу рождения?',
    introSec: 0,
    clipDurationSec: 1.6,
    statusTime: '03:17',
    months: RU_MONTHS_12.map((month, idx) => ({
      month,
      trackId: '',
      audioUrl: '',
      coverUrl: '',
      title: DEMO_TRACK_TITLES[idx] || `Трек #${idx + 1}`,
      artist: 'OBHOD Sound',
      startSec: 30,
    })),
  }
}

export const DEFAULT_SHAZAM_CONFIG: ShazamPovConfig = {
  trackId: '',
  audioUrl: '',
  coverUrl: '',
  title: 'Ночной пульс',
  artist: 'OBHOD Sound',
  startSec: 25,
  totalDurationSec: 15,
  revealTimeSec: 2.8,
  listeningText: 'Слушаю...',
  subLabel: 'Убедитесь, что устройство слышит песню',
  showSubLabel: true,
  mufflePreset: 'car',
  statusTime: '03:17',
}

export const DEFAULT_DND_CONFIG: DndModeConfig = {
  trackId: '',
  audioUrl: '',
  coverUrl: '',
  title: 'Тишина 3:00',
  artist: 'OBHOD Sound',
  startSec: 20,
  totalDurationSec: 16,
  dndTitle: 'Не беспокоить',
  dndSubLabel: 'Вкл.',
  statusTime: '03:00',
  dndTriggerSec: 1.2,
  rampStartSec: 1.8,
  rampEndSec: 4.8,
  startVolumePct: 30,
  targetVolumePct: 100,
  targetDimPct: 45,
}

export function getViralTotalDuration(
  mode: ViralModeId,
  monthCfg: MonthTrackConfig,
  shazamCfg: ShazamPovConfig,
  dndCfg: DndModeConfig,
): number {
  if (mode === 'month') {
    const intro = Math.max(0, monthCfg.introSec || 0)
    const clip = Math.max(0.6, monthCfg.clipDurationSec || 1.6)
    const count = Math.max(1, monthCfg.months.length)
    return Number((intro + count * clip).toFixed(2))
  }
  if (mode === 'shazam') return Math.max(4, shazamCfg.totalDurationSec || 15)
  return Math.max(4, dndCfg.totalDurationSec || 16)
}
