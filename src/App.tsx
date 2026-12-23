import { useCallback, useEffect, useRef, useState } from 'react';
import type { HandLandmarker, NormalizedLandmark } from '@mediapipe/tasks-vision';
import { StatusPill } from './components/StatusPill';
import { ModeSwitcher } from './components/ModeSwitcher';
import { SpottedLogPanel } from './components/SpottedLogPanel';
import { FloatingDock } from './components/FloatingDock';
import { PermissionOverlay } from './components/PermissionOverlay';
import { createHandLandmarker } from './services/handTracker';
import {
  detectObjectsOnVideo,
  loadObjectDetector,
} from './services/objectDetector';
import { ObjectTracker, getClassColor } from './utils/objectTracker';
import { renderDetections } from './utils/renderDetections';
import {
  DepthScaleEstimator,
  OneEuroFilter2D,
  computeDynamicWidth,
  mapLandmarkToViewport,
} from './utils/smoothing';
import { GestureLock, classifyRawGesture } from './utils/gestureLock';
import { recognizeShape } from './utils/shapeSnap';
import {
  LASER_FADE_MS,
  renderHandOverlay,
  renderLaserTrails,
  renderStaticLayer,
  renderSymmetryGuides,
  renderVectorStroke,
} from './utils/strokeRenderer';
import {
  COLOR_PALETTE,
  type CanvasSettings,
  type GestureMode,
  type LaserStroke,
  type PaletteColor,
  type Point2D,
  type StrokePoint,
  type SymmetryMode,
  type ToastItem,
  type TrackingStatus,
  type TrackingTelemetry,
  type VectorStroke,
} from './types/canvas';
import type {
  ActiveObjectBadge,
  DetectionIntervalMs,
  DetectorStatus,
  GlowIntensity,
  SpottedObjectEntry,
  StudioMode,
} from './types/vision';

const INITIAL_SETTINGS: CanvasSettings = {
  color: COLOR_PALETTE[1]!, // Neon Cyan
  brushSize: 6,
  glowEnabled: true,
  backgroundMode: 'camera',
  laserMode: false,
  symmetry: 1,
  magicInk: true,
  depthBrush: false,
  cyberSkeleton: true,
};

const SYMMETRY_ORDER: SymmetryMode[] = [1, 2, 4, 8];
const PAUSE_SNAP_MS = 320;
const PAUSE_SNAP_RADIUS_PX = 10;

