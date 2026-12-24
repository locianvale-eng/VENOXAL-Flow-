// Finds the front, up side, size and ground of library models in the hidden browser and stores them as `pose` (see modelPose.ts).
import fs from 'node:fs';
import path from 'node:path';
import { openPage } from './renderer.mjs';

/** items: library items, or { file, name } for a loose file. Returns [{ name, pose, picture, clips } | { name, error }] */
export async function checkModels(lib, items, { fix = {}, out } = {}) {
  const files = items.map((i) => (i.id ? lib.filePath(i) : i.file)), res = []; if (!items.length) return res;
  const p = await openPage(files);
  try {
    for (const [n, it] of items.entries()) {
      const name = String(it.name ?? it.title ?? it.id).replace(/\.(fbx|obj|gltf|glb)$/i, '');   // the file may have become a .glb since
      try {
        const r = await p.page.evaluate((o) => window.venoxal.modelCheck(o), { url: `/__files/${n}${path.extname(files[n])}`, name: [name, ...(it.tags ?? [])].join(' '), ...(it.pose?.byHand ? it.pose : {}), ...fix });
        const picture = path.resolve(out && items.length === 1 ? out : it.id ? files[n].replace(/\.[^.]+$/, '') + '.check.png' : files[n] + '.check.png');
        fs.writeFileSync(picture, Buffer.from(r.png.split(',')[1], 'base64')); const pose = { ...r.pose, ...(fix.front || fix.up || it.pose?.byHand ? { byHand: true } : {}) };
        if (it.id) { it.pose = pose; if (r.clips.length) it.clips = r.clips; } res.push({ name, pose, picture, clips: r.clips });
      } catch (e) { res.push({ name, error: String(e.message).split('\n')[0].replace(/^page\.evaluate: (Error: )?/, '') }); }
    }
  } finally { await p.close(); }
  if (items.some((i) => i.id && i.pose)) lib.save(); return res;
}
