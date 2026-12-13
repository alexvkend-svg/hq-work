import React from 'react';
import { interpolate, spring, useCurrentFrame, useVideoConfig } from 'remotion';
import { WidgetEvent, WidgetType } from '../../types/scenario';
import { AltitudeWidget, BatteryWidget, BreathingWidget, HeartbeatWidget } from './HealthWidgets';
import { CalendarWidget, CallWidget, IMessageWidget, NotesWidget } from './SocialWidgets';
import { LocationWidget, PromoWidget, TicketWidget, WeatherWidget } from './WorldWidgets';
import { WidgetRenderProps } from './shared';

const WIDGET_MAP: Record<WidgetType, React.FC<WidgetRenderProps>> = {
  breathing: BreathingWidget,
  heartbeat: HeartbeatWidget,
  notes: NotesWidget,
  altitude: AltitudeWidget,
  calendar: CalendarWidget,
  battery: BatteryWidget,
  call: CallWidget,
  imessage: IMessageWidget,
  location: LocationWidget,
  ticket: TicketWidget,
  weather: WeatherWidget,
  promo: PromoWidget,
};

interface WidgetHostProps {
  widgets: WidgetEvent[];
  accent: string;
  secondaryAccent: string;
}

export const WidgetHost: React.FC<WidgetHostProps> = ({ widgets, accent, secondaryAccent }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const currentMs = (frame / fps) * 1000;

  const active = widgets.find((w) => currentMs >= w.startMs && currentMs < w.endMs);
  if (!active) {
    return null;
  }

  const Component = WIDGET_MAP[active.type] || NotesWidget;
  const startFrame = Math.round((active.startMs / 1000) * fps);
  const endFrame = Math.round((active.endMs / 1000) * fps);
  const localFrame = Math.max(0, frame - startFrame);
  const durationFrames = Math.max(1, endFrame - startFrame);

  const enter = spring({
    frame: localFrame,
    fps,
    config: { damping: 22, stiffness: 280, mass: 0.65 },
  });
  const exitFrames = Math.min(12, Math.floor(durationFrames / 4));
  const exit = interpolate(
    frame,
    [endFrame - exitFrames, endFrame],
    [1, 0],
    { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' }
  );

  const opacity = Math.min(enter, exit);
  const translateY = interpolate(enter, [0, 1], [28, 0]);
  const scale = interpolate(enter, [0, 1], [0.94, 1]);

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        opacity,
        transform: `translateY(${translateY}px) scale(${scale})`,
      }}
    >
      <Component
        props={active.props || {}}
        accent={accent}
        secondaryAccent={secondaryAccent}
        localFrame={localFrame}
        durationFrames={durationFrames}
        fps={fps}
      />
    </div>
  );
};
