// The sea round islands: even, without brown patches, holes or straight edges, and the island itself without clouds.
// Offline the parts are tested with made-up pictures; VENOXAL_NET=1 reads 20 real islands (about 3 minutes).
import { expect, test } from 'bun:test'; import { spawnSync } from 'node:child_process'; import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
const dir = path.resolve(import.meta.dir, 'lib'), py = [path.join(os.homedir(), '.venoxal/geoenv/bin/python'), 'python3'].find((p) => spawnSync(p, ['-c', 'import rasterio, PIL, numpy'], { stdio: 'ignore' }).status === 0);
const run = (code, ...a) => { const r = spawnSync(py, ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(dir)})\nimport math, os, json, numpy as np, coast, s2_tiles as s\n${code}`, ...a], { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status !== 0) throw new Error(r.stderr.slice(-1500)); return r.stdout.trim(); };
export const ISLANDS = { Malta: [14.4, 35.92, 60], Socotra: [53.9, 12.48, 160], 'La Palma': [-17.87, 28.68, 70], 'Tristan da Cunha': [-12.28, -37.11, 30], Pitcairn: [-130.1, -25.07, 30], Bouvet: [3.36, -54.42, 16], Falkland: [-59.2, -51.7, 240], 'Easter Island': [-109.35, -27.12, 35], 'Saint Helena': [-5.71, -15.96, 25], Nauru: [166.93, -0.53, 10], Santorini: [25.43, 36.4, 25], Bermuda: [-64.76, 32.31, 35], Maldives: [73.5, 4.17, 30], Faroe: [-6.9, 62.05, 120], Zanzibar: [39.35, -6.15, 110], Capri: [14.24, 40.55, 12], Guam: [144.78, 13.45, 60], Reunion: [55.53, -21.12, 80], Singapore: [103.82, 1.35, 55], Orkney: [-3.0, 59.0, 90] };

test.skipIf(!py)('open water becomes one even sea; the coast, turquoise shallows and lakes stay', () => {
  const out = JSON.parse(run(`
W = 400; k = 60.0; box = (0, 0, W * k, W * k); y, x = np.mgrid[0:W, 0:W]; r = np.hypot(x - 200, y - 200); land = (r < 60) & ~(r < 12)      # an island with a lake
coast.outline = lambda b, w, h, wide=0: np.zeros((h, w), bool) if b[0] < 0 else np.zeros((h, w), bool)
def cover(b, w, h):
    X, Y = np.meshgrid(b[0] + (np.arange(w) + .5) / w * (b[2] - b[0]), b[3] - (np.arange(h) + .5) / h * (b[3] - b[1])); q = np.hypot(X / k - 200, W - Y / k - 200); return (q < 60) & ~(q < 12)
coast.cover = cover
coast.outline = lambda b, w, h, wide=0: coast.grow(cover(b, w, h) | (np.hypot(*np.meshgrid((b[0] + (np.arange(w) + .5) / w * (b[2] - b[0])) / k - 200, W - (b[3] - (np.arange(h) + .5) / h * (b[3] - b[1])) / k - 200)) < 60), 3)
pic = np.zeros((3, W, W), np.float32); pic[:] = np.array([95, 85, 70])[:, None, None]                                                       # brown glint everywhere
pic[:, land] = np.array([90, 120, 60])[:, None]; pic[:, r < 12] = np.array([70, 80, 60])[:, None]; reef = (r > 90) & (r < 110); pic[:, reef] = np.array([60, 170, 180])[:, None]
o, water = coast.paint(pic, box); far = (r > 130); print(json.dumps({'sea': np.abs(o[:, far] - np.array(coast.SEA)[:, None]).max().item(), 'land': np.abs(o[:, r < 55] - pic[:, r < 55]).max().item(), 'reef': o[0, (r > 97) & (r < 103)].mean().item(), 'glint': o[0, (r > 70) & (r < 80)].mean().item()}))`));
  expect(out.sea).toBeLessThan(2); expect(out.land).toBeLessThan(2); expect(out.reef).toBeGreaterThan(50); expect(out.glint).toBeLessThan(20);
}, 60000);
test.skipIf(!py)('pictures are chosen by the land: a cloud over the island counts, one over the sea does not, and both halves are covered', () => {
  const ids = JSON.parse(run(`
