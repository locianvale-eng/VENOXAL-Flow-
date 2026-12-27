/**
 * Works out spec.guided for one map scene (see guide.ts) from its camera, before anything is drawn. No browser needed.
 * `Before` is what the scene before left behind, so that the eye and the continent are followed over the whole video.
 */
import { geoContains } from 'd3-geo';
import type { Cam } from './mapCamera';
import { busiest, COMFORT, comfortWarp, continentOf, guideOn, readSeconds, steps, turnsBack, warped, WINDOW, wordsFor, wordsIn, type Guided, type LL, type Step } from './guide';
import { planMap, type MapSpec } from './scenes/mapScene';
import { countriesAt, type AreaFeature } from './scenes/places';
import { visible } from './scenes/baseMap';
import { shortName } from './scenes/places';

export interface Thing { id: string; t: number; until?: number; name: string; at: LL; /** screen place as a part of the picture, at its own second */ x: number; y: number }
export interface Before { cam?: Cam; /** last thing that came, and how long before this scene */ thing?: { at: LL; ago: number }; a2?: string; at?: LL; /** the rest of the picture was a little darker at its end */ veil?: boolean }
export interface Note { t: number; part: string; level: 'bad' | 'note'; text: string }
export interface GuideResult { guided: Guided; notes: Note[]; path: Thing[]; end: Before; load: number; cam: (t: number) => Cam }

const MINI = 3.2, DIVE = Math.log2(10);
const landAt = (p: LL): AreaFeature | undefined => { const q: LL = [((p[0] + 540) % 360) - 180, p[1]]; return visible(countriesAt('mid'), [q[0], q[1], q[0], q[1]]).find((f) => geoContains(f as never, q)); };
const same = (a: LL, b: LL) => Math.abs(((a[0] - b[0] + 540) % 360) - 180) + Math.abs(a[1] - b[1]) < 0.6;

