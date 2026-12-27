// Film scenes (film.beach, film.flight ...): the bridge from the story to scripts/film/film.py.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { alive } from './runs.mjs';
import { visionPython } from './vision.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), root = path.resolve(here, '../..');
export const FILM_DIR = process.env.VENOXAL_FILM || path.join(root, 'library/media/film');
/** which packs of small files a scene needs */
export const PACK_OF = { beach: ['beach'], dig: ['beach', 'vehicles'], count: ['beach', 'vehicles'], building: ['building'], lineup: ['people'], flight: [] };
const NEEDS = ['cv2', 'numpy', 'PIL'];
export const hasFilm = () => spawnSync(visionPython(), ['-c', `import ${NEEDS.join(',')}`]).status === 0;

/** what goes into the credits of the video */
export function filmCredits(spec) {
  const lines = [], packs = PACK_OF[spec.film] ?? [];
  for (const p of packs) try { lines.push(...JSON.parse(fs.readFileSync(path.join(FILM_DIR, p, 'licence.json'), 'utf8')).credits); } catch { /* the pack is not here */ }
  return { ...(spec.film === 'flight' ? { eox: true } : {}), lines: [...new Set(lines)] };
}

const PROGRAM = { dig: ['beach.py'], count: ['beach.py'], flight: ['flight.py', 'flight.c'], own: [] };
const programOf = (film) => { const h = crypto.createHash('sha1'); for (const f of ['common.py', ...(PROGRAM[film] ?? [`${film}.py`])]) h.update(fs.readFileSync(path.join(root, 'scripts/film', f))); return h.digest('hex').slice(0, 6); };
/** what only this machine can say: the flag in the country's shape, the path of an own picture. Before the spec gets its name in the cache */
export async function readyFilm(spec, near, mapsAt = path.join(root, 'public/maps')) {
  spec.code = programOf(spec.film);   // a better program draws the scene again
  if (spec.image) { const f = [path.resolve(spec.image), path.resolve(near, spec.image), path.join(root, spec.image)].find((x) => fs.existsSync(x)); if (!f) throw new Error(`film.count: the picture "${spec.image}" was not found`); spec.image = f; }
  if (!spec.flag?.of) return spec;
  const P = await (await import('tsx/esm/api')).tsImport('../../src/engine/scenes/places.ts', import.meta.url); P.readMapsWith(async (rel) => JSON.parse(fs.readFileSync(path.join(mapsAt, rel), 'utf8'))); await P.loadHd();
  const p = P.resolvePlace(spec.flag.of, 'area'), f = P.countriesAt('hd').find((x) => x.properties.a2 === p.a2) ?? p.feature, polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const svg = path.join(root, 'node_modules/flag-icons/flags/4x3', `${String(p.a2).toLowerCase()}.svg`); if (!p.a2 || !fs.existsSync(svg)) throw new Error(`film.flight: there is no flag of "${spec.flag.of}"`);
  // islands far away from the main land would make the flag tiny: only what lies near the biggest part
  const box = (rs) => { const x = rs.flat().map((q) => q[0]), y = rs.flat().map((q) => q[1]); return [Math.min(...x), Math.min(...y), Math.max(...x), Math.max(...y)]; }, size = (b) => (b[2] - b[0]) * (b[3] - b[1]);
  const parts = polys.map((r) => ({ r, b: box(r) })).sort((a, b) => size(b.b) - size(a.b)), m = parts[0].b, w = m[2] - m[0], h = m[3] - m[1], near2 = parts.filter(({ b }) => b[2] > m[0] - w && b[0] < m[2] + w && b[3] > m[1] - h && b[1] < m[3] + h), B = box(near2.flatMap((q) => q.r));
  const Y = (lat) => Math.asinh(Math.tan((lat * Math.PI) / 180)) * (180 / Math.PI), W = 1600, k = W / (B[2] - B[0]), H = Math.max(16, Math.round((Y(B[3]) - Y(B[1])) * k)), d = near2.flatMap((q) => q.r).map((ring) => 'M' + ring.map(([x, y]) => `${((x - B[0]) * k).toFixed(1)} ${((Y(B[3]) - Y(y)) * k).toFixed(1)}`).join('L') + 'Z').join('');
  const file = path.join(FILM_DIR, 'flags', `${p.a2.toLowerCase()}-${crypto.createHash('sha1').update(d).digest('hex').slice(0, 6)}.png`);
  if (!fs.existsSync(file)) { const sharp = (await import('sharp')).default; fs.mkdirSync(path.dirname(file), { recursive: true });
    const art = await sharp(svg, { density: 300 }).resize(W, H, { fit: 'cover' }).ensureAlpha().png().toBuffer(), mask = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}"><path d="${d}" fill="#fff" fill-rule="evenodd"/></svg>`);
    await sharp(art).composite([{ input: mask, blend: 'dest-in' }]).png().toFile(`${file}.tmp`); fs.renameSync(`${file}.tmp`, file); }
  spec.flag = { t: spec.flag.t, until: spec.flag.until, file, box: B.map((x) => +x.toFixed(4)) }; return spec;
}

