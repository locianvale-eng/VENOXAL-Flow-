#!/usr/bin/env node
// Asset packs (zip files of music, sounds, 3D models, pictures with their licences).
//   node scripts/packs.mjs need story.json [--json]          exactly which pack files this story needs and does not have yet
//   node scripts/packs.mjs music story.json               the music the story asks for, straight from its source (make.mjs does this by itself)
//   node scripts/packs.mjs import <folder | zip> [--allow-sa]  every pack in a folder goes into the library (again = only what is new)
//   node scripts/packs.mjs export <out folder> [--type audio|model3d|...] [--tag music] [--name pack] [id ...]   zips of at most 6.6 MB, with licences
//   node scripts/packs.mjs film <out folder>                 the small packs of the film scenes and the map pictures of their flights, as zips
//   node scripts/packs.mjs update <manifest.json> [zips]     renews library/packs.json (the list of all packs) from the library manifest
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Library, tagsOf } from './lib/library.mjs';
import { exportFilm, filmMissing, importFilm } from './lib/film.mjs';
import { exportPacks, needPacks, readManifest, storyWants } from './lib/packs.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..'), lib = new Library(path.join(root, 'library')), LIST = path.join(root, 'library/packs.json');
const argv = process.argv.slice(2), VAL = ['--type', '--tag', '--name'], val = (k) => { const i = argv.indexOf(k); return i >= 0 ? argv[i + 1] : undefined; }, [cmd, ...pos] = argv.filter((a, i) => !a.startsWith('--') && !VAL.includes(argv[i - 1])), json = argv.includes('--json');
const die = (m) => { console.error(m); process.exit(1); }, mb = (b) => `${(b / 1e6).toFixed(1)} MB`;

