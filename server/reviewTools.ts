/**
 * MCP tools that let Claude watch, listen to and check its own video, and
 * caption speech automatically. The work runs in the open editor tab
 * (src/engine/reviewBridge.ts); these tools only describe and relay it.
 */
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { callBrowser } from './browserBridge';

interface ImageResult {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

type Content =
  | { type: 'text'; text: string }
  | { type: 'image'; data: string; mimeType: string };

const asText = (value: unknown): Content => ({
  type: 'text',
  text: typeof value === 'string' ? value : JSON.stringify(value, null, 2),
});

const asImage = (img: ImageResult): Content => ({ type: 'image', data: img.base64, mimeType: img.mimeType });

const fail = (err: unknown) => ({
  isError: true,
  content: [asText(err instanceof Error ? err.message : String(err))],
});

/** The first speech-model download and listening to a long video both take a while. */
const SPEECH_TIMEOUT_MS = 90 * 60_000;

const speechArgs = {
  language: z
    .string()
    .default('english')
    .describe('Spoken language in English, e.g. "english" (default), "hindi", "spanish", or "auto" to detect it.'),
  model: z
    .enum(['tiny', 'base', 'small'])
    .default('base')
    .describe('Whisper model size. tiny is fastest (~40 MB), base is the default (~80 MB), small is most accurate (~250 MB, best for accents and non-English speech).'),
  translate: z.boolean().default(false).describe('true writes English text for speech in any language.'),
};

export function registerReviewTools(server: McpServer): void {
  server.registerTool(
    'contact_sheet',
    {
      title: 'Contact sheet',
      description:
        'Shows many frames of the video in ONE image (a grid with each frame\'s time), so you can watch the whole edit at a glance: pacing, framing, captions, colour. By default spreads `count` frames evenly over the video; pass start/end to zoom into a section or `times` for exact moments.',
      inputSchema: {
        count: z.number().int().min(1).max(48).default(12).describe('How many frames.'),
        columns: z.number().int().min(1).max(8).default(4),
        start: z.number().min(0).optional().describe('Section start, seconds.'),
        end: z.number().min(0).optional().describe('Section end, seconds.'),
        times: z.array(z.number().min(0)).max(48).optional().describe('Exact times to show instead of an even spread.'),
      },
    },
    async (args) => {
      try {
        const res = await callBrowser<{ image: ImageResult; times: number[] }>('contact_sheet', args, 10 * 60_000);
        return { content: [asImage(res.image), asText(`Frames at: ${res.times.map((t) => `${t}s`).join(', ')}`)] };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'audio_overview',
    {
      title: 'Listen to the soundtrack',
      description:
        'Mixes the timeline\'s sound exactly as it will be exported and returns a picture of it (loudness over time, peaks, silent parts shaded, clipping in red, caption spans and cuts underneath) plus the numbers: peak dB, approximate LUFS loudness, silent and clipped ranges, and audio issues with fixes. Use it to check music levels, gaps in sound and whether cuts land on the beat.',
      inputSchema: {},
    },
    async () => {
      try {
        const res = await callBrowser<{ image: ImageResult; summary: unknown; issues: unknown }>('audio_overview', {}, 15 * 60_000);
        return { content: [asImage(res.image), asText({ summary: res.summary, issues: res.issues })] };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'transcribe_audio',
    {
      title: 'Transcribe speech',
      description:
        'Listens to the timeline\'s sound with the free Whisper speech model (runs in the browser, no API key) and returns what is said, with timed segments. Does not change the project. The first run downloads the model once.',
      inputSchema: speechArgs,
    },
    async (args) => {
      try {
        return { content: [asText(await callBrowser('transcribe_audio', args, SPEECH_TIMEOUT_MS))] };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'auto_captions',
    {
      title: 'Auto captions from speech',
      description:
        'Transcribes the speech in the video with the free Whisper model (in the browser, no API key) and adds readable, timed captions on an "Auto captions" text track as ONE undo step. Lines are wrapped for the aspect ratio and kept above phone UI on vertical video. Running it again replaces the earlier auto captions (replace=false keeps them). Returns the captions and an SRT file text. Afterwards run review_video to check them.',
      inputSchema: {
        ...speechArgs,
        replace: z.boolean().default(true).describe('Remove earlier auto captions first.'),
        maxCharsPerLine: z.number().int().min(8).max(60).optional().describe('Override characters per line (default fits the aspect ratio).'),
        maxLines: z.number().int().min(1).max(2).optional().describe('1 for punchy one-line captions, 2 (default) for fuller ones.'),
        fontSize: z.number().min(12).max(120).optional().describe('Caption font size (default 34-36).'),
        y: z.number().min(5).max(95).optional().describe('Vertical position, % of frame height (default 84, or 72 on 9:16).'),
      },
    },
    async (args) => {
      try {
        return { content: [asText(await callBrowser('auto_captions', args, SPEECH_TIMEOUT_MS))] };
      } catch (err) {
        return fail(err);
      }
    }
  );

  server.registerTool(
    'review_video',
    {
      title: 'Review the video',
      description:
        'Quality check before export: watches the rendered video frame by frame (black or blank frames, frozen picture, flashes, very dark or washed-out parts), listens to the mixed sound (clipping, silence, too quiet or too loud) and checks the timeline (empty gaps, captions off-screen, outside the safe area or behind phone UI, overlapping captions, captions too fast or too short to read). Returns a verdict (looks_good / has_warnings / needs_fixes), every issue with its time, a suggested fix and, where safe, `fixEdits` you can pass straight to apply_edits, plus an image of the problem frames. Fix, then run it again.',
      inputSchema: {
        sampleFps: z.number().min(0.5).max(8).default(2).describe('Frames checked per second of video.'),
        frames: z.boolean().default(true).describe('false skips the frame-by-frame pass (faster).'),
        audio: z.boolean().default(true).describe('false skips the sound check.'),
        sheet: z.boolean().default(true).describe('Include an image of the problem frames.'),
      },
    },
    async (args) => {
      try {
        const res = await callBrowser<Record<string, unknown> & { image?: ImageResult }>('review_video', args, 60 * 60_000);
        const { image, ...report } = res;
        const content: Content[] = [asText(report)];
        if (image) content.push(asImage(image));
        return { content };
      } catch (err) {
        return fail(err);
      }
    }
  );
}
