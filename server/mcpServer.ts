/**
 * MCP server that lets Claude drive Venoxal Flow: read the timeline, apply
 * edits, look at frames and export. Mounted at /mcp (Streamable HTTP, stateless).
 *
 * Claude Code:     claude mcp add --transport http venoxal http://localhost:3000/mcp
 */
import type { Express } from 'express';
import { z } from 'zod';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import {
  DIRECTOR_ASPECTS,
  DIRECTOR_GRADE_IDS,
  DIRECTOR_SUGGESTION_TYPES,
  DIRECTOR_TRANSITIONS,
} from '../src/engine/aiDirector';
import { callBrowser } from './browserBridge';
import { registerProjectFileTools } from './projectFileTools';
import { registerAnalyzeTools } from './analyzeTools';
import { registerReviewTools } from './reviewTools';
import { registerMediaTools } from './mcpMediaTools';
import { registerFreeAssetTools } from './mcpFreeAssetTools';
import { registerVoiceoverTools } from './voiceoverTools';
import { registerLibraryTools } from './libraryTools';
import { registerSceneTools } from './sceneTools';
import { registerVisionTools } from './visionTools';
import { registerAudioHookTools } from './audioHookTools';
import { registerYouTubeTools } from './youtube/tools';
import { exportVideoToFile } from './exportFile';
import { registerShortsTools } from './shortsTools';
import { registerSeriesTools } from './seriesTools';
import { registerBrandTools } from './brandKit';
import { registerTranslationTools } from './translationTools';
import { registerGeographyTools } from './geographyTools';

const text = (value: unknown) => ({
  content: [{ type: 'text' as const, text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }],
});

const fail = (err: unknown) => ({
  isError: true,
  content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }],
});

const editSchema = z.object({
  type: z.enum(DIRECTOR_SUGGESTION_TYPES).describe('Kind of edit.'),
  reason: z.string().optional().describe('Why (shown to the person watching the editor).'),
  clipId: z.string().optional().describe('Target clip id from get_timeline (split_clip, set_transition, delete_clip, move_clip, update_text, set_volume).'),
  atTime: z.number().optional().describe('split_clip: absolute timeline seconds, strictly inside the clip.'),
  startTime: z.number().optional().describe('add_caption / move_clip: absolute timeline seconds.'),
  duration: z.number().optional().describe('add_caption: seconds on screen (0.5-10). set_transition: transition seconds. set_duration: new total video length in seconds.'),
  text: z.string().optional().describe('add_caption / update_text: caption text (keep under ~60 characters; use \\n for a second line).'),
  x: z.number().optional().describe('update_text: horizontal centre, 0-100 % of the frame width.'),
  y: z.number().optional().describe('update_text: vertical centre, 0-100 % of the frame height.'),
  fontSize: z.number().optional().describe('update_text: font size (36 is the default caption size).'),
  volume: z.number().optional().describe('set_volume: clip volume, 0-2 (1 = as recorded, above 1 boosts quiet sound in the export).'),
  transition: z.enum(DIRECTOR_TRANSITIONS as [string, ...string[]]).optional(),
  presetId: z.enum(DIRECTOR_GRADE_IDS as [string, ...string[]]).optional().describe('apply_grade: color grade preset.'),
  intensity: z.number().optional().describe('apply_grade: 0-100.'),
  aspectRatio: z.enum(DIRECTOR_ASPECTS as [string, ...string[]]).optional().describe('reframe: canvas aspect ratio.'),
});