/** full scenes are drawn one after another, each on all cores: side by side they would only take each other's memory */
function turn() {
  const f = path.join(FILM_DIR, 'busy'); fs.mkdirSync(FILM_DIR, { recursive: true });
  for (;;) {
    try { fs.writeFileSync(f, String(process.pid), { flag: 'wx' }); return () => { try { if (fs.readFileSync(f, 'utf8') === String(process.pid)) fs.rmSync(f); } catch { /* gone already */ } }; } catch (e) { if (e.code !== 'EEXIST') return () => {}; }
    try { const pid = Number(fs.readFileSync(f, 'utf8')); if (pid ? !alive(pid) : Date.now() - fs.statSync(f).mtimeMs > 5000) { fs.rmSync(f, { force: true }); continue; } } catch { continue; }
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
  }
}
/** called by renderBlender for a spec with engine "film" */
export function renderFilm(spec, specFile, outFile, o = {}) {
  const lost = (PACK_OF[spec.film] ?? []).filter((p) => !fs.existsSync(path.join(FILM_DIR, p))); if (lost.length) throw new Error(`film.${spec.film} needs the pack${lost.length > 1 ? 's' : ''} ${lost.map((p) => `film-${p}.zip`).join(', ')} (Drive folder "12 Scene Packs"): download, then node scripts/packs.mjs import <folder>`);
  const dir = o.framesDir ?? `${path.resolve(outFile)}.frames`; if (o.frames) fs.mkdirSync(dir, { recursive: true });
  const free = o.frames ? () => {} : turn();
  const r = spawnSync(visionPython(), [path.join(root, 'scripts/film/film.py'), specFile, path.resolve(outFile), '--seconds', String(o.seconds ?? 6), '--fps', String(o.fps ?? 30), '--res', o.res ?? '1080x1920', ...(o.frames ? ['--frames', String(o.frames), '--dir', dir] : [])], { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, VENOXAL_FILM: FILM_DIR } }); free();
  if (r.status !== 0) { const text = `${r.stdout ?? ''}\n${r.stderr ?? ''}`, said = text.match(/^ERROR (.*)$/m)?.[1]; if (said) throw new Error(said); if (/No module named/.test(text)) throw new Error('OpenCV or Pillow is not installed; run: node scripts/setup-vision.mjs'); throw new Error(`film.${spec.film} failed: ${text.trim().split('\n').at(-1)}`); }
  return o.frames ? dir : outFile;
}

