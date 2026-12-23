import { X, RotateCcw, Scan, AlertTriangle, Loader2, Sparkles } from 'lucide-react';
import type {
  DetectionIntervalMs,
  DetectorStatus,
  GlowIntensity,
  SpottedObjectEntry,
  StudioMode,
} from '../types/vision';
import { hexToRgba } from '../utils/objectTracker';

interface SpottedLogPanelProps {
  isOpen: boolean;
  onClose: () => void;
  studioMode: StudioMode;
  entries: SpottedObjectEntry[];
  onResetLog: () => void;
  confidenceThreshold: number;
  onThresholdChange: (val: number) => void;
  detectionIntervalMs: DetectionIntervalMs;
  onIntervalChange: (ms: DetectionIntervalMs) => void;
  glowIntensity: GlowIntensity;
  onGlowIntensityChange: (level: GlowIntensity) => void;
  detectorStatus: DetectorStatus;
  detectorError: string | null;
  onRetryDetector: () => void;
}

const SPEED_OPTIONS: Array<{ ms: DetectionIntervalMs; label: string }> = [
  { ms: 200, label: '5Hz' },
  { ms: 320, label: '3Hz' },
  { ms: 500, label: '2Hz' },
];

const GLOW_OPTIONS: Array<{ id: GlowIntensity; label: string }> = [
  { id: 'low', label: 'Low' },
  { id: 'high', label: 'High' },
  { id: 'max', label: 'Max Cyber' },
];

