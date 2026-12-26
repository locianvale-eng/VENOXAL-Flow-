// Who made a sound? Kevin MacLeod's music is known by its title and length, Freesound effects by the number at the start of the file name.
// Used by the import (what is music?) and by "library.mjs repair-licenses" (entries that an old import gave a wrong licence).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { classifyLicense, tagsOf } from './library.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const key = (t) => String(t).normalize('NFKD').toLowerCase().replace(/\.[a-z0-9]{2,5}$/, '').replace(/[^a-z0-9]+/g, '');
export const LIST_URL = 'https://incompetech.com/music/royalty-free/pieces.json';
export const macleodCredit = (title) => `"${title}" Kevin MacLeod (incompetech.com) Licensed under Creative Commons: By Attribution 4.0 License http://creativecommons.org/licenses/by/4.0/`;
/** where pack files that carry no mood belong; first word that fits wins */
const FEEL = [[/suspense|unnerving|eerie/i, 'suspense'], [/epic|intense/i, 'epic'], [/action|aggressive|driving/i, 'driving'], [/mysterious|mystical/i, 'mysterious'], [/dark|somber/i, 'dark-somber'], [/humorous|bouncy/i, 'humorous'], [/uplifting|bright/i, 'uplifting'], [/calm|relaxed/i, 'calm']];

