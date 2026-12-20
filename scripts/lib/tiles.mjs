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

function fetchOnce(keys, failed) {
  const lines = [];
  for (const k of keys) {
    const [src, z, x, y] = k.split('/'); const s = SOURCES[src];
    if (!s?.url) { if (!failed.includes(k)) failed.push(k); continue; }
    fs.mkdirSync(path.dirname(tilePath(k)), { recursive: true });
    lines.push(`url = "${s.url.replace('{z}', z).replace('{x}', x).replace('{y}', y)}"`, `output = "${tilePath(k)}.part"`);
  }
  if (lines.length) {
    const cfg = path.join(os.tmpdir(), `tiles-${process.pid}.cfg`);
    fs.writeFileSync(cfg, lines.join('\n'));
    spawnSync('curl', ['-sS', '--fail', '--silent', '--show-error', '--parallel', '--parallel-max', '8', '--retry', '2', '--connect-timeout', '20', '--max-time', '60', '-K', cfg], { stdio: ['ignore', 'ignore', 'ignore'] });
    fs.rmSync(cfg, { force: true });
  }
  const bad = [];
  for (const k of keys) {
    const f = tilePath(k) + '.part';
    if (fs.existsSync(f) && fs.statSync(f).size > 200) fs.renameSync(f, tilePath(k)); else { fs.rmSync(f, { force: true }); bad.push(k); }
  }
  return bad;
}
const nap = (s) => spawnSync('sleep', [String(s)]);

/** keys: "source/z/x/y". Each missing tile is tried up to 3 times with backoff (1 s, 3 s). Returns {fetched, failed:[key]}.
 *  A tile that still fails is NOT fatal: the renderer draws the nearest available ancestor tile up-scaled instead. */
export function ensureTiles(keys) {
  let todo = keys.filter((k) => !fs.existsSync(tilePath(k)));
  const failed = [], total = todo.length;
  if (!total) return { fetched: 0, failed };
  console.log(`downloading ${total} map tiles...`);
  for (let attempt = 1; attempt <= 3 && todo.length; attempt++) {
    if (attempt > 1) { console.log(`retry ${attempt - 1}: ${todo.length} tile(s) failed, waiting...`); nap(attempt === 2 ? 1 : 3); }
    todo = fetchOnce(todo, failed).filter((k) => !failed.includes(k));
  }
  for (const k of todo) if (!failed.includes(k)) failed.push(k);
  return { fetched: total - failed.length, failed };
}

/** Disk cap for the tile cache: deletes least-recently-used tiles (by access/modify time) until the total is <= maxMB. */
export function pruneTiles(maxMB, { dryRun = false } = {}) {
  const files = [];
  const walk = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (e.name.endsWith('.jpg')) { const st = fs.statSync(f); files.push({ f, size: st.size, t: Math.max(st.atimeMs, st.mtimeMs) }); } } };
  walk(tilesDir);
  let total = files.reduce((a, b) => a + b.size, 0); const before = total;
  files.sort((a, b) => a.t - b.t);
  let removed = 0;
  for (const x of files) { if (total <= maxMB * 1048576) break; if (!dryRun) fs.rmSync(x.f, { force: true }); total -= x.size; removed++; }
  return { files: files.length, removed, beforeMB: +(before / 1048576).toFixed(1), afterMB: +(total / 1048576).toFixed(1) };
}
export function tileStats() { return pruneTiles(Infinity, { dryRun: true }); }
