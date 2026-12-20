/**
 * Free, local speech-to-text with OpenAI's Whisper model running in the
 * browser (Transformers.js + ONNX Runtime, WebGPU when available, otherwise
 * WebAssembly). No API key and no server cost: the model is downloaded once
 * from the Hugging Face Hub and cached by the browser.
 *
 * The library is imported lazily so it does not slow down the editor's first load.
 */
import type { TranscriptChunk } from './review/captionCues';

export const WHISPER_MODELS = {
  tiny: 'onnx-community/whisper-tiny',
  base: 'onnx-community/whisper-base',
  small: 'onnx-community/whisper-small',
} as const;
export type WhisperModelSize = keyof typeof WHISPER_MODELS;

export interface TranscribeOptions {
  model?: WhisperModelSize;
  /** Spoken language, e.g. "english", "hindi". Leave empty to auto-detect. */
  language?: string;
  /** "translate" turns any language into English text. */
  task?: 'transcribe' | 'translate';
  /** Word-level timings give tighter captions; segment timings are faster. */
  wordTimestamps?: boolean;
  onProgress?: (message: string) => void;
}

export interface TranscriptResult {
  text: string;
  chunks: TranscriptChunk[];
  model: string;
  device: string;
  seconds: number;
}

type AsrPipeline = (
  audio: Float32Array,
  options: Record<string, unknown>
) => Promise<{ text: string; chunks?: { text: string; timestamp: [number, number | null] }[] }>;

const loaded = new Map<string, Promise<{ asr: AsrPipeline; device: string }>>();

async function hasWebGpu(): Promise<boolean> {
  const gpu = (navigator as Navigator & { gpu?: { requestAdapter: () => Promise<unknown> } }).gpu;
  if (!gpu) return false;
  try {
    return !!(await gpu.requestAdapter());
  } catch {
    return false;
  }
}

async function loadPipeline(modelId: string, onProgress?: (m: string) => void) {
  let p = loaded.get(modelId);
  if (!p) {
    p = (async () => {
      onProgress?.('Loading speech model…');
      const { pipeline } = await import('@huggingface/transformers');
      const device = (await hasWebGpu()) ? 'webgpu' : 'wasm';
      let lastPct = -1;
      const progress_callback = (e: { status?: string; file?: string; progress?: number }) => {
        if (e.status === 'progress' && typeof e.progress === 'number') {
          const pct = Math.floor(e.progress / 10) * 10;
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress?.(`Downloading speech model (${e.file ?? 'weights'}) ${pct}%`);
          }
        }
      };
      const make = (dev: string) =>
        pipeline('automatic-speech-recognition', modelId, {
          device: dev as 'webgpu' | 'wasm',
          dtype: dev === 'webgpu' ? { encoder_model: 'fp32', decoder_model_merged: 'q4' } : 'q8',
          progress_callback,
        } as Record<string, unknown>) as unknown as Promise<AsrPipeline>;
      try {
        return { asr: await make(device), device };
      } catch (err) {
        if (device === 'wasm') throw err;
        onProgress?.('WebGPU failed, using WebAssembly');
        return { asr: await make('wasm'), device: 'wasm' };
      }
    })();
    loaded.set(modelId, p);
    p.catch(() => loaded.delete(modelId));
  }
  return p;
}

/** Transcribes 16 kHz mono audio. Long audio is processed in 30 s windows. */
export async function transcribeAudio(samples16k: Float32Array, options: TranscribeOptions = {}): Promise<TranscriptResult> {
  const modelId = WHISPER_MODELS[options.model ?? 'base'];
  const started = performance.now();
  let loadedModel: { asr: AsrPipeline; device: string };
  try {
    loadedModel = await loadPipeline(modelId, options.onProgress);
  } catch (err) {
    const why = err instanceof Error ? err.message : String(err);
    throw new Error(
      `Could not load the speech model ${modelId} (${why}). The first run downloads it from huggingface.co, ` +
        'so the browser needs internet once; after that it is cached and works offline.'
    );
  }
  const { asr, device } = loadedModel;
  options.onProgress?.('Listening…');
  const out = await asr(samples16k, {
    return_timestamps: options.wordTimestamps === false ? true : 'word',
    chunk_length_s: 30,
    stride_length_s: 5,
    language: options.language || null,
    task: options.task ?? 'transcribe',
  });
  return {
    text: (out.text ?? '').trim(),
    chunks: (out.chunks ?? []).map((c) => ({ text: c.text, timestamp: c.timestamp })),
    model: modelId,
    device,
    seconds: Number(((performance.now() - started) / 1000).toFixed(1)),
  };
}