let nextStrokeSeq = 1;
function makeStrokeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${nextStrokeSeq++}`;
}

export default function App() {
  const [settings, setSettings] = useState<CanvasSettings>(INITIAL_SETTINGS);
  const [studioMode, setStudioMode] = useState<StudioMode>('draw');
  const [status, setStatus] = useState<TrackingStatus>('initializing');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [cameraAvailable, setCameraAvailable] = useState(true);
  const [flashKey, setFlashKey] = useState(0);
  const [toast, setToast] = useState<ToastItem | null>(null);
  const [tiltSource, setTiltSource] = useState<Point2D>({ x: 0, y: 0 });
  const [telemetry, setTelemetry] = useState<TrackingTelemetry>({
    fps: 0,
    handDetected: false,
    gesture: 'none',
    clearProgress: 0,
    depthScale: 1,
    canUndo: false,
    canRedo: false,
    strokeCount: 0,
  });

  // LensPop object detection state
  const [detectorStatus, setDetectorStatus] = useState<DetectorStatus>('idle');
  const [detectorError, setDetectorError] = useState<string | null>(null);
  const [confidenceThreshold, setConfidenceThreshold] = useState(0.38);
  const [detectionIntervalMs, setDetectionIntervalMs] = useState<DetectionIntervalMs>(320);
  const [glowIntensity, setGlowIntensity] = useState<GlowIntensity>('high');
  const [spottedLog, setSpottedLog] = useState<SpottedObjectEntry[]>([]);
  const [logPanelOpen, setLogPanelOpen] = useState(false);
  const [activeObjectCount, setActiveObjectCount] = useState(0);
  const [activeObjectBadges, setActiveObjectBadges] = useState<ActiveObjectBadge[]>([]);

  // Two-layer canvas + webcam refs
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const staticCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dynamicCanvasRef = useRef<HTMLCanvasElement | null>(null);

  // Live refs synced for lock-free 60fps rAF reads
  const settingsRef = useRef<CanvasSettings>(settings);
  const studioModeRef = useRef<StudioMode>(studioMode);
  const confidenceRef = useRef<number>(confidenceThreshold);
  const intervalRef = useRef<DetectionIntervalMs>(detectionIntervalMs);
  const glowIntensityRef = useRef<GlowIntensity>(glowIntensity);
  const landmarkerRef = useRef<HandLandmarker | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafIdRef = useRef<number | null>(null);
  const initRunIdRef = useRef(0);
  const lastVideoTimeRef = useRef<number>(-1);

  // Physics & gesture smoothing engines
  const filterRef = useRef(new OneEuroFilter2D(1.15, 0.028, 1.0));
  const depthEstimatorRef = useRef(new DepthScaleEstimator());
  const gestureLockRef = useRef(new GestureLock());

  // Object detection smooth IoU tracker + deduplication presence map
  const detectionTrackerRef = useRef(new ObjectTracker());
  const lastPresentLabelsRef = useRef<Set<string>>(new Set());
  const detectTimerRef = useRef<number | null>(null);
  const detectInFlightRef = useRef(false);

  // Vector Stroke Stack (Undo/Redo source of truth)
  const strokesRef = useRef<VectorStroke[]>([]);
  const redoStackRef = useRef<VectorStroke[]>([]);

  // Active in-progress stroke & fading laser trails
  const activeStrokeRef = useRef<VectorStroke | null>(null);
  const activeLaserRef = useRef<LaserStroke | null>(null);
  const laserTrailsRef = useRef<LaserStroke[]>([]);
  const lastMoveAtRef = useRef<number>(0);
  const lastAnchorPtRef = useRef<Point2D | null>(null);
  const activeSnappedRef = useRef<boolean>(false);

  // Latest hand snapshot kept for 60fps overlay redraws
  const lastLandmarksRef = useRef<NormalizedLandmark[] | null>(null);
  const lastCursorRef = useRef<Point2D | null>(null);
  const lastPalmCenterRef = useRef<Point2D | null>(null);
  const lastGestureRef = useRef<GestureMode>('none');
  const lastClearProgressRef = useRef<number>(0);

  // Pointer drawing state (mouse/touch fallback)
  const isPointerDrawingRef = useRef(false);
  const pointerLastPtRef = useRef<Point2D | null>(null);
  const pointerLastTimeRef = useRef<number>(0);
  const pointerSpeedRef = useRef<number>(0);

  // FPS & throttled UI update timers
  const frameCounterRef = useRef(0);
  const fpsWindowStartRef = useRef(performance.now());
  const lastTelemetryPushRef = useRef(0);
  const lastTiltPushRef = useRef(0);
  const lastObjCountPushRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    studioModeRef.current = studioMode;
  }, [studioMode]);

  useEffect(() => {
    confidenceRef.current = confidenceThreshold;
  }, [confidenceThreshold]);

  useEffect(() => {
    intervalRef.current = detectionIntervalMs;
  }, [detectionIntervalMs]);

  useEffect(() => {
    glowIntensityRef.current = glowIntensity;
  }, [glowIntensity]);

  const showToast = useCallback((text: string, tone: ToastItem['tone'] = 'default') => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    const id = Date.now() + Math.random();
    setToast({ id, text, tone });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((prev) => (prev?.id === id ? null : prev));
    }, 1450);
  }, []);

  // Lazy-load COCO-SSD only when entering SCAN or HYBRID
  const ensureDetectorLoaded = useCallback(async () => {
    if (detectorStatus === 'ready' || detectorStatus === 'loading') return;
    setDetectorStatus('loading');
    setDetectorError(null);
    showToast('LOADING VISION MODEL...', 'cyan');
    try {
      await loadObjectDetector();
      setDetectorStatus('ready');
      showToast('DETECTOR READY', 'cyan');
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'Could not download or initialize TensorFlow.js COCO-SSD model.';
      setDetectorStatus('error');
      setDetectorError(msg);
      showToast('VISION MODEL ERROR', 'amber');
    }
  }, [detectorStatus, showToast]);

  // Mode switcher handler
  const handleStudioModeChange = useCallback(
    (next: StudioMode) => {
      setStudioMode(next);

      if (next === 'draw') {
        detectionTrackerRef.current.clear();
        lastPresentLabelsRef.current.clear();
        setActiveObjectCount(0);
        setActiveObjectBadges([]);
        showToast('DRAW MODE', 'default');
      } else if (next === 'scan') {
        // Lift any in-progress stroke cleanly when pausing drawing
        if (activeStrokeRef.current) {
          activeStrokeRef.current = null;
        }
        activeLaserRef.current = null;
        lastLandmarksRef.current = null;
        lastCursorRef.current = null;
        setLogPanelOpen(true);
        showToast('SCAN MODE', 'cyan');
        void ensureDetectorLoaded();
      } else {
        setLogPanelOpen(true);
        showToast('HYBRID ACTIVE', 'cyan');
        void ensureDetectorLoaded();
      }
    },
    [ensureDetectorLoaded, showToast]
  );

  // Throttled async object-detection loop (~3–5Hz) running independently of 60fps rAF
  useEffect(() => {
    const active =
      (studioMode === 'scan' || studioMode === 'hybrid') &&
      detectorStatus === 'ready' &&
      status === 'ready';

    if (!active) {
      if (detectTimerRef.current !== null) {
        window.clearTimeout(detectTimerRef.current);
        detectTimerRef.current = null;
      }
      return;
    }

    let cancelled = false;

    const tickDetect = async () => {
      if (cancelled) return;
      const video = videoRef.current;

      if (video && video.readyState >= 2 && !detectInFlightRef.current) {
        detectInFlightRef.current = true;
        try {
          const results = await detectObjectsOnVideo(
            video,
            window.innerWidth,
            window.innerHeight,
            confidenceRef.current
          );
          if (!cancelled) {
            const nowMs = performance.now();
            detectionTrackerRef.current.ingest(results, nowMs);

            // Deduplicated session log: count each object appearance once until it leaves frame
            const currentLabels = new Set<string>();
            const bestByLabel = new Map<string, number>();
            for (const r of results) {
              currentLabels.add(r.label);
              const prev = bestByLabel.get(r.label) ?? 0;
              if (r.score > prev) bestByLabel.set(r.label, r.score);
            }

            if (results.length > 0) {
              setSpottedLog((prev) => {
                let changed = false;
                const map = new Map(prev.map((entry) => [entry.label, { ...entry }]));
                const wallNow = Date.now();

                for (const label of currentLabels) {
                  const score = bestByLabel.get(label) ?? 0;
                  const wasPresent = lastPresentLabelsRef.current.has(label);
                  const existing = map.get(label);

                  if (existing) {
                    if (!wasPresent) {
                      existing.count += 1;
                      changed = true;
                    }
                    if (score > existing.maxScore) {
                      existing.maxScore = score;
                      changed = true;
                    }
                    existing.lastSeenAt = wallNow;
                  } else {
                    map.set(label, {
                      label,
                      color: getClassColor(label),
                      count: 1,
                      maxScore: score,
                      lastSeenAt: wallNow,
                    });
                    changed = true;
                  }
                }

                if (!changed) return prev;
                return Array.from(map.values()).sort((a, b) => {
                  if (b.count !== a.count) return b.count - a.count;
                  return b.lastSeenAt - a.lastSeenAt;
                });
              });
            }

            lastPresentLabelsRef.current = currentLabels;
          }
        } catch {
          // Ignore transient video-frame read errors cleanly
        } finally {
          detectInFlightRef.current = false;
        }
      }

      if (!cancelled) {
        detectTimerRef.current = window.setTimeout(tickDetect, intervalRef.current);
      }
    };

    void tickDetect();

    return () => {
      cancelled = true;
      if (detectTimerRef.current !== null) {
        window.clearTimeout(detectTimerRef.current);
        detectTimerRef.current = null;
      }
    };
  }, [studioMode, detectorStatus, status]);

  const syncHistoryTelemetry = useCallback(() => {
    setTelemetry((prev) => ({
      ...prev,
      canUndo: strokesRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
      strokeCount: strokesRef.current.length,
    }));
  }, []);

  const redrawStaticLayer = useCallback(() => {
    const canvas = staticCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderStaticLayer(ctx, strokesRef.current, window.innerWidth, window.innerHeight);
  }, []);

  const commitActiveStroke = useCallback(
    (allowShapeSnap = true) => {
      const stroke = activeStrokeRef.current;
      activeStrokeRef.current = null;
      lastAnchorPtRef.current = null;

      if (!stroke || stroke.points.length === 0) {
        activeSnappedRef.current = false;
        return;
      }

      if (
        allowShapeSnap &&
        settingsRef.current.magicInk &&
        stroke.mode === 'draw' &&
        stroke.shape.kind === 'freehand' &&
        !activeSnappedRef.current
      ) {
        const snapped = recognizeShape(stroke.points, stroke.baseWidth);
        if (snapped) {
          stroke.shape = snapped;
          showToast(
            snapped.kind === 'line'
              ? 'LINE SNAPPED'
              : snapped.kind === 'circle'
                ? 'CIRCLE SNAPPED'
                : 'SHAPE SNAPPED',
            'lime'
          );
        }
      }

      activeSnappedRef.current = false;
      strokesRef.current.push(stroke);
      redoStackRef.current = [];
      redrawStaticLayer();
      syncHistoryTelemetry();
    },
    [redrawStaticLayer, showToast, syncHistoryTelemetry]
  );

  const releaseActiveLaser = useCallback(() => {
    activeLaserRef.current = null;
  }, []);

  const handleUndo = useCallback(() => {
    if (activeStrokeRef.current) {
      activeStrokeRef.current = null;
    }
    if (strokesRef.current.length === 0) return;
    const popped = strokesRef.current.pop()!;
    redoStackRef.current.push(popped);
    redrawStaticLayer();
    syncHistoryTelemetry();
    showToast('UNDO', 'amber');
  }, [redrawStaticLayer, showToast, syncHistoryTelemetry]);

  const handleRedo = useCallback(() => {
    if (redoStackRef.current.length === 0) return;
    const restored = redoStackRef.current.pop()!;
    strokesRef.current.push(restored);
    redrawStaticLayer();
    syncHistoryTelemetry();
    showToast('REDO', 'cyan');
  }, [redrawStaticLayer, showToast, syncHistoryTelemetry]);

  const clearCanvas = useCallback(
    (withFlash = true) => {
      activeStrokeRef.current = null;
      activeLaserRef.current = null;
      laserTrailsRef.current = [];
      activeSnappedRef.current = false;
      lastAnchorPtRef.current = null;

      if (strokesRef.current.length > 0) {
        strokesRef.current = [];
        redoStackRef.current = [];
      }

      redrawStaticLayer();
      syncHistoryTelemetry();

      if (withFlash) {
        setFlashKey((k) => k + 1);
        showToast('CANVAS CLEARED', 'amber');
      }
    },
    [redrawStaticLayer, showToast, syncHistoryTelemetry]
  );

  const resizeCanvases = useCallback(() => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const width = window.innerWidth;
    const height = window.innerHeight;
    const targetW = Math.round(width * dpr);
    const targetH = Math.round(height * dpr);

    for (const ref of [staticCanvasRef, dynamicCanvasRef]) {
      const canvas = ref.current;
      if (!canvas) continue;
      canvas.width = targetW;
      canvas.height = targetH;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      }
    }

    redrawStaticLayer();
  }, [redrawStaticLayer]);

  useEffect(() => {
    resizeCanvases();
    window.addEventListener('resize', resizeCanvases);
    return () => window.removeEventListener('resize', resizeCanvases);
  }, [resizeCanvases]);

  const appendPoint = useCallback(
    (
      point: Point2D,
      speedPxPerSec: number,
      mode: 'draw' | 'erase',
      nowMs: number,
      depthScale: number
    ) => {
      const cfg = settingsRef.current;
      const effectiveDepth = cfg.depthBrush ? depthScale : 1;

      if (mode === 'draw' && cfg.laserMode) {
        if (!activeLaserRef.current) {
          const laser: LaserStroke = {
            id: makeStrokeId('laser'),
            points: [],
            color: cfg.color.hex,
            glow: cfg.color.glow,
            baseWidth: Math.max(2, cfg.brushSize * effectiveDepth),
            symmetry: cfg.symmetry,
            createdAt: nowMs,
            lastUpdatedAt: nowMs,
          };
          activeLaserRef.current = laser;
          laserTrailsRef.current.push(laser);
        }
        const trail = activeLaserRef.current;
        const lastPt = trail.points[trail.points.length - 1];
        if (!lastPt || Math.hypot(point.x - lastPt.x, point.y - lastPt.y) >= 2) {
          const w = computeDynamicWidth(cfg.brushSize, speedPxPerSec, effectiveDepth);
          trail.points.push({ x: point.x, y: point.y, width: w, t: nowMs });
          trail.lastUpdatedAt = nowMs;
        } else {
          trail.lastUpdatedAt = nowMs;
        }
        return;
      }

      const width =
        mode === 'erase'
          ? Math.max(40, cfg.brushSize * effectiveDepth * 6)
          : computeDynamicWidth(cfg.brushSize, speedPxPerSec, effectiveDepth);

      if (!activeStrokeRef.current || activeStrokeRef.current.mode !== mode) {
        if (activeStrokeRef.current) {
          commitActiveStroke(false);
        }
        activeStrokeRef.current = {
          id: makeStrokeId(mode),
          points: [],
          color: cfg.color.hex,
          glow: cfg.color.glow,
          baseWidth: cfg.brushSize,
          glowEnabled: cfg.glowEnabled,
          mode,
          symmetry: cfg.symmetry,
          shape: { kind: 'freehand' },
          timestamp: Date.now(),
        };
        activeSnappedRef.current = false;
        lastAnchorPtRef.current = point;
        lastMoveAtRef.current = nowMs;
      }

      const stroke = activeStrokeRef.current;
      const lastPt = stroke.points[stroke.points.length - 1];
      const movedDist = lastPt ? Math.hypot(point.x - lastPt.x, point.y - lastPt.y) : Infinity;

      if (movedDist >= 1.5) {
        const pt: StrokePoint = { x: point.x, y: point.y, width, t: nowMs };
        if (activeSnappedRef.current && movedDist > 18) {
          stroke.shape = { kind: 'freehand' };
          activeSnappedRef.current = false;
        }
        stroke.points.push(pt);
      }

      const anchor = lastAnchorPtRef.current;
      if (!anchor || Math.hypot(point.x - anchor.x, point.y - anchor.y) > PAUSE_SNAP_RADIUS_PX) {
        lastAnchorPtRef.current = point;
        lastMoveAtRef.current = nowMs;
      } else if (
        cfg.magicInk &&
        mode === 'draw' &&
        !activeSnappedRef.current &&
        stroke.points.length >= 10 &&
        nowMs - lastMoveAtRef.current >= PAUSE_SNAP_MS
      ) {
        const snapped = recognizeShape(stroke.points, stroke.baseWidth);
        if (snapped) {
          stroke.shape = snapped;
          activeSnappedRef.current = true;
          showToast(
            snapped.kind === 'line'
              ? 'LINE SNAPPED'
              : snapped.kind === 'circle'
                ? 'CIRCLE SNAPPED'
                : 'SHAPE SNAPPED',
            'lime'
          );
        }
      }
    },
    [commitActiveStroke, showToast]
  );

  const stopPipeline = useCallback(() => {
    if (rafIdRef.current !== null) {
      cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
    if (detectTimerRef.current !== null) {
      window.clearTimeout(detectTimerRef.current);
      detectTimerRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (landmarkerRef.current) {
      landmarkerRef.current.close();
      landmarkerRef.current = null;
    }
    lastVideoTimeRef.current = -1;
    filterRef.current.reset();
    depthEstimatorRef.current.reset();
    gestureLockRef.current.reset();
    detectionTrackerRef.current.clear();
    lastLandmarksRef.current = null;
    lastCursorRef.current = null;
    lastPalmCenterRef.current = null;
    lastGestureRef.current = 'none';
    lastClearProgressRef.current = 0;
  }, []);

  // Main 60fps loop: hand tracking (DRAW/HYBRID) + smooth detection interpolation + dynamic layer render
  const startRenderLoop = useCallback(() => {
    const loop = () => {
      const now = performance.now();
      const video = videoRef.current;
      const landmarker = landmarkerRef.current;
      const cfg = settingsRef.current;
      const mode = studioModeRef.current;
      const handEnabled = mode === 'draw' || mode === 'hybrid';
      const visionEnabled = mode === 'scan' || mode === 'hybrid';
      const vw = window.innerWidth;
      const vh = window.innerHeight;

      // FPS measurement
      frameCounterRef.current += 1;
      const elapsedFps = now - fpsWindowStartRef.current;
      let measuredFps: number | null = null;
      if (elapsedFps >= 500) {
        measuredFps = Math.round((frameCounterRef.current * 1000) / elapsedFps);
        frameCounterRef.current = 0;
        fpsWindowStartRef.current = now;
      }

      // 1. Hand Tracking on fresh video frames (paused in pure SCAN mode to save CPU/GPU)
      if (
        handEnabled &&
        video &&
        landmarker &&
        video.readyState >= 2 &&
        video.videoWidth > 0 &&
        video.currentTime !== lastVideoTimeRef.current
      ) {
        lastVideoTimeRef.current = video.currentTime;
        const result = landmarker.detectForVideo(video, now);
        const landmarks = result.landmarks?.[0] ?? null;

        if (landmarks && landmarks.length >= 21) {
          lastLandmarksRef.current = landmarks;
          const depthScale = depthEstimatorRef.current.update(landmarks);
          const raw = classifyRawGesture(landmarks, gestureLockRef.current.isErasing);
          const lockState = gestureLockRef.current.update(raw.mode, now);

          lastGestureRef.current = lockState.mode;
          lastClearProgressRef.current = lockState.clearProgress;

          const targetNorm =
            lockState.mode === 'erase' ? raw.pinchMidpoint : landmarks[8]!;
          const rawViewportPt = mapLandmarkToViewport(
            targetNorm,
            video.videoWidth,
            video.videoHeight,
            vw,
            vh
          );
          const { point: smoothPt, speedPxPerSec } = filterRef.current.filter(rawViewportPt, now);
          const palmCenter = mapLandmarkToViewport(
            raw.palmCenter,
            video.videoWidth,
            video.videoHeight,
            vw,
            vh
          );

          lastCursorRef.current = smoothPt;
          lastPalmCenterRef.current = palmCenter;

          if (now - lastTiltPushRef.current > 45) {
            lastTiltPushRef.current = now;
            setTiltSource({
              x: (smoothPt.x / Math.max(1, vw) - 0.5) * 2,
              y: (smoothPt.y / Math.max(1, vh) - 0.5) * 2,
            });
          }

          if (lockState.triggerClear) {
            clearCanvas(true);
          } else if (lockState.triggerUndo) {
            handleUndo();
          } else if (lockState.mode === 'draw') {
            appendPoint(smoothPt, speedPxPerSec, 'draw', now, depthScale);
          } else if (lockState.mode === 'erase') {
            releaseActiveLaser();
            appendPoint(smoothPt, speedPxPerSec, 'erase', now, depthScale);
          } else {
            if (!isPointerDrawingRef.current && activeStrokeRef.current) {
              commitActiveStroke(true);
            }
            if (!isPointerDrawingRef.current && activeLaserRef.current) {
              releaseActiveLaser();
            }
          }
        } else {
          lastLandmarksRef.current = null;
          lastCursorRef.current = null;
          lastPalmCenterRef.current = null;
          lastGestureRef.current = 'none';
          lastClearProgressRef.current = 0;
          filterRef.current.reset();
          depthEstimatorRef.current.reset();
          gestureLockRef.current.reset();
          if (!isPointerDrawingRef.current && activeStrokeRef.current) {
            commitActiveStroke(true);
          }
          if (!isPointerDrawingRef.current && activeLaserRef.current) {
            releaseActiveLaser();
          }
        }
      }

      // 2. Render 60fps Dynamic Overlay Canvas
      const dynCanvas = dynamicCanvasRef.current;
      if (dynCanvas) {
        const dCtx = dynCanvas.getContext('2d');
        if (dCtx) {
          dCtx.clearRect(0, 0, vw, vh);

          // Cyber-editorial object detections (interpolated at 60fps!)
          if (visionEnabled) {
            // Point-to-Inspect in HYBRID mode: hovering (Peace sign) over a box pins it!
            const inspectPt =
              mode === 'hybrid' && lastGestureRef.current === 'hover'
                ? lastCursorRef.current
                : null;
            const smoothedBoxes = detectionTrackerRef.current.step(now, inspectPt);
            renderDetections(dCtx, smoothedBoxes, now, vw, glowIntensityRef.current);

            if (now - lastObjCountPushRef.current > 180) {
              lastObjCountPushRef.current = now;
              const liveBoxes = smoothedBoxes.filter((b) => b.alpha > 0.25);
              setActiveObjectCount((prev) => (prev === liveBoxes.length ? prev : liveBoxes.length));
              const badgeMap = new Map<string, string>();
              for (const b of liveBoxes) {
                if (!badgeMap.has(b.label)) badgeMap.set(b.label, b.color);
              }
              const nextBadges = Array.from(badgeMap.entries()).map(([label, color]) => ({
                label,
                color,
              }));
              setActiveObjectBadges((prev) => {
                if (
                  prev.length === nextBadges.length &&
                  prev.every((p, idx) => p.label === nextBadges[idx]?.label)
                ) {
                  return prev;
                }
                return nextBadges;
              });
            }
          }

          // Subtle radial symmetry guides
          if (handEnabled) {
            renderSymmetryGuides(dCtx, vw, vh, cfg.symmetry);
          }

          // Fading laser trails
          if (laserTrailsRef.current.length > 0) {
            laserTrailsRef.current = laserTrailsRef.current.filter(
              (t) => now - t.lastUpdatedAt < LASER_FADE_MS
            );
            renderLaserTrails(dCtx, laserTrailsRef.current, now, vw, vh);
          }

          // Active stroke in progress
          const active = activeStrokeRef.current;
          if (active) {
            if (active.mode === 'erase') {
              dCtx.save();
              dCtx.globalAlpha = 0.25;
              const previewStroke: VectorStroke = {
                ...active,
                mode: 'draw',
                color: '#FB7185',
                glow: 'rgba(251, 113, 133, 0.5)',
                glowEnabled: false,
              };
              renderVectorStroke(dCtx, previewStroke, vw, vh);
              dCtx.restore();
            } else {
              renderVectorStroke(dCtx, active, vw, vh);
            }
          }

          // Hand skeleton + pulsing reticle + palm clear ring
          if (handEnabled && lastLandmarksRef.current && video && video.videoWidth > 0) {
            renderHandOverlay(
              dCtx,
              lastLandmarksRef.current,
              lastCursorRef.current,
              lastPalmCenterRef.current,
              lastGestureRef.current,
              lastClearProgressRef.current,
              cfg.color,
              cfg.brushSize,
              cfg.depthBrush ? depthEstimatorRef.current.value : 1,
              cfg.cyberSkeleton,
              cfg.backgroundMode,
              now,
              video.videoWidth,
              video.videoHeight,
              vw,
              vh
            );
          }
        }
      }

      // 3. Throttled React telemetry push
      if (measuredFps !== null || now - lastTelemetryPushRef.current > 100) {
        lastTelemetryPushRef.current = now;
        setTelemetry((prev) => ({
          ...prev,
          fps: measuredFps ?? prev.fps,
          handDetected: Boolean(lastLandmarksRef.current),
          gesture: lastGestureRef.current,
          clearProgress: lastClearProgressRef.current,
          depthScale: Number(depthEstimatorRef.current.value.toFixed(2)),
        }));
      }

      rafIdRef.current = requestAnimationFrame(loop);
    };

    rafIdRef.current = requestAnimationFrame(loop);
  }, [appendPoint, clearCanvas, commitActiveStroke, handleUndo, releaseActiveLaser]);

  const initCameraAndModel = useCallback(async () => {
    const runId = ++initRunIdRef.current;
    stopPipeline();
    setErrorMessage(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      if (runId !== initRunIdRef.current) return;
      setCameraAvailable(false);
      setStatus('error');
      setErrorMessage('This browser does not support webcam capture. You can still draw with mouse or touch.');
      startRenderLoop();
      return;
    }

    try {
      setStatus('requesting_camera');
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
        audio: false,
      });

      if (runId !== initRunIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      streamRef.current = stream;
      setCameraAvailable(true);

      const video = videoRef.current;
      if (video) {
        video.srcObject = stream;
        await video.play();
      }

      if (runId !== initRunIdRef.current) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }

      setStatus('loading_model');
      const landmarker = await createHandLandmarker();

      if (runId !== initRunIdRef.current) {
        landmarker.close();
        return;
      }

      landmarkerRef.current = landmarker;
      setStatus('ready');
      startRenderLoop();
    } catch (err) {
      if (runId !== initRunIdRef.current) return;
      stopPipeline();
      let friendly = 'Could not start webcam hand tracking. Try reloading or use Studio Canvas.';
      if (err instanceof DOMException) {
        if (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError') {
          friendly = 'Camera permission was denied. Allow webcam access to air-draw, or continue with mouse/touch.';
        } else if (err.name === 'NotFoundError' || err.name === 'DevicesNotFoundError') {
          setCameraAvailable(false);
          friendly = 'No webcam detected on this device. You can draw directly on the Studio Canvas.';
        } else if (err.name === 'NotReadableError') {
          friendly = 'Your webcam is currently in use by another app. Close it and click Try Again.';
        }
      }
      setStatus('error');
      setErrorMessage(friendly);
    }
  }, [startRenderLoop, stopPipeline]);

  useEffect(() => {
    void initCameraAndModel();
    return () => {
      initRunIdRef.current += 1;
      stopPipeline();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, [initCameraAndModel, stopPipeline]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === '1') {
        handleStudioModeChange('draw');
      } else if (key === '2') {
        handleStudioModeChange('scan');
      } else if (key === '3') {
        handleStudioModeChange('hybrid');
      } else if (key === 'l') {
        setSettings((prev) => {
          const next = !prev.laserMode;
          showToast(next ? 'LASER ON' : 'LASER OFF', next ? 'rose' : 'default');
          return { ...prev, laserMode: next };
        });
      } else if (key === 's') {
        setSettings((prev) => {
          const idx = SYMMETRY_ORDER.indexOf(prev.symmetry);
          const nextSym = SYMMETRY_ORDER[(idx + 1) % SYMMETRY_ORDER.length]!;
          showToast(nextSym === 1 ? 'SYMMETRY OFF' : `SYMMETRY ${nextSym}×`, 'cyan');
          return { ...prev, symmetry: nextSym };
        });
      } else if (key === 'c') {
        clearCanvas(true);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [clearCanvas, handleRedo, handleStudioModeChange, handleUndo, showToast]);

  // Snap Frame: composites background + mirrored video + strokes + laser trails + bounding boxes
  const handleSnapFrame = useCallback(() => {
    const staticCanvas = staticCanvasRef.current;
    if (!staticCanvas) return;

    const width = window.innerWidth;
    const height = window.innerHeight;
    const out = document.createElement('canvas');
    out.width = staticCanvas.width;
    out.height = staticCanvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;

    ctx.setTransform(out.width / width, 0, 0, out.height / height, 0, 0);

    // 1. Background fill
    ctx.fillStyle = '#09090B';
    ctx.fillRect(0, 0, width, height);

    // 2. Mirrored webcam frame (when camera background is visible)
    const video = videoRef.current;
    if (
      settings.backgroundMode === 'camera' &&
      video &&
      video.readyState >= 2 &&
      video.videoWidth > 0
    ) {
      const videoAspect = video.videoWidth / video.videoHeight;
      const viewAspect = width / height;
      let renderW = width;
      let renderH = height;
      let offsetX = 0;
      let offsetY = 0;

      if (videoAspect > viewAspect) {
        renderH = height;
        renderW = height * videoAspect;
        offsetX = (renderW - width) / 2;
      } else {
        renderW = width;
        renderH = width / videoAspect;
        offsetY = (renderH - height) / 2;
      }

      ctx.save();
      ctx.translate(width, 0);
      ctx.scale(-1, 1);
      ctx.drawImage(video, -offsetX, -offsetY, renderW, renderH);
      ctx.restore();
    }

    // 3. Static air-drawn strokes
    ctx.drawImage(staticCanvas, 0, 0, width, height);

    // 4. Active glowing laser trails
    if (laserTrailsRef.current.length > 0) {
      renderLaserTrails(ctx, laserTrailsRef.current, performance.now(), width, height);
    }

    // 5. Detected cyber-editorial bounding boxes (when in SCAN or HYBRID)
    if (
      (studioModeRef.current === 'scan' || studioModeRef.current === 'hybrid') &&
      detectionTrackerRef.current.current.length > 0
    ) {
      renderDetections(
        ctx,
        detectionTrackerRef.current.current,
        performance.now(),
        width,
        glowIntensityRef.current
      );
    }

    const stamp = new Date()
      .toISOString()
      .replace(/[-:]/g, '')
      .replace('T', '-')
      .slice(0, 15);
    const link = document.createElement('a');
    link.download = `aircanvas-lenspop-${stamp}.png`;
    link.href = out.toDataURL('image/png');
    link.click();
    showToast('FRAME SNAPPED', 'cyan');
  }, [settings.backgroundMode, showToast]);

  // Pointer drawing + subtle 3D tilt (disabled drawing in pure SCAN mode)
  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (studioModeRef.current === 'scan') return;
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const now = performance.now();
    isPointerDrawingRef.current = true;
    pointerLastPtRef.current = { x: e.clientX, y: e.clientY };
    pointerLastTimeRef.current = now;
    pointerSpeedRef.current = 0;
    appendPoint({ x: e.clientX, y: e.clientY }, 0, 'draw', now, 1);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!lastLandmarksRef.current) {
      const now = performance.now();
      if (now - lastTiltPushRef.current > 32) {
        lastTiltPushRef.current = now;
        setTiltSource({
          x: (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2,
          y: (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2,
        });
      }
    }

    if (!isPointerDrawingRef.current) return;
    const now = performance.now();
    const dt = Math.max(0.006, (now - pointerLastTimeRef.current) / 1000);
    const prev = pointerLastPtRef.current;
    const speed = prev ? Math.hypot(e.clientX - prev.x, e.clientY - prev.y) / dt : 0;
    pointerSpeedRef.current = pointerSpeedRef.current * 0.65 + speed * 0.35;
    pointerLastPtRef.current = { x: e.clientX, y: e.clientY };
    pointerLastTimeRef.current = now;

    appendPoint({ x: e.clientX, y: e.clientY }, pointerSpeedRef.current, 'draw', now, 1);
  };

  const handlePointerUp = () => {
    if (!isPointerDrawingRef.current) return;
    isPointerDrawingRef.current = false;
    pointerLastPtRef.current = null;
    if (settingsRef.current.laserMode) {
      releaseActiveLaser();
    } else {
      commitActiveStroke(true);
    }
  };

  const handleContinueStudio = () => {
    setCameraAvailable(false);
    setSettings((prev) => ({ ...prev, backgroundMode: 'studio' }));
    setStatus('studio_fallback');
    setErrorMessage(null);
    startRenderLoop();
  };

  const handleColorChange = (color: PaletteColor) => {
    setSettings((prev) => ({ ...prev, color }));
  };

  const handleCycleSymmetry = () => {
    setSettings((prev) => {
      const idx = SYMMETRY_ORDER.indexOf(prev.symmetry);
      const nextSym = SYMMETRY_ORDER[(idx + 1) % SYMMETRY_ORDER.length]!;
      showToast(nextSym === 1 ? 'SYMMETRY OFF' : `SYMMETRY ${nextSym}×`, 'cyan');
      return { ...prev, symmetry: nextSym };
    });
  };

  const toastToneClass =
    toast?.tone === 'cyan'
      ? 'border-cyan-400/40 text-cyan-200'
      : toast?.tone === 'lime'
        ? 'border-lime-400/40 text-lime-200'
        : toast?.tone === 'amber'
          ? 'border-amber-400/40 text-amber-200'
          : toast?.tone === 'rose'
            ? 'border-rose-400/40 text-rose-200'
            : 'border-white/15 text-zinc-100';

  return (
    <div className="relative h-[100dvh] w-screen overflow-hidden bg-[#09090B]">
      {/* Layer 1: Shared Mirrored Webcam Feed */}
      <video
        ref={videoRef}
        playsInline
        muted
        autoPlay
        className={`pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover transition-opacity duration-300 ${
          settings.backgroundMode === 'camera' && cameraAvailable && status === 'ready'
            ? 'opacity-100'
            : 'opacity-0'
        }`}
      />

      {/* Subtle studio vignette */}
      <div
        className={`pointer-events-none absolute inset-0 transition-opacity duration-300 ${
          settings.backgroundMode === 'camera' && cameraAvailable && status === 'ready'
            ? 'bg-[radial-gradient(circle_at_center,transparent_40%,rgba(9,9,11,0.55)_100%)] opacity-100'
            : 'opacity-0'
        }`}
      />

      {/* Layer 2: Persistent Static Stroke Canvas */}
      <canvas
        ref={staticCanvasRef}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
        onPointerCancel={handlePointerUp}
        className={`absolute inset-0 touch-none ${
          studioMode === 'scan' ? 'cursor-default' : 'cursor-crosshair'
        }`}
      />

      {/* Layer 3: 60fps Dynamic Overlay (cyber bounding boxes, active stroke, laser, skeleton) */}
      <canvas
        ref={dynamicCanvasRef}
        className="pointer-events-none absolute inset-0"
      />

      {/* Subtle Open-Palm Clear Flash */}
      {flashKey > 0 && (
        <div
          key={flashKey}
          className="animate-clear-flash pointer-events-none absolute inset-0 z-20 bg-white"
        />
      )}

      {/* Crisp Monospace Action Toast */}
      {toast && (
        <div
          key={toast.id}
          role="status"
          className={`animate-toast-pop pointer-events-none fixed left-1/2 top-20 z-40 rounded-full border bg-zinc-950/85 px-3.5 py-1 font-numeric text-[11px] font-medium tracking-[0.14em] shadow-xl backdrop-blur-xl ${toastToneClass}`}
        >
          {toast.text}
        </div>
      )}

      {/* Top-Left Status & Top-Right Log/Guide Buttons */}
      <StatusPill
        status={status}
        telemetry={telemetry}
        depthBrushEnabled={settings.depthBrush}
        studioMode={studioMode}
        detectorStatus={detectorStatus}
        activeObjectCount={activeObjectCount}
        activeObjectBadges={activeObjectBadges}
        spottedCount={spottedLog.length}
        logPanelOpen={logPanelOpen}
        onToggleLogPanel={() => setLogPanelOpen((prev) => !prev)}
      />

      {/* Centered Desktop Segmented Studio Mode Switcher */}
      <ModeSwitcher
        mode={studioMode}
        onChange={handleStudioModeChange}
        detectorStatus={detectorStatus}
      />

      {/* Collapsible Right-Side "Spotted Objects" Log Panel */}
      <SpottedLogPanel
        isOpen={logPanelOpen}
        onClose={() => setLogPanelOpen(false)}
        studioMode={studioMode}
        entries={spottedLog}
        onResetLog={() => {
          setSpottedLog([]);
          lastPresentLabelsRef.current.clear();
          showToast('LOG CLEARED');
        }}
        confidenceThreshold={confidenceThreshold}
        onThresholdChange={setConfidenceThreshold}
        detectionIntervalMs={detectionIntervalMs}
        onIntervalChange={setDetectionIntervalMs}
        glowIntensity={glowIntensity}
        onGlowIntensityChange={(level) => {
          setGlowIntensity(level);
          showToast(
            level === 'max' ? 'MAX CYBER GLOW' : `GLOW ${level.toUpperCase()}`,
            'cyan'
          );
        }}
        detectorStatus={detectorStatus}
        detectorError={detectorError}
        onRetryDetector={() => void ensureDetectorLoaded()}
      />

      {/* 3D Tilt Spatial Floating Dock */}
      <FloatingDock
        studioMode={studioMode}
        onStudioModeChange={handleStudioModeChange}
        settings={settings}
        onColorChange={handleColorChange}
        onBrushSizeChange={(brushSize) => setSettings((prev) => ({ ...prev, brushSize }))}
        onToggleGlow={() =>
          setSettings((prev) => {
            const next = !prev.glowEnabled;
            showToast(next ? 'GLOW ON' : 'GLOW OFF');
            return { ...prev, glowEnabled: next };
          })
        }
        onToggleLaser={() =>
          setSettings((prev) => {
            const next = !prev.laserMode;
            showToast(next ? 'LASER ON' : 'LASER OFF', next ? 'rose' : 'default');
            return { ...prev, laserMode: next };
          })
        }
        onCycleSymmetry={handleCycleSymmetry}
        onToggleMagicInk={() =>
          setSettings((prev) => {
            const next = !prev.magicInk;
            showToast(next ? 'MAGIC INK ON' : 'MAGIC INK OFF', next ? 'lime' : 'default');
            return { ...prev, magicInk: next };
          })
        }
        onToggleDepthBrush={() =>
          setSettings((prev) => {
            const next = !prev.depthBrush;
            showToast(next ? 'DEPTH BRUSH ON' : 'DEPTH BRUSH OFF', next ? 'amber' : 'default');
            return { ...prev, depthBrush: next };
          })
        }
        onToggleCyberSkeleton={() =>
          setSettings((prev) => {
            const next = !prev.cyberSkeleton;
            showToast(next ? 'CYBER SKELETON ON' : 'SKELETON MINIMAL', next ? 'cyan' : 'default');
            return { ...prev, cyberSkeleton: next };
          })
        }
        onToggleBackground={() =>
          setSettings((prev) => ({
            ...prev,
            backgroundMode: prev.backgroundMode === 'camera' ? 'studio' : 'camera',
          }))
        }
        onUndo={handleUndo}
        onRedo={handleRedo}
        onClear={() => clearCanvas(true)}
        onSnapFrame={handleSnapFrame}
        canUndo={telemetry.canUndo}
        canRedo={telemetry.canRedo}
        cameraAvailable={cameraAvailable}
        depthScale={telemetry.depthScale}
        tiltSource={tiltSource}
      />

      {/* Permission & Loading Overlay */}
      <PermissionOverlay
        status={status}
        errorMessage={errorMessage}
        onRetry={() => void initCameraAndModel()}
        onContinueStudio={handleContinueStudio}
      />
    </div>
  );
}
