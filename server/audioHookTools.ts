/**
 * MCP tools for clean sound and viral hooks: clean_audio (free RNNoise noise
 * removal, runs in the editor tab), list_hook_styles, add_hook, remove_hooks.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { callBrowser } from './browserBridge';
import { describeHookStyles, HOOK_STYLE_IDS } from '../src/engine/hooks/viralHooks';
import { TITLE_STYLE_IDS } from '../src/engine/titleStyles';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});
const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

export function cleanedAudioDir(): string {
  return path.resolve(process.env.VENOXAL_CLEAN_AUDIO_DIR || path.join(process.cwd(), 'cleaned-audio'));
}

/** Saves the cleaned WAVs the editor sends back; returns their paths. */
export function saveCleanedFiles(files: { name: string; base64: string }[], dir = cleanedAudioDir(), now = Date.now()): string[] {
  if (files.length === 0) return [];
  fs.mkdirSync(dir, { recursive: true });
  return files.map((f, i) => {
    const safe = path.basename(f.name).replace(/[^\w.\-]/g, '_') || `clean_${i}.wav`;
    const p = path.join(dir, `${now}_${safe}`);
    fs.writeFileSync(p, Buffer.from(f.base64, 'base64'));
    return p;
  });
}

export function registerAudioHookTools(server: McpServer): void {
  server.registerTool(
    'clean_audio',
    {
      title: 'Clean audio (remove background noise)',
      description:
        'Removes background noise (fan, AC hum, traffic, wind, room hiss) from speech with RNNoise, a free noise remover that runs offline in the editor (no API key, no cost). ' +
        'Also cuts low rumble and brings the voice to a steady level. For a video clip, its own sound is muted and the cleaned sound goes on a "Clean audio" track, cut and timed the same; an audio clip simply plays the cleaned file. ONE undo step. ' +
        'Default: every video clip with sound. For a separate mic recording or voice file, pass its clipIds. Do not use it on music or sound effects (RNNoise keeps only voices). ' +
        'Returns per file how much quieter the background got and a verdict; the cleaned WAVs are also saved on this computer. Running it again re-cleans from the original.',
      inputSchema: {
        clipIds: z.array(z.string()).max(50).optional().describe('Clips to clean (video or audio). Default: all video clips with sound.'),
        strength: z.number().min(0).max(1).default(1).describe('1 = full cleaning. 0.7-0.85 keeps a little room sound so it feels natural.'),
        highPassHz: z.number().min(0).max(200).default(80).describe('Cut rumble below this frequency (Hz). 0 = off.'),
        normalize: z.boolean().default(true).describe('Bring the voice to a steady level.'),
        targetDb: z.number().min(-30).max(-12).default(-20).describe('Voice level in dBFS when normalizing. -20 suits YouTube and Reels.'),
      },
    },
    async (args) => {
      try {
        const res = await callBrowser<{ cleaned: unknown[]; skipped?: unknown; files?: { name: string; base64: string }[]; note?: string }>(
          'clean_audio',
          args,
          10 * 60_000
        );
        const { files = [], ...rest } = res;
        const savedFiles = saveCleanedFiles(files);
        return text({
          ...rest,
          savedFiles: savedFiles.length ? savedFiles : undefined,
          tip: rest.cleaned.length ? 'Check the soundtrack with audio_overview or review_video before exporting.' : undefined,
        });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'list_hook_styles',
    {
      title: 'List hook styles',
      description: 'Lists the viral hook styles for the first seconds of a video (zoom moves, title style and sound effects of each).',
      inputSchema: {},
    },
    async () =>
      text({
        styles: describeHookStyles(),
        tip: 'Write a hook line of 3-6 words that makes people stay ("Stop scrolling, watch this", "I tried this for 30 days"). Use punchTimes to punch in on key spoken words.',
      })
  );

  server.registerTool(
    'add_hook',
    {
      title: 'Add viral hook',
      description:
        'Makes the first seconds grab attention: punch-in zooms / camera shake on the video clips (keyframes that work on top of auto_reframe), a big hook title that pops in, and free sound effects (whoosh, hit, boom, pop, glitch) on a "Hook SFX" track. ONE undo step; running it again replaces the earlier hook. ' +
        'Styles: punch-zoom, text-pop, impact, glitch, story (list_hook_styles). Write the hook text in English unless the user asks otherwise. Afterwards look at it with capture_frame at the times the result gives.',
      inputSchema: {
        style: z.enum(HOOK_STYLE_IDS).describe('Hook style.'),
        text: z.string().max(80).optional().describe('Hook line on screen, 3-6 words. Leave out for no title.'),
        startTime: z.number().min(0).default(0).describe('Timeline seconds where the hook starts (0 = the opening).'),
        duration: z.number().min(1.5).max(6).default(3).describe('Hook length in seconds.'),
        intensity: z.number().min(0.3).max(2).default(1).describe('Strength of zoom and shake. 0.6 subtle, 1 normal, 1.5 wild.'),
        punchTimes: z.array(z.number().min(0)).max(8).optional().describe('Seconds after the hook start to punch in (e.g. on key words from the voiceover). Default: the style\'s own timing.'),
        sfx: z.boolean().default(true).describe('Add sound effects.'),
        sfxVolume: z.number().min(0).max(1.5).default(1).describe('Loudness of the hook sounds.'),
        zoom: z.boolean().default(true).describe('Zoom/shake the video.'),
        textStyleId: z.enum(TITLE_STYLE_IDS as [string, ...string[]]).optional().describe('Title style for the hook text instead of the style\'s own (see list_title_styles).'),
        textY: z.number().min(5).max(95).optional().describe('Vertical position of the hook text, % from the top. Default near the top third, clear of captions.'),
        clipIds: z.array(z.string()).optional().describe('Only zoom these video clips.'),
      },
    },
    async (args) => {
      try {
        return text(await callBrowser('add_hook', args, 60_000));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'remove_hooks',
    {
      title: 'Remove hooks',
      description: 'Removes every hook added with add_hook (zooms, hook titles, hook sounds) as one undo step.',
      inputSchema: {},
    },
    async () => {
      try {
        return text(await callBrowser('remove_hooks'));
      } catch (err) {
        return fail(err);
      }
    }
  );
}
