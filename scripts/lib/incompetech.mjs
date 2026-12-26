// Fetches music of Kevin MacLeod by its name (incompetech.com) and records who made it, the CC BY 4.0 licence and the credit line.
// Used by "library.mjs incompetech". Only that site is asked, and only pieces that its own list gives as CC BY 4.0 are taken.
import fs from 'node:fs';
import path from 'node:path';
import { audioDuration } from './importZip.mjs';
import { LIST_URL } from './licenseRepair.mjs';
import { incompetechCredit } from './musicCredit.mjs';
import { FILM, pieceMoods, traits } from './music.mjs';

const FILES = 'https://incompetech.com/music/royalty-free/mp3-royaltyfree/';
const key = (t) => String(t).normalize('NFKD').toLowerCase().replace(/\.mp3$/, '').replace(/[^a-z0-9]+/g, ''), slug = (t) => String(t).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const seconds = (l) => String(l ?? '0').split(':').reduce((s, x) => s * 60 + Number(x), 0);
/** the list of all pieces as the site gives it: [{ title, filename, length, instruments, genre, feel, license }] */
export async function allPieces(f = fetch) { const r = await f(LIST_URL, { signal: AbortSignal.timeout(30000) }); if (!r.ok) throw new Error(`incompetech.com answered ${r.status}`); return r.json(); }
export const idOf = (p) => `music-${slug(p.title)}`;
/** genre 10 is horror, 7 electronica; both are kept as a tag, so that no film mood takes them */
const kindOf = (p) => (String(p.genre) === '10' || /horror/i.test(p.description ?? '') ? 'horror' : String(p.genre) === '7' ? 'electronic' : '');
const moodsOf = (p) => pieceMoods({ feel: p.feel ?? '', instruments: p.instruments ?? '', kind: kindOf(p) });
/** one piece by its title; a message with the nearest titles when there is none */
export function findPiece(list, title) {
  const k = key(title), hit = list.find((p) => key(p.title) === k); if (hit) return hit;
  const words = String(title).toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 2), near = list.map((p) => ({ p, n: words.filter((w) => p.title.toLowerCase().includes(w)).length })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 5).map((x) => `"${x.p.title}"`);
  throw new Error(`Incompetech has no piece called "${title}".${near.length ? ` Near: ${near.join(', ')}` : ''}`);
}
/** pieces for a film mood that are not in the library yet: 1 to 7 minutes, real instruments, the fullest orchestra first */
export function piecesFor(list, mood, lib = { get: () => null }) {
  if (!FILM.includes(mood)) throw new Error(`--mood is one of: ${FILM.join(', ')}. Any other piece: give its title`);
  return list.filter((p) => moodsOf(p).includes(mood) && seconds(p.length) >= 60 && seconds(p.length) <= 420 && !lib.get(idOf(p))).map((p) => ({ p, n: traits({ tags: String(p.instruments).split(',') }).real })).sort((a, b) => b.n - a.n || a.p.title.localeCompare(b.p.title)).map((x) => x.p);
}
/** downloads one piece and adds it to the library; an earlier copy of the same piece is replaced */
export async function addPiece(lib, p, f = fetch) {
  if (!/creativecommons\.org\/licenses\/by\/4\.0/.test(p.license ?? '')) throw new Error(`"${p.title}": the list does not give CC BY 4.0 for it (${p.license ?? 'no licence'})`);
  const url = FILES + encodeURIComponent(path.basename(p.filename)), r = await f(url, { signal: AbortSignal.timeout(180000) }); if (!r.ok) throw new Error(`"${p.title}": incompetech.com answered ${r.status}`);
  const id = idOf(p), file = `media/audio/${id}.mp3`, full = path.join(lib.root, file), part = `${full}.part`; fs.mkdirSync(path.dirname(full), { recursive: true }); fs.writeFileSync(part, Buffer.from(await r.arrayBuffer()));
  const duration = audioDuration(part); if (!duration || Math.abs(duration - seconds(p.length)) > Math.max(5, seconds(p.length) * 0.05)) { fs.rmSync(part); throw new Error(`"${p.title}": what came is not the piece (${duration ? `${Math.round(duration)} s, expected ${seconds(p.length)} s` : 'no sound in it'})`); }
  fs.renameSync(part, full);
  const tags = [...new Set(['music', ...moodsOf(p), ...String(p.feel ?? '').split(','), ...String(p.instruments ?? '').split(','), kindOf(p)].map(slug).filter(Boolean))];
  return lib.add({ id, type: 'audio', title: p.title, file, license: 'CC BY 4.0', source: 'incompetech.com', source_url: url, creator: 'Kevin MacLeod', tags, duration, attribution: incompetechCredit(p.title) });
}
