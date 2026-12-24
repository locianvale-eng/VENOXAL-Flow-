// XYZ tile cache: library/tiles/<source>/<z>/<x>/<y>.jpg. Downloads with curl (honours the proxy env, resumable, parallel).
import fs from 'node:fs'; import path from 'node:path'; import os from 'node:os';
import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { SOURCE_INFO, normMember, memberKey, sourceKey } from '../../src/engine/sources.js';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const tilesDir = path.join(root, 'library/tiles');
export const SOURCES = {
  eox: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg', maxZoom: 13, license: 'CC BY 4.0', credit: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)' },
  eox2021: { url: 'https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2021_3857/default/g/{z}/{y}/{x}.jpg', maxZoom: 13, license: 'CC BY 4.0', credit: 'Sentinel-2 cloudless 2021 - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2021)' },
  ne: { url: null, maxZoom: 5, license: 'Public domain', credit: 'Natural Earth' }, // built locally by scripts/dev/make-ne-tiles.py
  // public elevation tiles (height = R*256 + G + B/256 - 32768 m); used by Blender "place" terrain and the offline dem test map
  terrarium: { url: 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png', ext: 'png', maxZoom: 15, license: 'Mapzen terrain tiles (various open sources)', credit: 'Terrain tiles: Mapzen/AWS Open Data (SRTM, GMTED, ETOPO1, NOAA and others)' },
  // offline TEST map built from terrarium (hillshade + depth-shaded sea, real coastline): no satellite host needed
  // B1: better DEMs in the same Terrarium encoding (built by scripts/lib/dem_build.py with rasterio): Copernicus GLO-30, ArcticDEM 32 m,
  // and demauto = terrarium unless that tile is junk (flat/constant), then ArcticDEM (> 60 N) or Copernicus
  cop30: { url: null, ext: 'png', maxZoom: 13, demBuild: true, license: 'Copernicus DEM GLO-30 (free, attribution)', credit: 'Copernicus DEM GLO-30 © DLR e.V. 2010-2014 and © Airbus Defence and Space GmbH 2014-2018, provided under COPERNICUS by the European Union and ESA' },
  arcticdem: { url: null, ext: 'png', maxZoom: 13, demBuild: true, license: 'CC BY 4.0', credit: 'ArcticDEM - Porter, Claire, et al., 2023, "ArcticDEM - Mosaics, Version 4.1", Harvard Dataverse (PGC, University of Minnesota), CC BY 4.0' },
  demauto: { url: null, ext: 'png', maxZoom: 15, demBuild: true, license: 'see member DEMs', credit: 'Terrain: Mapzen/AWS terrain tiles, ArcticDEM (PGC, CC BY 4.0) and/or Copernicus DEM GLO-30 where those are better' },
  dem: { url: null, from: 'terrarium', maxZoom: 15, license: 'Mapzen terrain tiles', credit: 'Terrain tiles: Mapzen/AWS Open Data' },
};
// ---- A1/A2/A3: registered mosaics (library/tiles/img_<name>/source.json), NASA GIBS, chains --------------------------
/** mosaics built by scripts/imagery.mjs: {nativeRes, maxZoom, bounds:[w,s,e,n], ext, credit, license} */
export function mosaicRegistry() {
  const reg = {};
  for (const d of fs.existsSync(tilesDir) ? fs.readdirSync(tilesDir) : []) {
    const f = path.join(tilesDir, d, 'source.json');
    if (d.startsWith('img_') && fs.existsSync(f)) { try { const j = JSON.parse(fs.readFileSync(f, 'utf8')); reg[d] = j; SOURCES[d] ??= { url: null, ext: j.ext ?? 'png', maxZoom: j.maxZoom, fetchMaxZoom: j.fetchMaxZoom ?? j.maxZoom, nativeRes: j.nativeRes, license: j.license, credit: j.credit, nodataBlack: true, bounds: j.bounds }; } catch { /* broken registry file */ } }
  }
  return reg;
}
const GIBS_URL = 'https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/{layer}/default/{date}/GoogleMapsCompatible_Level{level}/{z}/{y}/{x}.{ext}';
/** register the sources a geo basemap uses (gibs params, chain composite). Returns the key the renderer will ask for. */
export function registerBasemap(bm) {
  if (!bm) return null;
  mosaicRegistry();
  const mems = bm.chain?.length ? bm.chain.map(normMember) : [normMember(bm)];
  for (const m of mems) {
    const k = memberKey(m);
    if (m.source === 'gibs' && !SOURCES[k]) {
      const ext = /TrueColor|Bands/.test(m.layer) ? 'jpg' : 'png';
      SOURCES[k] = { url: GIBS_URL.replace('{layer}', m.layer).replace('{date}', m.date).replace('{level}', m.level).replace('{ext}', ext), ext, fetchMaxZoom: m.level, maxZoom: 12,
        license: SOURCE_INFO.gibs.license, credit: `Imagery: NASA EOSDIS GIBS / Worldview (${m.layer.replace(/_/g, ' ')}, ${m.date})`, nodataBlack: true, gibs: true };
    } else if (SOURCES[k] && SOURCE_INFO[k]?.fetchMaxZoom) SOURCES[k].fetchMaxZoom ??= SOURCE_INFO[k].fetchMaxZoom;
  }
  const key = sourceKey(bm);
  if (bm.chain?.length && !SOURCES[key]) SOURCES[key] = { url: null, ext: 'jpg', chain: mems.map((m) => ({ key: memberKey(m), maxLat: m.maxLat, minLat: m.minLat, bbox: m.bbox, feather: m.feather })), harmonise: bm.chainHarmonise ?? 1,
    credit: mems.map((m) => SOURCES[memberKey(m)]?.credit).filter(Boolean).join(' | ') };
  return key;
}
/** keys that are produced locally by scripts/lib/derive_tiles.py (chain composites, GIBS above its native zoom) */
const isDerived = (k) => { const [s, z] = k.split('/'); const S = SOURCES[s]; return !!S && (!!S.chain || (S.fetchMaxZoom != null && Number(z) > S.fetchMaxZoom)); };
function deriveTiles(keys) {
  const job = { tilesDir, keys, sources: {}, chains: {} };
  for (const [k, v] of Object.entries(SOURCES)) if (!v.chain) job.sources[k] = { ext: v.ext ?? 'jpg', fetchMaxZoom: v.fetchMaxZoom ?? v.maxZoom ?? 99, maxLat: SOURCE_INFO[k]?.maxLat, bounds: v.bounds, nodataBlack: v.nodataBlack ?? false,
      flatFillLat: k.startsWith('eox') ? 81 : v.flatFillLat, nativeRes: v.gibs ? (v.nativeRes ?? 250) : undefined };
    else job.chains[k] = { members: v.chain, harmonise: v.harmonise };
  const jf = path.join(os.tmpdir(), `derive-${process.pid}.json`); fs.writeFileSync(jf, JSON.stringify(job));
  const py = path.join(root, 'scripts/lib/derive_tiles.py');
  const plan = spawnSync('python3', [py, 'plan', jf], { encoding: 'utf8', maxBuffer: 1 << 26 });
  if (plan.status !== 0) { console.error(plan.stderr); throw new Error('derive_tiles plan failed'); }
  const need = plan.stdout.split('\n').filter(Boolean).filter((k) => !fs.existsSync(tilePath(k)));
  if (need.length) { const r = ensureTiles(need.filter((k) => !isDerived(k))); if (r.failed.length) console.log(`  (${r.failed.length} member tiles unavailable: chain uses the other members there)`); }
  const b = spawnSync('python3', [py, 'build', jf], { stdio: ['ignore', 'inherit', 'inherit'] });
  fs.rmSync(jf, { force: true });
  if (b.status !== 0) throw new Error('derive_tiles build failed');
}
export const tilePath = (key) => path.join(tilesDir, `${key}.${SOURCES[key.split('/')[0]]?.ext ?? 'jpg'}`);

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
const nap = (s) => spawnSync('sleep', [String(s)]);

