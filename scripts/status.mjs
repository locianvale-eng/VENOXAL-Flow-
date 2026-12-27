#!/usr/bin/env node
// Everything at a glance: node scripts/status.mjs [--runs] [--json]
// Keys (present or not, never their value), tools, free disk, which map and media hosts answer, what the library holds, and
// videos and Blender scenes that are being made, with percent and time left. --runs shows only the last part (instant).
// `node scripts/doctor.mjs` goes deeper: it tries every key and the tools.
import './lib/brief.mjs';
import 'dotenv/config';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { findChromium } from './lib/chromium.mjs';
import { FOUND } from './lib/keys.mjs';
import { Library, tagsOf } from './lib/library.mjs';
import { moodsOf } from './lib/music.mjs';
import { blenderRuns, progressText, timeLeft, videoRuns } from './lib/runs.mjs';

export const HOSTS = [
  ['sentinel-cogs.s3.us-west-2.amazonaws.com', 'sharp satellite pictures (Sentinel-2)'], ['earth-search.aws.element84.com', 'finding Sentinel-2 pictures'], ['planetarycomputer.microsoft.com', 'far north and south (Landsat)'], ['landsateuwest.blob.core.windows.net', 'Landsat pictures'], ['naipeuwest.blob.core.windows.net', 'sharp aerial photos of the United States (NAIP)'], ['coastwatch.pfeg.noaa.gov', 'the sea floor (GEBCO)'],
  ['tiles.maps.eox.at', 'satellite map'], ['basemap.nationalmap.gov', 'very sharp, USA only'], ['gibs.earthdata.nasa.gov', 'NASA daily pictures'], ['s3.amazonaws.com', 'heights'], ['tiles.openfreemap.org', 'streets and buildings'], ['overpass-api.de', 'streets and buildings (spare)'],
  ['huggingface.co', 'word timings, voices'], ['pixabay.com', 'photos, clips'], ['api.pexels.com', 'photos, clips'], ['freesound.org', 'sounds'], ['api.sketchfab.com', '3D models'], ['api.polyhaven.com', '3D models, skies'],
  ['generativelanguage.googleapis.com', 'Gemini voice'],
];
/** any answer of the host itself counts; a refusal by the network does not */
export async function reach(host, ms = 6000) {
  const out = await new Promise((done) => execFile('curl', ['-sS', '-o', os.devNull, '-m', String(ms / 1000), '-w', '%{http_code} %{http_connect}', `https://${host}/`], (_, o) => done(String(o))));
  const [code, connect] = out.trim().split(' ').map(Number); return code > 0 && !(connect >= 400);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), argv = process.argv.slice(2), only = argv.includes('--runs');
  const s = { videos: videoRuns().slice(0, 6), blender: blenderRuns(path.join(root, 'library/media/blender')) };
  if (!only) {
    const home = path.join(os.homedir(), '.venoxal'), has = (c, a = ['-version']) => !spawnSync(c, a, { stdio: 'ignore' }).error, py = (v) => fs.existsSync(path.join(home, v, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python'));
    s.keys = Object.fromEntries(Object.entries(FOUND).map(([k, v]) => [k, !!v]));
    s.tools = { ffmpeg: has('ffmpeg'), chromium: !!findChromium(), blender: !!process.env.BLENDER_PYTHON || py('bpyenv'), 'satellite reader': py('geoenv'), 'app built': fs.existsSync(path.join(root, 'dist/render.html')), packages: fs.existsSync(path.join(root, 'node_modules')) };
    try { const d = fs.statfsSync(root); s.diskFreeGB = +((d.bavail * d.bsize) / 1e9).toFixed(1); } catch { /* unknown */ }
    const lib = new Library(path.join(root, 'library')), n = {}; for (const i of lib.items) if (fs.existsSync(lib.filePath(i))) { const k = tagsOf(i).includes('music') ? 'music' : i.type === 'audio' ? 'sounds' : { model3d: '3D models', image: 'pictures', video: 'clips', hdri: 'skies' }[i.type] ?? i.type; n[k] = (n[k] ?? 0) + 1; }
    let packs = 0; try { packs = JSON.parse(fs.readFileSync(path.join(root, 'library/packs.json'), 'utf8')).files.filter((f) => f.name.endsWith('.zip')).length; } catch { /* no list */ }
    s.library = { ...n, moods: moodsOf(lib), knownPacks: packs };
    s.hosts = Object.fromEntries(await Promise.all(HOSTS.map(async ([h]) => [h, await reach(h)])));
  }
  if (argv.includes('--json')) { console.log(JSON.stringify(s)); process.exit(0); }
  const split = (o) => [Object.keys(o).filter((k) => o[k]), Object.keys(o).filter((k) => !o[k])], line = (name, o, no) => { const [y, n] = split(o); console.log(`${name.padEnd(9)} ${y.join(', ') || 'none'}${n.length ? `\n          ${no}: ${n.join(', ')}` : ''}`); };
  if (!only) {
    line('Keys', s.keys, 'missing'); line('Tools', s.tools, 'missing'); console.log(`Disk      ${s.diskFreeGB ?? '?'} GB free${s.diskFreeGB < 3 ? ' (little: delete library/media/blender/*.frames, node scripts/tiles.mjs prune)' : ''}`);
    const { moods, knownPacks, ...n } = s.library; console.log(`Library   ${Object.entries(n).map(([k, v]) => `${v} ${k}`).join(', ') || 'empty'}${moods.length ? `\n          music moods: ${moods.join(', ')}` : ''}\n          ${knownPacks} packs are known: node scripts/packs.mjs need story.json`);
    const [y, no] = split(s.hosts); console.log(`Network   ${y.length} of ${HOSTS.length} hosts answer`); if (no.length) console.log(no.map((h) => `          no: ${h} (${HOSTS.find((x) => x[0] === h)[1]})`).join('\n'));
  }
  const ago = (t) => { const m = Math.round((Date.now() - t) / 60000); return m < 90 ? `${m} min ago` : `${Math.round(m / 60)} h ago`; };
  console.log(`Running   ${[...s.videos, ...s.blender].filter((r) => r.running).length || 'nothing'}`);
  for (const r of s.videos) {
    const left = r.percent > 3 && r.stepStart ? ((Date.now() - r.stepStart) / r.percent) * (100 - r.percent) / 1000 : null;
    console.log(`  ${r.running ? '▶' : r.end ? (r.code ? '✗' : '✓') : '■'} ${r.title ?? path.basename(r.out)}: ${r.running ? `${r.step}${r.percent != null ? ` ${r.percent}%, ${timeLeft(left)}` : ''}` : r.end ? `${r.code ? 'ended with something to fix' : 'done'} ${ago(r.end)}` : `stopped at "${r.step}", run the same command again to go on`}  (${r.out})`);
  }
  for (const r of s.blender) console.log(`  ${r.running ? '▶' : '■'} Blender ${path.basename(r.file)}: ${r.running ? progressText(r) : `stopped after ${r.done} frames, goes on when its video is made again`}`);
}
