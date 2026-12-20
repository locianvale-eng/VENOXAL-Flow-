/**
 * Open Venoxal Flow on your phone with a free Cloudflare link (no account, no key).
 *
 *   npm run share
 *
 * Starts the app server (unless one is already running on PORT, default 3000),
 * then runs `cloudflared tunnel --url http://localhost:3000` and prints the
 * https://….trycloudflare.com link and a QR code to scan. Ctrl+C stops both.
 * Uses `cloudflared` if installed, otherwise the free `cloudflared` npm package.
 */
import { spawn, type ChildProcess } from 'child_process';
import qrcode from 'qrcode-terminal';
import { startServer, type RunningServer } from '../server';

const PORT = Number(process.env.PORT) || 3000;
// The quick-tunnel link; skip api.trycloudflare.com, which shows up in error messages.
const LINK_RE = /https:\/\/(?!api\.)[a-z0-9-]+\.trycloudflare\.com/i;

async function isServerUp(port: number): Promise<boolean> {
  try {
    const res = await fetch(`http://localhost:${port}/api/bridge/status`, { signal: AbortSignal.timeout(1500) });
    return res.ok;
  } catch {
    return false;
  }
}

function spawnTunnel(port: number, useNpx: boolean): ChildProcess {
  const target = `http://localhost:${port}`;
  const cmdArgs = ['tunnel', '--no-autoupdate', '--url', target];
  return useNpx
    ? spawn(process.platform === 'win32' ? 'npx.cmd' : 'npx', ['-y', 'cloudflared', ...cmdArgs], {
        shell: process.platform === 'win32',
      })
    : spawn('cloudflared', cmdArgs);
}

async function main() {
  let server: RunningServer | undefined;
  if (await isServerUp(PORT)) {
    console.log(`Using the app already running on http://localhost:${PORT}`);
  } else {
    server = await startServer({ port: PORT });
  }

  let tunnel = spawnTunnel(PORT, false);
  let shown = false;
  let lastLines: string[] = [];
  const attach = (child: ChildProcess) => {
    const onData = (buf: Buffer) => {
      const chunk = buf.toString();
      lastLines = [...lastLines, ...chunk.split('\n').filter((l) => l.trim())].slice(-6);
      const m = chunk.match(LINK_RE);
      if (m && !shown) {
        shown = true;
        console.log('\nOpen this link on your phone (or scan the QR code):\n');
        console.log(`  ${m[0]}\n`);
        qrcode.generate(m[0], { small: true });
        console.log(`  Exported videos: ${m[0]}/exports\n`);
        console.log('Anyone with the link can open the app while this runs. Press Ctrl+C to stop sharing.\n');
      }
    };
    child.stdout?.on('data', onData);
    child.stderr?.on('data', onData);
  };
  attach(tunnel);
  tunnel.once('error', (err: NodeJS.ErrnoException) => {
    if (err.code !== 'ENOENT') throw err;
    console.log('cloudflared is not installed; using the free cloudflared npm package (first run downloads it)…');
    tunnel = spawnTunnel(PORT, true);
    attach(tunnel);
    tunnel.once('exit', onExit);
  });
  const onExit = (code: number | null) => {
    if (!shown) {
      console.error(`cloudflared stopped (code ${code}) before giving a link. Check your internet connection.`);
      if (lastLines.length) console.error(lastLines.join('\n'));
    }
    void server?.close().finally(() => process.exit(code ?? 0));
  };
  tunnel.once('exit', (code) => {
    // ENOENT also fires 'exit' on some platforms; the error handler restarts with npx.
    if (tunnel.spawnfile === 'cloudflared' && tunnel.pid === undefined) return;
    onExit(code);
  });

  const stop = () => {
    tunnel.kill();
    void (server?.close() ?? Promise.resolve()).finally(() => process.exit(0));
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

main().catch((err) => {
  console.error(`Share failed: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
