import { useState } from 'react';
import { HelpCircle, X, ListFilter } from 'lucide-react';
import type { GestureMode, TrackingStatus, TrackingTelemetry } from '../types/canvas';
import type { ActiveObjectBadge, DetectorStatus, StudioMode } from '../types/vision';

interface StatusPillProps {
  status: TrackingStatus;
  telemetry: TrackingTelemetry;
  depthBrushEnabled: boolean;
  studioMode: StudioMode;
  detectorStatus: DetectorStatus;
  activeObjectCount: number;
  activeObjectBadges: ActiveObjectBadge[];
  spottedCount: number;
  logPanelOpen: boolean;
  onToggleLogPanel: () => void;
}

const GESTURE_LABELS: Record<GestureMode, { label: string; tone: string } | null> = {
  draw: { label: 'DRAW', tone: 'text-cyan-200 border-cyan-400/45 bg-cyan-400/15' },
  hover: { label: 'HOVER', tone: 'text-zinc-100 border-white/20 bg-white/12' },
  erase: { label: 'ERASE', tone: 'text-rose-200 border-rose-400/45 bg-rose-400/15' },
  clear_hold: { label: 'HOLD CLEAR', tone: 'text-amber-200 border-amber-400/45 bg-amber-400/15' },
  undo: { label: 'UNDO', tone: 'text-amber-200 border-amber-400/45 bg-amber-400/15' },
  none: null,
};

