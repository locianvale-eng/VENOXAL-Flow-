#!/usr/bin/env node
// Upload pack for YouTube: title, description with credits, tags, pinned comment and a pre-publish checklist.
//   node scripts/pack.mjs job.json [--video out.mp4] [--out upload.txt]
// Editable template: story.json  "upload": { "title": "{title} | {places} #shorts", "intro": "text", "tags": [..], "pinned": "...", "hashtags": ["#geography"] }
//   {title} = project title, {places} = countries/places used in the maps.  Without --video the video-based checks are marked "not checked".
import './lib/keys.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Library } from './lib/library.mjs';
import { jobCredits, creditProblems } from './lib/credits.mjs';
import { textZoneProblems } from './lib/safezone.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2), flag = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; };
const [jobFile] = argv.filter((a, i) => !a.startsWith('--') && !(argv[i - 1] ?? '').startsWith('--'));
if (!jobFile) { console.error('usage: pack.mjs job.json [--video out.mp4] [--out upload.txt]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(jobFile, 'utf8')), lib = new Library(path.join(root, 'library')), up = job.upload ?? {};
const title0 = job.project?.title ?? 'Untitled';

// places used in the maps
const places = new Set();
for (const a of Object.values(job.assets ?? {})) if (a.kind === 'procedural-geo') {
  for (const c of a.spec?.countries ?? []) c.name && places.add(c.name);
  for (const p of a.spec?.pins ?? []) typeof p.label === 'string' && places.add(p.label);
}
for (const a of Object.values(job.assets ?? {})) if (a.kind === 'procedural-scene' && a.spec?.scene === 'map') for (const p of [...(a.spec.highlights ?? []).map((h) => h.place), ...(a.spec.pins ?? []).map((x) => x.at)]) typeof p === 'string' && places.add(p);
const placeList = [...places].slice(0, 4).join(', ');
const fill = (t) => t.replaceAll('{title}', title0).replaceAll('{places}', placeList || title0).replace(/\s+\|\s*$/, '').replace(/\s{2,}/g, ' ').trim();
let title = fill(up.title ?? '{title} #shorts');
const titleWarn = title.length > 100 ? ` (${title.length} chars - YouTube max 100, shortening)` : '';
if (title.length > 100) title = title.slice(0, 97).replace(/\s+\S*$/, '') + '...';

// credits + licence gate
const bad = creditProblems(job, lib), cr = jobCredits(job, lib);
const hashtags = up.hashtags ?? ['#shorts', '#geography', ...[...places].slice(0, 2).map((p) => '#' + p.replace(/\W+/g, ''))];
const desc = [up.intro ?? `${title0}.`, '', ...(cr.lines.length ? ['Credits:', ...cr.lines, ''] : []), hashtags.join(' ')].join('\n');
const tags = up.tags ?? [...new Set(['geography', 'shorts', 'explained', ...[...places].flatMap((p) => [p.toLowerCase()]), ...title0.toLowerCase().split(/\W+/).filter((w) => w.length > 3)])].slice(0, 15);
const pinned = up.pinned ?? `Which place should we cover next? Tell me in the comments 👇`;

// checklist
const items = [];
const mark = (ok, text, detail = '') => items.push(`${ok === true ? '[x]' : ok === false ? '[ ] ✖' : '[ ] ?'} ${text}${detail ? ' - ' + detail : ''}`);
mark(bad.length === 0, 'licences verified (no NC/ND/unknown assets)', bad.join('; '));
// captions inside the Shorts safe zone (from the job: every caption clip vs the UI zones)
const W = 1080, H = 1920, vertical = (job.project?.exportSettings?.aspectRatio ?? '9:16') === '9:16', capProblems = [];
if (vertical) for (const tr of job.project.tracks) if (tr.type === 'text' && tr.visible !== false) for (const c of tr.clips) {
  const st = c.textStyle; if (!st) continue;
  const p = textZoneProblems(st, W, H); if (p.length) capProblems.push(`"${st.content.slice(0, 18)}" @${c.startTime.toFixed(1)}s in ${p.join(', ')}`);
}
mark(vertical ? capProblems.length === 0 : true, 'captions in the Shorts safe zone', capProblems.slice(0, 3).join('; '));
const video = flag('video');
if (video && fs.existsSync(video)) {
  const ff = (a) => spawnSync('ffmpeg', ['-hide_banner', '-nostats', ...a], { encoding: 'utf8' }).stderr;
  const eb = ff(['-i', video, '-af', 'ebur128=peak=true', '-vn', '-f', 'null', '-']), sum = eb.slice(eb.lastIndexOf('Summary:'));
  const lufs = Number(/I:\s+(-?[\d.]+) LUFS/.exec(sum)?.[1]), tp = Number(/Peak:\s+(-?[\d.]+) dBFS/.exec(sum)?.[1]);
  mark(Number.isFinite(lufs) ? Math.abs(lufs + 14) <= 1.5 && tp <= -1 : false, 'loudness -14 LUFS, true peak < -1 dBFS', Number.isFinite(lufs) ? `${lufs} LUFS, ${tp} dBFS` : 'no audio');
  const black = [...ff(['-i', video, '-vf', 'blackdetect=d=0.4:pix_th=0.05', '-an', '-f', 'null', '-']).matchAll(/black_start:([\d.]+) black_end:([\d.]+)/g)];
  mark(black.length === 0, 'no black frames', black.map((m) => `${m[1]}-${m[2]}s`).join(', '));
} else { mark(null, 'loudness -14 LUFS, true peak < -1 dBFS', 'not checked: pass --video out.mp4'); mark(null, 'no black frames', 'not checked: pass --video out.mp4'); }
mark(title.length <= 100, `title length ${title.length}/100`, titleWarn);
mark(!!cr.lines.length || !bad.length, 'credit lines present in the description');

const text = [`TITLE\n${title}`, `\nDESCRIPTION\n${desc}`, `\nTAGS\n${tags.join(', ')}`, `\nPINNED COMMENT\n${pinned}`, `\nCHECKLIST\n${items.join('\n')}`, cr.notes.length ? `\nNOTES\n${cr.notes.map((n) => '- ' + n).join('\n')}` : ''].join('\n') + '\n';
const out = flag('out') ?? 'upload.txt';
fs.writeFileSync(out, text);
console.log(text + `wrote ${out}`);
process.exit(bad.length ? 1 : 0);
