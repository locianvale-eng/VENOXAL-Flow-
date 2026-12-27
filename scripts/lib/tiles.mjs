// XYZ tile cache: library/tiles/<source>/<z>/<x>/<y>.jpg. Downloads with curl (honours the proxy env, resumable, parallel).
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const tilesDir = path.join(root, 'library/tiles');
// licences and credits: imagery.mjs
export const SOURCES = {
  eox: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', maxZoom: 13 },
  ne: { url: null, maxZoom: 5 }, // built locally by scripts/dev/make-ne-tiles.py
  // Sentinel-2, 10 m per pixel, read from the public AWS bucket by s2_tiles.py (colours matched to the ready-made maps)
  s2: { url: null, python: 's2_tiles.py', ext: 'webp', minZoom: 8, maxZoom: 14, metres: 10, /* other number = tiles of an older reader are read again */ version: 2 },
  // Landsat 8/9, 30 m per pixel, for the far north and south where Sentinel-2 has nothing
  landsat: { url: null, python: 'landsat_tiles.py', ext: 'webp', minZoom: 6, maxZoom: 11, metres: 30 },
  // public domain: NASA (whole world, coarse, also the poles up to 85 degrees) and USGS aerial photos (United States only)
  gibs: { url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg', maxZoom: 8, metres: 500 },
  // the Earth at night, 500 m per dot (NASA Black Marble 2016, public domain): city lights of the element "sun"
  blackmarble: { url: 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/{z}/{y}/{x}.png', ext: 'png', maxZoom: 8, metres: 500 },
  usgs: { url: 'https://basemap.nationalmap.gov/arcgis/rest/services/USGSImageryOnly/MapServer/tile/{z}/{y}/{x}', maxZoom: 16, metres: 1 },
  // the same place in other years (landsat1984 ... ), see landsat_years.py
  ...Object.fromEntries(Array.from({ length: new Date().getFullYear() - 1983 }, (_, i) => [`landsat${1984 + i}`, { url: null, python: 'landsat_years.py', ext: 'webp', year: 1984 + i, minZoom: 5, maxZoom: 12, metres: 30 }])),
  // United States, aerial photos of the farm ministry, 0.6 m per dot; zoom 13 and wider are the Sentinel-2 tiles, so that both fit together
  naip: { url: null, python: 'naip_tiles.py', ext: 'webp', minZoom: 8, maxZoom: 18, metres: 0.6 },
  // public elevation tiles (height = R*256 + G + B/256 - 32768 m); used by Blender "place" terrain and the offline dem test map
  terrarium: { url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', ext: 'png', maxZoom: 15 },
  // heights with the real sea floor (GEBCO, public domain, 450 m), same colour code as terrarium
  gebco: { url: null, python: 'gebco_tiles.py', ext: 'png', maxZoom: 8 },
  // offline TEST map built from terrarium (hillshade + depth-shaded sea, real coastline): no satellite host needed
  dem: { url: null, from: 'terrarium', maxZoom: 15 },
  // TEST-only: dem + painted urban roofs / inland ponds (scripts/dev/make-eoxsim.py), to check the open-sea mask offline
  eoxsim: { url: null, from: 'dem', maxZoom: 15 },
};
export const tilePath = (key) => path.join(tilesDir, `${key}.${SOURCES[key.split('/')[0]]?.ext ?? 'jpg'}`);

/** python with rasterio for the Sentinel-2 pictures; made once in ~/.venoxal/geoenv */
export function geoPython() {
  const env = path.join(os.homedir(), '.venoxal/geoenv'), py = path.join(env, process.platform === 'win32' ? 'Scripts/python.exe' : 'bin/python');
  const ok = (p) => spawnSync(p, ['-c', 'import rasterio, PIL, numpy'], { stdio: 'ignore' }).status === 0;
  if (process.env.VENOXAL_GEO_PYTHON) return process.env.VENOXAL_GEO_PYTHON; if (fs.existsSync(py) && ok(py)) return py; if (ok('python3')) return 'python3';
  console.log('installing the satellite picture reader (once)...'); const sys = process.platform === 'win32' ? 'python' : 'python3';
  spawnSync(sys, ['-m', 'venv', env], { stdio: 'ignore' }); const r = spawnSync(py, ['-m', 'pip', 'install', '-q', 'rasterio>=1.4', 'pillow', 'numpy'], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`Source "s2" needs Python with rasterio: ${(r.stderr || r.error?.message || '').trim().split('\n').pop()}`); return py;
}

function fetchOnce(keys, failed) {
  const lines = [];
  for (const k of keys) {
    const [src, z, x, y] = k.split('/'); const s = SOURCES[src];
    if (!s?.url) { if (s?.from && fs.existsSync(tilePath(k))) continue; if (!failed.includes(k)) failed.push(k); continue; }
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
/** what went wrong in the picture readers of this run: { program, first (its first tile), signal, code, text } */
export const troubles = [];
/** why a year of the element "photos" has no pictures: 'memory', 'network' or 'none' (really no clear picture), and the reader's own words */
export function yearTrouble(year, list = troubles) {
  const t = list.filter((x) => /landsat_years/.test(x.program) && String(x.first).startsWith(`${year}/`)), said = t.flatMap((x) => x.text.split('\n')).filter((l) => l.startsWith('landsat:')), net = said.find((l) => /search:|HTTP|CURL|resolve|timed? ?out|connect|urlopen|proxy|403|SSL/i.test(l));
  if (t.some((x) => ['SIGKILL', 'SIGABRT', 'SIGSEGV'].includes(x.signal) || x.code === 137 || /memory: |MemoryError|bad_alloc|Cannot allocate/i.test(x.text))) return { kind: 'memory', said: '' };
  if (net) return { kind: 'network', said: net.replace(/^landsat: (search: )?/, '').slice(0, 160) }; const crash = t.find((x) => x.code); if (crash) return { kind: 'broken', said: crash.text.trim().split('\n').pop().slice(0, 160) }; return { kind: 'none', said: '' };
}
const nap = (s) => spawnSync('sleep', [String(s)]);

const renewed = new Set();
/** tiles made by an older version of the reader (brown sea, clouds over islands) go, so that they are read again */
function renew(src) {
  if (renewed.has(src)) return; renewed.add(src); const dir = path.join(tilesDir, src), f = path.join(dir, 'version.txt'), v = String(SOURCES[src].version);
  if (fs.existsSync(f) && fs.readFileSync(f, 'utf8').trim() === v) return; fs.mkdirSync(dir, { recursive: true });
  for (const d of fs.readdirSync(dir)) if (/^\d+$/.test(d)) fs.rmSync(path.join(dir, d), { recursive: true, force: true }); fs.writeFileSync(f, v);
}
/** keys: "source/z/x/y". Each missing tile is tried up to 3 times with backoff (1 s, 3 s). Returns {fetched, failed:[key]}.
 *  A tile that still fails is NOT fatal: the renderer draws the nearest available ancestor tile up-scaled instead. */
export function ensureTiles(keys) {
  for (const src of new Set(keys.map((k) => k.split('/')[0]))) if (SOURCES[src]?.version) renew(src);
  const photo = keys.filter((k) => k.startsWith('naip/') && !fs.existsSync(tilePath(k)));
  if (photo.length) {   // NAIP begins at zoom 14: before that the Sentinel-2 tiles, which also give the photos their colours
    const zxy = photo.map((k) => k.split('/').slice(1).map(Number)), wide = zxy.filter(([z]) => z < 14), under = [...new Set(zxy.filter(([z]) => z > 13).flatMap(([z, x, y]) => { const d = 2 ** (z - 13), out = [], at = (v) => Math.floor(v / d), a = x - (x % 4), b = y - (y % 4); for (let i = at(a - 2); i <= at(a + 5); i++) for (let j = at(b - 2); j <= at(b + 5); j++) out.push(`s2/13/${i}/${j}`); return out; }))];
    ensureTiles([...wide.map((q) => `s2/${q.join('/')}`), ...under]);
    for (const q of wide) { const from = tilePath(`s2/${q.join('/')}`), to = tilePath(`naip/${q.join('/')}`); if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); } }
  }
  const old = keys.filter((k) => SOURCES[k.split('/')[0]]?.year && Number(k.split('/')[1]) > 8 && !fs.existsSync(tilePath(k))); if (old.length) ensureTiles([...new Set(old.map((k) => `s2/${k.split('/').slice(1).join('/')}`))]);   // the colours of today
  const derived = keys.filter((k) => SOURCES[k.split('/')[0]]?.from && !fs.existsSync(tilePath(k)));
  if (derived.length) {   // e.g. dem <- terrarium: fetch the parents, then convert locally
    const by = {}; for (const k of derived) { const [s, ...r] = k.split('/'); (by[SOURCES[s].from] ??= []).push(r.join('/')); }
    for (const [from, zs] of Object.entries(by)) ensureTiles(zs.map((r) => `${from}/${r}`));
    const zxy = derived.map((k) => k.split('/').slice(1).join('/'));
    for (let i = 0; i < zxy.length; i += 200) spawnSync(geoPython(), [path.join(root, 'scripts/lib/dem_tiles.py'), tilesDir, ...zxy.slice(i, i + 200)], { stdio: 'inherit' });
  }
  const read = keys.filter((k) => SOURCES[k.split('/')[0]]?.python && !fs.existsSync(tilePath(k)));
  if (read.length) { // neighbouring tiles together, two readers at a time
    console.log(`reading ${read.length} satellite tiles...`); const by = {}; for (const k of read) { const [src, z, x, y] = k.split('/'); const yr = SOURCES[src].year; (by[yr ? `${src} ${z}` : `${src} ${z} ${x >> 3} ${y >> 3}`] ??= []).push(`${yr ? `${yr}/` : ''}${z}/${x}/${y}`); }
    const jobs = Object.entries(by).sort().map(([g, l]) => ({ py: SOURCES[g.split(' ')[0]].python, l })), py = geoPython(), list = path.join(os.tmpdir(), `sat-${process.pid}.txt`);
    fs.writeFileSync(list, jobs.map((j) => [path.join(root, 'scripts/lib', j.py), tilesDir, ...j.l].join('\0')).join('\n'));
    spawnSync(process.execPath, ['-e', `const {spawn}=require('child_process');const q=require('fs').readFileSync(${JSON.stringify(list)},'utf8').split('\\n').filter(Boolean);let bad=0;const next=()=>{const l=q.shift();if(!l)return;const a=l.split('\\0'),c=spawn(${JSON.stringify(py)},a,{stdio:['ignore','ignore','pipe']});let e='';c.stderr.on('data',d=>e+=d);c.on('close',(s,sig)=>{if(sig||s||/^landsat:/m.test(e))require('fs').appendFileSync(${JSON.stringify(list + '.why')},JSON.stringify({program:a[0],first:a[2],signal:sig,code:s,text:e.slice(-4000)})+'\\n');if((s||sig)&&!bad++)console.error('satellite tiles:',sig?'the reader was stopped by the system ('+sig+')':e.trim().split('\\n').pop());next()})};next();next();next()`], { stdio: 'inherit' });
    if (fs.existsSync(list + '.why')) { for (const l of fs.readFileSync(list + '.why', 'utf8').split('\n').filter(Boolean)) troubles.push(JSON.parse(l)); fs.rmSync(list + '.why', { force: true }); }
    fs.rmSync(list, { force: true });
  }
  const abroad = photo.filter((k) => k.startsWith('naip/14/') && !fs.existsSync(tilePath(k)));   // outside the United States: Sentinel-2 to its last zoom
  if (abroad.length) { ensureTiles(abroad.map((k) => k.replace('naip', 's2'))); for (const k of abroad) { const from = tilePath(k.replace('naip', 's2')), to = tilePath(k); if (fs.existsSync(from)) { fs.mkdirSync(path.dirname(to), { recursive: true }); fs.copyFileSync(from, to); } } }
  let todo = keys.filter((k) => !fs.existsSync(tilePath(k)));
  const gone = todo.filter((k) => SOURCES[k.split('/')[0]]?.python); if (gone.length) { const r = ensureTiles(todo.filter((k) => !gone.includes(k))); return { fetched: r.fetched + read.length - gone.length, failed: [...r.failed, ...gone] }; }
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
  const walk = (d) => { for (const e of fs.existsSync(d) ? fs.readdirSync(d, { withFileTypes: true }) : []) { const f = path.join(d, e.name); if (e.isDirectory()) walk(f); else if (/\.(jpg|png)$/.test(e.name)) { const st = fs.statSync(f); files.push({ f, size: st.size, t: Math.max(st.atimeMs, st.mtimeMs) }); } } };
  walk(tilesDir);
  let total = files.reduce((a, b) => a + b.size, 0); const before = total;
  files.sort((a, b) => a.t - b.t);
  let removed = 0;
  for (const x of files) { if (total <= maxMB * 1048576) break; if (!dryRun) fs.rmSync(x.f, { force: true }); total -= x.size; removed++; }
  return { files: files.length, removed, beforeMB: +(before / 1048576).toFixed(1), afterMB: +(total / 1048576).toFixed(1) };
}
export function tileStats() { return pruneTiles(Infinity, { dryRun: true }); }
