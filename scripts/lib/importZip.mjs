// library.mjs import-zip: take a zip, or a folder of files and part zips, and record each file (GLB, FBX, OGG, WebP, ...) with its
// licence + credit. FBX/OBJ become GLB. Licences are read from --licenses, or from any *licenses.json / *credits.json / LICENSES.md
// next to the parts or inside them. Names match without the extension too (whoosh_0.wav is whoosh_0.ogg).
// licenses.json: {"file.glb": {"name": "...", "author": "...", "license": "CC-BY-4.0", "url": "https://...", "credit": "full credit line"}}
// Keys match the file name (or its path inside the zip, or its tail like "mood/file.opus"). Without --licenses, licenses.json /
// credits.json inside the zip are used. Folder names become tags (see folderTags). Files without an entry, or with NC/ND/unknown licences, are skipped.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { TYPES, classifyLicense } from './library.mjs';
import { CONVERT_EXT, toGlb } from './convert.mjs';

const TYPE_BY_EXT = { '.fbx': 'model3d', '.obj': 'model3d', '.stl': 'model3d', '.ply': 'model3d', '.hdr': 'hdri', '.exr': 'hdri', '.aac': 'audio', '.glb': 'model3d', '.gltf': 'model3d', '.ogg': 'audio', '.opus': 'audio', '.mp3': 'audio', '.wav': 'audio', '.m4a': 'audio', '.flac': 'audio',
  '.webp': 'image', '.png': 'image', '.jpg': 'image', '.jpeg': 'image', '.mp4': 'video', '.webm': 'video', '.mov': 'video' };

function unzip(zip, dir) {
  const tries = [['unzip', ['-q', '-o', zip, '-d', dir]], ['tar', ['-xf', zip, '-C', dir]],
    ['python3', ['-I', '-c', 'import sys,zipfile; zipfile.ZipFile(sys.argv[1]).extractall(sys.argv[2])', zip, dir]]];
  for (const [cmd, args] of tries) if (spawnSync(cmd, args, { stdio: 'ignore' }).status === 0) return;
  throw new Error('could not unpack the zip (needs unzip, bsdtar or python3)');
}
// C3: folder names become tags. Sound-effect words -> ['sfx', word]; anything else on an audio file -> ['music', mood]
// (an audio file <= 6 s outside a known folder counts as sfx). A top folder literally named sfx/music only sets the role.
export const SFX_WORDS = new Set(['sfx', 'whoosh', 'whooshes', 'swoosh', 'swooshes', 'pop', 'pops', 'click', 'clicks', 'tick', 'ticks', 'hit', 'hits', 'impact', 'impacts', 'riser', 'risers',
  'ding', 'dings', 'splash', 'splashes', 'boom', 'booms', 'thud', 'thuds', 'transition', 'transitions', 'ui', 'typing', 'keyboard', 'bell', 'bells', 'swipe', 'swipes', 'glitch', 'glitches', 'ambience', 'foley']);
const singular = (w) => ({ whooshes: 'whoosh', swooshes: 'swoosh', pops: 'pop', clicks: 'click', ticks: 'tick', hits: 'hit', impacts: 'impact', risers: 'riser', dings: 'ding', splashes: 'splash',
  booms: 'boom', thuds: 'thud', transitions: 'transition', bells: 'bell', swipes: 'swipe', glitches: 'glitch' })[w] ?? w;
