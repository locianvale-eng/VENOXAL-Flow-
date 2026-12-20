/**
 * MCP tools that turn one long video into many Shorts / Reels:
 *  - find_shorts: listens to the whole video (free in-browser Whisper),
 *    scores every possible 15-60 s stretch and returns the best moments;
 *  - make_shorts: for each moment cuts a vertical project, follows the
 *    speaker's face, adds captions and a hook title, exports the video and a
 *    cover thumbnail, then puts the long video back in the editor.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { StudioProject } from '../src/types/studio';
import type { TranscriptWord } from '../src/engine/review/captionCues';
import { findShortMoments, type EnergyPoint, type ShortMoment } from '../src/engine/shorts/shortMoments';
import { buildShortProject } from '../src/engine/shorts/shortProject';
import { TITLE_STYLE_IDS } from '../src/engine/titleStyles';
import { callBrowser } from './browserBridge';
import { exportVideoToFile } from './exportFile';
import { thumbnailBrandArgs } from './brandKit';
import { PROJECTS_DIR } from './projectFileTools';
import { saveThumbnails, slugify } from './visionTools';

const MINUTE = 60_000;

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
const asText = (value: unknown): Content => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
});
const fail = (err: unknown) => ({ isError: true, content: [asText(err instanceof Error ? err.message : String(err))] });
const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

export interface ShortsAnalysis {
  projectId: string;
  durationSec: number;
  words: TranscriptWord[];
  energy: EnergyPoint[];
  model: string;
}

/** Last transcript per project, so make_shorts does not listen to the long video twice. */
const analyses = new Map<string, ShortsAnalysis>();
const analysisKey = (projectId: string, duration: number) => `${projectId}@${Math.round(duration * 10)}`;

export function parseAnalysis(raw: {
  projectId: string;
  durationSec: number;
  words: [number, number, string][];
  energy: [number, number][];
  model: string;
}): ShortsAnalysis {
  return {
    projectId: raw.projectId,
    durationSec: raw.durationSec,
    words: raw.words.map(([start, end, text]) => ({ start, end, text })),
    energy: raw.energy.map(([time, rmsDb]) => ({ time, rmsDb })),
    model: raw.model,
  };
}

async function analyze(project: { id: string; duration: number }, args: { model?: string; language?: string; fresh?: boolean }): Promise<ShortsAnalysis> {
  const key = analysisKey(project.id, project.duration);
  const cached = analyses.get(key);
  if (cached && !args.fresh && (!args.model || cached.model.endsWith(`whisper-${args.model}`))) return cached;
  // About real time on a laptop with the base model; allow long videos.
  const timeout = Math.max(10 * MINUTE, Math.min(120 * MINUTE, project.duration * 2_000));
  const raw = await callBrowser<Parameters<typeof parseAnalysis>[0]>('shorts_analyze', { model: args.model, language: args.language }, timeout);
  const parsed = parseAnalysis(raw);
  analyses.set(key, parsed);
  return parsed;
}

function stamp(): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

const fmt = (t: number) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;

const listenArgs = {
  model: z
    .enum(['tiny', 'base', 'small'])
    .optional()
    .describe('Speech model (free, runs in the browser). Default base; tiny is fastest for videos over ~20 minutes, small is most accurate. A transcript made earlier is reused.'),
  language: z.string().optional().describe('Spoken language, e.g. "english" or "hindi". Default: detect.'),
};

const captionStyleSchema = z
  .object({
    fontSize: z.number().min(16).max(120).optional(),
    y: z.number().min(5).max(95).optional().describe('Vertical centre, 0-100 % (default 72 on 9:16, above the phone buttons).'),
    color: z.string().optional(),
    backgroundColor: z.string().optional(),
  })
  .optional();

