import { expect, test } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { geoPython } from './lib/tiles.mjs';
import { sourcesAt } from './lib/imagery.mjs';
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
