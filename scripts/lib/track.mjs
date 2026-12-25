// Motion tracking for imported videos: scene field "track" -> one overlay whose texts, arrows, circles and pictures hold on to what is in the picture.
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runVision } from './vision.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
export const TRACK_FIELDS = ['type', 'at', 'surface', 'size', 'pick', 't', 'dur', 'lost', 'text', 'src', 'file', 'offset', 'color', 'stroke', 'font', 'scale', 'width', 'r', 'w', 'opacity', 'paint', 'turn', 'grow', 'arrow', 'fit'];
const TYPES = ['text', 'arrow', 'circle', 'picture'];
const two = (p) => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

/** what is wrong with a scene's "track", in words */
export function trackProblems(list, visual, where, exists = fs.existsSync) {
  const out = []; if (list === undefined) return out;
  if (!Array.isArray(list)) return [`${where}: "track" is a list such as [{"at":[40,55],"text":"Dam"}].`];
  if (visual?.type !== 'video') out.push(`${where}: "track" needs a video: "visual": {"type":"video","file":"clip.mp4"}. On maps, use elements and pins instead.`);
  list.forEach((o, i) => {
    const at = `${where}, track ${i + 1}`;
    for (const k of Object.keys(o)) if (!TRACK_FIELDS.includes(k)) out.push(`${at}: does not know "${k}". It takes: ${TRACK_FIELDS.join(', ')}.`);
    if (!!o.at === !!o.surface) out.push(`${at}: needs "at": [x, y] (a point) or "surface": four corners [[x, y], ...] (a flat surface), in % of the picture. "node scripts/track.mjs clip.mp4 grid.jpg --at 1" draws a picture with the numbers.`);
    else if (o.at && !two(o.at)) out.push(`${at}: "at" is [x, y] in % of the picture.`);
    else if (o.surface && !(Array.isArray(o.surface) && o.surface.length === 4 && o.surface.every(two))) out.push(`${at}: "surface" is four corners [x, y] in %, from the top left one clockwise.`);
    const type = typeOf(o); if (!TYPES.includes(type)) out.push(`${at}: "type" is one of ${TYPES.join(', ')}.`);
    if (type === 'text' && !String(o.text ?? '').trim()) out.push(`${at}: needs "text", "src" (a picture) or "type": "circle" or "arrow".`);
    if (type === 'picture' && !(o.src ?? o.file)) out.push(`${at}: "picture" needs "src".`); else if ((o.src ?? o.file) && !exists(o.src ?? o.file)) out.push(`${at}: the file ${o.src ?? o.file} is not there.`);
    if (o.lost !== undefined && !['stop', 'hide'].includes(o.lost)) out.push(`${at}: "lost" is "stop" (say so and end, the default) or "hide" (fade out there).`);
  });
  return out;
}
const typeOf = (o) => o.type ?? (o.src ?? o.file ? 'picture' : o.arrow ? 'arrow' : 'text');

/** % of the frame -> share of the video picture, which fills the frame (cut at the sides or at top and bottom) */
export function toVideo([x, y], W, H, vw, vh) {
  const k = Math.max(W / vw, H / vh); return [((x / 100 - 0.5) * W) / (vw * k) + 0.5, ((y / 100 - 0.5) * H) / (vh * k) + 0.5];
}
const srcAt = (remap, offset, t) => { if (!remap) return offset + t; let a = remap[0]; for (const b of remap) { if (t <= b.t) return b.t === a.t ? b.src : a.src + ((b.src - a.src) * (t - a.t)) / (b.t - a.t); a = b; } return a.src; };

function run(file, order) {
  const st = fs.statSync(file), dir = path.join(root, 'library/media/track'), code = createHash('sha1').update(fs.readFileSync(path.join(root, 'scripts/lib/track.py'))).digest('hex').slice(0, 8);
  const key = createHash('sha1').update(JSON.stringify([path.basename(file), st.size, Math.round(st.mtimeMs), order, code])).digest('hex').slice(0, 14), out = path.join(dir, `${key}.json`), ask = path.join(dir, `${key}.ask.json`);
  fs.mkdirSync(dir, { recursive: true }); if (fs.existsSync(out)) return JSON.parse(fs.readFileSync(out));
  fs.writeFileSync(ask, JSON.stringify([order])); try { runVision('track.py', [file, ask, `${out}.part`]); fs.renameSync(`${out}.part`, out); } finally { fs.rmSync(ask, { force: true }); }
  return JSON.parse(fs.readFileSync(out));
}

/**
 * The overlay spec for one scene. `clip` = { file, vw, vh, offset, remap, cam, dur }, W x H = the frame.
 * Throws an Error that names the thing and the time when it is lost. `say` gets a line for each finished track.
 */
export function buildTracks(list, clip, W, H, where = 'Scene', say = () => {}) {
  let video; const items = list.map((o, i) => {
    const type = typeOf(o), t = o.t ?? 0, end = Math.min(clip.dur, o.dur ? t + o.dur : clip.dur), name = String(o.text ?? type).replace(/\s+/g, ' '), v = (p) => toVideo(p, W, H, clip.vw, clip.vh);
    const times = []; for (let x = t; x < end; x += 1 / 30) times.push(srcAt(clip.remap, clip.offset, x)); times.push(srcAt(clip.remap, clip.offset, end));
    const order = { ...(o.at ? { at: v(o.at) } : { surface: o.surface.map(v) }), ...(o.size ? { size: ((o.size / 100) * W) / (clip.vw * Math.max(W / clip.vw, H / clip.vh)) } : {}), name, pick: srcAt(clip.remap, clip.offset, o.pick ?? t), from: Math.max(0, Math.min(...times)), to: Math.max(...times) };
    let got, until = end;
    try { got = run(clip.file, order); } catch (e) {
      const [msg, at] = e.message.split(' | '), s = Number(at);
      if (!at || o.lost !== 'hide') throw new Error(`${where}, track ${i + 1} ${msg}`);
      // the last moment of the scene that still has it
      const good = clip.dur && times.findIndex((x, k) => k > 0 && x >= s - 0.05), last = t + Math.max(0, good) / 30; if (good < 3 || clip.remap && times.some((x, k) => k < good && x >= s)) throw new Error(`${where}, track ${i + 1} ${msg}`);
      until = last; got = run(clip.file, { ...order, to: s - 0.08 }); say(`${where}, track ${i + 1} "${name}": lost at ${s.toFixed(2)} s of the video, it fades out at ${last.toFixed(1)} s of the scene`);
    }
    video = { ts: got.ts, end: got.end, width: got.width, height: got.height }; const tr = got.tracks[0];
    say(`${where}, track ${i + 1} "${name}": followed for ${(until - t).toFixed(1)} s, likeness at least ${Math.round(tr.quality * 100)} %`);
    const { at: _a, surface: _s, pick: _p, size: _z, lost: _l, file: _f, ...rest } = o;
    return { ...rest, ...(o.src ?? o.file ? { src: path.resolve(o.src ?? o.file) } : {}), type: 'track', kind: type, t, dur: +(until - t).toFixed(3), fade: until < clip.dur - 0.05 ? 0.3 : 0.01, ...(o.at ? { at: order.at } : { surface: order.surface }), first: tr.first, m: tr.m };
  });
  return { items, video: { ...video, offset: clip.offset, ...(clip.remap ? { remap: clip.remap } : {}), ...(clip.cam ? { cam: clip.cam } : {}) } };
}
