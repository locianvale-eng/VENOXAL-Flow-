// Shared headless renderer: opens a job in Chromium and returns frame(t) -> PNG Buffer.
import { ensureTiles, yearTrouble, pruneTiles, tilePath } from './tiles.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { validateJob } from '../validate.mjs';
import { sharpZoom } from './imagery.mjs';
import { Library, personFile, PERSON_POSE, resolveJobAssets } from './library.mjs';
/** the element "photos" without pictures: say what really happened */
export function noYears(years, why = yearTrouble) {
  const by = {}; for (const y of years) { const w = why(y); (by[w.kind] ??= { years: [], said: w.said }).years.push(y); }
  const text = { memory: (y) => `The computer ran out of memory while it read the Landsat pictures of ${y}. Close other programs and run the same command again (finished years are kept), or show a smaller area in "photos".`,
    network: (y, s) => `The Landsat pictures of ${y} could not be downloaded (${s}). Allow planetarycomputer.microsoft.com and landsateuwest.blob.core.windows.net in the network settings, or try again later.`,
    broken: (y, s) => `The reader of the Landsat pictures stopped with an error for ${y}: ${s}`,
    none: (y) => `Landsat has no clear picture of this place for ${y} (one year before and after counted too). Take other years in "photos".` };
  return Object.entries(by).map(([k, v]) => text[k](v.years.join(', '), v.said)).join('\n');
}
const NO_PICTURES = {
  s2: 'No close satellite picture could be loaded for this place ("s2"). Either sentinel-cogs.s3.us-west-2.amazonaws.com is blocked in the network settings, or there is only open sea here. Use a wider zoom (8 or less, no "close"), or set VENOXAL_ALLOW_BLURRY=1 to go on without it.',
  naip: 'No aerial photo ("naip") could be loaded for this place in the United States. Allow planetarycomputer.microsoft.com and naipeuwest.blob.core.windows.net in the network settings, or use "source": "s2". VENOXAL_ALLOW_BLURRY=1 goes on without it.',
  landsat: 'No close satellite picture could be loaded for this far northern or southern place ("landsat"). Allow planetarycomputer.microsoft.com and landsateuwest.blob.core.windows.net in the network settings, or use a wider zoom (8 or less, no "close"). VENOXAL_ALLOW_BLURRY=1 goes on without it.',
  gebco: 'The heights of the sea floor (GEBCO) could not be loaded, so nothing can be shown under the water. Allow coastwatch.pfeg.noaa.gov in the network settings, or leave out the element that needs them.',
};
import { findChromium } from './chromium.mjs';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp4': 'video/mp4', '.webm': 'video/webm', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json', '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.json': 'application/json', '.ttf': 'font/ttf', '.woff2': 'font/woff2' };

export function ensureBuilt() {
  const src = ['src', 'public', 'render.html', 'vite.config.ts'].map((p) => path.join(root, p));
  const built = path.join(root, 'dist/render.html');
  const newest = (p) => { const s = fs.statSync(p); return s.isDirectory() ? Math.max(...fs.readdirSync(p).map((f) => newest(path.join(p, f)))) : s.mtimeMs; };
  if (!fs.existsSync(built) || Math.max(...src.map(newest)) > fs.statSync(built).mtimeMs) {
    console.error('building app...');
    execFileSync('npx', ['vite', 'build', '--logLevel', 'error'], { cwd: root, stdio: 'inherit' });
  }
}

