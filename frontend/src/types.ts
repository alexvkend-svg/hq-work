export type Tier = 'trial' | 'pro' | 'team' | 'free' | 'banned' | 'revoked'

export type AIModelPreset = 'gemini' | 'gpt4o' | 'deepseek' | 'claude'

export type NodeKind =
  | 'root'
  | 'branch'
  | 'radar'
  | 'warmer'
  | 'lyric'
  | 'lyric-workspace'
  | 'music-mix'
  | 'weekly-branch'
  | 'settings-branch'
  | 'ai'
  | 'ai-local'
  | 'markets'
  | 'gifts'
  | 'media'
  | 'vault'
  | 'launcher'
  | 'focus'
  | 'uptime'
  | 'browser'
  | 'project'
  | 'note'

export interface ChecklistItem {
  id: string
  text: string
  done: boolean
}

export interface AIMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
}

export interface LauncherItem {
  id: string
  label: string
  target: string
}

export interface WorkspaceEdge {
  id: string
  source: string
  target: string
}

export interface WorkspaceNode {
  id: string
  parentId: string | null
  kind: NodeKind
  title: string
  subtitle?: string
  x: number
  y: number
  homeX?: number
  homeY?: number
  width?: number
  height?: number
  expanded: boolean
  collapsedChildren?: boolean
  content?: string
  checklist?: ChecklistItem[]
  aiMessages?: AIMessage[]
  aiModelPreset?: AIModelPreset
  linkedOrder?: RadarOrder | null
  launcherItems?: LauncherItem[]
  browserUrl?: string
  countryFilter?: string
  uptimeUrls?: string[]
}

export interface UserProfile {
  id: string
  email: string
  tg_username?: string
  full_name: string
  license_key: string
  tier: Tier
  role?: 'op' | 'user'
  is_operator?: boolean
  is_banned?: boolean
  ban_reason?: string
  online?: boolean
  session_token?: string
  onboarding_done: boolean
  workspace: {
    nodes?: WorkspaceNode[]
    edges?: WorkspaceEdge[]
    enabledModules?: string[]
  }
}

export interface WeeklyReview {
  period: string
  work_hours: number
  wasted_hours: number
  afk_hours: number
  neutral_hours: number
  focus_score: number
  prev_week_delta: number
  peak_hours: string
  verdict: string
  daily_breakdown: { day: string; work_hours: number; wasted_hours: number }[]
  top_apps: { process: string; category: string; seconds: number; minutes: number }[]
  weak_spots: string[]
  recommendations: string[]
  should_prompt: boolean
  generated_at: string
}

export interface RadarOrder {
  id: string
  source: string
  country: string
  title: string
  budget: string
  budget_num: number
  url: string
  niche: string
  description: string
  published_at: string
}

export interface RadarSourceStatus {
  source: string
  status: 'ok' | 'error'
  count: number
  error?: string
}

export interface WarmerConfig {
  tiktok_target: string
  cdp_port: number
  min_like_interval: number
  max_like_interval: number
  enable_reposts: boolean
  enable_shares: boolean
  friend_whitelist: string[]
  like_chance?: number
  favorite_chance?: number
  repost_chance?: number
  share_chance?: number
  skip_ads?: boolean
}

export interface WarmerState {
  running: boolean
  cdp_connected: boolean
  connection_mode?: string
  status_label?: string
  config: WarmerConfig
  stats: {
    videos_watched: number
    likes_sent: number
    double_likes: number
    reposts_sent: number
    shares_friends: number
    favorites_saved: number
    ads_skipped?: number
  }
  logs: { ts: string; level: string; msg: string }[]
}

export interface AIConfig {
  provider: 'free' | 'openrouter' | 'gemini' | 'openai' | 'ollama'
  api_key: string
  model: string
  ollama_url: string
}

export interface MarketRates {
  live: boolean
  updated_at: number
  fiat: Record<string, number>
  crypto: Record<string, { price: number; change24h: number }>
}

export interface MediaProgress {
  job_id?: string
  status: 'idle' | 'downloading' | 'done' | 'error'
  percent: number
  speed: string
  downloaded_mb?: number
  total_mb?: number
  filename: string
  error: string
  output_dir: string
}

export interface VaultItem {
  id: string
  text: string
  pinned: number
  label: string
  created_at: number
}

export interface UptimeResult {
  url: string
  up: boolean
  status_code: number
  latency_ms: number
}
