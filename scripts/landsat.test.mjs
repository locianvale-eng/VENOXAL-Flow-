import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { geoPython } from './lib/tiles.mjs';
import { sourcesAt } from './lib/imagery.mjs';
import { emptyEnds, toLandsat } from './lib/renderer.mjs';
const here = import.meta.dir;
test('far north: Landsat first', () => { expect(sourcesAt(-30.63, 83.665)[0]).toBe('landsat'); expect(sourcesAt(77, 28)[0]).toBe('s2'); });
test('Landsat pictures become web-map tiles, gaps filled from the next one without a visible change', () => {
  const py = geoPython(), d = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-')), tile = '10/424/41';   // over the north tip of Greenland
  fs.writeFileSync(path.join(d, 'make.py'), `
import sys, json, numpy as np, rasterio
from rasterio.transform import from_origin
from rasterio.warp import transform
x, y = transform('EPSG:4326', 'EPSG:32625', [-30.75], [83.6]); d = sys.argv[1]; items = []
for name, cloud, refl, half in (('a', 1, .9, True), ('b', 9, .3, False)):
    a = np.full((800, 800), int((refl + .2) / 2.75e-5), np.uint16)
    if half: a[:, 400:] = 0
    f = f'{d}/{name}.tif'
    with rasterio.open(f, 'w', driver='GTiff', width=800, height=800, count=1, dtype='uint16', crs='EPSG:32625', transform=from_origin(x[0] - 60000, y[0] + 60000, 150, 150)) as o: o.write(a, 1)
    items.append({'id': name, 'properties': {'eo:cloud_cover': cloud}, 'assets': {b: {'href': f} for b in ('red', 'green', 'blue')}})
json.dump({'features': items[::-1]}, open(d + '/items.json', 'w'))
from PIL import Image  # noqa
`);
  expect(spawnSync(py, ['-I', path.join(d, 'make.py'), d], { encoding: 'utf8' }).stderr).toBe('');
  const r = spawnSync(py, [path.join(here, 'lib/landsat_tiles.py'), d, tile], { encoding: 'utf8', env: { ...process.env, VENOXAL_LANDSAT_ITEMS: path.join(d, 'items.json') } });
  expect(r.stderr).toBe('');
  const out = spawnSync(py, ['-I', '-c', `import sys,numpy as np;from PIL import Image;a=np.asarray(Image.open(sys.argv[1]).convert('RGBA'));l=a[...,0][a[...,3]>200];print(a.shape[0],int((a[...,3]>200).mean()*100+.5),int(l.min()>180),int(l.max()<245))`, path.join(d, 'landsat', tile + '.webp')], { encoding: 'utf8' }).stdout.trim();
  expect(out).toBe('256 100 1 1');   // no hole, the second (darker) picture matched to the first, nothing burnt out
  fs.rmSync(d, { recursive: true, force: true });
}, 60000);

test('no Sentinel-2 picture: the scene changes to Landsat and stops at its closest sharp zoom', () => {
  const spec = { scene: 'map', style: 'satellite', camera: [{ t: 0, at: [-30.63, 83.665], zoom: 5 }, { t: 3, at: [-30.63, 83.665], zoom: 14 }] };
  expect(toLandsat(spec)[0]).toMatch(/Landsat.*stops at zoom 10/); expect(spec.source).toBe('landsat'); expect(spec.camera[1].zoom).toBeLessThan(10.3); expect(toLandsat(spec)).toEqual([]);
});
test('a map that ends on almost one flat colour is a problem', async () => {
  const r = (d) => ({ info: { duration: 3 }, page: { evaluate: async () => d }, job: { assets: { a: { spec: { scene: 'map' } } }, project: { tracks: [{ type: 'video', clips: [{ assetId: 'a', startTime: 0, duration: 3 }] }] } } });
  expect((await emptyEnds(r(0.006))).length).toBe(1); expect(await emptyEnds(r(0.3))).toEqual([]);
});
test('pictures of different days meet without a line, also at the border of two blocks', () => {
  const py = geoPython(), d = fs.mkdtempSync(path.join(os.tmpdir(), 'ls-'));
  fs.writeFileSync(path.join(d, 'make.py'), `
import sys, json, numpy as np, rasterio
from rasterio.transform import from_origin
from rasterio.warp import transform
x, y = transform('EPSG:4326', 'EPSG:32625', [-30.75], [83.6]); d = sys.argv[1]; items = []; rng = np.random.default_rng(1); land = rng.normal(0, .01, (800, 800))
for name, cloud, tint, cut in (('a', 1, (.30, .30, .30), slice(0, 430)), ('b', 9, (.18, .22, .30), slice(370, 800))):
    s = {}
    for b, t in zip(('red', 'green', 'blue'), tint):
        a = np.zeros((800, 800)); a[:, cut] = (t + land[:, cut] + .2) / 2.75e-5; s[b] = {'href': f'{d}/{name}-{b}.tif'}
        with rasterio.open(s[b]['href'], 'w', driver='GTiff', width=800, height=800, count=1, dtype='uint16', crs='EPSG:32625', transform=from_origin(x[0] - 60000, y[0] + 60000, 150, 150)) as o: o.write(a.astype(np.uint16), 1)
    items.append({'id': name, 'properties': {'eo:cloud_cover': cloud}, 'assets': s})
json.dump({'features': items}, open(d + '/items.json', 'w'))
`);
  expect(spawnSync(py, ['-I', path.join(d, 'make.py'), d], { encoding: 'utf8' }).stderr).toBe('');
  const tiles = [422, 423, 424, 425].map((x) => `10/${x}/41`), r = spawnSync(py, [path.join(here, 'lib/landsat_tiles.py'), d, ...tiles], { encoding: 'utf8', env: { ...process.env, VENOXAL_LANDSAT_ITEMS: path.join(d, 'items.json') } });
  expect(r.stderr).toBe('');
  const out = spawnSync(py, ['-I', '-c', `
import sys,numpy as np
from PIL import Image
a=np.concatenate([np.asarray(Image.open(f).convert('RGB')).astype(float) for f in sys.argv[1:]],1); c=a.mean(0); m=np.array([c[i:i+12].mean(0) for i in range(0,len(c)-11,12)])
print(np.abs(np.diff(m,axis=0)).max())`, ...tiles.map((t) => path.join(d, 'landsat', t + '.webp'))], { encoding: 'utf8' }).stdout.trim();
  expect(Number(out)).toBeLessThan(6);   // the two pictures are about 40 apart
  fs.rmSync(d, { recursive: true, force: true });
}, 60000);

test('a dark crack without a picture is closed with the colours around it, a real edge stays open', () => {
  const py = geoPython();
  const code = `import sys; sys.path.insert(0, ${JSON.stringify(path.join(here, 'lib'))})
import numpy as np, landsat_tiles as t
o = np.full((3, 256, 256), .8, np.float32); w = np.ones((256, 256), np.float32); w[100:110, 20:200] = 0; w[:, 226:] = 0; o[:, w == 0] = 0
a, b = t.plug(o, w); print(round(float(a[0, 105, 100]), 2), bool(b[105, 100] > 0), bool(b[128, 254] > 0))`;
  const r = spawnSync(py, ['-c', code], { encoding: 'utf8' }); expect(r.stdout.trim()).toBe('0.8 True False');
});
