/**
 * Which way a 3D model looks, how big it is in reality and where it stands. Works from the points of the model only.
 *   detectPose(points, kind) -> { front, up, lengthM, ground, sure }
 * front / up are axes of the file ('+z', '-x', ...). glTF says a model looks along +Z, but many downloads do not keep to it
 * (an aeroplane flew tail first), so the shape decides: fin and engines at the back, narrow bow, toes in front of the heels.
 */
export type Axis = '+x' | '-x' | '+y' | '-y' | '+z' | '-z';
export type ModelKind = 'plane' | 'helicopter' | 'ship' | 'submarine' | 'car' | 'truck' | 'train' | 'person' | 'animal' | 'other';
export interface ModelPose { front: Axis; up: Axis; /** real size of the longest side, metres */ lengthM: number; /** height of the ground above the lowest point, as a share of the model's height (a ship sits in the water) */ ground: number; /** 0..1; below 0.5 a person should look at the check picture */ sure: number; kind: ModelKind }

const WORDS: [ModelKind, RegExp][] = [
  ['helicopter', /helicopter|chopper|apache|chinook|\bheli/i], ['submarine', /submarine|u-?boat|\bsub\b/i],
  ['plane', /plane|aircraft|airliner|\bjet\b|boeing|airbus|antonov|an-?225|\ba3[2-8]0|\b7[0-8]7\b|cessna|fighter|\bf-?\d\d\b|bomber|glider|globemaster|hercules|hornet|\wjet\b|\bc-?(?:17|130|5)\b|su-?\d\d|mig-?\d\d/i],
  ['ship', /ship|boat|vessel|ferry|tanker|cargo ?ship|yacht|cruise|carrier|frigate|destroyer|titanic|sail|trawler|caravel|galleon/i],
  ['train', /train|locomotive|railway|tram|metro|wagon/i], ['truck', /truck|lorry|\bbus\b|tractor|trailer|\bvan\b/i], ['car', /\bcar\b|sedan|jeep|taxi|suv|tank\b|vehicle|racer|\btaxi|\w*car\d*\b(?<!\b(?:o|s)car)/i],
  ['animal', /camel|horse|fox|dog|cat|elephant|cow|lion|bear|animal|bird|fish|whale|eagle|alpaca|\belk\b|donkey|goat|sheep|wolf|saurus/i], ['person', /person|man\b|woman|soldier|human|character|walker|people|worker|king|pirate|knight|farmer|viking|\bmale\b|female|pharaoh/i],
];
export const kindOf = (text: string): ModelKind => WORDS.find(([, r]) => r.test(text.replace(/[_.]/g, ' ')))?.[0] ?? 'other';
/** usual length (height for people) in metres */
export const TYPICAL: Record<ModelKind, number> = { plane: 40, helicopter: 15, ship: 200, submarine: 110, car: 4.5, truck: 16, train: 60, person: 1.75, animal: 2.4, other: 10 };

type V = [number, number, number];
const AX: Record<Axis, V> = { '+x': [1, 0, 0], '-x': [-1, 0, 0], '+y': [0, 1, 0], '-y': [0, -1, 0], '+z': [0, 0, 1], '-z': [0, 0, -1] };
export const axisVector = (a: Axis): V => AX[a];
export const isAxis = (s: unknown): s is Axis => typeof s === 'string' && s in AX;
const flip = (a: Axis): Axis => ((a[0] === '+' ? '-' : '+') + a[1]) as Axis;
const dot = (p: ArrayLike<number>, i: number, a: V) => p[i] * a[0] + p[i + 1] * a[1] + p[i + 2] * a[2];
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

