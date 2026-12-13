from __future__ import annotations

import gc
import hashlib
import json
import math
import re
import shutil
import subprocess
import wave
from pathlib import Path
from typing import Any, Callable, Dict, List, Optional, Tuple

from modules.lyric_studio.config import FFMPEG_BIN, WHISPER_COMPUTE_TYPE, WHISPER_DEVICE, WHISPER_MODEL
from modules.lyric_studio.schemas import LyricWord
from modules.lyric_studio.services.audio_service import get_track_dir
from modules.lyric_studio.services.lyrics_service import sanitize_lyrics

WHISPER_HALLUCINATION_PATTERNS = [
    r"подписыва\w*.*лайк",
    r"ставим\s+лайк",
    r"ставьте\s+лайк",
    r"комментиру\w*",
    r"репост\w*",
    r"субтитр\w*\s+(?:сделал|подогнал|создал|добавил)",
    r"редактор\s+субтитр",
    r"продолжение\s+следует",
    r"спасибо\s+за\s+просмотр",
    r"dima\s*torzok",
    r"amara\.org",
    r"thank\s+you\s+for\s+watching",
    r"please\s+subscribe",
]


def _is_hallucination_text(text: str) -> bool:
    low = (text or "").strip().lower()
    if not low:
        return True
    for pat in WHISPER_HALLUCINATION_PATTERNS:
        if re.search(pat, low, re.IGNORECASE):
            return True
    return False


def _filter_hallucination_words(words: List[LyricWord], clip_dur_ms: int) -> List[LyricWord]:
    """Drop Whisper hallucination lines and clamp timestamps strictly relative to [0, clip_dur_ms]."""
    by_line: Dict[int, List[LyricWord]] = {}
    for w in words:
        by_line.setdefault(w.lineIndex, []).append(w)

    cleaned: List[LyricWord] = []
    new_line_idx = 0
    for old_idx in sorted(by_line.keys()):
        line_words = by_line[old_idx]
        joined = " ".join(w.word for w in line_words)
        if _is_hallucination_text(joined):
            continue
        for w in line_words:
            s = max(0, min(clip_dur_ms - 100, int(w.startMs)))
            e = max(s + 100, min(clip_dur_ms, int(w.endMs)))
            cleaned.append(
                LyricWord(
                    word=w.word,
                    startMs=s,
                    endMs=e,
                    lineIndex=new_line_idx,
                    highlight=w.highlight,
                    color=w.color,
                    stretch=w.stretch,
                )
            )
        new_line_idx += 1
    return cleaned


