import type { Point2D } from '../types/canvas';
import type { RawDetection, SmoothDetection } from '../types/vision';

const STALE_HOLD_MS = 440; // Grace period so dropped single frames never flicker
const FADE_OUT_MS = 340;
const MIN_IOU_MATCH = 0.16;

export const CLASS_NEON_PALETTE = [
  '#00F0FF', // Neon Cyan
  '#39FF14', // Electric Lime
  '#FFB800', // Cyber Amber
  '#FF2A85', // Hot Magenta
  '#A855F7', // Electric Violet
  '#FFFFFF', // Crisp White
] as const;

const KNOWN_CLASS_COLORS: Record<string, string> = {
  person: '#00F0FF',
  'cell phone': '#FF2A85',
  laptop: '#A855F7',
  keyboard: '#A855F7',
  mouse: '#39FF14',
  bottle: '#39FF14',
  cup: '#FFB800',
  book: '#FFB800',
  chair: '#FFFFFF',
  tv: '#00F0FF',
  remote: '#FF2A85',
  scissors: '#FF2A85',
  clock: '#FFB800',
  backpack: '#A855F7',
  headphones: '#00F0FF',
  glasses: '#FFFFFF',
};

/**
 * Deterministically assigns a high-contrast neon accent color per object category
 * so multiple simultaneous objects remain visually distinct across frames.
 */
export function getClassColor(label: string): string {
  const normalized = label.trim().toLowerCase();
  const known = KNOWN_CLASS_COLORS[normalized];
  if (known) return known;

  let hash = 0;
  for (let i = 0; i < normalized.length; i++) {
    hash = (hash * 31 + normalized.charCodeAt(i)) >>> 0;
  }
  return CLASS_NEON_PALETTE[hash % CLASS_NEON_PALETTE.length]!;
}

export function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((c) => c + c)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  const r = (num >> 16) & 255;
  const g = (num >> 8) & 255;
  const b = num & 255;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Computes Intersection-over-Union (IoU) between two axis-aligned bounding boxes.
 */
export function computeIoU(a: Rect, b: Rect): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);

  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;

  const areaA = Math.max(0, a.w * a.h);
  const areaB = Math.max(0, b.w * b.h);
  const unionArea = areaA + areaB - interArea;
  return unionArea > 0 ? interArea / unionArea : 0;
}

/**
 * Lightweight persistent multi-object IoU tracker:
 * - Greedy highest-IoU matching keeps stable Track IDs (`#01`, `#02`, ...) even with overlapping objects
 * - Fallback center-distance matching handles fast-moving objects across frames
 * - ~440ms grace period + smooth fade-out eliminates flicker on single dropped frames
 * - Smooth lerp inside 60fps `requestAnimationFrame`
 */
export class ObjectTracker {
  private tracks: SmoothDetection[] = [];
  private nextTrackId = 1;

