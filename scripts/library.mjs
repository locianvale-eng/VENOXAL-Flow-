#!/usr/bin/env node
// Asset library CLI.  node scripts/library.mjs <command> ...
//   list [--type T]                         show everything
//   search <words> [--type T] [--all]       search (hides share-alike unless --all)
//   fetch <source> <query> [--type T] [--limit N] [--pick 1,3]   find free assets; --pick downloads + records licence
//        sources: pixabay | pexels | openverse | polyhaven | freesound
//   add <file> --type T --title "..." --license cc0 --source "where from" [--creator X] [--tags a,b] [--url U]   add your own file
//   import-zip <zip> [--licenses licenses.json] [--prefix p]   unpack GLB/OGG/Opus/WebP/... and record each file's licence + credit (folder names -> tags)
//        licenses.json: {"file.glb": {"name","author","license","url","credit"}}; files without an entry or with NC/ND licences are skipped
//   verify                                  fail if any item has missing/blocked licence, missing or changed file
//   credits <job.json>                      attribution lines needed for a job
import 'dotenv/config';
import fs from 'node:fs';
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
  const [zip] = pos; if (!zip) die('usage: import-zip <file.zip> [--licenses licenses.json|credits.json] [--prefix name] [--allow-sa]');
  const r = importZip(lib, zip, flags.licenses ? JSON.parse(fs.readFileSync(flags.licenses, 'utf8')) : null, { prefix: flags.prefix, allowSa: !!flags['allow-sa'] });
  for (const rec of r.added) console.log('added', row(rec));
  for (const m of r.skipped) console.error('skip', m);
  if (!r.added.length) die('nothing imported');
} else if (cmd === 'fetch') {
  const [src, ...q] = pos; const query = q.join(' ');
  if (!sources[src] || !query) die(`usage: fetch <${Object.keys(sources).join('|')}> <query> [--type image|video|audio] [--limit 5] [--pick 1,2]`);
  const type = flags.type || (src === 'polyhaven' ? 'model3d' : src === 'freesound' ? 'audio' : 'image');
  const cands = await sources[src]({ query, type: type === 'model3d' ? undefined : type, limit: Number(flags.limit || 5) });
  if (!cands.length) die('no results');
  cands.forEach((c, n) => console.log(`${n + 1}. ${c.id}  [${c.license}] ${c.title}  — ${c.creator}  ${c.width ? c.width + 'x' + c.height : ''} ${c.duration ? c.duration + 's' : ''}\n   ${c.source_url}`));
  if (flags.pick) {
    const { classifyLicense } = await import('./lib/library.mjs');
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
        file = `media/${c.type}/${c.id}${extFor(c.type, c.download_url)}`;
        const p = path.join(lib.root, file); fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, await download(c.download_url));
      }
      const { download_url, download_files, ...meta } = c;
      const rec = lib.add({ ...meta, file, attribution: c.attribution || `"${c.title}" by ${c.creator} (${c.license}) ${c.source_url}` });
      console.log('saved', row(rec));
    }
  } else console.log('\n(add --pick 1,2 to download and record these)');
} else die(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 12).join('\n').replace(/^\/\/ ?/gm, ''));