/** the front of anything with a skeleton: straight ahead of its left and right bones ("Hand.L", "LeftHand", "mixamorig:RightFoot") */
export function frontFromBones(bones: { name: string; at: ArrayLike<number> }[], up: Axis = '+y'): Axis | null {
  const side = (n: string): [string, number] | null => { const m = /^(.*?)(?:[._ -]?)(left|right|(?<=[._ -])[lr](?=$|[._ -])|(?<=[a-z0-9])[LR](?=$|_))(.*)$/i.exec(n); return m ? [`${m[1]}|${m[3]}`.toLowerCase(), /^l/i.test(m[2]) ? 1 : -1] : null; };
  const seen = new Map<string, Record<number, ArrayLike<number>>>(); for (const b of bones) { const s = side(b.name); if (s) seen.set(s[0], { ...seen.get(s[0]), [s[1]]: b.at }); }
  const sum: V = [0, 0, 0]; let pairs = 0; for (const p of seen.values()) if (p[1] && p[-1]) { pairs++; for (let i = 0; i < 3; i++) sum[i] += p[1][i] - p[-1][i]; }
  if (pairs < 2) return null; const f = cross(sum, AX[up]), l = Math.hypot(...f); if (!l) return null;
  return (Object.keys(AX) as Axis[]).filter((a) => a[1] !== up[1]).sort((a, b) => dot(f, 0, AX[b]) - dot(f, 0, AX[a]))[0];
}

