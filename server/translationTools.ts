/**
 * MCP tools to translate captions into other languages with free local models
 * (server/translator.ts): burned into the video and/or saved as SRT files.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { StudioProject } from '../src/types/studio';
import {
  CAPTION_LANGUAGES,
  captionLanguageNow,
  captionsToSrt,
  chooseModel,
  cleanTranslation,
  collectCaptions,
  fallbackModel,
  findCaptionLanguage,
  readingSpeedWarnings,
  TRANSLATION_ENGINES,
  wrapTranslated,
  type CaptionLanguage,
  type ModelChoice,
  type SourceCaption,
  type TranslatedCaption,
  type TranslationEngineChoice,
} from '../src/engine/translation/captionTranslation';
import { callBrowser } from './browserBridge';
import { modelDir, translateWithModel, type TranslateBatch } from './translator';
import { slugify } from './visionTools';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});
const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

export interface LanguageResult {
  language: string;
  name: string;
  engine: string;
  model: string;
  captions: TranslatedCaption[];
  fromYou: number;
  warnings: string[];
}

/**
 * Translates the captions into one language: your own lines where given, the
 * model for the rest, trying the next model if the first cannot load.
 */
export async function translateCaptionsTo(
  captions: SourceCaption[],
  lang: CaptionLanguage,
  opts: {
    engine: TranslationEngineChoice;
    aspect: StudioProject['exportSettings']['aspectRatio'];
    glossary?: Record<string, string>;
    ownLines?: Map<string, string>;
    translate?: TranslateBatch;
    onProgress?: (m: string) => void;
  }
): Promise<LanguageResult> {
  const translate = opts.translate ?? translateWithModel;
  const own = opts.ownLines ?? new Map<string, string>();
  const need = captions.filter((c) => !own.has(c.clipId));
  let choice: ModelChoice | null = chooseModel(lang, opts.engine);
  let used = choice;
  const warnings: string[] = [];
  let out: string[] = [];
  if (need.length > 0) {
    for (;;) {
      try {
        out = await translate(
          need.map((c) => c.text),
          choice!,
          opts.onProgress
        );
        used = choice!;
        break;
      } catch (err) {
        const next: ModelChoice | null = opts.engine === 'auto' ? fallbackModel(lang, choice!) : null;
        if (!next) {
          if (warnings.length === 0) throw err;
          throw new Error(`${err instanceof Error ? err.message : String(err)} Also tried: ${warnings.join(' ')}`);
        }
        warnings.push(`${choice!.model} could not be used (${err instanceof Error ? err.message.split('.')[0] : String(err)}); used ${next.model} instead.`);
        choice = next;
      }
    }
  }
  const fromModel = new Map(need.map((c, i) => [c.clipId, out[i] ?? '']));
  const result: TranslatedCaption[] = captions.map((c) => {
    const raw = own.get(c.clipId) ?? fromModel.get(c.clipId) ?? '';
    const cleaned = cleanTranslation(raw, opts.glossary);
    return { clipId: c.clipId, start: c.start, end: c.end, text: wrapTranslated(cleaned, lang, opts.aspect, Math.max(2, c.lines)) };
  });
  const empty = result.filter((r) => !r.text);
  if (empty.length) warnings.push(`${empty.length} caption(s) came back empty: ${empty.map((e) => e.clipId).join(', ')}.`);
  const same = result.filter((r, i) => r.text && r.text.replace(/\s+/g, ' ').toLowerCase() === captions[i].text.toLowerCase());
  if (same.length > captions.length / 2 && captions.length > 1)
    warnings.push('Most lines came back unchanged (still English); try engine "m2m100" or "nllb", or pass your own lines.');
  warnings.push(...readingSpeedWarnings(result));
  if (used?.engine === 'nllb') warnings.push('NLLB-200 has a non-commercial licence (CC BY-NC 4.0): fine for personal videos, not for paid or monetised work.');
  return {
    language: lang.code,
    name: lang.name,
    engine: need.length === 0 ? 'your own lines' : used!.engine,
    model: need.length === 0 ? '-' : used!.model,
    captions: result,
    fromYou: captions.length - need.length,
    warnings,
  };
}

/** Writes an SRT file per language (and the original) and returns the paths. */
export function saveSrtFiles(
  exportDir: string,
  title: string,
  files: { language: string; captions: { start: number; end: number; text: string }[] }[],
  now = Date.now()
): Record<string, string> {
  fs.mkdirSync(exportDir, { recursive: true });
  const out: Record<string, string> = {};
  for (const f of files) {
    const p = path.join(exportDir, `${now}_captions_${slugify(title) || 'video'}_${f.language.replace(/[^\w-]/g, '')}.srt`);
    fs.writeFileSync(p, captionsToSrt(f.captions), 'utf8');
    out[f.language] = p;
  }
  return out;
}

