#!/usr/bin/env node
// One search and one import for everything in the connected repositories: 3D models, people, cities, sounds, music, stories.
//   npm run get -- "helicopter"               at most 8 results on one picture (realistic first), one line each: licence, size, "can move" or "statue", mood, BPM, credit
//   npm run get -- "helicopter" --pick 2      brings number 2 into the library: licence checked, turned, real size, under 5 MB, source and author saved
//   npm run get -- "siren sound"              a word for the kind at the end: sound, music, story, model, person, city (or --type sound)
//   npm run get -- "new york skyline"         nothing fits all the words: similar words and fewer words are tried by itself. Files come from GitHub, models of free-3d-models from mint.gg; --everywhere adds Poly Haven
//   --length 13 (metres) and --front -z put a model right by hand, --whole keeps its rotor, propeller and wheels still.   In a story:  "model": "find:civilian helicopter"
import './lib/brief.mjs';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { toLook } from './lib/brief.mjs';
import { findChromium } from './lib/chromium.mjs';
import { citySketch } from './lib/citysketch.mjs';
import { KINDS, choose, comesFrom, credit, describe, findAll, licenceName, wordsIn } from './lib/find.mjs';
import { MAX_LOAD, getOne } from './lib/getone.mjs';
import { Library, licenseSlug } from './lib/library.mjs';
import { listen } from './lib/listen.mjs';
import { metres } from './lib/realsize.mjs';
import { ROOT } from './lib/repos.mjs';

/** results on one sheet: with the lines around them the answer stays at ten lines */
const MOST = 8, OTHER_SITES = ['polyhaven'];
const args = process.argv.slice(2), flags = {}, pos = [], VALUE = ['pick', 'type', 'length', 'front', 'out'];
for (let i = 0; i < args.length; i++) { const k = args[i].startsWith('--') && args[i].slice(2); if (!k) pos.push(args[i]); else flags[k] = VALUE.includes(k) ? args[++i] : true; }
const die = (m) => { console.error(m); process.exit(1); }, query = pos.join(' ').trim();
if (!query) die('usage: npm run get -- "<words>" [--pick 2] [--type city|model|person|sound|music|story] [--length 13] [--front -z]');
if (flags.type && !KINDS.includes(flags.type)) die(`--type is one of ${KINDS.join(', ')}`);
if (flags.length !== undefined && !(Number(flags.length) > 0)) die('--length is the longest side in metres, such as 13');
if (flags.front !== undefined && !/^[+-][xyz]$/.test(flags.front)) die('--front is one of +x, -x, +z, -z');

const lib = new Library(path.join(ROOT, 'library')), keep = path.join(lib.root, 'media/find'), name = [query, flags.type].filter(Boolean).join(' ').toLowerCase().replace(/[^a-z0-9]+/g, '-'), list = path.join(keep, `${name}.json`), sheet = flags.out ? path.resolve(flags.out) : path.join(keep, `${name}.jpg`);
fs.mkdirSync(keep, { recursive: true });
// the numbers of --pick are those of the picture that was shown, also when something new came into the lists since
let shown = flags.pick && fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, 'utf8')) : null, missing = [], loose = '';
if (!shown) { const r = await findAll(query, { kind: flags.type, lib, without: flags.everywhere ? [] : OTHER_SITES }); missing = r.missing; loose = r.loose; shown = await choose(moodFirst(r.found), { limit: MOST }); await measured(shown); fs.writeFileSync(list, JSON.stringify(shown)); }
/** "tense music": tracks that are tense come before those that only have the word in their title */
function moodFirst(all) { const w = wordsIn(query), has = (e) => e.kind === 'music' && (e.moods ?? []).some((m) => w.includes(m)); for (const e of all) if (has(e)) e.moods = [...e.moods].sort((a, b) => w.includes(b) - w.includes(a)); return [...all].sort((a, b) => (a.kind === 'music' && b.kind === 'music' && a.tier >= 2 && b.tier >= 2 ? has(b) - has(a) : 0)); }
/** what only the file itself can say: size, sound curve, and of music the beat, the energy and the strongest part */
async function measured(all) {
  await Promise.all(all.map(async (e) => {
    if (e.kind === 'music' || e.kind === 'sound') { const h = await listen(e, keep); if (h) { e.heard = h; e.bytes ??= h.bytes; e.seconds ??= h.seconds; } }
    else if (e.kind === 'city') { const c = citySketch(e, keep); if (c) Object.assign(e, { houses: c.houses, bytes: c.bytes }); }
    else if (!e.bytes && e.url) try { e.bytes = Number((await fetch(e.url, { method: 'HEAD', headers: { 'accept-encoding': 'identity' }, signal: AbortSignal.timeout(15000) })).headers.get('content-length')) || undefined; } catch { /* stays unsaid */ }
  }));
}
for (const m of missing) console.log(`not searched: ${m}`);
if (missing.length) console.log('the repositories are fetched with: npm run repos');
if (!shown.length) die(`nothing free fits "${query}". Use one or two plain words, such as "ship" or "fire truck"`);

