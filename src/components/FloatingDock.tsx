import { useMemo } from 'react';
import {
  Sparkles,
  Camera,
  Square,
  Trash2,
  Aperture,
  Undo2,
  Redo2,
  Zap,
  Shapes,
  Move3d,
  Hand,
  Hexagon,
  PenTool,
  Scan,
  Layers,
} from 'lucide-react';
import {
  COLOR_PALETTE,
  type CanvasSettings,
  type PaletteColor,
  type Point2D,
  type SymmetryMode,
} from '../types/canvas';
import type { StudioMode } from '../types/vision';

interface FloatingDockProps {
  studioMode: StudioMode;
  onStudioModeChange: (mode: StudioMode) => void;
  settings: CanvasSettings;
  onColorChange: (color: PaletteColor) => void;
  onBrushSizeChange: (size: number) => void;
  onToggleGlow: () => void;
  onToggleLaser: () => void;
  onCycleSymmetry: () => void;
  onToggleMagicInk: () => void;
  onToggleDepthBrush: () => void;
  onToggleCyberSkeleton: () => void;
  onToggleBackground: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onClear: () => void;
  onSnapFrame: () => void;
  canUndo: boolean;
  canRedo: boolean;
  cameraAvailable: boolean;
  depthScale: number;
  tiltSource: Point2D;
}

const SYMMETRY_LABEL: Record<SymmetryMode, string> = {
  1: '1×',
  2: '2×',
  4: '4×',
  8: '8×',
};