def _preprocess_vocals_ffmpeg(src_audio: Path, out_wav: Path) -> Path:
    """
    Stage 2 Vocal Isolation via FFmpeg:
    center-channel mono + highpass 180Hz (cut 808/kick) + lowpass 4000Hz + afftdn denoiser + loudnorm.
    """
    cmd = [
        FFMPEG_BIN,
        "-y",
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        str(src_audio),
        "-af",
        "pan=mono|c0=0.5*c0+0.5*c1,highpass=f=180,lowpass=f=4000,afftdn,loudnorm",
        "-ar",
        "16000",
        "-ac",
        "1",
        str(out_wav),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode == 0 and out_wav.exists() and out_wav.stat().st_size > 1000:
        return out_wav
    return src_audio


def _snap_words_to_vocal_onsets(
    words: List[LyricWord],
    vocal_wav: Path,
    clip_dur_ms: int,
) -> List[LyricWord]:
    """
    Stage 3 Pass 2 — RMS Onset Snapping (10ms resolution):
    If a word's startMs lands in silence before vocal energy begins,
    snap startMs to the actual vocal onset minus 40ms for crisp visual sync.
    """
    if not words or not vocal_wav.exists() or vocal_wav.suffix.lower() != ".wav":
        return words
    try:
        import numpy as np  # type: ignore

        with wave.open(str(vocal_wav), "rb") as wf:
            sr = wf.getframerate()
            n_ch = wf.getnchannels()
            raw = wf.readframes(wf.getnframes())
        if not raw or sr <= 0:
            return words
        pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32)
        if n_ch > 1:
            pcm = pcm.reshape(-1, n_ch).mean(axis=1)

        hop = max(1, int(sr * 0.01))  # 10ms frames
        n_frames = len(pcm) // hop
        if n_frames < 5:
            return words
        frames = pcm[: n_frames * hop].reshape(n_frames, hop)
        rms = np.sqrt(np.mean(frames * frames, axis=1))
        noise_floor = float(np.percentile(rms, 20))
        peak_ref = float(np.percentile(rms, 85))
        thresh = max(noise_floor * 1.8, peak_ref * 0.22, 120.0)

        snapped: List[LyricWord] = []
        for w in words:
            s_idx = max(0, min(n_frames - 1, int(w.startMs // 10)))
            max_scan_ms = min(w.endMs - 80, w.startMs + 420)
            e_idx = max(s_idx, min(n_frames - 1, int(max_scan_ms // 10)))
            new_start = w.startMs
            if rms[s_idx] < thresh and e_idx > s_idx:
                for idx in range(s_idx, e_idx + 1):
                    if rms[idx] >= thresh:
                        new_start = max(0, min(w.endMs - 80, idx * 10 - 40))
                        break
            snapped.append(
                LyricWord(
                    word=w.word,
                    startMs=new_start,
                    endMs=max(new_start + 80, min(clip_dur_ms, w.endMs)),
                    lineIndex=w.lineIndex,
                    highlight=w.highlight,
                    color=w.color,
                    stretch=w.stretch,
                )
            )
        return snapped
    except Exception:
        return words


def _extract_lrc_lines_for_clip(
    synced_lines: List[Dict[str, Any]],
    start_ms: int,
    end_ms: int,
) -> List[Dict[str, Any]]:
    clip_lines: List[Dict[str, Any]] = []
    clip_dur = max(1000, end_ms - start_ms)
    for ln in synced_lines:
        s = int(ln["startMs"])
        e = int(ln["endMs"])
        if e < start_ms + 150 or s > end_ms - 150:
            continue
        rel_s = max(0, s - start_ms)
        rel_e = min(clip_dur, e - start_ms)
        if rel_e - rel_s >= 200:
            clip_lines.append({"startMs": rel_s, "endMs": rel_e, "text": ln["text"]})
    return clip_lines


def _interpolate_words_from_lines(lines: List[Dict[str, Any]]) -> List[LyricWord]:
    words_out: List[LyricWord] = []
    for line_idx, ln in enumerate(lines):
        tokens = [t for t in re.split(r"\s+", ln["text"].strip()) if t]
        if not tokens:
            continue
        l_start = int(ln["startMs"])
        l_end = max(l_start + 300, int(ln["endMs"]))
        total_span = l_end - l_start
        weights = [max(2, len(re.sub(r"[^\wА-Яа-яЁё]", "", t))) for t in tokens]
        w_sum = float(sum(weights)) or 1.0

        cursor = float(l_start)
        for tok, w in zip(tokens, weights):
            dur = total_span * (w / w_sum)
            w_start = int(round(cursor))
            w_end = int(round(cursor + dur))
            cursor += dur
            words_out.append(
                LyricWord(
                    word=tok,
                    startMs=w_start,
                    endMs=max(w_start + 120, w_end),
                    lineIndex=line_idx,
                    stretch=(w_end - w_start) > 1200,
                )
            )
    return words_out


def _maybe_separate_vocals_demucs(clip_path: Path, track_dir: Path) -> Tuple[Path, bool]:
    demucs_bin = shutil.which("demucs")
    if not demucs_bin:
        return clip_path, False

    out_dir = track_dir / "demucs_out"
    out_dir.mkdir(parents=True, exist_ok=True)
    cached_vocals = track_dir / f"{clip_path.stem}_vocals.wav"
    if cached_vocals.exists():
        return cached_vocals, True

    try:
        proc = subprocess.run(
            [
                demucs_bin,
                "--two-stems=vocals",
                "-n",
                "htdemucs",
                "-d",
                "cpu",
                "-o",
                str(out_dir),
                str(clip_path),
            ],
            capture_output=True,
            text=True,
            timeout=300,
        )
        if proc.returncode == 0:
            for wav in out_dir.rglob("vocals.wav"):
                shutil.copy2(wav, cached_vocals)
                shutil.rmtree(out_dir, ignore_errors=True)
                return cached_vocals, True
    except Exception:
        pass
    shutil.rmtree(out_dir, ignore_errors=True)
    return clip_path, False


def _detect_language(text: str, explicit_lang: Optional[str]) -> str:
    if explicit_lang:
        return explicit_lang
    if re.search(r"[а-яА-ЯёЁ]", text or ""):
        return "ru"
    return "en"


def _segments_to_lyric_words(result: Any) -> List[LyricWord]:
    words_out: List[LyricWord] = []
    line_idx = 0
    words_in_line = 0
    prev_end_ms = 0

    segments = getattr(result, "segments", None) or []
    for seg in segments:
        seg_words = getattr(seg, "words", None) or []
        if not seg_words:
            seg_text = (getattr(seg, "text", "") or "").strip()
            if seg_text:
                s_ms = max(0, int(round(float(getattr(seg, "start", 0.0)) * 1000)))
                e_ms = max(s_ms + 300, int(round(float(getattr(seg, "end", 0.0)) * 1000)))
                interp = _interpolate_words_from_lines([{"startMs": s_ms, "endMs": e_ms, "text": seg_text}])
                for w in interp:
                    w.lineIndex = line_idx
                    words_out.append(w)
                line_idx += 1
                words_in_line = 0
                prev_end_ms = e_ms
            continue

        for w in seg_words:
            tok = (getattr(w, "word", "") or "").strip()
            if not tok:
                continue
            s_ms = max(0, int(round(float(getattr(w, "start", 0.0)) * 1000)))
            e_ms = max(s_ms + 100, int(round(float(getattr(w, "end", 0.0)) * 1000)))

            if words_in_line >= 6 or (words_in_line >= 2 and s_ms - prev_end_ms > 600):
                line_idx += 1
                words_in_line = 0

            words_out.append(
                LyricWord(
                    word=tok,
                    startMs=s_ms,
                    endMs=e_ms,
                    lineIndex=line_idx,
                    stretch=(e_ms - s_ms) > 1200,
                )
            )
            words_in_line += 1
            prev_end_ms = e_ms

        if words_in_line > 0:
            line_idx += 1
            words_in_line = 0

    return words_out


def _run_stable_ts_alignment(
    vocal_audio: Path,
    lyrics_text: str,
    language: Optional[str] = None,
) -> Tuple[List[LyricWord], str]:
    """
    Lyric Sync Engine 2.0 via stable-ts (stable_whisper):
    - Forced Alignment (`model.align`) when real lyrics exist (LRCLIB or user input).
    - Regrouped VAD transcription (`model.transcribe`) when no lyrics text is available.
    """
    import stable_whisper  # type: ignore

    model = None
    try:
        model_name = "base" if WHISPER_MODEL not in ("tiny", "base", "small", "medium") else WHISPER_MODEL
        model = stable_whisper.load_model(model_name, device=WHISPER_DEVICE or "cpu")
        clean_text = (lyrics_text or "").strip()
        lang = _detect_language(clean_text, language)

        if clean_text:
            result = model.align(str(vocal_audio), clean_text, language=lang)
            words = _segments_to_lyric_words(result)
            return words, "stable-ts-align"

        result = model.transcribe(
            str(vocal_audio),
            regroup=True,
            word_timestamps=True,
            vad=True,
        )
        words = _segments_to_lyric_words(result)
        return words, "stable-ts-transcribe"
    finally:
        if model is not None:
            del model
        gc.collect()


def _run_faster_whisper_word_alignment(
    audio_path: Path,
    initial_prompt: str = "",
    language: Optional[str] = None,
) -> List[LyricWord]:
    from faster_whisper import WhisperModel

    model = None
    words_out: List[LyricWord] = []
    try:
        model = WhisperModel(
            WHISPER_MODEL,
            device=WHISPER_DEVICE,
            compute_type=WHISPER_COMPUTE_TYPE,
            cpu_threads=0,
        )
        segments, _info = model.transcribe(
            str(audio_path),
            language=language or None,
            word_timestamps=True,
            vad_filter=True,
            vad_parameters={"min_silence_duration_ms": 350},
            initial_prompt=initial_prompt[:500] if initial_prompt else None,
            beam_size=2,
        )

        line_idx = 0
        words_in_line = 0
        prev_end_ms = 0

        for seg in segments:
            seg_words = getattr(seg, "words", None) or []
            if not seg_words and seg.text.strip():
                s_ms = int(round(seg.start * 1000))
                e_ms = max(s_ms + 300, int(round(seg.end * 1000)))
                interp = _interpolate_words_from_lines([{"startMs": s_ms, "endMs": e_ms, "text": seg.text.strip()}])
                for w in interp:
                    w.lineIndex = line_idx
                    words_out.append(w)
                line_idx += 1
                words_in_line = 0
                prev_end_ms = e_ms
                continue

            for w in seg_words:
                tok = (w.word or "").strip()
                if not tok:
                    continue
                s_ms = max(0, int(round(w.start * 1000)))
                e_ms = max(s_ms + 100, int(round(w.end * 1000)))

                if words_in_line >= 6 or (words_in_line >= 2 and s_ms - prev_end_ms > 600):
                    line_idx += 1
                    words_in_line = 0

                words_out.append(
                    LyricWord(
                        word=tok,
                        startMs=s_ms,
                        endMs=e_ms,
                        lineIndex=line_idx,
                        stretch=(e_ms - s_ms) > 1200,
                    )
                )
                words_in_line += 1
                prev_end_ms = e_ms

            if words_in_line > 0:
                line_idx += 1
                words_in_line = 0
    finally:
        if model is not None:
            del model
        gc.collect()

    return words_out


def align_clip_lyrics(
    track_id: str,
    clip_path: Path,
    start_ms: int,
    end_ms: int,
    lyrics_data: Dict[str, Any],
    use_demucs: bool = False,
    custom_lyrics: Optional[str] = None,
    language: Optional[str] = None,
    progress_cb: Optional[Callable[[int, str, int], None]] = None,
) -> Tuple[List[LyricWord], str, bool]:
    """
    Lyric Sync Engine 3.0 (Deep Multi-Stage Pipeline):
    1) Sanitize lyrics text (clean Genius/web headers & tags).
    2) Isolate clean vocals (Demucs if available/enabled, else multi-stage FFmpeg bandpass + afftdn + loudnorm).
    3) Two-pass alignment: stable-ts Forced Alignment / VAD + 10ms RMS Onset Snapping (-40ms visual lead).
    """
    track_dir = get_track_dir(track_id)
    clean_custom = sanitize_lyrics(custom_lyrics or "")
    custom_hash = hashlib.sha256(clean_custom.encode("utf-8")).hexdigest()[:8]
    cache_key = f"align_v3_{start_ms}_{end_ms}_{int(use_demucs)}_{language or 'auto'}_{custom_hash}.json"
    cache_path = track_dir / cache_key

    if cache_path.exists():
        cached = json.loads(cache_path.read_text(encoding="utf-8"))
        words = [LyricWord(**w) for w in cached["words"]]
        return words, cached.get("method", "cache"), bool(cached.get("demucsUsed", False))

    if progress_cb:
        progress_cb(2, "2/4 Изоляция вокала от бита...", 38)

    target_audio = clip_path
    demucs_used = False
    if use_demucs or shutil.which("demucs") is not None:
        target_audio, demucs_used = _maybe_separate_vocals_demucs(clip_path, track_dir)

    vocal_wav_temp = track_dir / f"vocal_tmp_{start_ms}_{end_ms}.wav"
    vocal_audio = _preprocess_vocals_ffmpeg(target_audio, vocal_wav_temp)

    if progress_cb:
        progress_cb(3, "3/4 Точная подгонка слов по голосу...", 68)

    synced_lines = lyrics_data.get("syncedLines") or []
    clip_lrc_lines = _extract_lrc_lines_for_clip(synced_lines, start_ms, end_ms)

    align_lyrics_text = clean_custom.strip()
    if not align_lyrics_text and clip_lrc_lines:
        align_lyrics_text = "\n".join(sanitize_lyrics(ln["text"]) for ln in clip_lrc_lines if sanitize_lyrics(ln["text"]))
    elif not align_lyrics_text:
        align_lyrics_text = sanitize_lyrics(lyrics_data.get("plainText") or "").strip()

    clip_dur = max(3000, end_ms - start_ms)
    words: List[LyricWord] = []
    method = "stable-ts"

    try:
        try:
            words, method = _run_stable_ts_alignment(
                vocal_audio,
                lyrics_text=align_lyrics_text,
                language=language,
            )
        except Exception:
            words = []

        if not words:
            try:
                words = _run_faster_whisper_word_alignment(
                    vocal_audio,
                    initial_prompt=align_lyrics_text,
                    language=language,
                )
                method = "faster-whisper"
            except Exception:
                words = []

        words = _filter_hallucination_words(words, clip_dur)
        if words:
            words = _snap_words_to_vocal_onsets(words, vocal_audio, clip_dur)
            method = f"{method}+onset"
    finally:
        if vocal_wav_temp.exists():
            vocal_wav_temp.unlink(missing_ok=True)

    if not words and clip_lrc_lines:
        words = _filter_hallucination_words(_interpolate_words_from_lines(clip_lrc_lines), clip_dur)
        method = "lrclib-interpolated"
    elif not words and align_lyrics_text:
        raw_lines = [ln.strip() for ln in align_lyrics_text.splitlines() if ln.strip() and not _is_hallucination_text(ln)][:8]
        if not raw_lines:
            raw_lines = [align_lyrics_text]
        step = clip_dur // max(1, len(raw_lines))
        synth_lines = [
            {"startMs": i * step, "endMs": min(clip_dur, (i + 1) * step), "text": ln}
            for i, ln in enumerate(raw_lines)
        ]
        words = _filter_hallucination_words(_interpolate_words_from_lines(synth_lines), clip_dur)
        method = "text-interpolated"

    payload = {
        "method": method,
        "demucsUsed": demucs_used,
        "words": [w.model_dump() for w in words],
    }
    cache_path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
    return words, method, demucs_used