interface Slice { lo: number; hi: number; w: number; n: number; top: number }
export function detectPose(points: ArrayLike<number>, kind: ModelKind = 'other', o: { up?: Axis; front?: Axis; lengthM?: number } = {}): ModelPose {
  const n = points.length / 3; if (n < 3) throw new Error('This model has no points.');
  const size = (a: V) => { let lo = Infinity, hi = -Infinity; for (let i = 0; i < points.length; i += 3) { const d = dot(points, i, a); lo = Math.min(lo, d); hi = Math.max(hi, d); } return { lo, hi, s: hi - lo }; };
  const sx = size(AX['+x']), sy = size(AX['+y']), sz = size(AX['+z']);
  // a Z-up file (CAD, 3D print): vehicles are flat, so a very tall "vehicle" lies on its nose
  let up: Axis = o.up ?? '+y';
  if (!o.up && ['plane', 'ship', 'submarine', 'car', 'truck', 'train'].includes(kind) && sy.s > 1.25 * Math.min(sx.s, sz.s) && sz.s < 0.7 * sy.s && sy.s > 0.9 * Math.max(sx.s, sz.s)) up = '+z';
  if (!o.up && kind === 'person' && sz.s > 1.4 * sy.s) up = '+z';
  const U = AX[up], flat = (['+x', '+y', '+z'] as Axis[]).filter((a) => a[1] !== up[1]), dims = flat.map((a) => size(AX[a])), H = size(U);
  // length runs along the longer side; aeroplanes are symmetric left to right and wings may be wider than the body is long
  const mirror = (a: Axis) => { const A = AX[a], r = size(A), mid = (r.lo + r.hi) / 2, bins = 40, L = new Float64Array(bins), R = new Float64Array(bins), other = AX[flat.find((x) => x !== a)!], ro = size(other); for (let i = 0; i < points.length; i += 3) { const d = dot(points, i, A) - mid, b = Math.min(bins - 1, Math.floor(((dot(points, i, other) - ro.lo) / (ro.s || 1)) * bins)); if (d < 0) L[b] = Math.max(L[b], -d); else R[b] = Math.max(R[b], d); } let e = 0; for (let b = 0; b < bins; b++) e += Math.abs(L[b] - R[b]); return e / bins / (r.s || 1); };
  const m0 = mirror(flat[0]), m1 = mirror(flat[1]); let long = dims[0].s >= dims[1].s ? flat[0] : flat[1], sure = 0.55;
  if (kind === 'plane' || kind === 'person' || kind === 'animal' || Math.abs(dims[0].s - dims[1].s) < 0.15 * Math.max(dims[0].s, dims[1].s)) { if (Math.abs(m0 - m1) > 0.015) { long = m0 < m1 ? flat[1] : flat[0]; sure = 0.65; } }
  const F = AX[long], fr = size(F), side = AX[flat.find((x) => x !== long)!], N = 20, S: Slice[] = Array.from({ length: N }, () => ({ lo: Infinity, hi: -Infinity, w: 0, n: 0, top: -Infinity }));
  for (let i = 0; i < points.length; i += 3) { const b = Math.min(N - 1, Math.floor(((dot(points, i, F) - fr.lo) / (fr.s || 1)) * N)), s = S[b], d = dot(points, i, side); s.lo = Math.min(s.lo, d); s.hi = Math.max(s.hi, d); s.top = Math.max(s.top, dot(points, i, U)); s.n++; }
  for (const s of S) s.w = s.n ? s.hi - s.lo : 0;
  const part = (from: number, to: number, f: (s: Slice) => number) => { const x = S.slice(from, to).filter((s) => s.n); return x.length ? Math.max(...x.map(f)) : 0; }, mean = (from: number, to: number, f: (s: Slice) => number) => { const x = S.slice(from, to).filter((s) => s.n); return x.length ? x.reduce((a, s) => a + f(s), 0) / x.length : 0; };
  const topA = part(0, 5, (s) => s.top - H.lo), topB = part(15, 20, (s) => s.top - H.lo), wA = mean(0, 3, (s) => s.w), wB = mean(17, 20, (s) => s.w);
  // score > 0: the front is at the high end of the axis
  let score = 0;
  if (kind === 'plane' || kind === 'helicopter') score = (topA - topB) / (H.s || 1) + 0.4 * (kind === 'helicopter' ? Math.sign(mean(13, 20, (s) => s.w) - mean(0, 7, (s) => s.w)) * 0.5 : 0);
  else if (kind === 'ship') score = (wA - wB) / (Math.max(wA, wB) || 1);
  else if (kind === 'submarine') score = (wA > wB ? 0.4 : -0.4) * (Math.abs(wA - wB) / (Math.max(wA, wB) || 1) > 0.1 ? 1 : 0);
  else if (kind === 'truck') score = 0.2 * Math.sign(wB - wA);
  else if (kind === 'person') { // toes stick out in front of the shins
    let foot = 0, shin = 0, nf = 0, ns = 0; for (let i = 0; i < points.length; i += 3) { const h = (dot(points, i, U) - H.lo) / (H.s || 1), d = dot(points, i, F); if (h < 0.05) { foot += d; nf++; } else if (h > 0.1 && h < 0.25) { shin += d; ns++; } }
    if (nf && ns) score = ((foot / nf - shin / ns) / (H.s || 1)) * 12;
  }
  const strong = Math.min(1, Math.abs(score) * 2.2); let front: Axis = score >= 0 ? long : flip(long);
  if (strong < 0.12) front = long[1] === 'z' ? '+z' : long; // no clue in the shape: what glTF says
  sure = +(Math.min(1, sure * 0.5 + strong * 0.6)).toFixed(2);
  if (o.front) { front = o.front; sure = 1; }
  // real size: the file's own numbers when they are possible, else what is usual for the kind
  const big = Math.max(sx.s, sy.s, sz.s), usual = TYPICAL[kind], ratio = big / usual;
  return { front, up, lengthM: o.lengthM ?? +(kind !== 'other' && (ratio < 0.4 || ratio > 2.6) ? usual : big).toPrecision(3), ground: kind === 'ship' ? 0.12 : 0, sure, kind };
}
/** 3x3 matrix (columns) that turns the file so that it looks along +Z with +Y up */
export function poseBasis(p: Pick<ModelPose, 'front' | 'up'>): [V, V, V] {
  const f = AX[p.front], u = AX[p.up]; if (f.some((x, i) => x && u[i])) throw new Error(`front ${p.front} and up ${p.up} are the same axis.`);
  return [cross(u, f), u, f];
}