export function SpottedLogPanel({
  isOpen,
  onClose,
  studioMode,
  entries,
  onResetLog,
  confidenceThreshold,
  onThresholdChange,
  detectionIntervalMs,
  onIntervalChange,
  glowIntensity,
  onGlowIntensityChange,
  detectorStatus,
  detectorError,
  onRetryDetector,
}: SpottedLogPanelProps) {
  if (!isOpen) return null;

  const isScanning = studioMode === 'scan' || studioMode === 'hybrid';

  return (
    <aside
      aria-label="Spotted Objects Log"
      className={`fixed right-4 top-16 z-30 flex max-h-[calc(100dvh-10rem)] w-[272px] flex-col rounded-2xl border bg-zinc-950/85 backdrop-blur-md transition-all ${isScanning ? 'neon-panel-glow border-[#00F0FF]/50' : 'border-white/15 shadow-2xl'
        }`}
    >
      {/* Header */}
      <div className="flex items-center justify-between border-b border-white/12 px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <Scan
            className={`h-3.5 w-3.5 ${isScanning ? 'text-[#00F0FF]' : 'text-zinc-400'}`}
          />
          <span className="font-numeric text-[10px] font-bold uppercase tracking-[0.14em] text-white">
            Spotted Objects
          </span>
          <span className="rounded bg-[#00F0FF]/20 px-1.5 py-0.5 font-numeric text-[9px] font-semibold text-[#00F0FF]">
            {entries.length}
          </span>
        </div>
        <div className="flex items-center gap-1">
          {entries.length > 0 && (
            <button
              type="button"
              onClick={onResetLog}
              title="Reset session log"
              aria-label="Reset session log"
              className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-white/12 hover:text-white"
            >
              <RotateCcw className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close spotted objects panel"
            className="rounded-lg p-1 text-zinc-400 transition-colors hover:bg-white/12 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Detection Controls: Confidence + Scan Rate + Glow Intensity */}
      <div className="space-y-3 border-b border-white/12 px-3.5 py-3">
        {/* Confidence Slider */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-[10px]">
            <span className="font-semibold uppercase tracking-wider text-zinc-200">
              Confidence
            </span>
            <span className="font-numeric text-[11px] font-bold text-[#00F0FF]">
              {Math.round(confidenceThreshold * 100)}%
            </span>
          </div>
          <input
            type="range"
            min={0.25}
            max={0.9}
            step={0.05}
            value={confidenceThreshold}
            onChange={(e) => onThresholdChange(Number(e.target.value))}
            aria-label="Confidence threshold"
            className="cyber-slider"
          />
        </div>

        {/* Glow Intensity Toggle */}
        <div className="space-y-1">
          <div className="flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-zinc-200">
            <Sparkles className="h-3 w-3 text-[#00F0FF]" />
            <span>Glow Intensity</span>
          </div>
          <div className="grid grid-cols-3 gap-0.5 rounded-lg border border-white/12 bg-black/50 p-0.5">
            {GLOW_OPTIONS.map((opt) => {
              const active = glowIntensity === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onGlowIntensityChange(opt.id)}
                  className={`rounded-md px-1.5 py-1 font-numeric text-[9px] font-semibold transition-all ${active
                      ? opt.id === 'max'
                        ? 'bg-[#00F0FF]/25 text-[#E0FCFF] shadow-[0_0_10px_rgba(0,240,255,0.45)]'
                        : 'bg-white/18 text-white'
                      : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {/* Scan Rate */}
        <div className="flex items-center justify-between">
          <span className="text-[10px] font-medium text-zinc-300">Scan rate</span>
          <div className="inline-flex rounded-lg border border-white/12 bg-black/50 p-0.5">
            {SPEED_OPTIONS.map((opt) => {
              const active = detectionIntervalMs === opt.ms;
              return (
                <button
                  key={opt.ms}
                  type="button"
                  onClick={() => onIntervalChange(opt.ms)}
                  className={`rounded-md px-1.5 py-0.5 font-numeric text-[9px] font-semibold transition-colors ${active ? 'bg-white/18 text-white' : 'text-zinc-400 hover:text-zinc-200'
                    }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Spotted Objects List */}
      <div className="flex-1 overflow-y-auto px-2.5 py-2.5">
        {detectorStatus === 'loading' ? (
          <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
            <Loader2 className="h-4 w-4 animate-spin text-[#00F0FF]" />
            <span className="font-numeric text-[10px] font-semibold tracking-wider text-[#00F0FF]">
              LOADING VISION MODEL...
            </span>
            <span className="text-[10px] text-zinc-400">
              Downloading COCO-SSD (~5 MB)
            </span>
          </div>
        ) : detectorStatus === 'error' ? (
          <div className="space-y-2 rounded-xl border border-amber-400/35 bg-amber-400/10 p-3 text-center">
            <AlertTriangle className="mx-auto h-4 w-4 text-amber-300" />
            <p className="text-[10px] leading-relaxed text-amber-100">
              {detectorError ?? 'Object detector failed to initialize.'}
            </p>
            <button
              type="button"
              onClick={onRetryDetector}
              className="rounded-lg border border-amber-300/45 bg-amber-400/20 px-2.5 py-1 text-[10px] font-semibold text-amber-100 hover:bg-amber-400/30"
            >
              Retry
            </button>
          </div>
        ) : entries.length === 0 ? (
          <div className="py-7 text-center text-[11px] text-zinc-400">
            Hold up multiple objects to lock and track them simultaneously.
          </div>
        ) : (
          <ul className="space-y-1.5">
            {entries.map((entry) => (
              <li
                key={entry.label}
                className="flex items-center justify-between gap-2 overflow-hidden rounded-xl border bg-white/[0.04] px-2.5 py-2"
                style={{
                  borderColor: hexToRgba(entry.color, 0.35),
                  borderLeftWidth: '3px',
                  borderLeftColor: entry.color,
                }}
              >
                <div className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{
                      backgroundColor: entry.color,
                      boxShadow: `0 0 8px ${entry.color}`,
                    }}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-[11px] font-bold uppercase tracking-wide text-white">
                      {entry.label}
                    </div>
                    <div className="font-numeric text-[9px] text-zinc-400">
                      peak {Math.round(entry.maxScore * 100)}%
                    </div>
                  </div>
                </div>
                <span
                  className="shrink-0 rounded-md px-1.5 py-0.5 font-numeric text-[10px] font-bold"
                  style={{
                    color: entry.color,
                    backgroundColor: hexToRgba(entry.color, 0.16),
                    border: `1px solid ${hexToRgba(entry.color, 0.4)}`,
                  }}
                >
                  ×{entry.count}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>
    </aside>
  );
}
