export type CatState =
  | 'idle_sit'
  | 'idle_stand'
  | 'walk'
  | 'run'
  | 'jump'
  | 'perch_lie'
  | 'rat_stalk'
  | 'rat_chase'
  | 'rat_swat'
  | 'petted'
  | 'eye_react'
  | 'grabbed'
  | 'falling'
  | 'landing_shake';

export type LiePose =
  | 'curled'
  | 'flat_belly'
  | 'chin_paws'
  | 'loaf'
  | 'belly_up'
  | 'one_eye_doze';

export type SitPose = 'tidy' | 'slouched' | 'groom';

export type EyeReactKind =
  | 'single_slap'
  | 'double_bat'
  | 'startled_hiss'
  | 'grumpy_glare';

export type GrabZone = 'none' | 'scruff' | 'tail' | 'butt' | 'torso';

export type HoverZone =
  | 'none'
  | 'eyes'
  | 'pet'
  | 'scruff'
  | 'tail'
  | 'butt'
  | 'torso';

export interface Vec2 {
  x: number;
  y: number;
}

export interface TailNode {
  x: number;
  y: number;
  px: number;
  py: number;
}

export interface SurfaceRect {
  id: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
  height: number;
}

export interface RatEntity {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  runPhase: number;
  fleeing: boolean;
  tailWave: number;
}

export interface CatRuntime {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  state: CatState;
  stateTimer: number;
  stateDuration: number;
  liePose: LiePose;
  sitPose: SitPose;
  walkPhase: number;
  breathPhase: number;
  blinkTimer: number;
  blinkAmount: number;
  earFlickTimer: number;
  earFlickAmount: number;
  whiskerPhase: number;
  pupilX: number;
  pupilY: number;
  pupilDilation: number;
  eyeSquint: number;
  furPuff: number;
  squashX: number;
  squashY: number;
  shakeTimer: number;
  purrIntensity: number;
  purrWavePhase: number;
  petAccum: number;
  eyePokeCooldown: number;
  eyeReactKind: EyeReactKind;
  eyeReactTimer: number;
  swatTarget: Vec2;
  swatProgress: number;
  bubbleText: string;
  bubbleTimer: number;
  grabZone: GrabZone;
  grabPoint: Vec2;
  grabAnchorOffset: Vec2;
  scruffStretch: number;
  ragdollAngle: number;
  ragdollAngVel: number;
  limbSwing: number;
  limbSwingVel: number;
  tail: TailNode[];
  tailGrabIdx: number;
  perchedNodeId: string | null;
  perchedRelX: number;
  targetX: number;
  targetY: number;
  targetNodeId: string | null;
  rat: RatEntity;
  nextRatCooldown: number;
  mouse: Vec2;
  mouseVel: Vec2;
  mouseSpeed: number;
  hoverZone: HoverZone;
  bbox: { left: number; top: number; width: number; height: number };
}
