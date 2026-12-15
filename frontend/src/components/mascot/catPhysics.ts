import {
  CatRuntime,
  GrabZone,
  HoverZone,
  LiePose,
  SitPose,
  SurfaceRect,
  TailNode,
  TrophyMouse,
  TrophyPile,
  Vec2,
} from './catTypes';
import { snowBridge } from './snowBridge';

const GRAVITY = 1650;
const FLOOR_MARGIN = 18;
const WALL_MARGIN = 28;
const TAIL_NODE_COUNT = 8;
const TAIL_SEG_LEN = 7.2;
const INNER_PUPIL_RADIUS = 4.5;
const PET_GRACE_DURATION = 0.55;
const OFFSCREEN_RETURN_THRESHOLD = 3.0;
const WALL_SPLAT_SPEED = 380;
const MAX_THROW_SPEED = 1450;
const MAX_SCRATCH_MARKS = 28;
const MAX_TROPHY_MICE = 12;
const MOUSE_TTL_MS = 180_000; // 3 minutes auto-despawn
const MOUSE_FADE_MS = 1500; // 1.5s smooth opacity fade-out
const JUMP_PREP_DURATION = 0.13;
const TROPHY_STORAGE_KEY = 'obhod_cat_trophy_pile_v1';

const LIE_POSES: readonly LiePose[] = [
  'curled',
  'flat_belly',
  'chin_paws',
  'loaf',
  'belly_up',
  'one_eye_doze',
];

const SIT_POSES: readonly SitPose[] = ['tidy', 'slouched', 'groom'];

const WALL_SPLAT_BUBBLES: readonly string[] = [
  'Эй?!',
  'Ну ты даёшь...',
  'Осторожнее!',
];

const VENGEANCE_BUBBLES: readonly string[] = [
  'Эй!',
  'Ну всё!',
  'Не тычь в глаз!',
];

interface CatAuxState {
  prevGrabPoint: Vec2;
  smoothGrabVel: Vec2;
  prevGrabVel: Vec2;
  blinkProgress: number;
  earFlickProgress: number;
  liePoseCursor: number;
  swatHitApplied: boolean;
  clock: number;
  scratchSpawnTimer: number;
  scratchSideToggle: -1 | 1;
  snowBrushThrottle: number;
  snowImprintThrottle: number;
  snowHopCooldown: number;
  lastJumpTargetNodeId: string | null;
  lastJumpTargetX: number;
  lastJumpTargetY: number;
  pendingJumpTargetX: number;
  pendingJumpTargetY: number;
  pendingJumpTargetNodeId: string | null;
  pendingJumpBoost: number;
  pendingEdgeDrop: boolean;
  pendingEdgeDropX: number;
  pendingWallAngry: boolean;
  pendingVengeance: boolean;
  vengeanceElapsed: number;
  pendingReturnViewport: boolean;
  ignoreSurfaceId: string | null;
  ignoreSurfaceTimer: number;
  sneakPhaseTimer: number;
  sneakPounceSwatDone: boolean;
}

const auxMap = new WeakMap<CatRuntime, CatAuxState>();

function getAux(cat: CatRuntime): CatAuxState {
  let aux = auxMap.get(cat);
  if (!aux) {
    aux = {
      prevGrabPoint: { x: cat.grabPoint.x, y: cat.grabPoint.y },
      smoothGrabVel: { x: 0, y: 0 },
      prevGrabVel: { x: 0, y: 0 },
      blinkProgress: -1,
      earFlickProgress: -1,
      liePoseCursor: Math.floor(Math.random() * LIE_POSES.length),
      swatHitApplied: false,
      clock: 0,
      scratchSpawnTimer: 0,
      scratchSideToggle: 1,
      snowBrushThrottle: 0,
      snowImprintThrottle: 0,
      snowHopCooldown: 0,
      lastJumpTargetNodeId: null,
      lastJumpTargetX: 0,
      lastJumpTargetY: 0,
      pendingJumpTargetX: cat.x,
      pendingJumpTargetY: cat.y,
      pendingJumpTargetNodeId: null,
      pendingJumpBoost: 1.0,
      pendingEdgeDrop: false,
      pendingEdgeDropX: cat.x,
      pendingWallAngry: false,
      pendingVengeance: false,
      vengeanceElapsed: 0,
      pendingReturnViewport: false,
      ignoreSurfaceId: null,
      ignoreSurfaceTimer: 0,
      sneakPhaseTimer: 0,
      sneakPounceSwatDone: false,
    };
    auxMap.set(cat, aux);
  }
  return aux;
}

interface CatPartPositions {
  bodyCenter: Vec2;
  headCenter: Vec2;
  eyesCenter: Vec2;
  leftPupil: Vec2;
  rightPupil: Vec2;
  scruffPos: Vec2;
  buttPos: Vec2;
  tailRoot: Vec2;
  petCenter: Vec2;
}

function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * clamp(t, 0, 1);
}

function damp(current: number, target: number, rate: number, dt: number): number {
  return lerp(current, target, 1 - Math.exp(-rate * dt));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function pickRandom<T>(arr: readonly T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function distSq(ax: number, ay: number, bx: number, by: number): number {
  const dx = ax - bx;
  const dy = ay - by;
  return dx * dx + dy * dy;
}

function distToSegmentSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const abx = bx - ax;
  const aby = by - ay;
  const lenSq = abx * abx + aby * aby;
  if (lenSq < 1e-6) return distSq(px, py, ax, ay);
  const t = clamp(((px - ax) * abx + (py - ay) * aby) / lenSq, 0, 1);
  const cx = ax + abx * t;
  const cy = ay + aby * t;
  return distSq(px, py, cx, cy);
}

function syncFacingToVx(cat: CatRuntime, threshold = 8): void {
  if (cat.vx > threshold) {
    cat.facing = 1;
  } else if (cat.vx < -threshold) {
    cat.facing = -1;
  }
}

function saveTrophyPile(pile: TrophyPile | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!window.localStorage) return;
    if (!pile || pile.count <= 0) {
      window.localStorage.removeItem(TROPHY_STORAGE_KEY);
      return;
    }
    const activeMice = pile.mice
      .filter((m) => !m.fadingOut)
      .slice(-MAX_TROPHY_MICE)
      .map((m) => ({ ox: m.ox, oy: m.oy, rot: m.rot, createdAt: m.createdAt || Date.now() }));
    if (activeMice.length === 0) {
      window.localStorage.removeItem(TROPHY_STORAGE_KEY);
      return;
    }
    const payload = {
      x: pile.x,
      y: pile.y,
      nodeId: pile.nodeId,
      count: activeMice.length,
      mice: activeMice,
    };
    window.localStorage.setItem(TROPHY_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // Ignore private-mode / quota storage errors
  }
}

function loadTrophyPile(vw: number, vh: number): TrophyPile | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!window.localStorage) return null;
    const raw = window.localStorage.getItem(TROPHY_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<TrophyPile> | null;
    if (
      !parsed ||
      typeof parsed.count !== 'number' ||
      !Number.isFinite(parsed.count) ||
      parsed.count <= 0 ||
      !Array.isArray(parsed.mice)
    ) {
      return null;
    }

    const safeW = Math.max(320, vw || 1280);
    const safeH = Math.max(240, vh || 800);
    const floorY = safeH - FLOOR_MARGIN;
    const safeX =
      typeof parsed.x === 'number' && Number.isFinite(parsed.x)
        ? clamp(parsed.x, 60, safeW - 60)
        : safeW - 78;

    const nowMs = Date.now();
    const mice: TrophyMouse[] = [];
    for (let i = 0; i < parsed.mice.length; i++) {
      const m = parsed.mice[i] as Partial<TrophyMouse>;
      if (
        m &&
        typeof m.ox === 'number' &&
        typeof m.oy === 'number' &&
        typeof m.rot === 'number' &&
        Number.isFinite(m.ox) &&
        Number.isFinite(m.oy) &&
        Number.isFinite(m.rot)
      ) {
        const createdAt =
          typeof m.createdAt === 'number' && Number.isFinite(m.createdAt)
            ? m.createdAt
            : nowMs;
        if (nowMs - createdAt < MOUSE_TTL_MS + MOUSE_FADE_MS) {
          mice.push({ ox: m.ox, oy: m.oy, rot: m.rot, createdAt, opacity: 1 });
        }
      }
    }

    const capped = mice.slice(-MAX_TROPHY_MICE);
    if (capped.length === 0) {
      window.localStorage.removeItem(TROPHY_STORAGE_KEY);
      return null;
    }

    return {
      x: safeX,
      y: floorY,
      nodeId: null,
      count: capped.length,
      mice: capped,
    };
  } catch {
    return null;
  }
}

/**
 * Pure single-source-of-truth hip/pelvis socket in world coordinates.
 * Both `cat.tail[0]` and `catRenderer.ts` anchor directly to this point every frame.
 */
export function getCatPelvisWorld(cat: CatRuntime): Vec2 {
  const x = cat.x;
  const y = cat.y;
  const f = cat.facing;
  const sc = cat.scale || 1.0;
  const sx = (cat.squashX || 1.0) * sc;
  const sy = (cat.squashY || 1.0) * sc;

  const localToWorld = (ox: number, oy: number): Vec2 => ({
    x: x + ox * sx,
    y: y + oy * sy,
  });

  if (cat.state === 'grabbed') {
    const gx = cat.grabPoint.x;
    const gy = cat.grabPoint.y;

    if (cat.grabZone === 'scruff') {
      const dx = Math.sin(cat.ragdollAngle);
      const dy = Math.cos(cat.ragdollAngle);
      const stretchExtra = cat.centrifugalStretch * 6;
      const scruffX = gx + dx * cat.scruffStretch;
      const scruffY = gy + dy * cat.scruffStretch;
      return {
        x: scruffX + dx * (35 + stretchExtra) - f * 3 * dy,
        y: scruffY + dy * (35 + stretchExtra) + f * 3 * dx,
      };
    }

    if (cat.grabZone === 'tail') {
      // Exact rigid chain distance from grabPoint to pelvis (ZERO elastic gap!)
      const swing = cat.ragdollAngle - Math.PI;
      const dx = Math.sin(swing);
      const dy = Math.cos(swing);
      const grabIdx = clamp(cat.tailGrabIdx, 1, TAIL_NODE_COUNT - 1);
      const hangLen = grabIdx * TAIL_SEG_LEN;
      return {
        x: gx + dx * hangLen,
        y: gy + dy * hangLen,
      };
    }

    if (cat.grabZone === 'butt') {
      return {
        x: gx - f * 5 * sc,
        y: gy + 2 * sc,
      };
    }

    // torso grab
    const sinA = Math.sin(cat.ragdollAngle);
    const bodyX = gx + sinA * 5;
    const bodyY = gy + 4;
    return {
      x: bodyX - f * 21 * sc,
      y: bodyY + (6 - sinA * 6) * sc,
    };
  }

  if (cat.state === 'wall_splat' || cat.state === 'wall_slide') {
    return localToWorld(-cat.splatSide * 4, -6);
  }

  if (cat.state === 'climb_background') {
    const wobble = Math.sin(cat.climbPhase) * 2.5;
    return localToWorld(-wobble * 0.6, -5);
  }

  if (cat.state === 'perch_lie' || cat.state === 'sleep') {
    if (cat.liePose === 'curled') {
      return localToWorld(-f * 16, -10);
    }
    if (cat.liePose === 'loaf') {
      return localToWorld(-f * 19, -11);
    }
    if (cat.liePose === 'belly_up') {
      return localToWorld(-f * 21, -10);
    }
    return localToWorld(-f * 23, -10);
  }

  if (
    cat.state === 'idle_sit' ||
    cat.state === 'petted' ||
    cat.state === 'eye_react' ||
    cat.state === 'eating_mouse'
  ) {
    return localToWorld(-f * 16, -10);
  }

  if (
    cat.state === 'rat_stalk' ||
    (cat.state === 'sneak_attack' && cat.sneakPhase !== 'pounce')
  ) {
    const wiggleY = Math.abs(cat.buttWiggle) * 2.2;
    return localToWorld(-f * 23, -15 - wiggleY);
  }

  // Standing, walking, running, jump_prep, jump, falling, edge_look, stretch_yawn, etc.
  const isMoving =
    cat.state === 'walk' ||
    cat.state === 'run' ||
    cat.state === 'rat_chase' ||
    cat.state === 'return_viewport' ||
    cat.state === 'vengeance' ||
    cat.state === 'carrying_mouse' ||
    cat.state === 'snow_play';
  const bob = isMoving && Math.abs(cat.vx) > 8 ? Math.sin(cat.walkPhase * 2) * 1.6 : 0;
  const bowDip = cat.state === 'stretch_yawn' ? Math.max(0, -cat.spineArch) * 8 : 0;
  const crouchDrop = cat.poseCrouch * 5;
  return localToWorld(-f * 22, -20 + bob - bowDip * 0.4 + crouchDrop);
}

function computePupilsFromHead(
  cat: CatRuntime,
  headCenter: Vec2,
  rotRad = 0
): { eyesCenter: Vec2; leftPupil: Vec2; rightPupil: Vec2 } {
  const f = cat.facing;
  const localEyeOffsetX = 3.2;
  const localEyeY = -0.8;
  const localPupilDx = clamp(cat.pupilX * f, -1, 1) * 1.8;
  const localPupilDy = clamp(cat.pupilY, -1, 1) * 1.65;

  const backLocalX = (localEyeOffsetX - 5.7 + localPupilDx) * f;
  const frontLocalX = (localEyeOffsetX + 5.7 + localPupilDx) * f;
  const eyeLocalY = localEyeY + localPupilDy;
  const centerLocalX = localEyeOffsetX * f;

  if (Math.abs(rotRad) < 1e-4) {
    const backPt = { x: headCenter.x + backLocalX, y: headCenter.y + eyeLocalY };
    const frontPt = { x: headCenter.x + frontLocalX, y: headCenter.y + eyeLocalY };
    return {
      eyesCenter: { x: headCenter.x + centerLocalX, y: headCenter.y + localEyeY },
      leftPupil: f === 1 ? backPt : frontPt,
      rightPupil: f === 1 ? frontPt : backPt,
    };
  }

  const c = Math.cos(rotRad);
  const s = Math.sin(rotRad);
  const rot = (lx: number, ly: number): Vec2 => ({
    x: headCenter.x + lx * c - ly * s,
    y: headCenter.y + lx * s + ly * c,
  });

  const backPt = rot(backLocalX, eyeLocalY);
  const frontPt = rot(frontLocalX, eyeLocalY);
  return {
    eyesCenter: rot(centerLocalX, localEyeY),
    leftPupil: f === 1 ? backPt : frontPt,
    rightPupil: f === 1 ? frontPt : backPt,
  };
}

