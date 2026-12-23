export type StudioMode = 'draw' | 'scan' | 'hybrid';

export type DetectorStatus = 'idle' | 'loading' | 'ready' | 'error';

export type DetectionIntervalMs = 200 | 320 | 500;

export type GlowIntensity = 'low' | 'high' | 'max';

export interface RawDetection {
  label: string;
  score: number; // 0..1
  /** Bounding box mapped 1:1 into mirrored viewport CSS pixels */
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface SmoothDetection {
  key: string;
  trackId: number;
  label: string;
  color: string;
  score: number;
  x: number;
  y: number;
  w: number;
  h: number;
  targetX: number;
  targetY: number;
  targetW: number;
  targetH: number;
  lastSeenMs: number;
  alpha: number; // 0..1 smooth fade in/out
  inspected: boolean;
}

export interface SpottedObjectEntry {
  label: string;
  color: string;
  count: number;
  maxScore: number; // 0..1
  lastSeenAt: number;
}

export interface ActiveObjectBadge {
  label: string;
  color: string;
}
