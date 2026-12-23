import type { NormalizedLandmark } from '@mediapipe/tasks-vision';
import type { GestureMode, Point2D } from '../types/canvas';

export const CLEAR_HOLD_DURATION_MS = 1000;
const CLEAR_COOLDOWN_MS = 1200;
const UNDO_COOLDOWN_MS = 950;

function dist(a: NormalizedLandmark, b: NormalizedLandmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/**
 * Rotation-invariant finger extension check comparing wrist->tip vs wrist->PIP/MCP.
 */
function isFingerExtended(
  landmarks: NormalizedLandmark[],
  tipIdx: number,
  pipIdx: number,
  mcpIdx: number
): boolean {
  const wrist = landmarks[0];
  const tip = landmarks[tipIdx];
  const pip = landmarks[pipIdx];
  const mcp = landmarks[mcpIdx];
  if (!wrist || !tip || !pip || !mcp) return false;

  const wristToTip = dist(wrist, tip);
  const wristToPip = dist(wrist, pip);
  const wristToMcp = dist(wrist, mcp);

  return wristToTip > wristToPip * 1.12 && wristToTip > wristToMcp * 1.24;
}

/**
 * Checks if thumb is extended away from the palm (index/pinky MCP).
 */
function isThumbExtended(landmarks: NormalizedLandmark[]): boolean {
  const thumbTip = landmarks[4];
  const thumbIp = landmarks[3];
  const indexMcp = landmarks[5];
  const pinkyMcp = landmarks[17];
  const wrist = landmarks[0];
  const middleMcp = landmarks[9];
  if (!thumbTip || !thumbIp || !indexMcp || !pinkyMcp || !wrist || !middleMcp) return false;

  const palmSize = Math.max(0.05, dist(wrist, middleMcp));
  const tipToIndexMcp = dist(thumbTip, indexMcp) / palmSize;
  const tipToPinkyMcp = dist(thumbTip, pinkyMcp) / palmSize;
  const ipToPinkyMcp = dist(thumbIp, pinkyMcp) / palmSize;

  return tipToIndexMcp > 0.5 && tipToPinkyMcp > ipToPinkyMcp * 1.07;
}

/**
 * Thumbs-Down gesture detection (Undo):
 * - Thumb clearly pointing downward relative to its MCP joint
 * - All 4 fingers cleanly curled
 */
function isThumbsDown(
  landmarks: NormalizedLandmark[],
  palmSize: number,
  indexUp: boolean,
  middleUp: boolean,
  ringUp: boolean,
  pinkyUp: boolean,
  thumbUp: boolean
): boolean {
  if (!thumbUp || indexUp || middleUp || ringUp || pinkyUp) return false;
  const thumbTip = landmarks[4];
  const thumbMcp = landmarks[2];
  const wrist = landmarks[0];
  if (!thumbTip || !thumbMcp || !wrist) return false;

  // Normalized screen Y increases downward
  const downwardDelta = thumbTip.y - thumbMcp.y;
  const tipBelowWrist = thumbTip.y > wrist.y + palmSize * 0.1;
  return downwardDelta > palmSize * 0.42 && tipBelowWrist;
}

export interface RawGestureResult {
  mode: GestureMode;
  palmCenter: Point2D;
  pinchMidpoint: Point2D;
  palmScale: number;
}

export function classifyRawGesture(
  landmarks: NormalizedLandmark[],
  wasErasing: boolean
): RawGestureResult {
  const wrist = landmarks[0];
  const thumbTip = landmarks[4];
  const indexTip = landmarks[8];
  const middleMcp = landmarks[9];

  const palmCenter: Point2D = middleMcp ? { x: middleMcp.x, y: middleMcp.y } : { x: 0.5, y: 0.5 };
  const pinchMidpoint: Point2D =
    thumbTip && indexTip
      ? { x: (thumbTip.x + indexTip.x) / 2, y: (thumbTip.y + indexTip.y) / 2 }
      : palmCenter;

  if (!wrist || !thumbTip || !indexTip || !middleMcp) {
    return { mode: 'none', palmCenter, pinchMidpoint, palmScale: 0.16 };
  }

  const palmSize = Math.max(0.05, dist(wrist, middleMcp));
  const pinchRatio = dist(thumbTip, indexTip) / palmSize;
  const pinchThreshold = wasErasing ? 0.43 : 0.31;

  const indexUp = isFingerExtended(landmarks, 8, 6, 5);
  const middleUp = isFingerExtended(landmarks, 12, 10, 9);
  const ringUp = isFingerExtended(landmarks, 16, 14, 13);
  const pinkyUp = isFingerExtended(landmarks, 20, 18, 17);
  const thumbUp = isThumbExtended(landmarks);

  // 1. Pinch -> Eraser
  if (pinchRatio < pinchThreshold) {
    return { mode: 'erase', palmCenter, pinchMidpoint, palmScale: palmSize };
  }

  // 2. Thumbs-Down -> Undo
  if (isThumbsDown(landmarks, palmSize, indexUp, middleUp, ringUp, pinkyUp, thumbUp)) {
    return { mode: 'undo', palmCenter, pinchMidpoint, palmScale: palmSize };
  }

  // 3. Open Palm (all 5 fingers extended & spread) -> Clear hold
  if (thumbUp && indexUp && middleUp && ringUp && pinkyUp) {
    const spreadOk =
      dist(landmarks[8], landmarks[12]) / palmSize > 0.21 &&
      dist(landmarks[12], landmarks[16]) / palmSize > 0.17 &&
      dist(landmarks[16], landmarks[20]) / palmSize > 0.17;
    if (spreadOk) {
      return { mode: 'clear_hold', palmCenter, pinchMidpoint, palmScale: palmSize };
    }
  }

  // 4. Peace Sign -> Hover
  if (indexUp && middleUp && !ringUp && !pinkyUp) {
    return { mode: 'hover', palmCenter, pinchMidpoint, palmScale: palmSize };
  }

  // 5. Index Finger Up -> Draw
  if (indexUp && !middleUp && !ringUp && !pinkyUp) {
    return { mode: 'draw', palmCenter, pinchMidpoint, palmScale: palmSize };
  }

  return { mode: 'none', palmCenter, pinchMidpoint, palmScale: palmSize };
}

/**
 * Hysteresis / Anti-Flicker Gesture Lock:
 * Requires 3–4 consecutive steady frames before switching active modes so accidental
 * single-frame hand-tracking glitches never split strokes or trigger random erases.
 */
export class GestureLock {
  private activeMode: GestureMode = 'none';
  private pendingMode: GestureMode = 'none';
  private pendingFrames = 0;
  private clearHoldStartMs: number | null = null;
  private clearCooldownUntilMs = 0;
  private undoCooldownUntilMs = 0;

  update(
    rawMode: GestureMode,
    nowMs: number
  ): {
    mode: GestureMode;
    clearProgress: number;
    triggerClear: boolean;
    triggerUndo: boolean;
  } {
    let triggerClear = false;
    let triggerUndo = false;
    let clearProgress = 0;

    if (rawMode === this.activeMode) {
      this.pendingMode = rawMode;
      this.pendingFrames = 0;
    } else if (rawMode === this.pendingMode) {
      this.pendingFrames += 1;
      const requiredFrames =
        rawMode === 'clear_hold' || rawMode === 'undo' || rawMode === 'none' ? 4 : 3;

      if (this.pendingFrames >= requiredFrames) {
        this.activeMode = rawMode;
        this.pendingFrames = 0;
      }
    } else {
      this.pendingMode = rawMode;
      this.pendingFrames = 1;
    }

    // Handle Open Palm ~1s hold clear
    if (this.activeMode === 'clear_hold') {
      if (nowMs >= this.clearCooldownUntilMs) {
        if (this.clearHoldStartMs === null) {
          this.clearHoldStartMs = nowMs;
        }
        const elapsed = nowMs - this.clearHoldStartMs;
        clearProgress = Math.min(1, elapsed / CLEAR_HOLD_DURATION_MS);
        if (elapsed >= CLEAR_HOLD_DURATION_MS) {
          triggerClear = true;
          this.clearHoldStartMs = null;
          this.clearCooldownUntilMs = nowMs + CLEAR_COOLDOWN_MS;
          clearProgress = 0;
        }
      }
    } else {
      this.clearHoldStartMs = null;
    }

    // Handle Thumbs-Down single-shot undo with cooldown
    if (this.activeMode === 'undo' && nowMs >= this.undoCooldownUntilMs) {
      triggerUndo = true;
      this.undoCooldownUntilMs = nowMs + UNDO_COOLDOWN_MS;
    }

    return {
      mode: this.activeMode,
      clearProgress,
      triggerClear,
      triggerUndo,
    };
  }

  get isErasing(): boolean {
    return this.activeMode === 'erase';
  }

  reset(): void {
    this.activeMode = 'none';
    this.pendingMode = 'none';
    this.pendingFrames = 0;
    this.clearHoldStartMs = null;
  }
}
