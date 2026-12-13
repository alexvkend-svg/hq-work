from __future__ import annotations

import array
import json
import math
import subprocess
from typing import List, Tuple

from modules.lyric_studio.config import FFMPEG_BIN
from modules.lyric_studio.services.audio_service import get_track_dir


def _downsample_list(values: List[float], target_len: int = 120) -> List[float]:
    if not values:
        return [0.25] * target_len
    n = len(values)
    out: List[float] = []
    step = n / float(target_len)
    for i in range(target_len):
        s = int(i * step)
        e = max(s + 1, int((i + 1) * step))
        chunk = values[s:e]
        out.append(sum(chunk) / len(chunk) if chunk else 0.0)
    mx = max(out) if out else 1.0
    if mx <= 1e-6:
        mx = 1.0
    return [round(min(1.0, max(0.0, v / mx)), 3) for v in out]


def _analyze_with_ffmpeg_pcm(audio_path: str, target_duration_sec: float = 22.0) -> Tuple[int, int, int, List[float]]:
    """Zero-dependency pure FFmpeg 8kHz mono s16le RMS drop detector."""
    cmd = [
        FFMPEG_BIN,
        "-i",
        audio_path,
        "-ac",
        "1",
        "-ar",
        "8000",
        "-f",
        "s16le",
        "-hide_banner",
        "-loglevel",
        "error",
        "pipe:1",
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    raw = proc.stdout
    if not raw or len(raw) < 1600:
        return 0, int(target_duration_sec * 1000), int(target_duration_sec * 1000), [0.35] * 120

    samples = array.array("h")
    samples.frombytes(raw[: len(raw) - (len(raw) % 2)])
    sr = 8000
    total_sec = len(samples) / float(sr)
    total_ms = max(1000, int(round(total_sec * 1000)))

    # 0.25s frames -> 2000 samples per bucket
    bucket = 2000
    energies: List[float] = []
    for i in range(0, len(samples), bucket):
        seg = samples[i : i + bucket]
        if not seg:
            continue
        rms = math.sqrt(sum(v * v for v in seg) / len(seg))
        energies.append(rms)

    curve = _downsample_list(energies, 120)
    if total_sec <= target_duration_sec + 1.0:
        return 0, total_ms, total_ms, curve

    win_frames = max(4, int(target_duration_sec / 0.25))
    best_i = 0
    best_score = -1.0
    # Prefer chorus/drop after intro (first 15%)
    start_scan = min(len(energies) - win_frames, int(len(energies) * 0.15))
    end_scan = max(start_scan + 1, len(energies) - win_frames)
    for i in range(max(0, start_scan), end_scan):
        score = sum(energies[i : i + win_frames])
        if score > best_score:
            best_score = score
            best_i = i

    drop_start_ms = int(best_i * 250)
    drop_end_ms = min(total_ms, drop_start_ms + int(target_duration_sec * 1000))
    return drop_start_ms, drop_end_ms, total_ms, curve


def analyze_drop(
    track_id: str,
    target_duration_sec: float = 22.0,
) -> Tuple[int, int, int, List[float]]:
    track_dir = get_track_dir(track_id)
    cache_path = track_dir / "drop.json"
    if cache_path.exists():
        cached = json.loads(cache_path.read_text(encoding="utf-8"))
        return (
            int(cached["dropStartMs"]),
            int(cached["dropEndMs"]),
            int(cached["durationMs"]),
            list(cached.get("energyCurve", [])),
        )

    audio_path = track_dir / "full.mp3"
    if not audio_path.exists():
        raise FileNotFoundError(f"Audio not found for {track_id}")

    try:
        import librosa  # type: ignore
        import numpy as np  # type: ignore

        y, sr = librosa.load(str(audio_path), sr=16000, mono=True)
        total_sec = float(len(y)) / float(sr) if sr > 0 else 0.0
        total_ms = max(1000, int(round(total_sec * 1000)))
        hop = 512
        rms = librosa.feature.rms(y=y, hop_length=hop)[0]
        onset = librosa.onset.onset_strength(y=y, sr=sr, hop_length=hop)
        n = min(len(rms), len(onset))
        combined = (rms[:n] / (float(np.max(rms[:n])) + 1e-6)) * 0.65 + (
            onset[:n] / (float(np.max(onset[:n])) + 1e-6)
        ) * 0.35
        curve = _downsample_list(combined.tolist(), 120)
        if total_sec <= target_duration_sec + 1.0:
            drop_start, drop_end = 0, total_ms
        else:
            fps_frames = sr / hop
            win = max(10, int(target_duration_sec * fps_frames))
            csum = np.cumsum(np.insert(combined, 0, 0.0))
            win_sums = csum[win:] - csum[:-win]
            lo = int(len(win_sums) * 0.12)
            best_idx = lo + int(np.argmax(win_sums[lo:])) if len(win_sums) > lo else int(np.argmax(win_sums))
            drop_start = int((best_idx / fps_frames) * 1000)
            drop_end = min(total_ms, drop_start + int(target_duration_sec * 1000))
    except Exception:
        drop_start, drop_end, total_ms, curve = _analyze_with_ffmpeg_pcm(str(audio_path), target_duration_sec)

    result = {
        "dropStartMs": drop_start,
        "dropEndMs": drop_end,
        "durationMs": total_ms,
        "energyCurve": curve,
    }
    cache_path.write_text(json.dumps(result), encoding="utf-8")
    return drop_start, drop_end, total_ms, curve


def compute_bpm_and_beats(clip_path: str) -> Tuple[int, List[int]]:
    """
    Stage 4 Beat Grid Extractor:
    Computes real BPM and strong beat timestamps (in ms relative to clip start 0)
    via librosa.beat.beat_track, falling back to regular 120 BPM grid if unavailable.
    """
    try:
        import librosa  # type: ignore

        y, sr = librosa.load(clip_path, sr=22050, mono=True)
        tempo, beat_frames = librosa.beat.beat_track(y=y, sr=sr)
        if hasattr(tempo, "__len__"):
            tempo_val = float(tempo[0]) if len(tempo) > 0 else 120.0
        else:
            tempo_val = float(tempo)
        bpm = max(60, min(200, int(round(tempo_val)))) if tempo_val > 0 else 120
        beat_times = librosa.frames_to_time(beat_frames, sr=sr)
        beats_ms = [max(0, int(round(float(t) * 1000))) for t in beat_times]
        return bpm, beats_ms
    except Exception:
        return 120, [i * 500 for i in range(0, 48)]
