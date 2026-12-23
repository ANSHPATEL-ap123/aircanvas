import type { ObjectDetection } from '@tensorflow-models/coco-ssd';
import type { RawDetection } from '../types/vision';

const MAX_NUM_BOXES = 20;

let detectorInstance: ObjectDetection | null = null;
let loadPromise: Promise<ObjectDetection> | null = null;

/**
 * Lazy-loads TensorFlow.js and COCO-SSD ONLY when the user enters SCAN or HYBRID mode.
 * Dynamic imports keep the initial AirCanvas DRAW bundle instant.
 */
export async function loadObjectDetector(): Promise<ObjectDetection> {
  if (detectorInstance) return detectorInstance;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    const tf = await import('@tensorflow/tfjs');
    const cocoSsd = await import('@tensorflow-models/coco-ssd');

    try {
      await tf.setBackend('webgl');
      await tf.ready();
    } catch {
      await tf.setBackend('cpu');
      await tf.ready();
    }

    const model = await cocoSsd.load({ base: 'lite_mobilenet_v2' });
    detectorInstance = model;
    return model;
  })();

  try {
    return await loadPromise;
  } catch (err) {
    loadPromise = null;
    throw err;
  }
}

/**
 * Mirrors COCO-SSD video-space bounding box horizontally AND maps it through the exact
 * same `object-fit: cover` crop transform as the webcam preview so boxes align 1:1.
 */
export function mapBboxToMirroredViewport(
  bbox: [number, number, number, number],
  videoWidth: number,
  videoHeight: number,
  viewportWidth: number,
  viewportHeight: number
): { x: number; y: number; w: number; h: number } {
  const [rawX, rawY, rawW, rawH] = bbox;
  const mirroredVideoX = videoWidth - (rawX + rawW);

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

  const scaleX = renderW / videoWidth;
  const scaleY = renderH / videoHeight;

  return {
    x: mirroredVideoX * scaleX - offsetX,
    y: rawY * scaleY - offsetY,
    w: rawW * scaleX,
    h: rawH * scaleY,
  };
}

/**
 * Runs a throttled simultaneous multi-object COCO-SSD detection pass (up to 20 boxes).
 * Uses the user-configurable `minScore` directly so nearby/overlapping objects stay visible.
 */
export async function detectObjectsOnVideo(
  video: HTMLVideoElement,
  viewportWidth: number,
  viewportHeight: number,
  minScore: number
): Promise<RawDetection[]> {
  if (!detectorInstance) return [];
  if (video.readyState < 2 || video.videoWidth <= 0 || video.videoHeight <= 0) {
    return [];
  }

  const safeThreshold = Math.max(0.2, Math.min(0.95, minScore));
  const predictions = await detectorInstance.detect(video, MAX_NUM_BOXES, safeThreshold);
  const results: RawDetection[] = [];

  for (const pred of predictions) {
    if (pred.score < safeThreshold) continue;
    const mapped = mapBboxToMirroredViewport(
      pred.bbox,
      video.videoWidth,
      video.videoHeight,
      viewportWidth,
      viewportHeight
    );
    if (mapped.w < 10 || mapped.h < 10) continue;

    results.push({
      label: pred.class,
      score: pred.score,
      x: mapped.x,
      y: mapped.y,
      w: mapped.w,
      h: mapped.h,
    });
  }

  return results;
}