/** frames of an image-sequence asset: a "%04d" pattern (e.g. Blender PNG renders) or a ProRes 4444 / QuickTime-alpha file (converted with ffmpeg to PNGs, cached) */
function sequenceFrames(a, id) {
  const fps = a.fps ?? 30;
  if (/%0?\d*d/.test(a.src)) {
    const m = /%0?(\d*)d/.exec(a.src), pad = m[1] ? Number(m[1]) : 0, out = [];
    for (let i = Number(a.startFrame ?? 0); ; i++) { const f = a.src.replace(m[0], String(i).padStart(pad, '0')); if (!fs.existsSync(f)) break; out.push(f); }
    if (!out.length) throw new Error(`assets.${id}: no frames match ${a.src}`);
    return { files: out, fps };
  }
  if (!fs.existsSync(a.src)) throw new Error(`assets.${id}: file not found: ${a.src}`);
  const st = fs.statSync(a.src), key = `${path.basename(a.src)}-${st.size}-${Math.round(st.mtimeMs)}`.replace(/[^\w.-]/g, '_');
  const dir = path.join(root, 'library/media/seq', key);
  if (!fs.existsSync(dir) || !fs.readdirSync(dir).length) {
    fs.mkdirSync(dir, { recursive: true });
    execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', a.src, '-vf', `fps=${fps},format=rgba`, path.join(dir, 'f_%05d.png')], { stdio: 'inherit' });
  }
  return { files: fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(dir, f)), fps };
}

