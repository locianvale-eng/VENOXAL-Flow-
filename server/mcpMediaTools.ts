/**
 * MCP tools for building a video from the user's own files: find and import
 * media, follow the music's beats, and apply ready-made formats (templates).
 */
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { BEAT_SYNC_MODES } from '../src/engine/beatSync';
import { DIRECTOR_TRANSITIONS } from '../src/engine/aiDirector';
import { describeTemplates, VIDEO_TEMPLATE_IDS } from '../src/engine/videoTemplates';
import { callBrowser } from './browserBridge';
import { listMediaFiles, resolveMediaPath, serveMediaFile } from './mediaFiles';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

const MINUTE = 60_000;

export function registerMediaTools(server: McpServer): void {
  server.registerTool(
    'list_media_files',
    {
      title: 'List media files',
      description:
        'Lists video, photo and audio files in a folder on this computer (newest first) with their kind and size, so you can choose what to import. "~" means the home folder.',
      inputSchema: {
        folder: z.string().describe('Folder path, e.g. "~/Videos" or "C:\\\\Users\\\\me\\\\Desktop".'),
        recursive: z.boolean().default(false).describe('Also look in subfolders (4 levels deep).'),
      },
    },
    async ({ folder, recursive }) => {
      try {
        const files = listMediaFiles(folder, recursive);
        return text({ folder, count: files.length, files });
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'import_media',
    {
      title: 'Import media',
      description:
        'Imports video, photo and music files from this computer into the open project, as one undo step. ' +
        'By default videos and photos are added one after another at the end of the main video track, and music goes on an audio track from 0 s. ' +
        'replace=true starts from a clean timeline: it removes every clip on unlocked tracks (the demo project included) first, so use it on the first import only. ' +
        'Returns the new clip ids, start times and durations.',
      inputSchema: {
        paths: z.array(z.string()).min(1).max(50).describe('Absolute file paths ("~" allowed), in the order they should play.'),
        track: z
          .enum(['auto', 'video', 'overlay', 'audio'])
          .default('auto')
          .describe('auto: video/photos on the video track, music on an audio track. overlay: picture-in-picture layer.'),
        startTime: z.number().min(0).optional().describe('Timeline seconds for the first file. Default: end of the track (video) or 0 (audio).'),
        imageDuration: z.number().min(0.5).max(60).default(3).describe('Seconds each photo stays on screen.'),
        replace: z.boolean().default(false).describe('Clear the whole timeline (demo clips, text and music) before adding these files.'),
      },
    },
    async ({ paths, track, startTime, imageDuration, replace }) => {
      try {
        const files = paths.map((p) => {
          const media = resolveMediaPath(p);
          return { url: serveMediaFile(media), name: media.name, mimeType: media.mimeType };
        });
        const res = await callBrowser(
          'import_media',
          { files, placement: { track, startTime, imageDuration, replace } },
          Math.max(2 * MINUTE, files.length * 30_000)
        );
        return text(res);
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'detect_beats',
    {
      title: 'Detect beats',
      description:
        'Finds the tempo (BPM) and the beat times of the music on the timeline. Beat times are timeline seconds, ready for split_clip, captions or beat_sync. ' +
        'Uses the longest audio clip unless clipId names one (a video clip works too: its soundtrack is analysed).',
      inputSchema: { clipId: z.string().optional().describe('Audio (or video) clip id from get_timeline.') },
    },
    async ({ clipId }) => {
      try {
        return text(await callBrowser('detect_beats', { clipId }, 3 * MINUTE));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'beat_sync',
    {
      title: 'Beat sync',
      description:
        'Makes the main video track cut on the music\'s beats, as one undo step. ' +
        'mode "montage" (default) lays the video track\'s clips back to back so every cut lands on a beat, cycling through them until the section is filled. ' +
        'mode "cut" only splits the existing clips on the beats. ' +
        'transition "alternate" mixes hard cuts with short flash cuts.',
      inputSchema: {
        mode: z.enum(BEAT_SYNC_MODES).default('montage'),
        beatsPerCut: z.number().int().min(1).max(32).default(2).describe('Cut every N beats. 1 = very fast, 4 = one cut per bar.'),
        transition: z
          .enum(['alternate', ...DIRECTOR_TRANSITIONS] as [string, ...string[]])
          .default('none')
          .describe('Transition on each new shot.'),
        transitionDuration: z.number().min(0).max(1).default(0.25),
        startTime: z.number().min(0).optional().describe('Start of the section to sync (timeline seconds). Default 0.'),
        endTime: z.number().min(0).optional().describe('End of the section. Default: the last beat of the music.'),
        musicClipId: z.string().optional().describe('Which music clip to follow. Default: the longest audio clip.'),
      },
    },
    async (args) => {
      try {
        return text(await callBrowser('beat_sync', args, 3 * MINUTE));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'list_templates',
    {
      title: 'List templates',
      description: 'Lists the ready-made video formats (Reel, YouTube Short, Teaser, YouTube video, Square post) and what each one sets.',
      inputSchema: {},
    },
    async () => text(describeTemplates())
  );

  server.registerTool(
    'apply_template',
    {
      title: 'Apply template',
      description:
        'Turns the imported media into a finished edit in one step (one undo step): sets the canvas shape, resolution and frame rate, ' +
        'lays the video track out as shots that cut on the music\'s beats (or at the template\'s rhythm when there is no music), adds transitions, ' +
        'a color grade, an optional title, captions spread over the video (or at given times) and an end card, and trims everything to length. ' +
        'Import footage (and music) with import_media first. Re-applying replaces the previous template text. ' +
        'Check the result with capture_frame, then export_video.',
      inputSchema: {
        templateId: z.enum(VIDEO_TEMPLATE_IDS),
        title: z.string().max(80).optional().describe('Opening title or hook.'),
        captions: z
          .array(
            z.union([
              z.string().max(120),
              z.object({
                text: z.string().max(120),
                startTime: z.number().min(0).optional(),
                duration: z.number().min(0.3).max(10).optional(),
              }),
            ])
          )
          .max(1000)
          .optional()
          .describe('Captions in order. Plain strings are spread evenly; objects can set their own time.'),
        endText: z.string().max(60).optional().describe('End card text. "" for no end card. Default depends on the template.'),
        durationSec: z.number().min(3).max(7200).optional().describe('Length of the video; youtube-video can be up to 2 hours (shots and music repeat when they run out). Default: the template length, or the music if shorter.'),
        beatSync: z.boolean().default(true).describe('Cut on the music\'s beats when there is music.'),
        musicClipId: z.string().optional(),
      },
    },
    async (args) => {
      try {
        return text(await callBrowser('apply_template', args, 3 * MINUTE));
      } catch (err) {
        return fail(err);
      }
    }
  );
}
