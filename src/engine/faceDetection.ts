/**
 * Free, offline face detection with Google's MediaPipe (Apache 2.0). The
 * WebAssembly runtime ships with the app (from the npm package) and the small
 * BlazeFace model is bundled in public/models, so nothing is downloaded and no
 * API key is needed. Loaded only when a tool first needs it.
 */
import type { FaceDetector } from '@mediapipe/tasks-vision';
import wasmLoaderUrl from '@mediapipe/tasks-vision/vision_wasm_internal.js?url';
import wasmBinaryUrl from '@mediapipe/tasks-vision/vision_wasm_internal.wasm?url';

export interface DetectedFace {
  /** Centre and size, 0-1 of the image. */
  cx: number;
  cy: number;
  w: number;
  h: number;
  score: number;
}

/** Full range finds faces down to ~5 m away (wide shots); short range is the selfie model, kept as a fallback. */
const MODEL_URLS = ['/models/blaze_face_full_range.tflite', '/models/blaze_face_short_range.tflite'];

let detectorPromise: Promise<FaceDetector> | null = null;

async function createDetector(): Promise<FaceDetector> {
  const { FaceDetector } = await import('@mediapipe/tasks-vision');
  const fileset = { wasmLoaderPath: wasmLoaderUrl, wasmBinaryPath: wasmBinaryUrl };
  const make = (model: string, delegate: 'GPU' | 'CPU') =>
    FaceDetector.createFromOptions(fileset, {
      baseOptions: { modelAssetPath: model, delegate },
      runningMode: 'IMAGE',
      minDetectionConfidence: 0.5,
    });
  let lastError: unknown;
  for (const model of MODEL_URLS) {
    // Headless browsers often have no WebGL; the CPU path always works.
    for (const delegate of ['GPU', 'CPU'] as const) {
      try {
        return await make(model, delegate);
      } catch (err) {
        lastError = err;
      }
    }
  }
  throw lastError;
}

export function getFaceDetector(): Promise<FaceDetector> {
  if (!detectorPromise) {
    detectorPromise = createDetector().catch((err) => {
      detectorPromise = null;
      throw new Error(`Face detection could not start: ${err instanceof Error ? err.message : String(err)}`);
    });
  }
  return detectorPromise;
}

/**
 * Faces in a canvas. The short-range model is tuned for faces that fill a
 * good part of the picture, so the frame is also checked in two overlapping
 * halves to find smaller faces in wide shots.
 */
export async function detectFaces(canvas: HTMLCanvasElement): Promise<DetectedFace[]> {
  const detector = await getFaceDetector();
  const W = canvas.width;
  const H = canvas.height;
  const toFaces = (source: HTMLCanvasElement, ox: number, oy: number): DetectedFace[] =>
    detector.detect(source).detections.flatMap((d) => {
      const b = d.boundingBox;
      if (!b) return [];
      return [
        {
          cx: (ox + b.originX + b.width / 2) / W,
          cy: (oy + b.originY + b.height / 2) / H,
          w: b.width / W,
          h: b.height / H,
          score: d.categories[0]?.score ?? 0.5,
        },
      ];
    });

  let faces = toFaces(canvas, 0, 0);
  if (faces.length === 0 && W > H * 1.2) {
    // Wide shot: look at the left and right parts on their own (bigger faces for the model).
    const half = Math.round(W * 0.6);
    const part = document.createElement('canvas');
    part.width = half;
    part.height = H;
    const ctx = part.getContext('2d');
    if (ctx) {
      for (const ox of [0, W - half]) {
        ctx.clearRect(0, 0, half, H);
        ctx.drawImage(canvas, ox, 0, half, H, 0, 0, half, H);
        faces = faces.concat(toFaces(part, ox, 0));
      }
      faces = dedupe(faces);
    }
  }
  return faces;
}

function dedupe(faces: DetectedFace[]): DetectedFace[] {
  const out: DetectedFace[] = [];
  for (const f of faces.sort((a, b) => b.score - a.score)) {
    if (!out.some((o) => Math.abs(o.cx - f.cx) < (o.w + f.w) / 3 && Math.abs(o.cy - f.cy) < (o.h + f.h) / 3)) out.push(f);
  }
  return out;
}
