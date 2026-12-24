#!/usr/bin/env node
// Asset library CLI.  node scripts/library.mjs <command> ...
//   list [--type T]                         show everything
//   search <words> [--type T] [--all]       search (hides share-alike unless --all)
//   fetch <source> <query> [--type T] [--limit N] [--pick 1,3]   find free assets; --pick downloads + records licence
//        sources: pixabay | pexels | openverse | polyhaven | freesound
//   add <file> --type T --title "..." --license cc0 --source "where from" [--creator X] [--tags a,b] [--url U]   add your own file
//   import-zip <zip> --licenses licenses.json [--prefix p]   unpack GLB/OGG/Opus/WebP/... and record each file's licence + credit
//        licenses.json: {"file.glb": {"name","author","license","url","credit"}}; files without an entry or with NC/ND licences are skipped
//   verify                                  fail if any item has missing/blocked licence, missing or changed file
//   credits <job.json>                      attribution lines needed for a job
import 'dotenv/config';
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Library, extFor, resolveJobAssets } from './lib/library.mjs';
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

if (cmd === 'list') lib.items.filter((i) => !flags.type || i.type === flags.type).forEach((i) => console.log(row(i)));
else if (cmd === 'search') { const r = lib.search(pos.join(' '), { type: flags.type, safe: !flags.all }); r.forEach((i) => console.log(row(i))); if (!r.length) console.log('no matches'); }
else if (cmd === 'verify') { const bad = lib.verify(); if (bad.length) die('PROBLEMS:\n- ' + bad.join('\n- ')); console.log(`OK (${lib.items.length} items)`); }
else if (cmd === 'credits') {
  const job = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
  const { jobCredits } = await import('./lib/credits.mjs');
  const { lines, notes } = jobCredits(job, lib);
  console.log(lines.length ? lines.join('\n') : '(no attribution required)');
  for (const n of notes) console.log(`note: ${n}`);
} else if (cmd === 'add') {
  const [file] = pos; if (!file) die('usage: add <file> --type T --title "..." --license L --source "..."');
  const id = flags.id || path.basename(file, path.extname(file)).toLowerCase().replace(/[^a-z0-9]+/g, '-');
  const rel = `media/${flags.type}/${id}${path.extname(file)}`;
  fs.mkdirSync(path.dirname(path.join(lib.root, rel)), { recursive: true });
  fs.copyFileSync(file, path.join(lib.root, rel));
  const rec = lib.add({ id, type: flags.type, title: flags.title || id, file: rel, license: flags.license, source: flags.source, source_url: flags.url, creator: flags.creator, tags: String(flags.tags || '').split(',').filter(Boolean) });
  console.log('added', row(rec));
} else if (cmd === 'import-zip') {
  const { importZip } = await import('./lib/importZip.mjs');
  const [zip] = pos; if (!zip || !flags.licenses) die('usage: import-zip <file.zip> --licenses licenses.json [--prefix name]');
  const r = importZip(lib, zip, JSON.parse(fs.readFileSync(flags.licenses, 'utf8')), { prefix: flags.prefix, allowSa: !!flags['allow-sa'] });
  for (const rec of r.added) console.log('added', row(rec));
  for (const m of r.skipped) console.error('skip', m);
  if (!r.added.length) die('nothing imported');
} else if (cmd === 'find' || cmd === 'import-manifest') {   // C2: the Drive "Venoxal Library" manifest
  const M = await import('./lib/libraryManifest.mjs');
  const inc = path.join(root, 'library/incoming'), mf = cmd === 'find' ? (flags.manifest || path.join(inc, 'venoxal_library_manifest_v2.json')) : pos[0];
  if (cmd === 'find') {
    const q = pos.join(' '); if (!q) die('usage: find <words> [--type model|audio|image] [--manifest file]');
    const local = lib.search(q, { type: M.TYPE_OF_FOLDER[flags.type] ?? ({ model: 'model3d' }[flags.type] ?? flags.type), safe: false });
    for (const r of local) console.log('local   ', row(r));
    if (!fs.existsSync(mf)) { console.log(`(no Drive manifest at ${path.relative(root, mf)}: download venoxal_library_manifest_v2.json from Drive into library/incoming/)`); process.exit(0); }
    const hits = M.findInManifest(M.loadManifest(mf), q, flags.type);
    for (const h of hits.slice(0, 60)) console.log(`drive    ${h.file}  <- ${h.part}  (drive_id ${h.drive_id})${fs.existsSync(path.join(inc, h.part)) ? '  [downloaded]' : ''}`);
    if (!local.length && !hits.length) console.log('nothing found');
    process.exit(0);
  }
  if (!mf || !fs.existsSync(mf)) die('usage: import-manifest <venoxal_library_manifest_v2.json> --ids word1,word2 [--allow-sa]');
  const man = M.loadManifest(mf), ids = String(flags.ids || '').split(',').map((x) => x.trim()).filter(Boolean); if (!ids.length) die('--ids a,b: words matching the files to import');
  const want = ids.flatMap((id) => M.findInManifest(man, id.replace(/[_-]/g, ' '), flags.type));
  if (!want.length) die('no manifest file matches ' + ids.join(','));
  const byPart = {}; for (const w of want) (byPart[w.part] ??= []).push(w.file);
  const missing = Object.keys(byPart).filter((p) => !fs.existsSync(path.join(inc, p)));
  if (missing.length) { console.error('download these parts with the Drive connector into library/incoming/ first:'); for (const p of missing) console.error(`  ${p}  drive_id ${man.files.find((f) => f.name === p).drive_id}`); process.exit(3); }
  const cf = path.join(inc, 'credits_3d_CCBY_v2.txt'), credits3d = fs.existsSync(cf) ? M.parseCredits3d(fs.readFileSync(cf, 'utf8')) : [];
  const { importZip } = await import('./lib/importZip.mjs');
  for (const [part, files] of Object.entries(byPart)) {
    let inZip = null;
    if (files.length) { const r = spawnSync('python3', ['-I', '-c', 'import sys,zipfile,json; z=zipfile.ZipFile(sys.argv[1]); n=[x for x in z.namelist() if x.endswith("licenses.json")]; print(z.read(n[0]).decode() if n else "null")', path.join(inc, part)], { encoding: 'utf8' }); try { inZip = JSON.parse(r.stdout); } catch { inZip = null; } }
    const lic = M.licensesForPart(part, files, { inZip, credits3d });
    const noLic = files.filter((f) => !lic[f]); if (noLic.length) console.error(`skip (no licence found): ${noLic.join(', ')}`);
    const r = importZip(lib, path.join(inc, part), lic, { prefix: flags.prefix, allowSa: !!flags['allow-sa'] });
    for (const rec of r.added) console.log('added', row(rec));
    for (const m of r.skipped.filter((x) => !/no licence entry/.test(x))) console.error('skip', m);
  }
} else if (cmd === 'thumbs') {   // C2: contact sheet of the GLB models in the library (Blender, low samples)
  const { renderThumbs } = await import('./lib/thumbs.mjs');
  const out = flags.out || path.join(root, 'library/thumbs_models.png');
  const items = lib.items.filter((i) => i.type === 'model3d' && /\.(glb|gltf)$/i.test(i.file) && (!pos[0] || `${i.id} ${i.title}`.toLowerCase().includes(pos[0].toLowerCase())));
  if (!items.length) die('no GLB models in the library');
  renderThumbs(items.map((i) => ({ id: i.id, title: i.title, file: path.join(root, 'library', i.file) })), out, { size: Number(flags.size || 256) });
  console.log(`wrote ${out} (${items.length} models)`);
} else if (cmd === 'fetch') {
  const [src, ...q] = pos; const query = q.join(' ');
  if (!sources[src] || !query) die(`usage: fetch <${Object.keys(sources).join('|')}> <query> [--type image|video|audio] [--limit 5] [--pick 1,2]`);
  const type = flags.type || (src === 'polyhaven' || src === 'sketchfab' ? 'model3d' : src === 'freesound' ? 'audio' : 'image');
  const cands = await sources[src]({ query, type: type === 'model3d' ? undefined : type, limit: Number(flags.limit || 5), license: flags.license });
  if (!cands.length) die('no results');
  cands.forEach((c, n) => console.log(`${n + 1}. ${c.id}  [${c.license}] ${c.title}  — ${c.creator}  ${c.width ? c.width + 'x' + c.height : ''} ${c.duration ? c.duration + 's' : ''}\n   ${c.source_url}`));
  if (flags.pick) {
    const { classifyLicense } = await import('./lib/library.mjs');
    let picked = 0;
    for (const n of String(flags.pick).split(',').map(Number)) {
      const c = cands[n - 1]; if (!c) { console.error(`no #${n}`); continue; }
      const lic = classifyLicense(c.license);
      if (lic.risk === 'blocked' || (lic.risk === 'share-alike' && !flags['allow-sa'])) { console.error(`skip ${c.id}: licence ${c.license} (${lic.risk})`); continue; }
      let file;
      if (c.download_files) { // multi-file model: keep folder structure
        const dir = `media/model3d/${c.id}`;
        for (const f of c.download_files) { const p = path.join(lib.root, dir, f.path); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await download(f.url)); }
        file = `${dir}/${c.download_files[0].path}`;
      } else {
        if (c.resolveDownload) { if (picked++ && src === 'sketchfab') { console.log('  (waiting 25 s: Sketchfab answers 429 after ~15 quick downloads)'); await new Promise((r) => setTimeout(r, 25000)); } c.download_url = await c.resolveDownload(); }
        file = `media/${c.type}/${c.id}${c.type === 'model3d' ? '.glb' : extFor(c.type, c.download_url)}`;
        const p = path.join(lib.root, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await download(c.download_url));
        if (c.type === 'model3d') {   // C3: decode meshopt (pip bpy cannot read it) + 1024 px WebP textures, with glTF-Transform
          const tmp = p + '.tmp.glb', gt = (args) => spawnSync('npx', ['-y', '@gltf-transform/cli', ...args], { stdio: ['ignore', 'ignore', 'inherit'] }).status === 0;
          if (gt(['copy', p, tmp]) && gt(['resize', tmp, tmp, '--width', '1024', '--height', '1024']) && gt(['webp', tmp, tmp])) fs.renameSync(tmp, p); else { fs.rmSync(tmp, { force: true }); console.warn('  (gltf-transform not available: kept the GLB as downloaded)'); }
        }
      }
      const { download_url, download_files, resolveDownload, faces, animated, ...meta } = c;
      const rec = lib.add({ ...meta, file, attribution: c.attribution || `"${c.title}" by ${c.creator} (${c.license}) ${c.source_url}` });
      console.log('saved', row(rec));
    }
  } else console.log('\n(add --pick 1,2 to download and record these)');
} else die(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n').replace(/^\/\/ ?/gm, ''));
