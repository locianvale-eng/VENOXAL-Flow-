/**
 * Make a short English sample video, so a first run shows the whole app working.
 *
 *   npm run demo                 # make exports/venoxal-demo.mp4 (again)
 *   npm run demo -- --if-missing # only when there is no demo video yet (used by setup)
 *   npm run demo -- --open       # open the video when it is done
 *
 * Runs like `npm run render`: its own server on a free port and a hidden browser.
 * The script goes through script_to_video (voice, captions, titles, review), then
 * export_video. Without any voice on the computer it makes a silent, captioned video.
 */
import fs from 'fs';
import path from 'path';
import { spawn } from 'child_process';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startServer } from '../server';

export const DEMO_FILE = path.join('exports', 'venoxal-demo.mp4');

export const DEMO_SCENES = [
  { narration: 'Welcome to Venoxal Flow, your free video studio.', onScreenText: 'Venoxal Flow' },
  { narration: 'Claude writes the script, records the voice and adds captions for you.', onScreenText: 'Script, voice, captions' },
  { narration: 'Then it checks every frame and exports a finished video.', onScreenText: 'Checked and exported' },
  { narration: 'Just ask Claude for the video you want.', onScreenText: 'Ask Claude' },
];

type ToolResult = { isError?: boolean; content: { type: string; text?: string }[] };
const resultText = (res: ToolResult) => res.content.map((c) => c.text ?? '').join('\n');

/** Opens a file with the computer's default app. */
export function openFile(file: string): void {
  const [cmd, args] =
    process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', file]] : process.platform === 'darwin' ? ['open', [file]] : ['xdg-open', [file]];
  const child = spawn(cmd, args as string[], { detached: true, stdio: 'ignore' });
  child.on('error', () => {});
  child.unref();
}

async function main() {
  const argv = process.argv.slice(2);
  const out = path.resolve(DEMO_FILE);
  if (argv.includes('--if-missing') && fs.existsSync(out)) {
    console.log(`Demo video already made: ${out}`);
    return;
  }
  const started = Date.now();
  const server = await startServer({ port: 0, host: '127.0.0.1', quiet: true, headlessProfileDir: '.venoxal-headless-render' });
  const client = new Client({ name: 'venoxal-demo', version: '0.1.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`)));
    const call = async (name: string, args: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: args }, undefined, { timeout: 20 * 60_000 })) as ToolResult;
      if (res.isError) throw new Error(resultText(res));
      return resultText(res);
    };
    const build = {
      idea: 'A short welcome video for Venoxal Flow',
      title: 'Venoxal Flow',
      scenes: DEMO_SCENES,
      aspectRatio: '16:9',
      resolution: '720p',
      frameRate: 30,
      endText: 'Made with Venoxal Flow',
      language: 'english',
      review: false,
    };
    console.log('Making the demo video: writing the voice and building the edit…');
    try {
      await call('script_to_video', build);
    } catch (err) {
      console.warn(`No voice could be recorded (${err instanceof Error ? err.message.split('\n')[0] : err}).`);
      console.warn('Making a silent demo with captions instead.');
      await call('script_to_video', { ...build, engine: 'silent' });
    }
    console.log('Rendering the video in a hidden browser (about a minute)…');
    const info = JSON.parse(await call('export_video', { full: true }));
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.copyFileSync(info.savedTo, out);
    if (path.resolve(info.savedTo) !== out) fs.rmSync(info.savedTo, { force: true });
    const secs = Math.round((Date.now() - started) / 1000);
    console.log(`Demo video ready in ${secs}s: ${out} (${info.durationSec?.toFixed?.(1) ?? '?'} s, ${(info.sizeBytes / 1024 / 1024).toFixed(1)} MB)`);
  } finally {
    await client.close().catch(() => {});
    await server.close();
  }
  if (argv.includes('--open')) openFile(out);
}

main().catch((err) => {
  console.error(`Demo failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
