// Empty check: where the viewer sees only the map and the caption, or where nothing new comes for too long. From the job file alone,
// before anything is rendered, and over the whole video: a gap that begins in one scene and ends in the next counts as one gap.
// Pure functions; the camera (rows) and the words for the suggestions come from scripts/empty.mjs.
import { answers, arrivals, zooms } from './robot.mjs';

/** seconds. Measured map Shorts bring 15 to 18 new things a minute, one every 3.3 to 4 s (docs/tools-geo.md).
 *  bare: only map and caption; stale: something is there, but nothing new; wide: 16:9 videos may be this much calmer */
export const EMPTY = { bare: 1.8, stale: 4, wide: 1.5, zoom: 3.5, near: 0.25 };
const num = (x) => typeof x === 'number' && Number.isFinite(x);
/** things of a map besides highlights, pins, elements and routes */
const LISTS = ['props', 'decals', 'tints', 'sprites', 'callouts', 'models', 'inserts', 'areas', 'shapes', 'glowLines', 'labels3d', 'images'];
/** elements that go on moving or counting for as long as they are there */
const RUNS = new Set(['flood', 'drain', 'sun', 'flows', 'photos', 'years', 'year', 'countdown', 'people']);

/** every "t" inside a scene that is no map (charts, texts, 3D shots): something happens then */
function moments(o, out = [], depth = 0) {
  if (depth > 6 || !o || typeof o !== 'object') return out; if (Array.isArray(o)) { for (const x of o) moments(x, out, depth + 1); return out; }
  for (const [k, v] of Object.entries(o)) { if (['camera', 'beats', 'after', 'from', 'keys'].includes(k)) continue; if (/^(t|t0|at)$/.test(k) && num(v)) out.push(v); else moments(v, out, depth + 1); } return out;
}
/** one scene -> { shown: [from, to, what], fresh: [from, to] } in its own seconds. shown = there is something besides map and caption, fresh = something new comes or still grows */
export function sceneContent(spec, dur, { kind, rows, joined, lastTitle } = {}) {
  const shown = [], fresh = [], put = (t, until, what, grows = 0) => { if (!num(t) || t >= dur) return; const a = Math.max(0, t), z = num(until) ? Math.min(dur, until) : dur; if (z <= a) return; shown.push([a, z, what]); fresh.push([a, Math.min(z, a + grows)]); };
  const map = spec?.scene === 'map' || (kind === 'procedural-geo' && spec);
  if (!map) {   // a picture of its own: chart, text, photo, film, 3D
    const still = kind === 'image' || /^(text|end|hook)\./.test(spec?.scene ?? ''); shown.push([0, dur, spec?.scene ?? kind ?? 'picture']); fresh.push([0, Math.min(dur, still ? 1.2 : 5)]); for (const t of moments(spec)) if (t < dur) fresh.push([Math.max(0, t), Math.max(0, t)]); return { shown, fresh };
  }
  if (!joined) fresh.push([0, 0]);   // a cut to another map: new, but still only a map
  if (spec.title) { shown.push([0, dur, 'title']); if (spec.title !== lastTitle) fresh.push([0, 0]); }
  const grows = new Map(); for (const r of spec.routes ?? []) grows.set(`route:${r.t ?? 0.6}`, r.dur ?? 2.6);
  for (const e of spec.elements ?? []) grows.set(`${e.type}:${e.t ?? 0.4}`, RUNS.has(e.type) ? Infinity : e.type === 'sticker' ? (e.to !== undefined ? e.dur ?? 1.6 : 0) : num(e.dur) ? e.dur : 0);
  for (const a of arrivals(spec)) put(a.t, a.until, a.what, grows.get(`${a.way}:${a.t}`) ?? 0);
  for (const e of spec.elements ?? []) if (e.copy || ['year', 'countdown'].includes(e.type)) put(e.t ?? 0, e.until, e.type, RUNS.has(e.type) ? Infinity : 0);
  for (const p of spec.pins ?? []) if (p.copy) shown.push([Math.max(0, p.t ?? 0), num(p.until) ? p.until : dur, 'pin']);
  for (const k of LISTS) if (Array.isArray(spec[k])) for (const x of spec[k]) if (x && typeof x === 'object') put(x.t ?? 0, x.until, k, num(x.dur) ? x.dur : 0);
  if (spec.values) put(spec.values.t ?? 0.4, undefined, 'values', 1); if (spec.mapCard) put(spec.mapCard.t ?? 0, spec.mapCard.until, 'mapCard'); if (spec.morph) put(spec.morph.t ?? 0, undefined, 'morph', spec.morph.dur ?? 1.5);
  if (spec.ride) put(spec.ride.t ?? 0.8, undefined, 'ride', spec.ride.dur ?? dur * 0.6);
  for (const t of [...answers(spec), ...(spec.styles ?? []).map((s) => s.t)]) if (num(t) && t < dur) fresh.push([t, t]);
  // a dive from space or a flight across half the world is the show itself
  for (const z of zooms(rows ?? [])) if (Math.abs(z.dz) >= EMPTY.zoom) { shown.push([z.from, z.to, 'camera']); fresh.push([z.from, z.to]); }
  return { shown, fresh };
}
/** parts of 0..total that no interval covers */
export function gaps(list, total) {
  const out = []; let at = 0; for (const [a, z] of [...list].sort((x, y) => x[0] - y[0])) { if (a > at) out.push([at, a]); at = Math.max(at, z); } if (at < total) out.push([at, total]); return out;
}
/** scenes: [{ n, use, start, dur, spec, kind, rows, joined }], extras: [from, to, what] of overlays and own texts in seconds of the video
 *  -> [{ from, to, kind: 'bare' | 'stale', scene, scenes }] in order of time */