if (cmd === 'need' && pos[0]) {
  const { tsImport } = await import('tsx/esm/api'), P = await tsImport('../src/engine/scenes/presets.ts', import.meta.url), story = JSON.parse(fs.readFileSync(pos[0], 'utf8'));
  let r; try { r = needPacks(storyWants(story, P), fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, 'utf8')) : { files: [] }, lib); } catch (e) { die(e.message); }
  { const list = fs.existsSync(LIST) ? JSON.parse(fs.readFileSync(LIST, 'utf8')).files : []; for (const p of filmMissing(story)) { const f = list.find((x) => x.name === `film-${p}.zip`); r.packs.unshift({ name: `film-${p}.zip`, ...(f?.drive_id ? { drive_id: f.drive_id } : {}), for: [`film scenes (${p})`], optional: false }); } }
  if (json) console.log(JSON.stringify({ ready: r.ready.map((w) => `${w.kind} ${w.what}`), packs: r.packs, missing: r.missing.map((w) => `${w.kind} ${w.what}`) }));
  else {
    const must = r.packs.filter((p) => !p.optional), nice = r.packs.filter((p) => p.optional), line = (p) => console.log(`  ${p.name}${p.drive_id ? `  (Drive id ${p.drive_id})` : ''}\n      for: ${p.for.join(', ')}`);
    console.log(must.length ? `Needed: ${must.length} file(s)` : 'Nothing is missing that the story cannot do without.'); must.forEach(line); if (nice.length) { console.log(`Better with (a built-in stand-in is used otherwise): ${nice.length} file(s)`); nice.forEach(line); }
    const no = r.missing.filter((w) => !w.optional); if (no.length) console.log(`In no pack: ${no.map((w) => `${w.kind} ${w.what}`).join(', ')}`);
    if (r.packs.length) console.log('Put the files in one folder, then: node scripts/packs.mjs import <folder>');
  }
} else if (cmd === 'music' && pos[0]) {
  const { tsImport } = await import('tsx/esm/api'), M = await tsImport('../src/engine/scenes/presets.ts', import.meta.url), { getMusic } = await import('./lib/getmusic.mjs'), { readStory } = await import('./lib/storyfile.mjs'), r = await getMusic(readStory(pos[0]), M, lib);
  if (r.got.length) console.log(`music: ${r.got.join(', ')} (Kevin MacLeod, CC BY 4.0)`); else if (!r.failed) console.log('music: there already'); if (r.failed) die(r.failed);
} else if (cmd === 'import' && pos[0]) {
  const { importZip } = await import('./lib/importZip.mjs'), src = path.resolve(pos[0]); if (!fs.existsSync(src)) die(`${pos[0]} is not there`);
  let films = []; try { films = importFilm(src); } catch (e) { die(e.message); } if (films.length) { if (!json) console.log(`film packs: ${films.map((f) => `${f.name} (${f.files} files)`).join(', ')}`); if (!(fs.statSync(src).isDirectory() && fs.readdirSync(src).some((f) => !/^film-.*\.zip$/i.test(f) && /\.(zip|json|glb|mp3|opus|ogg|wav|jpg|png|mp4)$/i.test(f)))) { if (json) console.log(JSON.stringify({ added: 0, films })); process.exit(0); } }
 
  const had = new Set(lib.items.filter((i) => fs.existsSync(lib.filePath(i))).map((i) => i.id)), r = await importZip(lib, src, null, { allowSa: argv.includes('--allow-sa') }), fresh = r.added.filter((i) => !had.has(i.id)), n = {};
  for (const i of r.added) n[tagsOf(i).includes('music') ? 'music' : tagsOf(i).includes('sfx') ? 'sounds' : { model3d: '3D models', image: 'pictures', video: 'videos', hdri: 'skies' }[i.type] ?? i.type] = (n[tagsOf(i).includes('music') ? 'music' : tagsOf(i).includes('sfx') ? 'sounds' : { model3d: '3D models', image: 'pictures', video: 'videos', hdri: 'skies' }[i.type] ?? i.type] ?? 0) + 1;
  const models = fresh.filter((i) => i.type === 'model3d'); let unsure = [];
  if (models.length) try { const { checkModels } = await import('./lib/modelcheck.mjs'); unsure = (await checkModels(lib, models)).filter((x) => x.error || x.pose.sure < 0.3).map((x) => x.name); } catch (e) { unsure = [`directions not checked: ${String(e.message).split('\n')[0]}`]; }
  const why = {}; for (const s of r.skipped) { const [f, w] = s.split(/: (.*)/s); (why[w ?? s] ??= []).push(f); }
  if (json) console.log(JSON.stringify({ added: r.added.length, fresh: fresh.length, kinds: n, skipped: r.skipped, unsure }));
  else { console.log(`${r.added.length} files in the library (${fresh.length} new): ${Object.entries(n).map(([k, v]) => `${v} ${k}`).join(', ') || 'nothing'}`); for (const [w, f] of Object.entries(why)) console.log(`  skipped ${f.length}: ${w} (${f.slice(0, 3).join(', ')}${f.length > 3 ? ' ...' : ''})`); if (unsure.length) console.log(`  look at the direction of: ${unsure.slice(0, 8).join(', ')} (node scripts/model-check.mjs <name>)`); }
  if (!r.added.length) process.exit(1);
} else if (cmd === 'export' && pos[0]) {
  const [out, ...ids] = pos, items = lib.items.filter((i) => (!ids.length || ids.includes(i.id)) && (!val('--type') || i.type === val('--type')) && (!val('--tag') || tagsOf(i).includes(val('--tag'))) && !i.starter && !String(i.id).startsWith('sfx-synth-') && i.risk !== 'blocked'), gone = ids.filter((x) => !lib.get(x));
  if (gone.length) die(`not in the library: ${gone.join(', ')}`); if (!items.length) die('nothing to export');
  const r = exportPacks(lib, items, out, { name: val('--name') ?? 'pack' }); if (json) console.log(JSON.stringify(r)); else { r.forEach((p) => console.log(`${path.relative(process.cwd(), p.file)}  ${mb(p.bytes)}  ${p.items} files${p.bytes > 6.6e6 ? '  (one file alone is larger than 6.6 MB)' : ''}`)); }
} else if (cmd === 'film' && pos[0]) {
  let r; try { r = exportFilm(path.resolve(pos[0]), { tiles: !argv.includes('--no-tiles') }); } catch (e) { die(e.message); } r.forEach((p) => console.log(`${path.basename(p.file)}  ${mb(p.bytes)}  ${p.items} files`));
} else if (cmd === 'update' && pos[0]) {
  const m = readManifest(JSON.parse(fs.readFileSync(pos[0], 'utf8')));   // packs the manifest does not describe: read from the zips in the second folder
  for (const f of m.files) if (/\.zip$/i.test(f.name) && !f.contents && pos[1] && fs.existsSync(path.join(pos[1], f.name))) { const c = spawnSync('python3', ['-I', '-m', 'zipfile', '-l', path.join(pos[1], f.name)], { encoding: 'utf8' }).stdout.split('\n').slice(1).map((l) => l.replace(/\s+\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\s+\d+\s*$/, '').trim()).filter((x) => x && !x.endsWith('/')); f.contents = [...new Set(/^sfx/i.test(f.name) ? c.map((x) => x.split('/')[0]) : c)]; }
  if (fs.existsSync(LIST)) m.files.push(...JSON.parse(fs.readFileSync(LIST, 'utf8')).files.filter((f) => f.folder === 'film' && !m.files.some((x) => x.name === f.name)));   // the scene packs are not in the manifest
  fs.writeFileSync(LIST, `{ "updated": ${JSON.stringify(m.updated)}, "files": [\n${m.files.map((f) => JSON.stringify(f)).join(',\n')}\n] }\n`); console.log(`library/packs.json: ${m.files.length} files`);
} else die(fs.readFileSync(fileURLToPath(import.meta.url), 'utf8').split('\n').slice(1, 7).map((l) => l.slice(3)).join('\n'));
