import { DEFAULT_TELEGRAM_PUSH, TelegramPushConfig } from '../viral/viralTypes';

export type WidgetType =
  | 'breathing'
  | 'heartbeat'
  | 'notes'
  | 'altitude'
  | 'calendar'
  | 'battery'
  | 'call'
  | 'imessage'
  | 'location'
  | 'ticket'
  | 'weather'
  | 'promo';

export const ALL_WIDGET_TYPES: { type: WidgetType; label: string; defaultProps: Record<string, unknown> }[] = [
  { type: 'breathing', label: 'Дыхание (Вдох/Выдох)', defaultProps: { phaseLabel: 'Вдох / Выдох', bpm: 6, subtitle: 'Осознанное дыхание' } },
  { type: 'heartbeat', label: 'Пульс / ЭКГ (BPM)', defaultProps: { bpm: 126, peakBpm: 152, label: 'Пульс сейчас' } },
  { type: 'notes', label: 'Заметки (Черновики)', defaultProps: { count: 47, title: 'Заметки • 03:14', snippet: 'не отправлять это сообщение...' } },
  { type: 'altitude', label: 'Высота / Падение', defaultProps: { startMeters: 420, endMeters: 12, trend: 'down', label: 'Высота' } },
  { type: 'calendar', label: 'Календарь (0 встреч)', defaultProps: { day: '13', month: 'ДЕК', events: '0 встреч', counter: '365 дней' } },
  { type: 'battery', label: 'Заряд батареи (1%)', defaultProps: { startLevel: 14, endLevel: 1, label: 'Низкий заряд' } },
  { type: 'call', label: 'Входящий / Пропущенный звонок', defaultProps: { caller: 'Неизвестный', status: 'missed', subtitle: 'Пропущенный • 03:00' } },
  { type: 'imessage', label: 'iMessage (печатает...)', defaultProps: { sender: 'Она', preview: 'я всё ещё не сплю...', typing: true } },
  { type: 'location', label: 'Геолокация / Мини-карта', defaultProps: { place: 'Ночной проспект • 3.2 км', coords: '55.7558° N, 37.6173° E' } },
  { type: 'ticket', label: 'Билет в один конец', defaultProps: { from: 'MOW', to: 'NOWHERE', gate: 'G07', seat: '14A' } },
  { type: 'weather', label: 'Погода (снег/дождь)', defaultProps: { condition: 'rain', temp: '-4°', city: 'Ночной город' } },
  { type: 'promo', label: 'Промо-карточка', defaultProps: { badge: 'TELEGRAM', title: 'Подпишись на канал', subtitle: 't.me/your_channel' } },
];

export type AspectRatio = '9:16' | '16:9';
export type TypographyMode = 'word' | 'char';

export interface ThemeConfig {
  accent: string;
  secondaryAccent: string;
  backgroundStart: string;
  backgroundEnd: string;
  statusTime: string;
  watermark: string;
  typographyMode: TypographyMode;
  syncOffsetMs?: number;
  bpm?: number;
}

export interface TrackMeta {
  id: string;
  title: string;
  artist: string;
  coverUrl: string;
  audioUrl: string;
  fullAudioUrl?: string;
  durationMs: number;
  fullDurationMs?: number;
  clipStartMs: number;
  clipEndMs: number;
  source?: string;
}

export interface LyricWord {
  word: string;
  startMs: number;
  endMs: number;
  lineIndex: number;
  highlight?: boolean;
  color?: string | null;
  stretch?: boolean;
}

export interface WidgetEvent {
  id: string;
  startMs: number;
  endMs: number;
  type: WidgetType;
  props: Record<string, unknown>;
}

export interface PushNotification {
  id: string;
  startMs: number;
  durationMs: number;
  app: string;
  title: string;
  body: string;
}

export interface PromoSlot {
  enabled: boolean;
  startMs: number;
  endMs: number;
  badge: string;
  title: string;
  subtitle: string;
  accent: string;
}

export interface BackgroundMedia {
  url: string;
  type: 'none' | 'video' | 'image';
  opacity: number;
}

export type Scenario = {
  aspectRatio: AspectRatio;
  fps: number;
  durationMs: number;
  theme: ThemeConfig;
  track: TrackMeta;
  lyrics: LyricWord[];
  widgets: WidgetEvent[];
  pushes: PushNotification[];
  promoSlot: PromoSlot;
  backgroundMedia: BackgroundMedia;
  telegramPush?: TelegramPushConfig;
};

