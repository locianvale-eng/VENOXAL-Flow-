// Everything a YouTube description must credit for a job: library items (images/video/audio/sfx), map data, AI disclosure.
import { registerBasemap, SOURCES } from './tiles.mjs';
import { normMember, memberKey, SOURCE_INFO } from '../../src/engine/sources.js';
import { resolveJobAssets } from './library.mjs';

import path from 'node:path';
import { classifyLicense } from './library.mjs';

/** Every library item a job actually uses: asset ids, sprite/model/insert library refs, audio entries (by id or by file path). */
export function usedLibraryIds(job, lib) {
  const ids = resolveJobAssets(structuredClone(job), lib);
  const byFile = new Map(lib.items.map((i) => [path.resolve(lib.filePath(i)), i.id]));
  for (const a of job.audio ?? []) { if (a.id) ids.push(a.id); else if (a.file && byFile.has(path.resolve(a.file))) ids.push(byFile.get(path.resolve(a.file))); }
  if (job.project?.music?.library) ids.push(job.project.music.library);
  for (const a of Object.values(job.assets ?? {})) {
    for (const x of [...(a.spec?.sprites ?? []), ...(a.spec?.models ?? []), ...(a.spec?.objects ?? [])]) if (x.library) ids.push(x.library);
    if (a.src && byFile.has(path.resolve(a.src))) ids.push(byFile.get(path.resolve(a.src)));
    for (const id of a.credits?.library ?? []) ids.push(id);   // e.g. GLBs inside a Blender scene
  }
  return [...new Set(ids)];
}
/** problems that must block publishing: unknown id, NC/ND/unknown licence, missing attribution text */
export function creditProblems(job, lib) {
  const bad = [];
  for (const id of usedLibraryIds(job, lib)) {
    const i = lib.get(id); if (!i) { bad.push(`${id}: not in the library`); continue; }
    if (!i.license) bad.push(`${id}: no licence recorded`);
    else if (classifyLicense(i.license).risk === 'blocked' || /(^|[-\s])(nc|nd)([-\s]|$)/i.test(i.license)) bad.push(`${id}: licence "${i.license}" is NC/ND/unknown - not allowed in a monetised video`);
    if (classifyLicense(i.license).risk === 'share-alike') bad.push(`${id}: share-alike licence "${i.license}" - check it is acceptable before publishing`);
  }
  return bad;
}
const incompetech = (i) => `Music: "${i.title}" by Kevin MacLeod (incompetech.com) — Licensed under Creative Commons: By Attribution 4.0 License — http://creativecommons.org/licenses/by/4.0/`;

export function jobCredits(job, lib) {
  const lines = new Set(), notes = [];
  const ids = usedLibraryIds(job, lib);
  for (const id of ids) {
    const i = lib.get(id); if (!i?.attribution_required) continue;
    lines.add(i.attribution || (/incompetech|kevin macleod/i.test(`${i.source} ${i.creator}`) ? incompetech(i) : `${i.title} by ${i.creator} (${i.license}) ${i.source_url ?? ''}`.trim()));
  }
  for (const a of Object.values(job.assets ?? {})) {
    const sp = a.spec ?? {};
    const src = sp.basemap?.source;
    if (sp.basemap?.chain?.length || (src && src !== 'eox' && src !== 'eox2021')) {   // A1-A3: chain / gibs / imagery mosaics: one line per member
      registerBasemap(sp.basemap);
      for (const m of (sp.basemap.chain ?? [sp.basemap]).map(normMember)) { const S = SOURCES[memberKey(m)], c = S?.credit ?? SOURCE_INFO[m.source]?.credit; if (c) lines.add(c + (S?.license ? ` — ${S.license}` : '')); }
    }
    if (src === 'eox' || src === 'eox2021' || sp.basemap?.chain?.some((m) => String(m.source ?? m).startsWith('eox'))) lines.add('Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) — CC BY 4.0');
    if (sp.basemap && !src && !sp.basemap.chain) lines.add('Map relief: Natural Earth (public domain) - naturalearthdata.com');
    if (a.credits?.eox) lines.add('Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) — CC BY 4.0');
    if (a.credits?.osm) lines.add('Map data © OpenStreetMap contributors (ODbL) - openstreetmap.org/copyright');
    if (sp.osm?.length || sp.osmUsed) lines.add('Map data © OpenStreetMap contributors (ODbL) - openstreetmap.org/copyright');
  }
  if ((job.audio ?? []).some((a) => /gen-voice-/.test(a.file ?? ''))) notes.push('Voice is AI-generated (Gemini TTS): tick "altered or synthetic content" in YouTube Studio if it sounds like a real person.');
  if ((job.audio ?? []).some((a) => String(a.id ?? '').startsWith('sfx-synth-'))) notes.push('Some sound effects are synthesized by Venoxal Flow (original, CC0): no credit needed.');
  return { lines: [...lines], notes };
}
