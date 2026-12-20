#!/usr/bin/env node
// One command to check the setup:  node scripts/doctor.mjs   (npm run doctor)
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findChromium } from './lib/chromium.mjs';
import { Library } from './lib/library.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
let bad = 0;
const row = (ok, name, note = '', required = true) => { console.log(`${ok ? '✅' : required ? '❌' : '⚠️ '} ${name}${note ? '  — ' + note : ''}`); if (!ok && required) bad++; };
const sh = (c, a) => { try { return execFileSync(c, a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };

row(Number(process.versions.node.split('.')[0]) >= 18, 'Node', process.version);
const ff = sh('ffmpeg', ['-version']); row(!!ff, 'ffmpeg', ff ? ff.split('\n')[0].slice(0, 40) : 'install ffmpeg (needed to make the MP4)');
const ch = findChromium(); row(!!ch, 'Chrome/Chromium', ch || 'install Chrome, or set CHROMIUM_PATH');
row(fs.existsSync(path.join(root, 'node_modules')), 'dependencies', 'run: npm install  (or bun install)');
row(fs.existsSync(path.join(root, 'dist/render.html')), 'app built', 'first render builds it automatically', false);
const lib = new Library(path.join(root, 'library')); const probs = lib.verify();
row(!probs.length, 'library', probs.length ? probs[0] : `${lib.items.length} items, licences OK`);
for (const [k, why] of [['PIXABAY_API_KEY', 'Pixabay photos/videos'], ['PEXELS_API_KEY', 'Pexels photos/videos'], ['FREESOUND_API_KEY', 'sounds'], ['GEMINI_API_KEY', 'AI images + voice']])
  row(!!process.env[k], k, process.env[k] ? 'set' : `missing (${why})`, false);
console.log(bad ? `\n${bad} problem(s) above must be fixed.` : '\nReady. Try: node scripts/render.mjs examples/shrine.job.json out.mp4 --max-seconds 3');
process.exit(bad ? 1 : 0);
