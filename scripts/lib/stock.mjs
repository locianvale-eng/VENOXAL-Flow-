// Free clips and photos by words: {"use": "clip", "find": "police car night", "say": "..."}. First the own library, then Pixabay (key needed). Kept in the library with licence and author.
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import './keys.mjs';
import { sources } from './sources.mjs';

export const CLIP_FIELDS = ['find', 'file', 'photo', 'pick', 'offset'];
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** the best of the found clips: long enough, sharp, upright ones first */
export function rank(list, { tall = true, seconds = 5 } = {}) {
  return list.map((h, i) => ({ h, s: i * 0.35 + (h.duration !== undefined && h.duration < seconds ? 4 : 0) + (Math.min(h.width ?? 0, h.height ?? 0) < 1000 ? 2 : 0) + (tall && (h.width ?? 1) > (h.height ?? 0) ? 0.6 : 0) })).sort((a, b) => a.s - b.s).map((x) => x.h);
}
/** library item for these words, downloaded when it is new */
export async function stock(lib, words, { type = 'video', pick = 1, tall = true, seconds = 5, from = sources, get = fetch } = {}) {
  const tag = `find:${norm(words)}:${pick}`, had = lib.items.find((i) => i.type === type && (i.tags ?? []).includes(tag) && fs.existsSync(lib.filePath(i))); if (had) return had;
  // nothing for all the words: fewer words, the last ones (usually the thing itself) stay longest
  let found = []; try { for (let w = String(words).slice(0, 95).split(/\s+/); w.length && found.length < pick; w = w.slice(1)) found = rank(await from.pixabay({ query: w.join(' '), type, limit: 12 }), { tall, seconds }); } catch (e) { throw new Error(`no free ${type} for "${words}": ${e.message}`); }
  const h = found[Math.max(0, pick - 1)]; if (!h) throw new Error(`no free ${type} for "${words}" (${found.length} found). Use simpler words, such as one thing or place`);
  const ext = type === 'video' ? '.mp4' : '.jpg', rel = `media/${type}/${h.id}${ext}`, f = path.join(lib.root, rel); fs.mkdirSync(path.dirname(f), { recursive: true });
  if (!fs.existsSync(f)) { const r = await get(h.download_url); if (!r.ok) throw new Error(`the ${type} for "${words}" could not be downloaded (HTTP ${r.status})`); fs.writeFileSync(`${f}.part`, Buffer.from(await r.arrayBuffer())); fs.renameSync(`${f}.part`, f); }
  const old = lib.get(h.id); if (old) { old.tags = [...new Set([...(old.tags ?? []), tag])]; lib.save(); return old; }
  return lib.add({ id: h.id, type, title: h.title, file: rel, license: h.license, source: h.source, source_url: h.source_url, creator: h.creator, tags: [...(h.tags ?? []).slice(0, 8), tag] });
}
/** a clip with 24 or 25 pictures a second stutters in a video with 30: played a little quicker, every picture is a new one */
export function quicker(file, fps = 30) {
  const [r = '', d] = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate:format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout?.trim().split('\n') ?? [], [a, b] = r.split('/').map(Number), f = a / (b || 1);
  return f >= 20 && f < fps - 0.5 && Number(d) > 5 ? Math.ceil((fps / f) * 1000) / 1000 : 0;
}
/** slow motion: pictures in between are mixed once, so that every picture of the video is a new one. Kept beside the clip */
export function smooth(file, speed, offset = 0, fps = 30) {
  const [a, b] = (spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=avg_frame_rate', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout ?? '').trim().split('/').map(Number), f = a / (b || 1), want = Math.min(120, Math.ceil(fps / speed));
  if (!(f > 0) || f * speed >= fps - 0.5) return file; const out = file.replace(/\.\w+$/, `-${want}fps.mp4`); if (fs.existsSync(out)) return out;
  const r = spawnSync('ffmpeg', ['-v', 'error', '-y', '-t', String(offset + 15), '-i', file, '-an', '-vf', `minterpolate=fps=${want}:mi_mode=blend`, '-c:v', 'libx264', '-crf', '16', '-preset', 'veryfast', '-pix_fmt', 'yuv420p', `${out}.part.mp4`]); if (r.status !== 0) return file; fs.renameSync(`${out}.part.mp4`, out); return out;
}
/** "use": "clip" and files that are nowhere become real files. Returns what was done; throws nothing: problems come back as text */
export async function fillClips(story, lib, { say = console.log, tall = true, find = stock } = {}) {
  const bad = [];
  for (const [i, s] of (story.scenes ?? []).entries()) {
    const at = `Scene ${i + 1}`;
    if (s.use === 'clip') {
      const { find: words, file, photo, pick, offset, say: spoken, use: _u, ...rest } = s; if (!words && !file) { bad.push(`${at}: clip needs "find" (simple English words, such as "police car night") or "file".`); continue; }
      const type = photo || /\.(jpe?g|png|webp)$/i.test(file ?? '') ? 'image' : 'video'; let v = { type, file };
      if (!file) try { const it = await find(lib, words, { type, pick: Number(pick ?? 1), tall }); v.file = lib.filePath(it); rest.creditIds = [...new Set([...(rest.creditIds ?? []), it.id])]; } catch (e) { bad.push(`${at}: ${e.message}.`); continue; }
      if (type === 'video' && rest.speedRamp?.length) v.file = smooth(v.file, Math.min(...rest.speedRamp.map((x) => x.speed ?? 1)), Number(offset ?? 0));
      if (type === 'video' && !rest.speedRamp && !rest.freeze) { const k = quicker(v.file); if (k) rest.speedRamp = [{ t: 0, speed: k }]; }
      if (offset !== undefined) v.offset = offset; story.scenes[i] = { ...rest, narration: s.narration ?? spoken ?? '', visual: v }; s.use = undefined;
    }
    const n = story.scenes[i], v = n.visual;
    if (v && ['video', 'image'].includes(v.type) && typeof (v.file ?? v.src) === 'string' && !fs.existsSync(v.file ?? v.src)) {   // a lost file: a free one with the words of its name stands in
      const words = norm(path.basename(v.file ?? v.src).replace(/\.\w+$/, '')).replace(/\b(img|dsc|clip|video|photo|final|copy|v?\d+)\b/g, ' ').replace(/\s+/g, ' ').trim(); if (words.length < 3) continue;
      try { const it = await find(lib, words, { type: v.type, tall }); say(`fixed: scene ${i + 1}: ${path.basename(v.file ?? v.src)} is not there, a free ${v.type} for "${words}" stands in`); v.file = lib.filePath(it); delete v.src; n.creditIds = [...new Set([...(n.creditIds ?? []), it.id])]; } catch { /* the story check names it */ }
    }
  }
  return bad;
}
