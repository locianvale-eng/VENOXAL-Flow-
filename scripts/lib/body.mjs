// What a model file can do, read from its own list of parts (no Blender): has it arms and legs that turn, and moves of its own?
import fs from 'node:fs';
import path from 'node:path';

/** a model named by the path of its file ("/videos/x/ravi.glb"): that file is meant, whatever words stand in its name */
export const isModelFile = (w) => /\.(glb|gltf)$/i.test(String(w ?? '').trim());
/** the file behind such a path; stops when it is not there */
export function modelFile(w, root = '.') { const t = String(w).trim(), f = [path.resolve(t), path.resolve(root, t)].find((x) => fs.existsSync(x)); if (!f) throw new Error(`the model file ${t} is not there. Check the path; no other model is taken instead.`); return f; }

/** the part list of a .glb or .gltf, without its meshes and pictures */
function listOf(file) {
  if (/\.gltf$/i.test(file)) return JSON.parse(fs.readFileSync(file, 'utf8')); const fd = fs.openSync(file, 'r');
  try { const head = Buffer.alloc(20); fs.readSync(fd, head, 0, 20, 0); if (head.readUInt32LE(0) !== 0x46546c67) throw new Error(`${file} is not a GLB file`); const b = Buffer.alloc(head.readUInt32LE(12)); fs.readSync(fd, b, 0, b.length, 20); return JSON.parse(b.toString('utf8')); } finally { fs.closeSync(fd); }
}
/** upper arm and upper leg, left and right, by the names that scripts/blender/poses.py (find) knows */
const ARM = /upper_?arm|arm_?upper|(?<!fore)(?<!lower)arm(?=[ ._-]|$)/, LEG = /upper_?leg|up_?leg|thigh|leg_?upper/, SKIP = /fore_?arm|lower_?arm|arm_?lower|pole|\bik|target|twist|roll|finger|thumb|toe/;
function limbs(names) {
  const has = new Set(); for (const n of names) { const m = n.replace(/\.\d+$/, '').replace(/^(mixamorig\d*:?|bip\w*?[ _]|def-|armature_)/i, ''), s = /left|(^|[ ._-])l($|[ ._-])/i.test(m) ? 'L' : /right|(^|[ ._-])r($|[ ._-])/i.test(m) ? 'R' : '', b = m.replace(/left|right|(^|[ ._-])[lr]($|[ ._-])/gi, ' ').replace(/^[ ._-]+|[ ._-]+$/g, '').toLowerCase(); if (!s || SKIP.test(b)) continue; if (ARM.test(b)) has.add(`arm${s}`); else if (LEG.test(b)) has.add(`leg${s}`); }
  return ['armL', 'armR', 'legL', 'legR'].every((k) => has.has(k));
}
/** { person: arms and legs that our moves can turn, clips: names of the moves in the file, statue: nothing in it can move } */
export function bodyOf(file) {
  const j = listOf(file), nodes = j.nodes ?? [], bones = new Set((j.skins ?? []).flatMap((s) => s.joints)), names = (bones.size ? [...bones].map((i) => nodes[i]) : nodes).map((n) => String(n?.name ?? '')), person = limbs(names), clips = (j.animations ?? []).map((a) => String(a.name ?? ''));
  return { person, clips, statue: !person && (bones.size > 0 || !clips.length) };      // a skeleton without our names is set to rest by the 3D shots: it would stand stiff as well
}