let saved = null;
export function savedPieces() { return (saved ??= tablesOf(JSON.parse(fs.readFileSync(path.join(root, 'library/incompetech.json'), 'utf8')).pieces)); }
function tablesOf(pieces) { const m = new Map(); for (const [title, [seconds, feel, instruments = '', kind = '']] of Object.entries(pieces)) m.set(key(title), { title, seconds, feel, instruments, kind }); return m; }
/** the live list (new pieces), else the saved one */
export async function livePieces(f = fetch) {
  try {
    const r = await f(LIST_URL, { signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(String(r.status));
    const o = {}; for (const p of await r.json()) { const [h, m, s] = String(p.length ?? '0:0:0').split(':').map(Number); o[p.title.trim()] = [h * 3600 + m * 60 + s, p.feel ?? '']; } return tablesOf(o);
  } catch { return savedPieces(); }
}
/** the Incompetech piece with this title. A length far from the piece's own means: something else with the same name. */
export function pieceFor(names, duration, pieces = savedPieces()) {
  for (const n of [].concat(names)) { const p = n && pieces.get(key(n)); if (p && (!duration || !p.seconds || Math.abs(duration - p.seconds) <= Math.max(4, p.seconds * 0.04))) return p; }
  return null;
}
/** mood folder of a piece in the owner's packs (library/packs.json), else from the words of its description */
export function moodOf(piece, packs) {
  for (const f of packs?.files ?? []) for (const c of f.contents ?? []) if (/^[^/]+\/[^/]+$/.test(c) && /^music/i.test(f.name) && key(path.basename(c)) === key(piece.title)) return c.split('/')[0].toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return FEEL.find(([r]) => r.test(piece.feel ?? ''))?.[1] ?? 'cinematic';
}
/** Freesound number: "479595_R01_71_Seagull.ogg", also behind the "sfx-" that the import puts in front */
export const freesoundId = (name) => { const m = /^(?:[a-z]+-)*?(\d{3,7})(?=[_-])/i.exec(path.basename(String(name))); return m ? Number(m[1]) : null; };

/** {id: {name, user, license, url}} from licence lists on disk (files or folders) */
export function freesoundFromLists(paths) {
  const out = {}, read = (f) => { let d; try { d = JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return; } for (const [k, v] of Object.entries(d)) { if (!v || typeof v !== 'object') continue; const id = Number(v.id ?? freesoundId(k)); if (id && v.license && (v.user ?? v.author) && /freesound/i.test(v.url ?? 'freesound')) out[id] = { name: v.name, user: v.user ?? v.author, license: v.license, url: v.url }; } };
  for (const p of paths) if (fs.existsSync(p)) (fs.statSync(p).isDirectory() ? fs.readdirSync(p).filter((f) => /(licen[cs]es?|credits)[^/]*\.json$/i.test(f)).map((f) => path.join(p, f)) : [p]).forEach(read);
  return out;
}
/** the same from freesound.org, 100 numbers per question */
export async function freesoundFromApi(ids, token, f = fetch) {
  const out = {}; if (!token) return out;
  for (let i = 0; i < ids.length; i += 100) {
    const u = new URL('https://freesound.org/apiv2/search/text/'); for (const [k, v] of Object.entries({ query: '', filter: `id:(${ids.slice(i, i + 100).join(' OR ')})`, fields: 'id,name,username,license,url', page_size: '100' })) u.searchParams.set(k, v);
    const r = await f(u, { headers: { Authorization: `Token ${token}` }, signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`freesound.org answered ${r.status}`);
    for (const s of (await r.json()).results ?? []) out[s.id] = { name: s.name, user: s.username, license: s.license, url: s.url ?? `https://freesound.org/s/${s.id}/` };
  }
  return out;
}

const words = (t) => String(t).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2 || /^\d+$/.test(w));
/**
 * Corrects sounds that came out of a zip. Proven by title + length or by number: right author and licence. Not proven, and the
 * author on record is one who makes 3D models (the old import gave every leftover file the last folder line): licence "unknown".
 * Returns [{ id, now, was }] and changes `lib.items` (not saved when dry).
 */
export function repairItems(lib, { pieces = savedPieces(), sounds = {}, packs } = {}) {
  const makers3d = new Set(lib.items.filter((i) => i.type === 'model3d' && i.creator).map((i) => `${i.creator}|${i.source_url ?? ''}`)), done = [];
  for (const i of lib.items) {
    if (i.type !== 'audio' || !/^import-zip:/.test(i.source ?? '')) continue;
    const was = `${i.creator ?? '?'}, ${i.license}`, tags = new Set(tagsOf(i)), piece = pieceFor([i.title, path.basename(i.file).replace(/^(sfx|music)-/, '')], i.duration, pieces), snd = sounds[freesoundId(i.title) ?? freesoundId(i.file)];
    const put = (o) => { for (const [k, v] of Object.entries(o)) if (v === undefined) delete i[k]; else i[k] = v; Object.assign(i, classifyLicense(i.license)); }, before = JSON.stringify(i);
    const same = snd && words(snd.name).some((w) => words(`${i.title} ${path.basename(i.file)}`).includes(w));   // "200_bpm_loop" is not Freesound sound 200
    if (piece) {
      const mood = moodOf(piece, packs), role = [...tags].filter((t) => !['sfx', 'ambience', 'music'].includes(t));
      put({ title: piece.title, creator: 'Kevin MacLeod', license: 'CC BY 4.0', source_url: 'https://incompetech.com/music/royalty-free/music.html', attribution: /macleod/i.test(i.attribution ?? '') ? i.attribution : macleodCredit(piece.title), tags: [...new Set(['music', ...(role.length ? role : [mood])])] });
    } else if (snd && same) {
      const lic = classifyLicense(snd.license); if (i.creator !== snd.user || i.risk !== lic.risk) put({ title: snd.name ?? i.title, creator: snd.user, license: snd.license, source_url: snd.url, attribution: lic.attribution_required ? `"${snd.name}" by ${snd.user} (${snd.license}) ${snd.url}` : undefined });
    } else if (/^quaternius$/i.test(i.creator ?? '') || makers3d.has(`${i.creator}|${i.source_url ?? ''}`)) put({ creator: undefined, license: 'unknown', source_url: undefined, attribution: undefined });
    if (JSON.stringify(i) !== before) done.push({ id: i.id, was, now: i.license === 'unknown' ? 'unknown' : `${i.creator}, ${i.license}`, kind: piece ? 'music' : snd && same ? 'freesound' : 'unknown' });
  }
  return done;
}