/** frames of a card video (png, <=640 px wide, cached) */
function cardVideoFrames(file, fps) {
  const st = fs.statSync(file), key = `card-${path.basename(file)}-${st.size}-${Math.round(st.mtimeMs)}-${fps}`.replace(/[^\w.-]/g, '_'), dir = path.join(root, 'library/media/seq', key);
  if (!fs.existsSync(dir) || !fs.readdirSync(dir).length) { fs.mkdirSync(dir, { recursive: true }); execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', file, '-vf', `fps=${fps},scale='min(640,iw)':-2`, path.join(dir, 'f_%05d.png')], { stdio: 'inherit' }); }
  return fs.readdirSync(dir).filter((f) => f.endsWith('.png')).sort().map((f) => path.join(dir, f));
}

/** switches a satellite scene from Sentinel-2 to Landsat, in place; returns what changed, in words */
export function toLandsat(spec) {
  if (!spec) return []; const map = spec.scene === 'map' && spec.source !== false && (spec.source ?? 's2') === 's2', bm = spec.basemap?.source === 's2'; if (!map && !bm) return [];
  const cam = spec.camera ?? [], lat = Math.max(0, ...cam.map((k) => { const p = k.at ?? k.center; return Array.isArray(p) ? Math.abs(p[1]) : 0; })), z = sharpZoom('landsat', lat), top = Math.max(0, ...cam.map((k) => k.zoom ?? 0)); if (map && top <= 8.6 && !(spec.ride?.zoom > 8.6)) return [];
  if (map) spec.source = 'landsat'; else { spec.basemap.source = 'landsat'; spec.basemap.maxZoom = Math.min(spec.basemap.maxZoom ?? 11, 11); } for (const k of cam) if (k.zoom > z) k.zoom = z; if (spec.ride?.zoom > z) spec.ride.zoom = z;
  return [`no Sentinel-2 picture here, using Landsat (30 m per dot)${top > z ? `; the camera stops at zoom ${z}, the closest that is still sharp` : ''}`];
}

/** maps must not end on nothing: the last picture of every map clip is looked at. Returns the problems, in words */
export async function emptyEnds(r) {
  if (process.env.VENOXAL_ALLOW_BLURRY) return [];
  const clips = r.job.project.tracks.filter((t) => t.type === 'video').flatMap((t) => t.clips).filter((c) => { const s = r.job.assets?.[c.assetId]?.spec; return s && (s.scene === 'map' || s.basemap || r.job.assets[c.assetId].kind === 'procedural-geo') && !s.emptyOk; });
  const out = []; for (const c of clips) { const t = Math.min(c.startTime + c.duration, r.info.duration) - 0.05, d = await r.page.evaluate((x) => window.venoxal.detail(x), t); if (d < 0.02) out.push(`The map at ${t.toFixed(1)} s is almost one flat colour (${c.assetId}): there is no picture of this place at this zoom. Use a wider zoom, another "source", or "emptyOk": true when the empty sea is meant. "node scripts/imagery.mjs check <lat,lon>" shows what a place has.`); }
  return out;
}

/**
 * Frames 0..total-1 from one browser after the other, in stretches: when one fails, a new browser goes on at exactly the frame that is missing.
 * open(fresh) -> worker, write(chunks, n) takes frame n and is never called twice for the same one. stopped() = no use trying again.
 */
export async function steadyRange({ open, total, options, write, step = 600, tries = 3, stopped = () => false, log = () => {} }) {
  let n = 0, turn = 0, fails = 0, w = null, busy = Promise.resolve();
  try {
    while (n < total) {
      const mine = ++turn;
      try {
        w ??= await open(turn > 1);
        await w.range(n, Math.min(total, n + step), options, (chunks) => (mine !== turn ? Promise.reject(new Error('too late')) : (busy = (async () => { await write(chunks, n); n++; })())));
        fails = 0;
      } catch (e) {
        turn++; await busy.catch(() => {}); await w?.close(); w = null;
        if (stopped() || ++fails >= tries) throw e; log(`stopped at frame ${n}: ${String(e.message).split('\n')[0]}. Going on from there in a new browser.`);
      }
    }
  } finally { await w?.close(); }
}
/** serves the built app and `files` (as /__files/<index>.<ext>); `sinks` take the frames that a page posts */
export function serve(files, sinks = new Map()) {
  const taken = new Map();   // the last frame of each stream: { n, done }. A page that lost the connection sends the same one again
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url.startsWith('/__frame/')) {
      const [id, n] = req.url.slice(9).split('?n='), sink = sinks.get(id); if (!sink) { res.writeHead(410); return res.end(); }
      const parts = []; req.on('data', (d) => parts.push(d));
      req.on('end', () => {
        const old = taken.get(id), done = n !== undefined && old?.n === n ? old.done : (async () => sink(parts))(); for (const k of taken.keys()) if (!sinks.has(k)) taken.delete(k); taken.set(id, { n, done });
        done.then(() => { res.writeHead(200); res.end(); }, () => { res.writeHead(500); res.end(); });
      });
      return;
    }
    const u = decodeURIComponent(req.url.split('?')[0]);
    const m = u.match(/^\/__files\/(\d+)/) || (u.startsWith('/__tiles/') && !u.includes('..') ? [u, 'tile'] : null);
    const f = m ? (m[1] === 'tile' ? path.join(root, 'library/tiles', u.slice(9)) : files[Number(m[1])]) : path.join(root, 'dist', u === '/' ? 'index.html' : u);
    if (!f || (!m && !f.startsWith(path.join(root, 'dist'))) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
    const size = fs.statSync(f).size, ct = mime[path.extname(f)] ?? 'application/octet-stream';
    const range = req.headers.range?.match(/bytes=(\d*)-(\d*)/);
    if (range) {
      const s = Number(range[1] || 0), e = range[2] ? Number(range[2]) : size - 1;
      res.writeHead(206, { 'Content-Type': ct, 'Content-Range': `bytes ${s}-${e}/${size}`, 'Accept-Ranges': 'bytes', 'Content-Length': e - s + 1 });
      return fs.createReadStream(f, { start: s, end: e }).pipe(res);
    }
    res.writeHead(200, { 'Content-Type': ct, 'Content-Length': size, 'Accept-Ranges': 'bytes' });
    fs.createReadStream(f).pipe(res);
  });
  // no time limits: Node closes a quiet connection after 5 s, and a frame sent in that moment is lost ("Failed to fetch")
  server.keepAliveTimeout = 0; server.requestTimeout = 0; server.headersTimeout = 0;
  return server.listen(0);
}
const software = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'];
async function launch(server, gpu, onError) {
  const browser = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox', '--autoplay-policy=no-user-gesture-required', '--ignore-gpu-blocklist', ...(gpu ? [] : software)] });
  const page = await browser.newPage(); page.on('pageerror', (e) => { onError?.(e); console.error('page error:', e.message); });
  await page.goto(`http://127.0.0.1:${server.address().port}/render.html`); await page.waitForFunction('window.venoxal'); return { page, browser };
}
/** the hidden browser with the render page, for tools that need no job */
export async function openPage(files = []) {
  ensureBuilt(); const server = serve(files), { page, browser } = await launch(server, false);
  return { page, close: async () => { await browser.close(); server.close(); } };
}

