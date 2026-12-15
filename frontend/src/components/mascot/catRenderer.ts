import { getCatPelvisWorld } from './catPhysics';
import {
  CatRuntime,
  LiePose,
  RatEntity,
  ScratchMark,
  TailNode,
  TrophyPile,
  Vec2,
} from './catTypes';

// ── Palette tuned for OBHOD Space dark obsidian (#09090B) workspace ──
const FUR_DARK = '#0b0c11';
const FUR_MID = '#12141c';
const FUR_LIGHT = '#1a1d28';
const FUR_BELLY = '#171a24';
const FUR_LIMB_BACK = '#08090d';
const FUR_RIM = 'rgba(255, 255, 255, 0.14)';
const FUR_RIM_STRONG = 'rgba(255, 255, 255, 0.22)';
const EAR_INNER = '#261e2a';
const EYE_TOP = '#d6e883';
const EYE_BOT = '#b9cf5f';
const EYE_BAG_SHADOW = 'rgba(28, 22, 42, 0.78)';
const EYE_BAG_CREASE = 'rgba(182, 178, 214, 0.24)';
const WHISKER_COLOR = 'rgba(228, 228, 234, 0.55)';
const NOSE_COLOR = '#3a2d36';
const CLAW_COLOR = '#f1f3f8';

type EyeMood =
  | 'tired'
  | 'happy'
  | 'sleep'
  | 'one_eye_doze'
  | 'angry'
  | 'startled'
  | 'hunt'
  | 'limp'
  | 'dizzy'
  | 'yawn';

interface HeadOptions {
  hx: number;
  hy: number;
  rot: number;
  scale?: number;
  mood: EyeMood;
  facing: 1 | -1;
  cat: CatRuntime;
  nowSec: number;
  airplaneEars?: boolean;
  openHiss?: boolean;
  happyMouth?: boolean;
  upsideDown?: boolean;
  yawnAmount?: number;
  carryingMouse?: boolean;
  munchPhase?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function makeFurGradient(
  ctx: CanvasRenderingContext2D,
  yTop: number,
  yBot: number
): CanvasGradient {
  const g = ctx.createLinearGradient(0, yTop, 0, yBot);
  g.addColorStop(0, FUR_LIGHT);
  g.addColorStop(0.45, FUR_MID);
  g.addColorStop(1, FUR_DARK);
  return g;
}

/**
 * Draws a jagged scruffy fur silhouette around an ellipse,
 * adding deterministic spiky tufts that visibly flare when furPuff > 0.
 */
function traceScruffyBlob(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  tuftCount: number,
  puff: number,
  seed: number,
  spikeScale = 1
): void {
  const pts: Vec2[] = [];
  const total = tuftCount * 2;
  const puffAmp = (1 + puff * 1.15) * spikeScale;

  for (let i = 0; i < total; i++) {
    const a = (i / total) * Math.PI * 2;
    const isPeak = i % 2 === 0;
    const hash = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
    const frac = hash - Math.floor(hash);
    const topBias = Math.sin(a) < 0.25 ? 1.15 : 0.65;
    const spike = isPeak
      ? (1.8 + frac * 3.1) * puffAmp * topBias
      : -(0.35 + frac * 0.65);

    const angleJitter = isPeak ? (frac - 0.5) * 0.11 : 0;
    const aa = a + angleJitter;
    const x = cx + Math.cos(aa) * (rx + spike);
    const y = cy + Math.sin(aa) * (ry + spike * 0.85);
    pts.push({ x, y });
  }

  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 0; i < pts.length; i++) {
    const curr = pts[i];
    const next = pts[(i + 1) % pts.length];
    if (i % 2 === 0) {
      ctx.lineTo(next.x, next.y);
    } else {
      const mx = (curr.x + next.x) * 0.5;
      const my = (curr.y + next.y) * 0.5;
      ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
      ctx.lineTo(next.x, next.y);
    }
  }
  ctx.closePath();
}

/**
 * Draws extra crisp bristling spine/haunch/cheek tufts.
 */
function drawExtraTufts(
  ctx: CanvasRenderingContext2D,
  tufts: Array<{ x: number; y: number; angle: number; len: number; width: number }>,
  puff: number,
  fill: string | CanvasGradient = FUR_MID
): void {
  const scale = 1 + puff * 1.1;
  ctx.fillStyle = fill;
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1;

  for (const t of tufts) {
    const len = t.len * scale;
    const hw = t.width * 0.5;
    const cos = Math.cos(t.angle);
    const sin = Math.sin(t.angle);
    const px = -sin;
    const py = cos;

    ctx.beginPath();
    ctx.moveTo(t.x + px * hw, t.y + py * hw);
    ctx.lineTo(t.x + cos * len, t.y + sin * len);
    ctx.lineTo(t.x - px * hw, t.y - py * hw);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }
}

/**
 * Draws a cute round full-belly bulge when `cat.fullBelly > 0.04` (after eating a mouse!).
 */
