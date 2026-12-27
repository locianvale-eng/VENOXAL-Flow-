#!/usr/bin/env node
// Where is the picture empty? Names, before the render, every place where only the map and the caption are to be seen, or where
// nothing new comes for too long, with the words spoken there and something that could come on them:
//   node scripts/empty.mjs job.json|story.json [--json]
// make.mjs runs it by itself after the robot check. "emptyCheck": false in the story switches it off.
import './lib/brief.mjs';
import path from 'node:path';
import { tsImport } from 'tsx/esm/api';
import { findEmpty, ideas, reportEmpty } from './lib/empty.mjs';
import { readJob } from './lib/jobof.mjs';
import { sceneRows } from './robot.mjs';

const root = path.resolve(import.meta.dirname, '..');
/** spoken words with their second in the video: from the captions, else spread over each scene */
export function spokenWords(job) {
  const out = []; for (const t of job.project?.tracks ?? []) if (t.id === 'track_text_subtitles') for (const c of t.clips) if (/^cap/.test(c.name ?? c.id)) { const w = c.textStyle?.words; if (w?.length) for (const x of w) out.push({ text: x.text, t: x.start ?? c.startTime }); else String(c.textStyle?.content ?? '').split(/\s+/).filter(Boolean).forEach((text, i, a) => out.push({ text, t: c.startTime + (c.duration * i) / a.length })); }
  if (!out.length) (job.scenes ?? []).forEach((s, k) => { const w = String(s.narration ?? '').split(/\s+/).filter(Boolean), end = job.scenes[k + 1]?.start ?? job.project.duration; w.forEach((text, i) => out.push({ text, t: s.start + ((end - s.start) * i) / w.length })); });
  return out.sort((a, b) => a.t - b.t);
}
export async function emptyCheck(job) {
  const tracks = job.project?.tracks ?? [], clips = tracks.flatMap((t) => (t.id === 'track_video_main' ? t.clips : [])), rows = await sceneRows(job), total = job.project?.duration ?? 0;
  const scenes = rows.map((r, i) => { const a = job.assets?.[clips[i].assetId]; return { ...r, spec: a?.spec, kind: a?.kind ?? clips[i].kind }; });
  const extras = tracks.flatMap((t) => (t.id === 'track_video_main' || /audio|camera/.test(t.id) ? [] : t.clips)).filter((c) => !/^cap/.test(c.name ?? c.id ?? '')).flatMap((c) => { const list = job.assets?.[c.assetId]?.spec?.items, end = c.startTime + c.duration; return list?.length ? list.map((x) => [c.startTime + (typeof x.t === 'number' ? x.t : 0), typeof x.until === 'number' ? Math.min(end, c.startTime + x.until) : end, x.type ?? 'overlay']) : [[c.startTime, end, c.name]]; }).filter(([a, z]) => z > a);
  const list = findEmpty(scenes, extras, { total, wide: job.project?.exportSettings?.aspectRatio === '16:9' }); if (!list.length) return { empty: [], total };
  const { findSticker } = await tsImport('../src/engine/scenes/stickers.ts', import.meta.url), { resolvePlace } = await tsImport('../src/engine/scenes/places.ts', import.meta.url), words = spokenWords(job);
  const place = (w) => { try { return ['country', 'city'].includes(resolvePlace(w).kind); } catch { return false; } };
  for (const g of list) {
    const spec = scenes.find((s) => s.n === g.scene)?.spec, cam = [...(spec?.camera ?? [])].reverse().find((k) => k.at ?? k.fit), at = spec?.place ?? cam?.at ?? (typeof cam?.fit === 'string' ? cam.fit : Array.isArray(cam?.fit) ? cam.fit[0] : undefined), said = words.filter((w) => w.t >= g.from - 0.2 && w.t < g.to);
    // the word must be spoken in the scene that gets the element
    const s = scenes.find((x) => x.n === g.scene), own = said.filter((w) => w.t >= s.start - 0.05 && w.t < s.start + s.dur); g.said = said.map((w) => w.text).join(' ').slice(0, 120); g.ideas = s.spec?.scene === 'map' ? ideas(own.map((w) => w.text), { sticker: findSticker, place, at: typeof at === 'number' ? undefined : at }) : [];
  }
  return { empty: list, total };
}
if (process.argv[1]?.endsWith('empty.mjs')) {
  const file = process.argv.slice(2).find((a) => !a.startsWith('--')); if (!file) { console.error('usage: node scripts/empty.mjs job.json|story.json [--json]'); process.exit(2); }
  const r = await emptyCheck(readJob(file, root)); console.log(process.argv.includes('--json') ? JSON.stringify(r) : reportEmpty(r.empty, r.total));
}