/** the packs as zips of at most 6.6 MB for the Drive library: film-beach.zip ..., and the map pictures of the flights made so far */
export function exportFilm(outDir, { max = 6.4e6, tiles = true } = {}) {
  fs.mkdirSync(outDir, { recursive: true }); const out = [], zip = (name, dir, files) => { const f = path.resolve(outDir, `${name}.zip`); fs.rmSync(f, { force: true });
    const r = spawnSync('python3', ['-I', '-c', 'import sys,zipfile,os\nz=zipfile.ZipFile(sys.argv[1],"w",zipfile.ZIP_STORED)\nfor n in sys.stdin.read().split("\\n"): z.write(os.path.join(sys.argv[2],n),n)\nz.close()', f, dir], { input: files.join('\n'), encoding: 'utf8' }); if (r.status) throw new Error(`${name}.zip: ${r.stderr.trim().split('\n').at(-1)}`); out.push({ file: f, bytes: fs.statSync(f).size, items: files.length }); };
  for (const p of [...new Set(Object.values(PACK_OF).flat())]) { const d = path.join(FILM_DIR, p); if (!fs.existsSync(d)) continue; if (!fs.existsSync(path.join(d, 'licence.json'))) throw new Error(`${d} has no licence.json`); zip(`film-${p}`, FILM_DIR, fs.readdirSync(d).filter((f) => !f.startsWith('.')).map((f) => `${p}/${f}`)); }
  const T = path.join(FILM_DIR, 'tiles'); if (!tiles || !fs.existsSync(T)) return out;
  fs.writeFileSync(path.join(T, 'licence.json'), JSON.stringify({ pack: 'film-tiles', credits: ['Sentinel-2 cloudless 2016 by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016), CC BY 4.0', 'Heights: Terrain Tiles (Mapzen, AWS Open Data), sources: SRTM, GMTED2010, ETOPO1'], sources: [{ license: 'CC BY 4.0', url: 'https://s2maps.eu' }, { url: 'https://registry.opendata.aws/terrain-tiles/' }] }, null, 1));
  const bins = [], over = (n) => n.length * 2 + 120; let b = null; for (const n of fs.readdirSync(T).filter((x) => /^[a-z]+_\d+_\d+_\d+\.(jpg|png)$/.test(x)).sort((a, c) => a.localeCompare(c, 'en', { numeric: true }))) { const s = fs.statSync(path.join(T, n)).size + over(n); if (!b || b.size + s > max) bins.push((b = { size: 0, l: ['tiles/licence.json'] })); b.size += s; b.l.push(`tiles/${n}`); }
  bins.forEach((q, i) => zip(`film-tiles.part${String(i + 1).padStart(2, '0')}of${String(bins.length).padStart(2, '0')}`, FILM_DIR, q.l)); return out;
}
/** film-*.zip in a folder (or one zip) -> library/media/film. Only plain files of known packs are taken */
export function importFilm(src) {
  const zips = fs.statSync(src).isDirectory() ? fs.readdirSync(src).filter((f) => /^film-.*\.zip$/i.test(f)).map((f) => path.join(src, f)) : /^film-.*\.zip$/i.test(path.basename(src)) ? [src] : [], done = [];
  for (const z of zips) {
    fs.mkdirSync(FILM_DIR, { recursive: true });
    const r = spawnSync('python3', ['-I', '-c', 'import sys,zipfile,re,os\nz=zipfile.ZipFile(sys.argv[1]);n=0\nfor i in z.infolist():\n  if not re.fullmatch(r"(beach|building|people|vehicles|tiles)/[A-Za-z0-9_.-]+\\.(jpg|png|webp|mp4|json)",i.filename) or i.file_size>4e7: continue\n  f=os.path.join(sys.argv[2],i.filename);os.makedirs(os.path.dirname(f),exist_ok=True);open(f+".part","wb").write(z.read(i));os.replace(f+".part",f);n+=1\nprint(n)', z, FILM_DIR], { encoding: 'utf8' });
    if (r.status || !Number(r.stdout)) throw new Error(`${path.basename(z)} could not be read`); done.push({ name: path.basename(z), files: Number(r.stdout) });
  }
  return done;
}
/** packs a story needs that are not here yet */
export const filmMissing = (story) => [...new Set((story.scenes ?? []).flatMap((s) => PACK_OF[String(s.use ?? '').replace(/^film\./, '')] ?? []))].filter((p) => !fs.existsSync(path.join(FILM_DIR, p, 'licence.json')));