function drawFullBellyBulge(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  fullBelly: number
): void {
  if (fullBelly <= 0.04) return;
  const amp = clamp(fullBelly, 0, 1);
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(cx, cy + amp * 2.4, rx * (0.76 + amp * 0.28), ry * (0.65 + amp * 0.62), 0, 0, Math.PI * 2);
  ctx.fillStyle = FUR_BELLY;
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws fading pale-silver claw scratch marks left on the dark workspace background
 * during `climb_background`.
 */
function drawScratchMarks(
  ctx: CanvasRenderingContext2D,
  marks: ScratchMark[]
): void {
  if (!marks || marks.length === 0) return;

  ctx.save();
  ctx.lineCap = 'round';

  for (const m of marks) {
    if (m.life <= 0 || m.maxLife <= 0) continue;
    const alpha = clamp(m.life / m.maxLife, 0, 1);
    const tilt = m.side * 0.16;

    ctx.save();
    ctx.translate(m.x, m.y);
    ctx.rotate(tilt);

    for (let i = -1; i <= 1; i++) {
      const ox = i * 3.4;
      const len = i === 0 ? 15 : 12;
      const grad = ctx.createLinearGradient(ox, -len * 0.5, ox, len * 0.5);
      grad.addColorStop(0, `rgba(235, 240, 255, ${(alpha * 0.52).toFixed(3)})`);
      grad.addColorStop(0.65, `rgba(205, 212, 232, ${(alpha * 0.28).toFixed(3)})`);
      grad.addColorStop(1, 'rgba(205, 212, 232, 0)');

      ctx.strokeStyle = grad;
      ctx.lineWidth = i === 0 ? 1.35 : 1.05;
      ctx.beginPath();
      ctx.moveTo(ox, -len * 0.5);
      ctx.quadraticCurveTo(ox + m.side * 1.4, 0, ox - m.side * 0.5, len * 0.5);
      ctx.stroke();
    }

    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws a single tiny limp caught mouse (used in trophy pile, cat jaws, and eating pose).
 */
function drawLimpMouse(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  rot: number,
  scale = 1,
  tailSway = 0
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  if (scale !== 1) ctx.scale(scale, scale);

  // Limp dangling pink tail
  ctx.beginPath();
  ctx.moveTo(-7.5, 0);
  ctx.quadraticCurveTo(-13.5, 2.5 + tailSway, -18.5, 5.5 - tailSway * 0.6);
  ctx.strokeStyle = '#c88293';
  ctx.lineWidth = 1.4;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Plump limp dark-gray mouse body
  ctx.beginPath();
  ctx.ellipse(0, 0, 8.2, 4.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = '#575c6d';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  // Round mouse ears
  ctx.beginPath();
  ctx.arc(3.6, -3.5, 2.5, 0, Math.PI * 2);
  ctx.fillStyle = '#62687b';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(3.7, -3.4, 1.3, 0, Math.PI * 2);
  ctx.fillStyle = '#b97b8c';
  ctx.fill();

  // Tiny pink nose
  ctx.beginPath();
  ctx.arc(8.1, 0.3, 1.05, 0, Math.PI * 2);
  ctx.fillStyle = '#de96a9';
  ctx.fill();

  // Cute tiny knocked-out 'x' eye
  ctx.strokeStyle = '#121319';
  ctx.lineWidth = 0.85;
  ctx.beginPath();
  ctx.moveTo(4.8, -1.2);
  ctx.lineTo(6.3, 0.3);
  ctx.moveTo(6.3, -1.2);
  ctx.lineTo(4.8, 0.3);
  ctx.stroke();

  // Tiny limp feet
  ctx.strokeStyle = '#b97b8c';
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(-3, 3.6);
  ctx.lineTo(-4.2, 6.2);
  ctx.moveTo(3, 3.6);
  ctx.lineTo(4.2, 6.0);
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the persistent mouse trophy stash on a floor or card corner,
 * with a subtle protective aura when the cat is guarding it!
 */
function drawTrophyPile(
  ctx: CanvasRenderingContext2D,
  pile: TrophyPile | null,
  guarding: boolean,
  nowSec: number
): void {
  if (!pile || pile.mice.length === 0) return;

  ctx.save();

  let maxAlpha = 0;
  for (const m of pile.mice) {
    const a = clamp(m.opacity ?? 1, 0, 1);
    if (a > maxAlpha) maxAlpha = a;
  }
  if (maxAlpha <= 0.005) {
    ctx.restore();
    return;
  }

  // Soft contact shadow under stash (scales with remaining mice opacity)
  const shadowRx = clamp(14 + pile.mice.length * 1.8, 14, 30);
  ctx.save();
  ctx.globalAlpha = maxAlpha;
  ctx.beginPath();
  ctx.ellipse(pile.x, pile.y - 0.5, shadowRx, 3.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.48)';
  ctx.fill();

  // Subtle protective warning aura when user hovers near the cat's stash!
  if (guarding) {
    const pulse = 0.55 + Math.sin(nowSec * 10) * 0.25;
    const grad = ctx.createRadialGradient(
      pile.x,
      pile.y - 6,
      4,
      pile.x,
      pile.y - 6,
      shadowRx + 14
    );
    grad.addColorStop(0, `rgba(214, 232, 131, ${(0.18 * pulse).toFixed(3)})`);
    grad.addColorStop(0.65, `rgba(235, 105, 105, ${(0.12 * pulse).toFixed(3)})`);
    grad.addColorStop(1, 'rgba(235, 105, 105, 0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.arc(pile.x, pile.y - 6, shadowRx + 14, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();

  for (const m of pile.mice) {
    const alpha = clamp(m.opacity ?? 1, 0, 1);
    if (alpha <= 0.005) continue;
    ctx.save();
    ctx.globalAlpha = alpha;
    drawLimpMouse(ctx, pile.x + m.ox, pile.y - 4 + m.oy, m.rot, 0.88, 0);
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Draws the 8-node Verlet spiky black fur tail in world space.
 */
function drawVerletTail(
  ctx: CanvasRenderingContext2D,
  tail: TailNode[],
  furPuff: number,
  anchorOverride?: Vec2
): void {
  if (!tail || tail.length < 2) return;

  const nodes: Vec2[] = tail.map((n, idx) =>
    idx === 0 && anchorOverride ? anchorOverride : { x: n.x, y: n.y }
  );

  const leftSide: Vec2[] = [];
  const rightSide: Vec2[] = [];
  const puffMult = 1 + furPuff * 0.72;

  for (let i = 0; i < nodes.length; i++) {
    const prev = nodes[Math.max(0, i - 1)];
    const next = nodes[Math.min(nodes.length - 1, i + 1)];
    let tx = next.x - prev.x;
    let ty = next.y - prev.y;
    const d = Math.hypot(tx, ty) || 1;
    tx /= d;
    ty /= d;
    const nx = -ty;
    const ny = tx;

    const frac = i / (nodes.length - 1);
    const baseRadius = (5.4 - frac * 2.1) * puffMult;

    const jagL =
      i > 0 && i < nodes.length - 1
        ? (i % 2 === 1 ? 2.6 : 0.7) * (1 + furPuff * 0.9)
        : 0;
    const jagR =
      i > 0 && i < nodes.length - 1
        ? (i % 2 === 0 ? 2.4 : 0.6) * (1 + furPuff * 0.9)
        : 0;

    leftSide.push({
      x: nodes[i].x + nx * (baseRadius + jagL) - tx * (jagL * 0.35),
      y: nodes[i].y + ny * (baseRadius + jagL) - ty * (jagL * 0.35),
    });
    rightSide.push({
      x: nodes[i].x - nx * (baseRadius + jagR) - tx * (jagR * 0.35),
      y: nodes[i].y - ny * (baseRadius + jagR) - ty * (jagR * 0.35),
    });
  }

  const last = nodes[nodes.length - 1];
  const prev = nodes[nodes.length - 2];
  let tipDx = last.x - prev.x;
  let tipDy = last.y - prev.y;
  const tipLen = Math.hypot(tipDx, tipDy) || 1;
  tipDx /= tipLen;
  tipDy /= tipLen;
  const tipNx = -tipDy;
  const tipNy = tipDx;
  const tipBoost = 1 + furPuff * 0.7;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(leftSide[0].x, leftSide[0].y);
  for (let i = 1; i < leftSide.length; i++) {
    const midX = (leftSide[i - 1].x + leftSide[i].x) * 0.5;
    const midY = (leftSide[i - 1].y + leftSide[i].y) * 0.5;
    if (i % 2 === 1) {
      ctx.lineTo(leftSide[i].x, leftSide[i].y);
    } else {
      ctx.quadraticCurveTo(midX, midY, leftSide[i].x, leftSide[i].y);
    }
  }

  // Ragged forked tip
  ctx.lineTo(
    last.x + tipDx * 5.2 * tipBoost + tipNx * 2.1,
    last.y + tipDy * 5.2 * tipBoost + tipNy * 2.1
  );
  ctx.lineTo(last.x + tipDx * 2.4, last.y + tipDy * 2.4);
  ctx.lineTo(
    last.x + tipDx * 6.2 * tipBoost - tipNx * 0.8,
    last.y + tipDy * 6.2 * tipBoost - tipNy * 0.8
  );
  ctx.lineTo(
    last.x + tipDx * 3.4 * tipBoost - tipNx * 2.8,
    last.y + tipDy * 3.4 * tipBoost - tipNy * 2.8
  );

  for (let i = rightSide.length - 1; i >= 0; i--) {
    ctx.lineTo(rightSide[i].x, rightSide[i].y);
  }
  ctx.closePath();

  ctx.fillStyle = FUR_MID;
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Subtle dark core shadow line along tail center
  ctx.beginPath();
  ctx.moveTo(nodes[0].x, nodes[0].y);
  for (let i = 1; i < nodes.length; i++) {
    ctx.lineTo(nodes[i].x, nodes[i].y);
  }
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.35)';
  ctx.lineWidth = 2.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Seamless pelvis socket fur tuft at tail[0] so root joins hindquarters cleanly
  ctx.beginPath();
  ctx.arc(nodes[0].x, nodes[0].y, 4.8 * puffMult, 0, Math.PI * 2);
  ctx.fillStyle = FUR_MID;
  ctx.fill();
  ctx.restore();
}

/**
 * Draws an articulated cat leg with subtle elbow/knee scruff tuft and rounded paw.
 */
function drawLimb(
  ctx: CanvasRenderingContext2D,
  sx: number,
  sy: number,
  px: number,
  py: number,
  bendSign: number,
  thickness: number,
  isBack: boolean,
  puff: number,
  showClaws = false
): void {
  const dx = px - sx;
  const dy = py - sy;
  const dist = Math.hypot(dx, dy) || 1;
  const mx = (sx + px) * 0.5 + (-dy / dist) * bendSign * Math.min(4.5, dist * 0.2);
  const my = (sy + py) * 0.5 + (dx / dist) * bendSign * Math.min(4.5, dist * 0.2);

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  // Subtle outer rim
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(mx, my, px, py);
  ctx.strokeStyle = isBack ? 'rgba(255,255,255,0.08)' : FUR_RIM;
  ctx.lineWidth = thickness + 2.1;
  ctx.stroke();

  // Main fur fill stroke
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.quadraticCurveTo(mx, my, px, py);
  ctx.strokeStyle = isBack ? FUR_LIMB_BACK : FUR_MID;
  ctx.lineWidth = thickness;
  ctx.stroke();

  // Little elbow/hock fur tuft
  if (!isBack) {
    const tuftDir = bendSign > 0 ? 1 : -1;
    const tuftLen = (2.6 + puff * 2.5) * tuftDir;
    ctx.beginPath();
    ctx.moveTo(mx, my - 1.5);
    ctx.lineTo(mx - tuftLen * 1.1, my + 1.2);
    ctx.lineTo(mx, my + 2.5);
    ctx.closePath();
    ctx.fillStyle = FUR_MID;
    ctx.fill();
  }

  // Rounded paw tip
  ctx.beginPath();
  ctx.ellipse(px + 1.0, py, thickness * 0.62, thickness * 0.44, 0, 0, Math.PI * 2);
  ctx.fillStyle = isBack ? FUR_LIMB_BACK : FUR_LIGHT;
  ctx.fill();
  ctx.strokeStyle = isBack ? 'rgba(255,255,255,0.08)' : FUR_RIM;
  ctx.lineWidth = 0.95;
  ctx.stroke();

  if (showClaws) {
    const ang = Math.atan2(py - my, px - mx);
    ctx.strokeStyle = CLAW_COLOR;
    ctx.lineWidth = 1.15;
    for (let c = -1; c <= 1; c++) {
      const ca = ang + c * 0.34;
      const cx0 = px + Math.cos(ca) * (thickness * 0.35);
      const cy0 = py + Math.sin(ca) * (thickness * 0.35);
      const cx1 = px + Math.cos(ca) * (thickness * 0.35 + 4.4);
      const cy1 = py + Math.sin(ca) * (thickness * 0.35 + 4.4);
      ctx.beginPath();
      ctx.moveTo(cx0, cy0);
      ctx.lineTo(cx1, cy1);
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draws one pointed triangular cat ear with optional iconic V-notch cut out of outer edge.
 */
function drawEar(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  baseRot: number,
  side: -1 | 1,
  hasNotch: boolean,
  flickAmount: number,
  airplane: boolean,
  puff: number
): void {
  ctx.save();
  ctx.translate(x, y);
  const airplaneRot = airplane ? side * 0.56 : 0;
  const flickRot = hasNotch ? -side * flickAmount * 0.42 : 0;
  ctx.rotate(baseRot + airplaneRot + flickRot);

  const h = 13.5 + puff * 1.4;
  const w = 6.2;

  ctx.beginPath();
  ctx.moveTo(-w * 0.85, 2.5);
  if (hasNotch && side === -1) {
    ctx.lineTo(-w * 0.55, -h * 0.36);
    ctx.lineTo(-w * 0.08, -h * 0.44);
    ctx.lineTo(-w * 0.42, -h * 0.62);
    ctx.lineTo(0, -h);
    ctx.lineTo(w * 0.88, 2.2);
  } else if (hasNotch && side === 1) {
    ctx.lineTo(-w * 0.85, 2.5);
    ctx.lineTo(0, -h);
    ctx.lineTo(w * 0.42, -h * 0.62);
    ctx.lineTo(w * 0.08, -h * 0.44);
    ctx.lineTo(w * 0.55, -h * 0.36);
    ctx.lineTo(w * 0.88, 2.2);
  } else {
    ctx.quadraticCurveTo(-w * 0.55, -h * 0.5, 0, -h);
    ctx.quadraticCurveTo(w * 0.55, -h * 0.5, w * 0.88, 2.2);
  }
  ctx.closePath();

  ctx.fillStyle = FUR_MID;
  ctx.fill();
  ctx.strokeStyle = FUR_RIM_STRONG;
  ctx.lineWidth = 1.1;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Muted dark inner ear triangle
  ctx.beginPath();
  ctx.moveTo(-w * 0.42, 0.8);
  ctx.lineTo(0, -h * 0.66);
  ctx.lineTo(w * 0.42, 0.8);
  ctx.closePath();
  ctx.fillStyle = EAR_INNER;
  ctx.fill();

  // Tiny ear-base fluff tuft
  ctx.beginPath();
  ctx.moveTo(-w * 0.3, 1.2);
  ctx.lineTo(side * 2.2, -1.8);
  ctx.lineTo(w * 0.2, 1.4);
  ctx.strokeStyle = 'rgba(255,255,255,0.12)';
  ctx.lineWidth = 0.85;
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws a spinning dizzy spiral pupil inside an eye when `cat.dizzyTimer > 0`.
 */
function drawDizzySpiral(
  ctx: CanvasRenderingContext2D,
  nowSec: number,
  dir: number
): void {
  ctx.save();
  ctx.rotate(nowSec * 9.5 * dir);
  ctx.beginPath();
  const turns = 2.15;
  const steps = 26;
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const ang = t * Math.PI * 2 * turns;
    const r = t * 3.8;
    const sx = Math.cos(ang) * r;
    const sy = Math.sin(ang) * r;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.strokeStyle = '#08090d';
  ctx.lineWidth = 1.15;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();
}

/**
 * Draws one large tired pale yellow-green eye with dark under-eye bag,
 * pupil tracking (aligned 1:1 with catPhysics' inner-pupil hitboxes!),
 * dizzy spiral mode, catchlights, and expressive lids.
 */
function drawEye(
  ctx: CanvasRenderingContext2D,
  ex: number,
  ey: number,
  rx: number,
  ry: number,
  isLeftViewer: boolean,
  mood: EyeMood,
  cat: CatRuntime,
  facing: 1 | -1,
  nowSec: number
): void {
  ctx.save();
  ctx.translate(ex, ey);

  // Dark under-eye bag (signature tired look!)
  ctx.beginPath();
  ctx.ellipse(0, ry * 0.72, rx * 0.92, ry * 0.42, 0, 0.08 * Math.PI, 0.92 * Math.PI);
  ctx.fillStyle = EYE_BAG_SHADOW;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, ry * 0.32, rx * 0.88, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.strokeStyle = EYE_BAG_CREASE;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Happy or yawning closed squint arcs (^ ^)
  if (mood === 'happy' || mood === 'yawn') {
    ctx.beginPath();
    ctx.moveTo(-rx * 0.85, 1.2);
    ctx.quadraticCurveTo(0, -ry * 0.85, rx * 0.85, 1.2);
    ctx.strokeStyle = '#e5efb3';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Sleeping closed arcs (or closed half of one_eye_doze)
  const forceClosed =
    mood === 'sleep' || (mood === 'one_eye_doze' && isLeftViewer);

  if (forceClosed || (cat.blinkAmount > 0.88 && mood !== 'dizzy')) {
    ctx.beginPath();
    ctx.moveTo(-rx * 0.85, 0.5);
    ctx.quadraticCurveTo(0, ry * 0.55, rx * 0.85, 0.5);
    ctx.strokeStyle = 'rgba(214, 232, 131, 0.65)';
    ctx.lineWidth = 1.65;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();
    return;
  }

  // Open eye shape (large expressive almond-round)
  ctx.save();
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.clip();

  // Pale yellow-green iris gradient
  const grad = ctx.createRadialGradient(-rx * 0.2, -ry * 0.2, 0.6, 0, 0, rx * 1.15);
  grad.addColorStop(0, '#e3f29a');
  grad.addColorStop(0.58, EYE_TOP);
  grad.addColorStop(1, EYE_BOT);
  ctx.fillStyle = grad;
  ctx.fillRect(-rx - 2, -ry - 2, rx * 2 + 4, ry * 2 + 4);

  // Soft top-lid shadow inside sclera
  ctx.fillStyle = 'rgba(22, 26, 14, 0.22)';
  ctx.fillRect(-rx, -ry, rx * 2, ry * 0.55);

  if (mood === 'dizzy') {
    // Swirling spiral pupils!
    drawDizzySpiral(ctx, nowSec, isLeftViewer ? 1 : -1);
  } else {
    // Pupil tracking offset matching catPhysics computePupilsFromHead (1.8 / 1.65)
    const px = clamp(cat.pupilX * facing, -1, 1) * 1.8;
    const py = clamp(cat.pupilY, -1, 1) * 1.65;

    let dilation = cat.pupilDilation;
    if (mood === 'startled') dilation = Math.max(dilation, 1.48);
    else if (mood === 'hunt') dilation = Math.max(dilation, 1.34);
    else if (mood === 'angry') dilation = Math.min(dilation, 0.42);
    else if (mood === 'limp') dilation = 0.85;

    const pupilRx = clamp(1.35 + (dilation - 0.5) * 2.55, 0.85, rx * 0.68);
    const pupilRy = clamp(ry * (0.64 + (dilation - 0.8) * 0.14), ry * 0.52, ry * 0.8);

    ctx.beginPath();
    ctx.ellipse(px, py, pupilRx, pupilRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#06070a';
    ctx.fill();

    // Crisp tiny white catchlights
    ctx.beginPath();
    ctx.arc(px - pupilRx * 0.35 - 0.7, py - pupilRy * 0.36, 1.25, 0, Math.PI * 2);
    ctx.fillStyle = '#ffffff';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(px + pupilRx * 0.38, py + pupilRy * 0.32, 0.55, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fill();
  }

  // Heavy tired top eyelid / angry slanted lid / blink curtain
  let lidDrop = 0.28 + cat.eyeSquint * 0.46;
  if (mood === 'startled' || mood === 'dizzy') lidDrop = 0.04;
  else if (mood === 'hunt') lidDrop = 0.14;
  else if (mood === 'one_eye_doze') lidDrop = 0.48;
  else if (mood === 'limp') lidDrop = 0.44;
  else if (mood === 'angry') lidDrop = 0.38;

  lidDrop = clamp(
    Math.max(lidDrop, mood === 'dizzy' ? 0 : cat.blinkAmount * 0.96),
    0.02,
    0.96
  );
  const lidY = -ry + ry * 2 * lidDrop;

  // Inward angry brow slant (\ /) inside ctx.scale(facing, 1)
  const isBackEye = isLeftViewer === (facing === 1);
  const angrySlant = isBackEye ? -2.4 : 2.4;

  ctx.beginPath();
  if (mood === 'angry') {
    ctx.moveTo(-rx - 2, -ry - 2);
    ctx.lineTo(rx + 2, -ry - 2);
    ctx.lineTo(rx + 2, lidY - angrySlant);
    ctx.lineTo(-rx - 2, lidY + angrySlant);
  } else {
    ctx.moveTo(-rx - 2, -ry - 2);
    ctx.lineTo(rx + 2, -ry - 2);
    ctx.lineTo(rx + 2, lidY);
    ctx.quadraticCurveTo(0, lidY + 1.1, -rx - 2, lidY);
  }
  ctx.closePath();
  ctx.fillStyle = FUR_MID;
  ctx.fill();

  // Subtle rim under top eyelid
  ctx.beginPath();
  if (mood === 'angry') {
    ctx.moveTo(-rx, lidY + angrySlant);
    ctx.lineTo(rx, lidY - angrySlant);
  } else {
    ctx.moveTo(-rx, lidY);
    ctx.quadraticCurveTo(0, lidY + 1.1, rx, lidY);
  }
  ctx.strokeStyle = 'rgba(0, 0, 0, 0.65)';
  ctx.lineWidth = 1.25;
  ctx.stroke();

  // Lower tired lid nudge when squinting
  if (cat.eyeSquint > 0.25 && mood !== 'startled' && mood !== 'dizzy') {
    const botLidY = ry - ry * 0.28 * cat.eyeSquint;
    ctx.fillStyle = FUR_MID;
    ctx.fillRect(-rx - 1, botLidY, rx * 2 + 2, ry);
  }

  ctx.restore();

  // Outer crisp eye socket outline
  ctx.beginPath();
  ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(5, 6, 9, 0.85)';
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.restore();
}

/**
 * Draws the scruffy head: disheveled crown/cheek tufts, notched left ear,
 * huge tired yellow-green eyes with dark under-eye bags, twitchy whiskers,
 * dark nose, expressive mouth (including big yawn & dangling mouse in jaws!).
 */
function drawCatHead(ctx: CanvasRenderingContext2D, opts: HeadOptions): void {
  const {
    hx,
    hy,
    rot,
    scale = 1,
    mood,
    facing,
    cat,
    nowSec,
    airplaneEars = false,
    openHiss = false,
    happyMouth = false,
    yawnAmount = 0,
    carryingMouse = false,
    munchPhase = 0,
  } = opts;

  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(rot);
  if (scale !== 1) ctx.scale(scale, scale);

  const puff = cat.furPuff;
  const rx = 14.5;
  const ry = 12.2;
  const earsFlat = airplaneEars || cat.annoyedTimer > 0.08 || cat.guardingTrophy;

  const leftNotchOnBackEar = facing === 1;

  // Back ear
  drawEar(
    ctx,
    -6.8,
    -9.2,
    -0.22,
    -1,
    leftNotchOnBackEar,
    cat.earFlickAmount,
    earsFlat,
    puff
  );

  // Front ear
  drawEar(
    ctx,
    7.2,
    -9.0,
    0.22,
    1,
    !leftNotchOnBackEar,
    cat.earFlickAmount,
    earsFlat,
    puff
  );

  // Main scruffy head silhouette
  traceScruffyBlob(ctx, 0, 0, rx, ry, 13, puff, 3.7, 0.95);
  ctx.fillStyle = makeFurGradient(ctx, -ry - 3, ry + 3);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.lineJoin = 'round';
  ctx.stroke();

  // Signature messy head-crown cowlicks & cheek fluff spikes
  drawExtraTufts(
    ctx,
    [
      { x: -1.5, y: -ry + 0.5, angle: -Math.PI * 0.62, len: 5.4, width: 3.4 },
      { x: 1.8, y: -ry + 0.4, angle: -Math.PI * 0.44, len: 4.5, width: 3.0 },
      { x: -rx + 1.2, y: 1.5, angle: Math.PI * 0.94, len: 5.0, width: 3.6 },
      { x: -rx + 2.2, y: 5.0, angle: Math.PI * 0.84, len: 4.2, width: 3.0 },
      { x: rx - 1.2, y: 2.0, angle: 0.08, len: 4.6, width: 3.3 },
      { x: rx - 2.0, y: 5.4, angle: 0.24, len: 3.8, width: 2.8 },
    ],
    puff,
    FUR_MID
  );

  // Subtle dark face-center depth shading
  ctx.beginPath();
  ctx.ellipse(2.2, 2.2, 9.5, 7.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 8, 12, 0.34)';
  ctx.fill();

  // Huge tired pale yellow-green eyes aligned 1:1 with catPhysics computePupilsFromHead!
  const eyeY = -0.8;
  const eyeOffsetX = 3.2;
  const effectiveMood: EyeMood = yawnAmount > 0.35 ? 'yawn' : mood;
  drawEye(
    ctx,
    eyeOffsetX - 5.7,
    eyeY,
    5.1,
    5.0,
    facing === 1,
    effectiveMood,
    cat,
    facing,
    nowSec
  );
  drawEye(
    ctx,
    eyeOffsetX + 5.7,
    eyeY,
    5.0,
    4.9,
    facing === -1,
    effectiveMood,
    cat,
    facing,
    nowSec
  );

  // Tiny dark nose
  const noseX = eyeOffsetX + 0.2;
  const noseY = 4.6;
  ctx.beginPath();
  ctx.moveTo(noseX - 2.0, noseY - 0.8);
  ctx.lineTo(noseX + 2.0, noseY - 0.8);
  ctx.lineTo(noseX, noseY + 1.4);
  ctx.closePath();
  ctx.fillStyle = NOSE_COLOR;
  ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.22)';
  ctx.fillRect(noseX - 0.6, noseY - 0.6, 1.0, 0.55);

  // Expressive mouth (yawn > hiss > munch > happy > startled > tired)
  if (yawnAmount > 0.15) {
    const yw = 2.6 + yawnAmount * 3.4;
    const yh = 1.6 + yawnAmount * 4.2;
    ctx.beginPath();
    ctx.ellipse(noseX, noseY + 3.6 + yawnAmount * 1.4, yw, yh, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#6b2738';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Cute curled pink tongue inside big yawn
    ctx.beginPath();
    ctx.ellipse(
      noseX,
      noseY + 5.2 + yawnAmount * 1.6,
      yw * 0.62,
      yh * 0.42,
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = '#c96f85';
    ctx.fill();

    // Tiny upper fangs
    ctx.fillStyle = '#f6f7fb';
    ctx.beginPath();
    ctx.moveTo(noseX - yw * 0.55, noseY + 1.9);
    ctx.lineTo(noseX - yw * 0.35, noseY + 4.0);
    ctx.lineTo(noseX - yw * 0.15, noseY + 2.0);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(noseX + yw * 0.15, noseY + 2.0);
    ctx.lineTo(noseX + yw * 0.35, noseY + 4.0);
    ctx.lineTo(noseX + yw * 0.55, noseY + 1.9);
    ctx.closePath();
    ctx.fill();
  } else if (openHiss) {
    ctx.beginPath();
    ctx.ellipse(noseX, noseY + 4.3, 4.4, 3.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5c1f2c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    ctx.fillStyle = '#f6f7fb';
    ctx.beginPath();
    ctx.moveTo(noseX - 2.6, noseY + 2.0);
    ctx.lineTo(noseX - 1.7, noseY + 4.8);
    ctx.lineTo(noseX - 0.8, noseY + 2.1);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(noseX + 0.8, noseY + 2.1);
    ctx.lineTo(noseX + 1.7, noseY + 4.8);
    ctx.lineTo(noseX + 2.6, noseY + 2.0);
    ctx.closePath();
    ctx.fill();
  } else if (munchPhase > 0) {
    const chomp = Math.abs(Math.sin(munchPhase));
    ctx.beginPath();
    ctx.ellipse(noseX, noseY + 3.4, 2.6, 0.8 + chomp * 2.0, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5a2430';
    ctx.fill();
  } else if (happyMouth) {
    ctx.beginPath();
    ctx.moveTo(noseX - 3.6, noseY + 2.4);
    ctx.quadraticCurveTo(noseX - 1.8, noseY + 4.6, noseX, noseY + 2.3);
    ctx.quadraticCurveTo(noseX + 1.8, noseY + 4.6, noseX + 3.6, noseY + 2.4);
    ctx.strokeStyle = 'rgba(232, 232, 240, 0.55)';
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (mood === 'startled' || mood === 'dizzy') {
    ctx.beginPath();
    ctx.ellipse(noseX, noseY + 3.6, 1.8, 2.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#2d1c24';
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,220,232,0.38)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(noseX, noseY + 1.4);
    ctx.lineTo(noseX, noseY + 2.7);
    ctx.moveTo(noseX - 3.0, noseY + 3.1);
    ctx.quadraticCurveTo(noseX, noseY + 2.4, noseX + 3.0, noseY + 3.1);
    ctx.strokeStyle = 'rgba(220, 220, 232, 0.36)';
    ctx.lineWidth = 1.0;
    ctx.lineCap = 'round';
    ctx.stroke();
  }

  // Caught limp mouse dangling from cat's jaws during `carrying_mouse`!
  if (carryingMouse) {
    const sway = Math.sin(nowSec * 9 + cat.walkPhase) * 0.14;
    drawLimpMouse(
      ctx,
      noseX + 3.5,
      noseY + 6.5,
      0.42 + sway,
      0.92,
      Math.sin(nowSec * 11) * 2.4
    );
  }

  // Expressive wispy whiskers (3 per cheek with independent subtle sine twitch)
  ctx.strokeStyle = WHISKER_COLOR;
  ctx.lineWidth = 0.85;
  ctx.lineCap = 'round';
  const wp = cat.whiskerPhase + nowSec * 1.4;

  const drawWhiskerSide = (dir: -1 | 1, ox: number) => {
    for (let i = 0; i < 3; i++) {
      const twitch = Math.sin(wp * (1.7 + i * 0.55) + i * 2.1 + dir) * 1.3;
      const baseAngle = (i - 1) * 0.22;
      const len = i === 1 ? 13.5 : 11.2;
      const sx = ox;
      const sy = noseY + 0.8 + (i - 1) * 1.65;
      const cx = sx + dir * len * 0.55;
      const cy = sy + Math.sin(baseAngle) * len * 0.35 - 1.1 + twitch * 0.45;
      const ex = sx + dir * len;
      const ey = sy + Math.sin(baseAngle) * len * 0.72 + 1.4 + twitch;
      ctx.beginPath();
      ctx.moveTo(sx, sy);
      ctx.quadraticCurveTo(cx, cy, ex, ey);
      ctx.stroke();
    }
  };

  drawWhiskerSide(-1, noseX - 5.2);
  drawWhiskerSide(1, noseX + 5.2);

  ctx.restore();
}

/**
 * Resolves eye mood across all states (including dizzy, spin, vengeance, sleep, yawn, trophy guard).
 */
function resolveEyeMood(cat: CatRuntime): EyeMood {
  if (cat.dizzyTimer > 0.05) return 'dizzy';
  if (cat.state === 'stretch_yawn' && cat.yawnAmount > 0.35) return 'yawn';
  if (cat.state === 'petted') return 'happy';
  if (cat.state === 'vengeance' || cat.guardingTrophy) return 'angry';
  if (cat.state === 'eye_react') return 'angry';
  if (cat.annoyedTimer > 0.15) return 'angry';
  if (
    cat.state === 'rat_stalk' ||
    cat.state === 'rat_chase' ||
    cat.state === 'rat_swat' ||
    cat.state === 'sneak_attack' ||
    cat.state === 'snow_play' ||
    cat.state === 'jump_prep'
  ) {
    return 'hunt';
  }
  if (cat.state === 'sleep') {
    if (cat.liePose === 'one_eye_doze') return 'one_eye_doze';
    return 'sleep';
  }
  if (cat.state === 'perch_lie') {
    if (cat.liePose === 'one_eye_doze') return 'one_eye_doze';
    if (
      cat.liePose === 'curled' ||
      cat.liePose === 'flat_belly' ||
      cat.liePose === 'belly_up'
    ) {
      return 'sleep';
    }
    return 'tired';
  }
  if (cat.state === 'falling' || cat.state === 'wall_splat') return 'startled';
  if (cat.state === 'grabbed') {
    if (Math.abs(cat.spinAngVel) > 4.5 || cat.centrifugalPull > 0.45) {
      return 'startled';
    }
    if (cat.grabZone === 'tail') return 'angry';
    if (cat.grabZone === 'butt') return 'startled';
    if (cat.grabZone === 'scruff') return 'limp';
    return 'tired';
  }
  return 'tired';
}

/**
 * Draws orbiting tiny yellow/white dizzy stars above the cat's head while `cat.dizzyTimer > 0`.
 */
function drawDizzyStars(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  headWorld: Vec2,
  nowSec: number
): void {
  if (cat.dizzyTimer <= 0.04) return;
  const alpha = clamp(cat.dizzyTimer / 0.4, 0, 1);
  const cx = headWorld.x;
  const cy = headWorld.y - 16;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Faint dizzy orbit ring
  ctx.beginPath();
  ctx.ellipse(cx, cy, 17, 5.2, 0, 0, Math.PI * 2);
  ctx.strokeStyle = 'rgba(214, 232, 131, 0.22)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  const starCount = 4;
  for (let i = 0; i < starCount; i++) {
    const ang = nowSec * 5.2 + (i * Math.PI * 2) / starCount;
    const sx = cx + Math.cos(ang) * 17;
    const sy = cy + Math.sin(ang) * 5.2;
    const size = 2.6 + (Math.sin(ang) + 1) * 0.9;

    ctx.save();
    ctx.translate(sx, sy);
    ctx.rotate(nowSec * 3 + i);
    ctx.beginPath();
    for (let p = 0; p < 8; p++) {
      const r = p % 2 === 0 ? size : size * 0.36;
      const a = (p * Math.PI) / 4;
      const px = Math.cos(a) * r;
      const py = Math.sin(a) * r;
      if (p === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? '#e6f48c' : '#ffffff';
    ctx.fill();
    ctx.restore();
  }

  ctx.restore();
}

/**
 * Renders the 6 distinct `perch_lie` / `sleep` poses with full belly & slow breathing!
 */
function renderPerchLieOrSleep(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): { headWorld: Vec2 } {
  const pose: LiePose = cat.liePose;
  const breathAmp = cat.state === 'sleep' ? 1.45 : 1.15;
  const breath = Math.sin(cat.breathPhase) * breathAmp;
  const puff = cat.furPuff;
  const mood = resolveEyeMood(cat);
  const full = cat.fullBelly;
  let localHead: Vec2 = { x: 14, y: -14 };

  if (pose === 'curled') {
    traceScruffyBlob(
      ctx,
      0,
      -12.0 - breath * 0.4,
      20.5 + full * 2.2,
      12.0 + breath * 0.45 + full * 1.6,
      14,
      puff,
      11.2
    );
    ctx.fillStyle = makeFurGradient(ctx, -25, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    localHead = { x: 11.5, y: -14.0 - breath * 0.25 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.22,
      scale: 0.94,
      mood: cat.state === 'sleep' ? 'sleep' : mood,
      facing: cat.facing,
      cat,
      nowSec,
      happyMouth: cat.purrIntensity > 0.25,
    });

    ctx.beginPath();
    ctx.ellipse(16.5, -2.5, 4.6, 2.7, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = FUR_LIGHT;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(-14, -5);
    ctx.quadraticCurveTo(0, 1.5, 13, -3.5);
    ctx.strokeStyle = FUR_DARK;
    ctx.lineWidth = 5.4;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1;
    ctx.stroke();
  } else if (pose === 'flat_belly') {
    drawLimb(ctx, -19, -6.0, -32, -2.2, -1, 4.4, true, puff);
    drawLimb(ctx, -17, -5.0, -29.5, -1.8, -1, 4.6, false, puff);
    drawLimb(ctx, 13, -4.5, 30, -2.0, 1, 4.4, true, puff);

    traceScruffyBlob(
      ctx,
      -2.0,
      -8.2 - breath * 0.3,
      24.5,
      7.8 + breath * 0.4 + full * 2.0,
      15,
      puff,
      19.4,
      0.85
    );
    ctx.fillStyle = makeFurGradient(ctx, -17, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    drawLimb(ctx, 14, -4.2, 32.5, -1.8, 1, 4.7, false, puff);

    localHead = { x: 20.5, y: -12.8 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.14,
      scale: 0.94,
      mood: cat.state === 'sleep' ? 'sleep' : mood,
      facing: cat.facing,
      cat,
      nowSec,
      happyMouth: cat.purrIntensity > 0.25,
    });
  } else if (pose === 'chin_paws') {
    traceScruffyBlob(
      ctx,
      -2.5,
      -10.2 - breath * 0.35,
      23.0,
      9.8 + breath * 0.4 + full * 1.8,
      14,
      puff,
      23.1
    );
    ctx.fillStyle = makeFurGradient(ctx, -21, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(-19.5, -8.5, 8.2, 6.2, -0.12, 0, Math.PI * 2);
    ctx.fillStyle = FUR_MID;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1;
    ctx.stroke();

    ctx.save();
    ctx.fillStyle = FUR_LIMB_BACK;
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(24.0, -2.4, 6.8, 2.7, 0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = FUR_LIGHT;
    ctx.beginPath();
    ctx.ellipse(20.0, -3.1, 6.8, 2.8, -0.14, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    localHead = { x: 20.6, y: -13.2 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.1,
      mood,
      facing: cat.facing,
      cat,
      nowSec,
      happyMouth: cat.purrIntensity > 0.25,
    });
  } else if (pose === 'loaf') {
    traceScruffyBlob(
      ctx,
      -1.5,
      -12.5 - breath * 0.35,
      22.0 + full * 2.0,
      12.0 + breath * 0.45 + full * 1.8,
      15,
      puff,
      31.7
    );
    ctx.fillStyle = makeFurGradient(ctx, -26, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(7, -1.2);
    ctx.quadraticCurveTo(13, -4.2, 18, -1.4);
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    localHead = { x: 15.8, y: -20.0 - breath * 0.3 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.03,
      mood,
      facing: cat.facing,
      cat,
      nowSec,
      happyMouth: cat.purrIntensity > 0.25,
    });
  } else if (pose === 'belly_up') {
    const pawTwitch = Math.sin(nowSec * 3.1) * 1.4;

    drawLimb(ctx, -11, -13, -14 + pawTwitch, -25.0, 1, 4.2, true, puff);
    drawLimb(ctx, 8, -13, 11 - pawTwitch, -24.5, -1, 4.2, true, puff);

    traceScruffyBlob(
      ctx,
      -1.5,
      -9.5 - breath * 0.35,
      23.2,
      9.4 + breath * 0.4 + full * 2.6,
      15,
      puff,
      41.2
    );
    ctx.fillStyle = makeFurGradient(ctx, -20, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Extra plump food-coma tummy patch facing upward!
    ctx.beginPath();
    ctx.ellipse(
      -1,
      -13.2 - breath * 0.3 - full * 1.8,
      13.5 + full * 3.2,
      4.8 + full * 2.8,
      0,
      0,
      Math.PI * 2
    );
    ctx.fillStyle = FUR_BELLY;
    ctx.fill();

    drawLimb(ctx, -8, -13.5, -10.5 - pawTwitch * 0.7, -26.5, 1, 4.6, false, puff);
    drawLimb(ctx, 10, -13.5, 14.5 + pawTwitch * 0.7, -26.0, -1, 4.6, false, puff);

    localHead = { x: 19.6, y: -13.0 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: Math.PI - 0.32,
      scale: 0.94,
      mood: cat.state === 'sleep' ? 'sleep' : mood,
      facing: cat.facing,
      cat,
      nowSec,
      upsideDown: true,
      happyMouth: cat.purrIntensity > 0.25,
    });
  } else {
    // one_eye_doze
    traceScruffyBlob(
      ctx,
      -2.0,
      -10.8 - breath * 0.35,
      23.8,
      10.6 + breath * 0.4 + full * 1.6,
      14,
      puff,
      52.8
    );
    ctx.fillStyle = makeFurGradient(ctx, -22, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    drawLimb(ctx, 13, -5.5, 25.5, -2.0, 1, 4.5, false, puff);

    localHead = { x: 20.5, y: -13.5 - breath * 0.2 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.12,
      mood,
      facing: cat.facing,
      cat,
      nowSec,
      happyMouth: cat.purrIntensity > 0.25,
    });
  }

  // Drifting 'z' when deeply asleep (especially in `sleep` state!)
  const isDeepSleep =
    cat.state === 'sleep' ||
    pose === 'curled' ||
    pose === 'flat_belly' ||
    pose === 'belly_up';
  if (isDeepSleep && pose !== 'one_eye_doze') {
    const zPhase = (nowSec * 0.5) % 1;
    const zAlpha = Math.sin(zPhase * Math.PI) * 0.58;
    ctx.save();
    ctx.scale(cat.facing, 1);
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = `rgba(214, 232, 131, ${zAlpha.toFixed(3)})`;
    ctx.fillText(
      'z',
      localHead.x * cat.facing + 6 + zPhase * 7,
      localHead.y - 12 - zPhase * 15
    );
    if (cat.state === 'sleep') {
      const z2 = (nowSec * 0.5 + 0.48) % 1;
      const a2 = Math.sin(z2 * Math.PI) * 0.42;
      ctx.font = '600 8.5px ui-sans-serif, system-ui, sans-serif';
      ctx.fillStyle = `rgba(214, 232, 131, ${a2.toFixed(3)})`;
      ctx.fillText(
        'z',
        localHead.x * cat.facing + 2 + z2 * 10,
        localHead.y - 16 - z2 * 18
      );
    }
    ctx.restore();
  }

  return {
    headWorld: {
      x: cat.x + localHead.x * cat.facing,
      y: cat.y + localHead.y,
    },
  };
}

/**
 * Renders seated poses (`tidy`, `slouched`, `groom`), `petted`, `eye_react`, `eating_mouse`, `landing_shake`.
 */
function renderSeatedOrReactive(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): { headWorld: Vec2; shoulderWorld: Vec2 } {
  const breath = Math.sin(cat.breathPhase) * 1.1;
  const puff = cat.furPuff;
  const mood = resolveEyeMood(cat);
  const isPetted = cat.state === 'petted';
  const isEating = cat.state === 'eating_mouse';
  const isHiss =
    (cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss') ||
    cat.guardingTrophy;
  const isGlare =
    cat.state === 'eye_react' && cat.eyeReactKind === 'grumpy_glare';
  const isSlouched = cat.state === 'idle_sit' && cat.sitPose === 'slouched';
  const isGroom = cat.state === 'idle_sit' && cat.sitPose === 'groom';

  if (isHiss && !isEating) {
    // Arched Halloween-cat back + bristled spiky fur + airplane ears + fangs!
    drawLimb(ctx, -14, -18, -17, -2, -1, 4.7, true, puff);
    drawLimb(ctx, 12, -18, 15, -2, 1, 4.7, true, puff);

    ctx.save();
    const archBoost = Math.max(0, cat.spineArch) * 8 + puff * 6;
    ctx.beginPath();
    ctx.moveTo(-18, -15);
    ctx.quadraticCurveTo(-2, -44 - archBoost, 15, -18);
    ctx.quadraticCurveTo(2, -22, -18, -15);
    ctx.closePath();
    ctx.fillStyle = makeFurGradient(ctx, -48, -12);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    const archTufts = [];
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const ax = -15 + t * 28;
      const ay = -18 - Math.sin(t * Math.PI) * (16 + archBoost * 0.65);
      const ang = -Math.PI * 0.5 + (t - 0.5) * 1.1;
      archTufts.push({ x: ax, y: ay, angle: ang, len: 6.5, width: 3.4 });
    }
    drawExtraTufts(ctx, archTufts, puff, FUR_MID);
    ctx.restore();

    drawLimb(ctx, -11, -17, -13, -2, -1, 5.0, false, puff);
    drawLimb(ctx, 10, -17, 12, -2, 1, 5.0, false, puff);

    const localHead = { x: 16.5, y: -28.0 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: -0.14,
      mood: 'angry',
      facing: cat.facing,
      cat,
      nowSec,
      airplaneEars: true,
      openHiss: true,
    });

    return {
      headWorld: { x: cat.x + localHead.x * cat.facing, y: cat.y + localHead.y },
      shoulderWorld: { x: cat.x + 11 * cat.facing, y: cat.y - 20 },
    };
  }

  // Smooth procedural crouch/slouch blend
  const crouchDip = cat.poseCrouch * 3.5;
  const leanY =
    (isPetted ? -2.4 : isEating ? 5.5 : isSlouched ? 3.0 : isGlare ? 1.5 : 0) +
    crouchDip;
  const leanX = isPetted ? 2.0 : isEating ? 5.2 : isSlouched ? 2.5 : 0;

  // Back haunch tucked neatly
  ctx.beginPath();
  ctx.ellipse(-10.5, -9.5, 10.5, 9.5, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = FUR_DARK;
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Seated pear-shaped scruffy torso (plumps visibly with cat.fullBelly!)
  const bellyBoost = cat.fullBelly * 3.6;
  traceScruffyBlob(
    ctx,
    -2.5 + leanX * 0.35 + bellyBoost * 0.4,
    -15.5 + leanY * 0.45 - breath * 0.35,
    13.2 + bellyBoost,
    14.5 + breath * 0.35 + bellyBoost * 0.4,
    14,
    puff,
    7.4
  );
  ctx.fillStyle = makeFurGradient(ctx, -31, -1);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Visible cute round full belly front bulge
  drawFullBellyBulge(ctx, 4.5 + bellyBoost * 0.5, -10.5, 8.5, 7.2, cat.fullBelly);

  // Back spine tufts
  drawExtraTufts(
    ctx,
    [
      { x: -12, y: -21, angle: -2.4, len: 4.5, width: 3.1 },
      { x: -13.5, y: -14, angle: -2.7, len: 4.2, width: 3.1 },
      { x: -11, y: -7, angle: 2.9, len: 3.8, width: 2.9 },
    ],
    puff
  );

  // Back front-leg
  drawLimb(
    ctx,
    5.5,
    -16 + leanY * 0.4,
    7.2 + (isSlouched || isEating ? 2.5 : 0),
    -2.0,
    1,
    4.4,
    true,
    puff
  );

  // Mouse being eaten on the floor right in front of paws!
  if (isEating) {
    const remaining = clamp(1 - cat.eatProgress * 0.82, 0.18, 1);
    drawLimpMouse(ctx, 18.5, -3.5, 0.1, remaining * 0.9, 0);

    // Tiny cute nom-crumb flecks floating while munching
    const chomp = (nowSec * 3.4) % 1;
    ctx.save();
    ctx.fillStyle = `rgba(214, 232, 131, ${(Math.sin(chomp * Math.PI) * 0.55).toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(16 + chomp * 5, -9 - chomp * 8, 1.2, 0, Math.PI * 2);
    ctx.arc(21 - chomp * 4, -8 - chomp * 10, 0.9, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Front leg (or grooming paw-licking animation!)
  const isSwatting =
    cat.state === 'rat_swat' ||
    (cat.state === 'eye_react' &&
      (cat.eyeReactKind === 'single_slap' || cat.eyeReactKind === 'double_bat'));

  if (isGroom) {
    const lick = Math.sin(nowSec * 8.2);
    drawLimb(
      ctx,
      6.5,
      -17,
      15.5 + lick * 1.8,
      -25.5 + Math.abs(lick) * 2.4,
      -1,
      4.5,
      false,
      puff
    );
  } else if (!isSwatting) {
    drawLimb(
      ctx,
      4.2,
      -16 + leanY * 0.4,
      4.5 + (isSlouched || isEating ? 4.2 : 1.0),
      -2.0,
      1,
      4.7,
      false,
      puff
    );
  }

  // Head
  const groomNod = isGroom ? Math.sin(nowSec * 8.2) * 0.15 : 0;
  const eatBob = isEating ? Math.sin(nowSec * 14) * 2.2 : 0;
  const localHead = {
    x: 9.0 + leanX,
    y: -35.0 + leanY - breath * 0.35 + (isGroom ? 4.5 : 0) + eatBob,
  };

  drawCatHead(ctx, {
    hx: localHead.x,
    hy: localHead.y,
    rot:
      (isEating
        ? 0.42 + Math.sin(nowSec * 14) * 0.08
        : isSlouched
          ? 0.16
          : isPetted
            ? -0.14
            : isGlare
              ? 0.08
              : 0.02) + groomNod,
    mood: isGroom || isEating ? 'happy' : mood,
    facing: cat.facing,
    cat,
    nowSec,
    airplaneEars: isGlare,
    happyMouth: isPetted || cat.purrIntensity > 0.35,
    munchPhase: isEating ? nowSec * 14 : 0,
  });

  return {
    headWorld: { x: cat.x + localHead.x * cat.facing, y: cat.y + localHead.y },
    shoulderWorld: { x: cat.x + 8.0 * cat.facing, y: cat.y - 19 + leanY * 0.4 },
  };
}

/**
 * Renders quadruped locomotion, `stretch_yawn`, `sneak_attack`, `vengeance`,
 * `snow_play`, `carrying_mouse`, `return_viewport`, `jump`, `falling`.
 */
function renderQuadruped(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): { headWorld: Vec2; shoulderWorld: Vec2 } {
  const puff = cat.furPuff;
  const breath = Math.sin(cat.breathPhase) * 0.9;
  const mood = resolveEyeMood(cat);
  const st = cat.state;

  const isStretch = st === 'stretch_yawn';
  const isJumpPrep = st === 'jump_prep';
  const isEdgeLook = st === 'edge_look';
  const isSneak = st === 'sneak_attack' && cat.sneakPhase !== 'pounce';
  const isStalk = st === 'rat_stalk' || isSneak;
  const isVengeance = st === 'vengeance';
  const isSnowPlay = st === 'snow_play';
  const isPounce = st === 'sneak_attack' && cat.sneakPhase === 'pounce';
  const isFast =
    st === 'run' ||
    st === 'rat_chase' ||
    st === 'return_viewport' ||
    (isVengeance && Math.abs(cat.vx) > 95);
  const isWalk =
    st === 'walk' ||
    st === 'carrying_mouse' ||
    (isVengeance && Math.abs(cat.vx) > 8 && Math.abs(cat.vx) <= 95) ||
    (isSnowPlay && Math.abs(cat.vx) > 8);
  const isAir = st === 'jump' || st === 'falling' || isPounce;

  const wp = cat.walkPhase;
  // Smooth procedural crouch, bob & bow blending aligned 1:1 with getCatPelvisWorld(cat)!
  const isMoving =
    st === 'walk' ||
    st === 'run' ||
    st === 'rat_chase' ||
    st === 'return_viewport' ||
    st === 'vengeance' ||
    st === 'carrying_mouse' ||
    st === 'snow_play';
  const physicsBob = isMoving && Math.abs(cat.vx) > 8 ? Math.sin(wp * 2) * 1.6 : 0;
  const crouchDrop = cat.poseCrouch * 5.0;
  const bowDip = isStretch ? Math.max(0, -cat.spineArch) * 8.0 : 0;
  const archLift = !isStretch ? cat.spineArch * 4.5 : Math.max(0, cat.spineArch) * 7.0;
  const wiggleX = cat.buttWiggle * 3.8;
  const wiggleY = Math.abs(cat.buttWiggle) * 2.2;

  let bodyY = -20.0 + physicsBob - bowDip * 0.4 + crouchDrop - breath * 0.3;
  let bodyRot = 0;
  let headX = 20.0;
  let headY = -29.0 + physicsBob * 0.7 + bowDip + crouchDrop - breath * 0.3;
  let headRot = 0;

  if (isStretch) {
    // Classic cat front-bow big stretch + wide yawn!
    bodyY = -19.5 - bowDip * 0.35 - archLift * 0.35;
    bodyRot = bowDip * 0.036;
    headX = 21.5 + bowDip * 0.3;
    headY = -27.5 + bowDip * 0.95;
    headRot = -0.18 * cat.yawnAmount;
  } else if (isJumpPrep) {
    // Coiled ballistic takeoff anticipation crouch (haunches loaded, gaze locked on target!)
    bodyY = -20.0 + crouchDrop + 1.2;
    bodyRot = -0.12;
    headX = 21.5;
    headY = -24.5 + crouchDrop * 0.7;
    headRot = -0.16;
  } else if (isEdgeLook) {
    // Cautious card-edge peek downward before jumping/dropping
    const peekBob = Math.sin(nowSec * 5.5) * 0.8;
    bodyY = -19.5 + crouchDrop;
    bodyRot = 0.09;
    headX = 22.8;
    headY = -25.0 + crouchDrop + peekBob;
    headRot = 0.34;
  } else if (isStalk) {
    bodyY = -14.5 - wiggleY * 0.65;
    bodyRot = 0.08 + wiggleY * 0.025;
    headX = 22.8;
    headY = -17.5;
    headRot = 0.04;
  } else if (isFast) {
    bodyY = -20.0 + physicsBob;
    bodyRot = Math.cos(wp) * 0.14;
    headX = 22.2;
    headY = -28.5 + physicsBob * 0.8;
    headRot = -0.05;
  } else if (isWalk) {
    bodyY = -20.0 + physicsBob + crouchDrop * 0.5;
    bodyRot = Math.sin(wp) * 0.04;
    headX = 20.0;
    headY = -29.0 + physicsBob * 0.7 + crouchDrop * 0.5;
  } else if (st === 'jump' || isPounce) {
    bodyY = -20.5;
    bodyRot = clamp(cat.vy * 0.00085, -0.44, 0.38);
    headX = 22.2;
    headY = -29.0;
    headRot = -bodyRot * 0.45;
  } else if (st === 'falling') {
    bodyY = -20.5;
    bodyRot = clamp(cat.vy * 0.00045, -0.25, 0.3);
    headX = 20.0;
    headY = -29.0;
  } else if (isSnowPlay) {
    const lookUp = clamp((cat.y - 30 - cat.snowTargetPos.y) * 0.005, -0.1, 0.42);
    headRot = -lookUp;
    headY = -30.5;
  }

  ctx.save();
  ctx.translate(0, bodyY);
  ctx.rotate(bodyRot);

  // Leg kinematics
  let flx = 12;
  let fly = -bodyY - 2;
  let frx = 15;
  let fry = -bodyY - 2;
  let blx = -15;
  let bly = -bodyY - 2;
  let brx = -12;
  let bry = -bodyY - 2;

  if (isStretch) {
    const ext = clamp(bowDip / 8.0 + cat.yawnAmount * 0.5, 0, 1.2);
    flx = 14 + ext * 16;
    fly = -bodyY - 2;
    frx = 16 + ext * 18;
    fry = -bodyY - 2;
    blx = -17 - ext * 4;
    bly = -bodyY - 2;
    brx = -13 - ext * 3;
    bry = -bodyY - 2;
  } else if (isJumpPrep) {
    // Coiled legs loaded like a spring right before ballistic jump
    flx = 15;
    frx = 18;
    blx = -19;
    brx = -15;
  } else if (isEdgeLook) {
    // Cautious front paw perched right at card edge
    flx = 15;
    frx = 19;
    blx = -16;
    brx = -12;
  } else if (isWalk) {
    const stride = 8.5;
    const lift = 4.2;
    const s1 = Math.sin(wp);
    const s2 = Math.sin(wp + Math.PI);
    const s3 = Math.sin(wp + Math.PI * 0.55);
    const s4 = Math.sin(wp + Math.PI * 1.55);
    flx = 12 + s1 * stride;
    fly = -bodyY - 2 - Math.max(0, -Math.cos(wp)) * lift;
    frx = 12 + s2 * stride;
    fry = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI)) * lift;
    blx = -14 + s3 * stride;
    bly = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 0.55)) * lift;
    brx = -14 + s4 * stride;
    bry = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 1.55)) * lift;
  } else if (isFast) {
    const f = Math.sin(wp);
    const b = Math.sin(wp + Math.PI * 0.85);
    flx = 14 + f * 13;
    fly = -bodyY - 2 - Math.max(0, -Math.cos(wp)) * 7.5;
    frx = 11 + Math.sin(wp + 0.45) * 12;
    fry = -bodyY - 2 - Math.max(0, -Math.cos(wp + 0.45)) * 7.0;
    blx = -15 + b * 13;
    bly = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 0.85)) * 7.5;
    brx = -12 + Math.sin(wp + Math.PI * 0.85 + 0.45) * 12;
    bry = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 0.85 + 0.45)) * 7.0;
  } else if (isStalk) {
    const step = Math.sin(wp * 0.8) * 4;
    flx = 13 + step;
    frx = 16 - step;
    blx = -17 - step * 0.7 + wiggleX * 0.5;
    brx = -13 + step * 0.7 - wiggleX * 0.5;
  } else if (st === 'jump' || isPounce) {
    flx = 24;
    fly = 6;
    frx = 27;
    fry = 3;
    blx = -26;
    bly = 8;
    brx = -22;
    bry = 11;
  } else if (st === 'falling') {
    const flail = Math.sin(nowSec * 16) * 2.4;
    flx = 16 + flail;
    fly = 17;
    frx = 12 - flail;
    fry = 18;
    blx = -18 - flail;
    bly = 17;
    brx = -13 + flail;
    bry = 18;
  }

  // Far-side limbs
  drawLimb(ctx, -13 + wiggleX * 0.3, 2 - wiggleY * 0.4, blx, bly, -1, 4.5, true, puff);
  drawLimb(ctx, 11, 2, flx, fly, 1, 4.5, true, puff, isStretch);

  // Scruffy elongated quadruped body extending cleanly to hindquarters pelvis socket (-22..-23)!
  const bodyCx = -2.2 + wiggleX * 0.15;
  const bodyRx = isFast || isAir || isStretch ? 22.0 : 21.0;
  const bodyRy = (isStalk ? 8.0 : 9.5) + cat.fullBelly * 2.0;
  traceScruffyBlob(ctx, bodyCx, -archLift * 0.25, bodyRx, bodyRy, 16, puff, 15.6);
  ctx.fillStyle = makeFurGradient(ctx, -bodyRy - 3, bodyRy + 3);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Rounded scruffy rump/haunch cap anchored right over getCatPelvisWorld (-22..-23)
  ctx.beginPath();
  ctx.ellipse(-18.5 + wiggleX * 0.25, 0.5 - wiggleY * 0.35, 7.6, 6.6, -0.1, 0, Math.PI * 2);
  ctx.fillStyle = FUR_MID;
  ctx.fill();

  // Cute round belly underneath if recently fed
  drawFullBellyBulge(ctx, 0, 5.5, 11.5, 5.5, cat.fullBelly);

  // Spine & haunch tufts
  drawExtraTufts(
    ctx,
    [
      { x: -12 + wiggleX * 0.3, y: -bodyRy + 0.8 - wiggleY * 0.4, angle: -Math.PI * 0.62, len: 4.8, width: 3.1 },
      { x: -3, y: -bodyRy + 0.5, angle: -Math.PI * 0.55, len: 5.0, width: 3.2 },
      { x: 6, y: -bodyRy + 0.8, angle: -Math.PI * 0.48, len: 4.5, width: 3.0 },
      { x: bodyCx - bodyRx + 1.5 + wiggleX * 0.4, y: 1.5 - wiggleY * 0.4, angle: Math.PI * 0.9, len: 4.6, width: 3.0 },
    ],
    puff
  );

  // Near-side limbs
  drawLimb(ctx, -12 + wiggleX * 0.3, 2.5 - wiggleY * 0.4, brx, bry, -1, 4.8, false, puff);
  if (cat.swatProgress <= 0.05) {
    drawLimb(ctx, 11, 2.5, frx, fry, 1, 4.8, false, puff, isStretch);
  }

  ctx.restore();

  // Head
  drawCatHead(ctx, {
    hx: headX,
    hy: headY,
    rot: headRot,
    mood,
    facing: cat.facing,
    cat,
    nowSec,
    airplaneEars: isStalk || st === 'falling' || isVengeance,
    openHiss: isVengeance && cat.slapComboCount > 0,
    yawnAmount: isStretch ? cat.yawnAmount : 0,
    carryingMouse: cat.carryingMouse || st === 'carrying_mouse',
  });

  return {
    headWorld: { x: cat.x + headX * cat.facing, y: cat.y + headY },
    shoulderWorld: { x: cat.x + 12 * cat.facing, y: cat.y + bodyY + 2 },
  };
}

/**
 * Renders vertical wall impact (`wall_splat`) & friction slide (`wall_slide`)
 * flattened against left/right wall or card side!
 */
function renderWallSplatOrSlide(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number,
  pelvis: Vec2
): { headWorld: Vec2 } {
  const side = cat.splatSide; // -1 = left wall, +1 = right wall
  const isSplat = cat.state === 'wall_splat';
  const puff = Math.max(cat.furPuff, 0.55);
  const squashX = isSplat ? 0.72 : 0.82;
  const slideWiggle = isSplat
    ? Math.sin(nowSec * 45) * 1.4 * clamp(cat.splatTimer / 0.62, 0, 1)
    : Math.sin(nowSec * 14) * 0.8;

  // Tail hard-anchored right to exact pelvis socket
  drawVerletTail(ctx, cat.tail, puff, pelvis);

  ctx.save();
  ctx.translate(cat.x + side * 1.5 + slideWiggle, cat.y);

  // Impact shock lines radiating from wall contact on initial splat!
  if (isSplat && cat.splatTimer > 0.28) {
    const impactAlpha = clamp((cat.splatTimer - 0.28) / 0.34, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(255, 255, 255, ${(impactAlpha * 0.45).toFixed(3)})`;
    ctx.lineWidth = 1.3;
    ctx.lineCap = 'round';
    for (let i = -2; i <= 2; i++) {
      const ang = (side === 1 ? Math.PI : 0) + i * 0.34;
      const r0 = 14;
      const r1 = 24 + (1 - impactAlpha) * 8;
      ctx.beginPath();
      ctx.moveTo(Math.cos(ang) * r0, -24 + Math.sin(ang) * r0);
      ctx.lineTo(Math.cos(ang) * r1, -24 + Math.sin(ang) * r1);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Subtle vertical claw friction streaks during wall_slide
  if (!isSplat) {
    ctx.strokeStyle = 'rgba(220, 226, 242, 0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(side * 6, -42);
    ctx.lineTo(side * 6, -58);
    ctx.moveTo(side * 9, -36);
    ctx.lineTo(side * 9, -52);
    ctx.stroke();
  }

  // Splayed limbs pressed flat against the wall
  const pawSpread = isSplat ? 1.0 : 0.72;
  drawLimb(ctx, -4, -30, -14 * pawSpread, -46, -1, 4.4, true, puff, true);
  drawLimb(ctx, 4, -30, 14 * pawSpread, -44, 1, 4.4, false, puff, true);
  drawLimb(ctx, -4, -12, -13 * pawSpread, -2, -1, 4.5, true, puff, true);
  drawLimb(ctx, 4, -12, 13 * pawSpread, -4, 1, 4.5, false, puff, true);

  // Vertically flattened scruffy torso pressed into the wall + seamless rump cap over pelvis
  ctx.save();
  ctx.scale(squashX, 1.08);
  traceScruffyBlob(ctx, 0, -22, 13.5, 17.8, 15, puff, 91.4);
  ctx.fillStyle = makeFurGradient(ctx, -40, -4);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM_STRONG;
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.ellipse(-side * 3.5, -7, 7.2, 5.4, 0, 0, Math.PI * 2);
  ctx.fillStyle = FUR_MID;
  ctx.fill();

  // Flattened head looking slightly away from wall with dizzy swirling pupils!
  ctx.save();
  ctx.scale(cat.facing, 1);
  const headLocalX = -side * 3 * cat.facing;
  const headLocalY = -40;
  drawCatHead(ctx, {
    hx: headLocalX,
    hy: headLocalY,
    rot: -side * 0.16 * cat.facing,
    mood: cat.dizzyTimer > 0.05 ? 'dizzy' : 'startled',
    facing: cat.facing,
    cat,
    nowSec,
    airplaneEars: true,
  });
  ctx.restore();

  ctx.restore();

  return {
    headWorld: { x: cat.x - side * 3, y: cat.y - 40 },
  };
}

/**
 * Renders vertical background claw-climbing (`climb_background`) upward OR downward
 * with alternating scrambling paws, hooked claws, effort wobble, and glued Verlet tail!
 */
function renderBackgroundClimb(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number,
  pelvis: Vec2
): { headWorld: Vec2 } {
  const puff = cat.furPuff;
  const cp = cat.climbPhase;
  const wobble = Math.sin(cp) * 2.5;
  const climbingDown = cat.vy > 10;
  const leftReach = Math.sin(cp);
  const rightReach = Math.sin(cp + Math.PI);

  // Trailing Verlet tail hard-anchored to pelvis socket
  drawVerletTail(ctx, cat.tail, puff, pelvis);

  ctx.save();
  ctx.translate(cat.x, cat.y);

  // Alternating reaching upper/lower claws hooked onto dark background!
  const reachDir = climbingDown ? -1 : 1;
  const flY = -35 - Math.max(0, leftReach) * 10 * reachDir;
  const frY = -35 - Math.max(0, rightReach) * 10 * reachDir;
  const blY = -12 - Math.max(0, rightReach) * 8 * reachDir;
  const brY = -12 - Math.max(0, leftReach) * 8 * reachDir;

  drawLimb(ctx, -7 + wobble * 0.4, -30, -14 + wobble * 0.2, flY, -1, 4.6, false, puff, true);
  drawLimb(ctx, 7 + wobble * 0.4, -30, 14 + wobble * 0.2, frY, 1, 4.6, false, puff, true);
  drawLimb(ctx, -6 - wobble * 0.3, -10, -13 - wobble * 0.2, blY, -1, 4.7, true, puff, true);
  drawLimb(ctx, 6 - wobble * 0.3, -10, 13 - wobble * 0.2, brY, 1, 4.7, true, puff, true);

  // Vertically stretched scrambling torso extending cleanly to pelvis at (-wobble*0.6, -5)
  traceScruffyBlob(ctx, wobble * 0.4, -21.5, 11.4, 17.5, 14, puff + 0.15, 104.2);
  ctx.fillStyle = makeFurGradient(ctx, -39, -4);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  ctx.beginPath();
  ctx.ellipse(-wobble * 0.55, -6, 6.8, 5.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = FUR_MID;
  ctx.fill();

  // Head looking upward (or cautiously peeking downward when descending!)
  ctx.save();
  ctx.scale(cat.facing, 1);
  drawCatHead(ctx, {
    hx: wobble * cat.facing,
    hy: climbingDown ? -39.5 : -42,
    rot: (climbingDown ? 0.22 : 0) + wobble * 0.04 * cat.facing,
    mood: cat.climbForVengeance ? 'angry' : climbingDown ? 'tired' : 'hunt',
    facing: cat.facing,
    cat,
    nowSec,
    airplaneEars: cat.climbForVengeance,
    openHiss: cat.climbForVengeance,
  });
  ctx.restore();

  ctx.restore();

  return {
    headWorld: { x: cat.x + wobble, y: cat.y - (climbingDown ? 39.5 : 42) },
  };
}

/**
 * Draws circular centrifugal motion blur streaks around `grabPoint` when spinning fast!
 */
function drawSpinMotionStreaks(
  ctx: CanvasRenderingContext2D,
  gp: Vec2,
  ang: number,
  spinAngVel: number,
  radius: number
): void {
  const speed = Math.abs(spinAngVel);
  if (speed <= 6) return;

  const intensity = clamp((speed - 6) / 14, 0, 1);
  const dir = Math.sign(spinAngVel) || 1;
  // Angle in canvas coords matching dx = sin(ang), dy = cos(ang) -> canvasAngle = Math.PI/2 - ang
  const headCanvasAng = Math.PI * 0.5 - ang;

  ctx.save();
  ctx.lineCap = 'round';
  for (let i = 0; i < 3; i++) {
    const r = radius + (i - 1) * 9;
    const sweep = (0.65 + intensity * 0.85) * (1 - i * 0.12);
    const start = headCanvasAng + dir * (0.18 + i * 0.14);
    const end = start + dir * sweep;
    ctx.beginPath();
    ctx.arc(gp.x, gp.y, Math.max(12, r), start, end, dir < 0);
    ctx.strokeStyle =
      i === 1
        ? `rgba(214, 232, 131, ${(intensity * 0.34).toFixed(3)})`
        : `rgba(255, 255, 255, ${(intensity * 0.24).toFixed(3)})`;
    ctx.lineWidth = i === 1 ? 1.8 : 1.15;
    ctx.stroke();
  }
  ctx.restore();
}

/**
 * Renders all 4 Ragdoll Grab Visualizations (`scruff`, `tail`, `butt`, `torso`),
 * including full unwrapped 360° centrifugal spin, stretched limbs, and motion streaks!
 */
function renderGrabbedRagdoll(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number,
  pelvis: Vec2
): { headWorld: Vec2 } {
  const zone = cat.grabZone;
  const gp = cat.grabPoint;
  const puff = cat.furPuff + cat.centrifugalPull * 0.45;
  const swing = cat.limbSwing;
  const ang = cat.ragdollAngle;
  const stretchScale = 1 + cat.centrifugalStretch * 0.24;
  const isFastSpin = Math.abs(cat.spinAngVel) > 4.8 || cat.centrifugalPull > 0.45;

  drawVerletTail(ctx, cat.tail, puff, pelvis);

  if (zone === 'scruff') {
    const stretch = clamp(cat.scruffStretch || 18, 12, 34);
    const dx = Math.sin(ang);
    const dy = Math.cos(ang);
    const neckX = gp.x + dx * stretch;
    const neckY = gp.y + dy * stretch;

    // Spin streaks when swinging cat around in 360° circles!
    drawSpinMotionStreaks(ctx, gp, ang, cat.spinAngVel, stretch + 24);

    // Visibly stretched triangular scruff fur/skin pinch oriented along unwrapped ragdollAngle
    ctx.save();
    const perpX = dy;
    const perpY = -dx;
    ctx.beginPath();
    ctx.moveTo(gp.x - perpX * 2.8, gp.y - perpY * 2.8);
    ctx.lineTo(gp.x + perpX * 2.8, gp.y + perpY * 2.8);
    ctx.quadraticCurveTo(
      (gp.x + neckX) * 0.5 + perpX * 5.6,
      (gp.y + neckY) * 0.5 + perpY * 5.6,
      neckX + perpX * 10.5,
      neckY + perpY * 10.5
    );
    ctx.lineTo(neckX - perpX * 10.5, neckY - perpY * 10.5);
    ctx.quadraticCurveTo(
      (gp.x + neckX) * 0.5 - perpX * 5.6,
      (gp.y + neckY) * 0.5 - perpY * 5.6,
      gp.x - perpX * 2.8,
      gp.y - perpY * 2.8
    );
    ctx.closePath();
    ctx.fillStyle = FUR_MID;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Pinch crease lines at cursor pinch point
    ctx.beginPath();
    ctx.moveTo(gp.x - perpX * 4 + dx * 3, gp.y - perpY * 4 + dy * 3);
    ctx.lineTo(gp.x - dx * 2, gp.y - dy * 2);
    ctx.lineTo(gp.x + perpX * 4 + dx * 3, gp.y + perpY * 4 + dy * 3);
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Hanging vertical limp / centrifugally stretched body beneath neck pivot
    ctx.save();
    ctx.translate(neckX, neckY);
    ctx.rotate(-ang);
    ctx.scale(cat.facing, stretchScale);

    const limbExtra = cat.centrifugalStretch * 7;
    drawLimb(ctx, -4, 10, -7 + swing * 4, 28 + limbExtra, 1, 4.3, true, puff);
    drawLimb(ctx, -2, 26, -5 + swing * 5.5, 44 + limbExtra, -1, 4.4, true, puff);

    traceScruffyBlob(ctx, -1, 18.5, 10.8, 18.5, 14, puff, 61.3);
    ctx.fillStyle = makeFurGradient(ctx, 0, 37);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Rounded haunch cap overlapping exact pelvis socket (-3, 35)
    ctx.beginPath();
    ctx.ellipse(-2.5, 34, 7.6, 5.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = FUR_MID;
    ctx.fill();

    drawLimb(ctx, 5, 10, 4 + swing * 4.5, 29 + limbExtra, 1, 4.6, false, puff);
    drawLimb(ctx, 4, 26, 3 + swing * 6, 45 + limbExtra, -1, 4.6, false, puff);

    drawCatHead(ctx, {
      hx: 5.0,
      hy: -3.8,
      rot: 0.24 + swing * 0.08,
      mood: isFastSpin ? 'startled' : 'limp',
      facing: cat.facing,
      cat,
      nowSec,
      airplaneEars: isFastSpin,
    });
    ctx.restore();

    return {
      headWorld: {
        x: neckX + cat.facing * 5 * dy - dx * 4,
        y: neckY - 4 * dy - cat.facing * 4 * dx,
      },
    };
  }

  if (zone === 'tail') {
    // Hard-anchor rump directly to getCatPelvisWorld (rigidly coupled to tail[0]!)
    const rump = pelvis;
    const kick = Math.sin(nowSec * 22) * 5.5 + swing * 5;
    const tailSwing = ang - Math.PI;
    const hangDist = Math.hypot(rump.x - gp.x, rump.y - gp.y);

    // 360° centrifugal spin streaks when helicopter-spinning by tail!
    drawSpinMotionStreaks(ctx, gp, tailSwing, cat.spinAngVel, hangDist + 26);

    const grabNode =
      cat.tail[clamp(cat.tailGrabIdx, 0, Math.max(0, cat.tail.length - 1))] || gp;
    ctx.save();
    ctx.beginPath();
    ctx.arc(grabNode.x, grabNode.y, 4.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.24)';
    ctx.lineWidth = 1.1;
    ctx.stroke();
    ctx.restore();

    ctx.save();
    ctx.translate(rump.x, rump.y);
    ctx.rotate(-tailSwing);
    ctx.scale(cat.facing, stretchScale);

    const limbExtra = cat.centrifugalStretch * 8;
    const flailSpread = isFastSpin ? 0.35 : 1.0;

    drawLimb(
      ctx,
      -3,
      8,
      (-14 - kick) * flailSpread,
      15 + kick * 0.4 + limbExtra,
      -1,
      4.4,
      true,
      puff,
      true
    );
    drawLimb(
      ctx,
      2,
      24,
      (-11 + kick) * flailSpread,
      36 - kick * 0.5 + limbExtra,
      1,
      4.4,
      true,
      puff,
      true
    );

    traceScruffyBlob(ctx, 0, 18.5, 11.2, 18.5, 14, puff + 0.35, 71.2);
    ctx.fillStyle = makeFurGradient(ctx, 0, 36);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Seamless rump cap right at (0, 2) joining tail[0] with zero gap
    ctx.beginPath();
    ctx.ellipse(0, 2.5, 7.6, 5.4, 0, 0, Math.PI * 2);
    ctx.fillStyle = FUR_MID;
    ctx.fill();

    drawLimb(
      ctx,
      3,
      9,
      (15 + kick) * flailSpread,
      16 - kick * 0.4 + limbExtra,
      1,
      4.6,
      false,
      puff,
      true
    );
    drawLimb(
      ctx,
      4,
      24,
      (14 - kick) * flailSpread,
      38 + kick * 0.5 + limbExtra,
      -1,
      4.6,
      false,
      puff,
      true
    );

    drawCatHead(ctx, {
      hx: 4,
      hy: 34,
      rot: Math.PI + 0.14 - swing * 0.1,
      mood: isFastSpin ? 'startled' : 'angry',
      facing: cat.facing,
      cat,
      nowSec,
      airplaneEars: true,
    });

    ctx.restore();

    const sdx = Math.sin(tailSwing);
    const sdy = Math.cos(tailSwing);
    return {
      headWorld: {
        x: rump.x + sdx * (34 + cat.centrifugalStretch * 7) + cat.facing * 4 * sdy,
        y: rump.y + sdy * (34 + cat.centrifugalStretch * 7) - cat.facing * 4 * sdx,
      },
    };
  }

  if (zone === 'butt') {
    const buttY = gp.y + 4;
    ctx.save();
    ctx.translate(gp.x, buttY);
    ctx.rotate(-ang);
    ctx.scale(cat.facing, 1);

    ctx.beginPath();
    ctx.ellipse(0, 0, 10.5, 8.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = FUR_MID;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    drawLimb(ctx, -5, 3, -14, 10 + swing * 2.5, -1, 4.4, true, puff);
    drawLimb(ctx, 5, 3, 13, 11 - swing * 2.5, 1, 4.6, false, puff);

    traceScruffyBlob(ctx, 1, 16, 11.2, 15.8, 14, puff, 83.4);
    ctx.fillStyle = makeFurGradient(ctx, 0, 32);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    drawLimb(ctx, -1, 24, -4 + swing * 5, 45, 1, 4.3, true, puff);
    drawLimb(ctx, 6, 24, 8 + swing * 5.5, 46, -1, 4.6, false, puff);

    drawCatHead(ctx, {
      hx: 3,
      hy: 31,
      rot: Math.PI - 0.16 + swing * 0.1,
      mood: 'startled',
      facing: cat.facing,
      cat,
      nowSec,
    });

    ctx.restore();

    return {
      headWorld: {
        x: gp.x + Math.sin(ang) * 31,
        y: buttY + Math.cos(ang) * 31,
      },
    };
  }

  // Torso grab: draped noodle cat with hindquarters reaching pelvis at (-21, 6 - sinA*6)
  const sinA = Math.sin(ang);
  const bodyX = gp.x + sinA * 5;
  const bodyY = gp.y + 4;
  ctx.save();
  ctx.translate(bodyX, bodyY);
  ctx.rotate(sinA * 0.28 * cat.facing);
  ctx.scale(cat.facing, 1);

  const sag = 8.0 + Math.abs(swing) * 1.4;

  drawLimb(ctx, -15, sag * 0.65, -18 + swing * 5, sag + 22, -1, 4.4, true, puff);
  drawLimb(ctx, 12, sag * 0.55, 14 + swing * 5, sag + 22, 1, 4.4, true, puff);

  ctx.beginPath();
  ctx.moveTo(-22, sag + 1);
  ctx.quadraticCurveTo(-10, -9.5, 0, -8.5);
  ctx.quadraticCurveTo(8, -9.5, 18, sag);
  ctx.quadraticCurveTo(15, sag + 11, 8, 8);
  ctx.quadraticCurveTo(0, 5.5, -9, 8.5);
  ctx.quadraticCurveTo(-17, sag + 11, -22, sag + 1);
  ctx.closePath();
  ctx.fillStyle = makeFurGradient(ctx, -10, sag + 12);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  drawExtraTufts(
    ctx,
    [
      { x: -14, y: -3, angle: -2.1, len: 4.5, width: 3.1 },
      { x: 0, y: -8.5, angle: -1.57, len: 4.8, width: 3.2 },
      { x: 11, y: -3, angle: -1.0, len: 4.5, width: 3.1 },
    ],
    puff
  );

  drawLimb(ctx, -12, sag * 0.7, -14 + swing * 5.5, sag + 24, -1, 4.7, false, puff);
  drawLimb(ctx, 14, sag * 0.6, 17 + swing * 5.5, sag + 24, 1, 4.7, false, puff);

  drawCatHead(ctx, {
    hx: 18,
    hy: sag - 3,
    rot: 0.34 + swing * 0.1,
    mood: 'tired',
    facing: cat.facing,
    cat,
    nowSec,
  });

  ctx.restore();

  return {
    headWorld: { x: bodyX + 18 * cat.facing, y: bodyY + 2 + sinA * 6 },
  };
}

/**
 * Draws the reaching paw swat + claw slash arcs for:
 * `rat_swat`, `eye_react` (`single_slap` / `double_bat`), `vengeance` 3-hit combo,
 * `sneak_attack` pounce-slap, and playful `snow_play` snowflake bat!
 */
function drawSwatPaw(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  shoulderWorld: Vec2
): void {
  const isVengeanceCombo = cat.state === 'vengeance';
  const isSnowBat = cat.state === 'snow_play';
  const isSneakPounce = cat.state === 'sneak_attack' && cat.sneakPhase === 'pounce';
  const isSwatState =
    cat.state === 'rat_swat' ||
    isVengeanceCombo ||
    isSnowBat ||
    isSneakPounce ||
    (cat.state === 'eye_react' &&
      (cat.eyeReactKind === 'single_slap' || cat.eyeReactKind === 'double_bat'));

  if (!isSwatState || cat.swatProgress <= 0.02) return;

  const isDouble =
    cat.state === 'eye_react' && cat.eyeReactKind === 'double_bat';
  const reach = clamp(cat.swatProgress, 0, 1);

  if (reach <= 0.04) return;

  const target = isSnowBat ? cat.snowTargetPos : cat.swatTarget;
  const dx = target.x - shoulderWorld.x;
  const dy = target.y - shoulderWorld.y;
  const dist = Math.hypot(dx, dy) || 1;
  const maxArm = isVengeanceCombo ? 54 : 48;
  const clampedDist = Math.min(dist, maxArm) * reach;

  // Alternate swipe direction per hit during vengeance 3-hit combo!
  const comboSign = isVengeanceCombo && cat.slapComboCount % 2 === 1 ? -1 : 1;
  const lateralSwing = isVengeanceCombo
    ? Math.sin(cat.stateTimer * 32) * 8.5 * reach * comboSign
    : isDouble
      ? Math.sin(cat.stateTimer * 26) * 6.5 * reach
      : Math.sin(cat.stateTimer * 14) * 4.5 * reach;
  const nx = -dy / dist;
  const ny = dx / dist;

  const px = shoulderWorld.x + (dx / dist) * clampedDist + nx * lateralSwing;
  const py = shoulderWorld.y + (dy / dist) * clampedDist + ny * lateralSwing;

  ctx.save();
  drawLimb(
    ctx,
    shoulderWorld.x,
    shoulderWorld.y,
    px,
    py,
    cat.facing * comboSign,
    5.0,
    false,
    cat.furPuff,
    !isSnowBat && reach > 0.42
  );

  // Fierce claw slash motion arcs at peak swat (extra crisp & bold on vengeance combo!)
  if (reach > 0.56) {
    const slashAlpha = (reach - 0.56) / 0.44;
    const ang = Math.atan2(dy, dx);
    ctx.strokeStyle = isSnowBat
      ? `rgba(220, 240, 255, ${(slashAlpha * 0.55).toFixed(3)})`
      : isVengeanceCombo
        ? `rgba(255, 248, 224, ${(slashAlpha * 0.92).toFixed(3)})`
        : `rgba(244, 246, 255, ${(slashAlpha * 0.78).toFixed(3)})`;
    ctx.lineWidth = isVengeanceCombo ? 1.75 : 1.4;
    ctx.lineCap = 'round';
    const arcCount = isSnowBat ? 1 : 3;
    for (let s = 0; s < arcCount; s++) {
      const offset = (s - (arcCount - 1) * 0.5) * 2.8;
      ctx.beginPath();
      ctx.arc(
        px + Math.cos(ang) * 3,
        py + Math.sin(ang) * 3,
        (isVengeanceCombo ? 9.5 : 7.5) + offset,
        ang - 0.72,
        ang + 0.72
      );
      ctx.stroke();
    }
  }
  ctx.restore();
}

/**
 * Draws subtle concentric translucent purr waves + small "фррр~" indicator when purrIntensity > 0.15.
 */
function drawPurrEffects(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  headWorld: Vec2
): void {
  if (cat.purrIntensity <= 0.15) return;

  const intensity = clamp((cat.purrIntensity - 0.15) / 0.85, 0, 1);
  const cx = headWorld.x;
  const cy = headWorld.y + 4;

  ctx.save();
  for (let i = 0; i < 3; i++) {
    const t = (cat.purrWavePhase * 0.55 + i * 0.33) % 1;
    const radius = 14 + t * 24;
    const alpha = Math.sin(t * Math.PI) * 0.28 * intensity;

    ctx.strokeStyle = `rgba(214, 232, 131, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -0.55, 0.55);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI - 0.55, Math.PI + 0.55);
    ctx.stroke();
  }

  const bob = Math.sin(cat.purrWavePhase * 2.2) * 2.5;
  const textAlpha = clamp(intensity * 0.85, 0, 0.85);
  ctx.font = '600 10.5px ui-sans-serif, system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillStyle = `rgba(214, 232, 131, ${textAlpha.toFixed(3)})`;
  ctx.fillText('фррр~', cx + cat.facing * 14, headWorld.y - 18 + bob);
  ctx.restore();
}

/**
 * Draws the crisp dark Liquid Glass micro speech bubble above the cat's head.
 */
function drawSpeechBubble(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  headWorld: Vec2
): void {
  if (!cat.bubbleText || cat.bubbleTimer <= 0) return;

  const fade = clamp(cat.bubbleTimer / 0.35, 0, 1);
  ctx.save();
  ctx.globalAlpha = fade;
  ctx.font = '500 11.5px ui-sans-serif, system-ui, -apple-system, sans-serif';

  const metrics = ctx.measureText(cat.bubbleText);
  const padX = 10;
  const boxW = Math.ceil(metrics.width + padX * 2);
  const boxH = 24;
  const r = 8;

  const vw = window.innerWidth || 1280;
  const bx = clamp(headWorld.x - boxW * 0.5, 10, vw - boxW - 10);
  const by = Math.max(10, headWorld.y - 46);
  const tipX = clamp(headWorld.x, bx + 10, bx + boxW - 10);

  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;

  ctx.beginPath();
  ctx.moveTo(bx + r, by);
  ctx.lineTo(bx + boxW - r, by);
  ctx.quadraticCurveTo(bx + boxW, by, bx + boxW, by + r);
  ctx.lineTo(bx + boxW, by + boxH - r);
  ctx.quadraticCurveTo(bx + boxW, by + boxH, bx + boxW - r, by + boxH);
  ctx.lineTo(tipX + 4.5, by + boxH);
  ctx.lineTo(tipX, by + boxH + 5);
  ctx.lineTo(tipX - 4.5, by + boxH);
  ctx.lineTo(bx + r, by + boxH);
  ctx.quadraticCurveTo(bx, by + boxH, bx, by + boxH - r);
  ctx.lineTo(bx, by + r);
  ctx.quadraticCurveTo(bx, by, bx + r, by);
  ctx.closePath();

  ctx.fillStyle = 'rgba(13, 14, 20, 0.88)';
  ctx.fill();

  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(bx + r + 2, by + 1);
  ctx.lineTo(bx + boxW - r - 2, by + 1);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  ctx.fillStyle = '#ececf4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cat.bubbleText, bx + boxW * 0.5, by + boxH * 0.5 + 0.5);
  ctx.restore();
}

/**
 * Renders the scurrying dark-gray mouse/rat at crisp screen-space scale.
 */
function drawRat(ctx: CanvasRenderingContext2D, rat: RatEntity): void {
  if (!rat.active) return;
  const ratAlpha = clamp(rat.opacity ?? 1, 0, 1);
  if (ratAlpha <= 0.005) return;

  ctx.save();
  ctx.globalAlpha = ratAlpha;
  ctx.translate(rat.x, rat.y);
  ctx.scale(rat.facing, 1);

  const bob = Math.abs(Math.sin(rat.runPhase)) * -1.4;

  // Soft floor contact shadow
  ctx.beginPath();
  ctx.ellipse(0, -0.5, 9.5, 2.2, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(0, 0, 0, 0.42)';
  ctx.fill();

  // Animated curved pink tail trailing behind (-x)
  const w1 = Math.sin(rat.tailWave) * 3.8;
  const w2 = Math.cos(rat.tailWave * 1.35) * 4.2;
  ctx.beginPath();
  ctx.moveTo(-8, -4.5 + bob);
  ctx.bezierCurveTo(-14, -7.5 + w1, -19, -2.5 + w2, -25, -5.5 - w1 * 0.7);
  ctx.strokeStyle = '#cf899a';
  ctx.lineWidth = 1.65;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Rapid scurrying little pink feet
  const f1 = Math.sin(rat.runPhase) * 3.2;
  const f2 = Math.sin(rat.runPhase + Math.PI) * 3.2;
  ctx.strokeStyle = '#c48394';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(-4, -3 + bob);
  ctx.lineTo(-5 + f1, -0.5);
  ctx.moveTo(-2, -3 + bob);
  ctx.lineTo(-2 + f2, -0.5);
  ctx.moveTo(4, -3 + bob);
  ctx.lineTo(5 + f2, -0.5);
  ctx.moveTo(6, -3 + bob);
  ctx.lineTo(7 + f1, -0.5);
  ctx.stroke();

  // Round teardrop mouse body
  ctx.beginPath();
  ctx.moveTo(-9, -4.2 + bob);
  ctx.quadraticCurveTo(-7, -11.2 + bob, 1.5, -10.0 + bob);
  ctx.quadraticCurveTo(8.5, -9.2 + bob, 11.2, -4.2 + bob);
  ctx.quadraticCurveTo(6.5, -1.6 + bob, -1.5, -1.8 + bob);
  ctx.quadraticCurveTo(-8.2, -1.8 + bob, -9, -4.2 + bob);
  ctx.closePath();

  const bodyGrad = ctx.createLinearGradient(0, -11, 0, -1);
  bodyGrad.addColorStop(0, '#6a7082');
  bodyGrad.addColorStop(1, '#434754');
  ctx.fillStyle = bodyGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
  ctx.lineWidth = 0.9;
  ctx.stroke();

  // Back round ear
  ctx.beginPath();
  ctx.arc(3.0, -9.5 + bob, 3.1, 0, Math.PI * 2);
  ctx.fillStyle = '#4f5464';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
  ctx.lineWidth = 0.7;
  ctx.stroke();

  // Front round ear with dusty pink center
  ctx.beginPath();
  ctx.arc(5.4, -9.0 + bob, 3.2, 0, Math.PI * 2);
  ctx.fillStyle = '#606678';
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.2)';
  ctx.lineWidth = 0.75;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(5.5, -8.9 + bob, 1.7, 0, Math.PI * 2);
  ctx.fillStyle = '#b97b8c';
  ctx.fill();

  // Tiny bright bead eye with specular glint
  ctx.beginPath();
  ctx.arc(8.1, -6.2 + bob, 1.25, 0, Math.PI * 2);
  ctx.fillStyle = '#0c0d12';
  ctx.fill();
  ctx.beginPath();
  ctx.arc(8.45, -6.6 + bob, 0.45, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  // Tiny twitching pink nose
  ctx.beginPath();
  ctx.arc(11.3, -4.5 + bob, 1.2, 0, Math.PI * 2);
  ctx.fillStyle = '#e09aad';
  ctx.fill();

  // Tiny whiskers
  ctx.strokeStyle = 'rgba(235, 235, 245, 0.5)';
  ctx.lineWidth = 0.6;
  ctx.beginPath();
  ctx.moveTo(10.5, -4.6 + bob);
  ctx.lineTo(14.5, -5.8 + bob);
  ctx.moveTo(10.5, -4.2 + bob);
  ctx.lineTo(14.3, -3.4 + bob);
  ctx.stroke();

  ctx.restore();
}

/**
 * Main scene renderer for the OBHOD Space scruffy black cat mascot,
 * fading background scratch marks, persistent mouse trophy stash, and scurrying rat.
 */
export function renderCatScene(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): void {
  // 1. Background fading claw scratch marks (always behind everything!)
  drawScratchMarks(ctx, cat.scratchMarks);

  // 2. Persistent mouse trophy pile on floor/card corner
  drawTrophyPile(ctx, cat.trophyPile, cat.guardingTrophy, nowSec);

  // 3. Active scurrying rat prey
  if (cat.rat.active) {
    drawRat(ctx, cat.rat);
  }

  // Single source of truth pelvis socket for 100% glued tail[0] alignment
  const pelvis = getCatPelvisWorld(cat);

  // 4. Grabbed ragdoll path (includes 360° centrifugal spin & motion streaks)
  if (cat.state === 'grabbed') {
    const { headWorld } = renderGrabbedRagdoll(ctx, cat, nowSec, pelvis);
    drawDizzyStars(ctx, cat, headWorld, nowSec);
    drawPurrEffects(ctx, cat, headWorld);
    drawSpeechBubble(ctx, cat, headWorld);
    return;
  }

  // 5. Wall splat & wall slide path
  if (cat.state === 'wall_splat' || cat.state === 'wall_slide') {
    const { headWorld } = renderWallSplatOrSlide(ctx, cat, nowSec, pelvis);
    drawDizzyStars(ctx, cat, headWorld, nowSec);
    drawSpeechBubble(ctx, cat, headWorld);
    return;
  }

  // 6. Background claw-climbing path
  if (cat.state === 'climb_background') {
    const { headWorld } = renderBackgroundClimb(ctx, cat, nowSec, pelvis);
    drawDizzyStars(ctx, cat, headWorld, nowSec);
    drawSpeechBubble(ctx, cat, headWorld);
    return;
  }

  // 7. Soft contact shadow when grounded / perched
  const isAirborne =
    cat.state === 'jump' ||
    cat.state === 'falling' ||
    (cat.state === 'sneak_attack' && cat.sneakPhase === 'pounce');
  const isLying = cat.state === 'perch_lie' || cat.state === 'sleep';
  if (!isAirborne) {
    ctx.save();
    const shadowW =
      isLying && cat.liePose === 'flat_belly'
        ? 29
        : isLying
          ? 23
          : cat.state === 'idle_sit' ||
              cat.state === 'petted' ||
              cat.state === 'eating_mouse'
            ? 17
            : 22;
    ctx.beginPath();
    ctx.ellipse(cat.x, cat.y - 0.5, shadowW, 3.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.restore();
  }

  // 8. Subtle purr vibration & landing_shake fur tremor (gentle, no jarring jitter)
  const purrJitterX =
    cat.purrIntensity > 0.15
      ? Math.sin(nowSec * 36) * cat.purrIntensity * 0.22
      : 0;
  const purrJitterY =
    cat.purrIntensity > 0.15
      ? Math.cos(nowSec * 30) * cat.purrIntensity * 0.12
      : 0;

  const isShaking = cat.state === 'landing_shake' || cat.shakeTimer > 0;
  const shakeEnv = isShaking ? clamp(cat.shakeTimer / 0.48, 0, 1) : 0;
  const shakeX = isShaking ? Math.sin(nowSec * 42) * 1.2 * shakeEnv : 0;
  const shakeRot = isShaking ? Math.sin(nowSec * 38) * 0.03 * shakeEnv : 0;

  // 9. Verlet spiky tail anchored 100% to pelvis (+ micro purr/shake offset so it never separates!)
  const hideBackTail = isLying && cat.liePose === 'curled';
  if (!hideBackTail) {
    drawVerletTail(ctx, cat.tail, cat.furPuff, {
      x: pelvis.x + purrJitterX + shakeX,
      y: pelvis.y + purrJitterY,
    });
  }

  // Consistent screen-space scale (1.0 default, unaffected by canvas zoom)
  const screenScale = cat.scale > 0 ? cat.scale : 1.0;

  ctx.save();
  ctx.translate(cat.x + purrJitterX + shakeX, cat.y + purrJitterY);
  if (shakeRot !== 0) ctx.rotate(shakeRot);
  ctx.scale(cat.facing * cat.squashX * screenScale, cat.squashY * screenScale);

  let headWorld: Vec2 = { x: cat.x + 12 * cat.facing, y: cat.y - 26 };
  let shoulderWorld: Vec2 = { x: cat.x + 8 * cat.facing, y: cat.y - 18 };

  if (isLying) {
    const res = renderPerchLieOrSleep(ctx, cat, nowSec);
    headWorld = res.headWorld;
  } else if (
    cat.state === 'idle_sit' ||
    cat.state === 'petted' ||
    cat.state === 'eye_react' ||
    cat.state === 'eating_mouse'
  ) {
    const res = renderSeatedOrReactive(ctx, cat, nowSec);
    headWorld = res.headWorld;
    shoulderWorld = res.shoulderWorld;
  } else {
    // Matches getCatPelvisWorld quadruped branch (walk, run, stand, jump_prep, edge_look, rat_swat, landing_shake, etc.)
    const res = renderQuadruped(ctx, cat, nowSec);
    headWorld = res.headWorld;
    shoulderWorld = res.shoulderWorld;
  }

  // Subtle fur-shake motion arcs during landing_shake
  if (isShaking && shakeEnv > 0.15) {
    ctx.strokeStyle = `rgba(255, 255, 255, ${(shakeEnv * 0.24).toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.arc(0, -18, 22, -Math.PI * 0.85, -Math.PI * 0.55);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, -18, 22, -Math.PI * 0.45, -Math.PI * 0.15);
    ctx.stroke();
  }

  ctx.restore();

  // 10. World-space reaching paw swat + claw slash arcs
  drawSwatPaw(ctx, cat, shoulderWorld);

  // 11. Dizzy orbiting stars, purr waves/"фррр~", and Liquid Glass speech bubble
  drawDizzyStars(ctx, cat, headWorld, nowSec);
  drawPurrEffects(ctx, cat, headWorld);
  drawSpeechBubble(ctx, cat, headWorld);
}
