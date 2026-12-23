import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type {
  GestureMode,
  LaserStroke,
  PaletteColor,
  Point2D,
  StrokePoint,
  StrokeShape,
  SymmetryMode,
  VectorStroke,
} from '../types/canvas';
import { mapLandmarkToViewport } from './smoothing';

export const LASER_FADE_MS = 1500;

export const HAND_CONNECTIONS: Array<[number, number]> = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17],
];

/**
 * Executes a draw callback across all active radial symmetry transforms around canvas center.
 * - 1x: normal single stroke
 * - 2x: classic horizontal mirror around vertical centerline
 * - 4x / 8x: full rotational mandala symmetry around center
 */
function withSymmetry(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  symmetry: SymmetryMode,
  drawFn: () => void
): void {
  if (symmetry === 1) {
    drawFn();
    return;
  }

  const cx = width / 2;
  const cy = height / 2;

  if (symmetry === 2) {
    drawFn();
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(-1, 1);
    ctx.translate(-cx, -cy);
    drawFn();
    ctx.restore();
    return;
  }

  const step = (Math.PI * 2) / symmetry;
  for (let i = 0; i < symmetry; i++) {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(step * i);
    ctx.translate(-cx, -cy);
    drawFn();
    ctx.restore();
  }
}

/**
 * Renders a smooth variable-width quadratic Bezier stroke path.
 * Uses quadratic midpoints between adjacent points so curves stay silky smooth
 * with zero jagged `lineTo` corners, while smoothly modulating width segment-by-segment.
 */