/** Whether to draw with the graphics card. Servers have none, so Linux needs a render device; VENOXAL_GPU=0/1 overrides. */
export function useGpu(env = process.env, platform = process.platform) {
  if (env.VENOXAL_GPU === '0' || env.VENOXAL_GPU === '1') return env.VENOXAL_GPU === '1';
  if (platform !== 'linux') return true;
  try { return fs.readdirSync('/dev/dri').some((f) => f.startsWith('renderD')); } catch { return false; }
}

/**
 * opts.fine: how fine the map ground is drawn without a graphics card (1 = every dot, 0.75 = about a third faster).
 * opts.scale: 1 = full export size. frame(t) gives one PNG (previews, thumbnails). For whole videos: worker() opens one more
 * browser on the same job, and its range(from, to, opts, onFrame) streams raw RGBA frames.
 */
export async function openJob(jobIn, { scale = 1, fine = 1 } = {}) {
  const job = JSON.parse(JSON.stringify(jobIn));
  resolveJobAssets(job, new Library(path.join(root, 'library')));
  const errs = validateJob(job);
  if (errs.length) throw new Error('INVALID job:\n- ' + errs.join('\n- '));
  ensureBuilt();

  const files = [];
  const assets = {};
  for (const [id, a] of Object.entries(job.assets ?? {})) {
    if (a.src && (a.kind === 'image-seq' || /%0?\d*d/.test(a.src) || /\.(mov|mxf|prores)$/i.test(a.src)) && !/^https?:/.test(a.src)) {   // PNG sequence / ProRes 4444 with alpha -> frames
      const fr = sequenceFrames(a, id), urls = fr.files.map((f) => { files.push(path.resolve(f)); return `/__files/${files.length - 1}.png`; });
      assets[id] = { ...a, src: undefined, kind: 'image-seq', id, name: a.name ?? id, duration: a.duration ?? +(urls.length / fr.fps).toFixed(3), spec: { urls, fps: fr.fps, loop: a.loop } };
      delete assets[id].src; continue;
    }
    const { src, ...rest } = a;
    const bm = a.kind === 'procedural-geo' && a.spec?.basemap && !a.spec.basemap.source ? a.spec.basemap : null;
    if (bm) {
      const f = bm.file ?? path.join(root, 'library/media', `${bm.library ?? 'basemap-ne1-12k'}.jpg`);
      if (!bm.url) { if (!fs.existsSync(f)) throw new Error(`basemap image missing: ${f}\nRun: node scripts/basemap.mjs`); files.push(path.resolve(f)); rest.spec = { ...a.spec, basemap: { ...bm, url: `/__files/${files.length - 1}.jpg` } }; }
    }
    if (a.kind === 'procedural-geo' && a.spec?.osm?.length) {   // inline OSM GeoJSON (library/osm/<name>.geojson) into the spec
      rest.spec = { ...(rest.spec ?? a.spec), osm: a.spec.osm.map((o) => { if (o.data) return o; const f = path.join(root, 'library/osm', `${o.file}.geojson`); if (!fs.existsSync(f)) throw new Error(`osm data missing: ${f}\nRun: node scripts/osm.mjs fetch ${o.file} --bbox W,S,E,N`); return { ...o, data: JSON.parse(fs.readFileSync(f, 'utf8')) }; }) };
    }
    if (a.kind === 'procedural-geo' && (a.spec?.sprites?.length || a.spec?.inserts?.length || a.spec?.models?.length)) {   // icons + georeferenced inserts -> served URLs
      const lib = new Library(path.join(root, 'library'));
      const serve = (f) => { if (!f || /^https?:|^data:|^\/__/.test(f)) return f; if (!fs.existsSync(f)) throw new Error(`geo: file missing: ${f}`); files.push(path.resolve(f)); return `/__files/${files.length - 1}${path.extname(f)}`; };
      const libFile = (id) => { const it = lib.get(id); if (!it) throw new Error(`geo: library item "${id}" not found`); return lib.filePath(it); };
      const spec2 = { ...(rest.spec ?? a.spec) };
      spec2.sprites = (a.spec.sprites ?? []).map((sp) => { const { library, file, src, ...r2 } = sp; return { ...r2, url: serve(library ? libFile(library) : (file ?? src)) }; });
      spec2.inserts = (a.spec.inserts ?? []).map((ins) => {
        const { src, ...r2 } = ins; if (!src) return ins;
        if (/%0?\d*d/.test(src)) {   // PNG sequence "/abs/seq_%04d.png": every existing frame, in order
          const m = /%0?(\d*)d/.exec(src), pad = m[1] ? Number(m[1]) : 0, urls = [];
          for (let i = Number(ins.startFrame ?? 0); ; i++) { const f = src.replace(m[0], String(i).padStart(pad, '0')); if (!fs.existsSync(f)) break; urls.push(serve(f)); }
          if (!urls.length) throw new Error(`geo insert: no frames match ${src}`);
          return { ...r2, urls };
        }
        return { ...r2, src: serve(src) };
      });
      if (a.spec.models?.length) spec2.models = a.spec.models.map((md) => { const { library, model, url, ...r2 } = md, who = model && !md.file && !library ? personFile(model) : null, file = who ?? r2.file, pose = who ? PERSON_POSE : library && lib.get(library)?.pose; delete r2.file; if (model && !who && !library && !file && !url) throw new Error(`geo model: no person "${model}" (the 3D library is missing? npm run repos -- library)`); if (who) { r2.person = true; r2.sizeM ??= 1.75; } return { ...(pose ? { front: pose.front, up: pose.up } : {}), name: path.basename(String(library ?? file ?? url)), ...r2, url: serve(library ? libFile(library) : (file ?? url)) }; });
      rest.spec = spec2;
    }
    if (a.kind === 'procedural-3d' && a.spec?.objects?.some((o) => o.library || (o.url && !/^https?:|^data:|^\/__/.test(o.url)))) {   // GLB files -> served URLs
      const lib = new Library(path.join(root, 'library'));
      rest.spec = { ...a.spec, objects: a.spec.objects.map((o) => {
        let f = o.url; if (o.library) { const it = lib.get(o.library); if (!it) throw new Error(`3d: library item "${o.library}" not found`); f = lib.filePath(it); }
        if (!f || /^https?:|^data:|^\/__/.test(f)) return o;
        if (!fs.existsSync(f)) throw new Error(`3d model missing: ${f}`);
        files.push(path.resolve(f)); const { library, ...r2 } = o; return { ...r2, url: `/__files/${files.length - 1}${path.extname(f)}` };
      }) };
    }
    if (a.kind === 'procedural-fx' && a.spec?.items?.some((it) => it.type === 'card' || it.type === 'logo' || it.type === 'track' || it.type === 'cutout')) {   // card images / videos -> served URLs
      const lib = new Library(path.join(root, 'library'));
      const serve = (f) => { if (/^https?:|^data:|^\/__/.test(f)) return f; if (!fs.existsSync(f)) throw new Error(`fx card: file missing: ${f}`); files.push(path.resolve(f)); return `/__files/${files.length - 1}${path.extname(f)}`; };
      rest.spec = { ...a.spec, items: a.spec.items.map((it) => {
        if (it.type === 'cutout') return { ...it, files: undefined, urls: it.files.map(serve) };
        if (it.type === 'logo' || it.type === 'track') { const f = it.src ?? it.url; return f ? { ...it, src: undefined, url: serve(f) } : it; }
        if (it.type !== 'card') return it;
        let f = it.src ?? it.url; if (it.library) { const li = lib.get(it.library); if (!li) throw new Error(`fx card: library item "${it.library}" not found`); f = lib.filePath(li); }
        if (!f) throw new Error('fx card needs src, url or library');
        const { src, library, url, ...r2 } = it;
        if (/\.(mp4|mov|webm|mkv)$/i.test(f) && fs.existsSync(f)) { const cf = Math.min(30, Math.max(1, Math.round(it.fps ?? 24))); return { ...r2, urls: cardVideoFrames(f, cf).map(serve), fps: cf }; }
        return { ...r2, url: serve(f) };
      }) };
    }
    if (a.kind === 'procedural-scene') {   // photos inside a ready-made scene (file path or library id) -> served URLs
      const lib = new Library(path.join(root, 'library'));
      const walk = (x) => Array.isArray(x) ? x.map(walk) : x && typeof x === 'object' ? Object.fromEntries(Object.entries(x).map(([k, v]) => {
        if (k !== 'image' || typeof v !== 'string' || /^https?:|^data:|^blob:|^\/__/.test(v)) return [k, walk(v)];
        const it = lib.get(v), f = it ? lib.filePath(it) : path.resolve(v); if (!fs.existsSync(f)) throw new Error(`scene picture missing: ${v}`);
        files.push(f); return [k, `/__files/${files.length - 1}${path.extname(f)}`];
      })) : x;
      rest.spec = walk(a.spec);
      const served = (r) => { // 3D vehicles
        const m = r.model; if (!m || typeof m !== 'object' || m.url) return r; const it = m.library ? lib.get(m.library) : null, f = it ? lib.filePath(it) : m.file; if (!f || !fs.existsSync(f)) throw new Error(`3D model missing: ${m.library ?? m.file}`);
        files.push(path.resolve(f)); return { ...r, model: { url: `/__files/${files.length - 1}${path.extname(f)}`, pose: m.pose ?? it?.pose, name: it?.title ?? path.basename(f), clip: m.clip } };
      };
      const people = (x) => { if (x?.who?.files) x.who = { ...x.who, files: Object.fromEntries(Object.entries(x.who.files).map(([k, l]) => [k, l.map((f) => (files.push(f), `/__files/${files.length - 1}.avif`))])) }; };   // ready people: one small moving picture for each side
      people(rest.spec); (rest.spec?.elements ?? []).forEach(people);
      if (rest.spec?.routes) rest.spec.routes = rest.spec.routes.map(served);
      if (rest.spec?.scene === 'map' && rest.spec.elements) rest.spec.elements = rest.spec.elements.map((e) => (e.type === 'object' ? served(e) : e));
    }
    assets[id] = { ...rest, id, name: a.name ?? id };
    if (src) {
      if (/^https?:|^data:/.test(src)) assets[id].objectUrl = src;
      else { files.push(path.resolve(src)); assets[id].objectUrl = `/__files/${files.length - 1}${path.extname(src)}`; }
    }
  }
  // a flight goes on from the scene before: use that scene's spec with its files already served
  const bare = (x) => { if (!x) return ''; const { after, ...r } = x; return JSON.stringify(r); }, made = new Map(Object.entries(job.assets ?? {}).filter(([, a]) => a.spec).map(([id, a]) => [bare(a.spec), assets[id].spec]));
  for (const a of Object.values(assets)) { const before = a.spec?.after?.spec, hit = before && made.get(bare(before)); if (hit) { const { after, ...r } = hit; a.spec.after = { ...a.spec.after, spec: { ...r, after: before.after } }; } }
  const sinks = new Map(); let sinkId = 0;   // frame streams of running range() calls
  const server = serve(files, sinks);

  const browsers = new Set(), pageErrors = [];
  if (job.project.finish?.lut) job.project.finish = { ...job.project.finish, cube: fs.readFileSync(job.project.finish.lut, 'utf8') };
  const jobArg = { job: { project: job.project, assets }, scale };
  async function open(gpu) { const w = await launch(server, gpu, (e) => pageErrors.push(e.message)); browsers.add(w.browser); return w; }
  let gpu = useGpu(), first;
  try { first = await open(gpu); } catch (e) { if (!gpu) throw e; gpu = false; first = await open(false); }
  const { page } = first; jobArg.fine = gpu ? 1 : fine;
  let need = await page.evaluate((a) => window.venoxal.plan(a.job, a.scale), jobArg);
  if (Object.values(assets).some((a) => a.spec?.era !== undefined)) (await page.evaluate((j) => window.venoxal.gaps(j), jobArg.job)).forEach((t) => console.warn(`old borders: ${t}`));
  if (need.length) { let r = ensureTiles(need), lost = new Set(r.failed);
    // no Sentinel-2 picture for a scene: Landsat instead (30 m per dot), stopping where that is still sharp
    const s2 = need.filter((k) => k.startsWith('s2/')); if (s2.length && s2.every((k) => lost.has(k)) && !process.env.VENOXAL_ALLOW_BLURRY) {
      const said = Object.entries(assets).flatMap(([id, a]) => toLandsat(a.spec).map((t) => `${id}: ${t}`));
      if (said.length) { said.forEach((t) => console.log(t)); need = await page.evaluate((a) => window.venoxal.plan(a.job, a.scale), jobArg); r = ensureTiles(need); lost = new Set(r.failed); const ls = need.filter((k) => k.startsWith('landsat/')); if (ls.length && ls.every((k) => lost.has(k))) throw new Error(NO_PICTURES.s2); }
    }
    // no picture at all would show an empty sea or a blurred blob: say so instead
    for (const src of Object.keys(NO_PICTURES)) { const all = need.filter((k) => k.startsWith(src + '/')); if (all.length && all.every((k) => lost.has(k)) && !process.env.VENOXAL_ALLOW_BLURRY) throw new Error(NO_PICTURES[src]); }
    { const by = {}; for (const k of need) { const y = /^landsat(\d{4})\//.exec(k)?.[1]; if (y) (by[y] ??= [0, 0])[lost.has(k) ? 1 : 0]++; }   // years of the element "photos"
      const none = Object.keys(by).filter((y) => !by[y][0]); if (none.length) throw new Error(noYears(none));
      for (const [y, [a, b]] of Object.entries(by)) if (b) console.warn(`${y}: Landsat shows only ${Math.round((a / (a + b)) * 100)} % of the picture, the rest stays the map of today`); }
    if (r.failed.length) console.warn(`WARNING: ${r.failed.length}/${need.length} map tiles unavailable after 3 tries (first: ${r.failed[0]}); the nearest coarser tile is used instead.`);
    const now = new Date(); for (const k of need) { try { fs.utimesSync(tilePath(k), now, now); } catch { /* missing */ } } // mark as recently used
    const cap = Number(process.env.VENOXAL_TILE_CAP_MB || 2000), pr = pruneTiles(cap); if (pr.removed) console.log(`tile cache pruned: removed ${pr.removed} old tiles (${pr.beforeMB} -> ${pr.afterMB} MB, cap ${cap} MB)`); }
  const info = await page.evaluate((a) => window.venoxal.setup(a.job, a.scale, a.fine), jobArg);
  const asWorker = ({ page: p, browser }) => ({
    /** frames from..to-1; onFrame(chunks) gets the raw RGBA of each one (an empty list = same picture as before) and may return a promise */
    async range(from, to, o, onFrame) {
      const id = String(++sinkId); sinks.set(id, onFrame);
      try { return await p.evaluate((a) => window.venoxal.renderRange(...a), [from, to, { ...o, post: `/__frame/${id}` }]); } finally { sinks.delete(id); }
    },
    close: () => { browsers.delete(browser); return browser.close().catch(() => {}); },
  });
  return {
    job, info, pageErrors, page, gpu, fine: jobArg.fine,
    frame: async (t) => Buffer.from((await page.evaluate((x) => window.venoxal.frame(x), t)).split(',')[1], 'base64'),
    worker: async (fresh = true) => { const w = fresh ? await open(gpu) : first; if (fresh) await w.page.evaluate((a) => window.venoxal.setup(a.job, a.scale, a.fine), jobArg); return asWorker(w); },
    close: async () => { await Promise.all([...browsers].map((b) => b.close().catch(() => {}))); server.close(); },
  };
}
