import { test, expect } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { geoSpecProblems, blenderSpecProblems } from './lib/speccheck.mjs';
import { validateJob } from './validate.mjs';
import { blenderPython, renderBlender } from './blender.mjs';

test('A7: unknown country and misspelled keys are one message with "did you mean"', () => {
  const e = geoSpecProblems({ camra: [], countries: [{ name: 'Indai' }, { name: 'USA' }, { name: 'भारत' }], camera: [{ t: 0, center: [77, 28], zom: 4 }] });
  expect(e.length).toBe(3);
  expect(e.join('\n')).toMatch(/unknown key "camra".*"camera"[\s\S]*unknown key "zom".*"zoom"[\s\S]*unknown country "Indai".*"India"/);
  const job = { project: { duration: 1, tracks: [] }, assets: { m: { kind: 'procedural-geo', spec: { camra: [] } } } };
  expect(validateJob(job).join()).toContain('camera');
});
test('A7: a blender camera that follows a missing name; correct specs pass', () => {
  expect(blenderSpecProblems({ camra: [], objects: [{ kind: 'glb', name: 'ship', at: [0, 0] }], camera: [{ t: 0, orbit: { target: { follow: 'shp' }, radius: 9, azimuth: 0, elevation: 9 } }] }).length).toBe(2);
  for (const f of fs.readdirSync('examples').filter((x) => x.endsWith('.json'))) {
    const visit = (v) => { if (!v || typeof v !== 'object') return []; if (v.kind === 'procedural-geo' || (v.type === 'geo' && v.spec)) return geoSpecProblems(v.spec); if (v.type === 'blender' && v.spec) return blenderSpecProblems(v.spec); return Object.values(v).flatMap(visit); };
    expect([f, visit(JSON.parse(fs.readFileSync('examples/' + f, 'utf8')))]).toEqual([f, []]);
  }
});
let py = null; try { py = blenderPython(); } catch { /* not installed */ }
test.skipIf(!py)('A7: Blender orbits an object that does not move', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'bl-')), spec = path.join(d, 's.json');
  spawnSync(py, ['-c', `import bpy; bpy.ops.wm.read_factory_settings(use_empty=True); bpy.ops.mesh.primitive_cube_add(size=2); bpy.ops.export_scene.gltf(filepath=${JSON.stringify(path.join(d, 'c.glb'))}, export_format='GLB')`]);
  fs.writeFileSync(spec, JSON.stringify({ objects: [{ kind: 'glb', name: 'box', file: path.join(d, 'c.glb'), sizeM: 2, pos: [30, 0, 0] }], camera: [{ t: 0, orbit: { target: { follow: 'box' }, radius: 8, azimuth: 30, elevation: 20 } }] }));
  const dir = renderBlender(spec, path.join(d, 'o.mp4'), { seconds: 0.1, fps: 30, res: '90x160', samples: 1, frames: '1', quiet: true });
  expect(fs.existsSync(path.join(dir, 'f0001.png'))).toBe(true);
  fs.copyFileSync(path.join(dir, 'f0001.png'), '/tmp/w/follow.png');
}, 120000);
