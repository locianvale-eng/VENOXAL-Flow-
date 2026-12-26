// Music given as a file ("music": {"file": "The_Descent.mp3"}): is it a piece of the Incompetech list? Then its credit line is known.
// Anything else needs "credit" in the story, or the credits, qa and the upload text say that nobody knows whether it may be used.
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const listFile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../library/incompetech.json');
export const incompetechCredit = (title) => `Music: "${title}" by Kevin MacLeod (incompetech.com) — Licensed under Creative Commons: By Attribution 4.0 License — http://creativecommons.org/licenses/by/4.0/`;
const plain = (s) => String(s).normalize('NFKD').toLowerCase().replace(/['’`]/g, '').replace(/&/g, ' and ').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const MAKER = /\b(by )?kevin macleod\b|\bincompetech( com)?\b/g;
let titles = null;
const pieces = () => (titles ??= new Map(Object.entries(JSON.parse(fs.readFileSync(listFile, 'utf8')).pieces).map(([t, [seconds, feel = '', instruments = '', kind = '']]) => [plain(t), { title: t, seconds, feel, instruments, kind }])));
/** the piece a name stands for: "The_Descent.mp3", "Kevin MacLeod - The Descent (1).mp3", "03 The Descent" */
export function pieceNamed(name) {
  const p = plain(name), all = [p, p.replace(MAKER, ' ')].flatMap((x) => [x, x.replace(/ (\d|copy|final|loop|128k|192k|256k|320k|mp3)$/, ''), x.replace(/^\d{1,3} /, '')]).map(plain);
  for (const x of all) if (x && pieces().has(x)) return { ...pieces().get(x), named: p !== p.replace(MAKER, ' ') }; return null;
}
/** title, artist and length written in the file itself; {} when it cannot be read */
export function musicTags(file) {
  if (!fs.existsSync(file)) return {}; const r = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration:format_tags=title,artist', '-of', 'json', file], { encoding: 'utf8' });
  try { const f = JSON.parse(r.stdout).format, t = Object.fromEntries(Object.entries(f.tags ?? {}).map(([k, v]) => [k.toLowerCase(), v])); return { title: t.title, artist: t.artist, seconds: Number(f.duration) || undefined }; } catch { return {}; }
}
/** { line } for a known piece, { warning } for a file nobody knows. `tags` can be given (tests) */
export function creditOfFile(file, tags = musicTags(file)) {
  const name = path.basename(file), hit = pieceNamed(path.basename(file, path.extname(file))) ?? (tags.title ? pieceNamed(tags.title) : null), ask = `Write where it comes from into the story, "music": {"file": "...", "credit": "Title by Name, licence, link"}, or take a track from the library`;
  if (!hit) return { warning: `music "${name}": its licence is not known, and it is not a piece of the Incompetech list. ${ask}` };
  // other people use the same titles: the length or the name of the maker must fit as well
  const sure = hit.named || /macleod|incompetech/i.test(`${tags.artist ?? ''} ${tags.title ?? ''}`) || (tags.artist ? false : tags.seconds === undefined || Math.abs(tags.seconds - hit.seconds) <= 4);
  return sure ? { line: incompetechCredit(hit.title), title: hit.title } : { warning: `music "${name}": Incompetech has a piece called "${hit.title}", but ${tags.artist ? `this file is by ${tags.artist}` : `that one is ${hit.seconds} s long and this file ${Math.round(tags.seconds)} s`}, so its licence is not known. ${ask}` };
}
/** credit lines and warnings for all music of a job that does not come from the library */
export function musicFileCredits(job, lib) {
  const own = new Set(lib.items.map((i) => path.resolve(lib.filePath(i)))), out = { lines: [], warnings: [] }, seen = new Set();
  for (const a of [...(job.audio ?? []).filter((x) => x.role === 'music'), ...(job.project?.music?.file ? [job.project.music] : [])]) {
    if (a.id || !a.file || own.has(path.resolve(a.file)) || seen.has(`${a.file} ${a.credit}`)) continue; seen.add(`${a.file} ${a.credit}`);
    if (typeof a.credit === 'string' && a.credit.trim()) { out.lines.push(/^music:/i.test(a.credit.trim()) ? a.credit.trim() : `Music: ${a.credit.trim()}`); continue; }
    const c = creditOfFile(a.file); if (c.line) out.lines.push(c.line); else out.warnings.push(c.warning);
  }
  return out;
}
