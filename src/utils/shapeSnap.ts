import type { StrokePoint, StrokeShape } from '../types/canvas';

interface Bounds {
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  width: number;
  height: number;
}

function getBounds(points: StrokePoint[]): Bounds {
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of points) {
    if (p.x < minX) minX = p.x;
    if (p.x > maxX) maxX = p.x;
    if (p.y < minY) minY = p.y;
    if (p.y > maxY) maxY = p.y;
  }
  return { minX, maxX, minY, maxY, width: maxX - minX, height: maxY - minY };
}

function getPathLength(points: StrokePoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    total += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return total;
}

function avgStrokeWidth(points: StrokePoint[], fallback: number): number {
  if (points.length === 0) return fallback;
  let sum = 0;
  for (const p of points) sum += p.width;
  return Math.max(1.5, Number((sum / points.length).toFixed(2)));
}

function pointToSegmentDist(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / lenSq));
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function rdpSimplify(points: StrokePoint[], epsilon: number): StrokePoint[] {
  if (points.length <= 2) return points;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  let maxDist = 0;
  let maxIdx = 0;

  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const d = pointToSegmentDist(p.x, p.y, first.x, first.y, last.x, last.y);
    if (d > maxDist) {
      maxDist = d;
      maxIdx = i;
    }
  }

  if (maxDist > epsilon) {
    const left = rdpSimplify(points.slice(0, maxIdx + 1), epsilon);
    const right = rdpSimplify(points.slice(maxIdx), epsilon);
    return [...left.slice(0, -1), ...right];
  }

  return [first, last];
}

/**
 * Magic Ink shape recognizer:
 * Detects whether a completed stroke closely approximates a straight line,
 * circle, or rectangle, returning a crisp geometric shape definition or null.
 */
export function recognizeShape(
  points: StrokePoint[],
  baseWidth: number
): StrokeShape | null {
  if (points.length < 6) return null;

  const first = points[0]!;
  const last = points[points.length - 1]!;
  const bounds = getBounds(points);
  const maxDim = Math.max(bounds.width, bounds.height);
  const pathLength = getPathLength(points);
  const endGap = Math.hypot(last.x - first.x, last.y - first.y);
  const width = avgStrokeWidth(points, baseWidth);

  if (pathLength < 42 || maxDim < 28) return null;

  // 1. Straight Line detection
  const straightness = endGap / pathLength;
  if (straightness >= 0.91 && endGap >= 48) {
    let maxDev = 0;
    for (const p of points) {
      const d = pointToSegmentDist(p.x, p.y, first.x, first.y, last.x, last.y);
      if (d > maxDev) maxDev = d;
    }
    if (maxDev <= Math.max(10, endGap * 0.065)) {
      return {
        kind: 'line',
        x1: first.x,
        y1: first.y,
        x2: last.x,
        y2: last.y,
        width,
      };
    }
  }

  // Only test closed shapes if start & end are reasonably close together
  const closureThreshold = Math.max(42, maxDim * 0.36);
  if (endGap > closureThreshold || points.length < 10) return null;

  // 2. Circle detection
  const cx = (bounds.minX + bounds.maxX) / 2;
  const cy = (bounds.minY + bounds.maxY) / 2;
  const aspect =
    bounds.height > 0 ? bounds.width / bounds.height : 0;

  if (aspect >= 0.68 && aspect <= 1.48) {
    const radii = points.map((p) => Math.hypot(p.x - cx, p.y - cy));
    const meanR = radii.reduce((acc, r) => acc + r, 0) / radii.length;
    if (meanR >= 22) {
      const variance =
        radii.reduce((acc, r) => acc + (r - meanR) * (r - meanR), 0) / radii.length;
      const stdDev = Math.sqrt(variance);
      const cv = stdDev / meanR;
      // Ensure the stroke sweeps most of a full circle (pathLength ~ 2*pi*r)
      const circumference = 2 * Math.PI * meanR;
      const sweepRatio = pathLength / circumference;

      if (cv <= 0.17 && sweepRatio >= 0.72 && sweepRatio <= 1.45) {
        return { kind: 'circle', cx, cy, r: meanR, width };
      }
    }
  }

  // 3. Rectangle detection (bounding box edge proximity + simplified vertex count)
  if (bounds.width >= 32 && bounds.height >= 32) {
    const perimeter = 2 * (bounds.width + bounds.height);
    const perimRatio = pathLength / perimeter;

    if (perimRatio >= 0.76 && perimRatio <= 1.42) {
      const edgeTolerance = Math.max(12, maxDim * 0.14);
      let pointsNearEdge = 0;

      for (const p of points) {
        const dLeft = Math.abs(p.x - bounds.minX);
        const dRight = Math.abs(p.x - bounds.maxX);
        const dTop = Math.abs(p.y - bounds.minY);
        const dBottom = Math.abs(p.y - bounds.maxY);
        const minEdge = Math.min(dLeft, dRight, dTop, dBottom);
        if (minEdge <= edgeTolerance) pointsNearEdge += 1;
      }

      const simplified = rdpSimplify(points, Math.max(14, maxDim * 0.08));
      const edgeScore = pointsNearEdge / points.length;

      if (edgeScore >= 0.8 && simplified.length >= 4 && simplified.length <= 7) {
        return {
          kind: 'rect',
          x: bounds.minX,
          y: bounds.minY,
          w: bounds.width,
          h: bounds.height,
          width,
        };
      }
    }
  }

  return null;
}
