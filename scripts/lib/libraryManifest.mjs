// C2: the user's Google Drive "Venoxal Library" (venoxal_library_manifest_v2.json: ZIP parts with drive_id + contents).
// Claude downloads the parts it needs with the Drive connector into library/incoming/ (each part is a standalone ZIP);
// these helpers find which part holds an item and turn the part's licence data into importZip() entries.
import fs from 'node:fs'; import path from 'node:path';
export const TYPE_OF_FOLDER = { music: 'audio', sfx: 'audio', chars: 'model3d', props3d: 'model3d', anims: 'model3d', hdri: 'image', img2d: 'image', fonts: 'font' };
const TYPE_ALIAS = { model: 'model3d', models: 'model3d', '3d': 'model3d', audio: 'audio', music: 'audio', sfx: 'audio', image: 'image', hdri: 'image' };
export const loadManifest = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
/** every file listed in the manifest: {file, part, drive_id, folder, type} */
export function manifestFiles(m) {
  const out = [];
  for (const p of m.files ?? []) for (const c of (Array.isArray(p.contents) ? p.contents : p.contents ? Object.keys(p.contents) : [])) if (!/licen[cs]es?\.(json|md)$/i.test(c)) out.push({ file: c, part: p.name, drive_id: p.drive_id, folder: p.folder, type: TYPE_OF_FOLDER[p.folder] });
  return out;
}
/** words in the query must all appear in the file path (case-insensitive); type: model|audio|image */
export function findInManifest(m, query, type) {
  const ws = String(query).toLowerCase().split(/\s+/).filter(Boolean), ty = TYPE_ALIAS[type] ?? type;
  return manifestFiles(m).filter((f) => (!ty || f.type === ty) && ws.every((w) => f.file.toLowerCase().replace(/[_-]/g, ' ').includes(w) || f.file.toLowerCase().includes(w)));
}
/** parse credits_3d_CCBY_v2.txt lines: "Title" by Author (https://sketchfab.com/3d-models/none-<uid>) licensed under CC Attribution */
export function parseCredits3d(text) {
  const out = [];
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^"(.+)" by (.+?) \((https?:\/\/[^)]+)\) licensed under (.+)$/.exec(line.trim()); if (!m) continue;
    const uid = (/none-([0-9a-f]{6,})/.exec(m[3]) ?? [])[1] ?? '';
    out.push({ name: m[1], author: m[2], url: m[3], uid, license: /CC0|Public Domain/i.test(m[4]) ? 'CC0' : /Attribution-ShareAlike/i.test(m[4]) ? 'CC-BY-SA-4.0' : /NonCommercial/i.test(m[4]) ? 'CC-BY-NC' : 'CC-BY-4.0', credit: line.trim() });
  }
  return out;
}
/** licences for the files of one part: licenses.json inside the zip wins; else *_CC0 part = CC0; else CC BY 3D credits by Sketchfab uid prefix */
export function licensesForPart(partName, files, { inZip = null, credits3d = [] } = {}) {
  const lic = {};
  for (const f of files) {
    const base = path.basename(f), key = f;
    if (inZip && (inZip[f] || inZip[base])) { lic[key] = inZip[f] ?? inZip[base]; continue; }
    if (/_CC0\b|CC0\./i.test(partName)) { lic[key] = { license: 'CC0', name: base.replace(/\.[^.]+$/, '') }; continue; }
    const uid = (/_([0-9a-f]{6})\.(glb|gltf)$/i.exec(base) ?? [])[1];
    const c = uid && credits3d.find((x) => x.uid.startsWith(uid));
    if (c) lic[key] = { license: c.license, name: c.name, author: c.author, url: c.url, credit: c.credit };
  }
  return lic;
}
