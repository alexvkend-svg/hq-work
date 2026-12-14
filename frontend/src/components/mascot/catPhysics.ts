import {
  CatRuntime,
  EyeReactKind,
  GrabZone,
  HoverZone,
  LiePose,
  SitPose,
  SurfaceRect,
  TailNode,
  Vec2,
} from './catTypes';

const GRAVITY = 1650;
const FLOOR_MARGIN = 22;
const WALL_MARGIN = 30;
const TAIL_NODE_COUNT = 8;
const TAIL_SEG_LEN = 7.2;

const LIE_POSES: readonly LiePose[] = [
  'curled',
  'flat_belly',
  'chin_paws',
  'loaf',
  'belly_up',
  'one_eye_doze',
];

const SIT_POSES: readonly SitPose[] = ['tidy', 'slouched', 'groom'];

const EYE_REACT_KINDS: readonly EyeReactKind[] = [
  'single_slap',
  'double_bat',
  'startled_hiss',
  'grumpy_glare',
];

const EYE_POKE_BUBBLES: Record<EyeReactKind, readonly string[]> = {
  single_slap: ['Эй!', 'Руки убери'],
  double_bat: ['Эй!', 'Не тычь в глаз...'],
  startled_hiss: ['Ш-ш-ш!'],
  grumpy_glare: ['Не тычь в глаз...', 'Руки убери'],
};

interface CatAuxState {
  prevGrabPoint: Vec2;
  smoothGrabVel: Vec2;
  prevGrabVel: Vec2;
  blinkProgress: number;
  earFlickProgress: number;
  liePoseCursor: number;
  swatHitApplied: boolean;
  clock: number;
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
    };
    auxMap.set(cat, aux);
  }
  return aux;
}

