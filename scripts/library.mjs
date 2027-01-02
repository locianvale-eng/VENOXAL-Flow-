#!/usr/bin/env node
// Asset library CLI.  node scripts/library.mjs <command> ...
//   list [--type T]                         show everything
//   search <words> [--type T] [--all]       search (hides share-alike unless --all)
//   fetch <source> <query> [--type T] [--limit N] [--pick 1,3]   find free assets; --pick downloads + records licence
//        sources: pixabay | pexels | openverse | polyhaven (--type model3d|hdri|texture) | freesound | sketchfab | kenney | quaternius | nasa3d | toxsam | mint3d | freesfx | uisfx | cc0music | venoxal3d
//   add <file> --type T --title "..." --license cc0 --source "where from" [--creator X] [--tags a,b] [--url U]   add your own file
//   import-zip <zip | folder> [--licenses licenses.json] [--prefix p]   unpack GLB/OGG/Opus/WebP/... and record each file's licence + credit (folder names -> tags)
//        licenses.json: {"file.glb": {"name","author","license","url","credit"}}; files without an entry or with NC/ND licences are skipped
//   incompetech "<title>" ["<title>" ...]   download these pieces by Kevin MacLeod, with author, CC BY 4.0 licence and credit line
//   incompetech --mood cinematic|adventure|mystery|epic [--count 5] [--list]   orchestral pieces for a mood (--list = only show them)
//   repair-licenses [--dry] [--lists folder|file.json]   sounds that an old import gave a wrong author: music by its title (incompetech.com), Freesound
//        effects by the number in their name (licence lists in --lists, else freesound.org with your key). Not found = "unknown", refused by qa and pack
//   verify [--list]                         fail if any item has missing/blocked licence, a lost or changed file; files that are only not loaded yet are counted apart (--list names them)
//   credits <job.json>                      attribution lines needed for a job
import './lib/brief.mjs';
import 'dotenv/config';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library, classifyLicense, extFor, resolveJobAssets } from './lib/library.mjs';
import { CONVERT_EXT, toGlb } from './lib/convert.mjs';
import { sources } from './lib/sources.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lib = new Library(path.join(root, 'library'));
const [cmd, ...rest] = process.argv.slice(2);
const flags = {}; const pos = [];
for (let i = 0; i < rest.length; i++) { if (rest[i].startsWith('--')) { const k = rest[i].slice(2); flags[k] = rest[i + 1] && !rest[i + 1].startsWith('--') ? rest[++i] : true; } else pos.push(rest[i]); }
const row = (i) => `${i.id.padEnd(28)} ${i.type.padEnd(8)} ${String(i.license).padEnd(8)} ${i.risk.padEnd(11)} ${i.title}`;
const die = (m) => { console.error(m); process.exit(1); };

for (const ev of ['unhandledRejection', 'uncaughtException']) process.on(ev, (e) => die(`${e.message}${e.cause ? ' — ' + (e.cause.code || e.cause.message) : ''}\n(network blocked? In the cloud sandbox only some hosts are reachable; run fetch on your own machine or ask to allow the host.)`));

async function download(url) { const r = await fetch(url); if (!r.ok) throw new Error(`download ${url} -> HTTP ${r.status}`); return Buffer.from(await r.arrayBuffer()); }