export function registerTranslationTools(server: McpServer, exportDir: string): void {
  server.registerTool(
    'list_caption_languages',
    {
      title: 'List caption languages',
      description:
        'Lists the languages translate_captions can translate English captions into, and which free local model each uses (Opus-MT: small and fast; M2M100: one model for 100 languages; NLLB: best for rare languages, non-commercial only). Also says which language the captions show now.',
      inputSchema: {},
    },
    async () => {
      let now: unknown;
      try {
        const { project } = await callBrowser<{ project: StudioProject }>('get_project');
        const cur = captionLanguageNow(project);
        now = { burnedIn: cur.inPlace ?? 'en (original)', secondLine: cur.dual };
      } catch {
        now = 'no editor open';
      }
      return text({
        captionsShowNow: now,
        modelsSavedIn: modelDir(),
        languages: CAPTION_LANGUAGES.map((l) => {
          const c = chooseModel(l, 'auto');
          return { code: l.code, name: l.name, autoEngine: c.engine, model: c.model };
        }),
      });
    }
  );

  server.registerTool(
    'translate_captions',
    {
      title: 'Translate captions',
      description:
        'Translates the English captions (the auto captions, or the text clips you name) into other languages with a free model that runs on this computer (no API key; each model downloads once, then works offline). ' +
        'Saves an SRT file per language (plus the original English) in the exports folder for YouTube, and burns the first language into the video: ' +
        'burnIn "replace" shows the translation instead of English, keeping position, font and brand style; "dual" keeps English and adds the translation just above it; "none" only makes SRT files. ' +
        'Running it again starts from the English text, so it never translates a translation. restore_original_captions puts English back. ' +
        'Machine translation can be clumsy: read the returned lines, and if you know the language better, pass your own wording in lines (it is used as is) or fix words with glossary. ' +
        'Check the look with capture_frame (Hindi uses the bundled Devanagari fonts). To make one video per language, call it per language and export_video after each.',
      inputSchema: {
        languages: z
          .array(z.string())
          .min(1)
          .max(12)
          .default(['hi'])
          .describe('Language codes or names, e.g. ["hi", "es"] or ["Hindi", "Spanish"]. See list_caption_languages.'),
        burnIn: z.enum(['replace', 'dual', 'none']).default('replace').describe('How the first language (or burnInLanguage) appears in the video.'),
        burnInLanguage: z.string().optional().describe('Which of the languages to burn in (default: the first).'),
        engine: z
          .enum(TRANSLATION_ENGINES)
          .default('auto')
          .describe('auto: Opus-MT when the language has one, else M2M100 (both allow commercial use). nllb: best for rare languages but non-commercial.'),
        clipIds: z.array(z.string()).optional().describe('Only these text clips (default: the auto captions, else every visible text clip).'),
        glossary: z
          .record(z.string(), z.string())
          .optional()
          .describe('Replacements applied to every translation, e.g. {"वेनॉक्सल": "Venoxal"} to keep a brand name.'),
        lines: z
          .array(z.object({ clipId: z.string(), text: z.string() }))
          .optional()
          .describe('Your own translation of some or all captions for the burned-in language, by clip id (from get_timeline). Used as is instead of the model.'),
        saveSrt: z.boolean().default(true).describe('Save SRT subtitle files.'),
      },
    },
    async (args) => {
      try {
        const langs: CaptionLanguage[] = [];
        const unknownLangs: string[] = [];
        for (const l of args.languages) {
          const found = findCaptionLanguage(l);
          if (!found) unknownLangs.push(l);
          else if (!langs.includes(found)) langs.push(found);
        }
        if (langs.length === 0) throw new Error(`Unknown language(s): ${unknownLangs.join(', ')}. See list_caption_languages.`);
        const burnLang = args.burnInLanguage ? findCaptionLanguage(args.burnInLanguage) : langs[0];
        if (args.burnIn !== 'none' && (!burnLang || !langs.includes(burnLang))) {
          throw new Error('burnInLanguage must be one of the languages being translated.');
        }

        const { project } = await callBrowser<{ project: StudioProject }>('get_project');
        const { captions, unknown } = collectCaptions(project, args.clipIds);
        if (captions.length === 0) {
          throw new Error('There are no captions to translate. Add them first with auto_captions (from speech) or add_title / apply_edits add_caption.');
        }
        const own = new Map((args.lines ?? []).filter((l) => l.text.trim()).map((l) => [l.clipId, l.text]));

        const results: LanguageResult[] = [];
        for (const lang of langs) {
          results.push(
            await translateCaptionsTo(captions, lang, {
              engine: args.engine,
              aspect: project.exportSettings.aspectRatio,
              glossary: args.glossary,
              ownLines: lang === burnLang ? own : undefined,
            })
          );
        }

        let burned: unknown = 'none';
        if (args.burnIn !== 'none' && burnLang) {
          const r = results.find((x) => x.language === burnLang.code)!;
          burned = await callBrowser('apply_translated_captions', { language: r.language, captions: r.captions, mode: args.burnIn });
        }

        const srt = args.saveSrt
          ? saveSrtFiles(exportDir, project.title || 'video', [
              { language: 'en', captions },
              ...results.map((r) => ({ language: r.language, captions: r.captions })),
            ])
          : undefined;

        return text({
          translated: captions.length,
          burnedIn: args.burnIn === 'none' ? 'no (SRT only)' : { language: burnLang?.code, mode: args.burnIn, ...(burned as object) },
          srtFiles: srt,
          viewAt: srt ? '/exports (download the .srt files there)' : undefined,
          unknownClipIds: unknown.length ? unknown : undefined,
          unknownLanguages: unknownLangs.length ? unknownLangs : undefined,
          languages: results.map((r) => ({
            language: r.language,
            name: r.name,
            engine: r.engine,
            model: r.model,
            ownLinesUsed: r.fromYou || undefined,
            warnings: r.warnings.length ? r.warnings : undefined,
            lines: r.captions.map((c) => ({ clipId: c.clipId, start: c.start, text: c.text })),
          })),
          next:
            args.burnIn === 'none'
              ? 'Upload the SRT files to YouTube as subtitles.'
              : `Look at a caption with capture_frame at about ${captions[0].start + 0.3}s, then export_video.`,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'restore_original_captions',
    {
      title: 'Restore original captions',
      description: 'Puts the original (English) caption text back and removes added translation lines, as one undo step.',
      inputSchema: {},
    },
    async () => {
      try {
        return text(await callBrowser('restore_captions'));
      } catch (err) {
        return fail(err);
      }
    }
  );
}
