/**
 * MCP tool that measures how a finished video file is made (shots, pace,
 * captions, colours, sound) so its style can be fixed or reused. It runs
 * scripts/analyze.mjs with ffmpeg on this computer: no editor tab, no AI and
 * no internet needed.
 */
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { resolveMediaPath } from './mediaFiles';

/** the script sits next to server/ in a checkout; a built server is started from the project folder */
const SCRIPT = [path.join(path.dirname(fileURLToPath(import.meta.url)), '../scripts/analyze.mjs'), path.resolve('scripts/analyze.mjs')]
  .find((p) => fs.existsSync(p)) ?? 'scripts/analyze.mjs';

const run = (args: string[]) =>
  new Promise<string>((resolve, reject) =>
    execFile('node', [SCRIPT, ...args], { timeout: 30 * 60_000, maxBuffer: 1 << 26 }, (err, stdout, stderr) =>
      err ? reject(new Error(stderr.trim() || err.message)) : resolve(stdout)));

export async function analyzeVideo(input: { file: string; compareWith?: string; speech?: string }) {
  const file = resolveMediaPath(input.file).path;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-analysis-'));
  try {
    await run([file, dir, ...(input.compareWith ? ['--compare', resolveMediaPath(input.compareWith).path] : []), ...(input.speech ? ['--speech', input.speech] : [])]);
    return {
      report: fs.readFileSync(path.join(dir, 'report.txt'), 'utf8'),
      plan: JSON.parse(fs.readFileSync(path.join(dir, 'plan.json'), 'utf8')) as unknown,
      sheet: fs.readFileSync(path.join(dir, 'sheet.jpg')).toString('base64'),
    };
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

export function registerAnalyzeTools(server: McpServer): void {
  server.registerTool(
    'analyze_video',
    {
      title: 'Analyze a video file',
      description:
        'Measure how a finished video on this computer is made: shots and cuts, pace, hook, movement, caption position, colours, loudness, beat and silences, ' +
        'with what to fix. Returns a short report and one picture (the first 3 seconds, then one frame per shot). ' +
        'Use it on your own export before publishing, or on a video whose style you like: withPlan gives a scene list with the same rhythm for script_to_video or story.json. ' +
        'Reuse the rhythm, not the other video\'s pictures or words.',
      inputSchema: {
        file: z.string().describe('Path of the video file, e.g. "exports/my-video.mp4".'),
        compareWith: z.string().optional().describe('Path of a second video to set side by side.'),
        speech: z.string().regex(/^(auto|[a-z]{2})$/).optional().describe('Also read the spoken words (needs faster-whisper): "en", "hi" or "auto".'),
        withPlan: z.boolean().default(false).describe('Also return a story with the same rhythm, to fill with your own words.'),
      },
      annotations: { readOnlyHint: true },
    },
    async ({ file, compareWith, speech, withPlan }) => {
      try {
        const a = await analyzeVideo({ file, compareWith, speech });
        return {
          content: [
            { type: 'text' as const, text: a.report + (withPlan ? `\nPlan:\n${JSON.stringify(a.plan)}` : '') },
            { type: 'image' as const, data: a.sheet, mimeType: 'image/jpeg' },
          ],
        };
      } catch (err) {
        return { isError: true, content: [{ type: 'text' as const, text: err instanceof Error ? err.message : String(err) }] };
      }
    },
  );
}
