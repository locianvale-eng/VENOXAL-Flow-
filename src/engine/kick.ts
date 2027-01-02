/**
 * Camera rhythm "kick and settle": every move starts fast (half speed after 0.27 s), has one peak, lands softly (0.9 s wide at half
 * speed) and then creeps on at a tenth of the peak speed until the next one. Moves start on spoken words, 1.5 to 3 s apart, and
 * two of the same kind never follow each other. Long flights are cut into such moves too. Pure functions, no browser code.
 */
import { rnd } from './mapCamera';

/** length of one move in seconds without the creeping after it */
export const KICK_LEN = 1.7;
/** speed of the creeping, as a part of the peak speed */
export const CREEP = 0.1;
const P = 1.62, Q = 2.4, N = 512, FADE = 0.35, c01 = (x: number) => Math.max(0, Math.min(1, x));
// speed u^P (1-u)^Q with its peak at 1; AREA: area up to every point, in seconds
const TOP = Math.pow(P / (P + Q), P) * Math.pow(Q / (P + Q), Q), AREA = (() => { const a = [0]; let s = 0; for (let i = 1; i <= N; i++) { const u = (i - 0.5) / N; s += (Math.pow(u, P) * Math.pow(1 - u, Q)) / TOP / N; a.push(s * KICK_LEN); } return a; })();
const areaAt = (t: number) => { const p = c01(t / KICK_LEN) * N, i = Math.min(N - 1, Math.floor(p)); return AREA[i] + (AREA[i + 1] - AREA[i]) * (p - i); };
/** integral of a smoothstep that runs over `w` seconds */
const rise = (t: number, w: number) => { const x = c01(t / w); return w * (x * x * x - (x * x * x * x) / 2) + Math.max(0, t - w); };
const way = (t: number, gap: number) => areaAt(t) + CREEP * (rise(t - 0.45, 0.7) - rise(t - Math.max(gap, 1.2), FADE));
/** how far a move has come `t` seconds after its start (0..1), when the next one starts `gap` seconds after it; len = its own length (natural.ts) */
export function kick(t: number, gap: number, exact = false, len = KICK_LEN): number {
  if (t <= 0) return 0; if (len !== KICK_LEN) { if (exact) return c01(areaAt((t / len) * KICK_LEN) / AREA[N]); const q = len / KICK_LEN, g = Math.max(gap, 1.2), end = Math.max(g + FADE, len), w = (x: number) => q * areaAt(x / q) + CREEP * (rise(x - 0.45 * q, 0.7 * q) - rise(x - Math.max(g, 1.1 * q), FADE)); return t >= end ? 1 : w(t) / w(end); }
  if (exact) return c01(areaAt((t / Math.max(0.3, gap)) * KICK_LEN) / AREA[N]);   // has to be there, and stand, when `gap` is over
  const end = Math.max(gap, 1.2) + FADE; return t >= Math.max(end, KICK_LEN) ? 1 : way(t, gap) / way(Math.max(end, KICK_LEN), gap);
}

