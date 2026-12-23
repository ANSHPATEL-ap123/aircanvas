import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { Point2D } from '../types/canvas';

/**
 * Low-pass filter helper used internally by the One-Euro Filter.
 */
class LowPassFilter {
  private y: number | null = null;
  private s: number | null = null;

  filter(value: number, alpha: number): number {
    if (this.y === null || this.s === null) {
      this.s = value;
      this.y = value;
      return value;
    }
    this.s = alpha * value + (1 - alpha) * this.s;
    this.y = value;
    return this.s;
  }

  lastRaw(): number | null {
    return this.y;
  }

  hasValue(): boolean {
    return this.s !== null;
  }

  reset(): void {
    this.y = null;
    this.s = null;
  }
}

function smoothingFactor(te: number, cutoff: number): number {
  const r = 2 * Math.PI * cutoff * te;
  return r / (r + 1);
}

/**
 * One-Euro Filter (Casiez et al., CHI 2012) for 1D signals.
 * Heavy smoothing when moving slowly -> crisp curves with zero jitter.
 * High cutoff when moving fast -> ultra-low latency responsiveness.
 */
class OneEuroFilter1D {
  private readonly minCutoff: number;
  private readonly beta: number;
  private readonly dCutoff: number;
  private readonly xFilter = new LowPassFilter();
  private readonly dxFilter = new LowPassFilter();

  constructor(minCutoff = 1.15, beta = 0.028, dCutoff = 1.0) {
    this.minCutoff = minCutoff;
    this.beta = beta;
    this.dCutoff = dCutoff;
  }

  filter(value: number, dtSeconds: number): number {
    const dt = Math.min(0.1, Math.max(1 / 144, dtSeconds));
    const dx = this.xFilter.hasValue()
      ? (value - (this.xFilter.lastRaw() ?? value)) / dt
      : 0;
    const edx = this.dxFilter.filter(dx, smoothingFactor(dt, this.dCutoff));
    const cutoff = this.minCutoff + this.beta * Math.abs(edx);
    return this.xFilter.filter(value, smoothingFactor(dt, cutoff));
  }

  reset(): void {
    this.xFilter.reset();
    this.dxFilter.reset();
  }
}

/**
 * 2D One-Euro Filter with timestamp tracking & smoothed velocity output.
 */
export class OneEuroFilter2D {
  private readonly xFilter: OneEuroFilter1D;
  private readonly yFilter: OneEuroFilter1D;
  private lastTimestampMs: number | null = null;
  private lastPoint: Point2D | null = null;
  private smoothedSpeed = 0;

  constructor(minCutoff = 1.15, beta = 0.028, dCutoff = 1.0) {
    this.xFilter = new OneEuroFilter1D(minCutoff, beta, dCutoff);
    this.yFilter = new OneEuroFilter1D(minCutoff, beta, dCutoff);
  }

  filter(raw: Point2D, timestampMs: number): { point: Point2D; speedPxPerSec: number } {
    const dtSeconds =
      this.lastTimestampMs === null
        ? 1 / 60
        : Math.min(0.1, Math.max(1 / 144, (timestampMs - this.lastTimestampMs) / 1000));

    const fx = this.xFilter.filter(raw.x, dtSeconds);
    const fy = this.yFilter.filter(raw.y, dtSeconds);
    const point: Point2D = { x: fx, y: fy };

    let instantSpeed = 0;
    if (this.lastPoint) {
      instantSpeed = Math.hypot(fx - this.lastPoint.x, fy - this.lastPoint.y) / dtSeconds;
    }

    // Smooth speed slightly so dynamic brush width flows organically
    this.smoothedSpeed = this.smoothedSpeed * 0.68 + instantSpeed * 0.32;

    this.lastTimestampMs = timestampMs;
    this.lastPoint = point;

    return { point, speedPxPerSec: this.smoothedSpeed };
  }

  reset(): void {
    this.xFilter.reset();
    this.yFilter.reset();
    this.lastTimestampMs = null;
    this.lastPoint = null;
    this.smoothedSpeed = 0;
  }
}

/**
 * Pressure-simulated dynamic stroke width based on movement velocity.
 * - Slow, deliberate strokes -> thicker ink (up to ~1.48x baseWidth)
 * - Fast flicks -> crisp tapered line (down to ~0.38x baseWidth)
 */
export function computeDynamicWidth(
  baseWidth: number,
  speedPxPerSec: number,
  depthScale = 1
): number {
  const normalizedSpeed = Math.min(1, Math.max(0, (speedPxPerSec - 60) / 1150));
  // Ease-out taper curve feels like a real calligraphy brush
  const eased = 1 - Math.pow(1 - normalizedSpeed, 1.8);
  const velocityFactor = 1.48 - eased * 1.1;
  const clamped = Math.max(1.25, baseWidth * velocityFactor * depthScale);
  return Number(clamped.toFixed(2));
}

/**
 * Computes a smooth 3D hand-depth scale multiplier from MediaPipe palm scale
 * (distance between wrist landmark[0] and middle MCP landmark[9]) + subtle Z tip depth.
 * Moving your hand closer to the webcam scales brush size UP; farther scales DOWN.
 */
export class DepthScaleEstimator {
  private current = 1;

  update(landmarks: NormalizedLandmark[]): number {
    const wrist = landmarks[0];
    const middleMcp = landmarks[9];
    const indexTip = landmarks[8];
    if (!wrist || !middleMcp) return this.current;

    const palmScale = Math.hypot(wrist.x - middleMcp.x, wrist.y - middleMcp.y);
    // Neutral comfortable webcam distance typically yields palmScale ~ 0.16
    const scaleRatio = palmScale / 0.16;

    // Subtle tip z-offset boost when pointing straight toward the lens
    const zBoost = indexTip ? Math.max(-0.22, Math.min(0.28, -indexTip.z * 1.6)) : 0;

    const rawScale = Math.max(0.42, Math.min(2.2, scaleRatio + zBoost));
    // Smooth gently so brush width doesn't pulse wildly on micro Z noise
    this.current = this.current * 0.84 + rawScale * 0.16;
    return this.current;
  }

  get value(): number {
    return this.current;
  }

  reset(): void {
    this.current = 1;
  }
}

/**
 * Maps normalized MediaPipe landmark coords (0..1) into mirrored viewport pixel coords
 * accounting for `object-fit: cover` cropping of the webcam feed so the cursor aligns
 * 1:1 with the physical fingertip position.
 */
export function mapLandmarkToViewport(
  landmark: Point2D,
  videoWidth: number,
  videoHeight: number,
  viewportWidth: number,
  viewportHeight: number
): Point2D {
  if (!videoWidth || !videoHeight || !viewportWidth || !viewportHeight) {
    return {
      x: (1 - landmark.x) * viewportWidth,
      y: landmark.y * viewportHeight,
    };
  }

  const videoAspect = videoWidth / videoHeight;
  const viewAspect = viewportWidth / viewportHeight;

  let renderW = viewportWidth;
  let renderH = viewportHeight;
  let offsetX = 0;
  let offsetY = 0;

  if (videoAspect > viewAspect) {
    renderH = viewportHeight;
    renderW = viewportHeight * videoAspect;
    offsetX = (renderW - viewportWidth) / 2;
  } else {
    renderW = viewportWidth;
    renderH = viewportWidth / videoAspect;
    offsetY = (renderH - viewportHeight) / 2;
  }

  return {
    x: (1 - landmark.x) * renderW - offsetX,
    y: landmark.y * renderH - offsetY,
  };
}
