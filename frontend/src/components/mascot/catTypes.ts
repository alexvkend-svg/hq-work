export type CatState =
  | 'idle_sit'
  | 'idle_stand'
  | 'walk'
  | 'run'
  | 'jump_prep'
  | 'jump'
  | 'edge_look'
  | 'perch_lie'
  | 'sleep'
  | 'stretch_yawn'
  | 'return_viewport'
  | 'wall_splat'
  | 'wall_slide'
  | 'snow_play'
  | 'climb_background'
  | 'vengeance'
  | 'sneak_attack'
  | 'carrying_mouse'
  | 'eating_mouse'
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

export type SneakPhase = 'stalk' | 'wiggle' | 'pounce';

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
  nodeId: string | null;
  createdAt?: number;
  opacity?: number;
}

export interface ScratchMark {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  side: -1 | 1;
}

export interface TrophyMouse {
  ox: number;
  oy: number;
  rot: number;
  createdAt: number;
  opacity?: number;
  fadingOut?: boolean;
  fadeStartAt?: number;
}

export interface TrophyPile {
  x: number;
  y: number;
  nodeId: string | null;
  count: number;
  mice: TrophyMouse[];
}

export interface CatRuntime {
  x: number;
  y: number;
  vx: number;
  vy: number;
  facing: 1 | -1;
  scale: number;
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
  leftPupilWorld: Vec2;
  rightPupilWorld: Vec2;
  furPuff: number;
  squashX: number;
  squashY: number;
  shakeTimer: number;

  // Smooth procedural pose blend values (0..1 or -1..1)
  poseCrouch: number;
  poseLie: number;
  poseSit: number;
  poseClimb: number;
  poseSplat: number;
  spineArch: number;
  yawnAmount: number;
  fullBelly: number;
  buttWiggle: number;

  // Petting & inner-pupil eye-poke grace
  purrIntensity: number;
  purrWavePhase: number;
  petAccum: number;
  recentPetGraceTimer: number;
  eyePokeCooldown: number;
  eyeReactKind: EyeReactKind;
  eyeReactTimer: number;
  swatTarget: Vec2;
  swatProgress: number;
  bubbleText: string;
  bubbleTimer: number;

  // Multi-zone ragdoll + 360° centrifugal spin
  grabZone: GrabZone;
  grabPoint: Vec2;
  grabAnchorOffset: Vec2;
  scruffStretch: number;
  ragdollAngle: number;
  ragdollAngVel: number;
  spinAngVel: number;
  centrifugalPull: number;
  centrifugalStretch: number;
  limbSwing: number;
  limbSwingVel: number;

  // Wall splat, slide & dizzy state
  splatSide: -1 | 1;
  splatTimer: number;
  splatNodeId: string | null;
  dizzyTimer: number;
  annoyedTimer: number;

  // Tail Verlet chain
  tail: TailNode[];
  tailGrabIdx: number;

  // Card perching, offscreen return & stubborn parkour / background climb
  perchedNodeId: string | null;
  perchedRelX: number;
  targetX: number;
  targetY: number;
  targetNodeId: string | null;
  offscreenTimer: number;
  jumpPrepTimer: number;
  jumpAttempts: number;
  climbPhase: number;
  climbTargetX: number;
  climbTargetY: number;
  climbTargetNodeId: string | null;
  climbForVengeance: boolean;
  scratchMarks: ScratchMark[];

  // Snow interaction
  snowTargetFlakeId: number | null;
  snowTargetPos: Vec2;
  snowPlayCooldown: number;

  // Vengeance, idle cursor sneak-attack, mouse jaws & trophy stash
  slapComboCount: number;
  slapComboTimer: number;
  cursorIdleTimer: number;
  sneakPhase: SneakPhase;
  carryingMouse: boolean;
  eatProgress: number;
  trophyPile: TrophyPile | null;
  guardingTrophy: boolean;

  // Mouse prey
  rat: RatEntity;
  nextRatCooldown: number;

  // Input & bounding box
  mouse: Vec2;
  mouseVel: Vec2;
  mouseSpeed: number;
  hoverZone: HoverZone;
  bbox: { left: number; top: number; width: number; height: number };
}
