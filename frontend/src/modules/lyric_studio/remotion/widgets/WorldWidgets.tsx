import React from 'react';
import { glassCardStyle, WidgetRenderProps } from './shared';

/** 9. location — мини-карта с пульсирующей точкой и названием места */
export const LocationWidget: React.FC<WidgetRenderProps> = ({ props, accent, localFrame, fps }) => {
  const place = String(props.place || 'Ночной проспект • 3.2 км');
  const coords = String(props.coords || '55.7558° N, 37.6173° E');
  const t = localFrame / fps;
  const ringScale = 1 + ((t * 1.1) % 1) * 1.6;
  const ringOpacity = 0.75 * (1 - ((t * 1.1) % 1));

  return (
    <div style={glassCardStyle(accent)}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 22, flex: 1 }}>
        <div
          style={{
            width: 132,
            height: 118,
            borderRadius: 22,
            background:
              'radial-gradient(circle at 50% 50%, rgba(56,189,248,0.18), rgba(15,23,42,0.85)), repeating-linear-gradient(0deg, rgba(255,255,255,0.06) 0 1px, transparent 1px 22px), repeating-linear-gradient(90deg, rgba(255,255,255,0.06) 0 1px, transparent 1px 22px)',
            border: '1px solid rgba(255,255,255,0.16)',
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            overflow: 'hidden',
          }}
        >
          <div
            style={{
              position: 'absolute',
              width: 30,
              height: 30,
              borderRadius: '50%',
              border: `2px solid ${accent}`,
              transform: `scale(${ringScale})`,
              opacity: ringOpacity,
            }}
          />
          <div
            style={{
              width: 18,
              height: 18,
              borderRadius: '50%',
              background: accent,
              border: '3px solid #fff',
              boxShadow: `0 0 16px ${accent}`,
            }}
          />
        </div>

        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 16, fontWeight: 700, color: accent, letterSpacing: 1.3, textTransform: 'uppercase' }}>
            ЛОКАТОР • LIVE
          </div>
          <div style={{ fontSize: 29, fontWeight: 800, color: '#fff', marginTop: 4 }}>{place}</div>
          <div style={{ fontSize: 17, color: 'rgba(255,255,255,0.58)', marginTop: 6, fontFamily: 'monospace' }}>
            {coords}
          </div>
        </div>
      </div>
    </div>
  );
};

/** 10. ticket — посадочный талон / билет в один конец */
export const TicketWidget: React.FC<WidgetRenderProps> = ({ props, accent, secondaryAccent }) => {
  const from = String(props.from || 'MOW');
  const to = String(props.to || 'NOWHERE');
  const gate = String(props.gate || 'G07');
  const seat = String(props.seat || '14A');

  return (
    <div style={glassCardStyle(accent)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 16, fontWeight: 700, letterSpacing: 1.5, color: accent, textTransform: 'uppercase' }}>
          BOARDING PASS • ONE WAY
        </span>
        <span style={{ fontSize: 16, color: 'rgba(255,255,255,0.65)', fontFamily: 'monospace' }}>
          GATE {gate} • SEAT {seat}
        </span>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 10, flex: 1 }}>
        <div>
          <div style={{ fontSize: 44, fontWeight: 900, color: '#fff', letterSpacing: 1 }}>{from}</div>
          <div style={{ fontSize: 15, color: 'rgba(255,255,255,0.55)' }}>DEPARTURE</div>
        </div>

        <div style={{ flex: 1, margin: '0 22px', display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ flex: 1, height: 2, borderTop: '2px dashed rgba(255,255,255,0.35)' }} />
          <span style={{ fontSize: 28, color: secondaryAccent }}>✈</span>
          <div style={{ flex: 1, height: 2, borderTop: '2px dashed rgba(255,255,255,0.35)' }} />
        </div>

        <div style={{ textAlign: 'right' }}>
          <div style={{ fontSize: 38, fontWeight: 900, color: accent, letterSpacing: 1 }}>{to}</div>
          <div style={{ fontSize: 15, color: 'rgba(255,255,255,0.55)' }}>ONE WAY</div>
        </div>
      </div>
    </div>
  );
};

/** 11. weather — погода (снег/дождь/температура) */
export const WeatherWidget: React.FC<WidgetRenderProps> = ({ props, localFrame, fps }) => {
  const condition = String(props.condition || 'rain').toLowerCase();
  const temp = String(props.temp || '-4°');
  const city = String(props.city || 'Ночной город');
  const isSnow = condition.includes('snow') || condition.includes('снег');
  const color = isSnow ? '#e0f2fe' : '#38bdf8';
  const t = localFrame / fps;

  return (
    <div style={glassCardStyle(color)}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flex: 1 }}>
        <div>
          <div style={{ fontSize: 17, fontWeight: 700, color, letterSpacing: 1.3, textTransform: 'uppercase' }}>
            ПОГОДА • {city}
          </div>
          <div style={{ fontSize: 54, fontWeight: 900, color: '#fff', lineHeight: 1.05, marginTop: 4 }}>{temp}</div>
          <div style={{ fontSize: 18, color: 'rgba(255,255,255,0.68)', marginTop: 4 }}>
            {isSnow ? 'Сильный снегопад' : 'Ночной ливень'}
          </div>
        </div>

        <svg width="150" height="110" viewBox="0 0 150 110">
          <path
            d="M38 56 H112 A18 18 0 0 0 112 22 A26 26 0 0 0 62 18 A20 20 0 0 0 38 56 Z"
            fill="rgba(255,255,255,0.88)"
          />
          {[0, 1, 2, 3, 4].map((i) => {
            const x = 40 + i * 18;
            const fall = ((t * (isSnow ? 42 : 95) + i * 19) % 44);
            return isSnow ? (
              <circle key={i} cx={x + Math.sin(t * 3 + i) * 4} cy={62 + fall} r="3.5" fill="#e0f2fe" opacity={1 - fall / 44} />
            ) : (
              <line
                key={i}
                x1={x}
                y1={60 + fall}
                x2={x - 5}
                y2={72 + fall}
                stroke="#38bdf8"
                strokeWidth="3"
                strokeLinecap="round"
                opacity={1 - fall / 44}
              />
            );
          })}
        </svg>
      </div>
    </div>
  );
};

/** 12. promo — кастомная промо-карточка */
export const PromoWidget: React.FC<WidgetRenderProps> = ({ props, accent, secondaryAccent }) => {
  const badge = String(props.badge || 'PROMO');
  const title = String(props.title || 'Здесь могла быть ваша реклама');
  const subtitle = String(props.subtitle || 't.me/your_channel');

  return (
    <div
      style={{
        ...glassCardStyle(accent),
        background: `linear-gradient(135deg, ${accent}2a 0%, ${secondaryAccent}22 50%, rgba(15,23,42,0.75) 100%)`,
        border: `1.5px solid ${accent}66`,
      }}
    >
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span
          style={{
            padding: '5px 14px',
            borderRadius: 99,
            background: `${accent}33`,
            border: `1px solid ${accent}77`,
            fontSize: 15,
            fontWeight: 800,
            color: '#fff',
            letterSpacing: 1.4,
          }}
        >
          {badge}
        </span>
        <span style={{ fontSize: 18, color: accent, fontWeight: 700 }}>↗</span>
      </div>

      <div style={{ marginTop: 8 }}>
        <div style={{ fontSize: 30, fontWeight: 800, color: '#fff', lineHeight: 1.18 }}>{title}</div>
        <div style={{ fontSize: 19, fontWeight: 600, color: accent, marginTop: 8 }}>{subtitle}</div>
      </div>
    </div>
  );
};