export const DEMO_SCENARIO: Scenario = {
  aspectRatio: '9:16',
  fps: 60,
  durationMs: 18000,
  theme: {
    accent: '#38bdf8',
    secondaryAccent: '#a855f7',
    backgroundStart: '#060914',
    backgroundEnd: '#10182b',
    statusTime: '03:00',
    watermark: '@ios.lyrics',
    typographyMode: 'word',
    syncOffsetMs: 80,
    bpm: 122,
  },
  track: {
    id: 'demo',
    title: 'Ночной пульс (Demo)',
    artist: 'iOS Lyric Studio',
    coverUrl: '',
    audioUrl: '',
    durationMs: 18000,
    fullDurationMs: 220000,
    clipStartMs: 65000,
    clipEndMs: 83000,
    source: 'demo',
  },
  lyrics: [
    { word: 'Не', startMs: 300, endMs: 650, lineIndex: 0, highlight: false },
    { word: 'хватает', startMs: 680, endMs: 1300, lineIndex: 0, highlight: false },
    { word: 'воздуха', startMs: 1350, endMs: 2800, lineIndex: 0, highlight: true, color: '#38bdf8', stretch: true },
    { word: 'в', startMs: 2850, endMs: 3100, lineIndex: 0, highlight: false },
    { word: 'три', startMs: 3150, endMs: 3500, lineIndex: 0, highlight: false },
    { word: 'ночи', startMs: 3550, endMs: 4200, lineIndex: 0, highlight: true, color: '#a855f7' },

    { word: 'Сердце', startMs: 4500, endMs: 5200, lineIndex: 1, highlight: true, color: '#fb7185' },
    { word: 'бьётся', startMs: 5250, endMs: 5900, lineIndex: 1, highlight: false },
    { word: 'чаще,', startMs: 5950, endMs: 6600, lineIndex: 1, highlight: false },
    { word: 'заряд', startMs: 6700, endMs: 7300, lineIndex: 1, highlight: false },
    { word: 'на', startMs: 7350, endMs: 7600, lineIndex: 1, highlight: false },
    { word: 'нуле', startMs: 7650, endMs: 9000, lineIndex: 1, highlight: true, color: '#ef4444', stretch: true },

    { word: 'Ты', startMs: 9300, endMs: 9650, lineIndex: 2, highlight: false },
    { word: 'снова', startMs: 9700, endMs: 10300, lineIndex: 2, highlight: false },
    { word: 'печатаешь', startMs: 10350, endMs: 11300, lineIndex: 2, highlight: true, color: '#38bdf8' },
    { word: 'в', startMs: 11350, endMs: 11600, lineIndex: 2, highlight: false },
    { word: 'пустоту', startMs: 11650, endMs: 13200, lineIndex: 2, highlight: true, color: '#a855f7', stretch: true },

    { word: 'Билет', startMs: 13600, endMs: 14250, lineIndex: 3, highlight: true, color: '#38bdf8' },
    { word: 'в', startMs: 14300, endMs: 14550, lineIndex: 3, highlight: false },
    { word: 'один', startMs: 14600, endMs: 15200, lineIndex: 3, highlight: false },
    { word: 'конец', startMs: 15250, endMs: 16100, lineIndex: 3, highlight: true, color: '#fb7185' },
    { word: 'под', startMs: 16150, endMs: 16500, lineIndex: 3, highlight: false },
    { word: 'дождём', startMs: 16550, endMs: 17700, lineIndex: 3, highlight: true, color: '#38bdf8' },
  ],
  widgets: [
    { id: 'w_0', startMs: 0, endMs: 4400, type: 'breathing', props: { phaseLabel: 'Вдох / Выдох', bpm: 6, subtitle: '03:00 • Тишина' } },
    { id: 'w_1', startMs: 4400, endMs: 7200, type: 'heartbeat', props: { bpm: 124, peakBpm: 156, label: 'Пульс сейчас' } },
    { id: 'w_2', startMs: 7200, endMs: 9300, type: 'battery', props: { startLevel: 12, endLevel: 1, label: 'Энергосбережение' } },
    { id: 'w_3', startMs: 9300, endMs: 13400, type: 'imessage', props: { sender: 'Она', preview: 'я всё ещё не сплю...', typing: true } },
    { id: 'w_4', startMs: 13400, endMs: 18000, type: 'ticket', props: { from: 'MOW', to: 'NOWHERE', gate: 'G07', seat: '14A' } },
  ],
  pushes: [
    { id: 'p_0', startMs: 2000, durationMs: 3600, app: 'Сообщения', title: 'Она', body: 'Ты ещё не спишь? Нам нужно поговорить...' },
    { id: 'p_1', startMs: 9600, durationMs: 3600, app: 'Телефон', title: 'Пропущенный вызов', body: 'Неизвестный (2) • 03:00' },
  ],
  promoSlot: {
    enabled: true,
    startMs: 10500,
    endMs: 15500,
    badge: 'TELEGRAM',
    title: 'Здесь могла быть ваша реклама',
    subtitle: 't.me/your_channel • Подписывайся',
    accent: '#38bdf8',
  },
  backgroundMedia: {
    url: '',
    type: 'none',
    opacity: 0.85,
  },
  telegramPush: { ...DEFAULT_TELEGRAM_PUSH },
};
