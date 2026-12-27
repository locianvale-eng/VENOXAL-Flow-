#!/usr/bin/env node
// New chat, new computer: one command makes everything ready.   npm run ready [-- <folder with files from the Drive library>]
// Installs what is missing (packages, app, word timings, OpenCV), imports packs and the key file from the folder, and then says exactly
// which files are still to be fetched from the Drive library. Safe to run again: what is there already is skipped.
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), at = (f) => path.join(root, f), folder = process.argv.slice(2).find((a) => !a.startsWith('--')), t0 = Date.now(), rows = [];
const row = (ok, what, note = '') => rows.push(`${ok ? '✓' : '✗'} ${what}${note ? `: ${note}` : ''}`), last = (t) => String(t).trim().split('\n').at(-1)?.slice(0, 160) ?? '';
const run = (cmd, args) => new Promise((done) => { const c = spawn(cmd, args, { cwd: root, shell: process.platform === 'win32' && cmd === 'npm' }); let out = ''; c.stdout.on('data', (b) => { out += b; }); c.stderr.on('data', (b) => { out += b; }); c.on('error', (e) => done({ code: 1, out: e.message })); c.on('close', (code) => done({ code, out })); });
const has = (c, a = ['-version']) => spawnSync(c, a, { stdio: 'ignore' }).status === 0;

if (!fs.existsSync(at('node_modules/tsx'))) { const bun = has('bun', ['--version']), r = await run(bun ? 'bun' : 'npm', ['install']); if (r.code) { console.error(`the packages could not be installed: ${last(r.out)}`); process.exit(1); } row(true, 'packages', `installed with ${bun ? 'bun' : 'npm'}`); } else row(true, 'packages');
if (folder) {   // files that were fetched from Drive: the keys go to their own place, packs into the library
  if (!fs.existsSync(folder)) { console.error(`${folder} is not there`); process.exit(1); }
  const key = fs.readdirSync(folder).find((f) => /^venoxal_keys.*\.txt$/i.test(f)), dir = process.env.VENOXAL_KEYS_DIR || path.join(os.homedir(), '.venoxal/keys');
  if (key && !fs.existsSync(path.join(dir, 'venoxal_keys.txt'))) { fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); fs.copyFileSync(path.join(folder, key), path.join(dir, 'venoxal_keys.txt')); fs.chmodSync(path.join(dir, 'venoxal_keys.txt'), 0o600); }
}
const node = (f, ...a) => run(process.execPath, [at(`scripts/${f}`), ...a]), zips = folder && fs.readdirSync(folder).some((f) => /\.zip$/i.test(f));
const [build, ears, eyes, packs] = await Promise.all([
  fs.existsSync(at('dist/render.html')) ? { code: 0, out: 'built' } : run(process.execPath, [at('node_modules/vite/bin/vite.js'), 'build']),
  node('setup-whisper.mjs'), node('setup-vision.mjs'), zips ? node('packs.mjs', 'import', path.resolve(folder)) : null]);
row(!build.code, 'app', build.code ? last(build.out) : ''); row(!/NOT/.test(ears.out), 'word times', /NOT/.test(ears.out) ? last(ears.out) : ''); row(!/NOT/.test(eyes.out), 'film scenes', /NOT/.test(eyes.out) ? last(eyes.out) : '');
if (packs) row(!packs.code, 'packs', last(packs.out.split('\n').filter((l) => /film packs|files in the library/.test(l)).join('; ') || packs.out));
row(has('ffmpeg'), 'ffmpeg', has('ffmpeg') ? '' : 'install it, no video without it');
const { loadKeys } = await import('./lib/keys.mjs'), { FILM_DIR, PACK_OF } = await import('./lib/film.mjs'), { Library, tagsOf } = await import('./lib/library.mjs');
const keys = Object.entries(loadKeys({ ...process.env })).filter(([, v]) => v).map(([k]) => k); row(keys.length > 2, 'keys', keys.join(', ') || 'none');
const list = JSON.parse(fs.readFileSync(at('library/packs.json'), 'utf8')).files, lib = new Library(at('library')), here = lib.items.filter((i) => fs.existsSync(lib.filePath(i)) && !String(i.id).startsWith('sfx-synth-'));
const want = [...new Set(Object.values(PACK_OF).flat())].filter((p) => !fs.existsSync(path.join(FILM_DIR, p, 'licence.json'))).map((p) => `film-${p}.zip`); if (here.filter((i) => tagsOf(i).includes('sfx')).length < 60) want.push(...list.filter((f) => /^sfx_core/.test(f.name)).map((f) => f.name));
const T = path.join(FILM_DIR, 'tiles'); if (!fs.existsSync(T) || fs.readdirSync(T).length < 50) want.push(...list.filter((f) => /^film-tiles/.test(f.name)).map((f) => f.name));
const ok = rows.every((r) => r.startsWith('✓') || r.startsWith('✗ keys'));
rows.filter((r) => r.startsWith('✗')).forEach((r) => console.log(r)); console.log(rows.filter((r) => r.startsWith('✓')).map((r) => r.replace(/^✓ /, '')).join(', ').replace(/^/, '✓ '));
if (keys.length <= 2) console.log('fetch from Drive: venoxal_keys.txt (folder "01 API Keys (private)"), never print it');
if (want.length) console.log(`fetch from Drive into one folder, then: npm run ready -- <folder>\n${want.map((n) => { const f = list.find((x) => x.name === n); return `${n}${f?.drive_id ? ` ${f.drive_id}` : ''}`; }).join('\n')}`);
console.log(`${ok ? (want.length ? 'READY, better with the files above' : 'READY') : 'NOT READY'} (${Math.round((Date.now() - t0) / 1000)} s). A video: npm run video -- <folder with voice and script>`); process.exit(ok ? 0 : 1);
