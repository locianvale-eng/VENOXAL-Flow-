// readers of the real pictures and heights, on small files made here (no network)
import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { geoPython } from './lib/tiles.mjs';
import { imageryCredits, imageryProblems } from './lib/imagery.mjs';
const here = import.meta.dir, py = geoPython(), MAKE = `
import sys, json, math, numpy as np, rasterio
from rasterio.transform import from_bounds
E = 20037508.342789244; d = sys.argv[1]
def box(z, x, y, pad=1): s = 2 * E / 2 ** z; return -E + (x - pad) * s, E - (y + 1 + pad) * s, -E + (x + 1 + pad) * s, E - (y - pad) * s
def tif(name, a, b, **k):
    with rasterio.open(f'{d}/{name}', 'w', driver='GTiff', width=a.shape[2], height=a.shape[1], count=a.shape[0], dtype=a.dtype, crs='EPSG:3857', transform=from_bounds(*b, a.shape[2], a.shape[1]), **k) as o: o.write(a)
    return f'{d}/{name}'
`;
const run = (d, code) => { fs.writeFileSync(path.join(d, 'make.py'), MAKE + code); expect(spawnSync(py, ['-I', path.join(d, 'make.py'), d], { encoding: 'utf8' }).stderr).toBe(''); };
const read = (code, ...a) => spawnSync(py, ['-I', '-c', `import sys,numpy as np;from PIL import Image;${code}`, ...a], { encoding: 'utf8' }).stdout.trim();
const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'gr-'));

test('Landsat by year: only that year and its neighbours, and a cloud falls out', () => {
  const d = dir(); run(d, `
b = box(10, 700, 390); items = []
for n, (year, refl) in enumerate([(1990, .10), (1990, .11), (1991, .10), (1989, .60), (2020, .50)]):
    f = tif(f'{n}.tif', np.full((1, 400, 400), int((refl + .2) / 2.75e-5), np.uint16), b); q = tif(f'q{n}.tif', np.full((1, 400, 400), 64, np.uint16), b)
    items.append({'id': str(n), 'properties': {'eo:cloud_cover': n, 'datetime': f'{year}-07-20T00:00:00Z', 'platform': 'landsat-5'}, 'assets': {**{k: {'href': f} for k in ('red', 'green', 'blue')}, 'qa_pixel': {'href': q}}})
json.dump({'features': items}, open(d + '/items.json', 'w'))`);
  const go = (y) => spawnSync(py, [path.join(here, 'lib/landsat_years.py'), d, `${y}/10/700/390`], { encoding: 'utf8', env: { ...process.env, VENOXAL_LANDSAT_ITEMS: path.join(d, 'items.json') } }).stderr;
  expect(go(1990)).toBe(''); expect(read(`a=np.asarray(Image.open(sys.argv[1]).convert('RGBA'));print(int((a[...,3]>200).mean()*100),int(a[...,:3].std()<3))`, path.join(d, 'landsat1990/10/700/390.webp'))).toBe('100 1');
  expect(JSON.parse(fs.readFileSync(path.join(d, 'landsat1990/scenes/10-700-390-1x1.json'))).map((x) => x.id).sort()).toEqual(['0', '1', '2', '3']);
  expect(go(2005)).toMatch(/no picture of 2005/); fs.rmSync(d, { recursive: true, force: true });
}, 60000);
test('NAIP: newest photo on top, the older one only where it is missing', () => {
  const d = dir(); run(d, `
b = box(16, 12344, 25780, 5); items = []
for n, (year, v, cut) in enumerate([(2015, 60, False), (2021, 160, True)]):
    a = np.full((3, 900, 900), v, np.uint8); a[:, :, :450] *= 0 if cut else 1
    items.append({'id': str(n), 'properties': {'datetime': f'{year}-07-20T00:00:00Z', 'gsd': 3}, 'assets': {'image': {'href': tif(f'{n}.tif', a, b)}}})
json.dump({'features': items}, open(d + '/items.json', 'w'))`);
  expect(spawnSync(py, [path.join(here, 'lib/naip_tiles.py'), d, '16/12344/25780'], { encoding: 'utf8', env: { ...process.env, VENOXAL_NAIP_ITEMS: path.join(d, 'items.json') } }).stderr).toBe('');
  expect(read(`a=np.asarray(Image.open(sys.argv[1]).convert('L')).astype(int);print(abs(a[128,20]-60)<4,abs(a[128,235]-160)<4)`, path.join(d, 'naip/16/12344/25780.webp'))).toBe('True True'); fs.rmSync(d, { recursive: true, force: true });
}, 60000);
test('credits: every source of an element is named, once', () => {
  const job = { assets: { a: { spec: { scene: 'map', camera: [{ t: 0, at: [59, 45], zoom: 6 }], elements: [{ type: 'photos', years: [1990, { year: 2020 }] }, { type: 'drain' }] } } } };
  expect(imageryProblems(job)).toEqual([]); const c = imageryCredits(job); expect(c.filter((x) => /Landsat/.test(x)).length).toBe(1); expect(c.some((x) => /GEBCO/.test(x))).toBe(true);
});
