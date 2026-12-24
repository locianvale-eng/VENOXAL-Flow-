/**
 * Series mode MCP tools: save a reusable look for a channel series (shape,
 * grade, title and caption style, music mood, voice, intro/outro cards) and
 * make every episode with it, so daily videos look like one series.
 * Each series is a JSON file in series/ (VENOXAL_SERIES_DIR).
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { StudioProject } from '../src/types/studio';
import { DIRECTOR_GRADE_IDS } from '../src/engine/aiDirector';
import { mimeFromName } from '../src/engine/mediaImport';
import {
  applySeriesStyle,
  fillTemplate,
  fitMusicClip,
  newSeriesStyle,
  seriesSlug,
  styleFromProject,
  type SeriesStyle,
} from '../src/engine/series/seriesStyle';
import { TITLE_STYLE_IDS } from '../src/engine/titleStyles';
import { VIDEO_TEMPLATE_IDS } from '../src/engine/videoTemplates';
import { callBrowser } from './browserBridge';
import { exportVideoToFile } from './exportFile';
import { thumbnailBrandArgs } from './brandKit';
import { serveMediaFile } from './mediaFiles';
import { downloadMusic, MUSIC_MOOD_IDS, searchMusic } from './musicLibrary';
import { PROJECTS_DIR } from './projectFileTools';
import { runScriptToVideo, scriptToVideoShape } from './voiceoverTools';
import { saveThumbnails } from './visionTools';

const MINUTE = 60_000;

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };
const asText = (value: unknown): Content => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
});
const text = (value: unknown) => ({ content: [asText(value)] });
const fail = (err: unknown) => ({ isError: true, content: [asText(err instanceof Error ? err.message : String(err))] });
const errMsg = (err: unknown) => (err instanceof Error ? err.message : String(err));

export function seriesDir(): string {
  return path.resolve(process.env.VENOXAL_SERIES_DIR || path.join(process.cwd(), 'series'));
}

export function seriesFile(nameOrSlug: string): string {
  return path.join(seriesDir(), `${seriesSlug(nameOrSlug)}.json`);
}

export function readSeries(nameOrSlug: string): SeriesStyle {
  const file = seriesFile(nameOrSlug);
  if (!fs.existsSync(file)) {
    const known = listSeries().map((s) => s.name);
    throw new Error(`No series called "${nameOrSlug}". ${known.length ? `Saved series: ${known.join(', ')}.` : 'Save one with save_series first.'}`);
  }
  return JSON.parse(fs.readFileSync(file, 'utf8')) as SeriesStyle;
}

export function writeSeries(style: SeriesStyle): string {
  fs.mkdirSync(seriesDir(), { recursive: true });
  const file = seriesFile(style.slug);
  fs.writeFileSync(file, JSON.stringify(style, null, 2));
  return file;
}

export function listSeries(): SeriesStyle[] {
  const dir = seriesDir();
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.json'))
    .flatMap((f) => {
      try {
        return [JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')) as SeriesStyle];
      } catch {
        return [];
      }
    })
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

const cardSchema = z
  .object({
    text: z.string().min(1).max(80).describe('Big line. {series}, {n} (episode number) and {title} are filled in, e.g. "{series}" or "Day {n}".'),
    subtitle: z.string().max(80).optional().describe('Smaller second line, e.g. "Episode {n}: {title}" or "Follow for part {n}".'),
    seconds: z.number().min(0.5).max(15).default(2),
    styleId: z.enum(TITLE_STYLE_IDS).optional().describe('Title style for the card (default: the series title style).'),
    background: z.string().optional().describe('Card colour, e.g. "#111827" (default: near black).'),
  })
  .describe('A title card over the first (intro) or last (outro) seconds of every episode.');

/** Finds music for a mood (free, Openverse) and returns the downloaded file. */
async function musicForMood(mood: string, minDurationSec?: number) {
  const found = await searchMusic({ mood, count: 4, minDurationSec });
  const pick = found.results[0] ?? (await searchMusic({ mood, count: 4 })).results[0];
  if (!pick) throw new Error(`No free music found for mood "${mood}".`);
  return downloadMusic(pick.id);
}

