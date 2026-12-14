import {
  CatRuntime,
  LiePose,
  RatEntity,
  TailNode,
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
  | 'limp';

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
 * Draws a jagged scruffy fur silhouette around an ellipse or path segment,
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
    // Deterministic hash for organic disheveled tuft lengths
    const hash = Math.sin(i * 12.9898 + seed * 78.233) * 43758.5453;
    const frac = hash - Math.floor(hash);
    // Keep underside slightly cleaner while back/shoulders/cheeks are spikier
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
      // Crisp tuft tip into slightly curved valley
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
 * Draws a few extra crisp bristling spine/haunch/elbow tufts on top of a silhouette.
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

    // Alternating jagged spiky fur tufts along the tail spine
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

  // Ragged spiky tip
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

  // Paw pad / rounded mitten tip
  ctx.beginPath();
  ctx.ellipse(px + 1.2, py, thickness * 0.62, thickness * 0.44, 0, 0, Math.PI * 2);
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
    // Crisp unmistakable V-notch cut into the outer left edge
    ctx.lineTo(-w * 0.55, -h * 0.36);
    ctx.lineTo(-w * 0.08, -h * 0.44); // inner V vertex
    ctx.lineTo(-w * 0.42, -h * 0.62);
    ctx.lineTo(0, -h);
    ctx.lineTo(w * 0.88, 2.2);
  } else if (hasNotch && side === 1) {
    // Crisp unmistakable V-notch cut into outer edge when ear is on +1 side
    ctx.lineTo(-w * 0.85, 2.5);
    ctx.lineTo(0, -h);
    ctx.lineTo(w * 0.42, -h * 0.62);
    ctx.lineTo(w * 0.08, -h * 0.44); // inner V vertex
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
 * Draws one large tired pale yellow-green eye with dark under-eye bag,
 * pupil tracking, catchlights, and expressive lids.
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
  facing: 1 | -1
): void {
  ctx.save();
  ctx.translate(ex, ey);

  // Dark under-eye bag (always subtly present — signature tired look!)
  ctx.beginPath();
  ctx.ellipse(0, ry * 0.72, rx * 0.92, ry * 0.42, 0, 0.08 * Math.PI, 0.92 * Math.PI);
  ctx.fillStyle = EYE_BAG_SHADOW;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(0, ry * 0.32, rx * 0.88, 0.2 * Math.PI, 0.8 * Math.PI);
  ctx.strokeStyle = EYE_BAG_CREASE;
  ctx.lineWidth = 1;
  ctx.stroke();

  // Happy closed squint arcs (^ ^) when petted
  if (mood === 'happy') {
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

  if (forceClosed || cat.blinkAmount > 0.88) {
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

  // Pupil tracking offset (convert world facing so local +x aligns with facing)
  const px = clamp(cat.pupilX * facing, -1, 1) * (rx * 0.36);
  const py = clamp(cat.pupilY, -1, 1) * (ry * 0.34);

  let dilation = cat.pupilDilation;
  if (mood === 'startled') dilation = Math.max(dilation, 1.42);
  else if (mood === 'hunt') dilation = Math.max(dilation, 1.32);
  else if (mood === 'angry') dilation = Math.min(dilation, 0.42);
  else if (mood === 'limp') dilation = 0.85;

  // Vertical slit -> big dilated circle
  const pupilRx = clamp(1.35 + (dilation - 0.5) * 2.55, 0.85, rx * 0.66);
  const pupilRy = clamp(ry * (0.64 + (dilation - 0.8) * 0.14), ry * 0.52, ry * 0.78);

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

  // Heavy tired top eyelid / angry slanted lid / blink curtain
  let lidDrop = 0.28 + cat.eyeSquint * 0.46;
  if (mood === 'startled') lidDrop = 0.04;
  else if (mood === 'hunt') lidDrop = 0.14;
  else if (mood === 'one_eye_doze') lidDrop = 0.48;
  else if (mood === 'limp') lidDrop = 0.44;
  else if (mood === 'angry') lidDrop = 0.38;

  lidDrop = clamp(Math.max(lidDrop, cat.blinkAmount * 0.96), 0.02, 0.96);
  const lidY = -ry + ry * 2 * lidDrop;

  const isBackEye = isLeftViewer === (facing === 1);
  const angrySlant = isBackEye ? -2.4 : 2.4;

  ctx.beginPath();
  if (mood === 'angry') {
    // Angry inward slant (\ /): inner nose corners lower (+2.4), outer corners higher (-2.4)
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
  if (cat.eyeSquint > 0.25 && mood !== 'startled') {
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
 * dark nose, and expressive mouth.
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
  } = opts;

  ctx.save();
  ctx.translate(hx, hy);
  ctx.rotate(rot);
  if (scale !== 1) ctx.scale(scale, scale);

  const puff = cat.furPuff;
  const rx = 14.5;
  const ry = 12.2;

  // Determine which ear is the viewer-left ear so the iconic V-notch is always clear!
  // Inside ctx.scale(facing, 1), local x = -1 is viewer-left when facing === 1,
  // and local x = +1 is viewer-left when facing === -1.
  const leftNotchOnBackEar = facing === 1;

  // Back ear (slightly behind)
  drawEar(
    ctx,
    -6.8,
    -9.2,
    -0.22,
    -1,
    leftNotchOnBackEar,
    cat.earFlickAmount,
    airplaneEars,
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
    airplaneEars,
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
  ctx.ellipse(1.2, 2.2, 9.5, 7.6, 0, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(7, 8, 12, 0.34)';
  ctx.fill();

  // Huge tired pale yellow-green eyes!
  const eyeY = -0.7;
  const eyeOffsetX = 1.6; // slightly shifted forward in 3/4 view
  drawEye(
    ctx,
    eyeOffsetX - 5.9,
    eyeY,
    5.15,
    5.05,
    facing === 1,
    mood,
    cat,
    facing
  );
  drawEye(
    ctx,
    eyeOffsetX + 5.7,
    eyeY,
    5.05,
    4.95,
    facing === -1,
    mood,
    cat,
    facing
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

  // Expressive mouth
  if (openHiss) {
    // Open fanged hiss mouth
    ctx.beginPath();
    ctx.ellipse(noseX, noseY + 4.3, 4.4, 3.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#5c1f2c';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.22)';
    ctx.lineWidth = 0.9;
    ctx.stroke();

    // Two crisp tiny white fangs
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
  } else if (happyMouth) {
    // Happy :3 curve
    ctx.beginPath();
    ctx.moveTo(noseX - 3.6, noseY + 2.4);
    ctx.quadraticCurveTo(noseX - 1.8, noseY + 4.6, noseX, noseY + 2.3);
    ctx.quadraticCurveTo(noseX + 1.8, noseY + 4.6, noseX + 3.6, noseY + 2.4);
    ctx.strokeStyle = 'rgba(232, 232, 240, 0.55)';
    ctx.lineWidth = 1.15;
    ctx.lineCap = 'round';
    ctx.stroke();
  } else if (mood === 'startled') {
    // Tiny surprised 'o' mouth
    ctx.beginPath();
    ctx.ellipse(noseX, noseY + 3.6, 1.7, 2.0, 0, 0, Math.PI * 2);
    ctx.fillStyle = '#2d1c24';
    ctx.fill();
    ctx.strokeStyle = 'rgba(220,220,232,0.38)';
    ctx.lineWidth = 0.85;
    ctx.stroke();
  } else {
    // Tired deadpan flat-ish cat mouth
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
 * Determines the eye mood for standard non-grabbed poses.
 */
function resolveEyeMood(cat: CatRuntime): EyeMood {
  if (cat.state === 'petted') return 'happy';
  if (cat.state === 'eye_react') {
    if (cat.eyeReactKind === 'startled_hiss' || cat.eyeReactKind === 'grumpy_glare') {
      return 'angry';
    }
    return 'angry';
  }
  if (cat.state === 'rat_stalk' || cat.state === 'rat_chase' || cat.state === 'rat_swat') {
    return 'hunt';
  }
  if (cat.state === 'perch_lie') {
    if (cat.liePose === 'one_eye_doze') return 'one_eye_doze';
    if (cat.liePose === 'curled' || cat.liePose === 'flat_belly' || cat.liePose === 'belly_up') {
      return 'sleep';
    }
    return 'tired';
  }
  if (cat.state === 'falling') return 'startled';
  if (cat.state === 'grabbed') {
    if (cat.grabZone === 'tail') return 'angry';
    if (cat.grabZone === 'butt') return 'startled';
    if (cat.grabZone === 'scruff') return 'limp';
    return 'tired';
  }
  return 'tired';
}

/**
 * Renders the 6 distinct `perch_lie` poses!
 */
function renderPerchLie(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): { headWorld: Vec2 } {
  const pose: LiePose = cat.liePose;
  const breath = Math.sin(cat.breathPhase) * 1.15;
  const puff = cat.furPuff;
  const mood = resolveEyeMood(cat);
  let localHead: Vec2 = { x: 14, y: -14 };

  if (pose === 'curled') {
    // Compact sleeping curled ball
    traceScruffyBlob(ctx, 0, -12.0 - breath * 0.4, 20.5, 12.0 + breath * 0.45, 14, puff, 11.2);
    ctx.fillStyle = makeFurGradient(ctx, -25, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Tucked sleeping head nestled inside curl
    localHead = { x: 10.5, y: -14.5 - breath * 0.25 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.22,
      scale: 0.94,
      mood: 'sleep',
      facing: cat.facing,
      cat,
      nowSec,
    });

    // Little tucked paw under cheek
    ctx.beginPath();
    ctx.ellipse(16.5, -2.5, 4.6, 2.7, -0.1, 0, Math.PI * 2);
    ctx.fillStyle = FUR_LIGHT;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Subtle wrapped tail accent across front of curled ball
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
    // Exhausted pancake sploot! Stretched completely flat along the card edge
    // Hind splooted paws stretched far behind
    drawLimb(ctx, -18, -5.5, -31, -2.2, -1, 4.4, true, puff);
    drawLimb(ctx, -16, -4.5, -28.5, -1.8, -1, 4.6, false, puff);

    // Front stretched paws reaching forward
    drawLimb(ctx, 13, -4.5, 30, -2.0, 1, 4.4, true, puff);

    // Long flat pancake body
    traceScruffyBlob(ctx, -1, -7.2 - breath * 0.3, 23.0, 7.2 + breath * 0.4, 15, puff, 19.4, 0.85);
    ctx.fillStyle = makeFurGradient(ctx, -16, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    drawLimb(ctx, 14, -4.2, 32.5, -1.8, 1, 4.7, false, puff);

    // Head resting low/flat near surface
    localHead = { x: 20.5, y: -12.5 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.14,
      scale: 0.94,
      mood: 'sleep',
      facing: cat.facing,
      cat,
      nowSec,
    });
  } else if (pose === 'chin_paws') {
    // Elongated relaxed lying body with chin resting right on crossed front paws
    traceScruffyBlob(ctx, -2, -10.2 - breath * 0.35, 22.0, 9.8 + breath * 0.4, 14, puff, 23.1);
    ctx.fillStyle = makeFurGradient(ctx, -21, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Tucked back haunch
    ctx.beginPath();
    ctx.ellipse(-18, -6.0, 8.2, 5.5, -0.15, 0, Math.PI * 2);
    ctx.fillStyle = FUR_MID;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1;
    ctx.stroke();

    // Crossed front paws neatly stacked under chin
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

    // Head resting chin right onto paws
    localHead = { x: 20.2, y: -13.8 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.1,
      mood: 'tired',
      facing: cat.facing,
      cat,
      nowSec,
    });
  } else if (pose === 'loaf') {
    // Iconic neat tucked cat loaf (zero paws visible!)
    traceScruffyBlob(ctx, -1, -12.5 - breath * 0.35, 21.5, 12.0 + breath * 0.45, 15, puff, 31.7);
    ctx.fillStyle = makeFurGradient(ctx, -26, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Subtle tucked chest crease where paws fold under
    ctx.beginPath();
    ctx.moveTo(7, -1.2);
    ctx.quadraticCurveTo(13, -4.2, 18, -1.4);
    ctx.strokeStyle = 'rgba(255,255,255,0.1)';
    ctx.lineWidth = 1;
    ctx.stroke();

    // Upright head perched neatly over loaf
    localHead = { x: 15.0, y: -20.8 - breath * 0.3 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.03,
      mood: 'tired',
      facing: cat.facing,
      cat,
      nowSec,
    });
  } else if (pose === 'belly_up') {
    // Flipped on back showing scruffy tummy & all 4 paws curled up in the air!
    const pawTwitch = Math.sin(nowSec * 3.1) * 1.4;

    // Back-side paws raised in air
    drawLimb(ctx, -11, -13, -14 + pawTwitch, -25.0, 1, 4.2, true, puff);
    drawLimb(ctx, 8, -13, 11 - pawTwitch, -24.5, -1, 4.2, true, puff);

    // Upside-down scruffy torso resting along the spine on the surface
    traceScruffyBlob(ctx, -1, -9.5 - breath * 0.35, 22, 9.2 + breath * 0.4, 15, puff, 41.2);
    ctx.fillStyle = makeFurGradient(ctx, -20, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Slightly lighter scruffy tummy fur patch facing upward
    ctx.beginPath();
    ctx.ellipse(-1, -13.0 - breath * 0.3, 13.5, 4.8, 0, 0, Math.PI * 2);
    ctx.fillStyle = FUR_BELLY;
    ctx.fill();

    // Front-side curled paws sticking adorably up into the air
    drawLimb(ctx, -8, -13.5, -10.5 - pawTwitch * 0.7, -26.5, 1, 4.6, false, puff);
    drawLimb(ctx, 10, -13.5, 14.5 + pawTwitch * 0.7, -26.0, -1, 4.6, false, puff);

    // Upside-down sleepy head lolled slightly backward
    localHead = { x: 19.0, y: -13.5 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: Math.PI - 0.32,
      scale: 0.94,
      mood: 'sleep',
      facing: cat.facing,
      cat,
      nowSec,
      upsideDown: true,
    });
  } else {
    // one_eye_doze: side-resting relaxed posture with one eye closed, one eye lazily open!
    traceScruffyBlob(ctx, -1, -10.8 - breath * 0.35, 22, 10.6 + breath * 0.4, 14, puff, 52.8);
    ctx.fillStyle = makeFurGradient(ctx, -22, 0);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // One lazy extended paw in front
    drawLimb(ctx, 13, -5.5, 25.5, -2.0, 1, 4.5, false, puff);

    localHead = { x: 19.5, y: -14.8 - breath * 0.2 };
    drawCatHead(ctx, {
      hx: localHead.x,
      hy: localHead.y,
      rot: 0.12,
      mood,
      facing: cat.facing,
      cat,
      nowSec,
    });
  }

  // Tiny drifting 'z' when deeply asleep
  if (pose === 'curled' || pose === 'flat_belly' || pose === 'belly_up') {
    const zPhase = (nowSec * 0.55) % 1;
    const zAlpha = Math.sin(zPhase * Math.PI) * 0.55;
    ctx.save();
    ctx.scale(cat.facing, 1); // unflip text so 'z' reads properly!
    ctx.font = '600 10px ui-sans-serif, system-ui, sans-serif';
    ctx.fillStyle = `rgba(214, 232, 131, ${zAlpha.toFixed(3)})`;
    ctx.fillText(
      'z',
      localHead.x * cat.facing + 6 + zPhase * 7,
      localHead.y - 12 - zPhase * 14
    );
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
 * Renders seated poses (`tidy`, `slouched`, `groom`), `petted`, `grumpy_glare`, `landing_shake`.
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
  const isHiss =
    cat.state === 'eye_react' && cat.eyeReactKind === 'startled_hiss';
  const isGlare =
    cat.state === 'eye_react' && cat.eyeReactKind === 'grumpy_glare';
  const isSlouched = cat.state === 'idle_sit' && cat.sitPose === 'slouched';
  const isGroom = cat.state === 'idle_sit' && cat.sitPose === 'groom';

  if (isHiss) {
    // Classic arched Halloween-cat back + bristled spiky fur + airplane ears + fangs!
    drawLimb(ctx, -14, -18, -17, -2, -1, 4.7, true, puff);
    drawLimb(ctx, 12, -18, 15, -2, 1, 4.7, true, puff);

    // High arched spiky body
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(-18, -15);
    ctx.quadraticCurveTo(-2, -46 - puff * 6, 15, -18);
    ctx.quadraticCurveTo(2, -22, -18, -15);
    ctx.closePath();
    ctx.fillStyle = makeFurGradient(ctx, -46, -12);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Bristling spine spikes along the arch
    const archTufts = [];
    for (let i = 0; i < 7; i++) {
      const t = i / 6;
      const ax = -15 + t * 28;
      const ay = -18 - Math.sin(t * Math.PI) * (16 + puff * 4);
      const ang = -Math.PI * 0.5 + (t - 0.5) * 1.1;
      archTufts.push({ x: ax, y: ay, angle: ang, len: 6.5, width: 3.4 });
    }
    drawExtraTufts(ctx, archTufts, puff, FUR_MID);
    ctx.restore();

    drawLimb(ctx, -11, -17, -13, -2, -1, 5.0, false, puff);
    drawLimb(ctx, 10, -17, 12, -2, 1, 5.0, false, puff);

    const localHead = { x: 16.5, y: -27.5 };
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

  // Seated body geometry
  const leanY = isPetted ? -2.6 : isSlouched ? 2.2 : isGlare ? 1.5 : 0;
  const leanX = isPetted ? 2.2 : isSlouched ? 2.8 : 0;

  // Back haunch & hind foot tucked neatly
  ctx.beginPath();
  ctx.ellipse(-10.5, -9.5, 10.5, 9.5, -0.2, 0, Math.PI * 2);
  ctx.fillStyle = FUR_DARK;
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.1;
  ctx.stroke();

  // Seated pear-shaped scruffy torso
  traceScruffyBlob(
    ctx,
    -2.5 + leanX * 0.35,
    -15.5 + leanY * 0.5 - breath * 0.35,
    13.2,
    14.5 + breath * 0.35,
    14,
    puff,
    7.4
  );
  ctx.fillStyle = makeFurGradient(ctx, -31, -1);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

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
  drawLimb(ctx, 5.5, -16 + leanY * 0.4, 7.2 + (isSlouched ? 2 : 0), -2.0, 1, 4.4, true, puff);

  // Front leg (or grooming lifted paw!)
  if (isGroom) {
    const lick = Math.sin(nowSec * 7.5);
    drawLimb(
      ctx,
      6.5,
      -17,
      14.5 + lick * 1.4,
      -24.5 + Math.abs(lick) * 2.2,
      -1,
      4.5,
      false,
      puff
    );
  } else if (
    cat.state !== 'rat_swat' &&
    !(cat.state === 'eye_react' && (cat.eyeReactKind === 'single_slap' || cat.eyeReactKind === 'double_bat'))
  ) {
    drawLimb(
      ctx,
      4.2,
      -16 + leanY * 0.4,
      4.5 + (isSlouched ? 3.5 : 1.0),
      -2.0,
      1,
      4.7,
      false,
      puff
    );
  }

  // Head
  const groomNod = isGroom ? Math.sin(nowSec * 7.5) * 0.14 : 0;
  const localHead = {
    x: 8.5 + leanX,
    y: -35.2 + leanY - breath * 0.35 + (isGroom ? 3.5 : 0),
  };

  drawCatHead(ctx, {
    hx: localHead.x,
    hy: localHead.y,
    rot: (isSlouched ? 0.16 : isPetted ? -0.14 : isGlare ? 0.08 : 0.02) + groomNod,
    mood: isGroom ? 'happy' : mood,
    facing: cat.facing,
    cat,
    nowSec,
    airplaneEars: isGlare,
    happyMouth: isPetted || cat.purrIntensity > 0.35,
  });

  return {
    headWorld: { x: cat.x + localHead.x * cat.facing, y: cat.y + localHead.y },
    shoulderWorld: { x: cat.x + 7.5 * cat.facing, y: cat.y - 19 + leanY * 0.4 },
  };
}

/**
 * Renders quadruped locomotion & hunting poses (`idle_stand`, `walk`, `run`, `jump`, `falling`, `rat_stalk`, `rat_chase`).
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

  const isStalk = st === 'rat_stalk';
  const isRun = st === 'run' || st === 'rat_chase';
  const isWalk = st === 'walk';
  const isAir = st === 'jump' || st === 'falling';

  const wp = cat.walkPhase;
  let bodyY = -19.5 - breath * 0.35;
  let bodyRot = 0;
  let headX = 20.0;
  let headY = -29.8 - breath * 0.3;
  let headRot = 0;

  if (isStalk) {
    // Low crouched stalk with subtle predatory butt wiggle!
    const wiggle = Math.sin(nowSec * 19) * 1.6;
    bodyY = -13.5 + wiggle * 0.35;
    bodyRot = 0.08;
    headX = 22.8;
    headY = -18.0;
    headRot = 0.05;
  } else if (isRun) {
    bodyY = -19.8 + Math.sin(wp * 2) * 2.4;
    bodyRot = Math.cos(wp) * 0.14;
    headX = 22.2;
    headY = -28.5 + Math.sin(wp * 2) * 1.6;
    headRot = -0.05;
  } else if (isWalk) {
    bodyY = -19.5 + Math.abs(Math.sin(wp)) * -1.4;
    bodyRot = Math.sin(wp) * 0.04;
    headX = 20.0;
    headY = -29.5 + Math.sin(wp * 2) * 0.7;
  } else if (st === 'jump') {
    bodyY = -20.5;
    bodyRot = clamp(cat.vy * 0.00085, -0.42, 0.38);
    headX = 22.0;
    headY = -29.5;
    headRot = -bodyRot * 0.45;
  } else if (st === 'falling') {
    bodyY = -21;
    bodyRot = clamp(cat.vy * 0.00045, -0.25, 0.3);
    headX = 20.0;
    headY = -29.0;
  }

  ctx.save();
  ctx.translate(0, bodyY);
  ctx.rotate(bodyRot);

  // Leg kinematics
  let flx = 12;
  let fly = -bodyY - 2;
  let frx = 15;
  let fry = -bodyY - 2;
  let blx = -13;
  let bly = -bodyY - 2;
  let brx = -10;
  let bry = -bodyY - 2;

  if (isWalk) {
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
    blx = -12 + s3 * stride;
    bly = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 0.55)) * lift;
    brx = -12 + s4 * stride;
    bry = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 1.55)) * lift;
  } else if (isRun) {
    // Galloping bound cycle
    const f = Math.sin(wp);
    const b = Math.sin(wp + Math.PI * 0.85);
    flx = 14 + f * 13;
    fly = -bodyY - 2 - Math.max(0, -Math.cos(wp)) * 7.5;
    frx = 11 + Math.sin(wp + 0.45) * 12;
    fry = -bodyY - 2 - Math.max(0, -Math.cos(wp + 0.45)) * 7.0;
    blx = -14 + b * 13;
    bly = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 0.85)) * 7.5;
    brx = -11 + Math.sin(wp + Math.PI * 0.85 + 0.45) * 12;
    bry = -bodyY - 2 - Math.max(0, -Math.cos(wp + Math.PI * 0.85 + 0.45)) * 7.0;
  } else if (isStalk) {
    const step = Math.sin(wp * 0.8) * 4;
    flx = 13 + step;
    frx = 16 - step;
    blx = -15 - step * 0.7;
    brx = -11 + step * 0.7;
  } else if (st === 'jump') {
    // Stretched airborne leap!
    flx = 24;
    fly = 6;
    frx = 27;
    fry = 3;
    blx = -25;
    bly = 8;
    brx = -21;
    bry = 11;
  } else if (st === 'falling') {
    // Righting-reflex splayed paws reaching downward
    const flail = Math.sin(nowSec * 16) * 2.4;
    flx = 16 + flail;
    fly = 17;
    frx = 12 - flail;
    fry = 18;
    blx = -16 - flail;
    bly = 17;
    brx = -11 + flail;
    bry = 18;
  }

  // Far-side limbs
  drawLimb(ctx, -11, 2, blx, bly, -1, 4.5, true, puff);
  drawLimb(ctx, 11, 2, flx, fly, 1, 4.5, true, puff);

  // Scruffy elongated quadruped body
  const bodyRx = isRun || isAir ? 19.5 : 17.5;
  const bodyRy = isStalk ? 7.8 : 9.4;
  traceScruffyBlob(ctx, 0, 0, bodyRx, bodyRy, 15, puff, 15.6);
  ctx.fillStyle = makeFurGradient(ctx, -bodyRy - 3, bodyRy + 3);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Spine & haunch tufts
  drawExtraTufts(
    ctx,
    [
      { x: -10, y: -bodyRy + 0.8, angle: -Math.PI * 0.62, len: 4.8, width: 3.1 },
      { x: -2, y: -bodyRy + 0.5, angle: -Math.PI * 0.55, len: 5.0, width: 3.2 },
      { x: 6, y: -bodyRy + 0.8, angle: -Math.PI * 0.48, len: 4.5, width: 3.0 },
      { x: -bodyRx + 1.5, y: 1.5, angle: Math.PI * 0.9, len: 4.6, width: 3.0 },
    ],
    puff
  );

  // Near-side limbs
  drawLimb(ctx, -10, 2.5, brx, bry, -1, 4.8, false, puff);
  drawLimb(ctx, 11, 2.5, frx, fry, 1, 4.8, false, puff);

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
    airplaneEars: isStalk || st === 'falling',
  });

  return {
    headWorld: { x: cat.x + headX * cat.facing, y: cat.y + headY },
    shoulderWorld: { x: cat.x + 12 * cat.facing, y: cat.y + bodyY + 2 },
  };
}

/**
 * Renders all 4 Ragdoll Grab Visualizations (`scruff`, `tail`, `butt`, `torso`)!
 */
function renderGrabbedRagdoll(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): { headWorld: Vec2 } {
  const zone = cat.grabZone;
  const gp = cat.grabPoint;
  const puff = cat.furPuff;
  const swing = cat.limbSwing;
  const ang = cat.ragdollAngle;

  // Draw tail first for scruff/butt/torso (for tail grab, draw stretched tail pinned right to grabPoint!)
  drawVerletTail(ctx, cat.tail, puff);

  if (zone === 'scruff') {
    // ── SCRUFF GRAB: Visibly stretched triangular scruff fur/skin pinch pulling up to grabPoint! ──
    const stretch = clamp(cat.scruffStretch || 18, 12, 30);
    const neckX = gp.x;
    const neckY = gp.y + stretch;

    // Stretched triangular scruff skin & ruffled fur pinch from neck straight up to cursor
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(gp.x - 2.8, gp.y);
    ctx.lineTo(gp.x + 2.8, gp.y);
    ctx.quadraticCurveTo(gp.x + 5.8, gp.y + stretch * 0.55, neckX + 10.5, neckY + 2);
    ctx.lineTo(neckX - 10.5, neckY + 2);
    ctx.quadraticCurveTo(gp.x - 5.8, gp.y + stretch * 0.55, gp.x - 2.8, gp.y);
    ctx.closePath();
    ctx.fillStyle = FUR_MID;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Pinch crease lines & tiny ruffled tufts at cursor pinch point
    ctx.beginPath();
    ctx.moveTo(gp.x - 4, gp.y + 3);
    ctx.lineTo(gp.x, gp.y - 2.5);
    ctx.lineTo(gp.x + 4, gp.y + 3);
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1;
    ctx.stroke();
    ctx.restore();

    // Hanging vertical limp body beneath neck pivot (rotate by -ang to match dx=sin(ang), dy=cos(ang))
    ctx.save();
    ctx.translate(neckX, neckY);
    ctx.rotate(-ang);
    ctx.scale(cat.facing, 1);

    // Back limp paws hanging straight down
    drawLimb(ctx, -4, 10, -7 + swing * 4, 28, 1, 4.3, true, puff);
    drawLimb(ctx, -2, 26, -5 + swing * 5.5, 44, -1, 4.4, true, puff);

    // Elongated vertically hanging torso (centered at +18 matching physics bodyCenter)
    traceScruffyBlob(ctx, -1, 18, 10.8, 18.0, 14, puff, 61.3);
    ctx.fillStyle = makeFurGradient(ctx, 0, 36);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Front limp vertical paws dangling loosely
    drawLimb(ctx, 5, 10, 4 + swing * 4.5, 29, 1, 4.6, false, puff);
    drawLimb(ctx, 4, 26, 3 + swing * 6, 45, -1, 4.6, false, puff);

    // Head drooped slightly forward in classic scruff-paralyzed vacant stare
    drawCatHead(ctx, {
      hx: 5.5,
      hy: -3.5,
      rot: 0.24 + swing * 0.08,
      mood: 'limp',
      facing: cat.facing,
      cat,
      nowSec,
    });
    ctx.restore();

    return {
      headWorld: { x: neckX + 5.5 * cat.facing, y: neckY - 3.5 },
    };
  }

  if (zone === 'tail') {
    // ── TAIL GRAB: Cat hangs upside-down from Verlet tail[0], glaring annoyedly & kicking paws! ──
    const rump = cat.tail.length > 0 ? cat.tail[0] : { x: cat.x, y: cat.y - 16 };
    const kick = Math.sin(nowSec * 22) * 5.5 + swing * 5;
    const tailSwing = ang - Math.PI;

    // Small cursor pinch highlight on grabbed tail node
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
    // Rotate by -tailSwing so (0, +L) maps to (sin(tailSwing)*L, cos(tailSwing)*L) matching physics!
    ctx.rotate(-tailSwing);
    ctx.scale(cat.facing, 1);

    // Frantically flailing far limbs
    drawLimb(ctx, -3, 8, -14 - kick, 13 + kick * 0.4, -1, 4.4, true, puff, true);
    drawLimb(ctx, 2, 24, -11 + kick, 34 - kick * 0.5, 1, 4.4, true, puff, true);

    // Inverted torso hanging below rump (centered at +20 matching physics bodyCenter)
    traceScruffyBlob(ctx, 0, 19, 11.2, 16.5, 14, puff + 0.35, 71.2);
    ctx.fillStyle = makeFurGradient(ctx, 0, 36);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Frantically flailing near limbs with tiny claws out!
    drawLimb(ctx, 3, 9, 15 + kick, 14 - kick * 0.4, 1, 4.6, false, puff, true);
    drawLimb(ctx, 4, 24, 14 - kick, 36 + kick * 0.5, -1, 4.6, false, puff, true);

    // Upside-down glaring annoyed head with flattened airplane ears!
    drawCatHead(ctx, {
      hx: 4,
      hy: 34,
      rot: Math.PI + 0.14 - swing * 0.1,
      mood: 'angry',
      facing: cat.facing,
      cat,
      nowSec,
      airplaneEars: true,
    });

    ctx.restore();

    return {
      headWorld: {
        x: rump.x + Math.sin(tailSwing) * 34 + cat.facing * 4,
        y: rump.y + Math.cos(tailSwing) * 34,
      },
    };
  }

  if (zone === 'butt') {
    // ── BUTT GRAB: Hindquarters pinned at grabPoint, body hanging head-down with wide confused eyes! ──
    const buttY = gp.y + 4;
    ctx.save();
    ctx.translate(gp.x, buttY);
    // Rotate by -ang so (0, +L) lands at (sin(ang)*L, cos(ang)*L) matching physics!
    ctx.rotate(-ang);
    ctx.scale(cat.facing, 1);

    // Pinched haunch tuft right under cursor
    ctx.beginPath();
    ctx.ellipse(0, 0, 10.5, 8.5, 0, 0, Math.PI * 2);
    ctx.fillStyle = FUR_MID;
    ctx.fill();
    ctx.strokeStyle = FUR_RIM_STRONG;
    ctx.lineWidth = 1.1;
    ctx.stroke();

    // Hind paws kicked slightly back
    drawLimb(ctx, -5, 3, -14, 10 + swing * 2.5, -1, 4.4, true, puff);
    drawLimb(ctx, 5, 3, 13, 11 - swing * 2.5, 1, 4.6, false, puff);

    // Sagging head-down torso (centered at +16 matching physics bodyCenter)
    traceScruffyBlob(ctx, 1, 16, 11.2, 15.8, 14, puff, 83.4);
    ctx.fillStyle = makeFurGradient(ctx, 0, 32);
    ctx.fill();
    ctx.strokeStyle = FUR_RIM;
    ctx.lineWidth = 1.15;
    ctx.stroke();

    // Front paws dangling helplessly straight down toward floor
    drawLimb(ctx, -1, 24, -4 + swing * 5, 45, 1, 4.3, true, puff);
    drawLimb(ctx, 6, 24, 8 + swing * 5.5, 46, -1, 4.6, false, puff);

    // Head hanging downward with HUGE wide confused startled eyes!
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

  // ── TORSO GRAB: Pinched around midsection, head & hindquarters sagging like a draped noodle cat! ──
  const sinA = Math.sin(ang);
  const bodyX = gp.x + sinA * 5;
  const bodyY = gp.y + 4;
  ctx.save();
  ctx.translate(bodyX, bodyY);
  ctx.rotate(sinA * 0.28 * cat.facing);
  ctx.scale(cat.facing, 1);

  const sag = 8.0 + Math.abs(swing) * 1.4;

  // Dangling far limbs
  drawLimb(ctx, -13, sag * 0.65, -16 + swing * 5, sag + 22, -1, 4.4, true, puff);
  drawLimb(ctx, 12, sag * 0.55, 14 + swing * 5, sag + 22, 1, 4.4, true, puff);

  // Draped U-curved sagging torso
  ctx.beginPath();
  ctx.moveTo(-18, sag + 2);
  ctx.quadraticCurveTo(-8, -9.5, 0, -8.5);
  ctx.quadraticCurveTo(8, -9.5, 18, sag);
  ctx.quadraticCurveTo(15, sag + 11, 8, 8);
  ctx.quadraticCurveTo(0, 5.5, -8, 8.5);
  ctx.quadraticCurveTo(-15, sag + 11, -18, sag + 2);
  ctx.closePath();
  ctx.fillStyle = makeFurGradient(ctx, -10, sag + 12);
  ctx.fill();
  ctx.strokeStyle = FUR_RIM;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Scruffy tufts on sagging back/hips
  drawExtraTufts(
    ctx,
    [
      { x: -12, y: -3, angle: -2.1, len: 4.5, width: 3.1 },
      { x: 0, y: -8.5, angle: -1.57, len: 4.8, width: 3.2 },
      { x: 11, y: -3, angle: -1.0, len: 4.5, width: 3.1 },
    ],
    puff
  );

  // Dangling near limbs
  drawLimb(ctx, -10, sag * 0.7, -12 + swing * 5.5, sag + 24, -1, 4.7, false, puff);
  drawLimb(ctx, 14, sag * 0.6, 17 + swing * 5.5, sag + 24, 1, 4.7, false, puff);

  // Drooping head on front side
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
 * Draws the reaching paw swat + tiny white claw flash & motion arc toward `cat.swatTarget`!
 */
function drawSwatPaw(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  shoulderWorld: Vec2
): void {
  const isSwatState =
    cat.state === 'rat_swat' ||
    (cat.state === 'eye_react' &&
      (cat.eyeReactKind === 'single_slap' || cat.eyeReactKind === 'double_bat'));

  if (!isSwatState || cat.swatProgress <= 0.02) return;

  const isDouble =
    cat.state === 'eye_react' && cat.eyeReactKind === 'double_bat';
  // catPhysics already shapes swatProgress as 0->1->0 (or double pulse 0->1->0->1->0)
  const reach = clamp(cat.swatProgress, 0, 1);

  if (reach <= 0.04) return;

  const dx = cat.swatTarget.x - shoulderWorld.x;
  const dy = cat.swatTarget.y - shoulderWorld.y;
  const dist = Math.hypot(dx, dy) || 1;
  const maxArm = 48;
  const clampedDist = Math.min(dist, maxArm) * reach;

  const lateralSwing = isDouble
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
    cat.facing,
    5.0,
    false,
    cat.furPuff,
    reach > 0.45
  );

  // Crisp white claw slash motion arc at peak swat!
  if (reach > 0.62) {
    const slashAlpha = (reach - 0.62) / 0.38;
    const ang = Math.atan2(dy, dx);
    ctx.strokeStyle = `rgba(244, 246, 255, ${(slashAlpha * 0.78).toFixed(3)})`;
    ctx.lineWidth = 1.4;
    ctx.lineCap = 'round';
    for (let s = -1; s <= 1; s++) {
      ctx.beginPath();
      ctx.arc(
        px + Math.cos(ang) * 3,
        py + Math.sin(ang) * 3,
        7.5 + s * 2.4,
        ang - 0.65,
        ang + 0.65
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
    // Subtle concentric arcs on left & right of neck/head
    ctx.beginPath();
    ctx.arc(cx, cy, radius, -0.55, 0.55);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, radius, Math.PI - 0.55, Math.PI + 0.55);
    ctx.stroke();
  }

  // Floating subtle "фррр~" indicator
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

  // Subtle shadow
  ctx.shadowColor = 'rgba(0, 0, 0, 0.55)';
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;

  // Rounded dark Liquid Glass pill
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

  // Subtle top glass specular highlight
  ctx.beginPath();
  ctx.moveTo(bx + r + 2, by + 1);
  ctx.lineTo(bx + boxW - r - 2, by + 1);
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
  ctx.lineWidth = 0.8;
  ctx.stroke();

  // Crisp text
  ctx.fillStyle = '#ececf4';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cat.bubbleText, bx + boxW * 0.5, by + boxH * 0.5 + 0.5);
  ctx.restore();
}

/**
 * Renders the scurrying dark-gray mouse/rat with round ears, tiny bright eye,
 * scurrying feet, and animated curved pink tail!
 */
function drawRat(ctx: CanvasRenderingContext2D, rat: RatEntity): void {
  if (!rat.active) return;

  ctx.save();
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
 * Main scene renderer for the OBHOD Space scruffy black cat mascot & scurrying rat.
 */
export function renderCatScene(
  ctx: CanvasRenderingContext2D,
  cat: CatRuntime,
  nowSec: number
): void {
  // 1. Render scurrying rat (if active)
  if (cat.rat.active) {
    drawRat(ctx, cat.rat);
  }

  // 2. Grabbed ragdoll path (world-space pivot around grabPoint / tail)
  if (cat.state === 'grabbed') {
    const { headWorld } = renderGrabbedRagdoll(ctx, cat, nowSec);
    drawPurrEffects(ctx, cat, headWorld);
    drawSpeechBubble(ctx, cat, headWorld);
    return;
  }

  // 3. Soft contact shadow when grounded / perched
  const isAirborne = cat.state === 'jump' || cat.state === 'falling';
  if (!isAirborne) {
    ctx.save();
    const shadowW =
      cat.state === 'perch_lie' && cat.liePose === 'flat_belly'
        ? 29
        : cat.state === 'perch_lie'
          ? 23
          : cat.state === 'idle_sit' || cat.state === 'petted'
            ? 17
            : 21;
    ctx.beginPath();
    ctx.ellipse(cat.x, cat.y - 0.5, shadowW, 3.2, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.45)';
    ctx.fill();
    ctx.restore();
  }

  // 4. Verlet spiky tail (drawn behind body for normal poses; skipped in curled pose where tail wraps front)
  const hideBackTail = cat.state === 'perch_lie' && cat.liePose === 'curled';
  if (!hideBackTail) {
    drawVerletTail(ctx, cat.tail, cat.furPuff);
  }

  // 5. Subtle purr vibration & landing_shake fur tremor
  const purrJitterX =
    cat.purrIntensity > 0.15
      ? Math.sin(nowSec * 56) * cat.purrIntensity * 0.85
      : 0;
  const purrJitterY =
    cat.purrIntensity > 0.15
      ? Math.cos(nowSec * 48) * cat.purrIntensity * 0.45
      : 0;

  const isShaking = cat.state === 'landing_shake' || cat.shakeTimer > 0;
  const shakeEnv = isShaking ? clamp(cat.shakeTimer / 0.48, 0, 1) : 0;
  const shakeX = isShaking ? Math.sin(nowSec * 64) * 3.0 * shakeEnv : 0;
  const shakeRot = isShaking ? Math.sin(nowSec * 58) * 0.09 * shakeEnv : 0;

  ctx.save();
  ctx.translate(cat.x + purrJitterX + shakeX, cat.y + purrJitterY);
  if (shakeRot !== 0) ctx.rotate(shakeRot);
  ctx.scale(cat.facing * cat.squashX, cat.squashY);

  let headWorld: Vec2 = { x: cat.x + 12 * cat.facing, y: cat.y - 26 };
  let shoulderWorld: Vec2 = { x: cat.x + 8 * cat.facing, y: cat.y - 18 };

  if (cat.state === 'perch_lie') {
    const res = renderPerchLie(ctx, cat, nowSec);
    headWorld = res.headWorld;
  } else if (
    cat.state === 'idle_sit' ||
    cat.state === 'petted' ||
    cat.state === 'eye_react' ||
    cat.state === 'rat_swat' ||
    cat.state === 'landing_shake'
  ) {
    const res = renderSeatedOrReactive(ctx, cat, nowSec);
    headWorld = res.headWorld;
    shoulderWorld = res.shoulderWorld;
  } else {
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

  // 6. World-space reaching paw swat + claw flash (for eye_react slaps & rat_swat)
  drawSwatPaw(ctx, cat, shoulderWorld);

  // 7. Purr waves + "фррр~" + Dark Liquid Glass speech bubble
  drawPurrEffects(ctx, cat, headWorld);
  drawSpeechBubble(ctx, cat, headWorld);
}
