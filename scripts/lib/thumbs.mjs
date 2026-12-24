// C2: contact sheet of GLB models (library.mjs thumbs): Blender renders one tile each, ffmpeg tiles them with the id written under each.
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync, execFileSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
import { blenderPython } from '../blender.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export function renderThumbs(items, out, { size = 256, cols = 5 } = {}) {
  const py = blenderPython(); if (!py) throw new Error('Blender python (bpy) not found: see doctor');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'thumbs-')), its = items.map((it, i) => ({ ...it, out: path.join(dir, `t${String(i).padStart(3, '0')}.png`) }));
  const jf = path.join(dir, 'job.json'); fs.writeFileSync(jf, JSON.stringify({ items: its, size }));
  spawnSync(py, [path.join(root, 'scripts/blender/thumbs.py'), jf], { stdio: ['ignore', 'inherit', 'inherit'] });
  const ok = its.filter((x) => fs.existsSync(x.out));
  for (const [i, x] of ok.entries()) execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', x.out, '-vf', `pad=iw:ih+26:0:0:white,drawtext=text='${x.id.slice(0, 34).replace(/[':]/g, '')}':x=6:y=h-21:fontsize=14:fontcolor=black`, path.join(dir, `l${String(i).padStart(3, '0')}.png`)]);
  const c = Math.min(cols, ok.length), rows = Math.ceil(ok.length / c);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(dir, 'l%03d.png'), '-vf', `tile=${c}x${rows}:padding=4:color=gray`, '-frames:v', '1', out]);
  fs.rmSync(dir, { recursive: true, force: true });
  return ok.length;
}