/** zooms in one direction; `to` = nearly there, the slow creep after it does not count */
export function dives(s: Step[]): { from: number; to: number; dz: number }[] {
  const out: { from: number; to: number; dz: number }[] = []; let cur: { from: number; to: number; dz: number } | null = null; const dt = s.length > 1 ? s[1].t - s[0].t : 1;
  for (const x of s) { const v = x.v[0] / dt; if (Math.abs(v) < 0.18) { if (cur) out.push(cur); cur = null; continue; } if (!cur || Math.sign(v) !== Math.sign(cur.dz)) { if (cur) out.push(cur); cur = { from: x.t - dt, to: x.t, dz: 0 }; } cur.dz += x.v[0]; cur.to = x.t; }
  if (cur) out.push(cur); return out.filter((z) => Math.abs(z.dz) > 0.6).map((z) => { let sum = 0; const x = s.find((q) => q.t > z.from && q.t <= z.to + 1e-9 && Math.abs((sum += q.v[0])) >= Math.abs(z.dz) * 0.94); return { ...z, to: x?.t ?? z.to }; });
}
/** things that carry a place, in the order in which they come */
export function things(spec: MapSpec): { id: string; t: number; until?: number; name: string; ref: string | LL }[] {
  const out: ReturnType<typeof things> = [];
  (spec.highlights ?? []).forEach((h, i) => out.push({ id: `h${i}`, t: Math.max(h.t ?? 0, h.said ?? 0), until: h.until, name: String(h.place), ref: h.place }));
  (spec.pins ?? []).forEach((p, i) => out.push({ id: `p${i}`, t: Math.max(p.t ?? 0.4, p.said ?? 0), until: p.until, name: typeof p.at === 'string' ? p.at : String(p.label || 'place'), ref: p.at }));
  (spec.elements ?? []).forEach((e, i) => { if (e.hidden) return; const ref = e.at ?? e.place ?? e.places?.[0] ?? (e.type === 'arrow' || e.type === 'ruler' ? e.to : undefined) ?? e.country; if (ref !== undefined && !['year', 'years', 'countdown', 'photos', 'people'].includes(e.type) && !(typeof ref === 'number')) out.push({ id: `e${i}`, t: e.t ?? 0.4, until: e.until, name: `${e.type} ${Array.isArray(ref) ? '' : ref}`.trim(), ref }); });
  return out.filter((x) => Number.isFinite(x.t)).sort((a, b) => a.t - b.t);
}
/** seconds in which the camera goes with something that moves (it must not be shifted against it) */
function fixedParts(spec: MapSpec, dur: number): [number, number][] {
  const out: [number, number][] = (spec.track ?? []).map((x) => [x.t - 0.5, (x.until ?? x.t + x.dur) + 0.8]); if (spec.ride) out.push([0, dur]);
  if (spec.follow !== false && spec.motion !== 'still') for (const r of spec.routes ?? []) if ((r.vehicle ?? 'plane') !== 'none' && (r.dur ?? 2.6) >= 1.4) out.push([(r.t ?? 0.6) - 0.7, (r.t ?? 0.6) + (r.dur ?? 2.6) * 1.25 + 0.4]); return out;
}
/** `spec.guide` says which parts are on; nothing of the spec is changed but texts that would be gone too early (part "read") */
export async function guideScene(spec: MapSpec, W: number, H: number, dur: number, before: Before = {}, /** seconds in which a sentence ends */ ends: number[] = []): Promise<GuideResult> {
  const g = spec.guide, guided: Guided = {}, notes: Note[] = [], say = (t: number, part: string, text: string, level: Note['level'] = 'note') => notes.push({ t: +t.toFixed(2), part, level, text });
  delete spec.guided; const start = spec.after && before.cam ? { cam: before.cam } : null; let plan = await planMap(spec, W, H, dur, start), s = steps(plan.cam, dur);
  // ---- comfort: the camera first, everything else is worked out on the calm one
  const zoomIns = dives(s).filter((z) => z.dz >= DIVE);
  if (guideOn(g, 'comfort') || guideOn(g, 'where')) {
    // calm, but never late: a place comes at most half a second later into the picture than without the guide
    const plain = plan, spots = things(spec).filter((x) => x.t < dur).map((x) => ({ t: x.t, at: plain.spot(x.ref) })).filter((x): x is { t: number; at: LL } => !!x.at), shown = (p: LL, t: number) => { const q = plain.view(t).at(p); return !!q && q[0] > 0 && q[0] < W && q[1] > 0 && q[1] < H; };
    const first = (x: { t: number; at: LL }, f: (t: number) => number) => { let t = x.t; while (t < dur && !shown(x.at, f(t))) t += 0.1; return t; }, due = spots.map((x) => first(x, (t) => t)), inTime = (w: [number, number][]) => spots.every((x, i) => due[i] >= dur || first(x, (t) => warped(w, t)) <= due[i] + 0.55);
    const ask = (budget: number) => comfortWarp(s, { dur, fixed: fixedParts(spec, dur), holds: guideOn(g, 'where') ? zoomIns.map((z) => z.from + 0.1) : [], budget: guideOn(g, 'comfort') ? budget : Infinity });
    let w = ask(COMFORT); for (let k = 1.25; w && !inTime(w) && k < 3; k *= 1.25) w = ask(COMFORT * k);
    if (w && inTime(w)) { guided.warp = w; spec.guided = { warp: w }; plan = await planMap(spec, W, H, dur, start); s = steps(plan.cam, dur); delete spec.guided; }
  }
  const top = busiest(s); if (guideOn(g, 'comfort')) { if (top.load > COMFORT * 1.15) say(top.t, 'comfort', `the picture moves ${top.load.toFixed(1)} units within ${WINDOW} s, comfortable is ${COMFORT}: give the scene more time or a smaller zoom`); for (const t of turnsBack(s)) if (!fixedParts(spec, dur).some(([a, b]) => t > a && t < b)) say(t, 'comfort', 'the camera still turns back at once: more time between the two moves'); }
  const at = (p: LL, t: number): [number, number] | null => plan.view(t).at(p), inside = (q: [number, number] | null, m = 0) => !!q && q[0] > W * m && q[0] < W * (1 - m) && q[1] > H * m && q[1] < H * (1 - m), centre = (t: number): LL => { const c = plan.cam(t); return [c.lon, c.lat]; };
  if (guideOn(g, 'path')) for (const [l, first] of [[spec.highlights ?? [], 0], [spec.pins ?? [], 0.4]] as const) for (const x of l as { t?: number; until?: number; said?: number; place?: string; at?: string | LL }[]) { // what has no spoken word waits until the camera is there
    const p = plan.spot((x.place ?? x.at)!); let t = x.t ?? first; if (!p || x.said !== undefined || t >= dur || inside(at(p, t))) continue; while (t < dur - 1.4 && !inside(at(p, t))) t += 0.1; if (t < dur - 1.4) { const d = t - (x.t ?? first); x.t = +t.toFixed(3); if (x.until !== undefined) x.until = +(x.until + d).toFixed(3); }
  }
  const list = things(spec).filter((x) => x.t < dur - 0.1).map((x) => ({ ...x, at: plan.spot(x.ref) })).filter((x): x is typeof x & { at: LL } => !!x.at);
  // ---- where: ring before the dive, something known after it
  let a2 = before.a2, last = before.at; const landings: { t: number; p: LL; from: number }[] = [];
  for (const z of dives(s)) if (z.dz >= 1.5) landings.push({ t: Math.min(dur, z.to), p: centre(Math.min(dur, z.to)), from: z.from });
  if (guideOn(g, 'where')) for (const z of dives(s).filter((x) => x.dz >= DIVE)) {
    const target = centre(z.to), q = at(target, z.from + 0.2); if (inside(q, 0.02) && !list.some((x) => same(x.at, target) && x.t < z.from + 0.25 && (x.until ?? dur) > z.from + 0.5)) (guided.rings ??= []).push({ at: target, t: +z.from.toFixed(2), until: +Math.min(z.from + 1.1, z.to).toFixed(2) });
    const land = Math.min(dur - 0.05, z.to), marked = list.find((x) => x.t <= land + 1 && (x.until ?? dur) > land + 0.6 && inside(at(x.at, Math.min(dur, land + 0.4)), 0.04)); if (marked || dur - land < 0.8) continue;
    const v = plan.view(land), seen = new Map<string, number>(); let n = 0; for (const x of [0.1, 0.3, 0.5, 0.7, 0.9]) for (const y of [0.12, 0.27, 0.42, 0.57, 0.72, 0.87]) { const ll = v.ground(x * W, y * H); if (!Number.isFinite(ll[0]) || Math.abs(ll[1]) > 88) continue; n++; const k = landAt(ll)?.properties.a2 ?? 'sea'; seen.set(k, (seen.get(k) ?? 0) + 1); }
    const near = plan.cam(land).zoom > 9.3, share = [...seen].filter(([, k]) => k >= n * 0.12).map(([k]) => k); if (share.length >= 2 && (!near || share.includes('sea'))) continue;   // a coast or a border is on the picture (close to the ground borders are not drawn)
    const f = landAt(target), name = [...(spec.camera ?? [])].reverse().map((k) => k.at).find((k): k is string => typeof k === 'string' && !!plan.spot(k) && same(plan.spot(k)!, target)), country = f && shortName(f.properties.a2, f.properties.name), text = name && country && name !== country ? `${name}, ${country}` : name ?? country;
    if (text) (guided.signs ??= []).push({ at: target, text, a2: f?.properties.a2, t: +(land - 0.15).toFixed(2), until: +Math.min(dur, land + Math.max(1.6, readSeconds(text) + 0.4)).toFixed(2) }); else say(land, 'where', 'after this dive nothing known is on the picture (open sea): add a pin with a name');
  }
  // ---- another continent: the small globe
  for (const l of landings) { const f = landAt(l.p), to = continentOf(f?.properties.a2), from = continentOf(a2); if (!to) continue; if (from && last && from !== to && guideOn(g, 'mini') && plan.cam(l.t).zoom > MINI) { const t = Math.max(0, l.t - 0.9); (guided.mini ??= []).push({ from: last, to: l.p, t: +t.toFixed(2), until: +Math.min(dur, t + 1.5).toFixed(2) }); } a2 = f?.properties.a2; last = l.p; }
  if (!landings.length && plan.cam(dur).zoom > MINI) { const p = centre(dur), f = landAt(p), to = continentOf(f?.properties.a2), from = continentOf(a2); if (to && from && last && to !== from && guideOn(g, 'mini') && dur > 1.6) { let t = 0.1; while (t < dur - 1.6 && !inside(at(p, t + 0.4), 0.05)) t += 0.1; (guided.mini ??= []).push({ from: last, to: p, t: +t.toFixed(2), until: +(t + 1.5).toFixed(2) }); } if (to) { a2 = f?.properties.a2; last = p; } }
  // ---- path of the eye
  const path: Thing[] = [], far = Math.max(W, H) / 3; let was: { at: LL; t: number } | null = before.thing && spec.after ? { at: before.thing.at, t: -before.thing.ago } : null;
  const busy = (t: number) => (spec.routes ?? []).some((r) => t > (r.t ?? 0.6) - 0.1 && t < (r.t ?? 0.6) + (r.dur ?? 2.6) + 0.3) || (spec.track ?? []).some((x) => t > x.t && t < x.t + x.dur + 0.3);
  for (const x of list) {
    const q = at(x.at, x.t); if (!inside(q, -0.05)) { let t = x.t; while (t < dur && !inside(at(x.at, t))) t += 0.1; if (guideOn(g, 'path') && !x.id.startsWith('e')) say(x.t, 'path', `${x.name} comes at ${x.t.toFixed(1)} s, but its place is ${t < dur ? `only in the picture from ${t.toFixed(1)} s on: say it later, or let the camera start nearer` : 'not in the picture in this scene'}`, 'bad'); continue; } path.push({ id: x.id, t: x.t, until: x.until, name: x.name, at: x.at, x: +(q![0] / W).toFixed(4), y: +(q![1] / H).toFixed(4) });
    if (guideOn(g, 'path') && was && x.t - was.t < 5 && x.t - was.t > 0.25 && !busy(x.t)) { const p = at(was.at, x.t); if (inside(p, -0.1) && Math.hypot(p![0] - q![0], p![1] - q![1]) > far) (guided.leads ??= []).push({ from: was.at, to: x.at, t: +Math.max(was.t + 0.1, x.t - 0.38).toFixed(3), until: +(x.t + 0.05).toFixed(3) }); }
    was = { at: x.at, t: x.t };
  }
  // ---- one star at a time
  if (guideOn(g, 'star') && !(spec.focus && spec.focus > 0) && !spec.values) {
    const groups: { items: string[]; t: number; until: number }[] = []; for (const x of list) { if (!inside(at(x.at, x.t + 0.2), -0.02) || busy(x.t + 0.5) || spec.ride) continue; const o = groups.at(-1); if (o && x.t - o.t < 0.6) { o.items.push(x.id); continue; } groups.push({ items: [x.id], t: x.t, until: Math.min(Math.max(x.t + 2.2, ends.find((e) => e > x.t + 0.05) ?? 0), x.until ?? Infinity, dur) }); }
    guided.stars = groups.filter((x) => x.until - x.t >= 0.7 && x.items.length <= 6).map((x) => ({ items: x.items, t: +x.t.toFixed(3), until: +x.until.toFixed(3) })); if (!guided.stars.length) delete guided.stars; else guided.veil = before.veil && spec.after ? -1 : guided.stars[0].t;
  }
  if (guideOn(g, 'read')) reading(spec, dur, say);
  const end = path.at(-1); return { guided, notes, path, load: top.load, cam: plan.cam, end: { cam: plan.cam(dur), a2, at: last, veil: guided.veil !== undefined, thing: end ? { at: end.at, ago: dur - end.t } : before.thing && spec.after ? { at: before.thing.at, ago: before.thing.ago + dur } : undefined } };
}
/** texts that would be gone too early stay longer; without room for that the second line goes, never the pace */
function reading(spec: MapSpec, dur: number, say: (t: number, part: string, text: string, level?: Note['level']) => void): void {
  let hold = 0; const one = (x: any, t: number, said: number | undefined, text: string, sub: string | undefined, drop: () => void) => {
    if (!text) return; if (t >= dur - 0.2) return say(Math.min(t, dur), 'read', `"${text}" comes at ${t.toFixed(1)} s, but the scene ends at ${dur.toFixed(1)} s`, 'bad'); const from = Math.max(t, said ?? 0) + 0.3, need = (d?: string) => readSeconds(d ? `${text} ${d}` : text); let want = need(sub); const end = Math.min(x.until ?? Infinity, dur);
    if (end - from < want && x.until !== undefined && x.until < dur) { x.until = +Math.min(dur, from + want).toFixed(3); say(t, 'read', `"${text}" now stays until ${x.until.toFixed(1)} s, so that it can be read`); }
    const have = Math.min(x.until ?? Infinity, dur) - from; if (have < want && sub) { drop(); want = need(); say(t, 'read', `the second line "${sub}" is left out: only ${Math.max(0, have).toFixed(1)} s to read it`); }
    if (have < want - 0.05 && spec.handsOver !== true) say(t, 'read', `"${text}" stands only ${Math.max(0, have).toFixed(1)} s: at most ${wordsFor(have)} words fit, it has ${wordsIn(text)}`, 'bad'); hold = Math.max(hold, Math.min(want, have)); };
  for (const h of spec.highlights ?? []) if (h.label !== false) one(h, h.t ?? 0, h.said, typeof h.label === 'string' ? h.label : String(h.place), h.value, () => { delete h.value; });
  for (const p of spec.pins ?? []) if (p.label !== false && !p.change) one(p, p.t ?? 0.4, p.said, typeof p.label === 'string' ? p.label : typeof p.at === 'string' ? p.at : '', p.sub, () => { delete p.sub; });
  for (const e of spec.elements ?? []) { const text = e.type === 'name' ? e.text ?? (typeof e.at === 'string' ? e.at : '') : e.type === 'card' || e.type === 'drop' ? e.text : e.label; if (typeof text === 'string') one(e, e.t ?? 0.4, undefined, text, typeof e.sub === 'string' ? e.sub : undefined, () => { delete e.sub; }); }
  if (hold > (spec.labelHold ?? 2) && spec.labelHold !== 0) spec.labelHold = +hold.toFixed(2);
}
