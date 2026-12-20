// XYZ tile cache: library/tiles/<source>/<z>/<x>/<y>.jpg. Downloads with curl (honours the proxy env, resumable, parallel).
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const tilesDir = path.join(root, 'library/tiles');
export const SOURCES = {
  eox: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', maxZoom: 13, license: 'CC BY 4.0', credit: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)' },
  eox2021: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg', maxZoom: 13, license: 'CC BY 4.0', credit: 'Sentinel-2 cloudless 2021 - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2021)' },
  ne: { url: null, maxZoom: 5, license: 'Public domain', credit: 'Natural Earth' }, // built locally by scripts/dev/make-ne-tiles.py
};
export const tilePath = (key) => path.join(tilesDir, `${key}.jpg`);

/** keys: "source/z/x/y". Returns {fetched, failed:[key]} */
export function ensureTiles(keys) {
  const missing = keys.filter((k) => !fs.existsSync(tilePath(k)));
  const failed = [];
  if (!missing.length) return { fetched: 0, failed };
  const lines = [];
  for (const k of missing) {
    const [src, z, x, y] = k.split('/'); const s = SOURCES[src];
    if (!s?.url) { failed.push(k); continue; }
    fs.mkdirSync(path.dirname(tilePath(k)), { recursive: true });
    lines.push(`url = "${s.url.replace('{z}', z).replace('{x}', x).replace('{y}', y)}"`, `output = "${tilePath(k)}.part"`);
  }
  if (lines.length) {
    const cfg = path.join(os.tmpdir(), `tiles-${process.pid}.cfg`);
    fs.writeFileSync(cfg, lines.join('\n'));
    console.log(`downloading ${lines.length / 2} map tiles...`);
    spawnSync('curl', ['-sS', '--fail', '--silent', '--show-error', '--parallel', '--parallel-max', '8', '--retry', '2', '--connect-timeout', '20', '--max-time', '60', '-K', cfg], { stdio: ['ignore', 'ignore', 'inherit'] });
    fs.rmSync(cfg, { force: true });
  }
  for (const k of missing) {
    const f = tilePath(k) + '.part';
    if (fs.existsSync(f) && fs.statSync(f).size > 200) fs.renameSync(f, tilePath(k)); else { fs.rmSync(f, { force: true }); if (!failed.includes(k)) failed.push(k); }
  }
  return { fetched: missing.length - failed.length, failed };
}
