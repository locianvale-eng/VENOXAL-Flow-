// Everything a YouTube description must credit for a job: library items (images/video/audio/sfx), map data, AI disclosure.
import { resolveJobAssets } from './library.mjs';

import path from 'node:path';
import { IMAGERY, imageryCredits, imageryProblems } from './imagery.mjs';
import { classifyLicense } from './library.mjs';
import { incompetechCredit, musicFileCredits } from './musicCredit.mjs';

/** Every library item a job actually uses: asset ids, sprite/model/insert library refs, audio entries (by id or by file path). */
export function usedLibraryIds(job, lib) {
  const ids = resolveJobAssets(structuredClone(job), lib);
  const byFile = new Map(lib.items.map((i) => [path.resolve(lib.filePath(i)), i.id]));
  for (const a of job.audio ?? []) { if (a.id) ids.push(a.id); else if (a.file && byFile.has(path.resolve(a.file))) ids.push(byFile.get(path.resolve(a.file))); }
  ids.push(...(job.creditIds ?? []));   // named by the story, for clips finished outside the app
  if (job.project?.music?.library) ids.push(job.project.music.library);
  for (const a of Object.values(job.assets ?? {})) {
    for (const x of [...(a.spec?.sprites ?? []), ...(a.spec?.models ?? []), ...(a.spec?.objects ?? []), ...(a.spec?.routes ?? []).map((r) => r.model ?? {})]) if (x.library) ids.push(x.library);
    if (a.src && byFile.has(path.resolve(a.src))) ids.push(byFile.get(path.resolve(a.src)));
    if (a.kind === 'procedural-scene') for (const m of JSON.stringify(a.spec ?? {}).matchAll(/"image":"([^"]+)"/g)) { if (lib.get(m[1])) ids.push(m[1]); else if (byFile.has(path.resolve(m[1]))) ids.push(byFile.get(path.resolve(m[1]))); }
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
  bad.push(...imageryProblems(job));
  return bad;
}
const incompetech = (i) => incompetechCredit(i.title);

export function jobCredits(job, lib) {
  const lines = new Set(), notes = [];
  for (const l of job.credits ?? []) if (String(l).trim()) lines.add(String(l).trim());
  const ids = usedLibraryIds(job, lib);
  for (const id of ids) {
    const i = lib.get(id); if (!i?.attribution_required) continue;
    lines.add(i.attribution || (/incompetech|kevin macleod/i.test(`${i.source} ${i.creator}`) ? incompetech(i) : `${i.title} by ${i.creator} (${i.license}) ${i.source_url ?? ''}`.trim()));
  }
  for (const a of Object.values(job.assets ?? {})) {
    const sp = a.spec ?? {};
    const src = sp.basemap?.source;
    if (sp.basemap && !src) lines.add('Map relief: Natural Earth (public domain) - naturalearthdata.com');
    if (sp.scene === 'map') { lines.add('Map data: Natural Earth (public domain) - naturalearthdata.com; towns: GeoNames (CC BY 4.0) - geonames.org'); if (!['light', 'political', 'neon', 'dark'].includes(sp.style)) lines.add('Earth pictures: NASA (Blue Marble, city lights)'); }
    if ((sp.scene === 'map' && sp.earth === 'fine' && ['globe', 'dive'].includes(sp.view)) || a.credits?.space) lines.add('Milky Way: NASA/Goddard Space Flight Center Scientific Visualization Studio; Gaia DR2: ESA/Gaia/DPAC');
    if (a.credits?.eox && !a.credits.imagery) lines.add(IMAGERY.eox.credit);
    for (const l of a.credits?.lines ?? []) lines.add(l);
    if (a.credits?.osm) lines.add('Map data © OpenStreetMap contributors (ODbL) - openstreetmap.org/copyright');
    if (sp.osm?.length || sp.osmUsed) lines.add('Map data © OpenStreetMap contributors (ODbL) - openstreetmap.org/copyright');
  }
  for (const l of imageryCredits(job)) lines.add(l);
  const music = musicFileCredits(job, lib); for (const l of music.lines) lines.add(l);
  if ((job.audio ?? []).some((a) => /gen-voice-/.test(a.file ?? ''))) notes.push('Voice is AI-generated (Gemini TTS): tick "altered or synthetic content" in YouTube Studio if it sounds like a real person.');
  if ((job.audio ?? []).some((a) => String(a.id ?? '').startsWith('sfx-synth-'))) notes.push('Some sound effects are synthesized by Venoxal Flow (original, CC0): no credit needed.');
  return { lines: [...lines], notes, /** must be cleared up before publishing */ warnings: music.warnings };
}
