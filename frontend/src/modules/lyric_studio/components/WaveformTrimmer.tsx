import React, { useEffect, useRef, useState } from 'react';
import WaveSurfer from 'wavesurfer.js';
import RegionsPlugin, { Region } from 'wavesurfer.js/dist/plugins/regions.esm.js';
import { Loader2, Pause, Play, Scissors, Sparkles } from 'lucide-react';
import { TrackLoadedResponse } from '../api';

interface WaveformTrimmerProps {
  track: TrackLoadedResponse;
  demucsAvailable: boolean;
  processing: boolean;
  onProcessClip: (opts: {
    startMs: number;
    endMs: number;
    useDemucs: boolean;
    customLyrics: string;
  }) => void;
}

function fmtSec(ms: number): string {
  const s = Math.max(0, ms / 1000);
  const m = Math.floor(s / 60);
  const rem = (s % 60).toFixed(1).padStart(4, '0');
  return `${m}:${rem}`;
}

export const WaveformTrimmer: React.FC<WaveformTrimmerProps> = ({
  track,
  demucsAvailable,
  processing,
  onProcessClip,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const wsRef = useRef<WaveSurfer | null>(null);
  const regionRef = useRef<Region | null>(null);

  const [startMs, setStartMs] = useState(track.suggestedDropStartMs);
  const [endMs, setEndMs] = useState(track.suggestedDropEndMs);
  const [playing, setPlaying] = useState(false);
  const [useDemucs, setUseDemucs] = useState(false);
  const [customLyrics, setCustomLyrics] = useState('');
  const [showCustomLyrics, setShowCustomLyrics] = useState(false);

  useEffect(() => {
    setStartMs(track.suggestedDropStartMs);
    setEndMs(track.suggestedDropEndMs);
  }, [track.trackId, track.suggestedDropStartMs, track.suggestedDropEndMs]);

  useEffect(() => {
    if (!containerRef.current) return;

    const regions = RegionsPlugin.create();
    const ws = WaveSurfer.create({
      container: containerRef.current,
      waveColor: 'rgba(148, 163, 184, 0.35)',
      progressColor: '#38bdf8',
      cursorColor: '#f8fafc',
      height: 76,
      barWidth: 2,
      barGap: 2,
      barRadius: 3,
      plugins: [regions],
    });

    ws.load(track.fullAudioUrl).catch(() => {
      // ignore abort when modal unmounts while audio is still fetching
    });

    ws.on('ready', () => {
      regions.clearRegions();
      const reg = regions.addRegion({
        start: track.suggestedDropStartMs / 1000,
        end: track.suggestedDropEndMs / 1000,
        color: 'rgba(56, 189, 248, 0.24)',
        drag: true,
        resize: true,
      });
      regionRef.current = reg;
    });

    regions.on('region-updated', (reg) => {
      setStartMs(Math.round(reg.start * 1000));
      setEndMs(Math.round(reg.end * 1000));
    });

    ws.on('play', () => setPlaying(true));
    ws.on('pause', () => setPlaying(false));
    ws.on('finish', () => setPlaying(false));

    wsRef.current = ws;
    return () => {
      try {
        ws.destroy();
      } catch {
        // ignore abort on unmount
      }
      wsRef.current = null;
      regionRef.current = null;
    };
  }, [track.fullAudioUrl, track.suggestedDropStartMs, track.suggestedDropEndMs]);

  const togglePlayRegion = () => {
    const ws = wsRef.current;
    if (!ws) return;
    if (playing) {
      ws.pause();
    } else if (regionRef.current) {
      regionRef.current.play();
    } else {
      ws.play();
    }
  };

  return (
    <div className="rounded-2xl border border-white/10 bg-[#111114]/90 p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-semibold text-white">
          <Scissors className="w-4 h-4 text-zinc-200" />
          <span>2. Выбор дропа ({((endMs - startMs) / 1000).toFixed(1)}s)</span>
          {track.cached && (
            <span className="rounded-full bg-emerald-500/15 border border-emerald-500/30 px-2 py-0.5 text-[10px] font-medium text-emerald-300">
              из кэша
            </span>
          )}
        </div>
        <div className="text-xs font-mono text-slate-400">
          {fmtSec(startMs)} — {fmtSec(endMs)}
        </div>
      </div>

      {/* WaveSurfer container */}
      <div className="rounded-xl bg-[#09090B] border border-white/10 p-2">
        <div ref={containerRef} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlayRegion}
            className="inline-flex items-center gap-1.5 rounded-xl bg-white/10 hover:bg-white/15 px-3 py-1.5 text-xs font-medium text-white transition"
          >
            {playing ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{playing ? 'Пауза' : 'Слушать дроп'}</span>
          </button>

          <label
            className="inline-flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer select-none"
            title={demucsAvailable ? 'Выделить вокал перед выравниванием' : 'Demucs не установлен (будет проигнорировано)'}
          >
            <input
              type="checkbox"
              checked={useDemucs}
              onChange={(e) => setUseDemucs(e.target.checked)}
              className="rounded border-white/20 bg-slate-900 accent-sky-500"
            />
            <span>Demucs вокал {!demucsAvailable && '(опц.)'}</span>
          </label>

          <button
            type="button"
            onClick={() => setShowCustomLyrics((v) => !v)}
            className="text-xs text-zinc-200 hover:text-zinc-100 underline underline-offset-2"
          >
            {showCustomLyrics ? 'Скрыть свой текст' : 'Вставить свой текст'}
          </button>
        </div>

        <button
          type="button"
          disabled={processing}
          onClick={() => onProcessClip({ startMs, endMs, useDemucs, customLyrics })}
          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-zinc-200 to-zinc-400 hover:brightness-110 disabled:opacity-50 px-4 py-2 text-xs font-bold text-white shadow-lg shadow-sky-500/20 transition"
        >
          {processing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
          <span>{processing ? 'Синхронизация + ИИ...' : 'Синхронизировать и собрать'}</span>
        </button>
      </div>

      {showCustomLyrics && (
        <textarea
          rows={3}
          value={customLyrics}
          onChange={(e) => setCustomLyrics(e.target.value)}
          placeholder="Опционально: вставьте текст этого отрезка (если LRCLIB/Genius не найдут)..."
          className="w-full rounded-xl bg-[#09090B] border border-white/10 p-2.5 text-xs text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500"
        />
      )}
    </div>
  );
};