interface CatPartPositions {
  bodyCenter: Vec2;
  headCenter: Vec2;
  eyesCenter: Vec2;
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

function computePartPositions(cat: CatRuntime): CatPartPositions {
  const x = cat.x;
  const y = cat.y;
  const f = cat.facing;

  if (cat.state === 'grabbed') {
    const gx = cat.grabPoint.x;
    const gy = cat.grabPoint.y;

    if (cat.grabZone === 'scruff') {
      const dx = Math.sin(cat.ragdollAngle);
      const dy = Math.cos(cat.ragdollAngle);
      const scruffPos = { x: gx, y: gy + cat.scruffStretch };
      const headCenter = {
        x: scruffPos.x + f * 5 - dx * 3,
        y: scruffPos.y - 4,
      };
      const eyesCenter = { x: headCenter.x + f * 4, y: headCenter.y - 1 };
      const bodyCenter = {
        x: scruffPos.x + dx * 18,
        y: scruffPos.y + dy * 18,
      };
      const buttPos = {
        x: scruffPos.x + dx * 33,
        y: scruffPos.y + dy * 33,
      };
      const tailRoot = {
        x: scruffPos.x + dx * 36 - f * 3,
        y: scruffPos.y + dy * 36,
      };
      return {
        bodyCenter,
        headCenter,
        eyesCenter,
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
      const hangLen = Math.max(12, cat.tailGrabIdx * TAIL_SEG_LEN);
      const tailRoot = {
        x: gx + dx * hangLen,
        y: gy + dy * hangLen,
      };
      const buttPos = {
        x: tailRoot.x + dx * 5,
        y: tailRoot.y + dy * 5,
      };
      const bodyCenter = {
        x: tailRoot.x + dx * 20,
        y: tailRoot.y + dy * 20,
      };
      const headCenter = {
        x: tailRoot.x + dx * 34 + f * 4,
        y: tailRoot.y + dy * 34,
      };
      const eyesCenter = { x: headCenter.x + f * 4, y: headCenter.y + 1 };
      const scruffPos = {
        x: tailRoot.x + dx * 28,
        y: tailRoot.y + dy * 28,
      };
      return {
        bodyCenter,
        headCenter,
        eyesCenter,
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
      const eyesCenter = { x: headCenter.x + f * 3, y: headCenter.y + 2 };
      const scruffPos = {
        x: buttPos.x + dx * 24,
        y: buttPos.y + dy * 24,
      };
      const tailRoot = { x: buttPos.x - f * 5, y: buttPos.y - 2 };
      return {
        bodyCenter,
        headCenter,
        eyesCenter,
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
    const eyesCenter = { x: headCenter.x + f * 4, y: headCenter.y - 1 };
    const scruffPos = { x: bodyCenter.x + f * 10, y: bodyCenter.y - 5 };
    const buttPos = {
      x: bodyCenter.x - f * 16,
      y: bodyCenter.y + 5 - sinA * 6,
    };
    const tailRoot = { x: buttPos.x - f * 5, y: buttPos.y + 1 };
    return {
      bodyCenter,
      headCenter,
      eyesCenter,
      scruffPos,
      buttPos,
      tailRoot,
      petCenter: { x: headCenter.x, y: headCenter.y - 6 },
    };
  }

  if (cat.state === 'perch_lie') {
    if (cat.liePose === 'curled') {
      const bodyCenter = { x, y: y - 12 };
      const headCenter = { x: x + f * 12, y: y - 14 };
      return {
        bodyCenter,
        headCenter,
        eyesCenter: { x: headCenter.x + f * 4, y: headCenter.y },
        scruffPos: { x: x + f * 1, y: y - 16 },
        buttPos: { x: x - f * 13, y: y - 12 },
        tailRoot: { x: x - f * 16, y: y - 10 },
        petCenter: { x: x + f * 5, y: y - 24 },
      };
    }

    if (cat.liePose === 'loaf') {
      const bodyCenter = { x, y: y - 14 };
      const headCenter = { x: x + f * 16, y: y - 20 };
      return {
        bodyCenter,
        headCenter,
        eyesCenter: { x: headCenter.x + f * 4, y: headCenter.y },
        scruffPos: { x: x + f * 4, y: y - 21 },
        buttPos: { x: x - f * 15, y: y - 14 },
        tailRoot: { x: x - f * 19, y: y - 11 },
        petCenter: { x: x + f * 8, y: y - 29 },
      };
    }

    if (cat.liePose === 'belly_up') {
      const bodyCenter = { x, y: y - 12 };
      const headCenter = { x: x + f * 20, y: y - 13 };
      return {
        bodyCenter,
        headCenter,
        eyesCenter: { x: headCenter.x + f * 3, y: headCenter.y - 1 },
        scruffPos: { x: x + f * 9, y: y - 12 },
        buttPos: { x: x - f * 16, y: y - 12 },
        tailRoot: { x: x - f * 21, y: y - 10 },
        petCenter: { x: x + f * 1, y: y - 22 },
      };
    }

    // flat_belly, chin_paws, one_eye_doze
    const bodyCenter = { x, y: y - 11 };
    const headCenter = { x: x + f * 21, y: y - 13 };
    return {
      bodyCenter,
      headCenter,
      eyesCenter: { x: headCenter.x + f * 4, y: headCenter.y },
      scruffPos: { x: x + f * 9, y: y - 16 },
      buttPos: { x: x - f * 18, y: y - 12 },
      tailRoot: { x: x - f * 23, y: y - 10 },
      petCenter: { x: x + f * 8, y: y - 23 },
    };
  }

  if (
    cat.state === 'idle_sit' ||
    cat.state === 'petted' ||
    cat.state === 'eye_react'
  ) {
    const slouchY =
      cat.state === 'idle_sit' && cat.sitPose === 'slouched'
        ? 3
        : cat.state === 'idle_sit' && cat.sitPose === 'groom'
          ? 5
          : 0;
    const bodyCenter = { x, y: y - 17 };
    const headCenter = { x: x + f * 9, y: y - 35 + slouchY };
    return {
      bodyCenter,
      headCenter,
      eyesCenter: { x: headCenter.x + f * 4, y: headCenter.y },
      scruffPos: { x: x - f * 3, y: y - 29 + slouchY * 0.5 },
      buttPos: { x: x - f * 13, y: y - 11 },
      tailRoot: { x: x - f * 16, y: y - 10 },
      petCenter: { x: x + f * 8, y: y - 44 + slouchY },
    };
  }

  if (cat.state === 'rat_stalk') {
    const bodyCenter = { x, y: y - 14 };
    const headCenter = { x: x + f * 23, y: y - 17 };
    return {
      bodyCenter,
      headCenter,
      eyesCenter: { x: headCenter.x + f * 4, y: headCenter.y },
      scruffPos: { x: x + f * 10, y: y - 19 },
      buttPos: { x: x - f * 18, y: y - 15 },
      tailRoot: { x: x - f * 23, y: y - 14 },
      petCenter: { x: x + f * 10, y: y - 26 },
    };
  }

  // idle_stand, walk, run, jump, falling, landing_shake, rat_chase, rat_swat
  const bob =
    cat.state === 'walk' || cat.state === 'run' || cat.state === 'rat_chase'
      ? Math.sin(cat.walkPhase * 2) * 1.6
      : 0;
  const bodyCenter = { x, y: y - 20 + bob };
  const headCenter = { x: x + f * 20, y: y - 29 + bob * 0.7 };
  return {
    bodyCenter,
    headCenter,
    eyesCenter: { x: headCenter.x + f * 4, y: headCenter.y },
    scruffPos: { x: x + f * 8, y: y - 27 + bob * 0.7 },
    buttPos: { x: x - f * 17, y: y - 19 + bob },
    tailRoot: { x: x - f * 22, y: y - 20 + bob },
    petCenter: { x: x + f * 14, y: y - 38 + bob * 0.7 },
  };
}

function createInitialTail(rootX: number, rootY: number, facing: 1 | -1): TailNode[] {
  const nodes: TailNode[] = [];
  for (let i = 0; i < TAIL_NODE_COUNT; i++) {
    const t = i / (TAIL_NODE_COUNT - 1);
    const nx = rootX - facing * i * TAIL_SEG_LEN * 0.72;
    const ny = rootY - Math.sin(t * Math.PI * 0.85) * 14 - i * 1.4;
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

  const cat: CatRuntime = {
    x: startX,
    y: startY,
    vx: 0,
    vy: 0,
    facing,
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
    furPuff: 0,
    squashX: 1,
    squashY: 1,
    shakeTimer: 0,
    purrIntensity: 0,
    purrWavePhase: 0,
    petAccum: 0,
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
    limbSwing: 0,
    limbSwingVel: 0,
    tail: createInitialTail(startX - facing * 15, startY - 10, facing),
    tailGrabIdx: 4,
    perchedNodeId: null,
    perchedRelX: 0,
    targetX: startX,
    targetY: startY,
    targetNodeId: null,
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

  // 1. Eyes (highest priority — tight elliptical region directly over the eyes)
  const ex = (mx - parts.eyesCenter.x) / 8.5;
  const ey = (my - parts.eyesCenter.y) / 6;
  if (ex * ex + ey * ey <= 1) {
    return 'eyes';
  }

  // 2. Scruff (back of neck)
  if (distSq(mx, my, parts.scruffPos.x, parts.scruffPos.y) <= 10.5 * 10.5) {
    return 'scruff';
  }

  // 3. Butt (hindquarters core — checked before tail root so butt isn't swallowed by tail[0..1])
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

  // 5. Pet zone (head crown / ears / upper back)
  if (
    distSq(mx, my, parts.petCenter.x, parts.petCenter.y) <= 15 * 15 ||
    (my <= parts.headCenter.y - 3 &&
      distSq(mx, my, parts.headCenter.x, parts.headCenter.y) <= 16.5 * 16.5) ||
    (my <= parts.bodyCenter.y - 6 &&
      distSq(mx, my, parts.bodyCenter.x, parts.bodyCenter.y - 10) <= 13 * 13)
  ) {
    return 'pet';
  }

  // 6. Torso (body center ellipse or head fallback)
  const bx = (mx - parts.bodyCenter.x) / 25;
  const by = (my - parts.bodyCenter.y) / 18;
  if (
    bx * bx + by * by <= 1 ||
    distSq(mx, my, parts.headCenter.x, parts.headCenter.y) <= 17.5 * 17.5
  ) {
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

export function startCatGrab(cat: CatRuntime, mx: number, my: number): GrabZone {
  const hover = hitTestCatZones(cat, mx, my);
  let zone: GrabZone;

  if (hover === 'tail') {
    zone = 'tail';
  } else if (hover === 'scruff' || hover === 'pet' || hover === 'eyes') {
    zone = 'scruff';
  } else if (hover === 'butt') {
    zone = 'butt';
  } else if (hover === 'torso') {
    zone = 'torso';
  } else {
    // Fallback when clicking inside bbox edge: pick nearest grab region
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
  cat.vx = 0;
  cat.vy = 0;
  cat.stateTimer = 0;
  cat.stateDuration = 999;
  cat.swatProgress = 0;
  cat.purrIntensity *= 0.15;
  cat.petAccum = 0;
  cat.squashX = 1;
  cat.squashY = 1;

  const aux = getAux(cat);
  aux.prevGrabPoint = { x: mx, y: my };
  aux.smoothGrabVel = { x: 0, y: 0 };
  aux.prevGrabVel = { x: 0, y: 0 };

  if (zone === 'scruff') {
    cat.scruffStretch = 15;
    cat.ragdollAngle = 0;
    cat.ragdollAngVel = clamp(-cat.mouseVel.x * 0.0025, -2.5, 2.5);
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
  } else if (zone === 'tail') {
    cat.tailGrabIdx = findNearestTailNodeIndex(cat, mx, my);
    cat.scruffStretch = 0;
    cat.ragdollAngle = Math.PI;
    cat.ragdollAngVel = clamp(-cat.mouseVel.x * 0.004, -3.5, 3.5);
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
    cat.furPuff = 0.45;
    cat.bubbleText = 'Мяу?!';
    cat.bubbleTimer = 1.3;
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
    cat.ragdollAngVel = clamp(-cat.mouseVel.x * 0.0025, -2.5, 2.5);
    cat.limbSwing = 0;
    cat.limbSwingVel = 0;
  }

  // If rat was active while user grabbed the cat, let rat flee smoothly
  if (cat.rat.active) {
    cat.rat.fleeing = true;
  }

  return zone;
}

export function releaseCatGrab(cat: CatRuntime): void {
  if (cat.state !== 'grabbed') return;

  const aux = getAux(cat);
  const rawVx =
    Math.abs(aux.smoothGrabVel.x) > 12 ? aux.smoothGrabVel.x : cat.mouseVel.x;
  const rawVy =
    Math.abs(aux.smoothGrabVel.y) > 12 ? aux.smoothGrabVel.y : cat.mouseVel.y;

  cat.vx = clamp(rawVx * 0.55, -520, 520);
  cat.vy = clamp(rawVy * 0.45, -420, 320);

  if (Math.abs(cat.vx) > 25) {
    cat.facing = cat.vx >= 0 ? 1 : -1;
  }

  cat.state = 'falling';
  cat.grabZone = 'none';
  cat.scruffStretch = 0;
  cat.stateTimer = 0;
  cat.stateDuration = 3;
  cat.ragdollAngVel *= 0.35;
}

function solveTailChain(
  cat: CatRuntime,
  dt: number,
  tailRoot: Vec2,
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

  // Pin root node to hindquarters
  tail[0].x = tailRoot.x;
  tail[0].y = tailRoot.y;
  tail[0].px = tailRoot.x;
  tail[0].py = tailRoot.y;

  if (isTailGrabbed) {
    tail[grabIdx].x = cat.grabPoint.x;
    tail[grabIdx].y = cat.grabPoint.y;
    tail[grabIdx].px = cat.grabPoint.x;
    tail[grabIdx].py = cat.grabPoint.y;
  }

  for (let i = 1; i < n; i++) {
    if (isTailGrabbed && i === grabIdx) continue;
    const node = tail[i];
    const t = i / (n - 1);
    const vx = clamp((node.x - node.px) * damping, -28, 28);
    const vy = clamp((node.y - node.py) * damping, -28, 28);

    let ax = 0;
    let ay = 520;

    if (cat.state === 'grabbed') {
      if (cat.grabZone === 'scruff') {
        // Limp hanging tail
        ax = Math.sin(cat.ragdollAngle) * 180;
        ay = 1120;
      } else if (cat.grabZone === 'tail') {
        // Free tip beyond grab point dangles; segment between butt and cursor stays taut
        ax = Math.sin(clock * 8 + i) * 90;
        ay = 820;
      } else {
        ax = -f * 140 + Math.sin(clock * 5 + i * 0.7) * 160;
        ay = 740;
      }
    } else if (cat.state === 'falling' || cat.state === 'jump') {
      ax = -cat.vx * 1.4 - f * 200;
      ay = -260 - cat.vy * 0.35;
    } else if (cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss') {
      // Stiff arched puffy tail straight up
      ax = -f * (120 + t * 180);
      ay = -1350;
    } else if (cat.state === 'perch_lie') {
      if (cat.liePose === 'curled' || cat.liePose === 'loaf') {
        // Curl warmly forward around side
        ax = f * (340 + t * 280);
        ay = 240 - Math.sin(clock * 1.1 + t * 2.5) * 45;
      } else {
        // Lazy slow tip flick
        ax = -f * 240 + Math.sin(clock * 1.5 - t * 3.1) * (110 + t * 150);
        ay = 280 - t * 160;
      }
    } else if (cat.state === 'rat_stalk') {
      // Low tense tail with rapid hunting tip twitch
      ax = -f * 520;
      ay = 140 + Math.sin(clock * 11 - t * 4.5) * (t > 0.45 ? 440 : 60);
    } else if (
      cat.state === 'walk' ||
      cat.state === 'run' ||
      cat.state === 'rat_chase'
    ) {
      const speedFactor = cat.state === 'walk' ? 1 : 1.45;
      ax = -f * 360 * speedFactor;
      ay = -420 + Math.sin(cat.walkPhase * 1.2 - t * 2.6) * 210;
    } else if (cat.state === 'petted') {
      // Happy high curled question-mark tail
      ax = -f * 140 + Math.sin(clock * 3.6 - t * 2.4) * 220;
      ay = -820 - t * 220;
    } else if (cat.state === 'landing_shake') {
      ax = Math.sin(clock * 34 + i * 0.8) * 950;
      ay = -280;
    } else {
      // idle_sit / idle_stand / rat_swat / eye_react: calm expressive swish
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

  // Distance constraint solver
  const iterations = isTailGrabbed ? 10 : 7;
  for (let iter = 0; iter < iterations; iter++) {
    tail[0].x = tailRoot.x;
    tail[0].y = tailRoot.y;

    if (isTailGrabbed) {
      tail[grabIdx].x = cat.grabPoint.x;
      tail[grabIdx].y = cat.grabPoint.y;
    }

    for (let i = 0; i < n - 1; i++) {
      const a = tail[i];
      const b = tail[i + 1];
      const aPinned = i === 0 || (isTailGrabbed && i === grabIdx);
      const bPinned = isTailGrabbed && i + 1 === grabIdx;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 0.0001;
      const diff = (d - TAIL_SEG_LEN) / d;

      if (aPinned && bPinned) {
        continue;
      } else if (aPinned) {
        b.x -= dx * diff;
        b.y -= dy * diff;
      } else if (bPinned) {
        a.x += dx * diff;
        a.y += dy * diff;
      } else {
        a.x += dx * diff * 0.5;
        a.y += dy * diff * 0.5;
        b.x -= dx * diff * 0.5;
        b.y -= dy * diff * 0.5;
      }
    }
  }

  // Keep tail from clipping far below viewport floor
  for (let i = 1; i < n; i++) {
    if (isTailGrabbed && i === grabIdx) continue;
    if (tail[i].y > floorY + 6) {
      tail[i].y = floorY + 6;
    }
  }
}

function updateCatBBox(cat: CatRuntime, vw: number, vh: number): void {
  const parts = computePartPositions(cat);

  let minX = Math.min(
    parts.bodyCenter.x - 32,
    parts.headCenter.x - 22,
    parts.buttPos.x - 20
  );
  let maxX = Math.max(
    parts.bodyCenter.x + 32,
    parts.headCenter.x + 22,
    parts.buttPos.x + 20
  );
  let minY = Math.min(
    parts.bodyCenter.y - 24,
    parts.headCenter.y - 24,
    parts.scruffPos.y - 16
  );
  let maxY = Math.max(
    cat.y + 8,
    parts.bodyCenter.y + 24,
    parts.headCenter.y + 20,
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
    minX = Math.min(minX, cat.grabPoint.x - 18);
    maxX = Math.max(maxX, cat.grabPoint.x + 18);
    minY = Math.min(minY, cat.grabPoint.y - 18);
    maxY = Math.max(maxY, cat.grabPoint.y + 18);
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

function launchJumpTo(
  cat: CatRuntime,
  targetX: number,
  targetY: number,
  targetNodeId: string | null
): void {
  const dx = targetX - cat.x;
  const dy = targetY - cat.y;
  const dist = Math.hypot(dx, dy);
  const flightTime = clamp(dist / 360, 0.38, 0.74);

  let vx = dx / flightTime;
  let vy = (dy - 0.5 * GRAVITY * flightTime * flightTime) / flightTime;

  // Always add an expressive upward leap arc
  if (vy > -280) {
    vy = Math.min(vy, -300 - Math.min(180, Math.abs(dx) * 0.35));
  }
  vy = clamp(vy, -980, -260);
  vx = clamp(vx, -520, 520);

  cat.vx = vx;
  cat.vy = vy;
  if (Math.abs(dx) > 4) {
    cat.facing = dx >= 0 ? 1 : -1;
  }

  cat.perchedNodeId = null;
  cat.targetX = targetX;
  cat.targetY = targetY;
  cat.targetNodeId = targetNodeId;
  cat.state = 'jump';
  cat.stateTimer = 0;
  cat.stateDuration = 2.0;
  cat.squashX = 0.84;
  cat.squashY = 1.22;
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
    const dy = cat.y - s.top; // positive if card is above cat
    if (dx <= 440 && dy >= -240 && dy <= 340 && s.width >= 110) {
      candidates.push(s);
    }
  }
  if (candidates.length === 0) return null;

  // Prefer nearer cards with slight randomness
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

function chooseNextAutonomousAction(
  cat: CatRuntime,
  vw: number,
  vh: number,
  surfaces: SurfaceRect[]
): void {
  const floorY = vh - FLOOR_MARGIN;

  // If perched on a card, decide whether to change pose, walk on card, jump to another card, or hop down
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
    if (r < 0.36 && cat.state !== 'perch_lie') {
      cat.state = 'perch_lie';
      cat.liePose = nextLiePose(cat);
      cat.stateTimer = 0;
      cat.stateDuration = randRange(7.5, 14.5);
      return;
    }

    if (r < 0.52 && cat.state === 'perch_lie') {
      // Shift into another cozy lie pose
      cat.liePose = nextLiePose(cat);
      cat.stateTimer = 0;
      cat.stateDuration = randRange(6.5, 12.0);
      return;
    }

    if (r < 0.68 && card.width >= 160) {
      // Walk along card top edge
      const targetX = randRange(card.left + 32, card.right - 32);
      if (Math.abs(targetX - cat.x) > 24) {
        cat.state = 'walk';
        cat.targetX = targetX;
        cat.targetY = card.top;
        cat.targetNodeId = card.id;
        cat.facing = targetX >= cat.x ? 1 : -1;
        cat.stateTimer = 0;
        cat.stateDuration = randRange(2.5, 5.0);
        return;
      }
    }

    if (r < 0.84) {
      const otherCard = findReachableCard(cat, surfaces);
      if (otherCard) {
        const tx = randRange(otherCard.left + 36, otherCard.right - 36);
        launchJumpTo(cat, tx, otherCard.top, otherCard.id);
        return;
      }
    }

    if (r < 0.93) {
      // Hop down to floor
      const dropX = clamp(
        cat.x + randRange(-150, 150),
        WALL_MARGIN + 20,
        vw - WALL_MARGIN - 20
      );
      launchJumpTo(cat, dropX, floorY, null);
      return;
    }

    // Sit and look around on card
    cat.state = 'idle_sit';
    cat.sitPose = pickRandom(SIT_POSES);
    cat.stateTimer = 0;
    cat.stateDuration = randRange(4.0, 8.0);
    return;
  }

  // On viewport floor
  const r = Math.random();

  if (r < 0.28) {
    // Jump onto a workspace card if one is reachable
    const card = findReachableCard(cat, surfaces);
    if (card) {
      const tx = randRange(card.left + 36, card.right - 36);
      launchJumpTo(cat, tx, card.top, card.id);
      return;
    }
  }

  if (r < 0.56) {
    // Walk to a new spot on the floor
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
      cat.facing = tx >= cat.x ? 1 : -1;
      cat.stateTimer = 0;
      cat.stateDuration = randRange(3.0, 7.0);
      return;
    }
  }

  if (r < 0.67) {
    // Occasional playful sprint across floor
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
      cat.facing = tx >= cat.x ? 1 : -1;
      cat.stateTimer = 0;
      cat.stateDuration = randRange(1.8, 3.6);
      return;
    }
  }

  if (r < 0.80) {
    // Lie down on the floor in one of the 6 cozy poses
    cat.state = 'perch_lie';
    cat.liePose = nextLiePose(cat);
    cat.stateTimer = 0;
    cat.stateDuration = randRange(6.0, 11.5);
    return;
  }

  if (r < 0.91) {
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

function spawnRat(cat: CatRuntime, vw: number, vh: number): void {
  const floorY = vh - FLOOR_MARGIN;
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
  };
  cat.nextRatCooldown = randRange(32, 52);

  // Engage cat in the hunt if not busy being grabbed/falling/petted
  if (
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'petted' &&
    cat.state !== 'eye_react'
  ) {
    if (cat.perchedNodeId) {
      const landX = clamp(
        cat.x + (fromLeft ? -90 : 90),
        WALL_MARGIN + 24,
        vw - WALL_MARGIN - 24
      );
      launchJumpTo(cat, landX, floorY, null);
    } else {
      cat.state = 'rat_stalk';
      cat.stateTimer = 0;
      cat.stateDuration = randRange(1.05, 1.7);
      cat.facing = cat.rat.x >= cat.x ? 1 : -1;
    }
  }
}

function updateRatEntity(
  cat: CatRuntime,
  dt: number,
  vw: number,
  vh: number
): void {
  const floorY = vh - FLOOR_MARGIN;
  const rat = cat.rat;

  if (!rat.active) {
    cat.nextRatCooldown -= dt;
    if (
      cat.nextRatCooldown <= 0 &&
      cat.state !== 'grabbed' &&
      cat.state !== 'falling' &&
      cat.state !== 'petted'
    ) {
      spawnRat(cat, vw, vh);
    }
    return;
  }

  // Update scurrying rat physics
  if (rat.fleeing) {
    const fleeSpeed = 340;
    rat.vx = lerp(rat.vx, rat.facing * fleeSpeed, dt * 8);
  } else {
    const baseSpeed = 112;
    rat.vx = lerp(rat.vx, rat.facing * baseSpeed, dt * 4);
  }

  rat.x += rat.vx * dt;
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

  rat.runPhase += dt * (rat.fleeing ? 26 : 15);
  rat.tailWave += dt * (rat.fleeing ? 18 : 10);

  // Deactivate once well offscreen
  if (rat.x < -55 || rat.x > vw + 55) {
    rat.active = false;
    rat.fleeing = false;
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

  // Timers & ambient animation phases
  cat.stateTimer += safeDt;
  cat.eyePokeCooldown = Math.max(0, cat.eyePokeCooldown - safeDt);
  cat.breathPhase += safeDt * (cat.state === 'perch_lie' ? 1.75 : 2.6);
  cat.whiskerPhase += safeDt * (2.2 + cat.purrIntensity * 4.5);
  cat.purrWavePhase += safeDt * (6.5 + cat.purrIntensity * 8.0);

  if (cat.bubbleTimer > 0) {
    cat.bubbleTimer = Math.max(0, cat.bubbleTimer - safeDt);
    if (cat.bubbleTimer === 0) {
      cat.bubbleText = '';
    }
  }

  // Smooth squash & stretch recovery
  cat.squashX = lerp(cat.squashX, 1, safeDt * 11);
  cat.squashY = lerp(cat.squashY, 1, safeDt * 11);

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

  // Update rat entity & cooldown
  updateRatEntity(cat, safeDt, safeW, safeH);

  // Hover zone detection (when not airborne/grabbed)
  if (
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'jump' &&
    cat.state !== 'landing_shake'
  ) {
    cat.hoverZone = hitTestCatZones(cat, cat.mouse.x, cat.mouse.y);
  } else {
    cat.hoverZone = 'none';
  }

  // --- Cursor hover reactions (Eye-poke & Petting) ---
  if (
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'jump' &&
    cat.state !== 'landing_shake'
  ) {
    // Eye poke has top priority
    if (
      cat.hoverZone === 'eyes' &&
      cat.eyePokeCooldown <= 0 &&
      cat.state !== 'eye_react'
    ) {
      const kind = pickRandom(EYE_REACT_KINDS);
      cat.state = 'eye_react';
      cat.eyeReactKind = kind;
      cat.swatTarget = { x: cat.mouse.x, y: cat.mouse.y };
      cat.swatProgress = 0;
      cat.stateTimer = 0;
      cat.facing = cat.mouse.x >= cat.x ? 1 : -1;
      cat.squashX = 0.9;
      cat.squashY = 1.12;
      cat.purrIntensity *= 0.2;
      cat.petAccum = 0;

      if (kind === 'single_slap') {
        cat.eyeReactTimer = 0.56;
        cat.stateDuration = 0.56;
      } else if (kind === 'double_bat') {
        cat.eyeReactTimer = 0.78;
        cat.stateDuration = 0.78;
      } else if (kind === 'startled_hiss') {
        cat.eyeReactTimer = 0.88;
        cat.stateDuration = 0.88;
        cat.furPuff = 1;
      } else {
        cat.eyeReactTimer = 1.15;
        cat.stateDuration = 1.15;
      }

      cat.eyePokeCooldown = 1.75;
      cat.bubbleText = pickRandom(EYE_POKE_BUBBLES[kind]);
      cat.bubbleTimer = Math.max(1.3, cat.stateDuration + 0.45);
    } else if (
      cat.hoverZone === 'pet' &&
      cat.mouseSpeed > 15 &&
      cat.mouseSpeed < 580 &&
      cat.state !== 'eye_react' &&
      cat.state !== 'rat_chase' &&
      cat.state !== 'rat_swat'
    ) {
      cat.petAccum = Math.min(2.0, cat.petAccum + safeDt * 2.4);
      if (cat.petAccum >= 0.1 || cat.state === 'petted') {
        if (cat.state !== 'petted') {
          cat.state = 'petted';
          cat.stateTimer = 0;
          cat.vx = 0;
        }
        cat.stateDuration = 0.85;
        cat.stateTimer = 0;
        cat.purrIntensity = clamp(cat.purrIntensity + safeDt * 1.45, 0, 1);
      }
    } else {
      cat.petAccum = Math.max(0, cat.petAccum - safeDt * 1.6);
      if (cat.state !== 'petted') {
        cat.purrIntensity = Math.max(0, cat.purrIntensity - safeDt * 0.75);
      }
    }
  } else {
    cat.petAccum = 0;
    cat.purrIntensity = Math.max(0, cat.purrIntensity - safeDt * 2.2);
  }

  // --- Card-Perching Live Riding ---
  let perchedRect: SurfaceRect | null = null;
  if (
    cat.perchedNodeId &&
    cat.state !== 'grabbed' &&
    cat.state !== 'falling' &&
    cat.state !== 'jump'
  ) {
    perchedRect = surfaces.find((s) => s.id === cat.perchedNodeId) || null;
    if (!perchedRect) {
      // Card disappeared / collapsed offscreen -> smoothly fall
      cat.perchedNodeId = null;
      cat.state = 'falling';
      cat.vy = 0;
      cat.stateTimer = 0;
    } else if (
      cat.state !== 'walk' &&
      cat.state !== 'run' &&
      cat.state !== 'rat_stalk' &&
      cat.state !== 'rat_chase'
    ) {
      cat.x = clamp(
        perchedRect.left + cat.perchedRelX,
        perchedRect.left + 26,
        perchedRect.right - 26
      );
      cat.y = perchedRect.top;
      cat.perchedRelX = cat.x - perchedRect.left;
    } else {
      // Walking on a live card top
      cat.y = perchedRect.top;
    }
  }

  // --- State Machine Step ---
  switch (cat.state) {
    case 'grabbed': {
      // Smooth cursor velocity & acceleration for realistic pendulum sway
      const instVx = clamp(
        (cat.grabPoint.x - aux.prevGrabPoint.x) / safeDt,
        -2200,
        2200
      );
      const instVy = clamp(
        (cat.grabPoint.y - aux.prevGrabPoint.y) / safeDt,
        -2200,
        2200
      );
      const velAlpha = 1 - Math.exp(-20 * safeDt);
      aux.prevGrabVel.x = aux.smoothGrabVel.x;
      aux.prevGrabVel.y = aux.smoothGrabVel.y;
      aux.smoothGrabVel.x = lerp(aux.smoothGrabVel.x, instVx, velAlpha);
      aux.smoothGrabVel.y = lerp(aux.smoothGrabVel.y, instVy, velAlpha);
      aux.prevGrabPoint.x = cat.grabPoint.x;
      aux.prevGrabPoint.y = cat.grabPoint.y;

      const gxAcc = clamp(
        (aux.smoothGrabVel.x - aux.prevGrabVel.x) / safeDt,
        -5200,
        5200
      );
      const gyAcc = clamp(
        (aux.smoothGrabVel.y - aux.prevGrabVel.y) / safeDt,
        -5200,
        5200
      );

      if (cat.grabZone === 'scruff') {
        // Neck pinned, scruff skin stretches 14–26px upward with cursor pull
        const upwardPull = Math.max(0, -aux.smoothGrabVel.y * 0.014) +
          Math.max(0, -gyAcc * 0.0018);
        const lateralPull = Math.min(4, Math.abs(aux.smoothGrabVel.x) * 0.004);
        const targetStretch = clamp(15 + upwardPull + lateralPull, 14, 26);
        cat.scruffStretch = lerp(cat.scruffStretch, targetStretch, safeDt * 14);

        const angAcc =
          -28 * Math.sin(cat.ragdollAngle) -
          5.2 * cat.ragdollAngVel -
          clamp(gxAcc * 0.0048, -19, 19);
        cat.ragdollAngVel += angAcc * safeDt;
        cat.ragdollAngle = clamp(
          cat.ragdollAngle + cat.ragdollAngVel * safeDt,
          -1.15,
          1.15
        );

        cat.x = cat.grabPoint.x + Math.sin(cat.ragdollAngle) * 38;
        cat.y =
          cat.grabPoint.y +
          cat.scruffStretch +
          Math.cos(cat.ragdollAngle) * 38;

        // Limp softly swaying paws
        const limbAcc =
          -18 * (cat.limbSwing - cat.ragdollAngle * 0.55) -
          6.5 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.2, 1.2);
      } else if (cat.grabZone === 'tail') {
        // Upside-down hanging around targetAngle = Math.PI
        const swing = cat.ragdollAngle - Math.PI;
        const angAcc =
          -24 * Math.sin(swing) -
          3.4 * cat.ragdollAngVel -
          clamp(gxAcc * 0.0068, -26, 26);
        cat.ragdollAngVel += angAcc * safeDt;
        const nextSwing = clamp(swing + cat.ragdollAngVel * safeDt, -1.35, 1.35);
        cat.ragdollAngle = Math.PI + nextSwing;

        const hangLen = Math.max(12, cat.tailGrabIdx * TAIL_SEG_LEN);
        const buttX = cat.grabPoint.x + Math.sin(nextSwing) * hangLen;
        const buttY = cat.grabPoint.y + Math.cos(nextSwing) * hangLen;
        cat.x = buttX + Math.sin(nextSwing) * 26;
        cat.y = buttY + Math.cos(nextSwing) * 26;

        // Frantic upside-down paw kicking
        const kickTarget = Math.sin(aux.clock * 24) * 1.15;
        const limbAcc = -65 * (cat.limbSwing - kickTarget) - 6.0 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.5, 1.5);
      } else if (cat.grabZone === 'butt') {
        // Hindquarters pinned, body sags head-down
        const targetAngle = cat.facing * 0.78;
        const angAcc =
          -22 * Math.sin(cat.ragdollAngle - targetAngle) -
          4.4 * cat.ragdollAngVel -
          clamp(gxAcc * 0.0052, -20, 20);
        cat.ragdollAngVel += angAcc * safeDt;
        cat.ragdollAngle = clamp(
          cat.ragdollAngle + cat.ragdollAngVel * safeDt,
          -1.35,
          1.35
        );

        cat.x = cat.grabPoint.x + Math.sin(cat.ragdollAngle) * 26;
        cat.y = cat.grabPoint.y + Math.cos(cat.ragdollAngle) * 26 + 12;

        // Front paws dangling downward
        const limbAcc =
          -20 * (cat.limbSwing + cat.ragdollAngle * 0.45) -
          5.0 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.2, 1.2);
      } else {
        // Torso grab: lifted by midsection, sagging head & hind with sway
        const angAcc =
          -26 * Math.sin(cat.ragdollAngle) -
          4.8 * cat.ragdollAngVel -
          clamp(gxAcc * 0.0046, -18, 18);
        cat.ragdollAngVel += angAcc * safeDt;
        cat.ragdollAngle = clamp(
          cat.ragdollAngle + cat.ragdollAngVel * safeDt,
          -0.95,
          0.95
        );

        cat.x = cat.grabPoint.x + Math.sin(cat.ragdollAngle) * 10;
        cat.y = cat.grabPoint.y + 22 + Math.cos(cat.ragdollAngle) * 4;

        const limbTarget = clamp(-aux.smoothGrabVel.x * 0.0012, -0.8, 0.8);
        const limbAcc = -24 * (cat.limbSwing - limbTarget) - 5.2 * cat.limbSwingVel;
        cat.limbSwingVel += limbAcc * safeDt;
        cat.limbSwing = clamp(cat.limbSwing + cat.limbSwingVel * safeDt, -1.1, 1.1);
      }
      break;
    }

    case 'falling':
    case 'jump': {
      const prevY = cat.y;
      cat.vy += GRAVITY * safeDt;
      cat.vx *= Math.pow(cat.state === 'falling' ? 0.992 : 0.997, safeDt * 60);
      cat.x += cat.vx * safeDt;
      cat.y += cat.vy * safeDt;

      // Soft wall bounce inside viewport
      if (cat.x < WALL_MARGIN) {
        cat.x = WALL_MARGIN;
        cat.vx = Math.abs(cat.vx) * 0.35;
        cat.facing = 1;
      } else if (cat.x > safeW - WALL_MARGIN) {
        cat.x = safeW - WALL_MARGIN;
        cat.vx = -Math.abs(cat.vx) * 0.35;
        cat.facing = -1;
      }

      // Gently upright ragdoll rotation in mid-air (cat righting reflex!)
      cat.ragdollAngle = lerp(cat.ragdollAngle, 0, safeDt * 7);
      cat.ragdollAngVel *= Math.pow(0.85, safeDt * 60);
      cat.limbSwing = lerp(cat.limbSwing, clamp(cat.vy * 0.001, -0.5, 0.6), safeDt * 8);

      // Swept landing check when descending
      let landed = false;
      if (cat.vy >= 0) {
        let bestSurface: SurfaceRect | null = null;
        for (let i = 0; i < surfaces.length; i++) {
          const s = surfaces[i];
          // If deliberately jumping to a specific card, allow landing on it or any crossed card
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
        const impactSpeed = Math.abs(cat.vy);
        cat.vx = 0;
        cat.vy = 0;
        cat.ragdollAngle = 0;
        cat.ragdollAngVel = 0;
        cat.targetNodeId = null;
        cat.squashX = 1.24;
        cat.squashY = 0.74;

        if (!wasJump || impactSpeed > 440) {
          cat.state = 'landing_shake';
          cat.shakeTimer = 0.48;
          cat.stateTimer = 0;
          cat.stateDuration = 0.48;
          cat.furPuff = 0.55;
        } else if (cat.rat.active && !cat.perchedNodeId) {
          cat.state = 'rat_stalk';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(0.7, 1.2);
        } else if (cat.perchedNodeId) {
          cat.state = 'perch_lie';
          cat.liePose = nextLiePose(cat);
          cat.stateTimer = 0;
          cat.stateDuration = randRange(7.5, 14.5);
        } else {
          cat.state = 'idle_sit';
          cat.sitPose = pickRandom(SIT_POSES);
          cat.stateTimer = 0;
          cat.stateDuration = randRange(3.5, 7.0);
        }
      }
      break;
    }

    case 'landing_shake': {
      cat.shakeTimer = Math.max(0, cat.shakeTimer - safeDt);
      cat.furPuff = lerp(cat.furPuff, cat.shakeTimer > 0.12 ? 0.65 : 0, safeDt * 12);
      if (cat.shakeTimer <= 0) {
        if (cat.rat.active && !cat.perchedNodeId) {
          cat.state = 'rat_stalk';
          cat.stateTimer = 0;
          cat.stateDuration = randRange(0.8, 1.3);
        } else if (cat.perchedNodeId) {
          cat.state = Math.random() < 0.7 ? 'perch_lie' : 'idle_sit';
          cat.liePose = nextLiePose(cat);
          cat.sitPose = pickRandom(SIT_POSES);
          cat.stateTimer = 0;
          cat.stateDuration = randRange(6.5, 12.5);
        } else {
          cat.state = 'idle_sit';
          cat.sitPose = pickRandom(SIT_POSES);
          cat.stateTimer = 0;
          cat.stateDuration = randRange(3.8, 7.2);
        }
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
        cat.furPuff = lerp(cat.furPuff, p < 0.75 ? 1.0 : 0.25, safeDt * 12);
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
      // Gentle subtle lean toward cursor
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
      const dx = cat.rat.x - cat.x;
      cat.facing = dx >= 0 ? 1 : -1;
      const creepSpeed = 38;
      cat.vx = cat.facing * creepSpeed;
      cat.x = clamp(cat.x + cat.vx * safeDt, WALL_MARGIN, safeW - WALL_MARGIN);
      cat.y = floorY;
      cat.walkPhase += safeDt * 4.2;

      if (cat.stateTimer >= cat.stateDuration || Math.abs(dx) < 110) {
        cat.state = 'rat_chase';
        cat.stateTimer = 0;
        cat.stateDuration = 6.0;
      }
      break;
    }

    case 'rat_chase': {
      if (!cat.rat.active) {
        chooseNextAutonomousAction(cat, safeW, safeH, surfaces);
        break;
      }
      const dx = cat.rat.x - cat.x;
      cat.facing = dx >= 0 ? 1 : -1;
      const chaseSpeed = 248;
      cat.vx = cat.facing * chaseSpeed;
      cat.x = clamp(cat.x + cat.vx * safeDt, WALL_MARGIN, safeW - WALL_MARGIN);
      cat.y = floorY;
      cat.walkPhase += safeDt * 16.5;

      if (Math.abs(dx) <= 44 && Math.abs(cat.rat.y - cat.y) <= 28) {
        cat.state = 'rat_swat';
        cat.stateTimer = 0;
        cat.stateDuration = 0.48;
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

      if (!aux.swatHitApplied && p >= 0.42 && cat.rat.active) {
        aux.swatHitApplied = true;
        cat.rat.fleeing = true;
        cat.rat.facing = cat.rat.x >= cat.x ? 1 : -1;
        cat.rat.vx = cat.rat.facing * 320;
        cat.rat.vy = -145;
      }

      if (cat.stateTimer >= cat.stateDuration) {
        cat.swatProgress = 0;
        cat.state = 'idle_stand';
        cat.stateTimer = 0;
        cat.stateDuration = randRange(1.4, 2.4);
      }
      break;
    }

    case 'walk':
    case 'run': {
      const speed = cat.state === 'run' ? 168 : 74;
      const dx = cat.targetX - cat.x;
      if (Math.abs(dx) <= 6 || cat.stateTimer >= cat.stateDuration) {
        cat.vx = 0;
        chooseNextAutonomousAction(cat, safeW, safeH, surfaces);
        break;
      }

      cat.facing = dx >= 0 ? 1 : -1;
      cat.vx = cat.facing * speed;
      cat.x += cat.vx * safeDt;
      cat.walkPhase += safeDt * (cat.state === 'run' ? 13.5 : 7.6);

      if (cat.perchedNodeId && perchedRect) {
        cat.y = perchedRect.top;
        cat.perchedRelX = cat.x - perchedRect.left;
        // If cat walks off the edge of the card, smoothly drop
        if (cat.x < perchedRect.left + 14 || cat.x > perchedRect.right - 14) {
          cat.perchedNodeId = null;
          cat.state = 'falling';
          cat.vy = 0;
          cat.stateTimer = 0;
        }
      } else {
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
        cat.y = floorY;
      }
      break;
    }

    case 'idle_sit':
    case 'idle_stand':
    case 'perch_lie': {
      cat.vx = 0;
      if (!cat.perchedNodeId) {
        cat.y = floorY;
        cat.x = clamp(cat.x, WALL_MARGIN, safeW - WALL_MARGIN);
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
    !(cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss') &&
    !(cat.state === 'grabbed' && cat.grabZone === 'tail')
  ) {
    cat.furPuff = lerp(cat.furPuff, 0, safeDt * 5.5);
  }

  // --- Expressive eyes: pupil tracking, dilation & tired/happy squint ---
  const parts = computePartPositions(cat);
  const lookTarget: Vec2 =
    cat.rat.active &&
    (cat.state === 'rat_stalk' ||
      cat.state === 'rat_chase' ||
      cat.state === 'rat_swat')
      ? { x: cat.rat.x, y: cat.rat.y - 6 }
      : cat.mouse;

  const lookDx = lookTarget.x - parts.eyesCenter.x;
  const lookDy = lookTarget.y - parts.eyesCenter.y;
  const lookDist = Math.hypot(lookDx, lookDy) || 1;
  const lookStrength = clamp(lookDist / 120, 0, 1);
  const targetPupilX = (lookDx / lookDist) * lookStrength;
  const targetPupilY = (lookDy / lookDist) * lookStrength;

  cat.pupilX = lerp(cat.pupilX, targetPupilX, safeDt * 12);
  cat.pupilY = lerp(cat.pupilY, targetPupilY, safeDt * 12);

  let targetSquint = 0.24; // signature tired heavy-lidded look
  let targetDilation = 1.0;

  if (cat.state === 'petted') {
    targetSquint = 0.92;
    targetDilation = 1.1;
  } else if (cat.state === 'perch_lie') {
    targetSquint =
      cat.liePose === 'curled'
        ? 0.96
        : cat.liePose === 'one_eye_doze'
          ? 0.58
          : 0.72;
    targetDilation = 0.95;
  } else if (cat.state === 'grabbed') {
    if (cat.grabZone === 'tail') {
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
    cat.state === 'rat_swat'
  ) {
    targetSquint = 0.06;
    targetDilation = 1.38;
  } else if (cat.state === 'falling' || cat.state === 'jump') {
    targetSquint = 0.05;
    targetDilation = 1.32;
  }

  cat.eyeSquint = lerp(cat.eyeSquint, targetSquint, safeDt * 8.5);
  cat.pupilDilation = lerp(cat.pupilDilation, targetDilation, safeDt * 9);

  // --- Solve 8-node Verlet tail chain ---
  solveTailChain(cat, safeDt, parts.tailRoot, floorY, aux.clock);

  // --- Update tight interactive bounding box ---
  updateCatBBox(cat, safeW, safeH);
}