  ingest(detections: RawDetection[], nowMs: number): void {
    const matchedDetIndices = new Set<number>();
    const matchedTrackKeys = new Set<string>();

    // Pass 1: Greedy optimal IoU matching for same-label pairs
    interface Candidate {
      trackIdx: number;
      detIdx: number;
      iou: number;
    }
    const candidates: Candidate[] = [];

    for (let tIdx = 0; tIdx < this.tracks.length; tIdx++) {
      const track = this.tracks[tIdx]!;
      const trackRect: Rect = {
        x: track.targetX,
        y: track.targetY,
        w: track.targetW,
        h: track.targetH,
      };
      for (let dIdx = 0; dIdx < detections.length; dIdx++) {
        const det = detections[dIdx]!;
        if (det.label !== track.label) continue;
        const iou = computeIoU(trackRect, det);
        if (iou >= MIN_IOU_MATCH) {
          candidates.push({ trackIdx: tIdx, detIdx: dIdx, iou });
        }
      }
    }

    candidates.sort((a, b) => b.iou - a.iou);

    for (const c of candidates) {
      const track = this.tracks[c.trackIdx]!;
      if (matchedTrackKeys.has(track.key) || matchedDetIndices.has(c.detIdx)) continue;
      const det = detections[c.detIdx]!;

      track.targetX = det.x;
      track.targetY = det.y;
      track.targetW = det.w;
      track.targetH = det.h;
      track.score = track.score * 0.48 + det.score * 0.52;
      track.lastSeenMs = nowMs;

      matchedTrackKeys.add(track.key);
      matchedDetIndices.add(c.detIdx);
    }

    // Pass 2: Distance fallback for unmatched fast-moving objects of the same class
    for (let dIdx = 0; dIdx < detections.length; dIdx++) {
      if (matchedDetIndices.has(dIdx)) continue;
      const det = detections[dIdx]!;
      const dcx = det.x + det.w / 2;
      const dcy = det.y + det.h / 2;

      let bestTrack: SmoothDetection | null = null;
      let bestDist = Infinity;

      for (const track of this.tracks) {
        if (matchedTrackKeys.has(track.key) || track.label !== det.label) continue;
        const tcx = track.targetX + track.targetW / 2;
        const tcy = track.targetY + track.targetH / 2;
        const dist = Math.hypot(dcx - tcx, dcy - tcy);
        const maxJump = Math.max(100, Math.hypot(det.w, det.h) * 0.55);
        if (dist < maxJump && dist < bestDist) {
          bestDist = dist;
          bestTrack = track;
        }
      }

      if (bestTrack) {
        bestTrack.targetX = det.x;
        bestTrack.targetY = det.y;
        bestTrack.targetW = det.w;
        bestTrack.targetH = det.h;
        bestTrack.score = bestTrack.score * 0.45 + det.score * 0.55;
        bestTrack.lastSeenMs = nowMs;
        matchedTrackKeys.add(bestTrack.key);
        matchedDetIndices.add(dIdx);
      }
    }

    // Pass 3: Spawn persistent new tracks for genuinely new detections
    for (let dIdx = 0; dIdx < detections.length; dIdx++) {
      if (matchedDetIndices.has(dIdx)) continue;
      const det = detections[dIdx]!;
      const id = this.nextTrackId++;
      this.tracks.push({
        key: `track-${id}`,
        trackId: id,
        label: det.label,
        color: getClassColor(det.label),
        score: det.score,
        x: det.x,
        y: det.y,
        w: det.w,
        h: det.h,
        targetX: det.x,
        targetY: det.y,
        targetW: det.w,
        targetH: det.h,
        lastSeenMs: nowMs,
        alpha: 0.12,
        inspected: false,
      });
    }
  }

  /**
   * Advances smooth lerp interpolation inside the 60fps rAF loop and flags hovered object.
   */
  step(nowMs: number, inspectPoint: Point2D | null): SmoothDetection[] {
    const alive: SmoothDetection[] = [];
    const lerpFactor = 0.26;

    for (const track of this.tracks) {
      const age = nowMs - track.lastSeenMs;
      if (age > STALE_HOLD_MS + FADE_OUT_MS) continue;

      track.x += (track.targetX - track.x) * lerpFactor;
      track.y += (track.targetY - track.y) * lerpFactor;
      track.w += (track.targetW - track.w) * lerpFactor;
      track.h += (track.targetH - track.h) * lerpFactor;

      if (age <= STALE_HOLD_MS) {
        track.alpha = Math.min(1, track.alpha + 0.18);
      } else {
        track.alpha = Math.max(0, 1 - (age - STALE_HOLD_MS) / FADE_OUT_MS);
      }

      track.inspected = false;
      alive.push(track);
    }

    // Point-to-Inspect hit test: prioritize smallest containing box
    if (inspectPoint) {
      let bestHit: SmoothDetection | null = null;
      let bestArea = Infinity;
      for (const track of alive) {
        if (track.alpha < 0.25) continue;
        const inside =
          inspectPoint.x >= track.x &&
          inspectPoint.x <= track.x + track.w &&
          inspectPoint.y >= track.y &&
          inspectPoint.y <= track.y + track.h;
        if (inside) {
          const area = track.w * track.h;
          if (area < bestArea) {
            bestArea = area;
            bestHit = track;
          }
        }
      }
      if (bestHit) {
        bestHit.inspected = true;
      }
    }

    this.tracks = alive;
    return alive;
  }

  clear(): void {
    this.tracks = [];
    this.nextTrackId = 1;
  }

  get current(): SmoothDetection[] {
    return this.tracks;
  }
}
