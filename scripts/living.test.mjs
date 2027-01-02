import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { namedMoves } from './lib/plan.mjs';
import { makeView, tilesFor, layersFor, projectWorld } from '../src/engine/mapCamera.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'living-')), photo = path.join(dir, 'photo.png');
fs.writeFileSync(photo, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
const job = (story) => {
  const f = path.join(dir, 's.json'), o = path.join(dir, 'job.json'); fs.rmSync(o, { force: true });
  fs.writeFileSync(f, JSON.stringify({ title: 'x', voice: false, captions: false, music: false, sfx: false, ...story }));
  const r = spawnSync('node', ['scripts/story.mjs', f, o], { encoding: 'utf8' }); return { out: r.stdout + r.stderr, status: r.status, specs: fs.existsSync(o) ? Object.values(JSON.parse(fs.readFileSync(o, 'utf8')).assets).map((a) => a.spec).filter(Boolean) : [] };
};

test('a new story gets satellite moves by name instead of plain places, never the same twice in a row', () => {
  const s = namedMoves([{ use: 'map.place', place: 'Lae', close: true, say: 'a' }, { use: 'map.route', from: 'Lae', to: 'Oslo' }, { use: 'map.place', place: 'Oslo' }]);
  expect(s.map((x) => x.use)).toEqual(['map.move', 'map.route', 'map.move']); expect(s[0]).toMatchObject({ place: 'Lae', label: 'Lae', say: 'a' }); expect(s[0].close).toBeUndefined(); expect(s[0].move).not.toBe(s[2].move);
});
test('"living" reaches the maps of the story; a story without it is left as it was', () => {
  const scenes = [{ use: 'map.country', place: 'India', duration: 4, say: 'a' }], on = job({ living: true, scenes }), off = job({ scenes });
  expect(on.status).toBe(0); expect(on.specs[0]).toMatchObject({ living: true, natural: true, cameraRhythm: 'kick' });
  expect(off.specs[0].living).toBeUndefined(); expect(off.specs[0].move).toBeUndefined(); expect(job({ living: 'yes', scenes }).status).toBe(1);
}, 30000);
test('a photo beside the map: the map keeps its own part of the picture, a missing photo is named', () => {
  const scene = (image) => ({ living: true, scenes: [{ use: 'map.move', move: 'tilt', place: [85.32, 27.71], duration: 4, say: 'a', overlay: [{ type: 'split', image, side: 'top', share: 0.45, t: 1 }] }] });
  expect(job(scene(photo)).specs[0].split).toEqual({ side: 'top', share: 0.45 }); const bad = job(scene('/nowhere.jpg')); expect(bad.status).toBe(1); expect(bad.out).toContain('/nowhere.jpg');
}, 30000);
test('rows: a strongly tilted camera gets sharp tiles at its feet, and far fewer tiles in all', () => {
  const v = makeView({ lon: 6.87, lat: 45.83, zoom: 12.6, pitch: 73, bearing: 200 }, 1080, 1920), zs = layersFor(v, 8, 14, 7), top = zs.at(-1);
  expect(tilesFor(v, top)).toEqual([]);   // one box round everything: too many, so none at all
  const near = tilesFor(v, top, undefined, true); expect(near.length).toBeGreaterThan(4); const count = (...a) => zs.reduce((n, z) => n + tilesFor(v, z, ...a).length, 0); expect(count(undefined, true)).toBeLessThan(count(Infinity) / 4);
  const k = 2 ** (v.cam.zoom - top) * 256, rows = near.map((t) => projectWorld(v, (t.wx + 0.5) * k, (t.y + 0.5) * k)[1]); expect(Math.max(...rows)).toBeGreaterThan(1920 * 0.8);
});