export function audioDuration(f) {
  const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f], { encoding: 'utf8' });
  const d = Number(r.stdout); return Number.isFinite(d) && d > 0 ? +d.toFixed(2) : undefined;
}
export function folderTags(rel, type, dur, meta = {}) {
  const dirs = rel.split('/').slice(0, -1).map((d) => d.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '')).filter(Boolean);
  const tags = new Set((meta.tags ?? []).map(String));
  if (meta.mood) for (const m of [].concat(meta.mood)) tags.add(String(m).toLowerCase());
  if (type !== 'audio') { dirs.forEach((d) => tags.add(d)); return [...tags]; }
  // music only when the pack says so (a "music" folder or a mood); a long sound without that is a background sound
  const inMusic = dirs.some((d) => /(^|-)(music|songs?|bgm|soundtracks?)(-|$)/.test(d)) || meta.mood || (meta.tags ?? []).includes('music');
  const role = dirs.includes('sfx') || dirs.some((d) => SFX_WORDS.has(d)) ? 'sfx' : inMusic ? 'music' : 'sfx';
  if (role === 'sfx' && ((dur ?? 0) > 6 || dirs.includes('ambience')) ) tags.add('ambience');
  tags.add(role);
  for (const d of dirs) if (d !== 'sfx' && d !== 'music' && d !== 'audio' && d !== 'sounds') tags.add(role === 'sfx' ? singular(d) : d);
  return [...tags];
}
const walk = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(d, e.name)) : [path.join(d, e.name)]));
const slug = (s) => s.toLowerCase().replace(/\.[a-z0-9]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

const LIC_JSON = /(licen[cs]es?|credits)[^/]*\.json$/i, LIC_MD = /(licen[cs]es?|credits)[^/]*\.(md|txt)$/i;
const stem = (k) => k.replace(/\.[a-z0-9]{2,5}$/i, '');

/** LICENSES.md -> {file: {name, author, license, url, credit}}: a table with a file column, or lines that name a file and a licence. */
export function parseLicensesMd(md) {
  const out = {}, cell = (c) => c.trim().replace(/^`+|`+$/g, '').replace(/\*\*/g, ''); let head = null;
  const link = (c) => /\((https?:[^)\s]+)\)/.exec(c)?.[1] ?? /https?:[^\s|)>]+/.exec(c)?.[0], text = (c) => cell(c.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1'));
  for (const line of md.split(/\r?\n/)) {
    if (line.trim().startsWith('|')) {
      const c = line.trim().replace(/^\||\|$/g, '').split('|');
      if (c.every((x) => /^[\s:-]*$/.test(x))) continue;
      const names = c.map((x) => text(x).toLowerCase());
      if (names.some((x) => /^(files?( ?name)?|asset|path)$/.test(x)) && names.some((x) => /licen[cs]e/.test(x))) { head = names; continue; }
      if (!head) continue;
      const col = (re) => { const i = head.findIndex((h) => re.test(h)); return i < 0 ? undefined : c[i]; };
      const file = col(/^(files?( ?name)?|asset|path)$/), lic = col(/licen[cs]e/), url = col(/url|link|source/);
      if (file && lic) out[text(file)] = { name: text(col(/title|^name$/) ?? '') || undefined, author: text(col(/author|creator|artist|^by$/) ?? '') || undefined, license: text(lic), url: link(url ?? '') ?? link(file), credit: text(col(/credit|attribution/) ?? '') || undefined };
      continue;
    }
    head = null;
    // "- quaternius/* : Quaternius (quaternius.com), CC0 1.0": one line for a whole folder or name prefix
    const g = /^\s*(?:[-*+]\s+)?`?([\w .()-]+?)(?:\/|__|_|-)?\*`?\s*[:|=—–-]+\s*(.+)$/.exec(line), gl = g && (/creativecommons\.org\/(?:licenses|publicdomain)\/[\w./-]+/i.exec(g[2])?.[0] ?? /\bCC[ -]?(?:0|BY(?:-(?:NC|ND|SA))*)(?:[ -]\d\.\d)?/i.exec(g[2])?.[0] ?? /\bpublic domain\b/i.exec(g[2])?.[0]);
    if (g && gl) { const by = g[2].split(/[,(;|]/)[0].trim(), site = /\b((?:[a-z0-9-]+\.)+(?:com|org|net|io|gov|xyz))\b/i.exec(g[2])?.[1]; out[`${g[1].trim()}/*`] = { author: /^cc|licen|public/i.test(by) ? g[1].trim() : by, license: gl, url: site && !/creativecommons/i.test(site) ? `https://${site}` : undefined, credit: /cc[ -]?0|public ?domain/i.test(gl) ? undefined : g[2].trim() }; continue; }
    const f = /([\w./()-]+\.(?:glb|gltf|fbx|obj|ogg|opus|mp3|wav|m4a|aac|flac|webp|png|jpe?g|mp4|webm|hdr|exr))\b/i.exec(line);
    const lic = /creativecommons\.org\/(?:licenses|publicdomain)\/[\w./-]+/i.exec(line)?.[0] ?? /\bCC[ -]?(?:0|BY(?:-(?:NC|ND|SA))*)(?:[ -]\d\.\d)?\b/i.exec(line)?.[0] ?? /\bpublic domain\b/i.exec(line)?.[0];
    if (f && lic) { const by = /\bby\s+([^(\[,;|—–]+)/i.exec(line.replace(/CC[ -]BY/gi, ''))?.[1]?.trim(); out[f[1]] = { name: /"([^"]+)"/.exec(line)?.[1], author: by, license: lic, url: /https?:(?!\/\/creativecommons)[^\s)>]+/.exec(line)?.[0], credit: by ? text(line.replace(/^[\s*-]+/, '').replace(f[1], '').replace(/^[\s:`—–-]+/, '')) : undefined }; }
  }
  return out;
}
/** licences JSON: an object keyed by file name, or a list / {items|files|assets:[...]} whose entries carry "file". */
function licenseEntries(d) {
  const list = Array.isArray(d) ? d : [d.items, d.files, d.assets].find(Array.isArray);
  return list ? Object.fromEntries(list.filter((x) => x.file ?? x.filename ?? x.path).map((x) => [x.file ?? x.filename ?? x.path, x])) : d;
}

/** pack.part02of05.zip without a licence list: the list lies beside it (pack_licenses.json) or in one of the other parts */
function siblingLists(zip, tmp) {
  const base = path.basename(zip).replace(/([._-]?part\d+(of\d+)?)?\.zip$/i, ''), dir = path.dirname(zip), out = [], mine = fs.readdirSync(dir).filter((f) => f.startsWith(base) && f !== path.basename(zip));
  for (const f of mine.filter((x) => LIC_JSON.test(x))) out.push({ f: path.join(dir, f), rel: f });
  if (!out.length && /part\d+/i.test(path.basename(zip))) for (const [i, f] of mine.filter((x) => /part\d+(of\d+)?\.zip$/i.test(x)).sort().entries()) {
    const d = path.join(tmp, `sibling${i}`); fs.mkdirSync(d); unzip(path.join(dir, f), d);
    out.push(...walk(d).filter((x) => LIC_JSON.test(x)).map((x) => ({ f: x, rel: path.basename(x) }))); if (out.length) break;
    fs.rmSync(d, { recursive: true });
  }
  return out;
}

/** input: a zip, or a folder (its files, its part zips, its licence lists). licenses: optional extra object. */
export async function importZip(lib, input, licenses, { prefix, allowSa = false } = {}) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vz-'));
  const added = [], skipped = [], label = path.basename(input);
  try {
    const roots = [];   // folders to read
    if (fs.statSync(input).isDirectory()) {
      roots.push(path.resolve(input));
      walk(path.resolve(input)).filter((f) => /\.zip$/i.test(f)).sort().forEach((z, i) => { const d = path.join(tmp, String(i)); fs.mkdirSync(d); unzip(z, d); roots.push(d); });
    } else { const d = path.join(tmp, '0'); fs.mkdirSync(d); unzip(path.resolve(input), d); roots.push(d); }
    const files = roots.flatMap((r) => walk(r).map((f) => ({ f, rel: path.relative(r, f).replace(/\\/g, '/') }))).filter((x) => !/\.zip$/i.test(x.f));
    const lists = files.filter((x) => LIC_JSON.test(x.f)), mds = files.filter((x) => LIC_MD.test(x.f));
    if (!licenses && !lists.length && !mds.length && !fs.statSync(input).isDirectory()) lists.push(...siblingLists(path.resolve(input), tmp));
    if (!licenses && !lists.length && !mds.length) throw new Error('no --licenses file given, and no *licenses.json, credits.json or LICENSES.md in it, beside it or in its other parts');
    // later ones win: LICENSES.md < JSON in the pack < the file given by hand
    const all = Object.assign({}, ...mds.map((x) => parseLicensesMd(fs.readFileSync(x.f, 'utf8'))), ...lists.map((x) => licenseEntries(JSON.parse(fs.readFileSync(x.f, 'utf8')))), licenseEntries(licenses ?? {}));
    const byName = new Map(), byStem = new Map(), folders = [];
    for (const [k0, v] of Object.entries(all)) {
      if (!v || typeof v !== 'object') continue;
      const k = k0.replace(/\\/g, '/').toLowerCase().replace(/^\.\//, ''), meta = { ...v, name: v.name ?? v.title, author: v.author ?? v.artist ?? v.creator, url: v.url ?? v.source_url ?? v.source, license: v.license ?? v.licence, credit: v.credit ?? v.attribution };
      if (k.endsWith('/*')) { folders.push({ name: k.slice(0, -2), meta, used: false }); continue; }
      byName.set(k, meta);
      byStem.set(stem(k), byStem.has(stem(k)) && byStem.get(stem(k))?.license !== meta.license ? null : meta);   // null: two different licences, so do not guess
    }
    const find = (m, rel, base) => m.get(rel) ?? m.get(base) ?? [...m].find(([k, v]) => v && rel.endsWith('/' + k))?.[1] ?? [...m].find(([k, v]) => v && k.endsWith('/' + base))?.[1];
    // folder lines: by folder name or name prefix ("polyhaven__axe.glb"); files without either belong to the one line that fits no other file
    const inFolder = (rel) => folders.find((g) => rel.split('/').slice(0, -1).includes(g.name) || new RegExp(`^${g.name.replace(/[^\w]+/g, '[^a-z0-9]*')}(__|[_-])`).test(path.basename(rel)));
    for (const x of files) { const g = inFolder(x.rel.toLowerCase()); if (g) g.used = true; }
    const free = folders.filter((g) => !g.used), rest = free.length === 1 ? free[0].meta : null;
    for (const { f, rel } of files) {
      const base = path.basename(f), ext = path.extname(f).toLowerCase();
      if (base.startsWith('.') || rel.startsWith('__MACOSX/') || LIC_JSON.test(base) || LIC_MD.test(base) || ['.mtl', '.bin', '.md', '.txt'].includes(ext)) continue;
      const type = TYPE_BY_EXT[ext]; if (!type || !TYPES.includes(type)) { skipped.push(`${rel}: unsupported type`); continue; }
      const relKey = rel.toLowerCase(), meta = find(byName, relKey, base.toLowerCase()) ?? find(byStem, stem(relKey), stem(base.toLowerCase())) ?? inFolder(relKey)?.meta ?? rest;
      if (!meta?.license) { skipped.push(`${rel}: no licence entry found for it`); continue; }
      const lic = classifyLicense(meta.license);
      if (lic.risk === 'blocked') { skipped.push(`${rel}: licence "${meta.license}" is NC/ND/unknown`); continue; }
      if (lic.risk === 'share-alike' && !allowSa) { skipped.push(`${rel}: share-alike licence (use --allow-sa)`); continue; }
      if (lic.attribution_required && !meta.credit && !meta.author) { skipped.push(`${rel}: ${meta.license} needs "credit" or "author"`); continue; }
      const dur = type === 'audio' || type === 'video' ? audioDuration(f) : undefined;
      const tags = folderTags(rel, type, dur, meta);
      const id = (prefix ? slug(prefix) + '-' : '') + (tags.includes('sfx') || tags.includes('music') ? `${tags.includes('sfx') ? 'sfx' : 'music'}-` : '') + slug(base);
      const convert = CONVERT_EXT.includes(ext), dest = `media/${type}/${id}${convert ? '.glb' : ext}`;
      fs.mkdirSync(path.dirname(path.join(lib.root, dest)), { recursive: true });
      if (convert) { try { await toGlb(f, path.join(lib.root, dest)); } catch (e) { skipped.push(e.message); continue; } }
      else fs.copyFileSync(f, path.join(lib.root, dest));
      added.push(lib.add({ id, type, title: meta.name || base, file: dest, license: meta.license, source: `import-zip:${label}`,
        source_url: meta.url, creator: meta.author, tags, duration: dur, ...(convert ? { converted_from: ext.slice(1) } : {}),
        attribution: meta.credit || (/incompetech|kevin macleod/i.test(`${meta.author ?? ''} ${meta.url ?? ''}`) ? `Music: "${meta.name || base}" by Kevin MacLeod (incompetech.com) — Licensed under Creative Commons: By Attribution 4.0 License — http://creativecommons.org/licenses/by/4.0/` : undefined) || (lic.attribution_required ? `"${meta.name || base}" by ${meta.author} (${meta.license})${meta.url ? ' ' + meta.url : ''}` : undefined) }));
    }
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
  return { added, skipped };
}
