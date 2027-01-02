#!/usr/bin/env node
// Ready grounds for shot.cutout: one wide still each, a level camera 1.4 m above flat land, sun from the same side as on the ready people.
//   node scripts/dev/make-grounds.mjs <3D library>/assets/grounds [--only grass,snow] [--res 4400x1700] [--samples 24]
// Writes <name>.webp and grounds.json: how far the picture reaches, in parts of the distance (u to each side, top and bottom from the horizon).
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { blenderPython } from '../blender.mjs';
const args = process.argv.slice(2), opt = (k, d) => { const i = args.indexOf(`--${k}`); return i < 0 ? d : args[i + 1]; }, out = args[0], HIGH = 1.4, TALL = 0.43;
if (!out) { console.error('usage: node scripts/dev/make-grounds.mjs <library>/assets/grounds'); process.exit(1); }
const res = opt('res', '4400x1700'), [w, h] = res.split('x').map(Number), sky = { snow: '#c9d6e2', ice: '#c4dbe8', desert: '#dcd2bf' }, file = path.join(out, 'grounds.json'), all = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : {};
fs.mkdirSync(out, { recursive: true });
for (const ground of opt('only', 'grass,desert,snow,steppe,ice').split(',')) {
  const air = sky[ground] ?? '#bdd2e4', tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'ground-')), spec = path.join(tmp, 'spec.json'), key = { pos: [0, HIGH, 0], look: [0, HIGH, -100], fov: (2 * Math.atan(TALL) * 180) / Math.PI };
  fs.writeFileSync(spec, JSON.stringify({ sun: { azimuth: 220, elevation: 50, energy: 3.2 }, haze: false, clouds: 0.45, view: 'Khronos PBR Neutral', objects: [{ kind: 'shot', name: 'hero', air, model: 'plate', ground, seed: 4, cast: [] }], camera: [{ t: 0, ...key }, { t: 1, ...key }] }));
  const r = spawnSync(blenderPython(), ['-W', 'ignore', 'scripts/blender/render3d.py', spec, path.join(tmp, 'f'), '--res', res, '--samples', opt('samples', '24'), '--frames', '1-1', '--seconds', '1'], { encoding: 'utf8', maxBuffer: 1e9 }), png = fs.readdirSync(tmp, { recursive: true }).map(String).find((f) => f.endsWith('.png'));
  if (!png) { console.error(`${ground}: no picture\n${(r.stderr + r.stdout).slice(-1500)}`); process.exit(1); }
  const f = spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', path.join(tmp, png), '-c:v', 'libwebp', '-quality', '86', path.join(out, `${ground}.webp`)], { encoding: 'utf8' }); if (f.status) { console.error(f.stderr); process.exit(1); }
  all[ground] = { file: `${ground}.webp`, u: +((TALL * w) / h).toFixed(4), top: -TALL, bottom: TALL, high: HIGH }; fs.writeFileSync(file, JSON.stringify(all, null, 2) + '\n'); console.log(`${ground}: ${Math.round(fs.statSync(path.join(out, `${ground}.webp`)).size / 1024)} KB`);
}
