/**
 * Render a video without opening a browser yourself.
 *
 *   npm run render                              # render the hidden editor's current project
 *   npm run render -- projects/teaser.json      # render a saved project file
 *   npm run render -- teaser.json --out ~/Videos/teaser.mp4 --preview
 *
 * Starts its own copy of the app server on a free port, opens the editor in a
 * hidden browser, loads the project, exports it and saves the file.
 */
import fs from 'fs';
import path from 'path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { startServer } from '../server';
import { resolveProjectPath } from '../server/projectFileTools';

interface Args {
  project?: string;
  out?: string;
  preview: boolean;
}

function parseArgs(argv: string[]): Args {
  const args: Args = { preview: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--out' || a === '-o') args.out = argv[++i];
    else if (a === '--preview') args.preview = true;
    else if (a === '--help' || a === '-h') {
      console.log('Usage: npm run render -- [project.json] [--out file.mp4] [--preview]');
      process.exit(0);
    } else if (!a.startsWith('-')) args.project = a;
    else throw new Error(`Unknown option ${a}`);
  }
  return args;
}

type ToolResult = { isError?: boolean; content: { type: string; text?: string }[] };

function resultText(res: ToolResult): string {
  return res.content.map((c) => c.text ?? '').join('\n');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const started = Date.now();
  const server = await startServer({
    port: 0,
    host: '127.0.0.1',
    quiet: true,
    // Separate profile so this can run while `npm run dev` has its own hidden tab.
    headlessProfileDir: '.venoxal-headless-render',
  });
  const client = new Client({ name: 'venoxal-render', version: '0.1.0' });
  try {
    await client.connect(new StreamableHTTPClientTransport(new URL(`${server.url}/mcp`)));
    const call = async (name: string, toolArgs: Record<string, unknown>) => {
      const res = (await client.callTool({ name, arguments: toolArgs }, undefined, {
        timeout: 12 * 60 * 60_000,
      })) as ToolResult;
      if (res.isError) throw new Error(resultText(res));
      return resultText(res);
    };

    if (args.project) {
      const file = fs.existsSync(args.project) ? path.resolve(args.project) : resolveProjectPath(args.project);
      console.log(`Opening ${file}`);
      const opened = JSON.parse(await call('open_project', { name: file }));
      if (opened.missingMedia?.length) {
        console.warn(`Warning: ${opened.missingMedia.length} clip(s) use media that is not loaded and will render empty.`);
      }
    }
    console.log(`Rendering ${args.preview ? 'a 5 s preview' : 'the full video'} in a hidden browser…`);
    const info = JSON.parse(await call('export_video', { full: !args.preview }));
    let saved: string = info.savedTo;
    if (args.out) {
      const out = path.resolve(args.out.replace(/^~(?=$|\/|\\)/, process.env.HOME || process.env.USERPROFILE || '~'));
      fs.mkdirSync(path.dirname(out), { recursive: true });
      fs.copyFileSync(saved, out);
      saved = out;
    }
    const secs = Math.round((Date.now() - started) / 1000);
    console.log(
      `Done in ${secs}s: ${saved} (${info.width}x${info.height}, ${info.fps} fps, ${info.durationSec?.toFixed?.(1) ?? '?'} s, ${(info.sizeBytes / 1024 / 1024).toFixed(1)} MB)`
    );
  } finally {
    await client.close().catch(() => {});
    await server.close();
  }
}

main().catch((err) => {
  console.error(`Render failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
