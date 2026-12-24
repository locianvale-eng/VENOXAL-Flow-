#!/usr/bin/env node
// A1: sharp satellite imagery for any place (incl. > 83 N where EOX has nothing) from public STAC catalogues.
//   node scripts/imagery.mjs build <name> --bbox W,S,E,N [--dates 2016-06-01/2021-08-31] [--zooms 6-14] [--source auto|sentinel2|landsat] [--max-cloud 15] [--max-scenes 6]
//   node scripts/imagery.mjs list                 # mosaics built so far
//   node scripts/imagery.mjs hosts                # which catalogue / data hosts are reachable from here
// Output: library/tiles/img_<name>/z/x/y.png + source.json (native m/px, zooms, bounds, credit). Use it in a geo basemap:
//   "basemap":{"chain":[{"source":"eox","maxLat":82.8},{"source":"img_<name>"},{"source":"gibs","date":"2021-07-12"}]}
// Needs python with rasterio: python3 -m venv ~/.venoxal/geoenv && ~/.venoxal/geoenv/bin/pip install rasterio numpy pillow  (or IMAGERY_PYTHON=...)
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { tilesDir, mosaicRegistry } from './lib/tiles.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), flag = (n, d) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : d; };
const [cmd, name] = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--'));
export const geoPython = () => [process.env.IMAGERY_PYTHON, path.join(os.homedir(), '.venoxal/geoenv/bin/python')].find((p) => p && fs.existsSync(p));

if (cmd === 'hosts') {
  const hosts = { 'Planetary Computer STAC': 'https://planetarycomputer.microsoft.com/api/stac/v1/collections/sentinel-2-l2a', 'Planetary Computer SAS token': 'https://planetarycomputer.microsoft.com/api/sas/v1/token/sentinel-2-l2a',
    'earth-search STAC': 'https://earth-search.aws.element84.com/v1/collections', 'Sentinel-2 COGs (AWS)': 'https://sentinel-cogs.s3.us-west-2.amazonaws.com/', 'NASA GIBS': 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/wmts.cgi?SERVICE=WMTS&REQUEST=GetCapabilities',
    'Copernicus DEM (AWS)': 'https://copernicus-dem-30m.s3.amazonaws.com/readme.html', 'ArcticDEM (PGC, AWS)': 'https://pgc-opendata-dems.s3.us-west-2.amazonaws.com/arcticdem/mosaics/v4.1/2m.json', 'EOX tiles': 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2020_3857/default/g/2/1/1.jpg' };
  for (const [n, u] of Object.entries(hosts)) { const r = spawnSync('curl', ['-s', '-o', '/dev/null', '-w', '%{http_code}', '-m', '20', u], { encoding: 'utf8' }); console.log(`${/^[23]/.test(r.stdout) ? 'OK  ' : 'FAIL'} ${r.stdout.padEnd(4)} ${n}`); }
  process.exit(0);
}
if (cmd === 'list') { for (const [k, v] of Object.entries(mosaicRegistry())) console.log(`${k}  ${v.nativeRes} m  z${v.minZoom}-${v.fetchMaxZoom} (upsampled to ${v.maxZoom})  bbox ${v.bounds.join(',')}  ${(v.filled * 100).toFixed(1)}% filled  ${v.scenes.length} scene(s)  ${v.credit}`); process.exit(0); }
if (cmd !== 'build' || !name || !flag('bbox')) { console.error('usage: imagery.mjs build <name> --bbox W,S,E,N [--dates a/b] [--zooms 6-14] [--source auto|sentinel2|landsat] [--max-cloud 15]\n       imagery.mjs list | hosts'); process.exit(2); }
const py = geoPython(); if (!py) { console.error('rasterio python not found: python3 -m venv ~/.venoxal/geoenv && ~/.venoxal/geoenv/bin/pip install rasterio numpy pillow'); process.exit(2); }
const [zmin, zmax] = flag('zooms', '6-14').split('-').map(Number);
const job = { name: name.replace(/[^a-z0-9_-]/gi, '').toLowerCase(), bbox: flag('bbox').split(',').map(Number), dates: flag('dates', '2016-06-01/2023-08-31'), zmin, zmax, source: flag('source', 'auto'),
  maxCloud: Number(flag('max-cloud', 15)), maxScenes: Number(flag('max-scenes', 12)), outDir: tilesDir, builtDate: new Date().toISOString().slice(0, 10) };
const dst = path.join(tilesDir, 'img_' + job.name);
if (fs.existsSync(dst) && argv.includes('--force')) fs.rmSync(dst, { recursive: true, force: true });
if (fs.existsSync(path.join(dst, 'source.json'))) { console.log(`img_${job.name} exists (use --force to rebuild)`); process.exit(0); }
const jf = path.join(os.tmpdir(), `imagery-${process.pid}.json`); fs.writeFileSync(jf, JSON.stringify(job));
const t0 = Date.now(), r = spawnSync(py, [path.join(root, 'scripts/lib/imagery_build.py'), jf], { stdio: ['ignore', 'inherit', 'inherit'] });
fs.rmSync(jf, { force: true });
if (r.status !== 0) { console.error(`imagery build failed (exit ${r.status})`); process.exit(1); }
console.log(`done in ${((Date.now() - t0) / 1000).toFixed(0)} s -> basemap source "img_${job.name}"`);
