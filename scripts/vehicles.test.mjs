import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { Library, realVehicle, resolveCast } from './lib/library.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'real-')), models = path.join(dir, 'assets/models'), quiet = () => {}; fs.mkdirSync(models, { recursive: true }); for (const k of ['truck', 'helicopter', 'plane', 'car']) fs.writeFileSync(path.join(models, `real-${k}.glb`), 'x');
const cast = (word, more, dirs = [dir]) => { const c = { word, ...more }; resolveCast({ objects: [{ kind: 'shot', cast: [c] }] }, new Library(path.join(dir, 'empty')), '/app', dirs); return path.basename(path.dirname(c.file)) + '/' + path.basename(c.file); };
test('stories without "vehicles": "real" keep the built-in vehicles, marked ones get the realistic ones', () => {
  for (const k of ['truck', 'helicopter', 'plane', 'car']) { expect(cast(k)).toBe(`vehicles/${k}.glb`); expect(cast(k, { real: true })).toBe(`models/real-${k}.glb`); }
  for (const k of ['fighter', 'ship', 'train', 'soldier']) expect(cast(k, { real: true }, [])).toBe(`vehicles/${k}.glb`);
});
test('a bare word is exact, a special one is not; no fighter becomes an airliner', () => {
  const r = (w, exact) => realVehicle(w, { exact, dirs: [dir] })?.pose.kind ?? null;
  expect(r('airliner', true)).toBe('plane'); expect(r('trucks', true)).toBe('truck'); expect(r('fire truck', true)).toBe(null); expect(r('fire truck')).toBe('truck'); expect(r('fighter plane')).toBe(null); expect(r('cargo ship')).toBe(null); expect(r('cart')).toBe(null);
});
test('without the 3D library the built-in ones are used, and that is said once', () => {
  const said = []; expect(realVehicle('car', { dirs: [], say: (t) => said.push(t) })).toBe(null); realVehicle('car', { dirs: [], say: (t) => said.push(t) }); expect(said.length).toBe(1); expect(cast('car', { real: true }, [])).toBe('vehicles/car.glb');
});
test('npm run video and the scaffold write the mark into new stories only', () => {
  const at = fs.mkdtempSync(path.join(os.tmpdir(), 'new-')); fs.writeFileSync(path.join(at, 'script.txt'), 'A plane flies from India to Dubai. It takes three hours.\n');
  const run = () => spawnSync('node', ['scripts/video.mjs', at, '--plan', '--offline'], { encoding: 'utf8', cwd: path.resolve(import.meta.dirname, '..') }); run(); const file = path.join(at, 'story.json'), s = JSON.parse(fs.readFileSync(file, 'utf8')); expect([s.vehicles, s.trees, s.quality, s.earth]).toEqual(['real', 'flat', 'fine', 'fine']);
  delete s.vehicles; delete s.trees; delete s.quality; delete s.earth; fs.writeFileSync(file, JSON.stringify(s)); run(); const old = JSON.parse(fs.readFileSync(file, 'utf8')); expect([old.vehicles, old.trees, old.quality, old.earth]).toEqual([undefined, undefined, undefined, undefined]);
}, 60000);