g = np.zeros((40, 40), bool); g[10:30, 10:30] = True
def c(kind):
    a = np.full((40, 40), 6); a[g] = 4
    if kind == 'cloudyland': a[12:28, 12:28] = 9
    if kind == 'west': a[:, 20:] = 0
    if kind == 'east': a[:, :20] = 0
    if kind == 'east2': a[:, :20] = 0; a[0:9] = 9
    return a
s.classes = lambda i, n: c(i['id']); f = lambda id, cloud, empty: {'id': id, 'cloud': cloud, 'empty': empty, 'date': '2024-07-01'}
print(json.dumps([[i['id'] for i in s.clearest([f('cloudyland', 1, 0), f('west', 0, 50), f('east2', 40, 50)], g, lambda i: 0)]]))`)); expect(ids[0].slice(0, 2).sort()).toEqual(['east2', 'west']);
}, 60000);

const net = process.env.VENOXAL_NET === '1';
test.skipIf(!py || !net)('20 real islands: clean sea, no holes, no clouds over the land', async () => {
  const root = process.env.VENOXAL_ISLANDS ?? fs.mkdtempSync(path.join(os.tmpdir(), 'islands-')), code = `
from PIL import Image
name, lon, lat, km = sys.argv[2], *map(float, sys.argv[3:6]); root = sys.argv[1]; z = min(14, max(8, round(math.log2(40075 * math.cos(math.radians(lat)) / km * 3)))); n = 2 ** z; x, y = (lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n
bx, by = round(x) - 2, round(y) - 2; g = {}
for i in range(bx, bx + 4):
    for j in range(by, by + 4):
        if not os.path.exists(f'{root}/s2/{z}/{i}/{j}.webp'): g.setdefault((i // 4 * 4, j // 4 * 4), []).append((i, j))
for (a, b), w in g.items(): s.block(root, z, a, b, 4, w)
im = np.zeros((1024, 1024, 4), np.uint8)
for i in range(bx, bx + 4):
    for j in range(by, by + 4):
        f = f'{root}/s2/{z}/{i}/{j}.webp'
        if os.path.exists(f): im[(j - by) * 256:(j - by + 1) * 256, (i - bx) * 256:(i - bx + 1) * 256] = np.asarray(Image.open(f).convert('RGBA'))
S = 2 * coast.E / n; box = (-coast.E + bx * S, coast.E - (by + 4) * S, -coast.E + (bx + 4) * S, coast.E - by * S); m = coast.sea(box, 1024, 1024); water, land = m; land = land if land is not None else ~water
rgb = im[..., :3].astype(int); lum = rgb @ [.299, .587, .114]; open_ = water & ~coast.grow(land, 12) & (im[..., 3] > 128); dirty = open_ & (lum > 34) & (rgb[..., 0] > rgb[..., 2] * .94)
print(json.dumps({'name': name, 'dirty': float(dirty.sum() / max(1, open_.sum())), 'hole': float((land & (im[..., 3] < 128)).sum() / max(1, land.sum())), 'white': float((land & (rgb.min(2) > 215)).sum() / max(1, land.sum()))}))`;
  const todo = Object.entries(ISLANDS), got = []; const { spawn } = await import('node:child_process');
  await Promise.all(Array.from({ length: 4 }, async () => { for (let q; (q = todo.shift());) got.push(JSON.parse(await new Promise((ok, no) => { const c = spawn(py, ['-c', `import sys; sys.path.insert(0, ${JSON.stringify(dir)})\nimport math, os, json, numpy as np, coast, s2_tiles as s\n${code}`, root, q[0], ...q[1].map(String)]); let o = '', e = ''; c.stdout.on('data', (d) => (o += d)); c.stderr.on('data', (d) => (e += d)); c.on('close', (k) => (k ? no(new Error(`${q[0]}: ${e.slice(-600)}`)) : ok(o))); }))); }));
  if (process.env.SHOW) console.log(got.map((g) => `${g.name}: dirty sea ${(g.dirty * 100).toFixed(2)} %, holes ${(g.hole * 100).toFixed(2)} %, white ${(g.white * 100).toFixed(1)} %`).join('\n'));
  const bad = got.filter((g) => g.dirty > 0.005 || g.hole > 0.005 || (g.white > 0.12 && g.name !== 'Bouvet')); expect(got.length).toBe(20); expect(bad).toEqual([]);   // Bouvet is ice
}, 900000);
