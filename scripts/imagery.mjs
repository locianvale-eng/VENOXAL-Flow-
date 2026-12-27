#!/usr/bin/env node
// What does the camera find at a place? Best free picture source, real metres per dot, closest sharp zoom, sample picture.
//   node scripts/imagery.mjs check "<place | lat,lon>" [--source s2|usgs|eox|gibs] [--out sample.png] [--no-picture]
import './lib/brief.mjs';
import fs from 'node:fs'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url'; import { tsImport } from 'tsx/esm/api';
import { IMAGERY, METRES, s2Dates, sharpZoom, sourcesAt } from './lib/imagery.mjs'; import { ensureTiles, SOURCES, tilePath } from './lib/tiles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), argv = process.argv.slice(2), opt = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const what = argv[1]; if (argv[0] !== 'check' || !what) { console.error('usage: imagery.mjs check "<place | lat,lon>" [--source s2|usgs|eox|gibs] [--out sample.png] [--no-picture]'); process.exit(2); }
const num = /^\s*(-?[\d.]+)\s*,\s*(-?[\d.]+)\s*$/.exec(what); let lon, lat, name = what, country;
if (num) { lat = Number(num[1]); lon = Number(num[2]); }
else { const { placeOf } = await tsImport('../src/engine/scenes/catalog.ts', import.meta.url); try { const p = placeOf(what); [lon, lat] = p.lonLat; name = p.name || what; country = p.a2; } catch (e) { console.error(e.message); process.exit(1); } }
const world = (z) => [((lon + 180) / 360) * 2 ** z, ((1 - Math.asinh(Math.tan((lat * Math.PI) / 180)) / Math.PI) / 2) * 2 ** z];
const list = opt('source') ? [opt('source')] : sourcesAt(lon, lat, { inUS: !country || country === 'US' }); let got = null; const missing = [];
for (const s of list) {
  const z = Math.min(SOURCES[s].maxZoom, Math.floor(sharpZoom(s, lat))), [x, y] = world(z), X = Math.floor(x - 1), Y = Math.floor(y - 1), keys = [];
  for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) keys.push(`${s}/${z}/${(X + i + 2 ** z) % 2 ** z}/${Y + j}`);
  const one = ensureTiles(keys.slice(4, 5)); if (one.failed.length) { missing.push(s); continue; }
  const r = argv.includes('--no-picture') ? { failed: [] } : ensureTiles(keys); got = { s, z, keys, failed: new Set(r.failed) }; break;
}
if (!got) { console.error(`No pictures could be read for ${name} (tried ${list.join(', ')}). Is the network open for these hosts?`); process.exit(1); }
const { s, z, keys, failed } = got, sharp = sharpZoom(s, lat), size = Math.round((156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** sharp * 1080), dates = s === 's2' ? s2Dates(lon, lat) : [];
console.log(`${name} (${lat.toFixed(3)}, ${lon.toFixed(3)})\n  source:   ${s} - ${IMAGERY[s].name}, ${IMAGERY[s].license}\n  detail:   ${METRES[s]} m per picture dot${dates.length ? `, taken ${dates.join(', ')}` : ''}\n  closest:  zoom ${sharp} (the video is then ${size >= 2000 ? (size / 1000).toFixed(1) + ' km' : size + ' m'} wide)\n  credit:   ${IMAGERY[s].credit.replace('[year]', dates[0]?.slice(0, 4) ?? '[year]')}`);
if (missing.length) console.log(`  not reachable here: ${missing.join(', ')}`);
if (METRES[s] > 3) console.log('  closer:   use a 3D scene of the place (Blender "place" with buildings); these pictures only get blurry');
if (!argv.includes('--no-picture')) {
  const out = path.resolve(opt('out') ?? path.join(root, 'library/media', `imagery-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.png`)); fs.mkdirSync(path.dirname(out), { recursive: true });
  const ok = keys.map((k) => (failed.has(k) || !fs.existsSync(tilePath(k)) ? null : tilePath(k))), args = ok.flatMap((f) => (f ? ['-i', f] : ['-f', 'lavfi', '-i', 'color=0x0d2945:s=256x256']));
  const r = spawnSync('ffmpeg', ['-y', '-v', 'error', ...args, '-filter_complex', `${ok.map((_, i) => `[${i}]format=rgb24,trim=end_frame=1[a${i}]`).join(';')};${ok.map((_, i) => `[a${i}]`).join('')}xstack=inputs=9:layout=${[0, 1, 2].flatMap((j) => [0, 1, 2].map((i) => `${i * 256}_${j * 256}`)).join('|')}`, '-frames:v', '1', out], { encoding: 'utf8' });
  console.log(r.status ? `  picture:  failed (${r.stderr.trim().split('\n').pop()})` : `  picture:  ${out} (${((256 * 3 * 156543.03 * Math.cos((lat * Math.PI) / 180)) / 2 ** z / 1000).toFixed(1)} km wide)`);
}