export function registerShortsTools(server: McpServer, exportDir: string): void {
  server.registerTool(
    'find_shorts',
    {
      title: 'Find the best moments for Shorts',
      description:
        'For a LONG video in the editor (a podcast, talk, vlog, stream): transcribes all the speech with free in-browser Whisper and the loudness, then scores every stretch that starts and ends on a full sentence ' +
        '(strong opening line such as a question, a number or a bold claim; lively pace; few pauses and filler words; a complete ending; more energy than the rest) and returns the best non-overlapping moments with start/end, score, reasons, the opening line, the text and a suggested hook, ' +
        'plus one picture of the first frame of each. Read the texts: drop weak ones, nudge start/end to whole sentences, and write a short punchy hook (3-7 words, English unless asked) for each, then call make_shorts. ' +
        'Listening takes about as long as the video (the transcript is kept for make_shorts).',
      inputSchema: {
        count: z.number().int().min(1).max(10).default(8).describe('How many moments to return (ask for a few more than you will make, then choose).'),
        minSeconds: z.number().min(5).max(120).default(15),
        maxSeconds: z.number().min(10).max(180).default(60).describe('YouTube Shorts allow up to 3 minutes, but 20-60 s works best.'),
        targetSeconds: z.number().min(5).max(180).default(35).describe('Length that scores best.'),
        ...listenArgs,
        fresh: z.boolean().default(false).describe('Listen again even if this video was transcribed before.'),
      },
    },
    async (args) => {
      try {
        const { project } = await callBrowser<{ project: StudioProject }>('get_project');
        const a = await analyze({ id: project.id, duration: project.duration }, args);
        if (!a.words.length) return { content: [asText({ moments: [], message: 'No speech was found in the video, so there is nothing to pick moments from. For music or action videos, pick moments by eye with contact_sheet and pass them to make_shorts.' })] };
        const moments = findShortMoments(a.words, a.energy, {
          count: args.count,
          minSeconds: args.minSeconds,
          maxSeconds: Math.max(args.maxSeconds, args.minSeconds + 1),
          targetSeconds: args.targetSeconds,
        });
        const content: Content[] = [
          asText({
            video: { title: project.title, durationSec: a.durationSec, words: a.words.length, model: a.model },
            moments: moments.map((m) => ({ ...m, at: `${fmt(m.start)}-${fmt(m.end)}` })),
            next: 'Pick 5-10, write a hook for each, then make_shorts({ shorts: [{ start, end, hook }] }).',
          }),
        ];
        if (moments.length) {
          try {
            const sheet = await callBrowser<{ image: { base64: string; mimeType: string } }>(
              'contact_sheet',
              { times: moments.map((m) => Math.min(a.durationSec, m.start + 0.5)), columns: Math.min(4, moments.length) },
              3 * MINUTE
            );
            content.push({ type: 'image', data: sheet.image.base64, mimeType: sheet.image.mimeType });
          } catch {
            /* the picture is a bonus */
          }
        }
        return { content };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'make_shorts',
    {
      title: 'Make Shorts from the long video',
      description:
        'Turns moments of the long video in the editor into finished vertical Shorts / Reels, one after another: cuts the moment, makes it 9:16 and follows the speaker\'s face (auto_reframe), ' +
        'adds captions of the spoken words and a hook title at the top for the first seconds, exports each video and a vertical cover thumbnail (with the hook) to the exports folder, and saves each Short as a project file. ' +
        'At the end the long video is put back in the editor. Leave out shorts to use the top find_shorts picks. ' +
        'Each Short takes a few minutes (export is the slow part); for 8-10 Shorts call it 2-3 at a time. Watch one result with open_project + contact_sheet if unsure.',
      inputSchema: {
        shorts: z
          .array(
            z.object({
              start: z.number().min(0).describe('Seconds in the long video.'),
              end: z.number().min(0),
              hook: z.string().max(80).optional().describe('On-screen hook for the first seconds, 3-7 words. Also the thumbnail text.'),
              title: z.string().max(100).optional().describe('Name for the file and project (default: the hook).'),
            })
          )
          .max(10)
          .optional(),
        count: z.number().int().min(1).max(10).default(5).describe('Without shorts: how many top moments to make.'),
        reframe: z.boolean().default(true).describe('Follow faces into 9:16 (auto_reframe).'),
        follow: z.enum(['auto', 'face', 'motion', 'center']).default('auto'),
        aspectRatio: z.enum(['9:16', '1:1']).default('9:16'),
        captions: z.boolean().default(true),
        captionStyle: captionStyleSchema,
        captionMaxLines: z.number().int().min(1).max(2).optional(),
        hookStyleId: z.enum(TITLE_STYLE_IDS).default('clean-title').describe('Title style of the hook (list_title_styles).'),
        hookSeconds: z.number().min(1).max(10).default(3),
        export: z.boolean().default(true).describe('Export each Short. false only builds and saves the project files.'),
        thumbnail: z.boolean().default(true).describe('Make a vertical cover image with the hook.'),
        thumbnailStyleId: z.enum(TITLE_STYLE_IDS).default('desi-pop'),
        review: z.boolean().default(false).describe('Run a quick review_video on each Short and report its issues.'),
        keepLast: z.boolean().default(false).describe('Leave the last Short open in the editor instead of putting the long video back.'),
        ...listenArgs,
      },
    },
    async (args) => {
      let source: StudioProject;
      try {
        source = (await callBrowser<{ project: StudioProject }>('get_project')).project;
      } catch (err) {
        return fail(err);
      }
      const batch = stamp();
      const results: Record<string, unknown>[] = [];
      const notes: string[] = [];
      let restored = false;
      try {
        // Keep a copy of the long project, in case anything goes wrong.
        const projDir = path.join(PROJECTS_DIR, `shorts_${batch}`);
        fs.mkdirSync(projDir, { recursive: true });
        const sourceFile = path.join(projDir, '00_long_video.json');
        fs.writeFileSync(sourceFile, JSON.stringify(source, null, 2));

        let analysis: ShortsAnalysis | undefined;
        if (args.captions || !args.shorts?.length) {
          try {
            analysis = await analyze({ id: source.id, duration: source.duration }, args);
          } catch (err) {
            if (!args.shorts?.length) throw err;
            notes.push(`Could not transcribe, so the Shorts have no captions: ${errMsg(err)}`);
          }
        }
        let picks: { start: number; end: number; hook?: string; title?: string }[] = args.shorts ?? [];
        if (!picks.length) {
          const moments: ShortMoment[] = analysis ? findShortMoments(analysis.words, analysis.energy, { count: args.count }) : [];
          if (!moments.length) throw new Error('No moments with speech were found. Pass shorts: [{ start, end, hook }] chosen by eye.');
          picks = moments.map((m) => ({ start: m.start, end: m.end, hook: m.suggestedHook }));
          notes.push('Used find_shorts picks with suggested hooks; your own hooks are usually better.');
        }

        for (let i = 0; i < picks.length; i++) {
          const p = picks[i];
          const n = String(i + 1).padStart(2, '0');
          const name = (p.title ?? p.hook ?? `Short ${i + 1}`).trim();
          const base = `shorts_${batch}_${n}_${slugify(name)}`;
          const out: Record<string, unknown> = { short: i + 1, start: p.start, end: p.end, hook: p.hook };
          try {
            if (p.end <= p.start) throw new Error('end must be after start.');
            const short = buildShortProject(source, p, {
              id: `${source.id}_short_${batch}_${n}`,
              title: name,
              aspectRatio: args.aspectRatio,
              words: analysis?.words,
              captions: args.captions,
              captionStyle: args.captionStyle,
              captionMaxLines: args.captionMaxLines as 1 | 2 | undefined,
              hook: p.hook,
              hookStyleId: args.hookStyleId,
              hookSeconds: args.hookSeconds,
            });
            out.durationSec = short.duration;
            await callBrowser('load_project', { project: short });
            if (args.reframe) {
              const { image: _img, ...rep } = await callBrowser<Record<string, unknown>>(
                'auto_reframe',
                { aspectRatio: args.aspectRatio, follow: args.follow },
                15 * MINUTE
              );
              out.reframe = { verdict: rep.verdict, clips: rep.clips };
            }
            // Save after the reframe, so reopening the file gives the finished Short.
            const { project: finished } = await callBrowser<{ project: StudioProject }>('get_project');
            const projectFile = path.join(projDir, `${n}_${slugify(name)}.json`);
            fs.writeFileSync(projectFile, JSON.stringify(finished, null, 2));
            out.project = projectFile;
            if (args.review) {
              const { image: _img, issues, ...rep } = await callBrowser<Record<string, unknown> & { issues?: unknown[] }>(
                'review_video',
                { sampleFps: 1, frames: true, audio: true, sheet: false },
                10 * MINUTE
              );
              out.review = { ...rep, issues: (issues ?? []).slice(0, 8) };
            }
            if (args.export) {
              const file = await exportVideoToFile(exportDir, { baseName: base });
              out.video = file.savedTo;
              out.sizeMB = Number((file.sizeBytes / 1024 / 1024).toFixed(1));
            }
            if (args.thumbnail) {
              const thumbTitle = (p.hook ?? name).trim();
              const res = await callBrowser<{ files: { size: string; base64: string }[] }>(
                'make_thumbnail',
                { title: thumbTitle, sizes: ['vertical'], styleId: args.thumbnailStyleId, uppercase: true, placement: 'auto', enhance: true, brand: thumbnailBrandArgs() },
                10 * MINUTE
              );
              out.thumbnails = saveThumbnails(exportDir, `${base}`, res.files);
            }
            out.ok = true;
          } catch (err) {
            out.ok = false;
            out.error = errMsg(err);
          }
          results.push(out);
        }

        if (!args.keepLast) {
          await callBrowser('load_project', { project: source });
          restored = true;
        }
        const made = results.filter((r) => r.ok).length;
        return {
          content: [
            asText({
              made,
              failed: results.length - made,
              shorts: results,
              longVideoBackup: sourceFile,
              exportsFolder: exportDir,
              viewAt: '/exports (also on a phone with npm run share)',
              editorNow: restored ? 'the long video again' : 'the last Short',
              notes,
              next: 'Open a Short with open_project to check it (contact_sheet, review_video), fix and export_video again if needed.',
            }),
          ],
        };
      } catch (err) {
        if (!restored && !args.keepLast) {
          await callBrowser('load_project', { project: source }).catch(() => {});
        }
        return fail(err);
      }
    }
  );
}
