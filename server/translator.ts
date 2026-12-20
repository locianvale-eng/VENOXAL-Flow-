/**
 * Free, local text translation with Transformers.js in Node (ONNX Runtime on
 * the CPU). Models are downloaded once from the Hugging Face Hub into
 * ~/.venoxal/models (or VENOXAL_MODEL_DIR) and then work offline. No API key.
 *
 * Opus-MT (one small model per language pair, ~75 MB), M2M100 (one model,
 * 100 languages, ~500 MB) and NLLB-200 (200 languages, ~600 MB, non-commercial
 * licence) are supported; see src/engine/translation/captionTranslation.ts.
 */
import os from 'os';
import path from 'path';
import type { ModelChoice } from '../src/engine/translation/captionTranslation';

type TranslatorFn = (
  texts: string | string[],
  options?: Record<string, unknown>
) => Promise<Array<{ translation_text: string }> | { translation_text: string }>;

export function modelDir(): string {
  return path.resolve(process.env.VENOXAL_MODEL_DIR || path.join(os.homedir(), '.venoxal', 'models'));
}

const loaded = new Map<string, Promise<TranslatorFn>>();

async function loadTranslator(model: string, onProgress?: (m: string) => void): Promise<TranslatorFn> {
  let p = loaded.get(model);
  if (!p) {
    p = (async () => {
      const { pipeline, env } = await import('@huggingface/transformers');
      env.cacheDir = modelDir();
      env.allowLocalModels = false;
      let lastPct = -1;
      const progress_callback = (e: { status?: string; file?: string; progress?: number }) => {
        if (e.status === 'progress' && typeof e.progress === 'number') {
          const pct = Math.floor(e.progress / 25) * 25;
          if (pct !== lastPct) {
            lastPct = pct;
            onProgress?.(`Downloading ${model} (${e.file ?? 'weights'}) ${pct}%`);
          }
        }
      };
      const fn = await pipeline('translation', model, { dtype: 'q8', progress_callback } as Record<string, unknown>);
      return fn as unknown as TranslatorFn;
    })();
    loaded.set(model, p);
    p.catch(() => loaded.delete(model));
  }
  return p;
}

/** Turns a model load error into advice the person can act on. */
export function explainLoadError(model: string, err: unknown): Error {
  const why = err instanceof Error ? err.message : String(err);
  return new Error(
    `Could not load the translation model ${model} (${why}). The first use downloads it from huggingface.co into ${modelDir()}, ` +
      'so this computer needs internet once; after that it works offline.'
  );
}

export type TranslateBatch = (texts: string[], choice: ModelChoice, onProgress?: (m: string) => void) => Promise<string[]>;

const cache = new Map<string, string>();

/** Translates English lines with a local model, a few at a time, remembering earlier results. */
export const translateWithModel: TranslateBatch = async (texts, choice, onProgress) => {
  let fn: TranslatorFn;
  try {
    fn = await loadTranslator(choice.model, onProgress);
  } catch (err) {
    throw explainLoadError(choice.model, err);
  }
  const key = (t: string) => `${choice.model}|${choice.tgtLang ?? ''}|${t}`;
  const todo = [...new Set(texts.filter((t) => !cache.has(key(t))))];
  const options: Record<string, unknown> = { max_new_tokens: 256 };
  if (choice.srcLang) options.src_lang = choice.srcLang;
  if (choice.tgtLang) options.tgt_lang = choice.tgtLang;
  const batchSize = 8;
  for (let i = 0; i < todo.length; i += batchSize) {
    const batch = todo.slice(i, i + batchSize);
    onProgress?.(`Translating ${Math.min(todo.length, i + batch.length)}/${todo.length}`);
    const out = await fn(batch, options);
    const list = Array.isArray(out) ? out : [out];
    batch.forEach((t, j) => cache.set(key(t), (list[j]?.translation_text ?? '').trim()));
  }
  return texts.map((t) => cache.get(key(t)) ?? '');
};
