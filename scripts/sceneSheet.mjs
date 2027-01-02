// One labelled picture of ready-made scenes, to choose from by eye.
//   node scripts/scenes.mjs sheet out.png [--only map,chart.bars] [--theme ggt] [--fresh]
// Every picture comes from the scene's own example in the catalogue and is kept in library/media/sheet until that example changes.
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { readyFilm } from './lib/film.mjs';
import { findChromium } from './lib/chromium.mjs';

const W = 230, H = 409, SECONDS = 4, BATCH = 10;
/** a stand-in for examples that name the owner's own photo */
const PHOTO = `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="1200"><defs><linearGradient id="s" x2="0" y2="1"><stop stop-color="#7fb4d6"/><stop offset="1" stop-color="#f3dcb0"/></linearGradient></defs><rect width="900" height="1200" fill="url(#s)"/><path d="M0 820 260 420 430 660 600 360 900 800V1200H0Z" fill="#5b6f80"/><path d="M0 930 300 760 620 900 900 780V1200H0Z" fill="#3d4c57"/></svg>`;

export async function sceneSheet(out, { SCENES, only = [], theme, fresh = false, version = '', thumbs }) {
  const root = path.resolve(import.meta.dirname, '..'), keep = path.join(root, 'library/media/sheet'), tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sheet-')); fs.mkdirSync(keep, { recursive: true });
  const names = Object.keys(SCENES).filter((k) => !only.length || only.some((o) => k === o || k.startsWith(`${o}.`)));
  if (!names.length) throw new Error(`--only ${only.join(',')}: no such scene. Groups: ${[...new Set(Object.keys(SCENES).map((k) => k.split('.')[0]))].join(', ')}`);
  const photo = path.join(tmp, 'photo.svg'); fs.writeFileSync(photo, PHOTO);
  const order = (k) => JSON.parse(JSON.stringify({ use: k, ...SCENES[k].example }).replaceAll('/path/photo.jpg', photo));
  const file = (k) => path.join(keep, `${createHash('sha1').update(JSON.stringify([k, SCENES[k].example, theme, version])).digest('hex').slice(0, 14)}.png`);
  const run = (script, args) => { const r = spawnSync(process.execPath, [path.join(root, 'scripts', script), ...args], { encoding: 'utf8', maxBuffer: 1 << 26 }); if (r.status !== 0) throw new Error((r.stderr || r.stdout).trim().split('\n').slice(-6).join('\n')); };
  const failed = {}, todo = names.filter((k) => fresh || !fs.existsSync(file(k))), cuts = todo.filter((k) => /^(cut\.|shot\.(?!cutout)|film\.)/.test(k)), flat = todo.filter((k) => !/^(cut\.|shot\.(?!cutout)|film\.)/.test(k));
  const shoot = (group) => {   // one job for several scenes: the app starts once
    const story = path.join(tmp, 'story.json'), job = path.join(tmp, 'job.json'), dir = path.join(tmp, 'frames');
    fs.writeFileSync(story, JSON.stringify({ title: 'sheet', music: false, transition: 'none', ...(theme ? { theme } : {}), scenes: group.map((k) => ({ ...order(k), duration: SECONDS, sfx: false })) }));
    run('story.mjs', [story, job, '--draft']);
    run('preview.mjs', [job, path.join(tmp, 'x.png'), '--at', group.map((_, i) => (i + 0.8) * SECONDS).join(','), '--scale', String(W / 1080), '--frames', dir]);
    group.forEach((k, i) => fs.copyFileSync(path.join(dir, `f${String(i).padStart(3, '0')}.png`), file(k)));
  };
  for (let i = 0; i < flat.length; i += BATCH) {
    const g = flat.slice(i, i + BATCH);
    try { shoot(g); } catch { for (const k of g) try { shoot([k]); } catch (e) { failed[k] = e.message; } }   // one bad scene does not cost the others
    console.log(`${Math.min(i + BATCH, flat.length)} of ${flat.length} flat scenes`);
  }
  if (cuts.length) {
    const { tsImport } = await import('tsx/esm/api'), { expandCut, expandFilm, expandShot } = await tsImport('../src/engine/scenes/presets.ts', import.meta.url);
    for (const k of cuts) { const spec = path.join(tmp, 'cut.json'); fs.writeFileSync(spec, JSON.stringify(await readyFilm((k.startsWith('film.') ? expandFilm : k.startsWith('shot.') ? expandShot : expandCut)(order(k), SECONDS).spec, tmp))); try { run('blender.mjs', [spec, file(k), '--keys', '1', '--seconds', String(SECONDS), '--res', '270x480', '--samples', '4']); console.log(`${k} (Blender)`); } catch (e) { failed[k] = e.message; } }
  }
  // small pictures for the Scenes screen of the app
  if (thumbs) { fs.mkdirSync(thumbs, { recursive: true }); for (const k of names) if (fs.existsSync(file(k))) spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', file(k), '-vf', 'scale=168:-2', '-c:v', 'libwebp', '-quality', '62', path.join(thumbs, `${k}.webp`)]); }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;'), uri = (k) => (fs.existsSync(file(k)) ? `data:image/png;base64,${fs.readFileSync(file(k)).toString('base64')}` : '');
  const cols = Math.min(10, Math.max(4, Math.ceil(Math.sqrt(names.length * 1.6))), names.length), groups = [...new Set(names.map((k) => k.split('.')[0]))];
  const html = `<style>body{margin:0;padding:18px;background:#14181d;color:#fff;font:600 17px sans-serif;width:${cols * (W + 12)}px}h2{margin:16px 0 8px;font-size:24px;color:#ffd166}div{display:grid;grid-template-columns:repeat(${cols},${W}px);gap:12px}figure{margin:0}img,p{width:${W}px;height:${H}px;object-fit:cover;border-radius:8px;display:block;background:#333;margin:0}figcaption{padding:5px 2px}</style>${groups.map((g) => `<h2>${g}</h2><div>${names.filter((k) => k.split('.')[0] === g).map((k) => `<figure>${uri(k) ? `<img src="${uri(k)}">` : `<p>${esc(failed[k] ?? 'no picture')}</p>`}<figcaption>${k}</figcaption></figure>`).join('')}</div>`).join('')}`;
  const b = await chromium.launch({ executablePath: findChromium(), args: ['--no-sandbox'] });
  try { const p = await b.newPage({ viewport: { width: cols * (W + 12) + 36, height: 600 } }); await p.setContent(html); await p.screenshot({ path: out, fullPage: true }); } finally { await b.close(); }
  fs.rmSync(tmp, { recursive: true, force: true });
  return { shown: names.length - Object.keys(failed).length, failed };
}
