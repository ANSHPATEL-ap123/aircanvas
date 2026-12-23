import { Camera, Loader2, RefreshCw, PenTool } from 'lucide-react';
import type { TrackingStatus } from '../types/canvas';

interface PermissionOverlayProps {
  status: TrackingStatus;
  errorMessage: string | null;
  onRetry: () => void;
  onContinueStudio: () => void;
}

export function PermissionOverlay({
  status,
  errorMessage,
  onRetry,
  onContinueStudio,
}: PermissionOverlayProps) {
  if (status === 'ready' || status === 'studio_fallback') return null;

  const isLoading =
    status === 'initializing' ||
    status === 'requesting_camera' ||
    status === 'loading_model';

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-[#09090B]/90 px-5 backdrop-blur-md">
      <div className="w-full max-w-sm rounded-3xl border border-white/10 bg-zinc-950/85 p-7 text-center shadow-2xl">
        <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04]">
          {isLoading ? (
            <Loader2 className="h-5 w-5 animate-spin text-cyan-300" />
          ) : (
            <Camera className="h-5 w-5 text-amber-300" />
          )}
        </div>

        <h1 className="text-lg font-semibold tracking-tight text-zinc-100">
          AirCanvas
        </h1>

        {isLoading ? (
          <>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {status === 'requesting_camera'
                ? 'Please allow webcam access to track your hand in real time. All processing runs locally in your browser.'
                : status === 'loading_model'
                  ? 'Initializing local hand-tracking model (WASM / GPU)…'
                  : 'Preparing studio canvas…'}
            </p>
            <div className="mt-5 h-1 w-full overflow-hidden rounded-full bg-white/10">
              <div
                className={`h-full rounded-full bg-cyan-400 transition-all duration-500 ${
                  status === 'initializing'
                    ? 'w-1/4'
                    : status === 'requesting_camera'
                      ? 'w-1/2'
                      : 'w-4/5'
                }`}
              />
            </div>
          </>
        ) : (
          <>
            <p className="mt-2 text-xs leading-relaxed text-zinc-400">
              {errorMessage ?? 'Unable to access your webcam or initialize hand tracking.'}
            </p>
            <div className="mt-6 flex flex-col gap-2">
              <button
                type="button"
                onClick={onRetry}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl bg-white text-xs font-semibold text-zinc-950 transition-colors hover:bg-zinc-200"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                Try Again
              </button>
              <button
                type="button"
                onClick={onContinueStudio}
                className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-xl border border-white/12 bg-white/[0.04] text-xs font-medium text-zinc-200 transition-colors hover:bg-white/10"
              >
                <PenTool className="h-3.5 w-3.5 text-zinc-400" />
                Draw with Mouse / Touch
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