export function FloatingDock({
  studioMode,
  onStudioModeChange,
  settings,
  onColorChange,
  onBrushSizeChange,
  onToggleGlow,
  onToggleLaser,
  onCycleSymmetry,
  onToggleMagicInk,
  onToggleDepthBrush,
  onToggleCyberSkeleton,
  onToggleBackground,
  onUndo,
  onRedo,
  onClear,
  onSnapFrame,
  canUndo,
  canRedo,
  cameraAvailable,
  depthScale,
  tiltSource,
}: FloatingDockProps) {
  const dockTransform = useMemo(() => {
    const rotateY = Math.max(-7, Math.min(7, tiltSource.x * 6.5));
    const rotateX = Math.max(-6, Math.min(6, -tiltSource.y * 5));
    return `perspective(950px) rotateX(${rotateX.toFixed(2)}deg) rotateY(${rotateY.toFixed(2)}deg)`;
  }, [tiltSource.x, tiltSource.y]);

  const effectivePreviewSize = Math.max(
    4,
    Math.min(18, settings.brushSize * (settings.depthBrush ? depthScale : 1))
  );

  const glowTint = studioMode === 'scan' ? 'rgba(34, 211, 238, 0.4)' : settings.color.glow;

  return (
    <div className="fixed bottom-4 left-1/2 z-30 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-col items-center gap-2">
      {/* Compact Mobile Mode Switcher (desktop shows centered top pill) */}
      <div className="flex items-center gap-0.5 rounded-full border border-white/12 bg-zinc-950/75 p-0.5 shadow-lg backdrop-blur-xl md:hidden">
        {(
          [
            { id: 'draw', label: 'DRAW', icon: PenTool },
            { id: 'scan', label: 'SCAN', icon: Scan },
            { id: 'hybrid', label: 'HYBRID', icon: Layers },
          ] as const
        ).map((item) => {
          const Icon = item.icon;
          const active = studioMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onStudioModeChange(item.id)}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-numeric text-[9px] font-medium tracking-wider transition-all ${
                active
                  ? item.id === 'hybrid'
                    ? 'bg-cyan-400/20 text-cyan-200 ring-1 ring-cyan-400/45'
                    : 'bg-white/15 text-white'
                  : 'text-zinc-400'
              }`}
            >
              <Icon className="h-3 w-3" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {/* 3D Tilt Spatial Floating Dock */}
      <div
        className="transition-transform duration-150 ease-out will-change-transform"
        style={{ transform: dockTransform }}
      >
        <div
          className="flex items-center gap-1.5 overflow-x-auto rounded-2xl border border-white/12 bg-zinc-950/70 px-3 py-2 backdrop-blur-xl sm:gap-2.5 sm:px-3.5"
          style={{
            boxShadow: `0 18px 50px rgba(0,0,0,0.72), 0 0 28px -10px ${glowTint}`,
          }}
        >
          {/* Color Palette */}
          <div className="flex shrink-0 items-center gap-1.5" role="group" aria-label="Brush color">
            {COLOR_PALETTE.map((swatch) => {
              const isSelected = settings.color.id === swatch.id;
              return (
                <button
                  key={swatch.id}
                  type="button"
                  onClick={() => onColorChange(swatch)}
                  title={swatch.name}
                  aria-label={swatch.name}
                  aria-pressed={isSelected}
                  className={`relative h-5.5 w-5.5 rounded-full transition-transform hover:scale-110 ${
                    isSelected ? 'ring-2 ring-white/85 ring-offset-2 ring-offset-zinc-950' : ''
                  }`}
                  style={{
                    backgroundColor: swatch.hex,
                    boxShadow: isSelected && settings.glowEnabled ? `0 0 12px ${swatch.glow}` : 'none',
                  }}
                />
              );
            })}
          </div>

          <span className="h-5 w-px shrink-0 bg-white/10" />

          {/* Brush Size Slider + Live Depth-Aware Dot */}
          <div
            className="flex shrink-0 items-center gap-1.5"
            title={`Brush size: ${settings.brushSize}px${settings.depthBrush ? ` (×${depthScale.toFixed(2)} depth)` : ''}`}
          >
            <div className="flex h-5 w-5 items-center justify-center">
              <span
                className="rounded-full transition-all duration-75"
                style={{
                  width: effectivePreviewSize,
                  height: effectivePreviewSize,
                  backgroundColor: settings.color.hex,
                  boxShadow: settings.glowEnabled || settings.laserMode ? `0 0 9px ${settings.color.glow}` : 'none',
                }}
              />
            </div>
            <input
              type="range"
              min={2}
              max={24}
              step={1}
              value={settings.brushSize}
              onChange={(e) => onBrushSizeChange(Number(e.target.value))}
              aria-label="Brush size"
              className="dock-slider"
            />
          </div>

          <span className="h-5 w-px shrink-0 bg-white/10" />

          {/* Creative Modes */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onToggleLaser}
              title="Laser Pointer / Neon Fade Trail (L)"
              aria-label="Toggle laser mode"
              aria-pressed={settings.laserMode}
              className={`flex h-8 items-center gap-1 rounded-xl border px-2 text-[10px] font-medium transition-all ${
                settings.laserMode
                  ? 'border-rose-400/50 bg-rose-400/18 text-rose-200 shadow-[0_0_12px_rgba(251,113,133,0.3)]'
                  : 'border-transparent text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <Zap className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Laser</span>
            </button>

            <button
              type="button"
              onClick={onCycleSymmetry}
              title={`Radial Symmetry (${SYMMETRY_LABEL[settings.symmetry]}) — click or press S`}
              aria-label="Cycle radial symmetry mode"
              className={`flex h-8 items-center gap-1 rounded-xl border px-2 font-numeric text-[10px] font-medium transition-all ${
                settings.symmetry > 1
                  ? 'border-cyan-400/50 bg-cyan-400/16 text-cyan-200 shadow-[0_0_12px_rgba(34,211,238,0.25)]'
                  : 'border-transparent text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <Hexagon className="h-3.5 w-3.5" />
              <span>{SYMMETRY_LABEL[settings.symmetry]}</span>
            </button>

            <button
              type="button"
              onClick={onToggleMagicInk}
              title={settings.magicInk ? 'Magic Ink Shape-Snap: On' : 'Magic Ink Shape-Snap: Off'}
              aria-label="Toggle auto shape snap"
              aria-pressed={settings.magicInk}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-all ${
                settings.magicInk
                  ? 'border-lime-400/45 bg-lime-400/15 text-lime-200'
                  : 'border-transparent text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <Shapes className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleDepthBrush}
              title={settings.depthBrush ? '3D Hand-Depth Brush Size: On' : '3D Hand-Depth Brush Size: Off'}
              aria-label="Toggle 3D depth brush size"
              aria-pressed={settings.depthBrush}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-all ${
                settings.depthBrush
                  ? 'border-amber-400/45 bg-amber-400/15 text-amber-200'
                  : 'border-transparent text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <Move3d className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleCyberSkeleton}
              title={settings.cyberSkeleton ? 'Cyber Skeleton Overlay: On' : 'Cyber Skeleton Overlay: Off'}
              aria-label="Toggle cyber hand skeleton overlay"
              aria-pressed={settings.cyberSkeleton}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-all ${
                settings.cyberSkeleton
                  ? 'border-cyan-400/45 bg-cyan-400/15 text-cyan-200'
                  : 'border-transparent text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <Hand className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleGlow}
              title={settings.glowEnabled ? 'Glow effect: On' : 'Glow effect: Off'}
              aria-label="Toggle glow effect"
              aria-pressed={settings.glowEnabled}
              className={`flex h-8 w-8 items-center justify-center rounded-xl border transition-all ${
                settings.glowEnabled
                  ? 'border-white/20 bg-white/12 text-zinc-100'
                  : 'border-transparent text-zinc-400 hover:bg-white/10 hover:text-zinc-100'
              }`}
            >
              <Sparkles className="h-3.5 w-3.5" />
            </button>
          </div>

          <span className="h-5 w-px shrink-0 bg-white/10" />

          {/* History + Background + Clear + Snap Frame */}
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={onUndo}
              disabled={!canUndo}
              title="Undo (Ctrl+Z or Thumbs-Down)"
              aria-label="Undo"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onRedo}
              disabled={!canRedo}
              title="Redo (Ctrl+Y / Ctrl+Shift+Z)"
              aria-label="Redo"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-300 transition-colors hover:bg-white/10 hover:text-white disabled:cursor-not-allowed disabled:opacity-30"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>

            <button
              type="button"
              onClick={onToggleBackground}
              disabled={!cameraAvailable}
              title={
                !cameraAvailable
                  ? 'Camera unavailable — Studio Canvas active'
                  : settings.backgroundMode === 'camera'
                    ? 'Switch to Pure Dark Void (#09090B)'
                    : 'Switch to Mirrored Camera'
              }
              aria-label="Toggle canvas background"
              className={`flex h-8 items-center gap-1 rounded-xl border px-2 text-[10px] font-medium transition-all disabled:cursor-not-allowed disabled:opacity-40 ${
                settings.backgroundMode === 'studio'
                  ? 'border-white/20 bg-white/12 text-zinc-100'
                  : 'border-transparent text-zinc-300 hover:bg-white/10 hover:text-white'
              }`}
            >
              {settings.backgroundMode === 'camera' ? (
                <Camera className="h-3.5 w-3.5" />
              ) : (
                <Square className="h-3.5 w-3.5 fill-[#09090B] text-zinc-200" />
              )}
            </button>

            <button
              type="button"
              onClick={onClear}
              title="Clear canvas (or hold Open Palm 1s)"
              aria-label="Clear canvas"
              className="flex h-8 w-8 items-center justify-center rounded-xl text-zinc-400 transition-colors hover:bg-rose-500/15 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>

            {/* Snap Frame: composites video + bounding boxes + air-drawn strokes */}
            <button
              type="button"
              onClick={onSnapFrame}
              title="Snap Frame: download PNG with video, bounding boxes & strokes"
              aria-label="Snap frame as PNG"
              className="flex h-8 items-center gap-1.5 rounded-xl border border-cyan-400/30 bg-cyan-400/14 px-2.5 text-[10px] font-semibold tracking-wide text-cyan-100 transition-all hover:bg-cyan-400/24"
            >
              <Aperture className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Snap</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