export interface Beats { /** second in the scene and weight (1 = name, number or long word) of every spoken word */ words?: [number, number][]; /** seconds since the last move of the scene before */ since?: number }
export interface KickWindow { from: number; to: number; /** its own length (natural motion): one move, however long */ len?: number; /** camera key it leads to; -1 = flight or ride along a line; -2 = comes to a moving object, -3 = leaves it */ key: number }
export interface KickMove { t: number; /** its own length */ len?: number; /** seconds to the next move */ gap: number; /** index into the windows, or -1 for a move of its own */ win: number; /** for a long window: the part of it that this move covers */ from?: number; to?: number }
/** story words -> beats. A name, a number or a long word carries a move better than "the" */
export function beatsOf(words: { text: string; start: number }[], since?: number): Beats {
  return { words: words.map((w, i) => [+w.start.toFixed(3), /\d/.test(w.text) || (/^\p{Lu}/u.test(w.text) && i > 0 && !/[.?!]["')]*$/.test(words[i - 1].text)) ? 1 : w.text.replace(/[^\p{L}]/gu, '').length >= 6 ? 0.7 : 0] as [number, number]), ...(since !== undefined ? { since: +since.toFixed(3) } : {}) };
}
/** when the moves of a scene start. Moves the camera has to make anyway (`windows`) keep their place; the rest goes on words */
export function planKicks(windows: KickWindow[], end: number, o: { beats?: Beats; seed?: number; /** no moves of its own, and the last window ends exactly */ still?: boolean } = {}): KickMove[] {
  const words = (o.beats?.words ?? []).filter(([t]) => t >= 0), seed = o.seed ?? 0, out: Omit<KickMove, 'gap'>[] = []; let n = 0;
  const on = (a: number, b: number, want: number) => { let best = want, cost = Infinity; for (const [t, w] of words) if (t >= a - 1e-6 && t <= b + 1e-6) { const c = Math.abs(t - want) - 0.4 * w; if (c < cost) { cost = c; best = t; } } return best; };
  // since a cut there is a new picture: its first move comes soon
  let prev = o.beats?.since === undefined ? -2.1 : -Math.min(3, o.beats.since);
  const fill = (to: number, last: boolean) => {
    if (o.still) return;
    for (;;) {
      const a = Math.max(0, prev + 1.5), b = last ? Math.max(a, prev + 3) : Math.min(prev + 3, to - 1.5); if (last ? a > to : to - prev <= 3 || b < a) return;
      const t = on(a, b, Math.min(b, Math.max(a, prev + 1.85 + 0.7 * rnd(seed, 40 + n)))); if (t > (last ? to - 0.6 : to)) return; out.push({ t, win: -1 }); prev = t; n++;
    }
  };
  [...windows].map((w, i) => ({ ...w, i })).sort((x, y) => x.from - y.from).forEach((w) => {
    const L = w.to - w.from; if (L <= 0.02) return;
    if (w.len) { const t = w.from <= 0.01 ? 0 : on(w.from - 0.25, w.from + 0.3, w.from); fill(t, false); out.push({ t, win: w.i, from: 0, to: 1, len: w.len }); prev = Math.max(t, t + w.len - 1.3); n++; return; }
    if (L <= 2.4 || w.key < -1) { const want = Math.max(w.from, w.to - 1.5), t0 = on(Math.max(w.from, want - 0.35), want + 0.3, want), t = out.length && out.at(-1)!.win >= 0 && t0 - prev < 1.2 ? prev : t0; fill(t, false);   // two things at almost the same time are one move
      out.push({ t, win: w.i, from: 0, to: 1 }); prev = t; n++; return; }
    const first = on(w.from, w.from + 0.3, w.from); fill(first, false); const at = [first];
    while (w.to - at.at(-1)! > 3) { const p = at.at(-1)!, b = Math.min(p + 2.8, w.to - 1.5); at.push(on(p + 1.5, b, Math.min(b, p + 1.8 + 0.6 * rnd(seed, 60 + n++)))); }
    at.forEach((t, k) => out.push({ t, win: w.i, from: k ? (t - w.from) / L : 0, to: k < at.length - 1 ? (at[k + 1] - w.from) / L : 1 })); prev = at.at(-1)!; n++;
  });
  fill(end, true); out.sort((a, b) => a.t - b.t);
  const stop = windows.length ? Math.max(...windows.map((w) => w.to)) : 0;
  return out.map((m, i) => ({ ...m, gap: +((out.find((x) => x.t > m.t + 1e-6)?.t ?? (o.still && stop > m.t ? stop : m.t + 2.4)) - m.t).toFixed(4) }));
}

/** what a move of its own adds to the camera: zoom steps, shift in picture widths, degrees */
export interface Pose5 { z: number; x: number; y: number; b: number; p: number }
export const ZERO: Pose5 = { z: 0, x: 0, y: 0, b: 0, p: 0 };
export type KickKind = 'push' | 'pull' | 'pan' | 'turn' | 'side' | 'fly';
export interface ChosenMove extends KickMove { kind: KickKind; to5: Pose5 }
/** how big a step looks; 1 = clearly seen */
const size = (a: Pose5, b: Pose5) => Math.abs(a.z - b.z) / 0.28 + Math.hypot(a.x - b.x, a.y - b.y) / 0.11 + Math.abs(a.b - b.b) / 7 + Math.abs(a.p - b.p) / 26;
export interface ChooseOptions { seed?: number; /** false: globe and world map, never tilt or turn */ tilt: boolean; /** world map: never show more than the whole world */ world?: boolean; /** pitch the camera has without the moves */ pitch: (t: number) => number; /** how far the picture shifts between two poses at time t, in picture widths */ shift?: (a: Pose5, b: Pose5, t: number) => number; /** is the spoken object safe with these extras at time t? */ safe: (to: Pose5, t: number) => boolean; still?: boolean; /** living camera (living.ts): more and bigger zooms, the turning comes from there */ living?: boolean }
/** picks the kind and size of every move so that no kind comes twice in a row and what is spoken about stays in the safe area */
export function chooseKicks(plan: KickMove[], o: ChooseOptions): ChosenMove[] {
  const seed = o.seed ?? 0; let at = ZERO, last: KickKind | null = null, lastSide = -9, sign = rnd(seed, 3) < 0.5 ? 1 : -1;
  return plan.map((m, i) => {
    const r = (k: number) => rnd(seed, 200 + i * 9 + k), when = [m.t + 0.85, m.t + m.gap];
    if (m.win >= 0) { const swing = o.tilt && !o.still && (m.from ?? 0) > 0 ? (3 + 5 * r(1)) * (sign = -sign) : 0; at = { ...ZERO, b: swing }; last = 'fly'; return { ...m, kind: 'fly' as const, to5: at }; }
    const tilted = o.pitch(m.t + m.gap) > 34, kinds: KickKind[] = o.tilt ? ['push', 'pull', 'pan', 'turn', 'side'] : ['push', 'pull', 'pan'], keep = 0.45;
    const make = (kind: KickKind, s: number, d: number): Pose5 => {
      const j = (0.85 + 0.3 * r(2)) * s, big = o.living && o.tilt ? 1.4 : 1, base = { z: at.z * keep, x: at.x * keep, y: at.y * keep, b: at.b * keep, p: at.p * keep };
      const q = kind === 'push' ? { ...base, z: 0.8 * j * big } : kind === 'pull' ? { ...base, z: (o.tilt ? -0.7 : -0.3) * j * (big > 1 ? 0.8 : 1) } : kind === 'pan' ? { ...base, x: 0.31 * j * d, y: 0.09 * j * (r(3) < 0.5 ? 1 : -1) } : kind === 'turn' ? { ...base, b: Math.min(10, 9.5 * j) * d, z: (at.z > 0.1 ? -0.4 : 0.5) * j } : { ...base, p: (tilted ? -22 : 46) * j, b: Math.min(10, 8 * j) * d, z: (at.z > 0.25 ? -0.1 : 0.55) * j };
      if (o.world) { q.z = Math.max(0, q.z); const room = 0.5 * (1 - 2 ** -q.z); q.x = Math.max(-room, Math.min(room, q.x)); q.y = Math.max(-room, Math.min(room, q.y)); } return q;
    };
    const order = kinds.filter((k) => k !== last && !(k === 'side' && i - lastSide < 4)).map((k, n) => ({ k, w: r(4 + (n % 4)) + (k === 'side' && i - lastSide > 5 ? -0.3 : 0) - (o.living && (k === 'push' || k === 'pull') ? 0.45 : 0) })).sort((a, b) => a.w - b.w).map((x) => x.k);
    let best: { kind: KickKind; to: Pose5; v: number } | null = null; sign = -sign;
    for (const s of [1, 0.8, 0.6, 0.4]) { for (const kind of order) { for (const d of kind === 'push' || kind === 'pull' ? [1] : [sign, -sign]) { const to = make(kind, s, d), v = o.shift ? o.shift(at, to, m.t + 1) / 0.24 : size(at, to); if (!when.every((t) => o.safe(to, t))) continue; if (v >= 0.9) { best = { kind, to, v }; break; } if (!best || v > best.v) best = { kind, to, v }; } if (best && best.v >= 0.9) break; } if (best && best.v >= 0.9) break; }
    // nothing fits: back towards the framing the scene asked for, which shows everything
    if (!best || best.v < 0.25) { const kind: KickKind = o.tilt && last !== 'turn' ? 'turn' : last === 'pull' ? 'push' : 'pull'; best = { kind, to: kind === 'turn' ? { ...ZERO, b: 7 * sign } : kind === 'pull' ? { ...ZERO, z: o.world ? 0 : -0.12 } : { ...ZERO, z: 0.1 }, v: 1 }; }
    at = best.to; last = best.kind; if (last === 'side') lastSide = i; return { ...m, kind: best.kind, to5: at };
  });
}
/** the slow creeping of a scene before its first move: zoom steps per second */
const INTRO = 0.07;
/** the extras at time t: every move carries the camera from the pose before to its own; overlapping moves simply add up */
export function extrasAt(moves: ChosenMove[], t: number, exact = false): Pose5 {
  const o = { ...ZERO }, first = moves[0]?.t ?? Infinity; let a = ZERO; if (!exact) o.z = INTRO * (Math.max(0, t) - rise(t - first, 0.6));
  for (const m of moves) { if (t <= m.t) break; const k = kick(t - m.t, m.gap, exact, m.len), b = m.to5; if (a !== b) { o.z += (b.z - a.z) * k; o.x += (b.x - a.x) * k; o.y += (b.y - a.y) * k; o.b += (b.b - a.b) * k; o.p += (b.p - a.p) * k; } a = b; } return o;
}
/** how much of window `win` is done at time t (0..1) */
export function windowAt(moves: KickMove[], win: number, t: number, exact = false): number { let u = 0; for (const m of moves) if (m.win === win && t > m.t) u += ((m.to ?? 1) - (m.from ?? 0)) * kick(t - m.t, m.gap, exact, m.len); return u; }

/** windows of the camera keys of a map scene, from their times only (so the story tool can plan without a browser) */
export function keyWindows(keys: { t: number; dur?: number; ease?: string; through?: boolean }[]): KickWindow[] { let stop = keys[0]?.t ?? 0; return keys.flatMap((k, i) => { if (!i || k.through) return []; const from = Math.max(stop, k.t - (k.dur ?? (k.ease === 'kick' ? 0.9 : Infinity))); stop = k.t; return [{ from, to: k.t, key: i }]; }); }
/** a flight that goes on from the camera of the scene before: it goes to its first point at once, and is there after at most 1.5 s */
export function afterFlight<T extends { t: number; dur?: number; through?: boolean; hold?: boolean }>(keys: T[], first: T): T[] {
  if (keys.length < 2) return [first, ...keys.map((k) => ({ ...k, t: Math.max(k.t, 1.5) }))]; const next = keys.slice(1).find((k) => !k.through)!, go = next.hold ? next.t : next.dur !== undefined ? next.t - next.dur : next.t * 0.45, t = +Math.max(keys[0].t, Math.min(1.5, Math.max(go, next.t * 0.4))).toFixed(3);
  return t < 0.35 ? [first, ...keys.slice(1)] : [first, { ...keys[0], t }, ...keys.slice(1).filter((k) => !((k.hold || k.through) && k.t <= t + 0.05))];
}
/** camera times when a scene goes on from the camera of the scene before */
export function afterKeys<T extends { t: number; dur?: number; ease?: any }>(keys: T[], first: T, dur: number): T[] {
  if (keys.length > 1 && keys[0].t <= 0) return [first, ...keys.slice(1)]; const k = keys[0], go = Math.min(1.5, dur * 0.45, keys[1] ? keys[1].t * 0.6 : 99), t = Math.max(k.t, go); return [first, { ...k, t, ease: 'kick', dur: t - 0.05 }, ...keys.slice(1)];
}
/** when the camera goes with the first thing that moves on a route: [start, length] or null */
export function followTime(spec: any): [number, number, number] | null { if (spec.follow === false || spec.motion === 'still' || spec.view === 'world') return null; const i = (spec.routes ?? []).findIndex((x: any) => (x.vehicle ?? 'plane') !== 'none' && (x.dur ?? 2.6) >= 1.4); return i < 0 ? null : [spec.routes[i].t ?? 0.6, spec.routes[i].dur ?? 2.6, i]; }
export const rideTime = (spec: any, dur: number): [number, number] => { const t = spec.ride?.t ?? 0.8; return [t, spec.ride?.dur ?? Math.max(1.5, dur - t - 1.6)]; };
/** everything the camera of a map scene has to do, as windows. `keys` = its camera keys (already joined to the scene before) */
export function mapWindows(spec: any, keys: { t: number; dur?: number; ease?: string }[], dur: number): KickWindow[] {
  if (spec.flight) return keyWindows(keys);
  const out = keyWindows(keys); if (spec.ride) { const [t, d] = rideTime(spec, dur); out.push({ from: t, to: t + d, key: -1 }); return out; }
  const f = followTime(spec); if (f) out.push({ from: Math.max(0, f[0] - 0.25), to: f[0] + 1.25, key: -2 }, { from: f[0] + f[1] * 0.86, to: f[0] + f[1] * 0.86 + 1.5, key: -3 }); return out;
}
/** the plan of one map spec without a browser (story.mjs: report and the seconds between scenes) */
export function planOfSpec(spec: any, dur: number): KickMove[] { let keys = [...(spec.camera?.length ? spec.camera : [{ t: 0 }])].sort((a: any, b: any) => a.t - b.t); if ((spec.after || spec.from) && spec.view !== 'world') keys = spec.flight ? afterFlight(keys, { t: 0 }) : afterKeys(keys, { t: 0 }, dur); return planKicks(mapWindows(spec, keys, dur), dur, { beats: spec.beats, seed: spec.seed, still: spec.motion === 'still' }); }
/** moves per minute and the longest time without one, over all scenes with the rhythm; `scenes` in the order of the video */
export function kickReport(scenes: { start: number; dur: number; moves: KickMove[] }[]): { moves: number; perMinute: number; longest: number; at: number } {
  let n = 0, longest = 0, at = 0, time = 0, last: number | null = null, end = -1;
  for (const s of scenes) { const ts = [...new Set(s.moves.map((m) => m.t))].map((t) => s.start + t).filter((t) => t < s.start + s.dur); time += s.dur; n += ts.length; if (last === null || s.start > end + 0.05) last = s.start; for (const t of [...ts, s.start + s.dur]) { if (t - last > longest) { longest = t - last; at = last; } if (t < s.start + s.dur) last = t; } end = s.start + s.dur; }
  return { moves: n, perMinute: time ? +((n / time) * 60).toFixed(1) : 0, longest: +longest.toFixed(2), at: +at.toFixed(2) };
}
