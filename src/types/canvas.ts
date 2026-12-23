export type GestureMode = 'draw' | 'hover' | 'erase' | 'clear_hold' | 'undo' | 'none';

export type BackgroundMode = 'camera' | 'studio';

export type SymmetryMode = 1 | 2 | 4 | 8;

export type TrackingStatus =
  | 'initializing'
  | 'requesting_camera'
  | 'loading_model'
  | 'ready'
  | 'error'
  | 'studio_fallback';

export interface PaletteColor {
  id: string;
  name: string;
  hex: string;
  glow: string;
}

export const COLOR_PALETTE: PaletteColor[] = [
  { id: 'white', name: 'Crisp White', hex: '#F8FAFC', glow: 'rgba(248, 250, 252, 0.75)' },
  { id: 'cyan', name: 'Neon Cyan', hex: '#22D3EE', glow: 'rgba(34, 211, 238, 0.82)' },
  { id: 'lime', name: 'Electric Lime', hex: '#A3E635', glow: 'rgba(163, 230, 53, 0.82)' },
  { id: 'amber', name: 'Warm Amber', hex: '#FBBF24', glow: 'rgba(251, 191, 36, 0.82)' },
  { id: 'coral', name: 'Coral Pink', hex: '#FB7185', glow: 'rgba(251, 113, 133, 0.82)' },
];

export interface Point2D {
  x: number;
  y: number;
}

export interface StrokePoint {
  x: number;
  y: number;
  width: number;
  t: number;
}

export type StrokeShape =
  | { kind: 'freehand' }
  | { kind: 'line'; x1: number; y1: number; x2: number; y2: number; width: number }
  | { kind: 'circle'; cx: number; cy: number; r: number; width: number }
  | { kind: 'rect'; x: number; y: number; w: number; h: number; width: number };

export interface VectorStroke {
  id: string;
  points: StrokePoint[];
  color: string;
  glow: string;
  baseWidth: number;
  glowEnabled: boolean;
  mode: 'draw' | 'erase';
  symmetry: SymmetryMode;
  shape: StrokeShape;
  timestamp: number;
}

export interface LaserStroke {
  id: string;
  points: StrokePoint[];
  color: string;
  glow: string;
  baseWidth: number;
  symmetry: SymmetryMode;
  createdAt: number;
  lastUpdatedAt: number;
}

export interface CanvasSettings {
  color: PaletteColor;
  brushSize: number;
  glowEnabled: boolean;
  backgroundMode: BackgroundMode;
  laserMode: boolean;
  symmetry: SymmetryMode;
  magicInk: boolean;
  depthBrush: boolean;
  cyberSkeleton: boolean;
}

export interface TrackingTelemetry {
  fps: number;
  handDetected: boolean;
  gesture: GestureMode;
  clearProgress: number; // 0..1 while holding open palm
  depthScale: number; // live 3D Z/palm scale multiplier
  canUndo: boolean;
  canRedo: boolean;
  strokeCount: number;
}

export interface ToastItem {
  id: number;
  text: string;
  tone?: 'default' | 'cyan' | 'amber' | 'rose' | 'lime';
}
