// FBX / OBJ / STL / PLY -> GLB. Everything in the library is GLB, so Blender scenes and the app read the same file.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

export const CONVERT_EXT = ['.fbx', '.obj', '.stl', '.ply'];
const script = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../blender/convert_glb.py');
/** Converts `src` to `dst` (.glb). Throws an Error with the reason. */
export async function toGlb(src, dst) {
  const { blenderPython } = await import('../blender.mjs');
  let py; try { py = blenderPython(); } catch { /* reported below */ }
  if (!py) throw new Error(`${path.basename(src)}: ${path.extname(src).slice(1).toUpperCase()} files need Blender to be converted to GLB (python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy)`);
  fs.mkdirSync(path.dirname(dst), { recursive: true });
  const r = spawnSync(py, [script, src, dst], { encoding: 'utf8', timeout: 600000, maxBuffer: 1 << 26 });
  if (r.status !== 0 || !fs.existsSync(dst)) throw new Error(`${path.basename(src)} could not be converted to GLB: ${(r.stderr || r.stdout || String(r.error ?? '')).trim().split('\n').at(-1)}`);
  return dst;
}
