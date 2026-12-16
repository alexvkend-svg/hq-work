from __future__ import annotations

from typing import Any, Dict, List, Literal, Optional
from pydantic import BaseModel, Field


WidgetType = Literal[
    "breathing",
    "heartbeat",
    "notes",
    "altitude",
    "calendar",
    "battery",
    "call",
    "imessage",
    "location",
    "ticket",
    "weather",
    "promo",
]

AspectRatio = Literal["9:16", "16:9"]
TypographyMode = Literal["word", "char"]


class ThemeConfig(BaseModel):
    accent: str = "#38bdf8"
    secondaryAccent: str = "#a855f7"
    backgroundStart: str = "#070912"
    backgroundEnd: str = "#111827"
    statusTime: str = "03:00"
    watermark: str = "@ios.lyrics"
    typographyMode: TypographyMode = "word"
    syncOffsetMs: int = 100
    bpm: int = 120


class TrackMeta(BaseModel):
    id: str
    title: str
    artist: str
    coverUrl: str = ""
    audioUrl: str
    fullAudioUrl: Optional[str] = None
    durationMs: int = 22000
    fullDurationMs: Optional[int] = None
    clipStartMs: int = 0
    clipEndMs: int = 22000
    source: str = "upload"


class LyricWord(BaseModel):
    word: str
    startMs: int
    endMs: int
    lineIndex: int = 0
    highlight: bool = False
    color: Optional[str] = None
    stretch: bool = False


class WidgetEvent(BaseModel):
    id: str = ""
    startMs: int
    endMs: int
    type: WidgetType
    props: Dict[str, Any] = Field(default_factory=dict)


class PushNotification(BaseModel):
    id: str = ""
    startMs: int
    durationMs: int = 3800
    app: str = "Messages"
    title: str = "Новое сообщение"
    body: str = ""


class PromoSlot(BaseModel):
    enabled: bool = True
    startMs: int = 12000
    endMs: int = 18000
    badge: str = "TELEGRAM"
    title: str = "Здесь могла быть ваша реклама"
    subtitle: str = "t.me/your_channel • Подписывайся"
    accent: str = "#38bdf8"


class BackgroundMedia(BaseModel):
    url: str = ""
    type: Literal["none", "video", "image"] = "none"
    opacity: float = 0.85


class TelegramPushConfig(BaseModel):
    enabled: bool = False
    sender: str = "OBHOD PAY"
    message: str = "ChatGPT, Claude и Steam без границ → @obhodpay"
    triggerSec: float = 4.5
    durationSec: float = 3.8
    scalePct: float = 92.0
    avatarUrl: str = ""


class Scenario(BaseModel):
    aspectRatio: AspectRatio = "9:16"
    fps: int = 60
    durationMs: int = 22000
    theme: ThemeConfig = Field(default_factory=ThemeConfig)
    track: TrackMeta
    lyrics: List[LyricWord] = Field(default_factory=list)
    widgets: List[WidgetEvent] = Field(default_factory=list)
    pushes: List[PushNotification] = Field(default_factory=list)
    promoSlot: PromoSlot = Field(default_factory=PromoSlot)
    backgroundMedia: BackgroundMedia = Field(default_factory=BackgroundMedia)
    telegramPush: Optional[TelegramPushConfig] = None


class MonthSlotConfig(BaseModel):
    month: str
    trackId: str = ""
    audioUrl: str = ""
    coverUrl: str = ""
    title: str = "Track Title"
    artist: str = "Artist"
    startSec: float = 0.0


class ViralRenderRequest(BaseModel):
    mode: Literal["month", "shazam", "dnd"]
    fps: int = 60
    crf: int = 16
    preset: str = "slow"
    config: Dict[str, Any] = Field(default_factory=dict)
    telegramPush: Optional[TelegramPushConfig] = None


# --- API Request / Response Models ---

class SearchTrackRequest(BaseModel):
    query: str
    platform: Literal["ytmusic", "soundcloud", "url"] = "ytmusic"
    limit: int = 45


class SearchTrackItem(BaseModel):
    id: str
    title: str
    artist: str
    durationSec: Optional[float] = None
    thumbnail: str = ""
    webpageUrl: str
    platform: str


class DownloadTrackRequest(BaseModel):
    url: str
    title: Optional[str] = None
    artist: Optional[str] = None
    thumbnail: Optional[str] = None


class TrackLoadedResponse(BaseModel):
    trackId: str
    title: str
    artist: str
    coverUrl: str
    fullAudioUrl: str
    durationMs: int
    suggestedDropStartMs: int
    suggestedDropEndMs: int
    energyCurve: List[float] = Field(default_factory=list)
    cached: bool = False


class ProcessClipRequest(BaseModel):
    trackId: str
    startMs: int
    endMs: int
    useDemucs: bool = False
    customLyrics: Optional[str] = None
    language: Optional[str] = None


class DirectScenarioRequest(BaseModel):
    trackId: str
    title: str
    artist: str
    lyrics: List[LyricWord]
    durationMs: int
    provider: Optional[Literal["local", "openai", "gemini"]] = None
    apiKey: Optional[str] = None
    baseUrl: Optional[str] = None
    model: Optional[str] = None
    watermark: Optional[str] = None


class RenderRequest(BaseModel):
    scenario: Scenario
    aspectRatio: AspectRatio = "9:16"
    crf: int = 20
    concurrency: Optional[int] = None


class RenderStatus(BaseModel):
    jobId: str
    status: Literal["queued", "rendering", "done", "error"]
    progress: float = 0.0
    stage: str = ""
    outputUrl: Optional[str] = None
    error: Optional[str] = None