export function createVenoxalMcpServer(exportDir: string): McpServer {
  const server = new McpServer(
    { name: 'venoxal-flow', version: '0.1.0' },
    {
      instructions:
        'Venoxal Flow is a browser video editor. These tools drive the tab the user has open. ' +
        'Make videos in English unless the user asks for another language (scripts, voiceover, titles, captions). ' +
        'Start with get_timeline to learn clip ids and times, make changes with apply_edits ' +
        '(each call is one undo step), check the look with capture_frame, and export_video when done. ' +
        'If no tab is open, the server runs the editor in a hidden browser, so the person does not need to open one. ' +
        'save_project / open_project keep work in JSON files. ' +
        'To add subtitles from speech use auto_captions. Before exporting, run review_video: it watches every ' +
        'frame and listens to the sound, lists mistakes with ready-made fixEdits for apply_edits; fix them and ' +
        'run it again until it says looks_good. contact_sheet shows the whole video in one image and ' +
        'audio_overview shows the soundtrack. ' +
        'To build a video from the user\'s own files: list_media_files, import_media (replace=true on the first import to start from a clean timeline), ' +
        'then apply_template (Reel, YouTube Short, Teaser...) which cuts on the music\'s beats, or beat_sync / detect_beats for manual control. ' +
        'No footage or music of their own? search_stock_media + add_stock_media get free clips and photos (Pexels, Pixabay), ' +
        'search_music + add_music get copyright-safe music by mood; get_credits gives the credit text for the description. ' +
        'For styled, animated titles use list_title_styles, add_title and style_text (free bundled fonts; Hindi works too). ' +
        'For a spoken video from an idea or one line: write the script yourself as scenes and call script_to_video (free local voice, captions, music, review in one step). ' +
        'Maps, charts, timelines, comparisons, lists, name strips, subscribe buttons and whole videos (Top 5, history, country facts...) are READY-MADE: call list_scenes once, then add_scene, script_to_video with "scene", or make_recipe_video. Never build them from text clips. ' +
        'For geography videos, use audit_geo_claims on the outline before making it: include source URLs and evidence excerpts, data years, narration times, expected map places and scene timings. It checks citation coverage and declared map alignment, not whether the claims are independently true. ' +
        'Own library first: search_library + add_library_item (3D, music, sounds, voices, pictures, with credits). A whole finished video from one story, with satellite flights and Blender 3D: make_story_video, then story_video_status. ' +
        'To narrate an existing edit use add_voiceover; list_voices shows the free English (and Hindi) voices. ' +
        'To turn a wide video into a Reel/Short use auto_reframe (follows faces, aspectRatio 9:16 or 1:1). ' +
        'For thumbnails: thumbnail_candidates shows the best frames, then make_thumbnail with a short bold title saves YouTube and vertical PNGs. ' +
        'Noisy camera or mic sound (fan, traffic, hum)? clean_audio removes it for free. ' +
        'For Reels/Shorts make the first 3 seconds grab attention with add_hook (punch zoom, popping hook text, sound effects; list_hook_styles). ' +
        'To post on YouTube: youtube_status, then prepare_youtube_upload (you write title, description, tags), show the person the preview and upload_to_youtube ONLY after they say yes. ' +
        'Brand kit: get_brand_kit shows the saved logo, watermark, colours and fonts; set_brand_kit saves them once (ask the person for their logo file and @handle); ' +
        'apply_brand_kit puts them on the open video, and with autoApply on export_video and make_thumbnail use them automatically. ' +
        'Captions in other languages: translate_captions translates the English captions with a free local model (Hindi, Spanish and 30+ more), burns one language in and saves SRT files; restore_original_captions puts English back. ' +

        'To turn one long video into many Shorts: find_shorts (best moments from the speech), write a hook for each, then make_shorts (cut, reframe, captions, hook, export, cover). ' +
        'For a channel series: save_series once (look, intro/outro, music mood, voice), then make_episode for every episode so they all match.',
    }
  );

  server.registerTool(
    'get_timeline',
    {
      title: 'Get timeline',
      description:
        'Returns the open project: title, duration, aspect ratio, color grade, every clip (id, track, kind, start, duration, text) and the available grades and transitions.',
      inputSchema: {},
    },
    async () => {
      try {
        return text(await callBrowser('get_timeline'));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'apply_edits',
    {
      title: 'Apply edits',
      description:
        'Applies a list of edits to the open project in order, as ONE undo step. Edits that reference unknown clips, locked tracks or out-of-range times are rejected and reported back. Returns what was applied, what was rejected, and the updated timeline.',
      inputSchema: { edits: z.array(editSchema).min(1).max(50) },
    },
    async ({ edits }) => {
      try {
        return text(await callBrowser('apply_edits', { edits }));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'undo',
    { title: 'Undo', description: 'Undoes the last change in the editor.', inputSchema: {} },
    async () => {
      try {
        return text(await callBrowser('undo'));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'redo',
    { title: 'Redo', description: 'Redoes the last undone change in the editor.', inputSchema: {} },
    async () => {
      try {
        return text(await callBrowser('redo'));
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'capture_frame',
    {
      title: 'Capture frame',
      description:
        'Renders the project at a timeline time (seconds) with grading, captions and overlays, and returns it as an image so you can see the result.',
      inputSchema: { time: z.number().min(0).describe('Timeline time in seconds.') },
    },
    async ({ time }) => {
      try {
        const res = await callBrowser<{ base64: string; mimeType: string; width: number; height: number }>(
          'capture_frame',
          { time }
        );
        return {
          content: [
            { type: 'image' as const, data: res.base64, mimeType: res.mimeType },
            { type: 'text' as const, text: `Frame at ${time}s (${res.width}x${res.height}).` },
          ],
        };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'export_video',
    {
      title: 'Export video',
      description:
        'Renders the project in the browser using its export settings (format, resolution, fps, codec; MP4/MOV with audio, or GIF) and saves the file on the server. full=true renders the whole timeline; full=false renders a quick 5 s preview. Returns the saved file path. Any length works, a long video takes a while: about as long as the video itself or more. When a brand kit is saved with autoApply on, its logo, watermark and fonts are put on the video first (brand=false to skip).',
      inputSchema: {
        full: z.boolean().default(true),
        brand: z.boolean().default(true).describe('Apply the saved brand kit first (only when it is set to apply automatically).'),
      },
    },
    async ({ full, brand }) => {
      try {
        const res = await exportVideoToFile(exportDir, { full, brand });
        return text(res);
      } catch (err) {
        return fail(err);
      }
    }
  );

  registerProjectFileTools(server);
  registerReviewTools(server);
  registerAnalyzeTools(server);
  registerMediaTools(server);
  registerFreeAssetTools(server);
  registerVoiceoverTools(server);
  registerSceneTools(server);
  registerGeographyTools(server);
  registerLibraryTools(server, exportDir);
  registerVisionTools(server, exportDir);
  registerAudioHookTools(server);
  registerYouTubeTools(server, exportDir);
  registerBrandTools(server);
  registerTranslationTools(server, exportDir);
  registerShortsTools(server, exportDir);
  registerSeriesTools(server, exportDir);

  return server;
}

export function registerMcpRoutes(app: Express, exportDir: string): void {
  app.post('/mcp', async (req, res) => {
    const server = createVenoxalMcpServer(exportDir);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    // A long export says nothing for minutes, and HTTP clients give up on a silent connection after about five.
    const ping = setInterval(() => {
      if (res.headersSent && !res.writableEnded && String(res.getHeader('content-type')).includes('event-stream')) res.write(': working\n\n');
    }, 25_000);
    res.on('close', () => {
      clearInterval(ping);
      transport.close();
      server.close();
    });
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, req.body);
    } catch (err) {
      console.error('[mcp] request failed:', err);
      if (!res.headersSent) {
        res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
      }
    }
  });
  const notAllowed = (_req: unknown, res: { status: (n: number) => { json: (b: unknown) => void } }) =>
    res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
  app.get('/mcp', notAllowed);
  app.delete('/mcp', notAllowed);
}
