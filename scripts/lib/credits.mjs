// Everything a YouTube description must credit for a job: library items (images/video/audio/sfx), map data, AI disclosure.
import { resolveJobAssets } from './library.mjs';

export function jobCredits(job, lib) {
  const lines = new Set(), notes = [];
  const ids = resolveJobAssets(structuredClone(job), lib);
  for (const a of job.audio ?? []) if (a.id) ids.push(a.id);          // sfx/music picked from the library
  for (const l of lib.credits([...new Set(ids)])) lines.add(l);
  for (const a of Object.values(job.assets ?? {})) {
    const sp = a.spec ?? {};
    const src = sp.basemap?.source;
    if (src === 'eox' || src === 'eox2021') lines.add('Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016) — CC BY 4.0');
    if (sp.basemap && !src) lines.add('Map relief: Natural Earth (public domain) - naturalearthdata.com');
    if (sp.osm) lines.add('Map data © OpenStreetMap contributors (ODbL) - openstreetmap.org/copyright');
  }
  if ((job.audio ?? []).some((a) => /gen-voice-/.test(a.file ?? ''))) notes.push('Voice is AI-generated (Gemini TTS): tick "altered or synthetic content" in YouTube Studio if it sounds like a real person.');
  if ((job.audio ?? []).some((a) => String(a.id ?? '').startsWith('sfx-synth-'))) notes.push('Some sound effects are synthesized by Venoxal Flow (original, CC0): no credit needed.');
  return { lines: [...lines], notes };
}
