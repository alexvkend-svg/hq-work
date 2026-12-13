import React from 'react';
import { interpolate } from 'remotion';
import { glassCardStyle, WidgetRenderProps } from './shared';

/** 5. notes — компактный Apple Notes с жёлтой полоской #FFD60A, без пустого подвала */
export const NotesWidget: React.FC<WidgetRenderProps> = ({ props, localFrame, durationFrames }) => {
  const title = String(props.title || 'Заметки')
  const snippet = String(props.snippet || 'не отправлять это сообщение...')
  const typingFrames = Math.max(24, Math.min(durationFrames * 0.72, snippet.length * 2.2))
  const shownChars = Math.max(1, Math.round(snippet.length * Math.min(1, localFrame / typingFrames)))
  const cursorVisible = localFrame % 24 < 13

  return (
    <div
      className="liquid-glass"
      style={{
        ...glassCardStyle('#FFD60A'),
        padding: 0,
        justifyContent: 'flex-start',
      }}
    >
      {/* Signature Apple Notes #FFD60A top accent bar */}
      <div
        style={{
          height: 7,
          width: '100%',
          background: '#FFD60A',
          flexShrink: 0,
        }}
      />

      <div
        style={{
          padding: '16px 20px 18px',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          flex: 1,
          justifyContent: 'center',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span
            style={{
              fontSize: 16,
              fontWeight: 700,
              letterSpacing: '0.06em',
              textTransform: 'uppercase',
              color: '#FFD60A',
            }}
          >
            {title}
          </span>
          <span style={{ fontSize: 14, fontWeight: 600, color: 'rgba(255,255,255,0.48)' }}>
            iCloud
          </span>
        </div>

        <div
          style={{
            fontSize: 28,
            fontWeight: 700,
            color: '#FFFFFF',
            lineHeight: 1.26,
            letterSpacing: '-0.015em',
          }}
        >
          {snippet.slice(0, shownChars)}
          <span
            style={{
              display: 'inline-block',
              width: 3,
              height: 26,
              background: '#FFD60A',
              marginLeft: 4,
              verticalAlign: 'middle',
              opacity: cursorVisible ? 1 : 0,
              borderRadius: 2,
            }}
          />
        </div>
      </div>
    </div>
  )
}

/** 6. calendar — дата и «0 встреч» / счётчик дней */
export const CalendarWidget: React.FC<WidgetRenderProps> = ({ props, accent }) => {
  const day = String(props.day || '13');
  const month = String(props.month || 'ДЕК');
  const events = String(props.events || '0 встреч');
  const counter = String(props.counter || '365 дней');

  return (
    <div style={glassCardStyle('#ef4444')}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 26, flex: 1 }}>
        <div
          style={{
            width: 112,
            height: 118,
            borderRadius: 24,
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.16)',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <span style={{ fontSize: 18, fontWeight: 800, color: '#ef4444', letterSpacing: 1.5 }}>{month}</span>
          <span style={{ fontSize: 52, fontWeight: 900, color: '#fff', lineHeight: 1.05 }}>{day}</span>
        </div>

        <div style={{ flex: 1 }}>
          <div style={{ fontSize: 17, fontWeight: 700, textTransform: 'uppercase', letterSpacing: 1.3, color: 'rgba(255,255,255,0.55)' }}>
            КАЛЕНДАРЬ
          </div>
          <div style={{ fontSize: 34, fontWeight: 800, color: '#fff', marginTop: 4 }}>{events}</div>
          <div style={{ fontSize: 20, fontWeight: 600, color: accent, marginTop: 6 }}>{counter}</div>
        </div>
      </div>
    </div>
  );
};

/** 7. call — входящий или пропущенный звонок */
export const CallWidget: React.FC<WidgetRenderProps> = ({ props, localFrame, fps }) => {
  const caller = String(props.caller || 'Неизвестный');
  const status = String(props.status || 'missed');
  const subtitle = String(props.subtitle || (status === 'incoming' ? 'Входящий вызов...' : 'Пропущенный вызов'));
  const isIncoming = status === 'incoming';
  const color = isIncoming ? '#22c55e' : '#ef4444';
  const shake = isIncoming ? Math.sin((localFrame / fps) * 28) * 3 : 0;

  return (
    <div style={glassCardStyle(color)}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flex: 1, gap: 18 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
          <div
            style={{
              width: 78,
              height: 78,
              borderRadius: '50%',
              background: `linear-gradient(135deg, ${color}44, rgba(255,255,255,0.1))`,
              border: `2px solid ${color}`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 34,
              color: '#fff',
              transform: `rotate(${shake}deg)`,
            }}
          >
            {caller.slice(0, 1).toUpperCase()}
          </div>
          <div>
            <div style={{ fontSize: 17, fontWeight: 700, color, textTransform: 'uppercase', letterSpacing: 1 }}>
              {subtitle}
            </div>
            <div style={{ fontSize: 34, fontWeight: 800, color: '#fff', marginTop: 2 }}>{caller}</div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 14 }}>
          <div
            style={{
              width: 58,
              height: 58,
              borderRadius: '50%',
              background: '#ef4444',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 24,
              color: '#fff',
              boxShadow: '0 0 20px rgba(239,68,68,0.45)',
            }}
          >
            ✕
          </div>
          {isIncoming && (
            <div
              style={{
                width: 58,
                height: 58,
                borderRadius: '50%',
                background: '#22c55e',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 24,
                color: '#fff',
                boxShadow: '0 0 20px rgba(34,197,94,0.45)',
              }}
            >
              ✓
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

/** 8. imessage — пузырь сообщения с анимацией «печатает...» */
export const IMessageWidget: React.FC<WidgetRenderProps> = ({ props, localFrame, fps }) => {
  const sender = String(props.sender || 'Она');
  const preview = String(props.preview || 'я всё ещё не сплю...');
  const typing = props.typing !== false;
  const t = localFrame / fps;

  return (
    <div style={glassCardStyle('#38bdf8')}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 18, fontWeight: 700, color: '#38bdf8', letterSpacing: 1.1, textTransform: 'uppercase' }}>
          iMessage • {sender}
        </span>
        <span style={{ fontSize: 16, color: 'rgba(255,255,255,0.55)' }}>сейчас</span>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, marginTop: 10, flex: 1, justifyContent: 'center' }}>
        <div
          style={{
            alignSelf: 'flex-start',
            maxWidth: '88%',
            padding: '14px 20px',
            borderRadius: '22px 22px 22px 6px',
            background: 'rgba(255,255,255,0.14)',
            color: '#fff',
            fontSize: 24,
            fontWeight: 600,
          }}
        >
          {preview}
        </div>

        {typing && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                padding: '10px 18px',
                borderRadius: 99,
                background: 'rgba(56,189,248,0.2)',
                border: '1px solid rgba(56,189,248,0.35)',
                display: 'flex',
                gap: 7,
                alignItems: 'center',
              }}
            >
              {[0, 1, 2].map((dot) => {
                const bounce = Math.sin(t * 7 - dot * 0.9);
                return (
                  <span
                    key={dot}
                    style={{
                      width: 9,
                      height: 9,
                      borderRadius: '50%',
                      background: '#38bdf8',
                      opacity: 0.45 + 0.55 * ((bounce + 1) / 2),
                      transform: `translateY(${-bounce * 3}px)`,
                    }}
                  />
                );
              })}
            </div>
            <span style={{ fontSize: 17, color: 'rgba(255,255,255,0.6)' }}>печатает...</span>
          </div>
        )}
      </div>
    </div>
  );
};