if (flags.pick) {
  let bad = 0;
  for (const n of String(flags.pick).split(',').map(Number)) {
    const e = shown[n - 1]; if (!e) { bad++; console.error(`there is no number ${n}, only 1 to ${shown.length}`); continue; }
    if (e.kind === 'person') { console.log(`${n}. ${e.title}: nothing to fetch, can move (walk, run, talk, wave, fall ...). In a story: "model": "${e.title}"${e.does ? `, "action": "${e.does}"` : ''}`); continue; }
    if (e.kind === 'city') { console.log(`${n}. ${e.title}: nothing to fetch. In a story: {"use": "shot.city", "place": "${e.title}"}, on the map: {"use": "map.place", "place": "${e.title}"}\n   credit (is written by itself): ${credit(e)}`); continue; }
    if (e.kind === 'story') { console.log(`${n}. ${e.title}\n   ${e.hook}\n   ${e.local ? `its story.json: npm run director -- scaffold ${e.key.slice(6)} --out <folder>/story.json` : 'only the idea, no story yet'}`); continue; }
    try {
      const it = await getOne(lib, e, { fix: { lengthM: flags.length && Number(flags.length), front: flags.front, whole: flags.whole }, say: (t) => console.log(`   ${t}`) }), kb = fs.statSync(lib.filePath(it)).size;
      console.log(`${n}. ${it.title} is in the library: ${it.id}\n   ${licenceName(licenseSlug(it.license))}, ${it.creator}, ${it.source_url ?? ''}${licenseSlug(it.license) === 'by' ? `\n   credit for the description: ${it.attribution ?? credit(e)}` : ''}`);
      if (it.type === 'audio') { const h = e.kind === 'music' && (e.heard ?? await listen({ key: e.key, local: lib.filePath(it) }, keep)); if (h?.energy) { Object.assign(it, { ...(h.bpm ? { bpm: h.bpm } : {}), energy: h.energy, strongest: h.strongest }); if (!it.starter) lib.save(); } console.log(`   ${it.duration ?? e.seconds ?? '?'} s, ${Math.round(kb / 1000)} KB. In a story: ${e.kind === 'music' ? `"music": {"library": "${it.id}"}` : `"sfx": [{"sound": "${it.id}", "t": 0.5}]`}`); continue; }
      console.log(`   ${(kb / 1e6).toFixed(1)} MB${it.trianglesBefore ? `, ${it.trianglesBefore} triangles became ${it.triangles}` : ''}, ${it.sizeM ? `${it.sizeM.map(metres).join(' x ')} (wide, high, long)${it.sizeSure ? '' : ', a guess: set it with --length'}` : it.pose ? metres(it.pose.lengthM) : ''}. In a story: "model": "${it.id}"`);
      if (it.turns) console.log(`   turns by itself: ${it.turns.join(', ')} (--whole brings it as one piece)`); else if (it.whole) console.log(`   stays one piece, nothing turns: ${it.whole}`);
      if (it.sizeM) { const pose = it.pose, { checkModels } = await import('./lib/modelcheck.mjs'), [r] = await checkModels(lib, [it], { fix: { front: '+z', up: '+y', lengthM: pose.lengthM } }); it.pose = pose; lib.save(); if (r.error) { bad++; console.error(`   WARNING: it does not open: ${r.error}`); } else console.log(`   ${pose.sure < 0.5 ? 'the direction is a GUESS, look at' : 'picture with its front'}: ${path.relative(process.cwd(), r.picture)}`); }
    } catch (x) { bad++; console.error(`${n}. ${e.title}: ${x.message}`); }
  }
  process.exit(bad ? 1 : 0);
}

