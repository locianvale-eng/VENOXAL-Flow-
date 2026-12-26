// What the last videos looked like, so that the next one does not look like them again: library/used.json (written by make.mjs when a video is finished; commit it, so that a new computer knows them too).
import fs from 'node:fs';
import path from 'node:path';

export const LAST = 5;
const words = (s) => String(s ?? '').trim(), many = (x) => (Array.isArray(x) ? x : x ? [x] : []);
/** in, out, turn, along or still: how the camera of a map moves over the scene */
export function cameraWay(spec) {
  if (!spec) return null; if (spec.ride || spec.track?.length) return 'along'; const k = spec.camera ?? []; if (spec.motion === 'still' || k.length < 1) return 'still'; if (k.length === 1) return k[0].drift ? 'drift' : 'still'; const size = (x) => (x.zoom ?? 0) + (x.closer ?? 0) + (x.fit === 'world' ? -4 : 0), a = k[0], b = k.at(-1), d = size(b) - size(a), turn = Math.abs((b.bearing ?? 0) - (a.bearing ?? 0)) > 10 || a.spin; const same = JSON.stringify(a.at ?? a.fit) === JSON.stringify(b.at ?? b.fit);
  return turn ? 'turn' : d > 0.4 ? 'in' : d < -0.4 ? 'out' : same ? 'hold' : 'pan';
}
export const lastLine = (lines) => { const l = lines.filter(Boolean).at(-1) ?? ''; return /\?$/.test(l) ? 'question' : /\b(subscribe|follow)\b/i.test(l) ? 'call' : /^(so|because|and|but|until)\b/i.test(l) || /(…|\.\.\.)$/.test(l) ? 'half sentence' : 'statement'; };
/** the marks of one finished job */
export function marksOf(job) {
  const clips = (job.project?.tracks ?? []).flatMap((t) => (t.id === 'track_video_main' ? t.clips : [])), specs = clips.map((c) => job.assets?.[c.assetId]?.spec), first = specs[0], all = Object.values(job.assets ?? {}).map((a) => a.spec).filter(Boolean);
  const stickers = [...new Set(all.flatMap((s) => [...(s.elements ?? []), ...(s.scene === 'overlay' ? s.items ?? [] : [])]).filter((e) => e.type === 'sticker' && !e.hidden && e.name).map((e) => String(e.name).toLowerCase()))].sort();
  return { opening: `${job.scenes?.[0]?.use ?? job.scenes?.[0]?.type ?? 'scene'}${first?.elements?.[0]?.type ? `+${first.elements[0].type}` : ''}`, camera: specs.map((s) => (s?.scene === 'map' ? cameraWay(s) : null)).filter(Boolean).slice(0, 4).join(' '), palette: `${first?.look ?? ''} ${[...(first?.highlights ?? []), ...(first?.countries ?? [])].map((h) => h.color).filter(Boolean).slice(0, 2).join(' ')}`.trim(),
    music: [...new Set((job.audio ?? []).filter((a) => a.role === 'music').map((a) => a.id ?? path.basename(String(a.file ?? ''))))].join(' + '), transitions: [...new Set(clips.map((c) => c.trans?.type ?? (c.transitionIn && c.transitionIn !== 'none' ? c.transitionIn : null)).filter(Boolean))].sort().join(' '), stickers, last: lastLine((job.scenes ?? []).map((s) => words(s.narration))), ...(job.about?.seed !== undefined ? { seed: job.about.seed } : {}) };
}
const OTHER = {
  opening: (h) => { const o = ['hook.scale', 'hook.trick', 'hook.missing', 'hook.zoom', 'hook.border', 'hook.beforeafter', 'hook.countdown', 'hook.drop'].filter((x) => !h.some((v) => v.opening?.startsWith(x))); return `begin with ${o.slice(0, 2).join(' or ') || 'hook.trick'}`; },
  camera: (h) => { const first = h.map((v) => v.camera?.split(' ')[0]), o = [['out', 'start close and rise ("use": "map.zoomout")'], ['along', 'fly along a border or river ("ride")'], ['turn', 'turn around the place ("bearing")'], ['in', 'fall in from the globe'], ['pan', 'glide from a neighbour']].find(([k]) => !first.includes(k)); return o ? o[1] : 'change the order of the camera moves'; },
  palette: (h) => { const o = ['ggt', 'knowledgia', 'vintage', 'midnight', 'neon', 'daylight'].find((x) => !h.some((v) => v.palette?.startsWith(x))); return o ? `other colours: "seed": "fresh", or look "${o}"` : 'other colours: "seed": "fresh"'; },
  music: () => 'take another piece: node scripts/library.mjs incompetech --mood mystery --count 5', transitions: (h) => { const o = ['whip', 'ink', 'zoom', 'luma', 'dissolve', 'dive'].find((x) => !h.some((v) => v.transitions?.includes(x))); return `use "${o ?? 'whip'}" once`; },
  stickers: () => 'other pictures: node scripts/scenes.mjs stickers', last: (h) => { const o = ['question', 'half sentence', 'statement'].find((x) => !h.some((v) => v.last === x)); return `end with a ${o ?? 'question'}`; },
};
const NAME = { opening: 'the opening', camera: 'the camera moves', palette: 'the colours', music: 'the music', transitions: 'the transitions', stickers: 'the stickers', last: 'the kind of last line' };
/** what repeats: camera, colours and opening may not be those of the video before, nor come twice in five; music, transitions, last line may not come three times */
export function repeats(marks, history) {
  const h = history.slice(-LAST), out = []; if (!h.length) return out; const same = (k, v) => (k === 'stickers' ? marks.stickers.length > 1 && marks.stickers.filter((x) => (v.stickers ?? []).includes(x)).length / marks.stickers.length > 0.6 : marks[k] && marks[k] === v[k]);
  for (const k of Object.keys(NAME)) { const hit = h.filter((v) => same(k, v)), strict = ['opening', 'camera', 'palette', 'stickers'].includes(k); if (hit.length >= (strict ? 2 : 3) || (strict && hit.includes(h.at(-1)))) out.push({ what: k, text: `${NAME[k]} (${k === 'stickers' ? marks.stickers.slice(0, 4).join(', ') : marks[k]}) ${hit.length === 1 ? `are those of "${hit[0].title}"` : `were in ${hit.length} of the last ${h.length} videos`}. Instead: ${OTHER[k](h)}` }); }
  return out;
}
export const usedFile = (root) => process.env.VENOXAL_USED_FILE || path.join(root, 'library/used.json');
export const readUsed = (file) => { try { const l = JSON.parse(fs.readFileSync(file, 'utf8')); return Array.isArray(l) ? l : []; } catch { return []; } };
/** the same video made again takes its own place in the list, it is not a new one */
export const others = (list, title) => list.filter((v) => v.title !== title);
export function noteUsed(file, title, marks, when = new Date().toISOString().slice(0, 10)) { const l = readUsed(file), i = l.findIndex((v) => v.title === title), e = { title, when, ...marks }; if (i >= 0) l[i] = { ...e, when: l[i].when }; else l.push(e); fs.writeFileSync(file, `${JSON.stringify(l.slice(-60), null, 1)}\n`); return e; }
/** "seed": "fresh": the seed whose choices (camera, colours, entrances, sides) are the least like the last five videos; the seed of this very video stays once it was made */
export function freshSeed(list, title, signature) {
  const own = list.find((v) => v.title === title)?.seed; if (Number.isInteger(own)) return own; const h = others(list, title).slice(-LAST).map((v) => v.seed).filter(Number.isInteger).map(signature); let best = [1, Infinity];
  const base = [...String(title)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 900; for (let k = 0; k < 60; k++) { const s = 1 + ((base + k) % 997), mine = signature(s), like = h.reduce((a, v, n) => a + mine.filter((x, i) => x === v[i]).length * (1 + n / 10), 0); if (like < best[1]) best = [s, like]; } return best[0];
}
