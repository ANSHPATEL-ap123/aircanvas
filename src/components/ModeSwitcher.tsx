import { Loader2, PenTool, Scan, Layers } from 'lucide-react';
import type { DetectorStatus, StudioMode } from '../types/vision';

interface ModeSwitcherProps {
  mode: StudioMode;
  onChange: (mode: StudioMode) => void;
  detectorStatus: DetectorStatus;
}

const MODES: Array<{ id: StudioMode; label: string; icon: typeof PenTool; title: string }> = [
  { id: 'draw', label: 'DRAW', icon: PenTool, title: 'Pure AirCanvas (60fps drawing, detector paused)' },
  { id: 'scan', label: 'SCAN', icon: Scan, title: 'Pure LensPop (multi-object neon scan, drawing paused)' },
  { id: 'hybrid', label: 'HYBRID', icon: Layers, title: 'Simultaneous multi-object scan + air-drawing & Point-to-Inspect' },
];

export function ModeSwitcher({ mode, onChange, detectorStatus }: ModeSwitcherProps) {
  const visionActive = mode === 'scan' || mode === 'hybrid';

  return (
    <div className="fixed left-1/2 top-4 z-30 hidden -translate-x-1/2 flex-col items-center gap-1.5 md:flex">
      <div
        role="tablist"
        aria-label="Studio Mode"
        className={`flex items-center gap-0.5 rounded-full border bg-zinc-950/85 p-1 backdrop-blur-md transition-all ${
          visionActive ? 'neon-panel-glow border-[#00F0FF]/55' : 'border-white/14 shadow-[0_8px_30px_rgba(0,0,0,0.7)]'
        }`}
      >
        {MODES.map((item) => {
          const Icon = item.icon;
          const active = mode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              role="tab"
              aria-selected={active}
              title={item.title}
              onClick={() => onChange(item.id)}
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-numeric text-[10px] font-semibold tracking-[0.14em] transition-all ${
                active
                  ? item.id === 'hybrid'
                    ? 'bg-[#00F0FF]/25 text-[#E0FCFF] ring-1 ring-[#00F0FF]/80 shadow-[0_0_20px_rgba(0,240,255,0.45)]'
                    : item.id === 'scan'
                      ? 'bg-[#39FF14]/20 text-[#E5FFDF] ring-1 ring-[#39FF14]/70 shadow-[0_0_18px_rgba(57,255,20,0.38)]'
                      : 'bg-white/18 text-white ring-1 ring-white/30'
                  : 'text-zinc-400 hover:bg-white/8 hover:text-zinc-100'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {detectorStatus === 'loading' && (
        <div className="inline-flex items-center gap-1.5 rounded-full border border-[#00F0FF]/50 bg-zinc-950/90 px-3 py-0.5 font-numeric text-[9px] font-semibold tracking-[0.14em] text-[#00F0FF] shadow-[0_0_14px_rgba(0,240,255,0.35)] backdrop-blur-md">
          <Loader2 className="h-2.5 w-2.5 animate-spin" />
          LOADING VISION MODEL...
        </div>
      )}
    </div>
  );
}