/** keys: "source/z/x/y". Each missing tile is tried up to 3 times with backoff (1 s, 3 s). Returns {fetched, failed:[key]}.
 *  A tile that still fails is NOT fatal: the renderer draws the nearest available ancestor tile up-scaled instead. */
export function ensureTiles(keys) {
  const dk = keys.filter((k) => isDerived(k) && !fs.existsSync(path.join(tilesDir, k + '.jpg')));
  if (dk.length) { console.log(`building ${dk.length} derived tiles (chain / de-blocked)...`); deriveTiles(dk); }
  const dFail = keys.filter((k) => isDerived(k) && !fs.existsSync(path.join(tilesDir, k + '.jpg')));   // derived = never downloaded
  keys = keys.filter((k) => !isDerived(k));
  const db = keys.filter((k) => SOURCES[k.split('/')[0]]?.demBuild && !fs.existsSync(tilePath(k)));
  if (db.length) {   // B1: DEM tiles from Copernicus / ArcticDEM COGs (demauto also needs the terrarium tile to judge it)
    const auto = db.filter((k) => k.startsWith('demauto/')); if (auto.length) ensureTiles(auto.map((k) => k.replace(/^demauto\//, 'terrarium/')));
    const py = [process.env.IMAGERY_PYTHON, path.join(os.homedir(), '.venoxal/geoenv/bin/python')].find((p) => p && fs.existsSync(p));
    if (!py) console.warn('WARNING: DEM sources cop30/arcticdem/demauto need rasterio (python3 -m venv ~/.venoxal/geoenv && ~/.venoxal/geoenv/bin/pip install rasterio): using terrarium');
    for (let i = 0; py && i < db.length; i += 300) spawnSync(py, [path.join(root, 'scripts/lib/dem_build.py'), tilesDir, ...db.slice(i, i + 300)], { stdio: 'inherit' });
    if (!py) for (const k of db) { const t = tilePath(k.replace(/^[^/]+/, 'terrarium')); ensureTiles([k.replace(/^[^/]+/, 'terrarium')]); if (fs.existsSync(t)) { fs.mkdirSync(path.dirname(tilePath(k)), { recursive: true }); fs.copyFileSync(t, tilePath(k)); } }
    keys = keys.filter((k) => !SOURCES[k.split('/')[0]]?.demBuild);
  }
  const derived = keys.filter((k) => SOURCES[k.split('/')[0]]?.from && !fs.existsSync(tilePath(k)));
  if (derived.length) {   // e.g. dem <- terrarium: fetch the parents, then convert locally
    const by = {}; for (const k of derived) { const [s, ...r] = k.split('/'); (by[SOURCES[s].from] ??= []).push(r.join('/')); }
    for (const [from, zs] of Object.entries(by)) ensureTiles(zs.map((r) => `${from}/${r}`));
    const zxy = derived.map((k) => k.split('/').slice(1).join('/'));
    for (let i = 0; i < zxy.length; i += 200) spawnSync('python3', [path.join(root, 'scripts/lib/dem_tiles.py'), tilesDir, ...zxy.slice(i, i + 200)], { stdio: 'inherit' });
  }
  let todo = keys.filter((k) => !fs.existsSync(tilePath(k)));
  const failed = [], total = todo.length;
  if (!total) return { fetched: 0, failed: [...failed, ...dFail] };
  console.log(`downloading ${total} map tiles...`);
  for (let attempt = 1; attempt <= 3 && todo.length; attempt++) {
    if (attempt > 1) { console.log(`retry ${attempt - 1}: ${todo.length} tile(s) failed, waiting...`); nap(attempt === 2 ? 1 : 3); }
    todo = fetchOnce(todo, failed).filter((k) => !failed.includes(k));
  }
  for (const k of todo) if (!failed.includes(k)) failed.push(k);
  failed.push(...dFail);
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
mosaicRegistry();   // mosaics built by scripts/imagery.mjs are sources everywhere (2D chains, Blender drapes, place.mjs)