export function findEmpty(scenes, extras = [], { total = Math.max(0, ...scenes.map((s) => s.start + s.dur)), wide = false } = {}) {
  const shown = extras.map(([a, z]) => [a, z]), fresh = extras.map(([a]) => [a, a]), k = wide ? EMPTY.wide : 1; let lastTitle;
  for (const s of scenes) { const c = sceneContent(s.spec, s.dur, { ...s, lastTitle }); lastTitle = s.spec?.title; for (const [a, z] of c.shown) shown.push([s.start + a, s.start + z]); for (const [a, z] of c.fresh) fresh.push([s.start + a, s.start + z]); }
  const at = (t) => scenes.filter((s) => s.start <= t + 0.01).at(-1) ?? scenes[0], row = (kind) => ([a, z]) => ({ kind, from: +a.toFixed(2), to: +z.toFixed(2), scene: at((a + z) / 2)?.n, scenes: scenes.filter((s) => s.start < z - EMPTY.near && s.start + s.dur > a + EMPTY.near).map((s) => s.n) });
  const bare = gaps(shown, total).filter(([a, z]) => z - a > EMPTY.bare * k).map(row('bare'));
  const stale = gaps(fresh, total).filter(([a, z]) => z - a > EMPTY.stale * k).map(row('stale')).filter((g) => !bare.some((b) => b.from < g.to && b.to > g.from));
  return [...bare, ...stale].sort((a, b) => a.from - b.from);
}

const STOP = new Set('a an the and or but so if of to in on at by for from with as is are was were be been being it its this that these those there here he she they we you i his her their our your not no only just very about around over under into out up down than then too also still ever has have had do does did can could would will may might must today now one all any some more most much many such what why who how when where which something else right left gone came come says said get got take took make made go goes went begin began back last first long own'.split(' '));
const COUNT = /^(\d[\d,.]*|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand|million|billion)$/i;
const clean = (w) => String(w).replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '');
/** what could come on the words spoken in the gap: [{ word, add }], the best first. sticker(word) -> name or null, place(word) -> is it a place on the map */
export function ideas(words, { sticker, place, at }) {
  const out = [], seen = new Set(), add = (word, what, rank) => { const k = JSON.stringify(what); if (!seen.has(k)) { seen.add(k); out.push({ word, add: what, rank }); } };
  words.forEach((w, i) => {
    const c = clean(w), low = c.toLowerCase(); if (!c || STOP.has(low)) return;
    if (COUNT.test(low)) { if (!i || !COUNT.test(clean(words[i - 1]))) { let j = i; while (j + 1 < words.length && COUNT.test(clean(words[j + 1]))) j++; add(c, { type: 'card', ...(at ? { at } : {}), text: words.slice(i, j + (/^1\d{3}$|^20\d\d$/.test(c) || !words[j + 1] || STOP.has(clean(words[j + 1]).toLowerCase()) ? 1 : 2)).map(clean).join(' '), word: c }, 0); } return; }
    if (/^\p{Lu}/u.test(c) && place(c)) { add(c, { type: 'ring', at: c, word: c }, 1); return; }
    const s = sticker(c); if (s) add(c, { type: 'sticker', name: s, ...(at ? { at } : {}), word: c }, 2);
  });
  return out.sort((a, b) => a.rank - b.rank).map(({ rank, ...x }) => x);
}
const s1 = (x) => x.toFixed(1);
/** text for people and for Claude. list: findEmpty() with said (the spoken words) and ideas */
export function reportEmpty(list, total) {
  if (!list.length) return 'empty check: something new comes all the time';
  const sum = list.reduce((a, g) => a + g.to - g.from, 0), out = [`empty check: ${list.length} empty ${list.length > 1 ? 'places' : 'place'}, ${s1(sum)} of ${s1(total)} s`];
  for (const g of list) {
    out.push(`✖ ${s1(g.from)} to ${s1(g.to)} s (scene ${g.scenes?.length > 1 ? g.scenes.join(' and ') : g.scene}): ${g.kind === 'bare' ? 'only the map and the caption' : 'nothing new'} for ${s1(g.to - g.from)} s${g.said ? ` while "${g.said}" is spoken` : ''}`);
    out.push(g.ideas?.length ? `    add to "elements" of scene ${g.scene}: ${g.ideas.slice(0, 2).map((x) => JSON.stringify(x.add)).join(' or ')}` : `    let a ring, an arrow, a name or a sticker come on one of these words, or make the text shorter`);
  }
  return out.join('\n');
}
