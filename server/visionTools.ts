/**
 * MCP tools for auto reframe (wide video to 9:16 / 1:1, following faces with
 * free MediaPipe) and the thumbnail maker. The work runs in the editor tab
 * (src/engine/claudeVisionCommands.ts); thumbnails are saved here as PNG.
 */
import fs from 'fs';
import path from 'path';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { callBrowser } from './browserBridge';
import { thumbnailBrandArgs } from './brandKit';
import { TITLE_STYLE_IDS } from '../src/engine/titleStyles';
import { THUMBNAIL_SIZE_IDS } from '../src/engine/thumbnail/thumbnailPlan';
import { REFRAME_ASPECTS } from '../src/engine/reframe/reframeProject';

interface ImageResult {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

type Content = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string };

const asText = (value: unknown): Content => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
});
const asImage = (img: ImageResult): Content => ({ type: 'image', data: img.base64, mimeType: img.mimeType });
const fail = (err: unknown) => ({ isError: true, content: [asText(err instanceof Error ? err.message : String(err))] });

/** Safe file name part from a title. */
export function slugify(title: string): string {
  const s = title
    .normalize('NFKD')
    .replace(/[^\w\s-]/g, '')
    .trim()
    .toLowerCase()
    .replace(/[\s_-]+/g, '-')
    .slice(0, 40)
    .replace(/-+$/, '');
  return s || 'thumbnail';
}

/** Writes the PNGs and returns their paths. */
export function saveThumbnails(exportDir: string, title: string, files: { size: string; base64: string }[], now = Date.now()): string[] {
  fs.mkdirSync(exportDir, { recursive: true });
  return files.map((f) => {
    const p = path.join(exportDir, `${now}_thumbnail_${slugify(title)}_${f.size.replace(/[^\w-]/g, '')}.png`);
    fs.writeFileSync(p, Buffer.from(f.base64, 'base64'));
    return p;
  });
}

export function registerVisionTools(server: McpServer, exportDir: string): void {
  server.registerTool(
    'auto_reframe',
    {
      title: 'Auto reframe to vertical or square',
      description:
        'Turns a wide video into 9:16 (Reels, Shorts, TikTok) or 1:1 by following the subject: it finds faces in every sampled frame with free, offline MediaPipe face detection (no API key), or follows movement when there is no face, and moves a smooth virtual camera so the subject stays in frame (dead zone against jitter, no black edges). Sets the project aspect ratio and writes the camera path as keyframes on the video clips, as ONE undo step. Then checks itself: returns per clip how often the subject was found and stayed in frame, a verdict, and a contact sheet of the new frame. Afterwards run review_video to check captions in the new frame.',
      inputSchema: {
        aspectRatio: z.enum(REFRAME_ASPECTS).default('9:16').describe('9:16 for Reels/Shorts/TikTok, 1:1 for square posts, 16:9 to re-centre a wide video.'),
        follow: z
          .enum(['auto', 'face', 'motion', 'center'])
          .default('auto')
          .describe('auto: faces first, movement when there is no face. center: plain centre crop.'),
        clipIds: z.array(z.string()).optional().describe('Only these video clips (default: every video or photo clip on the video tracks).'),
        smoothness: z.number().min(0).max(0.95).default(0.6).describe('0 follows every move, 0.9 is a very calm camera.'),
        zoom: z.number().min(1).max(2).default(1).describe('Extra zoom in on the subject (1 = just fill the frame). Above 1 also lets the camera tilt up/down.'),
        deadZone: z.number().min(0).max(0.4).default(0.12).describe('The camera holds still while the subject moves within this share of the frame.'),
        sampleFps: z.number().min(1).max(8).default(4).describe('Frames checked per second of video (more = follows fast action better, slower).'),
      },
    },
    async (args) => {
      try {
        const res = await callBrowser<Record<string, unknown> & { image: ImageResult }>('auto_reframe', args, 15 * 60_000);
        const { image, ...report } = res;
        return { content: [asText(report), asImage(image)] };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'thumbnail_candidates',
    {
      title: 'Find thumbnail frames',
      description:
        'Looks at frames across the video (without captions) and scores each as a thumbnail: a clear, big face (free offline face detection), sharpness, good exposure, contrast and colour; frames in the middle of a transition lose points. Returns the best few, spread over the video, with times, scores and reasons, plus one image of them side by side. Pick one and pass its time to make_thumbnail.',
      inputSchema: {
        count: z.number().int().min(1).max(12).default(6).describe('How many candidates to show.'),
        samples: z.number().int().min(6).max(60).default(30).describe('How many frames to score.'),
      },
    },
    async (args) => {
      try {
        const res = await callBrowser<Record<string, unknown> & { image: ImageResult }>('thumbnail_candidates', args, 10 * 60_000);
        const { image, ...report } = res;
        return { content: [asText(report), asImage(image)] };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'make_thumbnail',
    {
      title: 'Make thumbnails',
      description:
        'Makes thumbnails from a frame of the video with a big, bold title: YouTube 1280x720, vertical 1080x1920 (Shorts/Reels cover) and square 1080x1080, saved as PNG files. The frame is cropped around the face, slightly boosted, and the title is laid out as big as it fits (max 3 lines) on the side away from the face, with a thick outline and a dark fade behind it, in a font and colour from the title styles (list_title_styles). Leave out time to use the best-scoring frame. Returns the saved paths, a preview of each, and checks (title over the face, text too small, face cut off). Write titles in English unless asked otherwise; 3-6 words work best.',
      inputSchema: {
        title: z.string().min(1).max(80).describe('The thumbnail text, e.g. "I TRIED THIS FOR 30 DAYS".'),
        time: z.number().min(0).optional().describe('Frame time in seconds (from thumbnail_candidates). Default: the best frame.'),
        styleId: z.enum(TITLE_STYLE_IDS).default('desi-pop').describe('Font and colours from list_title_styles. desi-pop (yellow, black outline) and bold-impact are the classic thumbnail looks.'),
        sizes: z.array(z.enum(THUMBNAIL_SIZE_IDS)).min(1).max(3).default(['youtube', 'vertical']),
        highlightWords: z.array(z.string()).max(6).optional().describe('Words drawn in the accent colour to stand out, e.g. ["30", "DAYS"].'),
        accentColor: z.string().optional().describe('Colour for highlighted words (default yellow, or white on yellow titles).'),
        textColor: z.string().optional().describe('Override the style\'s text colour, e.g. "#FFFFFF".'),
        uppercase: z.boolean().default(true).describe('Write the title in capitals (classic thumbnail look).'),
        placement: z.enum(['auto', 'left', 'right', 'top', 'bottom', 'center']).default('auto').describe('Where the title goes; auto keeps it off the face.'),
        enhance: z.boolean().default(true).describe('Slightly boost contrast and colour.'),
        brand: z.boolean().default(true).describe('Use the saved brand kit (heading font, colours, logo in its corner) when one is set. textColor/accentColor still win.'),
      },
    },
    async (args) => {
      try {
        const res = await callBrowser<
          Record<string, unknown> & { files: { size: string; base64: string }[]; images: ImageResult[] }
        >('make_thumbnail', { ...args, brand: args.brand ? thumbnailBrandArgs() : undefined }, 10 * 60_000);
        const { files, images, ...report } = res;
        const savedTo = saveThumbnails(exportDir, args.title, files);
        return {
          content: [asText({ ...report, savedTo, viewAt: '/exports (the same page as exported videos)' }), ...images.map(asImage)],
        };
      } catch (err) {
        return fail(err);
      }
    }
  );
}
