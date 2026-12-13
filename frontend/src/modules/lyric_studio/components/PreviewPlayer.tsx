import React, { useMemo } from 'react';
import { Player } from '@remotion/player';
import { Download, Film, Loader2, Monitor, Smartphone } from 'lucide-react';
import { AspectRatio, Scenario } from '../types/scenario';
import { LyricDashboard } from '../remotion/LyricDashboard';
import { RenderStatus } from '../api';

interface PreviewPlayerProps {
  scenario: Scenario;
  onAspectChange: (ratio: AspectRatio) => void;
  renderJob: RenderStatus | null;
  onStartRender: () => void;
}

export const PreviewPlayer: React.FC<PreviewPlayerProps> = ({
  scenario,
  onAspectChange,
  renderJob,
  onStartRender,
}) => {
  const isVertical = scenario.aspectRatio === '9:16';
  const fps = scenario.fps || 60;
  const durationInFrames = useMemo(
    () => Math.max(60, Math.round((Math.max(3000, scenario.durationMs) / 1000) * fps)),
    [scenario.durationMs, fps]
  );

  const isRendering = renderJob?.status === 'queued' || renderJob?.status === 'rendering';

  return (
    <div className="rounded-2xl border border-white/10 bg-[#111114]/90 p-4 flex flex-col gap-3 h-full">
      {/* Top Controls: 9:16 / 16:9 Toggle + Render Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-xl bg-[#09090B] border border-white/10 p-1">
          <button
            type="button"
            onClick={() => onAspectChange('9:16')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              isVertical ? 'bg-zinc-100 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            <span>9:16 Reels</span>
          </button>
          <button
            type="button"
            onClick={() => onAspectChange('16:9')}
            className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
              !isVertical ? 'bg-zinc-100 text-slate-950' : 'text-slate-400 hover:text-white'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            <span>16:9 YouTube</span>
          </button>
        </div>

        <button
          type="button"
          disabled={isRendering}
          onClick={onStartRender}
          className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:opacity-50 px-4 py-2 text-xs font-bold text-slate-950 shadow-lg shadow-emerald-500/20 transition"
        >
          {isRendering ? <Loader2 className="w-4 h-4 animate-spin" /> : <Film className="w-4 h-4" />}
          <span>{isRendering ? `Рендер ${renderJob.progress.toFixed(0)}%` : 'Рендер MP4 1080p 60fps'}</span>
        </button>
      </div>

      {/* Render Progress Bar */}
      {renderJob && (
        <div className="rounded-xl bg-[#09090B] border border-white/10 p-3 space-y-2">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-300 font-medium">{renderJob.stage}</span>
            <span className="font-mono text-zinc-200">{renderJob.progress.toFixed(0)}%</span>
          </div>
          <div className="h-2 rounded-full bg-white/10 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                renderJob.status === 'error'
                  ? 'bg-rose-500'
                  : renderJob.status === 'done'
                    ? 'bg-emerald-400'
                    : 'bg-gradient-to-r from-zinc-200 to-zinc-400'
              }`}
              style={{ width: `${Math.max(3, renderJob.progress)}%` }}
            />
          </div>
          {renderJob.status === 'done' && renderJob.outputUrl && (
            <a
              href={renderJob.outputUrl}
              download
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500/20 border border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-emerald-300 hover:bg-emerald-500/30"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Скачать готовый MP4</span>
            </a>
          )}
          {renderJob.status === 'error' && renderJob.error && (
            <pre className="text-[11px] text-rose-300 whitespace-pre-wrap max-h-28 overflow-y-auto">
              {renderJob.error}
            </pre>
          )}
        </div>
      )}

      {/* Remotion Live Player */}
      <div className="flex-1 flex items-center justify-center min-h-[380px] rounded-2xl bg-[#09090B] border border-white/10 p-3 overflow-hidden">
        <div
          style={{
            width: isVertical ? 'min(100%, 360px)' : '100%',
            aspectRatio: isVertical ? '9 / 16' : '16 / 9',
            maxHeight: '100%',
            borderRadius: 20,
            overflow: 'hidden',
            boxShadow: '0 24px 60px rgba(0,0,0,0.65)',
          }}
        >
          <Player
            component={LyricDashboard}
            inputProps={scenario}
            durationInFrames={durationInFrames}
            fps={fps}
            compositionWidth={isVertical ? 1080 : 1920}
            compositionHeight={isVertical ? 1920 : 1080}
            style={{ width: '100%', height: '100%' }}
            controls
            loop
          />
        </div>
      </div>
    </div>
  );
};