/** new 3D models: which way they look, how big they are (a picture to check lies next to the file) */
async function poses(recs) {
  const m = recs.filter((r) => r.type === 'model3d'); if (!m.length || flags['no-check']) return;
  try { const { checkModels } = await import('./lib/modelcheck.mjs'); for (const r of await checkModels(lib, m)) console.log(r.error ? `  ${r.name}: ${r.error}` : `  ${r.name}: front ${r.pose.front}, ${r.pose.lengthM} m, ${r.pose.kind}${r.pose.sure < 0.5 ? ' - NOT SURE, look at' : ', picture'} ${r.picture}`); }
  catch (e) { console.error(`  direction of the models not checked (${String(e.message).split('\n')[0]}). Later: node scripts/model-check.mjs --all`); }
}
if (cmd === 'list') lib.items.filter((i) => !flags.type || i.type === flags.type).forEach((i) => console.log(row(i)));
else if (cmd === 'search') { const r = lib.search(pos.join(' '), { type: flags.type, safe: !flags.all }); r.forEach((i) => console.log(row(i))); if (!r.length) console.log('no matches'); }
else if (cmd === 'verify') {
  const waiting = [], bad = lib.verify(waiting); if (waiting.length) console.log(`not loaded yet: ${waiting.length} files (fine: each one comes by itself when a story names it)${flags.list ? `\n- ${waiting.join('\n- ')}` : ''}`);
  if (bad.length) die(`really broken: ${bad.length}\n- ${bad.join('\n- ')}`); console.log(`really broken: 0. OK (${lib.items.length} items, ${lib.items.length - waiting.length} on this computer)`);
}
else if (cmd === 'credits') {
  const job = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
  const { jobCredits } = await import('./lib/credits.mjs');
  const { lines, notes } = jobCredits(job, lib);
  console.log(lines.length ? lines.join('\n') : '(no attribution required)');
  for (const n of notes) console.log(`note: ${n}`);
} else if (cmd === 'add') {
  const [file] = pos; if (!file) die('usage: add <file> --type T --title "..." --license L --source "..."');
  const id = flags.id || path.basename(file, path.extname(file)).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const ext = path.extname(file).toLowerCase(), convert = CONVERT_EXT.includes(ext);
  flags.type ??= convert || ['.glb', '.gltf'].includes(ext) ? 'model3d' : undefined;
  if (classifyLicense(flags.license).risk === 'blocked') die(`licence "${flags.license ?? ''}" is not safe for a commercial video (NC, ND or unknown)`);
  const rel = `media/${flags.type}/${id}${convert ? '.glb' : ext}`;
  fs.mkdirSync(path.dirname(path.join(lib.root, rel)), { recursive: true });
  if (convert) await toGlb(path.resolve(file), path.join(lib.root, rel)); else fs.copyFileSync(file, path.join(lib.root, rel));
  const rec = lib.add({ id, type: flags.type, title: flags.title || id, file: rel, license: flags.license, source: flags.source, source_url: flags.url, creator: flags.creator, tags: String(flags.tags || '').split(',').filter(Boolean) });
  console.log('added', row(rec)); await poses([rec]);
} else if (cmd === 'repair-licenses') {
  const R = await import('./lib/licenseRepair.mjs'), { FOUND } = await import('./lib/keys.mjs'), P = path.join(root, 'library/packs.json');
  const pieces = await R.livePieces(), sounds = R.freesoundFromLists([].concat(flags.lists && flags.lists !== true ? String(flags.lists).split(',') : [])), packs = fs.existsSync(P) ? JSON.parse(fs.readFileSync(P, 'utf8')) : undefined;
  const ids = [...new Set(lib.items.filter((i) => i.type === 'audio' && /^import-zip:/.test(i.source ?? '')).map((i) => R.freesoundId(i.title) ?? R.freesoundId(i.file)).filter((n) => n && !sounds[n]))];
  if (ids.length) { if (!FOUND.freesound) console.error(`${ids.length} Freesound numbers cannot be looked up without a freesound key or --lists`); else try { Object.assign(sounds, await R.freesoundFromApi(ids, process.env.FREESOUND_API_KEY)); } catch (e) { console.error(`${e.message}: ${ids.length} Freesound effects not looked up`); if (!flags.dry) die('Nothing was changed. Try again later, or give the licence lists with --lists.'); } }
  const done = R.repairItems(lib, { pieces, sounds, packs }), n = (k) => done.filter((d) => d.kind === k);
  for (const d of done.filter((x) => x.kind !== 'freesound')) console.log(`${d.kind.padEnd(9)} ${d.id}: ${d.was} -> ${d.now}`);
  if (!flags.dry && done.length) { fs.copyFileSync(lib.indexFile, `${lib.indexFile}.before-repair`); lib.save(); }
  console.log(`${flags.dry ? 'would correct' : 'corrected'} ${done.length} of ${lib.items.length} entries: ${n('music').length} music tracks (Kevin MacLeod, CC BY 4.0), ${n('freesound').length} Freesound effects, ${n('unknown').length} unknown (refused by qa and pack)`);
} else if (cmd === 'incompetech') {
  const I = await import('./lib/incompetech.mjs'), M = await import('./lib/music.mjs'); if (!pos.length && !flags.mood) die('usage: incompetech "<title>" ... | incompetech --mood cinematic|adventure|mystery|epic [--count 5] [--list]');
  const list = await I.allPieces(), mood = String(flags.mood ?? ''), got = []; try { got.push(...(mood ? I.piecesFor(list, mood, lib).slice(0, Number(flags.count ?? 5)) : pos.map((t) => I.findPiece(list, t)))); } catch (e) { die(e.message); } if (!got.length) die('nothing new for this mood');
  for (const p of got) { if (flags.list) { console.log(`${p.title}  (${p.length.replace(/^00:/, '')}, ${p.feel}; ${p.instruments})`); continue; } const r = await I.addPiece(lib, p), w = M.lowWarning(r.id, M.musicMarks(lib, r).low); console.log(`added ${row(r)}\n  ${r.attribution}`); if (w) console.log(`  WARNING ${w}`); }
  if (mood && !flags.list) console.log(`tracks for "${mood}" in the library: ${M.moodPool(lib, mood).length}`);
} else if (cmd === 'import-zip') {
  const { importZip } = await import('./lib/importZip.mjs');
  const [zip] = pos; if (!zip) die('usage: import-zip <file.zip | folder> [--licenses licenses.json|credits.json] [--prefix name] [--allow-sa]');
  const r = await importZip(lib, zip, flags.licenses ? JSON.parse(fs.readFileSync(flags.licenses, 'utf8')) : null, { prefix: flags.prefix, allowSa: !!flags['allow-sa'] });
  for (const rec of r.added) console.log('added', row(rec));
  for (const m of r.skipped) console.error('skip', m);
  await poses(r.added);
  if (!r.added.length) die('nothing imported');
} else if (cmd === 'fetch') {
  const [src, ...q] = pos; const query = q.join(' ');
  if (!sources[src] || !query) die(`usage: fetch <${Object.keys(sources).join('|')}> <query> [--type image|video|audio] [--limit 5] [--pick 1,2]`);
  const modelSrcs = ['polyhaven', 'sketchfab', 'kenney', 'quaternius', 'nasa3d', 'toxsam', 'mint3d', 'venoxal3d'];
  const audioSrcs = ['freesound', 'freesfx', 'uisfx', 'cc0music'];
  const type = flags.type || (modelSrcs.includes(src) ? 'model3d' : audioSrcs.includes(src) ? 'audio' : 'image');
  const cands = await sources[src]({ query, type, limit: Number(flags.limit || 5) });
  if (!cands.length) die('no results');
  cands.forEach((c, n) => console.log(`${n + 1}. ${c.id}  [${c.license}] ${c.title}  — ${c.creator}  ${c.width ? c.width + 'x' + c.height : ''} ${c.duration ? c.duration + 's' : ''}\n   ${c.source_url}`));
  if (flags.pick) {
    for (const n of String(flags.pick).split(',').map(Number)) {
      const c = cands[n - 1]; if (!c) { console.error(`no #${n}`); continue; }
      const lic = classifyLicense(c.license);
      if (lic.risk === 'blocked' || (lic.risk === 'share-alike' && !flags['allow-sa'])) { console.error(`skip ${c.id}: licence ${c.license} (${lic.risk})`); continue; }
      if (c.resolve_download) c.download_url = await c.resolve_download();   // short-lived link, asked for only when needed
      let file;
      if (c.download_files) { // multi-file model: keep folder structure
        const dir = `media/model3d/${c.id}`;
        for (const f of c.download_files) { const p = path.join(lib.root, dir, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await download(f.url)); }
        file = `${dir}/${c.download_files[0].path}`;
      } else {
        file = `media/${c.type}/${c.id}${extFor(c.type, c.download_url)}`;
        const p = path.join(lib.root, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, c.local_file ? fs.readFileSync(c.local_file) : await download(c.download_url));
      }
      const { download_url, download_files, resolve_download, local_file, ...meta } = c;
      const rec = lib.add({ ...meta, file, attribution: c.attribution || `"${c.title}" by ${c.creator} (${c.license}) ${c.source_url}` });
      console.log('saved', row(rec)); await poses([rec]);
    }
  } else console.log('\n(add --pick 1,2 to download and record these)');
} else die(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 18).join('\n').replace(/^\/\/ ?/gm, ''));
