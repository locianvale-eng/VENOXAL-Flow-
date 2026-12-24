/**
 * MCP tools for spoken videos: list the free voices, add a voiceover from a
 * script, and build a whole narrated video from a script (script_to_video).
 * The voice is made on this computer (server/tts/), so it costs nothing.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { DIRECTOR_GRADE_IDS, DIRECTOR_TRANSITIONS } from '../src/engine/aiDirector';
import { checkScenes, type Order } from '../src/engine/scenes/presets';
import { layoutVoiceLines, splitScript } from '../src/engine/voiceover';
import { callBrowser } from './browserBridge';
import { resolveMediaPath, serveMediaFile } from './mediaFiles';
import { engineStatus, installedPiperVoices, resolveVoice, speakLine, systemVoices, TTS_ENGINES, voicesDir, type ResolvedVoice } from './tts/engines';
import { PIPER_VOICES } from './tts/voices';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

const MINUTE = 60_000;

export function voiceoverDir(): string {
  return path.resolve(process.env.VENOXAL_VOICEOVER_DIR || path.join(process.cwd(), 'voiceovers'));
}

const voiceArgs = {
  language: z.string().optional().describe('Language of the script. Default English; "hindi" for a Hindi voice (a script in Devanagari letters is also spoken in Hindi).'),
  voice: z
    .string()
    .optional()
    .describe('Voice name from list_voices: a Piper voice such as "en_US-lessac-medium", or a Windows/macOS voice name. Default: a natural English voice.'),
  gender: z.enum(['female', 'male']).optional().describe('Preferred voice gender when no voice is named.'),
  engine: z.enum(TTS_ENGINES).default('auto').describe('auto: Piper if installed, else the computer\'s own voice.'),
  speed: z.number().min(0.5).max(2).default(1).describe('Speaking speed, 1 = normal.'),
};

interface SpokenLine {
  text: string;
  file: string;
  durationSec: number;
}

/** Speaks lines one by one into a fresh folder under voiceovers/. */
async function speakLines(lines: string[], v: ResolvedVoice, speed: number, folderName: string): Promise<SpokenLine[]> {
  const dir = path.join(voiceoverDir(), folderName);
  fs.mkdirSync(dir, { recursive: true });
  const out: SpokenLine[] = [];
  for (let i = 0; i < lines.length; i++) {
    const file = path.join(dir, `line_${String(i + 1).padStart(3, '0')}.wav`);
    const res = await speakLine(lines[i], file, v, speed);
    out.push({ text: lines[i], file: res.file, durationSec: res.durationSec });
  }
  return out;
}

function servedWav(file: string): { url: string; name: string; mimeType: string } {
  const name = path.basename(file);
  const url = serveMediaFile({ path: file, name, kind: 'audio', mimeType: 'audio/wav', sizeBytes: fs.statSync(file).size });
  return { url, name, mimeType: 'audio/wav' };
}

