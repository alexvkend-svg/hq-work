import React from 'react';
import { interpolate } from 'remotion';
import { glassCardStyle, WidgetRenderProps } from './shared';

/** 1. breathing — пульсирующий круг «Вдох / Выдох» */
export const BreathingWidget: React.FC<WidgetRenderProps> = ({ props, accent, secondaryAccent, localFrame, fps }) => {
  const t = localFrame / fps;
  const wave = (Math.sin(t * 2.1 - Math.PI / 2) + 1) / 2; // 0..1 smooth breath cycle
  const isInhale = Math.cos(t * 2.1 - Math.PI / 2) >= 0;
  const scale = 0.68 + wave * 0.44;
  const subtitle = String(props.subtitle || 'Осознанное дыхание');

  return (
    <div style={glassCardStyle(accent)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1.5, textTransform: 'uppercase', color: accent }}>
          ОСОЗНАННОСТЬ
        </span>
        <span style={{ fontSize: 18, color: 'rgba(255,255,255,0.65)', fontWeight: 500 }}>{subtitle}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 24, flex: 1 }}>
        <div style={{ position: 'relative', width: 132, height: 132, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          {[0, 1, 2].map((ring) => (
            <div
              key={ring}
              style={{
                position: 'absolute',
                width: 92 + ring * 20,
                height: 92 + ring * 20,
                borderRadius: '50%',
                background: ring === 0
                  ? `radial-gradient(circle, ${accent}cc 0%, ${secondaryAccent}66 100%)`
                  : 'transparent',
                border: `2px solid ${ring === 1 ? accent : secondaryAccent}`,
                opacity: ring === 0 ? 0.85 : 0.35 - ring * 0.08,
                transform: `scale(${scale * (1 + ring * 0.06)}) rotate(${t * (ring % 2 === 0 ? 22 : -18)}deg)`,
              }}
            />
          ))}
        </div>

        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 40, fontWeight: 800, color: '#fff', letterSpacing: -0.8 }}>
            {isInhale ? 'Вдох...' : 'Выдох...'}
          </div>
          <div style={{ marginTop: 10, height: 8, borderRadius: 99, background: 'rgba(255,255,255,0.12)', overflow: 'hidden' }}>
            <div
              style={{
                width: `${Math.round(wave * 100)}%`,
                height: '100%',
                borderRadius: 99,
                background: `linear-gradient(90deg, ${accent}, ${secondaryAccent})`,
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

/** 2. heartbeat — живая SVG-кардиограмма (ЭКГ) + растущий счётчик BPM */
export const HeartbeatWidget: React.FC<WidgetRenderProps> = ({ props, localFrame, durationFrames, fps }) => {
  const baseBpm = Number(props.bpm || 118);
  const peakBpm = Number(props.peakBpm || baseBpm + 28);
  const label = String(props.label || 'Пульс сейчас');
  const progress = Math.min(1, localFrame / Math.max(1, durationFrames));
  const currentBpm = Math.round(interpolate(progress, [0, 1], [baseBpm, peakBpm]));

  const t = localFrame / fps;
  const pulse = Math.pow(Math.max(0, Math.sin(t * (currentBpm / 60) * Math.PI * 2)), 6);
  const ecgShift = (localFrame * 5) % 240;

  return (
    <div style={glassCardStyle('#fb7185')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <span
            style={{
              display: 'inline-block',
              fontSize: 24,
              color: '#fb7185',
              transform: `scale(${1 + pulse * 0.28})`,
            }}
          >
            ♥
          </span>
          <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1.2, textTransform: 'uppercase', color: '#fb7185' }}>
            {label}
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 48, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{currentBpm}</span>
          <span style={{ fontSize: 18, fontWeight: 700, color: '#fda4af' }}>BPM</span>
        </div>
      </div>

      <svg width="100%" height="92" viewBox="0 0 480 92" style={{ marginTop: 8 }}>
        <defs>
          <linearGradient id="ecgGrad" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0%" stopColor="#fb7185" stopOpacity="0.15" />
            <stop offset="70%" stopColor="#fb7185" stopOpacity="0.95" />
            <stop offset="100%" stopColor="#fff1f2" stopOpacity="1" />
          </linearGradient>
        </defs>
        <g transform={`translate(${-ecgShift}, 0)`}>
          {[0, 240, 480].map((offset) => (
            <polyline
              key={offset}
              fill="none"
              stroke="url(#ecgGrad)"
              strokeWidth="4"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={`${offset},52 ${offset + 52},52 ${offset + 68},44 ${offset + 82},52 ${offset + 96},52 ${offset + 108},66 ${offset + 122},12 ${offset + 136},82 ${offset + 148},52 ${offset + 172},52 ${offset + 190},38 ${offset + 208},52 ${offset + 240},52`}
            />
          ))}
        </g>
      </svg>
    </div>
  );
};

/** 3. altitude — график высоты / падения */
export const AltitudeWidget: React.FC<WidgetRenderProps> = ({ props, accent, localFrame, durationFrames }) => {
  const startM = Number(props.startMeters ?? 420);
  const endM = Number(props.endMeters ?? 12);
  const label = String(props.label || 'Высота');
  const p = Math.min(1, localFrame / Math.max(1, durationFrames));
  const currentM = Math.round(interpolate(p, [0, 1], [startM, endM]));
  const isFalling = endM < startM;
  const color = isFalling ? '#f97316' : accent;

  const y1 = isFalling ? 18 : 74;
  const y2 = isFalling ? 78 : 16;
  const dotX = 24 + p * 432;
  const dotY = interpolate(p, [0, 1], [y1, y2]);

  return (
    <div style={glassCardStyle(color)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1.4, textTransform: 'uppercase', color }}>
          {label} {isFalling ? '▼' : '▲'}
        </span>
        <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
          <span style={{ fontSize: 44, fontWeight: 800, color: '#fff', fontVariantNumeric: 'tabular-nums' }}>{currentM}</span>
          <span style={{ fontSize: 20, color: 'rgba(255,255,255,0.65)' }}>м</span>
        </div>
      </div>

      <svg width="100%" height="96" viewBox="0 0 480 96">
        <line x1="20" y1="24" x2="460" y2="24" stroke="rgba(255,255,255,0.08)" strokeDasharray="6 6" />
        <line x1="20" y1="54" x2="460" y2="54" stroke="rgba(255,255,255,0.08)" strokeDasharray="6 6" />
        <line x1="20" y1="84" x2="460" y2="84" stroke="rgba(255,255,255,0.08)" strokeDasharray="6 6" />
        <path
          d={`M 24 ${y1} Q 240 ${(y1 + y2) / 2 - (isFalling ? 12 : -12)} 456 ${y2}`}
          fill="none"
          stroke={color}
          strokeWidth="4"
          strokeLinecap="round"
        />
        <circle cx={dotX} cy={dotY} r="9" fill={color} />
        <circle cx={dotX} cy={dotY} r="16" fill={color} opacity="0.25" />
      </svg>
    </div>
  );
};