// ---- the picture sheet ----
const visual = shown.filter((e) => e.kind === 'model' || e.kind === 'person');
/** { src, tile } of each picture: the one of its page, else one that is drawn from the model itself (4 views, `tile` says which) */
async function pictures() {
  const at = (e, ext) => path.join(keep, `pic-${createHash('sha1').update(e.key).digest('hex').slice(0, 14)}${ext}`), out = new Map(), draw = [];
  await Promise.all(visual.map(async (e) => {
    const own = at(e, '.img'), drawn = at(e, '.png'); if (fs.existsSync(own)) { out.set(e, { file: own }); return; } if (fs.existsSync(drawn)) { out.set(e, { file: drawn, tile: true }); return; }
    try { const r = e.picture && await fetch(e.picture, { signal: AbortSignal.timeout(20000) }); if (r?.ok && /^image/.test(r.headers.get('content-type') ?? '')) { fs.writeFileSync(own, Buffer.from(await r.arrayBuffer())); out.set(e, { file: own }); return; } } catch { /* drawn instead */ }
    try { const glb = e.local ?? at(e, '.glb'); if (!e.local) { const r = await fetch(e.url, { signal: AbortSignal.timeout(60000) }); if (!r.ok || Number(r.headers.get('content-length')) > MAX_LOAD / 5) return; fs.writeFileSync(glb, Buffer.from(await r.arrayBuffer())); } draw.push({ e, file: glb, name: e.title }); } catch { /* a grey field */ }
  }));
  if (draw.length) try { const { checkModels } = await import('./lib/modelcheck.mjs'); for (const d of draw) { const [r] = await checkModels(lib, [{ file: d.file, name: d.name }], { out: at(d.e, '.png') }); if (!r.error) out.set(d.e, { file: r.picture, tile: true }); } } catch (x) { console.log(`some pictures are missing: ${x.message.split('\n')[0]}`); }
  return out;
}
const pics = await pictures(), esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;'), type = (b) => (b[0] === 0x89 ? 'png' : b[0] === 0xff ? 'jpeg' : 'webp'), num = (e) => shown.indexOf(e) + 1;
const W = 240, cols = Math.min(4, Math.max(shown.length, 2)), INK = { music: '#7fd1c7', sound: '#f0b36a' };
/** a sound as its curve, the strongest part of the music bright with its second */
const wave = (e) => { const c = e.heard?.curve ?? [], from = e.heard?.strongest === undefined ? -1 : Math.floor((e.heard.strongest / e.heard.seconds) * 60), to = from + Math.max(3, Math.round((15 / (e.heard?.seconds ?? 15)) * 60)); return `<svg width="${W}" height="${W}">${c.map((v, i) => `<rect x="${6 + i * 3.8}" y="${W / 2 - v * 80}" width="2.8" height="${Math.max(2, v * 160)}" rx="1.4" fill="${i >= from && i < to && from >= 0 ? '#ffd166' : INK[e.kind]}"/>`).join('')}${from >= 0 ? `<text x="${Math.min(W - 92, 6 + from * 3.8)}" y="${W - 14}" fill="#ffd166" font-size="14">strongest ${Math.floor(e.heard.strongest / 60)}:${String(Math.floor(e.heard.strongest % 60)).padStart(2, '0')}</text>` : ''}</svg>`; };
const inside = (e) => (e.kind === 'city' ? citySketch(e, keep)?.svg.replace('<svg ', `<svg viewBox="0 0 300 300" style="width:${W}px;height:${W}px" `) ?? '' : e.kind === 'story' ? `<em>${esc(e.hook ?? '')}</em>` : e.kind === 'music' || e.kind === 'sound' ? wave(e) : '');
const box = (e) => { const p = pics.get(e), b = p && fs.readFileSync(p.file), url = b && `data:image/${type(b)};base64,${b.toString('base64')}`, [x, y, wide] = e.kind === 'person' ? [45, 460, 330] : [482, 453, 310], k = W / wide; return `<figure><div class="p${visual.includes(e) ? '' : ' dark'}" style="${url ? `background-image:url(${url});${p.tile ? `background-size:${840 * k}px auto;background-position:${-x * k}px ${-y * k}px` : ''}` : ''}">${inside(e)}<b>${num(e)}</b></div><figcaption><strong>${visual.includes(e) ? '' : `${e.kind}: `}${esc(e.title)}</strong><br>${esc(describe(e))}</figcaption></figure>`; };
const html = `<meta charset="utf-8"><style>body{margin:0;padding:12px;background:#14181d;color:#dfe6ec;font:13px/1.35 "Noto Sans",sans-serif;width:${cols * (W + 12) - 12}px}main{display:grid;grid-template-columns:repeat(${cols},${W}px);gap:12px}figure{margin:0}.p{height:${W}px;border-radius:8px;background:#dfe6ec center/contain no-repeat;position:relative;overflow:hidden}.dark{background:#1f262e}em{display:block;padding:44px 14px 0;font-size:15px}b{position:absolute;left:8px;top:8px;background:#ffd166;color:#14181d;border-radius:6px;padding:1px 9px;font-size:18px}figcaption{padding:5px 2px}strong{color:#fff;font-size:14px}</style><main>${shown.map(box).join('')}</main>`;
if (loose) console.log(`nothing fits all the words, shown for: ${loose}`);
for (const e of shown) {      // one line each; a credit that is needed stands there as it has to be written
  const c = credit(e, true), from = comesFrom(e), name = e.title.length > 60 ? `${e.title.slice(0, 57)}...` : e.title, same = c.startsWith(`"${e.title}"`), info = `[${describe(e, same)}${from === 'github' ? '' : `, from ${from}`}]`;
  console.log(`${num(e)}. ${e.kind === 'model' ? '' : e.kind}${e.kind === 'model' ? '' : same ? ', ' : ': '}${same ? `credit: ${c}` : name} ${info}${c && !same ? ` credit: ${c}` : ''}`);
}
const b = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });
try { const p = await b.newPage({ viewport: { width: cols * (W + 12) + 12, height: 200 } }); await p.setContent(html); await p.screenshot({ path: sheet, fullPage: true, type: 'jpeg', quality: 85 }); } finally { await b.close(); }
toLook();
console.log(`picture: ${path.relative(process.cwd(), sheet)}   bring one: npm run get -- "${query}"${flags.type ? ` --type ${flags.type}` : ''} --pick 1`);
