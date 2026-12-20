/**
 * One-click setup, second half. setup.sh / setup.bat install Node.js and the
 * app's packages, then run this:
 *
 *   npm run setup            # check everything, make the demo video, start the app
 *   npm run setup -- --start # only start the app (and the demo if it is missing)
 *   npm run setup -- --no-start --no-demo
 *
 * Every step is free and safe to run again: it skips what is already done, and
 * a step that fails only prints a note, so the app still starts.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import { DEFAULT_PORT, claudeDesktopConfigPaths, mergeDesktopConfig, stdioLaunch } from './setupHelpers';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
process.chdir(root);
const isWin = process.platform === 'win32';
const args = new Set(process.argv.slice(2));
const startOnly = args.has('--start');
const port = Number(process.env.PORT) || DEFAULT_PORT;
const appUrl = `http://localhost:${port}`;

const ok = (msg: string) => console.log(`  [ok] ${msg}`);
const note = (msg: string) => console.log(`  [--] ${msg}`);
const step = (msg: string) => console.log(`\n== ${msg}`);

function run(cmd: string, cmdArgs: string[], opts: { quiet?: boolean; shell?: boolean; timeoutMs?: number } = {}): Promise<{ code: number; out: string }> {
  return new Promise((resolve) => {
    let out = '';
    let child;
    try {
      child = spawn(cmd, cmdArgs, { cwd: root, shell: opts.shell ?? false, windowsHide: true, stdio: opts.quiet ? 'pipe' : ['ignore', 'inherit', 'inherit'] });
    } catch {
      resolve({ code: -1, out: '' });
      return;
    }
    const timer = opts.timeoutMs ? setTimeout(() => child.kill(), opts.timeoutMs) : undefined;
    child.stdout?.on('data', (d) => (out += d));
    child.stderr?.on('data', (d) => (out += d));
    child.on('error', () => resolve({ code: -1, out }));
    child.on('close', (code) => {
      if (timer) clearTimeout(timer);
      resolve({ code: code ?? -1, out });
    });
  });
}

/** Runs a program by name; on Windows also tries the .cmd shim npm installs (needs the shell). */
async function runTool(name: string, toolArgs: string[], opts: { quiet?: boolean; timeoutMs?: number } = {}) {
  const res = await run(name, toolArgs, opts);
  if (res.code !== -1 || !isWin) return res;
  const quoted = toolArgs.map((a) => (/[\s"&|<>^]/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a));
  return run(`${name}.cmd`, quoted, { ...opts, shell: true });
}

function makeEnvFile() {
  step('Settings file (.env)');
  if (fs.existsSync('.env')) return ok('.env is already there; your keys are kept.');
  fs.copyFileSync('.env.example', '.env');
  ok('Made .env. Stock clips need a free Pexels key later; everything else works without keys.');
}

async function checkBrowser() {
  step('Browser for rendering videos');
  const { chromium } = await import('playwright-core');
  const tries: [string, Parameters<typeof chromium.launch>[0]][] = [];
  if (process.env.VENOXAL_CHROME_PATH) tries.push([process.env.VENOXAL_CHROME_PATH, { executablePath: process.env.VENOXAL_CHROME_PATH }]);
  tries.push(['Google Chrome', { channel: 'chrome' }], ['Microsoft Edge', { channel: 'msedge' }], ['Chromium for Playwright', {}]);
  for (const [label, opts] of tries) {
    try {
      const b = await chromium.launch({ ...opts, headless: true, timeout: 30_000 });
      await b.close();
      return ok(`Using ${label}.`);
    } catch {
      // try the next one
    }
  }
  note('No Chrome or Edge found. Downloading a free Chromium (about 150 MB, once)...');
  const res = await run(process.execPath, [path.join('node_modules', 'playwright-core', 'cli.js'), 'install', 'chromium']);
  if (res.code === 0) ok('Chromium installed.');
  else note('Could not download Chromium. Install Google Chrome (free) and run setup again.');
}

async function findPython(): Promise<string[] | null> {
  if (process.platform === 'darwin') {
    // On a Mac without developer tools, "python3" pops up an install window; skip it there.
    const xc = await run('xcode-select', ['-p'], { quiet: true });
    if (xc.code !== 0 && !fs.existsSync('/opt/homebrew/bin/python3') && !fs.existsSync('/usr/local/bin/python3')) return null;
  }
  const names = isWin ? [['py', '-3'], ['python'], ['python3']] : [['python3'], ['python']];
  for (const n of names) {
    const res = await run(n[0], [...n.slice(1), '-c', 'import sys; print(sys.version_info >= (3, 9))'], { quiet: true, timeoutMs: 20_000 });
    if (res.code === 0 && res.out.trim().endsWith('True')) return n;
  }
  return null;
}

function setEnvValue(key: string, value: string) {
  const file = '.env';
  const text = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
  const line = `${key}="${value.replace(/\\/g, '/')}"`;
  const re = new RegExp(`^${key}=.*$`, 'm');
  fs.writeFileSync(file, re.test(text) ? text.replace(re, line) : `${text.trimEnd()}\n\n# Set by setup: the Piper voice program.\n${line}\n`);
  process.env[key] = value;
}

async function installPiper() {
  step('Natural voice (Piper)');
  const venv = path.join(root, '.venoxal-tools', 'piper');
  const piperBin = path.join(venv, isWin ? 'Scripts' : 'bin', isWin ? 'piper.exe' : 'piper');
  if (!fs.existsSync(piperBin)) {
    const py = await findPython();
    if (!py) {
      note(`Python is not installed, so the computer's own voice will be used (works fine).`);
      note('For a nicer voice later: install Python from python.org and run setup again.');
      return;
    }
    console.log('  Installing Piper in the app folder (about 30 MB, once)...');
    const mk = await run(py[0], [...py.slice(1), '-m', 'venv', venv], { quiet: true });
    const vpy = path.join(venv, isWin ? 'Scripts' : 'bin', isWin ? 'python.exe' : 'python');
    const pip = mk.code === 0 ? await run(vpy, ['-m', 'pip', 'install', '--disable-pip-version-check', '-q', 'piper-tts'], { quiet: true }) : mk;
    if (pip.code !== 0 || !fs.existsSync(piperBin)) {
      note(`Piper could not be installed, so the computer's own voice will be used.`);
      note((pip.out || '').trim().split('\n').slice(-2).join(' ').slice(0, 300));
      return;
    }
  }
  setEnvValue('VENOXAL_PIPER_BIN', piperBin);
  try {
    const { ensurePiperVoice } = await import('../server/tts/engines');
    const { defaultPiperVoice } = await import('../server/tts/voices');
    const voice = defaultPiperVoice('en', 'female');
    if (voice) await ensurePiperVoice(voice);
    ok(`Piper is ready${voice ? ` with the English voice ${voice}` : ''}.`);
  } catch (err) {
    ok('Piper is installed. Its voice downloads the first time Claude uses it.');
    note(err instanceof Error ? err.message.slice(0, 200) : String(err));
  }
}

async function registerClaude() {
  step('Connect Claude');
  const launch = stdioLaunch(root, process.execPath);
  let any = false;

  // Claude Code (the "claude" command), for every folder.
  const has = await runTool('claude', ['--version'], { quiet: true, timeoutMs: 30_000 });
  if (has.code === 0) {
    await runTool('claude', ['mcp', 'remove', 'venoxal', '--scope', 'user'], { quiet: true, timeoutMs: 30_000 });
    const add = await runTool('claude', ['mcp', 'add', '--scope', 'user', 'venoxal', '--', launch.command, ...launch.args], { quiet: true, timeoutMs: 30_000 });
    if (add.code === 0) {
      ok('Claude Code can now use Venoxal Flow (tool name "venoxal").');
      any = true;
    } else note(`Could not add it to Claude Code: ${add.out.trim().slice(0, 200)}`);
  }

  // Claude Desktop app.
  const local = process.env.LOCALAPPDATA;
  const storeDirs =
    isWin && local && fs.existsSync(path.join(local, 'Packages'))
      ? fs.readdirSync(path.join(local, 'Packages')).filter((d) => d.startsWith('Claude_')).map((d) => path.join(local, 'Packages', d))
      : [];
  for (const file of claudeDesktopConfigPaths(process.platform, process.env, os.homedir(), storeDirs)) {
    if (!fs.existsSync(path.dirname(file))) continue;
    try {
      const before = fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '';
      if (before) fs.writeFileSync(`${file}.before-venoxal`, before);
      fs.writeFileSync(file, mergeDesktopConfig(before, launch));
      ok(`Claude Desktop can now use Venoxal Flow. Quit Claude Desktop fully and open it again once.`);
      any = true;
    } catch (err) {
      note(`Could not update ${file}: ${err instanceof Error ? err.message : err}`);
    }
  }
  if (!any) {
    note('Claude Code or Claude Desktop was not found on this computer.');
    note('Install Claude Desktop (claude.ai/download) and run setup again to connect it.');
  }
}

async function makeDemo() {
  step('Demo video');
  const res = await run(process.execPath, [path.join('node_modules', 'tsx', 'dist', 'cli.mjs'), path.join('scripts', 'demo.ts'), '--if-missing']);
  if (res.code !== 0) note('The demo video could not be made; the app still works. Details are above.');
}

async function appIsUp(): Promise<boolean> {
  try {
    return (await fetch(`http://127.0.0.1:${port}/exports`, { signal: AbortSignal.timeout(3000) })).ok;
  } catch {
    return false;
  }
}

function openInBrowser(target: string) {
  const [cmd, a] = isWin ? ['rundll32', ['url.dll,FileProtocolHandler', target]] : process.platform === 'darwin' ? ['open', [target]] : ['xdg-open', [target]];
  const child = spawn(cmd, a as string[], { detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}

async function startApp() {
  step('Starting the app');
  const demo = path.join(root, 'exports', 'venoxal-demo.mp4');
  if (await appIsUp()) {
    ok(`The app is already running at ${appUrl}`);
  } else {
    const { startServer } = await import('../server');
    await startServer({ port });
  }
  openInBrowser(appUrl);
  if (!startOnly && fs.existsSync(demo)) openInBrowser(`${appUrl}/exports`);
  console.log(`
==============================================================
  Venoxal Flow is running:  ${appUrl}
  Your videos:              ${appUrl}/exports
                            (files in ${path.join(root, 'exports')})

  Now ask Claude, for example:
    "Use venoxal to make a 20 second video about morning tea,
     with voiceover and captions, then export it."

  Keep this window open while you work. Close it to stop.
==============================================================
`);
}

async function main() {
  console.log(`Venoxal Flow setup (Node ${process.version}, ${process.platform})`);
  if (!startOnly) {
    makeEnvFile();
    await checkBrowser();
    await installPiper();
    await registerClaude();
  } else if (!fs.existsSync('.env')) {
    makeEnvFile();
  }
  if (!args.has('--no-demo')) await makeDemo();
  if (!args.has('--no-start')) await startApp();
  else console.log('\nSetup finished.');
}

main().catch((err) => {
  console.error(`\nSetup stopped: ${err instanceof Error ? err.message : err}`);
  process.exit(1);
});
