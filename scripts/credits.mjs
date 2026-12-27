#!/usr/bin/env node
// YouTube-description credit lines for every asset a job actually uses.
//   node scripts/credits.mjs job.json [--out credits.txt]
// Lines: EOX Sentinel-2, (c) OpenStreetMap contributors (if OSM data), Freesound/Pixabay/Sketchfab authors with licence + link,
// Incompetech music. EXIT CODE 1 if any used asset is NC/ND, has an unknown licence or is not in the library.
import './lib/brief.mjs';
import './lib/keys.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { jobCredits, creditProblems } from './lib/credits.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [file, ...rest] = process.argv.slice(2);
if (!file) { console.error('usage: credits.mjs job.json [--out credits.txt]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(file, 'utf8')), lib = new Library(path.join(root, 'library'));
const bad = creditProblems(job, lib);
if (bad.length) { console.error('LICENCE PROBLEMS - do not publish:\n- ' + bad.join('\n- ')); process.exit(1); }
const { lines, notes, warnings } = jobCredits(job, lib);
const text = (lines.length ? lines.join('\n') : warnings.length ? '(no credit line known)' : '(no attribution required)') + warnings.map((w) => `\nWARNING: ${w}`).join('') + '\n' + notes.map((n) => `\n(note) ${n}`).join('');
const o = rest.indexOf('--out');
if (o >= 0) { fs.writeFileSync(rest[o + 1], text); console.log(`wrote ${rest[o + 1]}`); warnings.forEach((w) => console.warn(`WARNING: ${w}`)); } else console.log(text);
