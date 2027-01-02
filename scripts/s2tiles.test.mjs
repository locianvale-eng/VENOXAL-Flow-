// A broken connection must not be stored as a hole in the satellite map (offline: the readers are replaced).
import { test, expect } from 'bun:test'; import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = path.resolve(import.meta.dir, 'lib'), py = [path.join(os.homedir(), '.venoxal/geoenv/bin/python'), 'python3'].find((p) => spawnSync(p, ['-c', 'import rasterio, PIL, numpy'], { stdio: 'ignore' }).status === 0);
const run = (broken) => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 's2-'));
  const r = spawnSync(py, ['-c', `
import sys; sys.path.insert(0, ${JSON.stringify(dir)})
import numpy as np, s2_tiles as s
s.time.sleep = lambda n: None
s.scenes = lambda root, sq, lat: [{'id': sq, 'url': sq}]
s.colour = lambda root, sc: (np.ones((s.G, s.G, 3), np.float32), np.array([31., 29., 34., 32.]))
calls = {}
def warp(url, box, w, h, ice=False):
    calls[url] = calls.get(url, 0) + 1
    if ${broken} < 0 and calls[url] == 1 or url.endswith('VV') and ${broken} > 0: raise OSError('connection lost')
    k = np.zeros((h, w), np.float32); k[:, :w // 2] = url.endswith('VV'); k[:, w // 2:] = 0 if url.endswith('VV') else 1
    return np.full((3, h, w), 90, np.uint8), k
s.warp = warp
s.block(sys.argv[1], 9, 300, 208, 4, [(300, 210), (303, 210)])`, out], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr);
  const have = [300, 303].map((x) => fs.existsSync(path.join(out, 's2/9', String(x), '210.webp'))); fs.rmSync(out, { recursive: true }); return have;
};
test.skipIf(!py)('one lost answer is asked again, a lost picture is not stored as a hole', () => {
  expect(run(0)).toEqual([true, true]);
  expect(run(-1)).toEqual([true, true]);          // first try fails everywhere
  expect(run(1)).toEqual([false, true]);          // the left picture never comes: only that tile is left out
}, 60000);
test.skipIf(!py)('a square across the edge of a latitude band is found under the other letter', () => {
  const r = spawnSync(py, ['-c', `
import sys; sys.path.insert(0, ${JSON.stringify(dir)})
import s2_tiles as s
s.scenes_of = lambda root, sq, lat: [sq] if sq in ('55MCM', '32NPP') else []
print(s.square(145.9, -8.06), *s.scenes('', s.square(145.9, -8.06), -8.06), *s.scenes('', '55MCM', -7.9), *s.scenes('', '32PPP', 8.1), len(s.scenes('', '55LCM', -10)))`], { encoding: 'utf8' });
  expect(r.stdout.trim()).toBe('55LCM 55MCM 55MCM 32NPP 0');
}, 60000);