/** 4. battery — иконка заряда, падающая до 1% с красной подсветкой */
export const BatteryWidget: React.FC<WidgetRenderProps> = ({ props, localFrame, durationFrames, fps }) => {
  const startLvl = Number(props.startLevel ?? 16);
  const endLvl = Number(props.endLevel ?? 1);
  const label = String(props.label || 'Низкий заряд');
  const p = Math.min(1, localFrame / Math.max(1, durationFrames * 0.8));
  const level = Math.max(1, Math.round(interpolate(p, [0, 1], [startLvl, endLvl])));
  const isCritical = level <= 5;
  const blink = isCritical ? 0.55 + 0.45 * Math.sin((localFrame / fps) * 8) : 1;
  const barColor = level <= 10 ? '#ef4444' : '#f59e0b';

  return (
    <div style={glassCardStyle(barColor)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 18, fontWeight: 700, letterSpacing: 1.4, textTransform: 'uppercase', color: barColor }}>
          АККУМУЛЯТОР
        </span>
        <span style={{ fontSize: 18, color: 'rgba(255,255,255,0.68)' }}>{label}</span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 28, flex: 1 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, opacity: blink }}>
          <div
            style={{
              width: 170,
              height: 76,
              borderRadius: 18,
              border: `3.5px solid ${isCritical ? '#ef4444' : 'rgba(255,255,255,0.7)'}`,
              padding: 6,
              display: 'flex',
              alignItems: 'center',
              background: 'rgba(0,0,0,0.35)',
            }}
          >
            <div
              style={{
                width: `${Math.max(7, level)}%`,
                height: '100%',
                borderRadius: 10,
                background: barColor,
                boxShadow: `0 0 18px ${barColor}`,
              }}
            />
          </div>
          <div style={{ width: 8, height: 28, borderRadius: '0 6px 6px 0', background: 'rgba(255,255,255,0.55)' }} />
        </div>

        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 56, fontWeight: 900, color: isCritical ? '#ef4444' : '#fff', fontVariantNumeric: 'tabular-nums' }}>
            {level}%
          </div>
          <div style={{ fontSize: 17, color: 'rgba(255,255,255,0.6)' }}>
            {isCritical ? 'Выключится сейчас' : 'Режим энергосбережения'}
          </div>
        </div>
      </div>
    </div>
  );
};
