// Where a sound is and when there is none. Four fields of a story:
//   "soundPlace": true   what happens on a map is heard from its side of the picture, far things quieter and duller; the voice stays in the middle
//   "air": true          the background follows the height of the camera: almost nothing in space, wind in the clouds, the place itself on the ground
//   "hush": true         0.4 s without effects and background before the biggest moment (or "hush": {"word": "gone"}), then one deep soft hit; once per video
//   "motif": true        four notes of a real piano on that moment, the same in every video (see motif.mjs)
import { mapClips, planEngine, sizeOfJob } from './guide.mjs';
import { bigMoments, biggest } from './musicfit.mjs';

const c01 = (x) => Math.max(0, Math.min(1, x)), ramp = (x, a, b) => { const k = c01((x - a) / (b - a)); return k * k * (3 - 2 * k); };
export const HUSH = 0.42, SIDE = 0.65;   // seconds of silence; how far to the side a sound may go (1 = only one speaker)
/** place on the picture (0..1, may be outside) and camera zoom -> { pan, far } */
export function heardAt(x, y, zoom) {
  const out = Math.max(0, Math.abs(x - 0.5) - 0.5, Math.abs(y - 0.5) - 0.5); return { pan: +(Math.max(-1, Math.min(1, (x - 0.5) * 2)) * SIDE).toFixed(3), far: +c01(0.75 * (1 - ramp(zoom, 2.2, 6.5)) + out * 1.2).toFixed(3) };
}
/** weights of the three layers of air for a camera zoom: 1 = as loud as this background usually is */
export function airAt(zoom) { return { wind: +(0.05 + 0.95 * ramp(zoom, 3, 5.4) * (1 - 0.8 * ramp(zoom, 9, 12.2))).toFixed(3), ground: +ramp(zoom, 7.6, 11.6).toFixed(3) }; }

/** plans every map scene once: [{ start, dur, things: [{t, until, at(t)}], zoom(t) }] in seconds of the video */
export async function mapPlaces(job) {
  const { planMap, things } = await planEngine(), [W, H] = sizeOfJob(job), out = []; let before = null;
  for (const { n, clip, spec } of mapClips(job)) {
    if (spec?.scene !== 'map') { before = null; continue; }
    const p = await planMap(spec, W, H, clip.duration, spec.after && before ? { cam: before } : null), list = []; before = p.cam(clip.duration);
    const see = (ll, t) => { const q = p.view(t).at(ll); return q ? [q[0] / W, q[1] / H] : null; };
    for (const x of things(spec)) { const ll = p.spot(x.ref); if (ll) list.push({ t: x.t, dur: 0, at: (t) => see(ll, t) }); }
    for (const r of spec.routes ?? []) { const l = (r.points ?? []).map((q) => p.spot(q)).filter(Boolean); if (l.length < 2) continue; const t0 = r.t ?? 0.6, len = r.dur ?? 2.6; list.push({ t: t0, dur: len, vehicle: true, at: (t) => { const k = c01((t - t0) / len) * (l.length - 1), i = Math.min(l.length - 2, Math.floor(k)), f = k - i; return see([l[i][0] + (l[i + 1][0] - l[i][0]) * f, l[i][1] + (l[i + 1][1] - l[i][1]) * f], t); } }); }
    out.push({ n, start: clip.startTime, dur: clip.duration, things: list, zoom: (t) => p.cam(t).zoom });
  }
  return out;
}
/** gives every event that belongs to a thing on a map its side and distance (changes the events) */
export function placeEvents(events, maps) {
  let placed = 0;
  for (const e of events) {
    if (/^(bed:|move:|cut|riser|sub|tail|textpop|detail)/.test(e.kind)) continue; const m = maps.find((x) => e.t >= x.start - 0.01 && e.t < x.start + x.dur); if (!m) continue; const t = e.t - m.start;
    const x = m.things.filter((q) => (q.vehicle ? /^vehicle:/.test(e.kind) : true) && Math.abs(q.t - t) < 0.5).sort((a, b) => Math.abs(a.t - t) - Math.abs(b.t - t))[0]; if (!x) continue;
    const at = [], len = x.vehicle ? Math.min(e.dur ?? x.dur, m.dur - t) : 0; for (let k = 0; k <= len + 1e-9; k += 0.25) { const q = x.at(t + k); if (q) at.push([+k.toFixed(2), ...Object.values(heardAt(q[0], q[1], m.zoom(t + k)))]); if (!len) break; }
    if (!at.length) continue; placed++; e.pan = at.length > 1 ? at.map(([k, p]) => [k, p]) : at[0][1]; e.far = at.length > 1 ? at.map(([k, , f]) => [k, f]) : at[0][2];
  }
  return placed;
}
/** backgrounds of a map scene that follow the camera height; ground = what is heard down there. Curves are [second of the video, gain] */
export function airOf(m, ground) {
  const curve = (key) => { const l = []; for (let t = 0; t <= m.dur + 1e-9; t += 0.2) { const g = airAt(m.zoom(Math.min(t, m.dur)))[key], z = l.at(-1); if (!z || Math.abs(z[1] - g) > 0.02 || t + 0.2 > m.dur) l.push([+(m.start + t).toFixed(2), g]); } return l; };
  const out = [{ t: m.start, kind: 'bed:wind', dur: m.dur, curve: curve('wind') }], g = curve('ground'); if (g.some(([, x]) => x > 0.03)) out.push({ t: m.start, kind: ground === 'bed:wind' ? 'bed:forest' : ground, dur: m.dur, curve: g }); return out;
}
/** second of the biggest moment: the word that was named, else what the music takes for it, else null */
export const hushTime = (field, { events, starts, total, wordTime }) => { if (field && typeof field === 'object' && (field.word || field.t !== undefined)) return field.t !== undefined ? Number(field.t) : wordTime(field); return biggest(bigMoments(events, starts, total), total)?.t ?? null; };
/** takes out what sounds in the silence and right after it, and puts one deep soft hit there */
export function hushEvents(events, T) {
  const loud = /^(hit|boom|sub|tail|ding|riser|thud|stamp|drum|crack)$/, out = events.filter((e) => e.kind.startsWith('bed:') || !(e.t > T - HUSH - 0.05 && e.t < T - 0.03) && !(loud.test(e.kind) && e.t >= T - 0.03 && e.t < T + 0.35));
  out.push({ t: T, kind: 'sub', gain: 1.15, own: true, hush: true }); return out;
}
/** everything that is still sounding is cut out for the silence; the music is not touched here, it only steps back (musicfit.mjs) */
export function hushEntries(entries, T) { for (const e of entries) if (e.role === 'sfx' && e.start < T - 0.03 && e.start + (e.duration ?? 6) > T - HUSH) e.dips = [...(e.dips ?? []), { from: +(T - HUSH + 0.05).toFixed(3), to: +(T - 0.05).toFixed(3), gain: 0, edge: 0.05, why: 'hush' }]; }