export function registerSeriesTools(server: McpServer, exportDir: string): void {
  server.registerTool(
    'save_series',
    {
      title: 'Save a series style',
      description:
        'Saves (or updates) a reusable look for a channel series so every episode matches: shape, colour grade, title style, caption look, music mood, voice, an intro card and an outro card, the episode title format and a template for footage. ' +
        'With fromCurrentProject=true (default for a new series) it starts from the open video\'s shape, grade, title and caption style; fields you pass win. Updating keeps the episode list. ' +
        'Then make each episode with make_episode. Card texts can use {series}, {n} and {title}.',
      inputSchema: {
        name: z.string().min(1).max(60).describe('Series name, e.g. "Daily AI Tips".'),
        description: z.string().max(300).optional().describe('What the series is about and who it is for (helps you write consistent episodes later).'),
        fromCurrentProject: z.boolean().optional().describe('Take shape, grade, title and caption style from the open video. Default: true for a new series, false when updating.'),
        aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1']).optional(),
        titleStyleId: z.enum(TITLE_STYLE_IDS).optional().describe('Look of titles and the intro/outro (list_title_styles).'),
        captionStyle: z
          .object({ fontSize: z.number().min(16).max(120).optional(), y: z.number().min(5).max(95).optional(), color: z.string().optional(), backgroundColor: z.string().optional() })
          .optional(),
        grade: z.enum(DIRECTOR_GRADE_IDS as [string, ...string[]]).optional(),
        gradeIntensity: z.number().min(0).max(100).optional(),
        musicMood: z.enum(MUSIC_MOOD_IDS).optional().describe('Free music by mood for every episode ("" not allowed; leave out for none).'),
        musicVolume: z.number().min(0).max(1).optional().describe('Default 0.18 under a voice.'),
        voice: z.string().optional().describe('Voice for narrated episodes (list_voices).'),
        language: z.string().optional().describe('Default English.'),
        templateId: z.enum(VIDEO_TEMPLATE_IDS).optional().describe('Template for episodes cut from the person\'s own footage (list_templates).'),
        intro: cardSchema.optional(),
        outro: cardSchema.optional(),
        removeIntro: z.boolean().optional(),
        removeOutro: z.boolean().optional(),
        episodeTitleFormat: z.string().max(80).optional().describe('Default "{series} #{n}: {title}".'),
        nextEpisode: z.number().int().min(1).optional().describe('Number of the next episode (to continue an existing series).'),
      },
    },
    async (args) => {
      try {
        const file = seriesFile(args.name);
        const existing = fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as SeriesStyle) : undefined;
        let fromProject: Partial<SeriesStyle> = {};
        if (args.fromCurrentProject ?? !existing) {
          try {
            const { project } = await callBrowser<{ project: StudioProject }>('get_project');
            fromProject = styleFromProject(project);
          } catch (err) {
            if (args.fromCurrentProject) throw err;
          }
        }
        const given: Partial<SeriesStyle> = Object.fromEntries(
          Object.entries({
            description: args.description,
            aspectRatio: args.aspectRatio,
            titleStyleId: args.titleStyleId,
            captionStyle: args.captionStyle,
            gradeId: args.grade,
            gradeIntensity: args.gradeIntensity,
            musicMood: args.musicMood,
            musicVolume: args.musicVolume,
            voice: args.voice,
            language: args.language,
            templateId: args.templateId,
            intro: args.intro,
            outro: args.outro,
            episodeTitleFormat: args.episodeTitleFormat,
            nextEpisode: args.nextEpisode,
          }).filter(([, v]) => v !== undefined)
        );
        const merged = existing
          ? { ...existing, ...fromProject, ...given, name: args.name, updatedAt: new Date().toISOString() }
          : newSeriesStyle({ ...fromProject, ...given, name: args.name });
        if (args.removeIntro) delete merged.intro;
        if (args.removeOutro) delete merged.outro;
        const saved = writeSeries(merged as SeriesStyle);
        return text({
          savedTo: saved,
          updated: !!existing,
          series: merged,
          exampleTitle: fillTemplate(merged.episodeTitleFormat, { series: merged.name, n: merged.nextEpisode, title: 'Your Topic' }),
          next: 'make_episode({ series, title, scenes }) for a narrated episode, or import footage and make_episode({ series, title }) to style the open video.',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'list_series',
    {
      title: 'List series',
      description: 'Lists the saved series with their look, the next episode number and the episodes made so far (title, date, video file).',
      inputSchema: {},
    },
    async () => {
      const all = listSeries();
      return text({
        folder: seriesDir(),
        series: all.map((s) => ({
          name: s.name,
          description: s.description,
          nextEpisode: s.nextEpisode,
          look: {
            aspectRatio: s.aspectRatio,
            titleStyleId: s.titleStyleId,
            grade: s.gradeId,
            musicMood: s.musicMood,
            voice: s.voice,
            templateId: s.templateId,
            intro: s.intro,
            outro: s.outro,
            episodeTitleFormat: s.episodeTitleFormat,
          },
          episodes: s.episodes.slice(-10),
          episodeCount: s.episodes.length,
        })),
        message: all.length ? undefined : 'No series yet. Make one with save_series.',
      });
    }
  );

  server.registerTool(
    'make_episode',
    {
      title: 'Make a series episode',
      description:
        'Makes the next episode of a saved series in its style. With scenes: writes a narrated episode like script_to_video (free local voice in the series voice, captions, the series music mood). ' +
        'Without scenes: styles the video already in the editor (import the footage first; the series template is applied if it has one). ' +
        'Then adds the series intro and outro cards, title style, caption look, grade and shape, numbers the episode, ' +
        'exports it and a thumbnail (optional), saves the project file and records the episode in the series. Running it again on the same video replaces the cards instead of stacking them. ' +
        'Write each episode in the same voice and format as the series description (English unless asked).',
      inputSchema: {
        series: z.string().describe('Series name from list_series.'),
        title: z.string().min(1).max(80).describe('This episode\'s topic, e.g. "3 Free AI Video Tools".'),
        episodeNumber: z.number().int().min(1).optional().describe('Default: the series\' next number.'),
        scenes: scriptToVideoShape.scenes.optional().describe('Narrated episode: what is said in each scene, like script_to_video. Leave out to style the open video.'),
        endText: z.string().max(60).optional().describe('Narrated episodes: end card text (the series outro usually does this).'),
        music: z.boolean().default(true).describe('Add free music in the series mood (when it has one).'),
        export: z.boolean().default(true),
        thumbnail: z.boolean().default(true),
        thumbnailText: z.string().max(80).optional().describe('Default: the episode title.'),
        review: z.boolean().default(true).describe('Run review_video before exporting and report its issues.'),
      },
    },
    async (args) => {
      try {
        const style = readSeries(args.series);
        const n = args.episodeNumber ?? style.nextEpisode;
        const notes: string[] = [];
        const wantMusic = args.music && !!style.musicMood;
        let musicFile: string | undefined;
        let musicCredit: string | undefined;
        const report: Record<string, unknown> = { series: style.name, episode: n };

        if (args.scenes?.length) {
          if (wantMusic) {
            try {
              const m = await musicForMood(style.musicMood!);
              musicFile = m.filePath;
              if (m.credit.attributionRequired) musicCredit = m.credit.attribution;
            } catch (err) {
              notes.push(`No music added: ${errMsg(err)}`);
            }
          }
          const sv = await runScriptToVideo(
            z.object(scriptToVideoShape).parse({
              title: undefined, // the series intro card names the episode
              scenes: args.scenes,
              aspectRatio: style.aspectRatio,
              grade: style.gradeId,
              music: musicFile,
              musicVolume: style.musicVolume ?? 0.18,
              voice: style.voice,
              language: style.language,
              endText: args.endText,
              review: false,
            })
          );
          report.voice = sv.voice;
          notes.push(...((sv.notes as string[]) ?? []));
        } else {
          let musicClipId: string | undefined;
          if (wantMusic) {
            try {
              const m = await musicForMood(style.musicMood!);
              const name = path.basename(m.filePath);
              const imported = await callBrowser<{ imported?: { clipId: string }[] }>(
                'import_media',
                {
                  files: [{ url: serveMediaFile({ path: m.filePath, name, kind: 'audio', mimeType: mimeFromName(name), sizeBytes: 0 }), name, mimeType: mimeFromName(name) }],
                  placement: { track: 'audio', startTime: 0 },
                },
                3 * MINUTE
              );
              musicClipId = imported.imported?.[0]?.clipId;
              if (m.credit.attributionRequired) musicCredit = m.credit.attribution;
            } catch (err) {
              notes.push(`No music added: ${errMsg(err)}`);
            }
          }
          if (style.templateId) {
            try {
              const t = await callBrowser<Record<string, unknown>>(
                'apply_template',
                { templateId: style.templateId, endText: '', beatSync: true, musicClipId },
                3 * MINUTE
              );
              report.template = { id: style.templateId, durationSec: t.durationSec ?? t.projectDurationSec };
            } catch (err) {
              notes.push(`Template not applied: ${errMsg(err)}`);
            }
          } else if (musicClipId) {
            // Without a template, loop or trim the music to the video.
            const { project } = await callBrowser<{ project: StudioProject }>('get_project');
            const body = project.tracks
              .filter((t) => t.type === 'video' || t.type === 'overlay' || t.label === 'Voiceover')
              .flatMap((t) => t.clips)
              .reduce((m, c) => Math.max(m, c.startTime + c.duration), 0);
            const fitted = fitMusicClip(project, musicClipId, body || project.duration, style.musicVolume ?? 0.18);
            await callBrowser('load_project', { project: fitted });
          }
        }

        const { project } = await callBrowser<{ project: StudioProject }>('get_project');
        const applied = applySeriesStyle(project, style, { episodeNumber: n, episodeTitle: args.title });
        await callBrowser('load_project', { project: applied.project });
        report.title = applied.title;
        report.durationSec = applied.project.duration;
        report.applied = applied.changes;

        if (args.review) {
          try {
            const { image: _img, issues, ...rep } = await callBrowser<Record<string, unknown> & { issues?: unknown[] }>(
              'review_video',
              { sampleFps: 1, frames: true, audio: true, sheet: false },
              10 * MINUTE
            );
            report.review = { ...rep, issues: (issues ?? []).slice(0, 10) };
          } catch (err) {
            notes.push(`Review failed: ${errMsg(err)}`);
          }
        }

        const base = `series_${style.slug}_ep${String(n).padStart(3, '0')}`;
        const projDir = path.join(PROJECTS_DIR, 'series', style.slug);
        fs.mkdirSync(projDir, { recursive: true });
        const projectFile = path.join(projDir, `${base}.json`);
        fs.writeFileSync(projectFile, JSON.stringify(applied.project, null, 2));
        report.project = projectFile;

        let video: string | undefined;
        if (args.export) {
          const file = await exportVideoToFile(exportDir, { baseName: base });
          video = file.savedTo;
          report.video = video;
        }
        if (args.thumbnail) {
          try {
            const res = await callBrowser<{ files: { size: string; base64: string }[] }>(
              'make_thumbnail',
              {
                title: args.thumbnailText ?? args.title,
                sizes: style.aspectRatio === '9:16' ? ['vertical'] : ['youtube'],
                styleId: style.titleStyleId,
                brand: thumbnailBrandArgs(),
              },
              10 * MINUTE
            );
            report.thumbnails = saveThumbnails(exportDir, base, res.files);
          } catch (err) {
            notes.push(`Thumbnail failed: ${errMsg(err)}`);
          }
        }

        // Record the episode.
        const fresh = readSeries(style.slug);
        const others = fresh.episodes.filter((e) => e.number !== n);
        fresh.episodes = [...others, { number: n, title: args.title, madeAt: new Date().toISOString(), video, project: projectFile }].sort((a, b) => a.number - b.number);
        fresh.nextEpisode = Math.max(fresh.nextEpisode, n + 1);
        fresh.updatedAt = new Date().toISOString();
        writeSeries(fresh);

        return text({
          ...report,
          musicCredit,
          nextEpisode: fresh.nextEpisode,
          notes,
          next: args.export
            ? 'Watch it on /exports. Fix issues with apply_edits and export_video again if needed.'
            : 'Check with contact_sheet, then export_video.',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );
}
