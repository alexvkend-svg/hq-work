import React from 'react';
import { Composition } from 'remotion';
import { DEMO_SCENARIO, Scenario } from '../types/scenario';
import { LyricDashboard } from './LyricDashboard';

const calcDuration = (props: Scenario) => {
  const fps = props.fps || 60;
  const ms = Math.max(3000, props.durationMs || 18000);
  return {
    durationInFrames: Math.max(60, Math.round((ms / 1000) * fps)),
    fps,
  };
};

export const RemotionRoot: React.FC = () => {
  return (
    <>
      <Composition
        id="LyricVertical"
        component={LyricDashboard}
        durationInFrames={1080}
        fps={60}
        width={1080}
        height={1920}
        defaultProps={DEMO_SCENARIO}
        calculateMetadata={({ props }) => calcDuration(props)}
      />
      <Composition
        id="LyricHorizontal"
        component={LyricDashboard}
        durationInFrames={1080}
        fps={60}
        width={1920}
        height={1080}
        defaultProps={{ ...DEMO_SCENARIO, aspectRatio: '16:9' }}
        calculateMetadata={({ props }) => calcDuration(props)}
      />
    </>
  );
};