function computePartPositions(cat: CatRuntime): CatPartPositions {
  const x = cat.x;
  const y = cat.y;
  const f = cat.facing;
  const tailRoot = getCatPelvisWorld(cat);

  if (cat.state === 'grabbed') {
    const gx = cat.grabPoint.x;
    const gy = cat.grabPoint.y;

    if (cat.grabZone === 'scruff') {
      const dx = Math.sin(cat.ragdollAngle);
      const dy = Math.cos(cat.ragdollAngle);
      const stretchExtra = cat.centrifugalStretch * 6;
      const scruffPos = {
        x: gx + dx * cat.scruffStretch,
        y: gy + dy * cat.scruffStretch,
      };
      const headCenter = {
        x: scruffPos.x + f * 5 * dy - dx * 4,
        y: scruffPos.y - 4 * dy - f * 4 * dx,
      };
      const bodyCenter = {
        x: scruffPos.x + dx * (18 + stretchExtra * 0.5),
        y: scruffPos.y + dy * (18 + stretchExtra * 0.5),
      };
      const buttPos = {
        x: scruffPos.x + dx * (33 + stretchExtra),
        y: scruffPos.y + dy * (33 + stretchExtra),
      };
      const pupils = computePupilsFromHead(cat, headCenter, -cat.ragdollAngle);
      return {
        bodyCenter,
        headCenter,
        eyesCenter: pupils.eyesCenter,
        leftPupil: pupils.leftPupil,
        rightPupil: pupils.rightPupil,
        scruffPos,
        buttPos,
        tailRoot,
        petCenter: { x: headCenter.x, y: headCenter.y - 6 },
      };
    }

    if (cat.grabZone === 'tail') {
      const swing = cat.ragdollAngle - Math.PI;
      const dx = Math.sin(swing);
      const dy = Math.cos(swing);
      const stretchExtra = cat.centrifugalStretch * 6;
      const buttPos = {
        x: tailRoot.x + dx * 5,
        y: tailRoot.y + dy * 5,
      };
      const bodyCenter = {
        x: tailRoot.x + dx * (20 + stretchExtra * 0.5),
        y: tailRoot.y + dy * (20 + stretchExtra * 0.5),
      };
      const headCenter = {
        x: tailRoot.x + dx * (34 + stretchExtra) + f * 4 * dy,
        y: tailRoot.y + dy * (34 + stretchExtra) - f * 4 * dx,
      };
      const scruffPos = {
        x: tailRoot.x + dx * (28 + stretchExtra * 0.8),
        y: tailRoot.y + dy * (28 + stretchExtra * 0.8),
      };
      const pupils = computePupilsFromHead(cat, headCenter, -cat.ragdollAngle);
      return {
        bodyCenter,
        headCenter,
        eyesCenter: pupils.eyesCenter,
        leftPupil: pupils.leftPupil,
        rightPupil: pupils.rightPupil,
        scruffPos,
        buttPos,
        tailRoot,
        petCenter: { x: headCenter.x, y: headCenter.y + 5 },
      };
    }

    if (cat.grabZone === 'butt') {
      const dx = Math.sin(cat.ragdollAngle);
      const dy = Math.cos(cat.ragdollAngle);
      const buttPos = { x: gx, y: gy + 4 };
      const bodyCenter = {
        x: buttPos.x + dx * 16,
        y: buttPos.y + dy * 16,
      };
      const headCenter = {
        x: buttPos.x + dx * 31,
        y: buttPos.y + dy * 31,
      };
      const scruffPos = {
        x: buttPos.x + dx * 24,
        y: buttPos.y + dy * 24,
      };
      const pupils = computePupilsFromHead(cat, headCenter, -cat.ragdollAngle * 0.6);
      return {
        bodyCenter,
        headCenter,
        eyesCenter: pupils.eyesCenter,
        leftPupil: pupils.leftPupil,
        rightPupil: pupils.rightPupil,
        scruffPos,
        buttPos,
        tailRoot,
        petCenter: { x: headCenter.x, y: headCenter.y - 4 },
      };
    }

    // torso grab
    const sinA = Math.sin(cat.ragdollAngle);
    const bodyCenter = { x: gx + sinA * 5, y: gy + 4 };
    const headCenter = {
      x: bodyCenter.x + f * 18,
      y: bodyCenter.y + 2 + sinA * 6,
    };
    const scruffPos = { x: bodyCenter.x + f * 10, y: bodyCenter.y - 5 };
    const buttPos = {
      x: bodyCenter.x - f * 16,
      y: bodyCenter.y + 5 - sinA * 6,
    };
    const pupils = computePupilsFromHead(cat, headCenter, -cat.ragdollAngle * 0.4);
    return {
      bodyCenter,
      headCenter,
      eyesCenter: pupils.eyesCenter,
      leftPupil: pupils.leftPupil,
      rightPupil: pupils.rightPupil,
      scruffPos,
      buttPos,
      tailRoot,
      petCenter: { x: headCenter.x, y: headCenter.y - 6 },
    };
  }

  if (cat.state === 'wall_splat' || cat.state === 'wall_slide') {
    const bodyCenter = { x, y: y - 22 };
    const headCenter = { x: x - cat.splatSide * 3, y: y - 40 };
    const pupils = computePupilsFromHead(cat, headCenter);
    return {
      bodyCenter,
      headCenter,
      eyesCenter: pupils.eyesCenter,
      leftPupil: pupils.leftPupil,
      rightPupil: pupils.rightPupil,
      scruffPos: { x, y: y - 31 },
      buttPos: { x, y: y - 8 },
      tailRoot,
      petCenter: { x: headCenter.x, y: headCenter.y - 8 },
    };
  }

  if (cat.state === 'climb_background') {
    const wobble = Math.sin(cat.climbPhase) * 2.5;
    const bodyCenter = { x: x + wobble * 0.5, y: y - 22 };
    const headCenter = { x: x + wobble, y: y - 42 };
    const pupils = computePupilsFromHead(cat, headCenter);
    return {
      bodyCenter,
      headCenter,
      eyesCenter: pupils.eyesCenter,
      leftPupil: pupils.leftPupil,
      rightPupil: pupils.rightPupil,
      scruffPos: { x, y: y - 32 },
      buttPos: { x: x - wobble * 0.5, y: y - 8 },
      tailRoot,
      petCenter: { x: headCenter.x, y: headCenter.y - 8 },
    };
  }

  if (cat.state === 'perch_lie' || cat.state === 'sleep') {
    if (cat.liePose === 'curled') {
      const bodyCenter = { x, y: y - 12 };
      const headCenter = { x: x + f * 12, y: y - 14 };
      const pupils = computePupilsFromHead(cat, headCenter);
      return {
        bodyCenter,
        headCenter,
        eyesCenter: pupils.eyesCenter,
        leftPupil: pupils.leftPupil,
        rightPupil: pupils.rightPupil,
        scruffPos: { x: x + f * 1, y: y - 16 },
        buttPos: { x: x - f * 13, y: y - 12 },
        tailRoot,
        petCenter: { x: x + f * 5, y: y - 23 },
      };
    }

    if (cat.liePose === 'loaf') {
      const bodyCenter = { x, y: y - 14 };
      const headCenter = { x: x + f * 16, y: y - 20 };
      const pupils = computePupilsFromHead(cat, headCenter);
      return {
        bodyCenter,
        headCenter,
        eyesCenter: pupils.eyesCenter,
        leftPupil: pupils.leftPupil,
        rightPupil: pupils.rightPupil,
        scruffPos: { x: x + f * 4, y: y - 21 },
        buttPos: { x: x - f * 15, y: y - 14 },
        tailRoot,
        petCenter: { x: x + f * 8, y: y - 28 },
      };
    }

    if (cat.liePose === 'belly_up') {
      const bodyCenter = { x, y: y - 12 };
      const headCenter = { x: x + f * 20, y: y - 13 };
      const pupils = computePupilsFromHead(cat, headCenter);
      return {
        bodyCenter,
        headCenter,
        eyesCenter: pupils.eyesCenter,
        leftPupil: pupils.leftPupil,
        rightPupil: pupils.rightPupil,
        scruffPos: { x: x + f * 9, y: y - 12 },
        buttPos: { x: x - f * 16, y: y - 12 },
        tailRoot,
        petCenter: { x: x + f * 1, y: y - 21 },
      };
    }

    const bodyCenter = { x, y: y - 11 };
    const headCenter = { x: x + f * 21, y: y - 13 };
    const pupils = computePupilsFromHead(cat, headCenter);
    return {
      bodyCenter,
      headCenter,
      eyesCenter: pupils.eyesCenter,
      leftPupil: pupils.leftPupil,
      rightPupil: pupils.rightPupil,
      scruffPos: { x: x + f * 9, y: y - 16 },
      buttPos: { x: x - f * 18, y: y - 12 },
      tailRoot,
      petCenter: { x: x + f * 8, y: y - 22 },
    };
  }

  if (
    cat.state === 'idle_sit' ||
    cat.state === 'petted' ||
    cat.state === 'eye_react' ||
    cat.state === 'eating_mouse'
  ) {
    const slouchY =
      cat.state === 'eating_mouse'
        ? 6
        : cat.state === 'idle_sit' && cat.sitPose === 'slouched'
          ? 3
          : cat.state === 'idle_sit' && cat.sitPose === 'groom'
            ? 5
            : 0;
    const bodyCenter = { x, y: y - 17 };
    const headCenter = { x: x + f * 9, y: y - 35 + slouchY };
    const pupils = computePupilsFromHead(cat, headCenter);
    return {
      bodyCenter,
      headCenter,
      eyesCenter: pupils.eyesCenter,
      leftPupil: pupils.leftPupil,
      rightPupil: pupils.rightPupil,
      scruffPos: { x: x - f * 3, y: y - 29 + slouchY * 0.5 },
      buttPos: { x: x - f * 13, y: y - 11 },
      tailRoot,
      petCenter: { x: x + f * 8, y: y - 43 + slouchY },
    };
  }

  if (
    cat.state === 'rat_stalk' ||
    (cat.state === 'sneak_attack' && cat.sneakPhase !== 'pounce')
  ) {
    const wiggleY = Math.abs(cat.buttWiggle) * 2.2;
    const bodyCenter = { x, y: y - 14 };
    const headCenter = { x: x + f * 23, y: y - 17 };
    const pupils = computePupilsFromHead(cat, headCenter);
    return {
      bodyCenter,
      headCenter,
      eyesCenter: pupils.eyesCenter,
      leftPupil: pupils.leftPupil,
      rightPupil: pupils.rightPupil,
      scruffPos: { x: x + f * 10, y: y - 19 },
      buttPos: { x: x - f * 18, y: y - 16 - wiggleY },
      tailRoot,
      petCenter: { x: x + f * 10, y: y - 25 },
    };
  }

  const isMoving =
    cat.state === 'walk' ||
    cat.state === 'run' ||
    cat.state === 'rat_chase' ||
    cat.state === 'return_viewport' ||
    cat.state === 'vengeance' ||
    cat.state === 'carrying_mouse' ||
    cat.state === 'snow_play';
  const bob = isMoving && Math.abs(cat.vx) > 8 ? Math.sin(cat.walkPhase * 2) * 1.6 : 0;
  const bowDip = cat.state === 'stretch_yawn' ? Math.max(0, -cat.spineArch) * 8 : 0;
  const crouchDrop = cat.poseCrouch * 5;
  const edgeDip = cat.state === 'edge_look' ? 4 : 0;
  const bodyCenter = { x, y: y - 20 + bob + crouchDrop };
  const headCenter = {
    x: x + f * (20 + (cat.state === 'edge_look' ? 3 : 0)),
    y: y - 29 + bob * 0.7 + bowDip + crouchDrop + edgeDip,
  };
  const pupils = computePupilsFromHead(cat, headCenter);
  return {
    bodyCenter,
    headCenter,
    eyesCenter: pupils.eyesCenter,
    leftPupil: pupils.leftPupil,
    rightPupil: pupils.rightPupil,
    scruffPos: { x: x + f * 8, y: y - 27 + bob * 0.7 + bowDip * 0.5 + crouchDrop },
    buttPos: { x: x - f * 17, y: y - 19 + bob - bowDip * 0.35 + crouchDrop },
    tailRoot,
    petCenter: { x: x + f * 14, y: y - 37 + bob * 0.7 + bowDip + crouchDrop },
  };
}

function createInitialTail(rootX: number, rootY: number, facing: 1 | -1): TailNode[] {
  const nodes: TailNode[] = [{ x: rootX, y: rootY, px: rootX, py: rootY }];
  for (let i = 1; i < TAIL_NODE_COUNT; i++) {
    const angle = -0.38 - i * 0.06;
    const prev = nodes[i - 1];
    const nx = prev.x - facing * Math.cos(angle) * TAIL_SEG_LEN;
    const ny = prev.y + Math.sin(angle) * TAIL_SEG_LEN;
    nodes.push({ x: nx, y: ny, px: nx, py: ny });
  }
  return nodes;
}

export function createInitialCat(vw: number, vh: number): CatRuntime {
  const safeW = Math.max(320, vw || 1280);
  const safeH = Math.max(240, vh || 800);
  const startX = clamp(safeW * 0.72, WALL_MARGIN + 40, safeW - WALL_MARGIN - 40);
  const startY = safeH - FLOOR_MARGIN;
  const facing: 1 | -1 = -1;
  const restoredTrophy = loadTrophyPile(safeW, safeH);

  const cat: CatRuntime = {
    x: startX,
    y: startY,
    vx: 0,
    vy: 0,
    facing,
    scale: 1.0,
    state: 'idle_sit',
    stateTimer: 0,
    stateDuration: randRange(4.2, 7.8),
    liePose: 'loaf',
    sitPose: 'tidy',
    walkPhase: 0,
    breathPhase: Math.random() * Math.PI * 2,
    blinkTimer: randRange(2.2, 5.2),
    blinkAmount: 0,
    earFlickTimer: randRange(3.2, 7.5),
    earFlickAmount: 0,
    whiskerPhase: Math.random() * Math.PI * 2,
    pupilX: 0,
    pupilY: 0,
    pupilDilation: 1,
    eyeSquint: 0.24,
    leftPupilWorld: { x: startX - 17, y: startY - 36 },
    rightPupilWorld: { x: startX - 6, y: startY - 36 },
    furPuff: 0,
    squashX: 1,
    squashY: 1,
    shakeTimer: 0,

    poseCrouch: 0,
    poseLie: 0,
    poseSit: 1,
    poseClimb: 0,
    poseSplat: 0,
    spineArch: 0,
    yawnAmount: 0,
    fullBelly: 0,
    buttWiggle: 0,

    purrIntensity: 0,
    purrWavePhase: 0,
    petAccum: 0,
    recentPetGraceTimer: 0,
    eyePokeCooldown: 0,
    eyeReactKind: 'single_slap',
    eyeReactTimer: 0,
    swatTarget: { x: startX - 24, y: startY - 30 },
    swatProgress: 0,
    bubbleText: '',
    bubbleTimer: 0,

    grabZone: 'none',
    grabPoint: { x: startX, y: startY - 24 },
    grabAnchorOffset: { x: 0, y: 0 },
    scruffStretch: 0,
    ragdollAngle: 0,
    ragdollAngVel: 0,
    spinAngVel: 0,
    centrifugalPull: 0,
    centrifugalStretch: 0,
    limbSwing: 0,
    limbSwingVel: 0,

    splatSide: 1,
    splatTimer: 0,
    splatNodeId: null,
    dizzyTimer: 0,
    annoyedTimer: 0,

    tail: createInitialTail(startX - facing * 16, startY - 10, facing),
    tailGrabIdx: 4,

    perchedNodeId: null,
    perchedRelX: 0,
    targetX: startX,
    targetY: startY,
    targetNodeId: null,
    offscreenTimer: 0,
    jumpPrepTimer: 0,
    jumpAttempts: 0,
    climbPhase: 0,
    climbTargetX: startX,
    climbTargetY: startY,
    climbTargetNodeId: null,
    climbForVengeance: false,
    scratchMarks: [],

    snowTargetFlakeId: null,
    snowTargetPos: { x: startX, y: startY - 80 },
    snowPlayCooldown: randRange(6, 12),

    slapComboCount: 0,
    slapComboTimer: 0,
    cursorIdleTimer: 0,
    sneakPhase: 'stalk',
    carryingMouse: false,
    eatProgress: 0,
    trophyPile: restoredTrophy,
    guardingTrophy: false,

    rat: {
      active: false,
      x: -60,
      y: startY,
      vx: 0,
      vy: 0,
      facing: 1,
      runPhase: 0,
      fleeing: false,
      tailWave: 0,
      nodeId: null,
    },
    nextRatCooldown: randRange(32, 52),

    mouse: { x: safeW * 0.5, y: safeH * 0.5 },
    mouseVel: { x: 0, y: 0 },
    mouseSpeed: 0,
    hoverZone: 'none',
    bbox: {
      left: startX - 42,
      top: startY - 56,
      width: 84,
      height: 62,
    },
  };

  getAux(cat);
  const pelvis = getCatPelvisWorld(cat);
  cat.tail = createInitialTail(pelvis.x, pelvis.y, facing);
  const parts = computePartPositions(cat);
  cat.leftPupilWorld = parts.leftPupil;
  cat.rightPupilWorld = parts.rightPupil;
  updateCatBBox(cat, safeW, safeH);
  return cat;
}