function stampFolder(prefix: string): string {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${prefix}_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

function servedMedia(p: string) {
  const media = resolveMediaPath(p);
  return { url: serveMediaFile(media), name: media.name, mimeType: media.mimeType, kind: media.kind };
}

/** photos inside a ready-made scene: file paths become links the editor can load */
export function servedImages(x: unknown): unknown {
  if (Array.isArray(x)) return x.map(servedImages);
  if (!x || typeof x !== 'object') return x;
  return Object.fromEntries(Object.entries(x).map(([k, v]) => [k, k === 'image' && typeof v === 'string' && !/^(https?|data|blob):/.test(v) ? servedMedia(v).url : servedImages(v)]));
}

export function registerVoiceoverTools(server: McpServer): void {
  server.registerTool(
    'list_voices',
    {
      title: 'List voices',
      description:
        'Lists the free voices this computer can use for voiceovers: Piper neural voices (English, plus Hindi; downloaded once, then offline) and the computer\'s own voices, plus which engines are installed and how to add a missing one.',
      inputSchema: {},
    },
    async () => {
      try {
        const [engines, installed, system] = await Promise.all([engineStatus(), installedPiperVoices(), systemVoices().catch(() => [])]);
        return text({
          engines,
          piperVoices: PIPER_VOICES.map((v) => ({ ...v, downloaded: installed.includes(v.id) })),
          otherDownloadedPiperVoices: installed.filter((id) => !PIPER_VOICES.some((v) => v.id === id)),
          systemVoices: system,
          voicesFolder: voicesDir(),
          tip: 'Voiceovers are English by default. For a Hindi voice pass language "hindi" and write the script in Devanagari (हिंदी).',
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'add_voiceover',
    {
      title: 'Add voiceover',
      description:
        'Speaks a script you write with a free voice on this computer (no API key, no cost) and puts it on a "Voiceover" audio track, one clip per sentence, as ONE undo step. ' +
        'Also adds captions of the exact spoken words (no speech recognition needed) and lowers the music under the voice. ' +
        'Running it again replaces the earlier voiceover. Returns each line\'s start time and length, so you can time cuts and text to the words. ' +
        'Write the script in English unless the user asks for another language. Then check with review_video.',
      inputSchema: {
        script: z.string().min(1).max(100_000).describe('What to say. Each sentence becomes one voice clip; a blank line or new line also starts a new clip.'),
        ...voiceArgs,
        startTime: z.number().min(0).default(0).describe('Timeline seconds where the voice starts.'),
        pauseBetweenLines: z.number().min(0).max(3).default(0.25).describe('Seconds of silence between sentences.'),
        captions: z.boolean().default(true).describe('Add captions of the spoken words.'),
        captionMaxLines: z.number().int().min(1).max(2).optional().describe('1 for punchy one-line captions.'),
        musicVolume: z
          .number()
          .min(0)
          .max(1)
          .optional()
          .default(0.2)
          .describe('Volume for the other sound (music, video sound) under the voice. 1 leaves it as it is.'),
        replace: z.boolean().default(true).describe('Remove an earlier voiceover and its captions first.'),
      },
    },
    async (args) => {
      try {
        const lines = splitScript(args.script);
        if (lines.length === 0) throw new Error('The script has no words to say.');
        const v = await resolveVoice(args, args.script);
        const spoken = await speakLines(lines, v, args.speed, stampFolder('voiceover'));
        const timings = layoutVoiceLines(
          spoken.map((s) => s.durationSec),
          args.startTime,
          args.pauseBetweenLines
        );
        const res = await callBrowser<Record<string, unknown>>(
          'place_voiceover',
          {
            lines: spoken.map((s, i) => ({ ...servedWav(s.file), text: s.text, start: timings[i].start, duration: timings[i].duration })),
            options: {
              replace: args.replace,
              captions: args.captions,
              captionMaxLines: args.captionMaxLines,
              duckOthersTo: args.musicVolume >= 1 ? undefined : args.musicVolume,
            },
          },
          3 * MINUTE
        );
        return text({
          engine: v.engine,
          voice: v.voice || '(system default)',
          language: v.language,
          lines: spoken.map((s, i) => ({ text: s.text, startSec: timings[i].start, durationSec: timings[i].duration })),
          savedIn: path.dirname(spoken[0].file),
          ...res,
          notes: [...v.notes, ...((res.notes as string[]) ?? [])],
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'script_to_video',
    {
      title: 'Script to video',
      description:
        'Builds a complete narrated video from a script in ONE step (one undo step). Use it when the user gives an idea or a single line: ' +
        'YOU write the script as scenes (each with what is said and, if you have them, the user\'s photos or clips for it; in English unless the user asks for another language), ' +
        'then this tool records the voiceover with a free local voice, times every scene to its words, lays out the pictures (gentle zoom on photos, ' +
        'a colour background when a scene has none), adds the title, on-screen headlines, captions of the spoken words and music under the voice, ' +
        'sets the shape (9:16 for Reels/Shorts), grade and transitions, and finally runs review_video. ' +
        'It replaces the whole timeline. Fix anything the review lists with apply_edits, check with contact_sheet, then export_video.',
      inputSchema: scriptToVideoShape,
    },
    async (args) => {
      try {
        return text(await runScriptToVideo(args));
      } catch (err) {
        return fail(err);
      }
    }
  );
}

export const scriptToVideoShape = {
  idea: z.string().max(300).optional().describe('The user\'s one-line idea, for the record.'),
  title: z.string().max(80).optional().describe('Title shown at the start.'),
  scenes: z
    .array(
      z.object({
        narration: z.string().min(1).max(1500).describe('What the voice says in this scene (1-3 short sentences works best).'),
        scene: z.record(z.string(), z.any()).optional().describe('Ready-made scene instead of media: a short order such as {"use":"map.route","from":"India","to":"Dubai"}. list_scenes shows all of them.'),
        media: z.array(z.string()).max(8).optional().describe('Video or photo files for this scene (absolute paths, "~" allowed), shown one after another.'),
        onScreenText: z.string().max(80).optional().describe('Short headline on screen during the scene.'),
        holdAfter: z.number().min(0).max(5).optional().describe('Extra seconds of picture after the last word.'),
      })
    )
    .min(1)
    .max(400),
  look: z.string().optional().describe('Look of the ready-made scenes: midnight, earth, daylight, vintage, neon or news.'),
  music: z.string().optional().describe('Music file (path). It loops if shorter than the video and plays quietly under the voice.'),
  musicVolume: z.number().min(0).max(1).default(0.18),
  aspectRatio: z.enum(['9:16', '16:9', '1:1', '2.39:1']).default('9:16').describe('9:16 for Reels / Shorts / TikTok, 16:9 for YouTube, 1:1 for a square post.'),
  resolution: z.enum(['720p', '1080p', '2K', '4K']).default('1080p'),
  frameRate: z.union([z.literal(24), z.literal(30), z.literal(60)]).default(30),
  grade: z.enum(DIRECTOR_GRADE_IDS as [string, ...string[]]).optional().describe('Colour grade preset.'),
  transition: z.enum(DIRECTOR_TRANSITIONS as [string, ...string[]]).default('cross-dissolve'),
  endText: z.string().max(60).optional().describe('End card text, e.g. "Follow for more".'),
  captions: z.boolean().default(true),
  captionMaxLines: z.number().int().min(1).max(2).optional(),
  ...voiceArgs,
  review: z.boolean().default(true).describe('Run review_video on the result (frames and sound).'),
};

export type ScriptToVideoArgs = z.infer<z.ZodObject<typeof scriptToVideoShape>>;

/** script_to_video's work, also used by make_episode. */
export async function runScriptToVideo(args: ScriptToVideoArgs): Promise<Record<string, unknown>> {
  const allText = args.scenes.map((s) => s.narration).join(' ');
  const v = await resolveVoice(args, allText);
  const folder = stampFolder('script_video');
  // Check every file before recording anything.
  const sceneMedia = args.scenes.map((s) =>
    (s.media ?? []).map((p) => {
      const m = servedMedia(p);
      if (m.kind === 'audio') throw new Error(`"${m.name}" is a sound file; scene media must be videos or photos.`);
      return m;
    })
  );
  const orders = args.scenes.map((s) => (s.scene ? (servedImages({ ...s.scene }) as Order) : undefined));
  checkScenes(orders.filter((o): o is Order => !!o));
  const music = args.music ? servedMedia(args.music) : undefined;
  if (music && music.kind !== 'audio') throw new Error(`"${music.name}" is not a music file.`);

  const scenes = [];
  for (let si = 0; si < args.scenes.length; si++) {
    const s = args.scenes[si];
    const lines = splitScript(s.narration);
    const spoken = await speakLines(lines, v, args.speed, path.join(folder, `scene_${String(si + 1).padStart(2, '0')}`));
    scenes.push({
      voice: spoken.map((l) => ({ ...servedWav(l.file), text: l.text, duration: l.durationSec })),
      media: sceneMedia[si],
      scene: orders[si],
      onScreenText: s.onScreenText,
      holdAfter: s.holdAfter,
    });
  }
  const built = await callBrowser<Record<string, unknown>>(
    'build_script_video',
    {
      scenes,
      music,
      options: {
        title: args.title,
        look: args.look,
        endText: args.endText,
        aspectRatio: args.aspectRatio,
        resolution: args.resolution,
        frameRate: args.frameRate,
        gradeId: args.grade,
        transition: args.transition,
        musicVolume: args.musicVolume,
        captions: args.captions,
        captionMaxLines: args.captionMaxLines,
      },
    },
    5 * MINUTE + args.scenes.length * 20_000
  );
  let review: Record<string, unknown> | undefined;
  if (args.review) {
    try {
      const { image: _img, ...report } = await callBrowser<Record<string, unknown>>(
        'review_video',
        { sampleFps: 1, frames: true, audio: true, sheet: false },
        60 * MINUTE
      );
      review = report;
    } catch (err) {
      review = { error: `Review failed: ${err instanceof Error ? err.message : String(err)}` };
    }
  }
  return {
    idea: args.idea,
    voice: { engine: v.engine, voice: v.voice || '(system default)', language: v.language },
    ...built,
    voiceFiles: path.join(voiceoverDir(), folder),
    notes: [...v.notes, ...((built.notes as string[]) ?? [])],
    review,
    next: 'Fix review issues with apply_edits (fixEdits), look with contact_sheet, then export_video.',
  };
}