export function StatusPill({
  status,
  telemetry,
  depthBrushEnabled,
  studioMode,
  detectorStatus,
  activeObjectCount,
  activeObjectBadges,
  spottedCount,
  logPanelOpen,
  onToggleLogPanel,
}: StatusPillProps) {
  const [showGuide, setShowGuide] = useState(false);

  const isStudioFallback = status === 'studio_fallback';
  const isReady = status === 'ready';
  const visionActive = studioMode === 'scan' || studioMode === 'hybrid';
  const handActive = studioMode === 'draw' || studioMode === 'hybrid';

  const dotClass = isStudioFallback
    ? 'bg-zinc-400'
    : !isReady
      ? 'bg-amber-400 animate-pulse'
      : visionActive
        ? detectorStatus === 'ready'
          ? 'bg-[#00F0FF] shadow-[0_0_10px_rgba(0,240,255,0.95)] animate-pulse'
          : detectorStatus === 'loading'
            ? 'bg-[#00F0FF] animate-pulse'
            : 'bg-amber-400'
        : telemetry.handDetected
          ? 'bg-[#39FF14] shadow-[0_0_10px_rgba(57,255,20,0.9)]'
          : 'bg-zinc-500 animate-pulse';

  const statusText = isStudioFallback
    ? 'Mouse Studio'
    : status === 'requesting_camera'
      ? 'Requesting camera…'
      : status === 'loading_model'
        ? 'Loading hand model…'
        : status === 'initializing'
          ? 'Starting…'
          : studioMode === 'scan'
            ? detectorStatus === 'loading'
              ? 'Loading vision…'
              : detectorStatus === 'error'
                ? 'Vision error'
                : 'SCANNING'
            : telemetry.handDetected
              ? 'Hand Detected'
              : 'Waiting...';

  const gestureBadge =
    isReady && handActive && telemetry.handDetected ? GESTURE_LABELS[telemetry.gesture] : null;

  const lockLabel =
    activeObjectCount === 1 ? '1 OBJECT LOCKED' : `${activeObjectCount} OBJECTS LOCKED`;

  return (
    <>
      {/* Top-Left Status, FPS & Multi-Object Lock Counter */}
      <div className="pointer-events-none fixed left-4 top-4 z-30 flex flex-wrap items-center gap-2">
        <div
          className={`flex items-center gap-2.5 rounded-full border bg-zinc-950/85 px-3 py-1.5 shadow-lg backdrop-blur-md transition-all ${
            visionActive && detectorStatus === 'ready'
              ? 'border-[#00F0FF]/45 shadow-[0_0_18px_-6px_rgba(0,240,255,0.65)]'
              : 'border-white/12'
          }`}
        >
          <div className="flex items-center gap-1.5">
            <span className={`h-2 w-2 rounded-full transition-colors ${dotClass}`} />
            <span className="text-[11px] font-semibold tracking-tight text-white">
              {statusText}
            </span>
          </div>

          {/* Live Multi-Object Locked Badge + Category Color Dots */}
          {visionActive && detectorStatus === 'ready' && (
            <>
              <span className="h-3 w-px bg-white/15" />
              <div className="flex items-center gap-1.5">
                {activeObjectBadges.length > 0 && (
                  <div className="flex items-center gap-1" aria-hidden="true">
                    {activeObjectBadges.slice(0, 6).map((b) => (
                      <span
                        key={b.label}
                        className="h-2 w-2 rounded-full"
                        style={{
                          backgroundColor: b.color,
                          boxShadow: `0 0 8px ${b.color}`,
                        }}
                      />
                    ))}
                  </div>
                )}
                <span className="font-numeric text-[10px] font-semibold tracking-wider text-[#00F0FF]">
                  {activeObjectCount > 0 ? lockLabel : '0 LOCKED'}
                </span>
              </div>
            </>
          )}

          <span className="h-3 w-px bg-white/15" />

          <span className="font-numeric text-[10px] font-medium text-zinc-300">
            {telemetry.fps > 0 ? `${telemetry.fps} FPS` : '-- FPS'}
          </span>

          {isReady && handActive && telemetry.handDetected && depthBrushEnabled && (
            <>
              <span className="h-3 w-px bg-white/15" />
              <span className="font-numeric text-[10px] font-medium text-amber-300">
                Z×{telemetry.depthScale.toFixed(1)}
              </span>
            </>
          )}
        </div>

        {gestureBadge && (
          <div
            className={`rounded-full border px-2.5 py-1 font-numeric text-[10px] font-semibold tracking-wider backdrop-blur-md transition-all ${gestureBadge.tone}`}
          >
            {gestureBadge.label}
          </div>
        )}
      </div>

      {/* Top-Right Controls: Spotted Objects Log + Guide Toggle */}
      <div className="fixed right-4 top-4 z-30 flex items-center gap-2">
        <button
          type="button"
          onClick={onToggleLogPanel}
          aria-label="Toggle spotted objects log"
          title="Spotted Objects log, confidence & glow controls"
          className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-3 font-numeric text-[10px] font-semibold tracking-wider shadow-lg backdrop-blur-md transition-all ${
            logPanelOpen
              ? 'border-[#00F0FF]/60 bg-zinc-950/90 text-[#00F0FF] shadow-[0_0_16px_-4px_rgba(0,240,255,0.7)]'
              : 'border-white/14 bg-zinc-950/85 text-zinc-200 hover:border-white/30 hover:text-white'
          }`}
        >
          <ListFilter className="h-3.5 w-3.5" />
          <span className="hidden sm:inline">LOG</span>
          {spottedCount > 0 && (
            <span className="rounded bg-[#00F0FF]/20 px-1.5 py-0.5 text-[9px] text-[#00F0FF]">
              {spottedCount}
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => {
            if (logPanelOpen) onToggleLogPanel();
            setShowGuide((prev) => !prev);
          }}
          aria-label="Toggle gesture guide"
          title="Gestures & shortcuts"
          className="flex h-8 w-8 items-center justify-center rounded-full border border-white/14 bg-zinc-950/85 text-zinc-200 shadow-lg backdrop-blur-md transition-colors hover:border-white/30 hover:text-white"
        >
          {showGuide ? <X className="h-3.5 w-3.5" /> : <HelpCircle className="h-3.5 w-3.5" />}
        </button>
      </div>

      {/* Compact Gesture & Shortcut Popover */}
      {showGuide && (
        <div className="fixed right-4 top-16 z-30 w-64 rounded-2xl border border-white/15 bg-zinc-950/90 p-3.5 text-xs text-zinc-200 shadow-2xl backdrop-blur-md">
          <div className="mb-2 font-numeric text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
            Gestures & HUD
          </div>
          <ul className="space-y-2 text-[11px]">
            <li className="flex items-center justify-between gap-2">
              <span>Index finger up</span>
              <span className="rounded bg-cyan-400/20 px-1.5 py-0.5 font-numeric text-[9px] text-cyan-200">
                DRAW
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Peace inside box</span>
              <span className="rounded bg-[#00F0FF]/25 px-1.5 py-0.5 font-numeric text-[9px] text-[#00F0FF]">
                PINNED
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Thumb + index pinch</span>
              <span className="rounded bg-rose-400/20 px-1.5 py-0.5 font-numeric text-[9px] text-rose-200">
                ERASE
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Thumbs down</span>
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-numeric text-[9px] text-amber-200">
                UNDO
              </span>
            </li>
            <li className="flex items-center justify-between gap-2">
              <span>Open palm (hold 1s)</span>
              <span className="rounded bg-amber-400/20 px-1.5 py-0.5 font-numeric text-[9px] text-amber-200">
                CLEAR
              </span>
            </li>
          </ul>
          <div className="mt-3 border-t border-white/10 pt-2.5 font-numeric text-[10px] leading-relaxed text-zinc-400">
            <div className="flex justify-between">
              <span>Modes</span>
              <span className="text-white">1 / 2 / 3</span>
            </div>
            <div className="flex justify-between">
              <span>Undo / Redo</span>
              <span className="text-white">Ctrl+Z / Ctrl+Y</span>
            </div>
            <div className="flex justify-between">
              <span>Laser Trail</span>
              <span className="text-white">L</span>
            </div>
            <div className="flex justify-between">
              <span>Symmetry</span>
              <span className="text-white">S</span>
            </div>
            <div className="flex justify-between">
              <span>Clear Canvas</span>
              <span className="text-white">C</span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