export function scanWorkspaceSurfaces(): SurfaceRect[] {
  if (typeof document === 'undefined' || typeof window === 'undefined') {
    return [];
  }

  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const elements = document.querySelectorAll<HTMLElement>('[data-node-id]');
  const surfaces: SurfaceRect[] = [];

  for (let i = 0; i < elements.length; i++) {
    const el = elements[i];
    const id = el.getAttribute('data-node-id');
    if (!id) continue;
    const rect = el.getBoundingClientRect();
    if (
      rect.width >= 110 &&
      rect.height >= 20 &&
      rect.top >= 44 &&
      rect.top <= vh - 36 &&
      rect.right > 24 &&
      rect.left < vw - 24
    ) {
      surfaces.push({
        id,
        left: rect.left,
        right: rect.right,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
    }
  }

  return surfaces;
}

export function hitTestCatZones(cat: CatRuntime, mx: number, my: number): HoverZone {
  const parts = computePartPositions(cat);
  cat.leftPupilWorld = parts.leftPupil;
  cat.rightPupilWorld = parts.rightPupil;

  // 1. Eyes: strictly the inner pupil circles (radius 4.5px around each live pupil center)
  const pupilR2 = INNER_PUPIL_RADIUS * INNER_PUPIL_RADIUS;
  if (
    distSq(mx, my, parts.leftPupil.x, parts.leftPupil.y) <= pupilR2 ||
    distSq(mx, my, parts.rightPupil.x, parts.rightPupil.y) <= pupilR2
  ) {
    return 'eyes';
  }

  // 2. Scruff (back of neck)
  if (distSq(mx, my, parts.scruffPos.x, parts.scruffPos.y) <= 10.5 * 10.5) {
    return 'scruff';
  }

  // 3. Butt (hindquarters core — before tail root so tail[0..1] doesn't swallow butt)
  if (distSq(mx, my, parts.buttPos.x, parts.buttPos.y) <= 12.5 * 12.5) {
    return 'butt';
  }

  // 4. Tail (distance to any tail segment <= 14px)
  const tail = cat.tail;
  for (let i = 0; i < tail.length - 1; i++) {
    if (
      distToSegmentSq(mx, my, tail[i].x, tail[i].y, tail[i + 1].x, tail[i + 1].y) <=
      14 * 14
    ) {
      return 'tail';
    }
  }

  // 5. Generous Pet zone: head, ears, cheeks, crown, and upper back!
  const backDx = (mx - parts.bodyCenter.x) / 23;
  const backDy = (my - (parts.bodyCenter.y - 7)) / 14;
  if (
    distSq(mx, my, parts.headCenter.x, parts.headCenter.y) <= 19.5 * 19.5 ||
    distSq(mx, my, parts.petCenter.x, parts.petCenter.y) <= 18 * 18 ||
    (my <= parts.bodyCenter.y + 2 && backDx * backDx + backDy * backDy <= 1)
  ) {
    return 'pet';
  }

  // 6. Torso (lower body fallback)
  const bx = (mx - parts.bodyCenter.x) / 25;
  const by = (my - parts.bodyCenter.y) / 18;
  if (bx * bx + by * by <= 1) {
    return 'torso';
  }

  return 'none';
}

function findNearestTailNodeIndex(cat: CatRuntime, mx: number, my: number): number {
  let bestIdx = 4;
  let bestD = Infinity;
  for (let i = 1; i < cat.tail.length; i++) {
    const d = distSq(mx, my, cat.tail[i].x, cat.tail[i].y);
    if (d < bestD) {
      bestD = d;
      bestIdx = i;
    }
  }
  return clamp(bestIdx, 1, cat.tail.length - 1);
}

function enterVengeance(cat: CatRuntime): void {
  const aux = getAux(cat);
  aux.pendingVengeance = true;
  aux.vengeanceElapsed = 0;
  aux.pendingEdgeDrop = false;
  cat.state = 'vengeance';
  cat.stateTimer = 0;
  cat.stateDuration = 11.0;
  cat.slapComboCount = 0;
  cat.slapComboTimer = 0;
  cat.swatProgress = 0;
  cat.swatTarget = { x: cat.mouse.x, y: cat.mouse.y };
  cat.annoyedTimer = 4.5;
  cat.furPuff = 0.72;
  cat.purrIntensity *= 0.1;
  cat.petAccum = 0;
  cat.eyePokeCooldown = 3.8;
  cat.carryingMouse = false;
  cat.climbForVengeance = false;
  cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
  cat.bubbleText = pickRandom(VENGEANCE_BUBBLES);
  cat.bubbleTimer = 1.6;
}

function resumeVengeance(cat: CatRuntime): void {
  const aux = getAux(cat);
  cat.state = 'vengeance';
  cat.stateTimer = 0;
  cat.stateDuration = Math.max(2.5, 11.0 - aux.vengeanceElapsed);
  cat.annoyedTimer = Math.max(cat.annoyedTimer, 2.5);
  cat.furPuff = Math.max(cat.furPuff, 0.55);
  cat.swatProgress = 0;
  cat.climbForVengeance = false;
}

function resumeCarryingMouse(cat: CatRuntime): void {
  if (!cat.trophyPile) {
    cat.carryingMouse = false;
    cat.state = 'idle_sit';
    cat.stateTimer = 0;
    cat.stateDuration = 3.0;
    return;
  }
  cat.state = 'carrying_mouse';
  cat.targetX = cat.trophyPile.x;
  cat.targetY = cat.trophyPile.y;
  cat.targetNodeId = cat.trophyPile.nodeId;
  cat.stateTimer = 0;
  cat.stateDuration = 8.0;
}

export function startCatGrab(cat: CatRuntime, mx: number, my: number): GrabZone {
  const hover = hitTestCatZones(cat, mx, my);

  // Clicking directly on inner pupil triggers immediate vengeance pursuit!
  if (hover === 'eyes') {
    cat.mouse = { x: mx, y: my };
    enterVengeance(cat);
    return 'none';
  }

  let zone: GrabZone;
  if (hover === 'tail') {
    zone = 'tail';
  } else if (hover === 'scruff' || hover === 'pet') {
    zone = 'scruff';
  } else if (hover === 'butt') {
    zone = 'butt';
  } else if (hover === 'torso') {
    zone = 'torso';
  } else {
    const parts = computePartPositions(cat);
    const dScruff = distSq(mx, my, parts.scruffPos.x, parts.scruffPos.y);
    const dButt = distSq(mx, my, parts.buttPos.x, parts.buttPos.y);
    const dTorso = distSq(mx, my, parts.bodyCenter.x, parts.bodyCenter.y);
    if (dScruff <= dButt && dScruff <= dTorso) {
      zone = 'scruff';
    } else if (dButt <= dTorso) {
      zone = 'butt';
    } else {
      zone = 'torso';
    }
  }

  cat.state = 'grabbed';
  cat.grabZone = zone;
  cat.grabPoint = { x: mx, y: my };
  cat.grabAnchorOffset = { x: mx - cat.x, y: my - cat.y };
  cat.perchedNodeId = null;
  cat.targetNodeId = null;
  cat.splatNodeId = null;
  cat.vx = 0;
  cat.vy = 0;
  cat.stateTimer = 0;
  cat.stateDuration = 999;
  cat.jumpPrepTimer = 0;
  cat.swatProgress = 0;
  cat.purrIntensity *= 0.15;
  cat.petAccum = 0;
  cat.squashX = 1;
  cat.squashY = 1;
  cat.spinAngVel = 0;
  cat.centrifugalPull = 0;
  cat.centrifugalStretch = 0;
  cat.carryingMouse = false;
  cat.guardingTrophy = false;
  cat.climbForVengeance = false;

  const aux = getAux(cat);
  aux.prevGrabPoint = { x: mx, y: my };
  aux.smoothGrabVel = { x: 0, y: 0 };
  aux.prevGrabVel = { x: 0, y: 0 };
  aux.pendingVengeance = false;
  aux.vengeanceElapsed = 0;
  aux.pendingEdgeDrop = false;
  aux.pendingReturnViewport = false;

  if (zone === 'scruff') {
    cat.scruffStretch = 15;
    cat.ragdollAngle = 0;
    cat.ragdollAngVel = clamp(-cat.mouseVel.x * 0.0025, -3.5, 3.5);
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
  } else if (zone === 'tail') {
    cat.tailGrabIdx = findNearestTailNodeIndex(cat, mx, my);
    cat.scruffStretch = 0;
    cat.ragdollAngle = Math.PI;
    cat.ragdollAngVel = clamp(-cat.mouseVel.x * 0.004, -4.5, 4.5);
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
    cat.furPuff = 0.45;
    cat.bubbleText = 'Мяу?!';
    cat.bubbleTimer = 1.3;
    // Immediately synchronize body & tail chain rigidly from grabPoint
    const pelvis = getCatPelvisWorld(cat);
    cat.x = pelvis.x;
    cat.y = pelvis.y + 26;
    enforceTailHardAnchorAndRigidChain(cat, pelvis);
  } else if (zone === 'butt') {
    cat.scruffStretch = 0;
    cat.ragdollAngle = cat.facing * 0.72;
    cat.ragdollAngVel = 0;
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
    cat.pupilDilation = 1.4;
    cat.bubbleText = 'Э?!';
    cat.bubbleTimer = 1.1;
  } else {
    cat.scruffStretch = 0;
    cat.ragdollAngle = 0;
    cat.ragdollAngVel = clamp(-cat.mouseVel.x * 0.0025, -3.0, 3.0);
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
  }

  if (cat.rat.active) {
    cat.rat.fleeing = true;
  }

  return zone;
}

export function releaseCatGrab(cat: CatRuntime): void {
  if (cat.state !== 'grabbed') return;

  const aux = getAux(cat);
  const cursorVx =
    Math.abs(aux.smoothGrabVel.x) > 10 ? aux.smoothGrabVel.x : cat.mouseVel.x;
  const cursorVy =
    Math.abs(aux.smoothGrabVel.y) > 10 ? aux.smoothGrabVel.y : cat.mouseVel.y;

  // Include tangential sling velocity from 360° centrifugal spinning
  let tangVx = 0;
  let tangVy = 0;
  if (cat.grabZone === 'tail') {
    const swing = cat.ragdollAngle - Math.PI;
    const radius = clamp(cat.tailGrabIdx, 1, TAIL_NODE_COUNT - 1) * TAIL_SEG_LEN + 26;
    tangVx = cat.ragdollAngVel * Math.cos(swing) * radius;
    tangVy = -cat.ragdollAngVel * Math.sin(swing) * radius;
  } else if (cat.grabZone === 'scruff') {
    const radius = 38 + cat.scruffStretch;
    tangVx = cat.ragdollAngVel * Math.cos(cat.ragdollAngle) * radius;
    tangVy = -cat.ragdollAngVel * Math.sin(cat.ragdollAngle) * radius;
  }

  cat.vx = clamp(cursorVx * 0.88 + tangVx * 0.65, -MAX_THROW_SPEED, MAX_THROW_SPEED);
  cat.vy = clamp(cursorVy * 0.8 + tangVy * 0.55, -MAX_THROW_SPEED, MAX_THROW_SPEED);

  syncFacingToVx(cat, 18);

  const wrapped =
    (((cat.ragdollAngle + Math.PI) % (Math.PI * 2)) + Math.PI * 2) % (Math.PI * 2) -
    Math.PI;
  cat.ragdollAngle = wrapped;
  cat.ragdollAngVel *= 0.4;
  cat.spinAngVel = 0;
  cat.centrifugalPull = 0;
  cat.centrifugalStretch = 0;

  cat.state = 'falling';
  cat.grabZone = 'none';
  cat.scruffStretch = 0;
  cat.stateTimer = 0;
  cat.stateDuration = 4;
}

/**
 * Guarantees mathematically:
 * 1) `tail[0]` is hard-pinned to `pelvis` (`dist === 0`).
 * 2) In tail-grab mode, `tail[tailGrabIdx]` is pinned to `grabPoint` and every segment
 *    `tail[0..tailGrabIdx]` is rigidly spaced at `TAIL_SEG_LEN` along the taut vector.
 * 3) Every segment `dist(tail[i], tail[i+1]) === TAIL_SEG_LEN` within `< 0.001px`.
 */
function enforceTailHardAnchorAndRigidChain(cat: CatRuntime, pelvis: Vec2): void {
  const tail = cat.tail;
  const n = tail.length;
  if (n === 0) return;

  tail[0].x = pelvis.x;
  tail[0].y = pelvis.y;
  tail[0].px = pelvis.x;
  tail[0].py = pelvis.y;

  const isTailGrabbed = cat.state === 'grabbed' && cat.grabZone === 'tail';
  if (isTailGrabbed) {
    const grabIdx = clamp(cat.tailGrabIdx, 1, n - 1);
    const gx = cat.grabPoint.x;
    const gy = cat.grabPoint.y;

    // Exact rigid chain from pelvis (tail[0]) to grabPoint (tail[grabIdx])
    const dx = gx - pelvis.x;
    const dy = gy - pelvis.y;
    const totalDist = Math.hypot(dx, dy);
    const ux = totalDist > 1e-5 ? dx / totalDist : 0;
    const uy = totalDist > 1e-5 ? dy / totalDist : -1;

    for (let i = 1; i <= grabIdx; i++) {
      const nx = pelvis.x + ux * (i * TAIL_SEG_LEN);
      const ny = pelvis.y + uy * (i * TAIL_SEG_LEN);
      tail[i].x = nx;
      tail[i].y = ny;
      if (i === grabIdx) {
        tail[i].px = nx;
        tail[i].py = ny;
      }
    }

    // Forward rigid pass for free tip beyond grabIdx
    for (let i = grabIdx; i < n - 1; i++) {
      const a = tail[i];
      const b = tail[i + 1];
      const sdx = b.x - a.x;
      const sdy = b.y - a.y;
      const d = Math.hypot(sdx, sdy);
      if (d > 1e-5) {
        b.x = a.x + (sdx / d) * TAIL_SEG_LEN;
        b.y = a.y + (sdy / d) * TAIL_SEG_LEN;
      } else {
        b.x = a.x;
        b.y = a.y + TAIL_SEG_LEN;
      }
    }
    return;
  }

  // Standard forward rigid pass from tail[0] outward
  for (let i = 0; i < n - 1; i++) {
    const a = tail[i];
    const b = tail[i + 1];
    const sdx = b.x - a.x;
    const sdy = b.y - a.y;
    const d = Math.hypot(sdx, sdy);
    if (d > 1e-5) {
      b.x = a.x + (sdx / d) * TAIL_SEG_LEN;
      b.y = a.y + (sdy / d) * TAIL_SEG_LEN;
    } else {
      b.x = a.x - cat.facing * TAIL_SEG_LEN;
      b.y = a.y;
    }
  }
}

function solveTailChain(
  cat: CatRuntime,
  dt: number,
  pelvis: Vec2,
  floorY: number,
  clock: number
): void {
  const tail = cat.tail;
  const n = tail.length;
  if (n === 0) return;

  const f = cat.facing;
  const damping = 0.89;
  const dtSq = dt * dt;
  const isTailGrabbed = cat.state === 'grabbed' && cat.grabZone === 'tail';
  const grabIdx = clamp(cat.tailGrabIdx, 1, n - 1);

  // Hard-anchor root node BEFORE Verlet integration
  tail[0].x = pelvis.x;
  tail[0].y = pelvis.y;
  tail[0].px = pelvis.x;
  tail[0].py = pelvis.y;

  if (isTailGrabbed) {
    tail[grabIdx].x = cat.grabPoint.x;
    tail[grabIdx].y = cat.grabPoint.y;
    tail[grabIdx].px = cat.grabPoint.x;
    tail[grabIdx].py = cat.grabPoint.y;
  }

  for (let i = 1; i < n; i++) {
    if (isTailGrabbed && i <= grabIdx) continue;
    const node = tail[i];
    const t = i / (n - 1);
    const vx = clamp((node.x - node.px) * damping, -32, 32);
    const vy = clamp((node.y - node.py) * damping, -32, 32);

    let ax = 0;
    let ay = 520;

    if (cat.state === 'grabbed') {
      if (cat.grabZone === 'scruff') {
        const dx = Math.sin(cat.ragdollAngle);
        const dy = Math.cos(cat.ragdollAngle);
        const centMag = cat.centrifugalPull * 2400;
        ax = dx * centMag - cat.spinAngVel * dy * 45 + Math.sin(cat.ragdollAngle) * 180;
        ay = dy * centMag + cat.spinAngVel * dx * 45 + 1080;
      } else if (cat.grabZone === 'tail') {
        const swing = cat.ragdollAngle - Math.PI;
        const dx = Math.sin(swing);
        const dy = Math.cos(swing);
        const centMag = cat.centrifugalPull * 1800;
        ax = dx * centMag - cat.spinAngVel * dy * 35 + Math.sin(clock * 8 + i) * 80;
        ay = dy * centMag + cat.spinAngVel * dx * 35 + 800;
      } else {
        ax = -f * 140 + Math.sin(clock * 5 + i * 0.7) * 160;
        ay = 740;
      }
    } else if (cat.state === 'wall_splat' || cat.state === 'wall_slide') {
      ax = -cat.splatSide * 180 + Math.sin(clock * 6 + i) * 90;
      ay = 960;
    } else if (cat.state === 'climb_background') {
      ax = Math.sin(cat.climbPhase + i * 0.5) * 260;
      ay = 980;
    } else if (cat.state === 'falling' || cat.state === 'jump') {
      ax = -cat.vx * 1.15 - f * 180;
      ay = -220 - cat.vy * 0.3;
    } else if (
      (cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss') ||
      cat.guardingTrophy
    ) {
      ax = -f * (120 + t * 180);
      ay = -1350;
    } else if (cat.state === 'sleep' || cat.state === 'perch_lie') {
      if (cat.liePose === 'curled' || cat.liePose === 'loaf') {
        const sleepTwitch =
          cat.state === 'sleep' && Math.sin(clock * 0.5) > 0.92
            ? Math.sin(clock * 9) * 140 * t
            : 0;
        ax = f * (340 + t * 280) + sleepTwitch;
        ay = 240 - Math.sin(clock * 0.9 + t * 2.5) * 35;
      } else {
        ax = -f * 240 + Math.sin(clock * 1.1 - t * 3.1) * (80 + t * 110);
        ay = 280 - t * 150;
      }
    } else if (
      cat.state === 'rat_stalk' ||
      cat.state === 'sneak_attack' ||
      cat.state === 'jump_prep'
    ) {
      ax = -f * 520;
      ay = 140 + Math.sin(clock * 12 - t * 4.5) * (t > 0.45 ? 460 : 65);
    } else if (cat.annoyedTimer > 0 || cat.state === 'vengeance') {
      ax = -f * 320 + Math.sin(clock * 11 - t * 3.2) * (580 * (0.4 + t));
      ay = -340 - Math.cos(clock * 8 - t * 2.1) * 220;
    } else if (
      cat.state === 'walk' ||
      cat.state === 'run' ||
      cat.state === 'rat_chase' ||
      cat.state === 'return_viewport' ||
      cat.state === 'carrying_mouse' ||
      cat.state === 'snow_play'
    ) {
      const speedFactor = cat.state === 'walk' || cat.state === 'carrying_mouse' ? 1 : 1.45;
      ax = -f * 360 * speedFactor;
      ay = -440 + Math.sin(cat.walkPhase * 1.2 - t * 2.6) * 210;
    } else if (cat.state === 'petted') {
      ax = -f * 140 + Math.sin(clock * 3.6 - t * 2.4) * 220;
      ay = -840 - t * 220;
    } else if (cat.state === 'landing_shake') {
      ax = Math.sin(clock * 34 + i * 0.8) * 950;
      ay = -280;
    } else if (cat.state === 'stretch_yawn') {
      ax = -f * 120;
      ay = -1050;
    } else {
      const swishSpeed = cat.state === 'eye_react' ? 6.5 : 2.1;
      const swishAmp = cat.state === 'eye_react' ? 420 : 210;
      ax = -f * 260 + Math.sin(clock * swishSpeed - t * 3.0) * (swishAmp * (0.4 + t));
      ay = -260 - Math.cos(clock * swishSpeed * 0.7 - t * 2.1) * 140;
    }

    node.px = node.x;
    node.py = node.y;
    node.x += vx + ax * dtSq;
    node.y += vy + ay * dtSq;
  }

  // Iterative rigid distance relaxation + floor keep-out
  const iterations = 16;
  for (let iter = 0; iter < iterations; iter++) {
    tail[0].x = pelvis.x;
    tail[0].y = pelvis.y;

    if (isTailGrabbed) {
      tail[grabIdx].x = cat.grabPoint.x;
      tail[grabIdx].y = cat.grabPoint.y;
    }

    const startSeg = isTailGrabbed ? grabIdx : 0;
    for (let i = startSeg; i < n - 1; i++) {
      const a = tail[i];
      const b = tail[i + 1];
      const aPinned = i === 0 || (isTailGrabbed && i === grabIdx);

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const diff = (d - TAIL_SEG_LEN) / d;

      if (aPinned) {
        b.x -= dx * diff;
        b.y -= dy * diff;
      } else {
        a.x += dx * diff * 0.5;
        a.y += dy * diff * 0.5;
        b.x -= dx * diff * 0.5;
        b.y -= dy * diff * 0.5;
      }
    }

    for (let i = startSeg + 1; i < n; i++) {
      if (tail[i].y > floorY + 6) {
        tail[i].y = floorY + 6;
      }
    }
  }

  // Final mathematically exact rigid anchor & segment length enforcement
  enforceTailHardAnchorAndRigidChain(cat, pelvis);
}

function updateCatBBox(cat: CatRuntime, vw: number, vh: number): void {
  const parts = computePartPositions(cat);

  let minX = Math.min(
    parts.bodyCenter.x - 32,
    parts.headCenter.x - 24,
    parts.buttPos.x - 20
  );
  let maxX = Math.max(
    parts.bodyCenter.x + 32,
    parts.headCenter.x + 24,
    parts.buttPos.x + 20
  );
  let minY = Math.min(
    parts.bodyCenter.y - 24,
    parts.headCenter.y - 26,
    parts.scruffPos.y - 16
  );
  let maxY = Math.max(
    cat.y + 8,
    parts.bodyCenter.y + 24,
    parts.headCenter.y + 22,
    parts.buttPos.y + 18
  );

  for (let i = 0; i < cat.tail.length; i++) {
    const t = cat.tail[i];
    if (t.x - 14 < minX) minX = t.x - 14;
    if (t.x + 14 > maxX) maxX = t.x + 14;
    if (t.y - 14 < minY) minY = t.y - 14;
    if (t.y + 14 > maxY) maxY = t.y + 14;
  }

  if (cat.state === 'grabbed') {
    minX = Math.min(minX, cat.grabPoint.x - 20);
    maxX = Math.max(maxX, cat.grabPoint.x + 20);
    minY = Math.min(minY, cat.grabPoint.y - 20);
    maxY = Math.max(maxY, cat.grabPoint.y + 20);
  }

  const left = clamp(minX, 0, Math.max(0, vw - 56));
  const top = clamp(minY, 0, Math.max(0, vh - 48));
  const right = clamp(maxX, left + 56, vw);
  const bottom = clamp(maxY, top + 48, vh);

  cat.bbox = {
    left,
    top,
    width: Math.max(56, right - left),
    height: Math.max(48, bottom - top),
  };
}

/**
 * Initiates brief crouch anticipation (`jump_prep`, ~0.13s) before launching
 * a real ballistic parabolic jump under downward GRAVITY.
 */
function requestJumpTo(
  cat: CatRuntime,
  targetX: number,
  targetY: number,
  targetNodeId: string | null,
  boostFactor = 1.0
): void {
  const aux = getAux(cat);
  aux.pendingJumpTargetX = targetX;
  aux.pendingJumpTargetY = targetY;
  aux.pendingJumpTargetNodeId = targetNodeId;
  aux.pendingJumpBoost = boostFactor;
  aux.pendingEdgeDrop = false;

  cat.vx = 0;
  if (Math.abs(targetX - cat.x) > 4) {
    cat.facing = targetX >= cat.x ? 1 : -1;
  }
  cat.jumpPrepTimer = JUMP_PREP_DURATION;
  cat.state = 'jump_prep';
  cat.stateTimer = 0;
  cat.stateDuration = JUMP_PREP_DURATION;
}

function executeBallisticJump(cat: CatRuntime): void {
  const aux = getAux(cat);
  const targetX = aux.pendingJumpTargetX;
  const targetY = aux.pendingJumpTargetY;
  const targetNodeId = aux.pendingJumpTargetNodeId;
  const boostFactor = aux.pendingJumpBoost;

  const dx = targetX - cat.x;
  const dy = targetY - cat.y;
  const dist = Math.hypot(dx, dy);
  const flightTime = clamp(dist / 360, 0.38, 0.78);

  let vx = dx / flightTime;
  let vy = ((dy - 0.5 * GRAVITY * flightTime * flightTime) / flightTime) * boostFactor;

  if (vy > -280) {
    vy = Math.min(vy, -310 - Math.min(180, Math.abs(dx) * 0.35));
  }
  vy = clamp(vy, -1080, -260);
  vx = clamp(vx, -560, 560);

  cat.vx = vx;
  cat.vy = vy;
  syncFacingToVx(cat, 6);

  if (cat.perchedNodeId && cat.perchedNodeId !== targetNodeId) {
    aux.ignoreSurfaceId = cat.perchedNodeId;
    aux.ignoreSurfaceTimer = 0.45;
  }
  cat.perchedNodeId = null;
  cat.targetX = targetX;
  cat.targetY = targetY;
  cat.targetNodeId = targetNodeId;
  aux.lastJumpTargetNodeId = targetNodeId;
  aux.lastJumpTargetX = targetX;
  aux.lastJumpTargetY = targetY;

  cat.state = 'jump';
  cat.stateTimer = 0;
  cat.stateDuration = 2.2;
  cat.squashX = 0.82;
  cat.squashY = 1.24;
}

function startEdgeWalkToDrop(
  cat: CatRuntime,
  card: SurfaceRect,
  desiredDropX: number
): void {
  const aux = getAux(cat);
  const leftEdge = card.left + 26;
  const rightEdge = card.right - 26;
  const edgeX =
    Math.abs(desiredDropX - leftEdge) <= Math.abs(desiredDropX - rightEdge)
      ? leftEdge
      : rightEdge;

  aux.pendingEdgeDrop = true;
  aux.pendingEdgeDropX = desiredDropX;

  if (Math.abs(cat.x - edgeX) <= 14) {
    cat.vx = 0;
    cat.facing = desiredDropX >= cat.x ? 1 : -1;
    cat.state = 'edge_look';
    cat.stateTimer = 0;
    cat.stateDuration = randRange(0.32, 0.52);
  } else {
    cat.state = 'walk';
    cat.targetX = edgeX;
    cat.targetY = card.top;
    cat.targetNodeId = card.id;
    cat.vx = edgeX >= cat.x ? 78 : -78;
    syncFacingToVx(cat);
    cat.stateTimer = 0;
    cat.stateDuration = 4.5;
  }
}

function startBackgroundClimb(
  cat: CatRuntime,
  targetX: number,
  targetY: number,
  targetNodeId: string | null,
  forVengeance: boolean
): void {
  const aux = getAux(cat);
  aux.pendingEdgeDrop = false;
  cat.perchedNodeId = null;
  cat.targetNodeId = targetNodeId;
  cat.climbTargetX = targetX;
  cat.climbTargetY = targetY;
  cat.climbTargetNodeId = targetNodeId;
  cat.climbForVengeance = forVengeance;
  cat.climbPhase = 0;
  cat.vx = 0;
  cat.vy = -85;
  cat.state = 'climb_background';
  cat.stateTimer = 0;
  cat.stateDuration = 9.0;
  aux.scratchSpawnTimer = 0.06;
}

function findReachableCard(
  cat: CatRuntime,
  surfaces: SurfaceRect[]
): SurfaceRect | null {
  const candidates: SurfaceRect[] = [];
  for (let i = 0; i < surfaces.length; i++) {
    const s = surfaces[i];
    if (s.id === cat.perchedNodeId) continue;
    const cx = (s.left + s.right) * 0.5;
    const dx = Math.abs(cx - cat.x);
    const dy = cat.y - s.top;
    if (dx <= 480 && dy >= -260 && dy <= 440 && s.width >= 110) {
      candidates.push(s);
    }
  }
  if (candidates.length === 0) return null;

  candidates.sort((a, b) => {
    const da = Math.hypot((a.left + a.right) * 0.5 - cat.x, a.top - cat.y);
    const db = Math.hypot((b.left + b.right) * 0.5 - cat.x, b.top - cat.y);
    return da - db;
  });
  const topPool = candidates.slice(0, Math.min(3, candidates.length));
  return pickRandom(topPool);
}

function nextLiePose(cat: CatRuntime): LiePose {
  const aux = getAux(cat);
  aux.liePoseCursor = (aux.liePoseCursor + 1) % LIE_POSES.length;
  return LIE_POSES[aux.liePoseCursor];
}

function enterStableSleep(cat: CatRuntime): void {
  const aux = getAux(cat);
  aux.pendingEdgeDrop = false;
  cat.state = 'sleep';
  cat.liePose = nextLiePose(cat);
  cat.vx = 0;
  cat.vy = 0;
  cat.stateTimer = 0;
  cat.stateDuration = randRange(40, 90);
  aux.snowImprintThrottle = 0;

  if (cat.perchedNodeId && snowBridge.isEnabled()) {
    snowBridge.carveImprint(cat.perchedNodeId, cat.x, 56);
    aux.snowImprintThrottle = 10.0;
  }
}

function enterStretchBeforeSleep(cat: CatRuntime): void {
  const aux = getAux(cat);
  aux.pendingEdgeDrop = false;
  cat.state = 'stretch_yawn';
  cat.vx = 0;
  cat.vy = 0;
  cat.stateTimer = 0;
  cat.stateDuration = 1.65;
}

function tryStartSnowPlay(cat: CatRuntime): boolean {
  if (!snowBridge.isEnabled() || cat.snowPlayCooldown > 0) return false;
  const flakes = snowBridge.getFlakes();
  if (flakes.length === 0) return false;

  let best = null as (typeof flakes)[number] | null;
  let bestScore = Infinity;
  for (let i = 0; i < flakes.length; i++) {
    const fl = flakes[i];
    const dx = Math.abs(fl.x - cat.x);
    const dy = cat.y - fl.y;
    if (dx <= 260 && dy >= 14 && dy <= 210 && fl.y > 36) {
      const score = dx + dy * 0.7;
      if (score < bestScore) {
        bestScore = score;
        best = fl;
      }
    }
  }

  if (!best) return false;

  cat.state = 'snow_play';
  cat.stateTimer = 0;
  cat.stateDuration = randRange(4.5, 8.0);
  cat.snowTargetFlakeId = best.id;
  cat.snowTargetPos = { x: best.x, y: best.y };
  cat.swatProgress = 0;
  return true;
}

/**
 * Safe floor contact helper: NEVER teleports `cat.y` to `floorY`!
 * - Clamps only when already within 4px of `floorY`.
 * - If above `floorY`, enters gravity-driven `'falling'` smoothly.
 * - If below `floorY` (e.g., viewport shrunk), glides up smoothly without snapping.
 */
function ensureFloorContactOrFall(
  cat: CatRuntime,
  floorY: number,
  dt: number
): boolean {
  if (Math.abs(cat.y - floorY) <= 4) {
    cat.y = floorY;
    return true;
  }
  if (cat.y < floorY - 4) {
    cat.state = 'falling';
    cat.vy = Math.max(0, cat.vy);
    cat.stateTimer = 0;
    return false;
  }
  // Below floor (e.g. window resized shorter): glide smoothly upward
  cat.y = Math.max(floorY, cat.y - 240 * dt);
  return true;
}

function chooseNextAutonomousAction(
  cat: CatRuntime,
  vw: number,
  vh: number,
  surfaces: SurfaceRect[]
): void {
  const floorY = vh - FLOOR_MARGIN;

  if (snowBridge.isEnabled() && cat.snowPlayCooldown <= 0 && Math.random() < 0.28) {
    if (tryStartSnowPlay(cat)) return;
  }

  // Perched on a workspace card
  if (cat.perchedNodeId) {
    const card = surfaces.find((s) => s.id === cat.perchedNodeId);
    if (!card) {
      cat.perchedNodeId = null;
      cat.state = 'falling';
      cat.vy = 0;
      cat.stateTimer = 0;
      return;
    }

    const r = Math.random();
    if (r < 0.32 && cat.state !== 'sleep' && cat.state !== 'perch_lie') {
      enterStretchBeforeSleep(cat);
      return;
    }

    if (r < 0.46 && cat.state !== 'perch_lie') {
      cat.state = 'perch_lie';
      cat.liePose = nextLiePose(cat);
      cat.stateTimer = 0;
      cat.stateDuration = randRange(8.0, 15.0);
      if (snowBridge.isEnabled()) {
        snowBridge.carveImprint(cat.perchedNodeId, cat.x, 56);
      }
      return;
    }

    if (r < 0.62 && card.width >= 160) {
      const targetX = randRange(card.left + 32, card.right - 32);
      if (Math.abs(targetX - cat.x) > 24) {
        cat.state = 'walk';
        cat.targetX = targetX;
        cat.targetY = card.top;
        cat.targetNodeId = card.id;
        cat.vx = targetX >= cat.x ? 74 : -74;
        syncFacingToVx(cat);
        cat.stateTimer = 0;
        cat.stateDuration = randRange(2.5, 5.0);
        return;
      }
    }

    if (r < 0.80) {
      const otherCard = findReachableCard(cat, surfaces);
      if (otherCard) {
        const tx = randRange(otherCard.left + 36, otherCard.right - 36);
        cat.jumpAttempts = 0;
        if (cat.y - otherCard.top > 300) {
          startBackgroundClimb(cat, tx, otherCard.top, otherCard.id, false);
        } else {
          requestJumpTo(cat, tx, otherCard.top, otherCard.id);
        }
        return;
      }
    }

    if (r < 0.93) {
      // Smooth card exit: walk to card edge -> brief edge_look -> ballistic jump/drop!
      const dropX = clamp(
        cat.x + (Math.random() < 0.5 ? -1 : 1) * randRange(90, 180),
        WALL_MARGIN + 20,
        vw - WALL_MARGIN - 20
      );
      cat.jumpAttempts = 0;
      startEdgeWalkToDrop(cat, card, dropX);
      return;
    }

    cat.state = 'idle_sit';
    cat.sitPose = pickRandom(SIT_POSES);
    cat.stateTimer = 0;
    cat.stateDuration = randRange(4.0, 8.0);
    return;
  }

  // On viewport floor
  const r = Math.random();

  if (r < 0.30) {
    const card = findReachableCard(cat, surfaces);
    if (card) {
      const tx = randRange(card.left + 36, card.right - 36);
      cat.jumpAttempts = 0;
      if (cat.y - card.top > 300) {
        startBackgroundClimb(cat, tx, card.top, card.id, false);
      } else {
        requestJumpTo(cat, tx, card.top, card.id);
      }
      return;
    }
  }

  if (r < 0.58) {
    const span = Math.min(340, vw * 0.45);
    const tx = clamp(
      cat.x + randRange(-span, span),
      WALL_MARGIN + 24,
      vw - WALL_MARGIN - 24
    );
    if (Math.abs(tx - cat.x) > 36) {
      cat.state = 'walk';
      cat.targetX = tx;
      cat.targetY = floorY;
      cat.targetNodeId = null;
      cat.vx = tx >= cat.x ? 74 : -74;
      syncFacingToVx(cat);
      cat.stateTimer = 0;
      cat.stateDuration = randRange(3.0, 7.0);
      return;
    }
  }

  if (r < 0.70) {
    const tx = clamp(
      cat.x + (Math.random() < 0.5 ? -1 : 1) * randRange(160, 380),
      WALL_MARGIN + 28,
      vw - WALL_MARGIN - 28
    );
    if (Math.abs(tx - cat.x) > 70) {
      cat.state = 'run';
      cat.targetX = tx;
      cat.targetY = floorY;
      cat.targetNodeId = null;
      cat.vx = tx >= cat.x ? 168 : -168;
      syncFacingToVx(cat);
      cat.stateTimer = 0;
      cat.stateDuration = randRange(1.8, 3.6);
      return;
    }
  }

  if (r < 0.82) {
    enterStretchBeforeSleep(cat);
    return;
  }

  if (r < 0.92) {
    cat.state = 'idle_sit';
    cat.sitPose = pickRandom(SIT_POSES);
    cat.stateTimer = 0;
    cat.stateDuration = randRange(4.0, 8.5);
    return;
  }

  cat.state = 'idle_stand';
  cat.stateTimer = 0;
  cat.stateDuration = randRange(2.0, 4.2);
}

function spawnRat(
  cat: CatRuntime,
  vw: number,
  vh: number,
  surfaces: SurfaceRect[]
): void {
  const floorY = vh - FLOOR_MARGIN;
  const wideCards = surfaces.filter((s) => s.width >= 180 && s.top >= 80);
  const spawnOnCard = wideCards.length > 0 && Math.random() < 0.32;

  if (spawnOnCard) {
    const card = pickRandom(wideCards);
    const fromLeft = Math.random() < 0.5;
    const facing: 1 | -1 = fromLeft ? 1 : -1;
    cat.rat = {
      active: true,
      x: fromLeft ? card.left + 12 : card.right - 12,
      y: card.top,
      vx: facing * randRange(65, 95),
      vy: 0,
      facing,
      runPhase: 0,
      fleeing: false,
      tailWave: 0,
      nodeId: card.id,
      createdAt: Date.now(),
      opacity: 1,
    };
  } else {
    const fromLeft = Math.random() < 0.5;
    const facing: 1 | -1 = fromLeft ? 1 : -1;
    cat.rat = {
      active: true,
      x: fromLeft ? -26 : vw + 26,
      y: floorY,
      vx: facing * randRange(96, 132),
      vy: 0,
      facing,
      runPhase: 0,
      fleeing: false,
      tailWave: 0,
      nodeId: null,
      createdAt: Date.now(),
      opacity: 1,
    };
  }

  cat.nextRatCooldown = randRange(32, 52);

  if (
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'jump_prep' &&
    cat.state !== 'jump' &&
    cat.state !== 'petted' &&
    cat.state !== 'sleep' &&
    cat.state !== 'vengeance' &&
    cat.state !== 'wall_splat' &&
    cat.state !== 'wall_slide' &&
    cat.state !== 'carrying_mouse' &&
    cat.state !== 'eating_mouse'
  ) {
    if (cat.rat.nodeId && cat.perchedNodeId !== cat.rat.nodeId) {
      const targetCard = surfaces.find((s) => s.id === cat.rat.nodeId);
      if (targetCard) {
        const tx = clamp(cat.rat.x, targetCard.left + 32, targetCard.right - 32);
        requestJumpTo(cat, tx, targetCard.top, targetCard.id);
        return;
      }
    } else if (!cat.rat.nodeId && cat.perchedNodeId) {
      const landX = clamp(
        cat.x + (cat.rat.x >= cat.x ? 90 : -90),
        WALL_MARGIN + 24,
        vw - WALL_MARGIN - 24
      );
      requestJumpTo(cat, landX, floorY, null);
      return;
    }

    cat.state = 'rat_stalk';
    cat.stateTimer = 0;
    cat.stateDuration = randRange(1.0, 1.6);
    cat.facing = cat.rat.x >= cat.x ? 1 : -1;
  }
}

function updateRatEntity(
  cat: CatRuntime,
  dt: number,
  vw: number,
  vh: number,
  surfaces: SurfaceRect[]
): void {
  const floorY = vh - FLOOR_MARGIN;
  const rat = cat.rat;

  if (!rat.active) {
    cat.nextRatCooldown -= dt;
    if (
      cat.nextRatCooldown <= 0 &&
      cat.state !== 'grabbed' &&
      cat.state !== 'falling' &&
      cat.state !== 'petted' &&
      cat.state !== 'sleep' &&
      cat.state !== 'vengeance' &&
      cat.state !== 'carrying_mouse' &&
      cat.state !== 'eating_mouse'
    ) {
      spawnRat(cat, vw, vh, surfaces);
    }
    return;
  }

  // Live mouse 3-minute TTL with smooth 1.5s fade-out
  const nowMs = Date.now();
  if (!rat.createdAt) rat.createdAt = nowMs;
  const ratAge = nowMs - rat.createdAt;
  if (ratAge >= MOUSE_TTL_MS) {
    const fadeProgress = (ratAge - MOUSE_TTL_MS) / MOUSE_FADE_MS;
    if (fadeProgress >= 1) {
      rat.active = false;
      rat.nodeId = null;
      rat.opacity = 1;
      cat.nextRatCooldown = randRange(24, 42);
      return;
    }
    rat.opacity = clamp(1 - fadeProgress, 0, 1);
  } else {
    rat.opacity = 1;
  }

  if (rat.nodeId) {
    const card = surfaces.find((s) => s.id === rat.nodeId);
    if (!card) {
      rat.nodeId = null;
    } else {
      rat.y = card.top;
      if (rat.x < card.left + 14) {
        rat.facing = 1;
        rat.x = card.left + 14;
      } else if (rat.x > card.right - 14) {
        rat.facing = -1;
        rat.x = card.right - 14;
      }
      if (rat.fleeing) {
        rat.nodeId = null;
        rat.vy = -120;
      }
    }
  }

  if (rat.fleeing) {
    rat.vx = lerp(rat.vx, rat.facing * 340, dt * 8);
  } else {
    const baseSpeed = rat.nodeId ? 76 : 112;
    rat.vx = lerp(rat.vx, rat.facing * baseSpeed, dt * 4);
  }

  rat.x += rat.vx * dt;

  if (!rat.nodeId) {
    if (rat.y < floorY || rat.vy < 0) {
      rat.vy += GRAVITY * 0.85 * dt;
      rat.y += rat.vy * dt;
      if (rat.y >= floorY) {
        rat.y = floorY;
        rat.vy = 0;
      }
    } else {
      rat.y = floorY;
    }
  }

  rat.runPhase += dt * (rat.fleeing ? 26 : 15);
  rat.tailWave += dt * (rat.fleeing ? 18 : 10);

  if (rat.x < -55 || rat.x > vw + 55) {
    rat.active = false;
    rat.fleeing = false;
    rat.nodeId = null;
    if (
      cat.state === 'rat_stalk' ||
      cat.state === 'rat_chase' ||
      cat.state === 'rat_swat'
    ) {
      cat.state = 'idle_sit';
      cat.sitPose = 'tidy';
      cat.stateTimer = 0;
      cat.stateDuration = randRange(3.5, 6.5);
    }
  }
}

function updateScratchMarks(cat: CatRuntime, dt: number): void {
  if (cat.scratchMarks.length === 0) return;
  for (let i = cat.scratchMarks.length - 1; i >= 0; i--) {
    cat.scratchMarks[i].life -= dt;
    if (cat.scratchMarks[i].life <= 0) {
      cat.scratchMarks.splice(i, 1);
    }
  }
}

function updateTrophyPilePosition(
  cat: CatRuntime,
  vw: number,
  vh: number,
  surfaces: SurfaceRect[]
): void {
  const pile = cat.trophyPile;
  if (!pile) return;
  const floorY = vh - FLOOR_MARGIN;

  // Enforce 3-minute TTL (180,000ms) + 1.5s fade-out and soft cap (12 mice, oldest fade first)
  const nowMs = Date.now();
  let removedAny = false;

  // Count non-fading mice and trigger fade on oldest if over MAX_TROPHY_MICE
  const nonFading = pile.mice.filter((m) => !m.fadingOut);
  if (nonFading.length > MAX_TROPHY_MICE) {
    const overflow = nonFading.length - MAX_TROPHY_MICE;
    for (let i = 0; i < overflow; i++) {
      nonFading[i].fadingOut = true;
      nonFading[i].fadeStartAt = nowMs;
    }
  }

  for (let i = pile.mice.length - 1; i >= 0; i--) {
    const m = pile.mice[i];
    if (!m.createdAt) m.createdAt = nowMs;
    if (!m.fadingOut && nowMs - m.createdAt >= MOUSE_TTL_MS) {
      m.fadingOut = true;
      m.fadeStartAt = m.createdAt + MOUSE_TTL_MS;
    }
    if (m.fadingOut) {
      const startAt = m.fadeStartAt ?? nowMs;
      const p = clamp((nowMs - startAt) / MOUSE_FADE_MS, 0, 1);
      m.opacity = 1 - p;
      if (p >= 1) {
        pile.mice.splice(i, 1);
        removedAny = true;
      }
    } else {
      m.opacity = 1;
    }
  }

  if (removedAny) {
    pile.count = pile.mice.length;
    if (pile.mice.length === 0) {
      saveTrophyPile(null);
      cat.trophyPile = null;
      cat.guardingTrophy = false;
      return;
    }
    saveTrophyPile(pile);
  }

  if (pile.nodeId) {
    const card = surfaces.find((s) => s.id === pile.nodeId);
    if (card) {
      pile.y = card.top;
      pile.x = clamp(pile.x, card.left + 26, card.right - 26);
    } else {
      pile.nodeId = null;
      pile.y = floorY;
      pile.x = clamp(pile.x, 60, vw - 60);
    }
  } else {
    pile.y = floorY;
    pile.x = clamp(pile.x, 60, vw - 60);
  }
}

function updateProceduralPoseBlends(cat: CatRuntime, dt: number, clock: number): void {
  const targetLie = cat.state === 'perch_lie' || cat.state === 'sleep' ? 1 : 0;
  const targetSit =
    cat.state === 'idle_sit' ||
    cat.state === 'petted' ||
    cat.state === 'eye_react' ||
    cat.state === 'eating_mouse'
      ? 1
      : 0;
  const targetCrouch =
    cat.state === 'rat_stalk' ||
    (cat.state === 'sneak_attack' && cat.sneakPhase !== 'pounce')
      ? 1
      : cat.state === 'jump_prep'
        ? 0.85
        : cat.state === 'edge_look'
          ? 0.42
          : cat.state === 'vengeance' && Math.abs(cat.mouse.x - cat.x) < 120
            ? 0.35
            : 0;
  const targetClimb = cat.state === 'climb_background' ? 1 : 0;
  const targetSplat = cat.state === 'wall_splat' || cat.state === 'wall_slide' ? 1 : 0;

  let targetArch = 0;
  let targetYawn = 0;
  if (cat.state === 'stretch_yawn') {
    const p = clamp(cat.stateTimer / Math.max(0.2, cat.stateDuration), 0, 1);
    targetArch =
      p < 0.45
        ? Math.sin((p / 0.45) * Math.PI) * 0.9
        : -Math.sin(((p - 0.45) / 0.55) * Math.PI) * 0.65;
    targetYawn = Math.sin(clamp((p - 0.2) / 0.6, 0, 1) * Math.PI);
  } else if (
    (cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss') ||
    cat.guardingTrophy
  ) {
    targetArch = 0.95;
  } else if (cat.state === 'vengeance' || cat.state === 'rat_chase') {
    targetArch = 0.25;
  }

  let targetButtWiggle = 0;
  if (cat.state === 'sneak_attack' && cat.sneakPhase === 'wiggle') {
    targetButtWiggle = Math.sin(clock * 24);
  } else if (cat.state === 'rat_stalk') {
    targetButtWiggle = Math.sin(clock * 16) * 0.65;
  }

  cat.poseLie = damp(cat.poseLie, targetLie, 7.5, dt);
  cat.poseSit = damp(cat.poseSit, targetSit, 8.5, dt);
  cat.poseCrouch = damp(cat.poseCrouch, targetCrouch, 14.0, dt);
  cat.poseClimb = damp(cat.poseClimb, targetClimb, 12.0, dt);
  cat.poseSplat = damp(cat.poseSplat, targetSplat, 15.0, dt);
  cat.spineArch = damp(cat.spineArch, targetArch, 9.0, dt);
  cat.yawnAmount = damp(cat.yawnAmount, targetYawn, 11.0, dt);
  cat.buttWiggle =
    targetButtWiggle !== 0
      ? targetButtWiggle
      : damp(cat.buttWiggle, 0, 12.0, dt);

  if (cat.state !== 'eating_mouse' && cat.fullBelly > 0) {
    cat.fullBelly = Math.max(0, cat.fullBelly - dt / 120);
  }
}

export function stepCatSimulation(
  cat: CatRuntime,
  dt: number,
  vw: number,
  vh: number,
  surfaces: SurfaceRect[]
): void {
  const safeDt = clamp(dt, 0.0001, 0.05);
  const safeW = Math.max(320, vw || 1280);
  const safeH = Math.max(240, vh || 800);
  const floorY = safeH - FLOOR_MARGIN;
  const aux = getAux(cat);
  aux.clock += safeDt;

  cat.scale = 1.0;

  // Global timers & ambient phases
  cat.stateTimer += safeDt;
  cat.eyePokeCooldown = Math.max(0, cat.eyePokeCooldown - safeDt);
  cat.recentPetGraceTimer = Math.max(0, cat.recentPetGraceTimer - safeDt);
  cat.dizzyTimer = Math.max(0, cat.dizzyTimer - safeDt);
  cat.annoyedTimer = Math.max(0, cat.annoyedTimer - safeDt);
  cat.snowPlayCooldown = Math.max(0, cat.snowPlayCooldown - safeDt);
  aux.snowBrushThrottle = Math.max(0, aux.snowBrushThrottle - safeDt);
  aux.snowImprintThrottle = Math.max(0, aux.snowImprintThrottle - safeDt);
  aux.snowHopCooldown = Math.max(0, aux.snowHopCooldown - safeDt);

  if (aux.ignoreSurfaceTimer > 0) {
    aux.ignoreSurfaceTimer = Math.max(0, aux.ignoreSurfaceTimer - safeDt);
    if (aux.ignoreSurfaceTimer === 0) {
      aux.ignoreSurfaceId = null;
    }
  }

  if (aux.pendingVengeance) {
    aux.vengeanceElapsed += safeDt;
    if (aux.vengeanceElapsed >= 14.0) {
      aux.pendingVengeance = false;
      aux.vengeanceElapsed = 0;
    }
  }

  const breathSpeed =
    cat.state === 'sleep'
      ? 1.35
      : cat.state === 'perch_lie'
        ? 1.75
        : 2.6;
  cat.breathPhase += safeDt * breathSpeed;
  cat.whiskerPhase += safeDt * (2.2 + cat.purrIntensity * 4.5);
  cat.purrWavePhase += safeDt * (6.5 + cat.purrIntensity * 8.0);

  if (cat.bubbleTimer > 0) {
    cat.bubbleTimer = Math.max(0, cat.bubbleTimer - safeDt);
    if (cat.bubbleTimer === 0) {
      cat.bubbleText = '';
    }
  }

  // Smooth squash & stretch recovery (except during jump_prep crouch anticipation)
  if (cat.state !== 'jump_prep') {
    cat.squashX = damp(cat.squashX, 1, 11, safeDt);
    cat.squashY = damp(cat.squashY, 1, 11, safeDt);
  }

  updateScratchMarks(cat, safeDt);
  updateTrophyPilePosition(cat, safeW, safeH, surfaces);

  // Blinking state machine
  if (aux.blinkProgress >= 0) {
    aux.blinkProgress += safeDt / 0.16;
    if (aux.blinkProgress >= 1) {
      aux.blinkProgress = -1;
      cat.blinkAmount = 0;
      cat.blinkTimer = randRange(2.4, 5.8);
    } else {
      cat.blinkAmount = Math.sin(aux.blinkProgress * Math.PI);
    }
  } else {
    cat.blinkTimer -= safeDt;
    if (cat.blinkTimer <= 0) {
      aux.blinkProgress = 0;
    }
    cat.blinkAmount = 0;
  }

  // Left-ear flick animation
  if (aux.earFlickProgress >= 0) {
    aux.earFlickProgress += safeDt / 0.22;
    if (aux.earFlickProgress >= 1) {
      aux.earFlickProgress = -1;
      cat.earFlickAmount = 0;
      cat.earFlickTimer = randRange(3.5, 9.2);
    } else {
      cat.earFlickAmount = Math.sin(aux.earFlickProgress * Math.PI);
    }
  } else {
    cat.earFlickTimer -= safeDt;
    if (cat.earFlickTimer <= 0) {
      aux.earFlickProgress = 0;
    }
    cat.earFlickAmount = 0;
  }

  updateRatEntity(cat, safeDt, safeW, safeH, surfaces);

  const mouseInViewport =
    cat.mouse.x > 20 &&
    cat.mouse.x < safeW - 20 &&
    cat.mouse.y > 40 &&
    cat.mouse.y < safeH - 8;
  if (cat.mouseSpeed < 6 && mouseInViewport) {
    cat.cursorIdleTimer += safeDt;
  } else if (cat.mouseSpeed >= 12) {
    cat.cursorIdleTimer = 0;
  }

  // --- Off-screen Auto-Return (>= 3.0s outside [16..vw-16, 16..vh]) — ZERO teleports! ---
  if (cat.state !== 'grabbed' && cat.state !== 'return_viewport') {
    const isOffscreen =
      cat.x < 16 || cat.x > safeW - 16 || cat.y < 16 || cat.y > safeH;
    if (isOffscreen) {
      cat.offscreenTimer += safeDt;
      if (cat.offscreenTimer >= OFFSCREEN_RETURN_THRESHOLD) {
        cat.offscreenTimer = 0;
        const prevCardId = cat.perchedNodeId;
        if (prevCardId) {
          aux.ignoreSurfaceId = prevCardId;
          aux.ignoreSurfaceTimer = 0.5;
        }
        cat.perchedNodeId = null;
        cat.targetNodeId = null;
        cat.splatNodeId = null;
        aux.pendingEdgeDrop = false;
        cat.targetX = clamp(
          cat.x < safeW * 0.5 ? safeW * 0.26 : safeW * 0.74,
          84,
          safeW - 84
        );
        cat.targetY = floorY;

        if (cat.y < floorY - 10) {
          // Smoothly fall via gravity while moving horizontally toward viewport!
          aux.pendingReturnViewport = true;
          cat.state = 'falling';
          cat.vx = cat.targetX >= cat.x ? 220 : -220;
          cat.vy = 0;
          syncFacingToVx(cat);
          cat.stateTimer = 0;
          cat.stateDuration = 4.0;
        } else {
          // Smoothly run back into viewport (no instant x/y snap!)
          aux.pendingReturnViewport = false;
          cat.state = 'return_viewport';
          cat.stateTimer = 0;
          cat.stateDuration = 6.0;
          cat.vx = cat.targetX >= cat.x ? 250 : -250;
          syncFacingToVx(cat);
        }
      }
    } else {
      cat.offscreenTimer = Math.max(0, cat.offscreenTimer - safeDt * 2);
    }
  } else {
    cat.offscreenTimer = 0;
  }

  const hoverInteractive =
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'jump_prep' &&
    cat.state !== 'jump' &&
    cat.state !== 'landing_shake' &&
    cat.state !== 'wall_splat' &&
    cat.state !== 'wall_slide' &&
    cat.state !== 'climb_background' &&
    cat.state !== 'return_viewport';

  if (hoverInteractive) {
    cat.hoverZone = hitTestCatZones(cat, cat.mouse.x, cat.mouse.y);
  } else {
    cat.hoverZone = 'none';
  }

  if (cat.hoverZone === 'pet') {
    cat.recentPetGraceTimer = PET_GRACE_DURATION;
  }

  // --- Trophy Pile Protective Guard ---
  cat.guardingTrophy = false;
  if (
    cat.trophyPile &&
    cat.trophyPile.count > 0 &&
    hoverInteractive &&
    cat.state !== 'sleep' &&
    cat.state !== 'vengeance' &&
    cat.state !== 'carrying_mouse' &&
    cat.state !== 'eating_mouse'
  ) {
    const distToPile = Math.hypot(
      cat.mouse.x - cat.trophyPile.x,
      cat.mouse.y - cat.trophyPile.y
    );
    if (distToPile <= 65) {
      cat.guardingTrophy = true;
      cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
      cat.furPuff = damp(cat.furPuff, 0.96, 14, safeDt);
      cat.annoyedTimer = Math.max(cat.annoyedTimer, 0.8);
      if (cat.bubbleTimer <= 0.1) {
        cat.bubbleText = 'Моё! Ш-ш-ш!';
        cat.bubbleTimer = 1.1;
      }
    }
  }

  // --- Cursor Hover Interactions (Inner-Pupil Eye-Poke -> Vengeance vs Generous Petting) ---
  if (hoverInteractive && !cat.guardingTrophy) {
    if (
      cat.hoverZone === 'eyes' &&
      cat.recentPetGraceTimer <= 0 &&
      cat.eyePokeCooldown <= 0 &&
      cat.state !== 'vengeance' &&
      cat.state !== 'eye_react' &&
      !(cat.state === 'sleep' && cat.liePose !== 'one_eye_doze')
    ) {
      enterVengeance(cat);
    } else if (
      cat.hoverZone === 'pet' &&
      cat.mouseSpeed > 12 &&
      cat.mouseSpeed < 640 &&
      cat.state !== 'vengeance' &&
      cat.state !== 'eye_react' &&
      cat.state !== 'rat_chase' &&
      cat.state !== 'rat_swat' &&
      cat.state !== 'carrying_mouse' &&
      cat.state !== 'eating_mouse'
    ) {
      cat.petAccum = Math.min(2.0, cat.petAccum + safeDt * 2.5);
      if (cat.state === 'sleep') {
        cat.purrIntensity = clamp(cat.purrIntensity + safeDt * 1.15, 0, 0.85);
      } else if (cat.petAccum >= 0.08 || cat.state === 'petted') {
        if (cat.state !== 'petted') {
          cat.state = 'petted';
          cat.stateTimer = 0;
          cat.vx = 0;
        }
        cat.stateDuration = 0.9;
        cat.stateTimer = 0;
        cat.purrIntensity = clamp(cat.purrIntensity + safeDt * 1.5, 0, 1);
      }
    } else {
      cat.petAccum = Math.max(0, cat.petAccum - safeDt * 1.6);
      if (cat.state !== 'petted') {
        cat.purrIntensity = Math.max(0, cat.purrIntensity - safeDt * 0.72);
      }
    }
  } else {
    cat.petAccum = 0;
    cat.purrIntensity = Math.max(0, cat.purrIntensity - safeDt * 2.2);
  }

  // --- Idle Cursor Sneak-Attack Trigger (>= 7.5s idle cursor) ---
  if (
    cat.cursorIdleTimer >= 7.5 &&
    !cat.guardingTrophy &&
    !cat.rat.active &&
    (cat.state === 'idle_sit' ||
      cat.state === 'idle_stand' ||
      cat.state === 'walk' ||
      cat.state === 'perch_lie') &&
    Math.abs(cat.mouse.y - cat.y) < 165 &&
    Math.abs(cat.mouse.x - cat.x) > 55 &&
    Math.abs(cat.mouse.x - cat.x) < 420
  ) {
    aux.pendingEdgeDrop = false;
    cat.state = 'sneak_attack';
    cat.sneakPhase = 'stalk';
    cat.stateTimer = 0;
    cat.stateDuration = 7.5;
    aux.sneakPhaseTimer = 0;
    aux.sneakPounceSwatDone = false;
    cat.swatProgress = 0;
    cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
  }

  // --- Card-Perching Live Riding (smooth drop on collapse/disappear!) ---
  let perchedRect: SurfaceRect | null = null;
  if (
    cat.perchedNodeId &&
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'jump' &&
    cat.state !== 'wall_splat' &&
    cat.state !== 'wall_slide' &&
    cat.state !== 'climb_background' &&
    cat.state !== 'return_viewport'
  ) {
    perchedRect = surfaces.find((s) => s.id === cat.perchedNodeId) || null;
    if (!perchedRect) {
      // Card disappeared / collapsed -> immediately fall from exact current (x, y)
      cat.perchedNodeId = null;
      aux.pendingEdgeDrop = false;
      cat.state = 'falling';
      cat.vy = 0;
      cat.stateTimer = 0;
    } else if (
      cat.state !== 'walk' &&
      cat.state !== 'run' &&
      cat.state !== 'rat_stalk' &&
      cat.state !== 'rat_chase' &&
      cat.state !== 'vengeance' &&
      cat.state !== 'sneak_attack' &&
      cat.state !== 'snow_play' &&
      cat.state !== 'carrying_mouse'
    ) {
      cat.x = clamp(
        perchedRect.left + cat.perchedRelX,
        perchedRect.left + 26,
        perchedRect.right - 26
      );
      cat.y = perchedRect.top;
      cat.perchedRelX = cat.x - perchedRect.left;
    } else {
      cat.y = perchedRect.top;
    }
  }

  // --- State Machine Step ---
  switch (cat.state) {
    case 'grabbed': {
      const instVx = clamp(
        (cat.grabPoint.x - aux.prevGrabPoint.x) / safeDt,
        -2800,
        2800
      );
      const instVy = clamp(
        (cat.grabPoint.y - aux.prevGrabPoint.y) / safeDt,
        -2800,
        2800
      );
      const velAlpha = 1 - Math.exp(-22 * safeDt);
      aux.prevGrabVel.x = aux.smoothGrabVel.x;
      aux.prevGrabVel.y = aux.smoothGrabVel.y;
      aux.smoothGrabVel.x = lerp(aux.smoothGrabVel.x, instVx, velAlpha);
      aux.smoothGrabVel.y = lerp(aux.smoothGrabVel.y, instVy, velAlpha);
      aux.prevGrabPoint.x = cat.grabPoint.x;
      aux.prevGrabPoint.y = cat.grabPoint.y;

      const gxAcc = clamp(
        (aux.smoothGrabVel.x - aux.prevGrabVel.x) / safeDt,
        -9500,
        9500
      );
      const gyAcc = clamp(
        (aux.smoothGrabVel.y - aux.prevGrabVel.y) / safeDt,
        -9500,
        9500
      );

      if (cat.grabZone === 'scruff') {
        const dx = Math.sin(cat.ragdollAngle);
        const dy = Math.cos(cat.ragdollAngle);
        const effLen = 58;
        const tangentialAcc = -(gxAcc * dy - gyAcc * dx) / effLen;
        const gravTorque = -(GRAVITY / effLen) * dx * 0.72;
        const angAcc =
          gravTorque - 1.85 * cat.ragdollAngVel + clamp(tangentialAcc, -95, 95);

        cat.ragdollAngVel = clamp(cat.ragdollAngVel + angAcc * safeDt, -32, 32);
        cat.ragdollAngle += cat.ragdollAngVel * safeDt;

        cat.spinAngVel = damp(cat.spinAngVel, cat.ragdollAngVel, 16, safeDt);
        cat.centrifugalPull = clamp((Math.abs(cat.spinAngVel) - 2.2) / 13, 0, 1);
        cat.centrifugalStretch = damp(
          cat.centrifugalStretch,
          cat.centrifugalPull,
          12,
          safeDt
        );

        const upwardPull =
          Math.max(0, -aux.smoothGrabVel.y * 0.014) +
          Math.max(0, -gyAcc * 0.0018) +
          cat.centrifugalStretch * 10;
        const targetStretch = clamp(15 + upwardPull, 14, 28);
        cat.scruffStretch = damp(cat.scruffStretch, targetStretch, 14, safeDt);

        const ndx = Math.sin(cat.ragdollAngle);
        const ndy = Math.cos(cat.ragdollAngle);
        const bodyDist = 38 + cat.scruffStretch + cat.centrifugalStretch * 9;
        cat.x = cat.grabPoint.x + ndx * bodyDist;
        cat.y = cat.grabPoint.y + ndy * bodyDist;

        const limbTarget = clamp(
          cat.centrifugalStretch * 0.9 * Math.sign(cat.spinAngVel || 1) +
            Math.sin(cat.ragdollAngle) * 0.45,
          -1.4,
          1.4
        );
        const limbAcc = -20 * (cat.limbSwing - limbTarget) - 6.0 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.5, 1.5);
      } else if (cat.grabZone === 'tail') {
        // Coupled rigid Tail-Grab IK + full 360° centrifugal spin!
        const swing = cat.ragdollAngle - Math.PI;
        const dx = Math.sin(swing);
        const dy = Math.cos(swing);
        const grabIdx = clamp(cat.tailGrabIdx, 1, TAIL_NODE_COUNT - 1);
        const hangLen = grabIdx * TAIL_SEG_LEN; // EXACT rigid length!
        const effLen = hangLen + 30;

        const tangentialAcc = -(gxAcc * dy - gyAcc * dx) / effLen;
        const gravTorque = -(GRAVITY / effLen) * dx * 0.68;
        const angAcc =
          gravTorque - 1.35 * cat.ragdollAngVel + clamp(tangentialAcc, -110, 110);

        cat.ragdollAngVel = clamp(cat.ragdollAngVel + angAcc * safeDt, -34, 34);
        cat.ragdollAngle += cat.ragdollAngVel * safeDt;

        cat.spinAngVel = damp(cat.spinAngVel, cat.ragdollAngVel, 16, safeDt);
        cat.centrifugalPull = clamp((Math.abs(cat.spinAngVel) - 2.0) / 13, 0, 1);
        cat.centrifugalStretch = damp(
          cat.centrifugalStretch,
          cat.centrifugalPull,
          12,
          safeDt
        );

        const nextSwing = cat.ragdollAngle - Math.PI;
        const ndx = Math.sin(nextSwing);
        const ndy = Math.cos(nextSwing);
        // Pelvis sits at exact rigid distance `hangLen` from `grabPoint`, body hangs from pelvis
        const pelvisX = cat.grabPoint.x + ndx * hangLen;
        const pelvisY = cat.grabPoint.y + ndy * hangLen;
        const bodySpan = 26 + cat.centrifugalStretch * 6;
        cat.x = pelvisX + ndx * bodySpan;
        cat.y = pelvisY + ndy * bodySpan;

        const kickTarget =
          cat.centrifugalPull > 0.35
            ? clamp(-cat.spinAngVel * 0.14, -1.4, 1.4)
            : Math.sin(aux.clock * 24) * 1.15;
        const limbAcc = -65 * (cat.limbSwing - kickTarget) - 6.0 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.5, 1.5);
      } else if (cat.grabZone === 'butt') {
        const targetAngle = cat.facing * 0.78;
        const angAcc =
          -22 * Math.sin(cat.ragdollAngle - targetAngle) -
          4.4 * cat.ragdollAngVel -
          clamp(gxAcc * 0.0052, -22, 22);
        cat.ragdollAngVel += angAcc * safeDt;
        cat.ragdollAngle = clamp(
          cat.ragdollAngle + cat.ragdollAngVel * safeDt,
          -1.45,
          1.45
        );
        cat.spinAngVel = damp(cat.spinAngVel, cat.ragdollAngVel, 14, safeDt);
        cat.centrifugalPull = damp(cat.centrifugalPull, 0, 10, safeDt);
        cat.centrifugalStretch = damp(cat.centrifugalStretch, 0, 10, safeDt);

        cat.x = cat.grabPoint.x + Math.sin(cat.ragdollAngle) * 26;
        cat.y = cat.grabPoint.y + Math.cos(cat.ragdollAngle) * 26 + 12;

        const limbAcc =
          -20 * (cat.limbSwing + cat.ragdollAngle * 0.45) - 5.0 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.2, 1.2);
      } else {
        const angAcc =
          -26 * Math.sin(cat.ragdollAngle) -
          4.8 * cat.ragdollAngVel -
          clamp(gxAcc * 0.0046, -20, 20);
        cat.ragdollAngVel += angAcc * safeDt;
        cat.ragdollAngle = clamp(
          cat.ragdollAngle + cat.ragdollAngVel * safeDt,
          -1.0,
          1.0
        );
        cat.spinAngVel = damp(cat.spinAngVel, cat.ragdollAngVel, 14, safeDt);
        cat.centrifugalPull = damp(cat.centrifugalPull, 0, 10, safeDt);
        cat.centrifugalStretch = damp(cat.centrifugalStretch, 0, 10, safeDt);

        cat.x = cat.grabPoint.x + Math.sin(cat.ragdollAngle) * 10;
        cat.y = cat.grabPoint.y + 22 + Math.cos(cat.ragdollAngle) * 4;

        const limbTarget = clamp(-aux.smoothGrabVel.x * 0.0012, -0.8, 0.8);
        const limbAcc = -24 * (cat.limbSwing - limbTarget) - 5.2 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.1, 1.1);
      }
      break;
    }

    case 'jump_prep': {
      // Crouch anticipation squash before ballistic impulse!
      cat.vx = 0;
      cat.jumpPrepTimer = Math.max(0, cat.jumpPrepTimer - safeDt);
      cat.squashX = damp(cat.squashX, 1.18, 22, safeDt);
      cat.squashY = damp(cat.squashY, 0.78, 22, safeDt);

      if (cat.jumpPrepTimer <= 0) {
        executeBallisticJump(cat);
      }
      break;
    }

    case 'edge_look': {
      cat.vx = 0;
      if (cat.stateTimer >= cat.stateDuration) {
        const dropX = aux.pendingEdgeDropX;
        aux.pendingEdgeDrop = false;
        requestJumpTo(cat, dropX, floorY, null);
      }
      break;
    }

    case 'falling':
    case 'jump': {
      const prevX = cat.x;
      const prevY = cat.y;
      cat.vy += GRAVITY * safeDt;
      cat.vx *= Math.pow(cat.state === 'falling' ? 0.994 : 0.997, safeDt * 60);
      cat.x += cat.vx * safeDt;
      cat.y += cat.vy * safeDt;
      syncFacingToVx(cat, 18);

      cat.ragdollAngle = damp(cat.ragdollAngle, 0, 7, safeDt);
      cat.ragdollAngVel *= Math.pow(0.85, safeDt * 60);
      cat.limbSwing = damp(cat.limbSwing, clamp(cat.vy * 0.001, -0.5, 0.6), 8, safeDt);

      // --- High-speed Wall / Card-Side Splat Check (Math.abs(vx) > 380) ---
      let splatted = false;
      if (Math.abs(cat.vx) > WALL_SPLAT_SPEED && !aux.pendingReturnViewport) {
        if (cat.x <= 22 && cat.vx < -WALL_SPLAT_SPEED) {
          cat.x = 22;
          cat.splatSide = -1;
          cat.splatNodeId = null;
          splatted = true;
        } else if (cat.x >= safeW - 22 && cat.vx > WALL_SPLAT_SPEED) {
          cat.x = safeW - 22;
          cat.splatSide = 1;
          cat.splatNodeId = null;
          splatted = true;
        } else {
          for (let i = 0; i < surfaces.length; i++) {
            const s = surfaces[i];
            if (cat.y > s.top + 16 && cat.y - 34 < s.bottom - 6) {
              if (
                cat.vx > WALL_SPLAT_SPEED &&
                prevX <= s.left + 8 &&
                cat.x >= s.left - 18
              ) {
                cat.x = s.left - 16;
                cat.splatSide = 1;
                cat.splatNodeId = s.id;
                splatted = true;
                break;
              }
              if (
                cat.vx < -WALL_SPLAT_SPEED &&
                prevX >= s.right - 8 &&
                cat.x <= s.right + 18
              ) {
                cat.x = s.right + 16;
                cat.splatSide = -1;
                cat.splatNodeId = s.id;
                splatted = true;
                break;
              }
            }
          }
        }
      }

      if (splatted) {
        cat.state = 'wall_splat';
        cat.splatTimer = 0.62;
        cat.dizzyTimer = 1.4;
        cat.furPuff = 0.9;
        cat.vx = 0;
        cat.vy = 0;
        cat.ragdollAngle = 0;
        cat.ragdollAngVel = 0;
        cat.squashX = 0.66;
        cat.squashY = 1.32;
        cat.stateTimer = 0;
        cat.stateDuration = 0.62;
        cat.carryingMouse = false;
        aux.pendingVengeance = false;
        aux.vengeanceElapsed = 0;
        aux.pendingWallAngry = true;
        break;
      }

      // Soft wall bounce only when inside viewport bounds (never teleport an offscreen returning cat)
      if (!aux.pendingReturnViewport) {
        if (cat.x < WALL_MARGIN && prevX >= WALL_MARGIN) {
          cat.x = WALL_MARGIN;
          cat.vx = Math.abs(cat.vx) * 0.35;
          cat.facing = 1;
        } else if (cat.x > safeW - WALL_MARGIN && prevX <= safeW - WALL_MARGIN) {
          cat.x = safeW - WALL_MARGIN;
          cat.vx = -Math.abs(cat.vx) * 0.35;
          cat.facing = -1;
        }
      }

      // Swept top-surface landing check when descending
      let landed = false;
      if (cat.vy >= 0) {
        let bestSurface: SurfaceRect | null = null;
        for (let i = 0; i < surfaces.length; i++) {
          const s = surfaces[i];
          if (aux.ignoreSurfaceId === s.id && aux.ignoreSurfaceTimer > 0) {
            continue;
          }
          if (
            cat.x >= s.left + 16 &&
            cat.x <= s.right - 16 &&
            prevY <= s.top + 10 &&
            cat.y >= s.top
          ) {
            if (!bestSurface || s.top < bestSurface.top) {
              bestSurface = s;
            }
          }
        }

        if (bestSurface) {
          cat.y = bestSurface.top;
          cat.perchedNodeId = bestSurface.id;
          cat.perchedRelX = clamp(
            cat.x - bestSurface.left,
            26,
            Math.max(26, bestSurface.width - 26)
          );
          cat.x = bestSurface.left + cat.perchedRelX;
          landed = true;
        } else if (cat.y >= floorY) {
          cat.y = floorY;
          cat.perchedNodeId = null;
          landed = true;
        }
      }

      if (landed) {
        const wasJump = cat.state === 'jump';
        const intendedCardId = aux.lastJumpTargetNodeId;
        const impactSpeed = Math.abs(cat.vy);

        if (cat.perchedNodeId && impactSpeed > 320 && snowBridge.isEnabled()) {
          snowBridge.brushSnow(cat.perchedNodeId, cat.x, 38, 0.9);
        }

        cat.vx = 0;
        cat.vy = 0;
        cat.ragdollAngle = 0;
        cat.ragdollAngVel = 0;
        cat.targetNodeId = null;
        aux.lastJumpTargetNodeId = null;
        cat.squashX = 1.24;
        cat.squashY = 0.74;

        // If returning from off-screen, continue smooth sprint back on-screen
        if (aux.pendingReturnViewport) {
          aux.pendingReturnViewport = false;
          if (cat.x < 40 || cat.x > safeW - 40) {
            cat.state = 'return_viewport';
            cat.stateTimer = 0;
            cat.stateDuration = 6.0;
            cat.vx = cat.targetX >= cat.x ? 250 : -250;
            syncFacingToVx(cat);
            break;
          }
        }

        // Stubborn Parkour: if we aimed for a specific card and fell short!
        if (
          wasJump &&
          intendedCardId &&
          cat.perchedNodeId !== intendedCardId &&
          !aux.pendingVengeance
        ) {
          const missedCard = surfaces.find((s) => s.id === intendedCardId);
          if (missedCard) {
            cat.jumpAttempts += 1;
            cat.annoyedTimer = 1.8;
            if (cat.jumpAttempts === 1) {
              const tx = clamp(cat.x, missedCard.left + 32, missedCard.right - 32);
              requestJumpTo(cat, tx, missedCard.top, missedCard.id, 1.22);
              break;
            } else {
              cat.jumpAttempts = 0;
              const tx = clamp(cat.x, missedCard.left + 32, missedCard.right - 32);
              startBackgroundClimb(cat, tx, missedCard.top, missedCard.id, false);
              break;
            }
          }
        }

        cat.jumpAttempts = 0;

        if (!wasJump || impactSpeed > 460) {
          cat.state = 'landing_shake';
          cat.shakeTimer = 0.48;
          cat.stateTimer = 0;
          cat.stateDuration = 0.48;
          cat.furPuff = 0.55;
        } else if (aux.pendingVengeance) {
          resumeVengeance(cat);
        } else if (cat.carryingMouse && cat.trophyPile) {
          resumeCarryingMouse(cat);
        } else if (cat.rat.active && cat.perchedNodeId === cat.rat.nodeId) {
          cat.state = 'rat_stalk';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(0.7, 1.2);
        } else if (cat.perchedNodeId) {
          enterStretchBeforeSleep(cat);
        } else {
          cat.state = 'idle_sit';
          cat.sitPose = pickRandom(SIT_POSES);
          cat.stateTimer = 0;
          cat.stateDuration = randRange(3.5, 7.0);
        }
      }
      break;
    }

    case 'wall_splat': {
      if (cat.splatNodeId) {
        const card = surfaces.find((s) => s.id === cat.splatNodeId);
        if (!card) {
          cat.splatNodeId = null;
          cat.state = 'falling';
          cat.stateTimer = 0;
          break;
        }
        cat.x = cat.splatSide === 1 ? card.left - 16 : card.right + 16;
      } else {
        cat.x = cat.splatSide === -1 ? 22 : safeW - 22;
      }

      cat.splatTimer = Math.max(0, cat.splatTimer - safeDt);
      if (cat.splatTimer <= 0) {
        cat.state = 'wall_slide';
        cat.vy = 24;
        cat.stateTimer = 0;
        cat.stateDuration = 4.0;
      }
      break;
    }

    case 'wall_slide': {
      cat.vy = damp(cat.vy, 145, 4.5, safeDt);
      const prevY = cat.y;
      cat.y += cat.vy * safeDt;

      if (cat.splatNodeId) {
        const card = surfaces.find((s) => s.id === cat.splatNodeId);
        if (!card || cat.y > card.bottom + 8) {
          cat.splatNodeId = null;
          cat.state = 'falling';
          cat.stateTimer = 0;
          break;
        }
        cat.x = cat.splatSide === 1 ? card.left - 16 : card.right + 16;
      } else {
        cat.x = cat.splatSide === -1 ? 22 : safeW - 22;
      }

      let slideLanded = false;
      for (let i = 0; i < surfaces.length; i++) {
        const s = surfaces[i];
        if (s.id === cat.splatNodeId) continue;
        if (
          cat.x >= s.left + 12 &&
          cat.x <= s.right - 12 &&
          prevY <= s.top + 8 &&
          cat.y >= s.top
        ) {
          cat.y = s.top;
          cat.perchedNodeId = s.id;
          cat.perchedRelX = clamp(cat.x - s.left, 26, Math.max(26, s.width - 26));
          slideLanded = true;
          break;
        }
      }

      if (!slideLanded && cat.y >= floorY) {
        cat.y = floorY;
        cat.perchedNodeId = null;
        slideLanded = true;
      }

      if (slideLanded) {
        cat.splatNodeId = null;
        cat.vy = 0;
        cat.vx = 0;
        cat.squashX = 1.2;
        cat.squashY = 0.78;
        cat.state = 'landing_shake';
        cat.shakeTimer = 0.54;
        cat.stateTimer = 0;
        cat.stateDuration = 0.54;
        cat.furPuff = 0.68;
      }
      break;
    }

    case 'landing_shake': {
      cat.shakeTimer = Math.max(0, cat.shakeTimer - safeDt);
      cat.furPuff = damp(cat.furPuff, cat.shakeTimer > 0.12 ? 0.68 : 0, 12, safeDt);

      if (cat.perchedNodeId && aux.snowBrushThrottle <= 0 && snowBridge.isEnabled()) {
        snowBridge.brushSnow(cat.perchedNodeId, cat.x, 34, 0.45);
        aux.snowBrushThrottle = 0.14;
      }

      if (cat.shakeTimer <= 0) {
        if (aux.pendingWallAngry) {
          aux.pendingWallAngry = false;
          cat.annoyedTimer = 3.2;
          cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
          cat.bubbleText = pickRandom(WALL_SPLAT_BUBBLES);
          cat.bubbleTimer = 2.2;
          cat.state = 'idle_sit';
          cat.sitPose = 'tidy';
          cat.stateTimer = 0;
          cat.stateDuration = 2.6;
          break;
        }

        if (aux.pendingVengeance) {
          resumeVengeance(cat);
        } else if (cat.carryingMouse && cat.trophyPile) {
          resumeCarryingMouse(cat);
        } else if (cat.rat.active && cat.perchedNodeId === cat.rat.nodeId) {
          cat.state = 'rat_stalk';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(0.8, 1.3);
        } else if (cat.perchedNodeId) {
          enterStretchBeforeSleep(cat);
        } else {
          cat.state = 'idle_sit';
          cat.sitPose = pickRandom(SIT_POSES);
          cat.stateTimer = 0;
          cat.stateDuration = randRange(3.8, 7.2);
        }
      }
      break;
    }

    case 'climb_background': {
      // Smooth upward OR downward climb, and clean gravity-fall abort (ZERO teleports!)
      if (cat.climbForVengeance) {
        cat.climbTargetX = clamp(cat.mouse.x, WALL_MARGIN, safeW - WALL_MARGIN);
        cat.climbTargetY = clamp(cat.mouse.y + 14, 52, floorY);

        // If cursor moved far below cat -> let go cleanly into gravity fall!
        if (cat.mouse.y > cat.y + 130) {
          cat.climbForVengeance = false;
          cat.state = 'falling';
          cat.vy = 0;
          cat.stateTimer = 0;
          break;
        }
      } else if (cat.climbTargetNodeId) {
        const targetCard = surfaces.find((s) => s.id === cat.climbTargetNodeId);
        if (!targetCard || targetCard.top > cat.y + 20) {
          // Card disappeared or dropped below cat -> let go smoothly via gravity!
          cat.climbTargetNodeId = null;
          cat.state = 'falling';
          cat.vy = 0;
          cat.stateTimer = 0;
          break;
        }
        cat.climbTargetX = clamp(
          cat.climbTargetX,
          targetCard.left + 32,
          targetCard.right - 32
        );
        cat.climbTargetY = targetCard.top;
      }

      const climbingDown = cat.climbForVengeance && cat.climbTargetY > cat.y + 18;
      if (climbingDown) {
        cat.climbPhase -= safeDt * 7.5;
        cat.vy = 95;
      } else {
        cat.climbPhase += safeDt * 9.5;
        cat.vy = -(74 + Math.abs(Math.sin(cat.climbPhase)) * 28);
      }

      const dx = cat.climbTargetX - cat.x;
      cat.vx = clamp(dx * 2.2, -76, 76);
      cat.x = clamp(cat.x + cat.vx * safeDt, WALL_MARGIN, safeW - WALL_MARGIN);
      cat.y = Math.min(floorY, cat.y + cat.vy * safeDt);
      if (Math.abs(dx) > 6) {
        cat.facing = dx >= 0 ? 1 : -1;
      }

      aux.scratchSpawnTimer -= safeDt;
      if (aux.scratchSpawnTimer <= 0) {
        aux.scratchSpawnTimer = 0.16;
        aux.scratchSideToggle = aux.scratchSideToggle === 1 ? -1 : 1;
        cat.scratchMarks.push({
          x: cat.x + aux.scratchSideToggle * 11,
          y: cat.y - 34,
          life: 2.8,
          maxLife: 2.8,
          side: aux.scratchSideToggle,
        });
        if (cat.scratchMarks.length > MAX_SCRATCH_MARKS) {
          cat.scratchMarks.shift();
        }
      }

      // Check arrival or smooth abort
      if (cat.climbForVengeance) {
        const distToMouse = Math.hypot(cat.mouse.x - cat.x, cat.mouse.y - (cat.y - 24));
        if (distToMouse <= 50 || (!climbingDown && cat.y <= cat.mouse.y + 18)) {
          cat.state = 'vengeance';
          cat.vx = 0;
          cat.vy = 0;
          cat.climbForVengeance = false;
          break;
        }
        if (climbingDown && cat.y >= floorY - 3) {
          cat.y = floorY;
          cat.climbForVengeance = false;
          resumeVengeance(cat);
          break;
        }
        if (cat.y <= 52 || cat.stateTimer >= cat.stateDuration) {
          cat.climbForVengeance = false;
          cat.state = 'falling';
          cat.vy = 0;
          cat.stateTimer = 0;
        }
      } else if (cat.climbTargetNodeId) {
        const targetCard = surfaces.find((s) => s.id === cat.climbTargetNodeId);
        if (targetCard && cat.y <= targetCard.top + 3) {
          cat.y = targetCard.top;
          cat.x = clamp(cat.x, targetCard.left + 28, targetCard.right - 28);
          cat.perchedNodeId = targetCard.id;
          cat.perchedRelX = cat.x - targetCard.left;
          cat.climbTargetNodeId = null;
          cat.vx = 0;
          cat.vy = 0;
          cat.squashX = 1.15;
          cat.squashY = 0.85;
          if (aux.pendingVengeance) {
            resumeVengeance(cat);
          } else if (cat.carryingMouse && cat.trophyPile) {
            resumeCarryingMouse(cat);
          } else {
            enterStretchBeforeSleep(cat);
          }
        } else if (cat.y <= 52 || cat.stateTimer >= cat.stateDuration) {
          cat.climbTargetNodeId = null;
          cat.state = 'falling';
          cat.vy = 0;
          cat.stateTimer = 0;
        }
      } else if (
        cat.y <= cat.climbTargetY ||
        cat.y <= 52 ||
        cat.stateTimer >= cat.stateDuration
      ) {
        cat.state = 'falling';
        cat.vy = 0;
        cat.stateTimer = 0;
      }
      break;
    }

    case 'vengeance': {
      cat.annoyedTimer = Math.max(cat.annoyedTimer, 0.5);
      const headY = cat.y - 24;
      const distToMouse = Math.hypot(cat.mouse.x - cat.x, cat.mouse.y - headY);
      const inSlapRange =
        distToMouse <= 52 || (cat.slapComboCount > 0 && distToMouse <= 74);

      if (inSlapRange) {
        cat.vx = 0;
        cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
        cat.swatTarget = { x: cat.mouse.x, y: cat.mouse.y };
        cat.slapComboTimer += safeDt;

        const slapDur = 0.22;
        const currentSlapIdx = Math.floor(cat.slapComboTimer / slapDur);
        const localP = (cat.slapComboTimer % slapDur) / slapDur;
        cat.slapComboCount = Math.min(3, currentSlapIdx + 1);
        cat.swatProgress = Math.sin(localP * Math.PI);

        if (cat.slapComboTimer >= slapDur * 3) {
          aux.pendingVengeance = false;
          aux.vengeanceElapsed = 0;
          cat.swatProgress = 0;
          cat.slapComboCount = 0;
          cat.slapComboTimer = 0;
          cat.annoyedTimer = 0;
          cat.bubbleText = Math.random() < 0.5 ? 'Хмпф.' : 'Будешь знать';
          cat.bubbleTimer = 1.6;

          if (!cat.perchedNodeId && cat.y < floorY - 4) {
            cat.state = 'falling';
            cat.vy = 0;
            cat.stateTimer = 0;
          } else {
            const awayDir: 1 | -1 = cat.mouse.x >= cat.x ? -1 : 1;
            cat.state = 'walk';
            cat.targetX = clamp(
              cat.x + awayDir * randRange(120, 220),
              WALL_MARGIN + 20,
              safeW - WALL_MARGIN - 20
            );
            cat.targetY = cat.y;
            cat.vx = awayDir * 82;
            syncFacingToVx(cat);
            cat.stateTimer = 0;
            cat.stateDuration = 2.6;
          }
        }
        break;
      }

      cat.swatProgress = damp(cat.swatProgress, 0, 14, safeDt);
      cat.slapComboCount = 0;
      cat.slapComboTimer = 0;

      if (cat.stateTimer >= cat.stateDuration) {
        aux.pendingVengeance = false;
        aux.vengeanceElapsed = 0;
        cat.state = cat.y < floorY - 4 && !cat.perchedNodeId ? 'falling' : 'idle_sit';
        cat.stateTimer = 0;
        cat.stateDuration = 3.0;
        break;
      }

      aux.pendingVengeance = true;

      // If cursor hides high above cat, parkour or claw-climb the background!
      if (cat.y - cat.mouse.y > 78) {
        const stepCard = surfaces.find(
          (s) =>
            s.id !== cat.perchedNodeId &&
            s.top < cat.y - 36 &&
            s.top >= cat.mouse.y - 30 &&
            Math.abs((s.left + s.right) * 0.5 - cat.mouse.x) < 220 &&
            Math.abs((s.left + s.right) * 0.5 - cat.x) < 320
        );
        if (stepCard && cat.y - stepCard.top <= 240) {
          const tx = clamp(cat.mouse.x, stepCard.left + 32, stepCard.right - 32);
          requestJumpTo(cat, tx, stepCard.top, stepCard.id);
        } else {
          startBackgroundClimb(
            cat,
            clamp(cat.mouse.x, WALL_MARGIN, safeW - WALL_MARGIN),
            clamp(cat.mouse.y + 14, 52, floorY),
            null,
            true
          );
        }
        break;
      }

      // If cat is perched high above cursor, drop down smoothly via gravity!
      if (cat.perchedNodeId && cat.mouse.y > cat.y + 70) {
        aux.ignoreSurfaceId = cat.perchedNodeId;
        aux.ignoreSurfaceTimer = 0.48;
        cat.perchedNodeId = null;
        cat.state = 'falling';
        cat.vx = clamp((cat.mouse.x - cat.x) * 1.4, -260, 260);
        cat.vy = -120;
        syncFacingToVx(cat);
        cat.stateTimer = 0;
        break;
      }

      // Sprint relentlessly along floor or card top toward cursor (or fall if mid-air!)
      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }

      const dx = cat.mouse.x - cat.x;
      const chaseSpeed = 258;
      cat.vx = Math.abs(dx) > 6 ? (dx >= 0 ? chaseSpeed : -chaseSpeed) : 0;
      syncFacingToVx(cat);
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

      if (cat.perchedNodeId && perchedRect) {
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
        if (aux.snowBrushThrottle <= 0 && snowBridge.isEnabled()) {
          snowBridge.brushSnow(cat.perchedNodeId, cat.x, 26, 0.35);
          aux.snowBrushThrottle = 0.12;
        }
        if (cat.x < perchedRect.left + 12 || cat.x > perchedRect.right - 12) {
          cat.perchedNodeId = null;
          cat.state = 'falling';
          cat.vy = -80;
          cat.stateTimer = 0;
        }
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
      }
      break;
    }

    case 'sneak_attack': {
      if (cat.sneakPhase !== 'pounce' && cat.mouseSpeed > 260) {
        cat.cursorIdleTimer = 0;
        cat.state = 'idle_sit';
        cat.sitPose = 'tidy';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(3.0, 5.5);
        break;
      }

      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }

      aux.sneakPhaseTimer += safeDt;
      const dx = cat.mouse.x - cat.x;

      if (cat.sneakPhase === 'stalk') {
        cat.vx = dx >= 0 ? 50 : -50;
        syncFacingToVx(cat);
        cat.x += cat.vx * safeDt;
        cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

        if (cat.perchedNodeId && perchedRect) {
          cat.x = clamp(cat.x, perchedRect.left + 20, perchedRect.right - 20);
          cat.y = perchedRect.top;
          cat.perchedRelX = cat.x - perchedRect.left;
        } else {
          cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
        }

        if (Math.abs(dx) <= 110 || aux.sneakPhaseTimer >= 3.2) {
          cat.sneakPhase = 'wiggle';
          aux.sneakPhaseTimer = 0;
          cat.vx = 0;
          cat.facing = dx >= 0 ? 1 : -1;
        }
      } else if (cat.sneakPhase === 'wiggle') {
        cat.vx = 0;
        cat.facing = dx >= 0 ? 1 : -1;
        if (aux.sneakPhaseTimer >= 0.92) {
          cat.sneakPhase = 'pounce';
          aux.sneakPhaseTimer = 0;
          aux.sneakPounceSwatDone = false;
          cat.vx = cat.facing * 290;
          cat.squashX = 1.18;
          cat.squashY = 0.84;
          cat.swatTarget = { x: cat.mouse.x, y: cat.mouse.y };
        }
      } else {
        const p = clamp(aux.sneakPhaseTimer / 0.56, 0, 1);
        cat.vx = lerp(cat.vx, 0, safeDt * 6);
        syncFacingToVx(cat, 14);
        cat.x += cat.vx * safeDt;
        if (cat.perchedNodeId && perchedRect) {
          cat.x = clamp(cat.x, perchedRect.left + 20, perchedRect.right - 20);
          cat.y = perchedRect.top;
          cat.perchedRelX = cat.x - perchedRect.left;
        } else {
          cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
        }
        cat.swatTarget = { x: cat.mouse.x, y: cat.mouse.y };
        cat.swatProgress = Math.sin(p * Math.PI);

        if (!aux.sneakPounceSwatDone && p >= 0.45) {
          aux.sneakPounceSwatDone = true;
          cat.bubbleText = 'Попался!';
          cat.bubbleTimer = 1.4;
        }

        if (p >= 1) {
          cat.swatProgress = 0;
          cat.cursorIdleTimer = 0;
          cat.vx = 0;
          cat.state = 'idle_sit';
          cat.sitPose = 'tidy';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(3.2, 6.0);
        }
      }
      break;
    }

    case 'snow_play': {
      if (!snowBridge.isEnabled() || cat.stateTimer >= cat.stateDuration) {
        cat.snowTargetFlakeId = null;
        cat.swatProgress = 0;
        cat.snowPlayCooldown = randRange(12, 22);
        cat.vx = 0;
        cat.state = 'idle_sit';
        cat.sitPose = 'tidy';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(3.0, 5.5);
        break;
      }

      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }

      const flakes = snowBridge.getFlakes();
      let target =
        cat.snowTargetFlakeId !== null
          ? flakes.find((fl) => fl.id === cat.snowTargetFlakeId) || null
          : null;

      if (!target || target.y > cat.y + 12 || Math.abs(target.x - cat.x) > 320) {
        let best = null as (typeof flakes)[number] | null;
        let bestD = Infinity;
        for (let i = 0; i < flakes.length; i++) {
          const fl = flakes[i];
          const dx = Math.abs(fl.x - cat.x);
          const dy = cat.y - fl.y;
          if (dx <= 260 && dy >= 10 && dy <= 210 && fl.y > 36) {
            const d = dx + dy * 0.7;
            if (d < bestD) {
              bestD = d;
              best = fl;
            }
          }
        }
        target = best;
        cat.snowTargetFlakeId = target ? target.id : null;
      }

      if (!target) {
        cat.vx = 0;
        cat.swatProgress = damp(cat.swatProgress, 0, 12, safeDt);
        break;
      }

      cat.snowTargetPos = { x: target.x, y: target.y };
      const dx = target.x - cat.x;
      const dy = cat.y - target.y;

      if (Math.abs(dx) > 18) {
        cat.vx = clamp(dx * 3.8, -190, 190);
        syncFacingToVx(cat);
        cat.x += cat.vx * safeDt;
        cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;
      } else {
        cat.vx = 0;
        cat.facing = dx >= 0 ? 1 : -1;
      }

      if (cat.perchedNodeId && perchedRect) {
        cat.x = clamp(cat.x, perchedRect.left + 24, perchedRect.right - 24);
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
        if (Math.abs(cat.vx) > 60 && aux.snowBrushThrottle <= 0) {
          snowBridge.brushSnow(cat.perchedNodeId, cat.x, 24, 0.3);
          aux.snowBrushThrottle = 0.15;
        }
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
      }

      if (Math.abs(dx) <= 52 && dy <= 115) {
        cat.swatTarget = { x: target.x, y: target.y };
        cat.swatProgress = Math.min(1, cat.swatProgress + safeDt * 5.2);

        if (dy > 58 && aux.snowHopCooldown <= 0 && !cat.perchedNodeId) {
          aux.snowHopCooldown = 1.1;
          cat.squashX = 0.86;
          cat.squashY = 1.2;
        }

        if (
          Math.hypot(target.x - cat.x, target.y - (cat.y - 32)) <= 44 ||
          cat.swatProgress >= 0.85
        ) {
          snowBridge.consumeFlake(target.id, target.x, target.y);
          cat.snowTargetFlakeId = null;
          cat.swatProgress = 0;
        }
      } else {
        cat.swatProgress = damp(cat.swatProgress, 0, 10, safeDt);
      }
      break;
    }

    case 'return_viewport': {
      // Smooth sprint back inside viewport — ZERO instant x/y teleports!
      if (!ensureFloorContactOrFall(cat, floorY, safeDt)) {
        aux.pendingReturnViewport = true;
        break;
      }

      const dx = cat.targetX - cat.x;
      const speed = 250;
      cat.vx = dx >= 0 ? speed : -speed;
      syncFacingToVx(cat);
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

      if (
        (cat.x >= 56 && cat.x <= safeW - 56 && Math.abs(dx) <= 18) ||
        (cat.stateTimer >= cat.stateDuration && cat.x >= 32 && cat.x <= safeW - 32)
      ) {
        cat.vx = 0;
        cat.state = 'idle_sit';
        cat.sitPose = 'tidy';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(3.0, 6.0);
      }
      break;
    }

    case 'stretch_yawn': {
      cat.vx = 0;
      if (cat.stateTimer >= cat.stateDuration) {
        enterStableSleep(cat);
      }
      break;
    }

    case 'sleep': {
      cat.vx = 0;
      if (!cat.perchedNodeId) {
        if (!ensureFloorContactOrFall(cat, floorY, safeDt)) break;
      } else if (aux.snowImprintThrottle <= 0 && snowBridge.isEnabled()) {
        snowBridge.carveImprint(cat.perchedNodeId, cat.x, 56);
        aux.snowImprintThrottle = 12.0;
      }

      // Commit strictly to ONE liePose for 40–90s; wake smoothly into idle_stand (ZERO floor snap!)
      if (cat.stateTimer >= cat.stateDuration) {
        cat.state = 'idle_stand';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(1.2, 2.2);
      }
      break;
    }

    case 'eye_react': {
      cat.eyeReactTimer = Math.max(0, cat.eyeReactTimer - safeDt);
      const total = Math.max(0.2, cat.stateDuration);
      const p = clamp(cat.stateTimer / total, 0, 1);

      if (cat.eyeReactKind === 'single_slap') {
        cat.swatProgress = Math.sin(p * Math.PI);
      } else if (cat.eyeReactKind === 'double_bat') {
        cat.swatProgress = Math.abs(Math.sin(p * Math.PI * 2));
      } else {
        cat.swatProgress = 0;
      }

      if (cat.eyeReactKind === 'startled_hiss') {
        cat.furPuff = damp(cat.furPuff, p < 0.75 ? 1.0 : 0.25, 12, safeDt);
      }

      if (cat.eyeReactTimer <= 0 || cat.stateTimer >= cat.stateDuration) {
        cat.swatProgress = 0;
        cat.state = cat.perchedNodeId ? 'perch_lie' : 'idle_sit';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(3.5, 7.0);
      }
      break;
    }

    case 'petted': {
      const leanDir = clamp((cat.mouse.x - cat.x) * 0.04, -1, 1);
      if (Math.abs(cat.mouse.x - cat.x) > 18) {
        cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
      }
      if (cat.perchedNodeId && perchedRect) {
        cat.perchedRelX = clamp(
          cat.perchedRelX + leanDir * safeDt * 6,
          26,
          Math.max(26, perchedRect.width - 26)
        );
      }

      if (cat.stateTimer >= cat.stateDuration) {
        cat.state = cat.perchedNodeId ? 'perch_lie' : 'idle_sit';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(5.0, 9.5);
      }
      break;
    }

    case 'rat_stalk': {
      if (!cat.rat.active) {
        chooseNextAutonomousAction(cat, safeW, safeH, surfaces);
        break;
      }
      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }
      const dx = cat.rat.x - cat.x;
      cat.vx = dx >= 0 ? 40 : -40;
      syncFacingToVx(cat);
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

      if (cat.perchedNodeId && perchedRect) {
        cat.x = clamp(cat.x, perchedRect.left + 20, perchedRect.right - 20);
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
      }

      if (cat.stateTimer >= cat.stateDuration || Math.abs(dx) < 115) {
        cat.state = 'rat_chase';
        cat.stateTimer = 0;
        cat.stateDuration = 6.5;
      }
      break;
    }

    case 'rat_chase': {
      if (!cat.rat.active) {
        chooseNextAutonomousAction(cat, safeW, safeH, surfaces);
        break;
      }

      if (cat.rat.nodeId && cat.perchedNodeId !== cat.rat.nodeId) {
        const ratCard = surfaces.find((s) => s.id === cat.rat.nodeId);
        if (ratCard) {
          requestJumpTo(
            cat,
            clamp(cat.rat.x, ratCard.left + 30, ratCard.right - 30),
            ratCard.top,
            ratCard.id
          );
          break;
        }
      } else if (!cat.rat.nodeId && cat.perchedNodeId) {
        requestJumpTo(
          cat,
          clamp(cat.rat.x, WALL_MARGIN + 20, safeW - WALL_MARGIN - 20),
          floorY,
          null
        );
        break;
      }

      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }

      const dx = cat.rat.x - cat.x;
      const chaseSpeed = 252;
      cat.vx = dx >= 0 ? chaseSpeed : -chaseSpeed;
      syncFacingToVx(cat);
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

      if (cat.perchedNodeId && perchedRect) {
        cat.x = clamp(cat.x, perchedRect.left + 18, perchedRect.right - 18);
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
        if (aux.snowBrushThrottle <= 0 && snowBridge.isEnabled()) {
          snowBridge.brushSnow(cat.perchedNodeId, cat.x, 26, 0.38);
          aux.snowBrushThrottle = 0.11;
        }
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
      }

      if (Math.abs(dx) <= 44 && Math.abs(cat.rat.y - cat.y) <= 28) {
        cat.state = 'rat_swat';
        cat.stateTimer = 0;
        cat.stateDuration = 0.44;
        cat.vx = 0;
        cat.swatTarget = { x: cat.rat.x, y: cat.rat.y - 6 };
        cat.swatProgress = 0;
        aux.swatHitApplied = false;
      }
      break;
    }

    case 'rat_swat': {
      const p = clamp(cat.stateTimer / Math.max(0.2, cat.stateDuration), 0, 1);
      cat.swatProgress = Math.sin(p * Math.PI);
      if (cat.rat.active) {
        cat.swatTarget = { x: cat.rat.x, y: cat.rat.y - 6 };
      }

      if (!aux.swatHitApplied && p >= 0.45 && cat.rat.active) {
        aux.swatHitApplied = true;
        cat.rat.active = false;
        cat.rat.fleeing = false;
        cat.rat.nodeId = null;
        cat.carryingMouse = true;
      }

      if (cat.stateTimer >= cat.stateDuration) {
        cat.swatProgress = 0;
        if (cat.carryingMouse) {
          if (Math.random() < 0.5) {
            if (!cat.trophyPile) {
              if (cat.perchedNodeId && perchedRect) {
                cat.trophyPile = {
                  x: perchedRect.right - 34,
                  y: perchedRect.top,
                  nodeId: perchedRect.id,
                  count: 0,
                  mice: [],
                };
              } else {
                const pileX = cat.x < safeW * 0.5 ? 78 : safeW - 78;
                cat.trophyPile = {
                  x: pileX,
                  y: floorY,
                  nodeId: null,
                  count: 0,
                  mice: [],
                };
              }
            }
            resumeCarryingMouse(cat);
          } else {
            cat.carryingMouse = false;
            cat.state = 'eating_mouse';
            cat.eatProgress = 0;
            cat.sitPose = 'tidy';
            cat.stateTimer = 0;
            cat.stateDuration = 3.4;
          }
        } else {
          cat.state = 'idle_stand';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(1.4, 2.4);
        }
      }
      break;
    }

    case 'carrying_mouse': {
      if (!cat.trophyPile) {
        cat.carryingMouse = false;
        cat.state = 'idle_sit';
        cat.stateTimer = 0;
        cat.stateDuration = 3.0;
        break;
      }

      // Case A: Trophy pile on floor while cat perched on card -> drop down cleanly!
      if (cat.trophyPile.nodeId === null && cat.perchedNodeId) {
        aux.ignoreSurfaceId = cat.perchedNodeId;
        aux.ignoreSurfaceTimer = 0.48;
        cat.perchedNodeId = null;
        cat.state = 'falling';
        cat.vx = clamp((cat.trophyPile.x - cat.x) * 0.65, -180, 180);
        syncFacingToVx(cat, 8);
        cat.vy = -80;
        cat.stateTimer = 0;
        break;
      }

      // Case B: Trophy pile on elevated card while cat is on floor or different card
      if (
        cat.trophyPile.nodeId !== null &&
        cat.perchedNodeId !== cat.trophyPile.nodeId
      ) {
        const trophyCard = surfaces.find((s) => s.id === cat.trophyPile!.nodeId);
        if (!trophyCard) {
          cat.trophyPile.nodeId = null;
          cat.trophyPile.y = floorY;
          cat.trophyPile.x = clamp(cat.trophyPile.x, 60, safeW - 60);
        } else {
          const tx = clamp(cat.trophyPile.x, trophyCard.left + 32, trophyCard.right - 32);
          const horizDist = Math.abs(tx - cat.x);
          if (horizDist <= 340) {
            cat.jumpAttempts = 0;
            if (cat.y - trophyCard.top > 280) {
              startBackgroundClimb(cat, tx, trophyCard.top, trophyCard.id, false);
            } else {
              requestJumpTo(cat, tx, trophyCard.top, trophyCard.id);
            }
            break;
          }
          if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
            break;
          }
          cat.vx = tx >= cat.x ? 112 : -112;
          syncFacingToVx(cat);
          cat.x += cat.vx * safeDt;
          cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;
          if (cat.perchedNodeId && perchedRect) {
            cat.y = perchedRect.top;
            cat.perchedRelX = cat.x - perchedRect.left;
            if (cat.x < perchedRect.left + 14 || cat.x > perchedRect.right - 14) {
              cat.perchedNodeId = null;
              cat.state = 'falling';
              cat.vy = -60;
              cat.stateTimer = 0;
            }
          } else {
            cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
          }
          break;
        }
      }

      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }

      const dx = cat.trophyPile.x - cat.x;
      const sameLevel = cat.perchedNodeId === cat.trophyPile.nodeId;
      if ((sameLevel && Math.abs(dx) <= 18) || cat.stateTimer >= cat.stateDuration) {
        cat.vx = 0;
        cat.carryingMouse = false;
        const pile = cat.trophyPile;
        if (!sameLevel) {
          pile.x = cat.x;
          pile.y = cat.y;
          pile.nodeId = cat.perchedNodeId;
        }
        const nowMs = Date.now();
        const activeCount = pile.mice.filter((m) => !m.fadingOut).length;
        const layer = Math.floor(Math.min(activeCount, MAX_TROPHY_MICE - 1) / 4);
        pile.mice.push({
          ox: randRange(-14, 14),
          oy: -layer * 4.5 - randRange(0, 2.5),
          rot: randRange(-0.45, 0.45),
          createdAt: nowMs,
          opacity: 1,
        });
        // Soft cap at MAX_TROPHY_MICE (12): oldest non-fading mice smoothly dissolve first
        const nonFadingNow = pile.mice.filter((m) => !m.fadingOut);
        if (nonFadingNow.length > MAX_TROPHY_MICE) {
          const excess = nonFadingNow.length - MAX_TROPHY_MICE;
          for (let i = 0; i < excess; i++) {
            nonFadingNow[i].fadingOut = true;
            nonFadingNow[i].fadeStartAt = nowMs;
          }
        }
        pile.count = Math.min(MAX_TROPHY_MICE, pile.mice.filter((m) => !m.fadingOut).length);
        saveTrophyPile(pile);
        cat.bubbleText = pile.count === 1 ? 'Трофей.' : `Трофеев: ${pile.count}`;
        cat.bubbleTimer = 1.9;
        cat.state = 'idle_sit';
        cat.sitPose = 'tidy';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(3.5, 6.0);
        break;
      }

      cat.vx = dx >= 0 ? 112 : -112;
      syncFacingToVx(cat);
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

      if (cat.perchedNodeId && perchedRect) {
        cat.x = clamp(cat.x, perchedRect.left + 22, perchedRect.right - 22);
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
      }
      break;
    }

    case 'eating_mouse': {
      cat.vx = 0;
      cat.eatProgress = clamp(cat.stateTimer / Math.max(0.5, cat.stateDuration), 0, 1);

      if (cat.eatProgress < 0.68) {
        cat.fullBelly = damp(cat.fullBelly, 1.0, 2.8, safeDt);
        cat.sitPose = 'tidy';
      } else {
        cat.fullBelly = 1.0;
        cat.sitPose = 'groom';
        cat.purrIntensity = clamp(cat.purrIntensity + safeDt * 0.6, 0, 0.45);
      }

      if (cat.stateTimer >= cat.stateDuration) {
        cat.eatProgress = 1;
        cat.fullBelly = 1.0;
        cat.bubbleText = 'Ням... *зев*';
        cat.bubbleTimer = 1.8;
        enterStretchBeforeSleep(cat);
      }
      break;
    }

    case 'walk':
    case 'run': {
      if (!cat.perchedNodeId && !ensureFloorContactOrFall(cat, floorY, safeDt)) {
        break;
      }

      const speed = cat.state === 'run' ? 168 : 74;
      const dx = cat.targetX - cat.x;
      if (Math.abs(dx) <= 6 || cat.stateTimer >= cat.stateDuration) {
        cat.vx = 0;
        if (aux.pendingEdgeDrop && cat.perchedNodeId) {
          cat.facing = aux.pendingEdgeDropX >= cat.x ? 1 : -1;
          cat.state = 'edge_look';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(0.32, 0.52);
        } else {
          aux.pendingEdgeDrop = false;
          chooseNextAutonomousAction(cat, safeW, safeH, surfaces);
        }
        break;
      }

      cat.vx = dx >= 0 ? speed : -speed;
      syncFacingToVx(cat);
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * Math.abs(cat.vx) * 0.095;

      if (cat.perchedNodeId && perchedRect) {
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
        if (cat.state === 'run' && aux.snowBrushThrottle <= 0 && snowBridge.isEnabled()) {
          snowBridge.brushSnow(cat.perchedNodeId, cat.x, 26, 0.35);
          aux.snowBrushThrottle = 0.12;
        }
        if (cat.x < perchedRect.left + 14 || cat.x > perchedRect.right - 14) {
          cat.perchedNodeId = null;
          aux.pendingEdgeDrop = false;
          cat.state = 'falling';
          cat.vy = 0;
          cat.stateTimer = 0;
        }
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
      }
      break;
    }

    case 'idle_sit':
    case 'idle_stand':
    case 'perch_lie': {
      cat.vx = 0;
      if (!cat.perchedNodeId) {
        if (!ensureFloorContactOrFall(cat, floorY, safeDt)) break;
      } else if (
        cat.state === 'perch_lie' &&
        aux.snowImprintThrottle <= 0 &&
        snowBridge.isEnabled()
      ) {
        snowBridge.carveImprint(cat.perchedNodeId, cat.x, 56);
        aux.snowImprintThrottle = 10.0;
      }

      if (cat.stateTimer >= cat.stateDuration) {
        chooseNextAutonomousAction(cat, safeW, safeH, surfaces);
      }
      break;
    }
  }

  // --- Fur puff decay ---
  if (
    cat.state !== 'landing_shake' &&
    cat.state !== 'wall_splat' &&
    !cat.guardingTrophy &&
    !(cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss') &&
    !(cat.state === 'grabbed' && cat.grabZone === 'tail') &&
    cat.state !== 'vengeance'
  ) {
    cat.furPuff = damp(cat.furPuff, 0, 5.5, safeDt);
  }

  // --- Update smooth continuous procedural pose blends ---
  updateProceduralPoseBlends(cat, safeDt, aux.clock);

  // --- Expressive eyes: pupil tracking, dilation & squint ---
  const parts = computePartPositions(cat);
  let lookTarget: Vec2 = cat.mouse;
  if (cat.state === 'edge_look') {
    lookTarget = { x: aux.pendingEdgeDropX, y: floorY };
  } else if (cat.state === 'jump_prep') {
    lookTarget = { x: aux.pendingJumpTargetX, y: aux.pendingJumpTargetY };
  } else if (
    cat.rat.active &&
    (cat.state === 'rat_stalk' ||
      cat.state === 'rat_chase' ||
      cat.state === 'rat_swat')
  ) {
    lookTarget = { x: cat.rat.x, y: cat.rat.y - 6 };
  } else if (cat.state === 'snow_play' && cat.snowTargetFlakeId !== null) {
    lookTarget = cat.snowTargetPos;
  }

  const lookDx = lookTarget.x - parts.eyesCenter.x;
  const lookDy = lookTarget.y - parts.eyesCenter.y;
  const lookDist = Math.hypot(lookDx, lookDy) || 1;
  const lookStrength = clamp(lookDist / 120, 0, 1);
  const targetPupilX = (lookDx / lookDist) * lookStrength;
  const targetPupilY = (lookDy / lookDist) * lookStrength;

  cat.pupilX = damp(cat.pupilX, targetPupilX, 12, safeDt);
  cat.pupilY = damp(cat.pupilY, targetPupilY, 12, safeDt);

  let targetSquint = 0.24;
  let targetDilation = 1.0;

  if (cat.dizzyTimer > 0) {
    targetSquint = 0.05;
    targetDilation = 1.25;
  } else if (cat.state === 'petted') {
    targetSquint = 0.92;
    targetDilation = 1.1;
  } else if (cat.state === 'sleep') {
    targetSquint = cat.liePose === 'one_eye_doze' ? 0.56 : 0.98;
    targetDilation = 0.92;
  } else if (cat.state === 'perch_lie') {
    targetSquint =
      cat.liePose === 'curled'
        ? 0.96
        : cat.liePose === 'one_eye_doze'
          ? 0.58
          : 0.72;
    targetDilation = 0.95;
  } else if (cat.state === 'stretch_yawn') {
    targetSquint = 0.85;
    targetDilation = 0.95;
  } else if (cat.state === 'grabbed') {
    if (cat.centrifugalPull > 0.22) {
      targetSquint = 0.0;
      targetDilation = 1.55;
    } else if (cat.grabZone === 'tail') {
      targetSquint = 0.74;
      targetDilation = 0.58;
    } else if (cat.grabZone === 'butt') {
      targetSquint = 0.0;
      targetDilation = 1.4;
    } else if (cat.grabZone === 'scruff') {
      targetSquint = 0.44;
      targetDilation = 0.95;
    } else {
      targetSquint = 0.12;
      targetDilation = 1.18;
    }
  } else if (cat.state === 'vengeance' || cat.guardingTrophy || cat.annoyedTimer > 0) {
    targetSquint = 0.68;
    targetDilation = 0.52;
  } else if (cat.state === 'eye_react') {
    if (cat.eyeReactKind === 'grumpy_glare') {
      targetSquint = 0.76;
      targetDilation = 0.62;
    } else if (cat.eyeReactKind === 'startled_hiss') {
      targetSquint = 0.08;
      targetDilation = 0.48;
    } else {
      targetSquint = 0.48;
      targetDilation = 0.72;
    }
  } else if (
    cat.state === 'rat_stalk' ||
    cat.state === 'rat_chase' ||
    cat.state === 'rat_swat' ||
    cat.state === 'sneak_attack' ||
    cat.state === 'snow_play' ||
    cat.state === 'jump_prep'
  ) {
    targetSquint = 0.06;
    targetDilation = 1.42;
  } else if (
    cat.state === 'falling' ||
    cat.state === 'jump' ||
    cat.state === 'climb_background'
  ) {
    targetSquint = 0.05;
    targetDilation = 1.32;
  }

  cat.eyeSquint = damp(cat.eyeSquint, targetSquint, 8.5, safeDt);
  cat.pupilDilation = damp(cat.pupilDilation, targetDilation, 9, safeDt);

  const updatedParts = computePartPositions(cat);
  cat.leftPupilWorld = updatedParts.leftPupil;
  cat.rightPupilWorld = updatedParts.rightPupil;

  // --- Solve 8-node Verlet tail chain hard-anchored to exact pelvis socket ---
  const finalPelvis = getCatPelvisWorld(cat);
  solveTailChain(cat, safeDt, finalPelvis, floorY, aux.clock);

  // Final hard-anchor guarantee after all position/flip/pose updates
  enforceTailHardAnchorAndRigidChain(cat, finalPelvis);

  // --- Update tight interactive bounding box ---
  updateCatBBox(cat, safeW, safeH);
}