function drawVariableWidthCurve(
  ctx: CanvasRenderingContext2D,
  points: StrokePoint[],
  overrideWidth?: number
): void {
  const len = points.length;
  if (len === 0) return;

  if (len === 1) {
    const p = points[0]!;
    const w = overrideWidth ?? p.width;
    ctx.beginPath();
    ctx.arc(p.x, p.y, w / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }

  if (len === 2) {
    const a = points[0]!;
    const b = points[1]!;
    ctx.lineWidth = overrideWidth ?? (a.width + b.width) / 2;
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();
    return;
  }

  let prevMidX = points[0]!.x;
  let prevMidY = points[0]!.y;

  for (let i = 1; i < len; i++) {
    const prev = points[i - 1]!;
    const curr = points[i]!;
    const midX = (prev.x + curr.x) / 2;
    const midY = (prev.y + curr.y) / 2;

    ctx.lineWidth = overrideWidth ?? (prev.width + curr.width) / 2;
    ctx.beginPath();
    ctx.moveTo(prevMidX, prevMidY);
    ctx.quadraticCurveTo(prev.x, prev.y, midX, midY);
    ctx.stroke();

    prevMidX = midX;
    prevMidY = midY;
  }

  // Final cap segment to the last point
  const last = points[len - 1]!;
  ctx.lineWidth = overrideWidth ?? last.width;
  ctx.beginPath();
  ctx.moveTo(prevMidX, prevMidY);
  ctx.lineTo(last.x, last.y);
  ctx.stroke();
}

function drawShapePath(ctx: CanvasRenderingContext2D, shape: Exclude<StrokeShape, { kind: 'freehand' }>): void {
  ctx.lineWidth = shape.width;
  ctx.beginPath();
  if (shape.kind === 'line') {
    ctx.moveTo(shape.x1, shape.y1);
    ctx.lineTo(shape.x2, shape.y2);
  } else if (shape.kind === 'circle') {
    ctx.arc(shape.cx, shape.cy, shape.r, 0, Math.PI * 2);
  } else if (shape.kind === 'rect') {
    const r = Math.min(12, shape.w * 0.12, shape.h * 0.12);
    ctx.roundRect(shape.x, shape.y, shape.w, shape.h, r);
  }
  ctx.stroke();
}

export function renderVectorStroke(
  ctx: CanvasRenderingContext2D,
  stroke: VectorStroke,
  width: number,
  height: number
): void {
  if (stroke.points.length === 0 && stroke.shape.kind === 'freehand') return;

  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  if (stroke.mode === 'erase') {
    ctx.globalCompositeOperation = 'destination-out';
    ctx.strokeStyle = 'rgba(0,0,0,1)';
    ctx.fillStyle = 'rgba(0,0,0,1)';
    ctx.shadowBlur = 0;
  } else {
    ctx.globalCompositeOperation = 'source-over';
    ctx.strokeStyle = stroke.color;
    ctx.fillStyle = stroke.color;
    if (stroke.glowEnabled) {
      ctx.shadowColor = stroke.glow;
      ctx.shadowBlur = Math.max(10, stroke.baseWidth * 2.7);
    } else {
      ctx.shadowBlur = 0;
    }
  }

  withSymmetry(ctx, width, height, stroke.symmetry, () => {
    if (stroke.shape.kind !== 'freehand') {
      drawShapePath(ctx, stroke.shape);
    } else {
      drawVariableWidthCurve(ctx, stroke.points);
    }
  });

  ctx.restore();
}

/**
 * Re-renders the entire persistent static layer non-destructively from the vector stack.
 * Only called when a stroke commits, undoes, redoes, clears, or resizes — zero idle cost!
 */
export function renderStaticLayer(
  ctx: CanvasRenderingContext2D,
  strokes: VectorStroke[],
  width: number,
  height: number
): void {
  ctx.clearRect(0, 0, width, height);
  for (let i = 0; i < strokes.length; i++) {
    renderVectorStroke(ctx, strokes[i]!, width, height);
  }
}

/**
 * Renders intense neon laser trails that smoothly fade out over 1.5 seconds.
 */
export function renderLaserTrails(
  ctx: CanvasRenderingContext2D,
  trails: LaserStroke[],
  nowMs: number,
  width: number,
  height: number
): void {
  for (const trail of trails) {
    if (trail.points.length === 0) continue;

    const age = nowMs - trail.lastUpdatedAt;
    const life = Math.max(0, 1 - age / LASER_FADE_MS);
    if (life <= 0.01) continue;

    // Ease fade curve so trail stays luminous then vanishes crisply
    const alpha = Math.pow(life, 1.35);

    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.globalCompositeOperation = 'lighter';

    withSymmetry(ctx, width, height, trail.symmetry, () => {
      // Outer intense neon bloom
      ctx.globalAlpha = alpha * 0.92;
      ctx.strokeStyle = trail.color;
      ctx.fillStyle = trail.color;
      ctx.shadowColor = trail.color;
      ctx.shadowBlur = 24 + (1 - alpha) * 8;
      drawVariableWidthCurve(ctx, trail.points, trail.baseWidth * 1.45);

      // White-hot inner plasma core
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = '#FFFFFF';
      ctx.fillStyle = '#FFFFFF';
      ctx.shadowColor = '#FFFFFF';
      ctx.shadowBlur = 8;
      drawVariableWidthCurve(ctx, trail.points, Math.max(1.6, trail.baseWidth * 0.45));
    });

    ctx.restore();
  }
}

/**
 * Subtle radial guide axes drawn on the dynamic layer when Symmetry mode > 1x.
 */
export function renderSymmetryGuides(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  symmetry: SymmetryMode
): void {
  if (symmetry === 1) return;
  const cx = width / 2;
  const cy = height / 2;
  const maxR = Math.hypot(cx, cy);

  ctx.save();
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
  ctx.setLineDash([4, 8]);
  ctx.lineWidth = 1;

  if (symmetry === 2) {
    ctx.beginPath();
    ctx.moveTo(cx, 0);
    ctx.lineTo(cx, height);
    ctx.stroke();
  } else {
    const step = (Math.PI * 2) / symmetry;
    for (let i = 0; i < symmetry; i++) {
      const angle = step * i - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx + Math.cos(angle) * maxR, cy + Math.sin(angle) * maxR);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(cx, cy, 4, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(34, 211, 238, 0.35)';
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Renders either the subtle default wireframe or the full holographic 3D Cyber Skeleton
 * plus the pulsing mode-coded reticle ring around the active fingertip.
 */
export function renderHandOverlay(
  ctx: CanvasRenderingContext2D,
  landmarks: NormalizedLandmark[],
  cursor: Point2D | null,
  palmCenter: Point2D | null,
  mode: GestureMode,
  clearProgress: number,
  color: PaletteColor,
  brushSize: number,
  depthScale: number,
  cyberSkeleton: boolean,
  backgroundMode: 'camera' | 'studio',
  nowMs: number,
  videoW: number,
  videoH: number,
  vw: number,
  vh: number
): void {
  const modeAccent =
    mode === 'erase'
      ? '#FB7185'
      : mode === 'hover'
        ? '#F8FAFC'
        : mode === 'clear_hold' || mode === 'undo'
          ? '#FBBF24'
          : color.hex;

  // Map all 21 landmarks once for this frame
  const pts = landmarks.map((lm) => ({
    ...mapLandmarkToViewport(lm, videoW, videoH, vw, vh),
    z: lm.z,
  }));

  if (cyberSkeleton) {
    ctx.save();
    ctx.lineCap = 'round';

    // Outer holographic glow pass
    ctx.strokeStyle =
      mode === 'erase'
        ? 'rgba(251, 113, 133, 0.38)'
        : mode === 'hover'
          ? 'rgba(248, 250, 252, 0.25)'
          : 'rgba(34, 211, 238, 0.42)';
    ctx.shadowColor = modeAccent;
    ctx.shadowBlur = 14;
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
      const a = pts[aIdx];
      const b = pts[bIdx];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();

    // Crisp inner bone core
    ctx.shadowBlur = 0;
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
    ctx.lineWidth = 1.05;
    ctx.stroke();

    // 21 Depth-sized holographic joint nodes
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i]!;
      const isTip = i === 4 || i === 8 || i === 12 || i === 16 || i === 20;
      const zScale = Math.max(0.65, Math.min(1.65, 1 - p.z * 2.4));
      const nodeRadius = (isTip ? 3.8 : 2.3) * zScale;

      ctx.beginPath();
      ctx.arc(p.x, p.y, nodeRadius, 0, Math.PI * 2);
      ctx.fillStyle = i === 8 ? modeAccent : isTip ? '#F8FAFC' : 'rgba(34, 211, 238, 0.85)';
      ctx.shadowColor = i === 8 ? modeAccent : '#22D3EE';
      ctx.shadowBlur = isTip ? 10 : 4;
      ctx.fill();
    }

    ctx.restore();
  } else {
    // Minimal subtle wireframe when Cyber Skeleton is off
    const alpha = backgroundMode === 'studio' ? 0.12 : 0.18;
    ctx.save();
    ctx.strokeStyle = `rgba(244, 244, 245, ${alpha})`;
    ctx.lineWidth = 1.15;
    ctx.beginPath();
    for (const [aIdx, bIdx] of HAND_CONNECTIONS) {
      const a = pts[aIdx];
      const b = pts[bIdx];
      if (!a || !b) continue;
      ctx.moveTo(a.x, a.y);
      ctx.lineTo(b.x, b.y);
    }
    ctx.stroke();
    ctx.restore();
  }

  // Floating radial hold-to-clear progress ring directly around the palm
  if (mode === 'clear_hold' && palmCenter) {
    const radius = 44;
    ctx.save();
    ctx.beginPath();
    ctx.arc(palmCenter.x, palmCenter.y, radius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(9, 9, 11, 0.45)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(251, 191, 36, 0.24)';
    ctx.lineWidth = 4;
    ctx.stroke();

    if (clearProgress > 0) {
      ctx.beginPath();
      ctx.arc(
        palmCenter.x,
        palmCenter.y,
        radius,
        -Math.PI / 2,
        -Math.PI / 2 + Math.PI * 2 * clearProgress
      );
      ctx.strokeStyle = '#FBBF24';
      ctx.lineWidth = 4;
      ctx.lineCap = 'round';
      ctx.shadowColor = 'rgba(251, 191, 36, 0.8)';
      ctx.shadowBlur = 14;
      ctx.stroke();
    }

    ctx.shadowBlur = 0;
    ctx.fillStyle = '#FDE68A';
    ctx.font = '500 10px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('CLEAR', palmCenter.x, palmCenter.y);
    ctx.restore();
    return;
  }

  if (!cursor) return;

  // Pulsing spatial reticle ring around the active cursor fingertip
  const pulse = 0.5 + 0.5 * Math.sin(nowMs * 0.0085);
  ctx.save();

  if (mode === 'draw') {
    const coreR = Math.max(4.5, (brushSize * depthScale) / 2 + 1.5);
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, coreR, 0, Math.PI * 2);
    ctx.fillStyle = color.hex;
    ctx.shadowColor = color.glow;
    ctx.shadowBlur = 16;
    ctx.fill();

    // Pulsing outer reticle ring
    ctx.shadowBlur = 0;
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, coreR + 6 + pulse * 4, 0, Math.PI * 2);
    ctx.strokeStyle = color.hex;
    ctx.globalAlpha = 0.55 - pulse * 0.25;
    ctx.lineWidth = 1.4;
    ctx.stroke();
  } else if (mode === 'hover') {
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, 10 + pulse * 2.5, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.82)';
    ctx.lineWidth = 1.4;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, 2.5, 0, Math.PI * 2);
    ctx.fillStyle = '#F8FAFC';
    ctx.fill();
  } else if (mode === 'erase') {
    const eraseR = Math.max(22, brushSize * depthScale * 3);
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, eraseR, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(251, 113, 133, 0.09)';
    ctx.fill();
    ctx.setLineDash([5, 4]);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.88)';
    ctx.lineWidth = 1.7;
    ctx.stroke();

    ctx.setLineDash([]);
    ctx.beginPath();
    ctx.arc(cursor.x, cursor.y, eraseR + 4 + pulse * 3, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(251, 113, 133, 0.28)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  ctx.restore();
}
