/**
 * Element "character": a country whose own shape becomes a soft body with a face and two thin arms. It looks, pushes, pulls a border,
 * hides, sweats, sleeps, laughs, is angry. A shape with a face of our own, never a person. Everything is a pure function of time.
 */
import { rnd, seedOfText } from './alive';
import { c01, lerp, mix, outBack, smooth, type Box } from './kit';
import { fromMerc, toMerc } from './mapText';
import type { ElementEnv, MapElement } from './mapElements';
import type { LL } from './mapView';
import type { AreaFeature } from './places';

type C = CanvasRenderingContext2D;
type P = [number, number];
export const ACTS = ['look', 'push', 'pull', 'hide', 'sweat', 'sleep', 'laugh', 'angry', 'shock'] as const;
export type Act = (typeof ACTS)[number];
export interface ActAt { do: Act; t: number; to?: string | LL }
const SKIN = ['#f2a541', '#4fa3d9', '#e0685c', '#63b36b', '#9a7bd1', '#e3b23c', '#3fb3a6'];

/** what it does and when, in order; without anything it looks around */
export function actsOf(e: MapElement): ActAt[] {
  const l = ((e.acts as any[]) ?? []).map((a) => ({ do: a.do, t: typeof a.t === 'number' ? a.t : (e.t ?? 0.4) + 0.6, to: a.to ?? e.to })); if (e.do || !l.length) l.unshift({ do: e.do ?? 'look', t: e.t ?? 0.4, to: e.to }); return l.sort((a, b) => a.t - b.t) as ActAt[];
}
export function characterProblem(e: MapElement): string {
  for (const a of [{ do: e.do ?? 'look' }, ...((e.acts as any[]) ?? [])]) if (!ACTS.includes(a?.do)) return `"do" is one of ${ACTS.join(', ')}`;
  if (e.acts !== undefined && !Array.isArray(e.acts)) return 'acts is a list: [{"do":"push","to":"France","t":{"word":"pushes"}}]';
  for (const a of [e, ...((e.acts as any[]) ?? [])]) if (['push', 'pull'].includes(a.do) && !(a.to ?? e.to)) return `"${a.do}" needs "to": the neighbour`; return '';
}

// ---------------------------------------------------------------- the body
interface Body { /** soft outline, map units */ ring: P[]; /** middle of the widest part, where the face sits */ mid: P; /** how much room the face has */ r: number }
const bodies = new WeakMap<object, Body>();
export function bodyOf(f: AreaFeature): Body {
  const had = bodies.get(f); if (had) return had; const g = f.geometry as any, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates) as LL[][][];
  const area = (r: P[]) => Math.abs(r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2, rings = polys.map((p) => { const x0 = p[0][0][0]; return p[0].map(([lo, la]): P => toMerc([lo - Math.round((lo - x0) / 360) * 360, Math.max(-82, Math.min(82, la))]) as P); }), raw = rings.reduce((a, b) => (area(b) > area(a) ? b : a));
  // the same number of points for every country, evenly along the coast, then rounded: soft like dough, but still that country
  const N = 150, len = [0]; raw.forEach((p, i) => { const q = raw[(i + 1) % raw.length]; len.push(len[i] + Math.hypot(q[0] - p[0], q[1] - p[1])); }); const all = len[raw.length], even: P[] = []; for (let k = 0, i = 0; k < N; k++) { const at = (k / N) * all; while (len[i + 1] < at) i++; const a = raw[i], b = raw[(i + 1) % raw.length], w = (at - len[i]) / (len[i + 1] - len[i] || 1); even.push([a[0] + (b[0] - a[0]) * w, a[1] + (b[1] - a[1]) * w]); }
  let ring = even; for (let n = 0; n < 2; n++) ring = ring.map((p, i): P => { const a = ring[(i + N - 1) % N], b = ring[(i + 1) % N]; return [(a[0] + 2 * p[0] + b[0]) / 4, (a[1] + 2 * p[1] + b[1]) / 4]; });
  const X = ring.map((p) => p[0]), Y = ring.map((p) => p[1]), x0 = Math.min(...X), x1 = Math.max(...X), y0 = Math.min(...Y), y1 = Math.max(...Y), room = (x: number, y: number) => { let inn = false, d = Infinity; for (let i = 0, j = N - 1; i < N; j = i++) { const a = ring[i], b = ring[j]; if (a[1] > y !== b[1] > y && x < ((b[0] - a[0]) * (y - a[1])) / (b[1] - a[1]) + a[0]) inn = !inn; const dx = b[0] - a[0], dy = b[1] - a[1], k = c01(((x - a[0]) * dx + (y - a[1]) * dy) / (dx * dx + dy * dy || 1)); d = Math.min(d, Math.hypot(x - a[0] - dx * k, y - a[1] - dy * k)); } return inn ? d : -d; };
  let mid: P = [(x0 + x1) / 2, (y0 + y1) / 2], r = -Infinity, sx = (x1 - x0) / 2, sy = (y1 - y0) / 2; for (let pass = 0; pass < 4; pass++) { const c = mid; for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) { const p: P = [c[0] + (i / 6) * sx, c[1] + (j / 6) * sy], d = room(p[0], p[1]); if (d > r) { r = d; mid = p; } } sx /= 4; sy /= 4; }
  const b = { ring, mid, r }; bodies.set(f, b); return b;
}

// ---------------------------------------------------------------- how it stands
export interface Stand { /** moved, in face sizes */ x: number; y: number; sx: number; sy: number; /** 0 = open, 1 = closed */ lid: number; /** where the pupils look, -1..1 */ ex: number; ey: number; /** brows: -1 sad, 1 angry */ brow: number; mouth: 'smile' | 'flat' | 'strain' | 'open' | 'wave' | 'sleep' | 'laugh'; /** hands, in face sizes from the middle; null = hanging down */ left: P | null; right: P | null; fist: boolean; sweat: number; zzz: number; rope: number }
const REST = (): Stand => ({ x: 0, y: 0, sx: 1, sy: 1, lid: 0, ex: 0, ey: 0, brow: 0, mouth: 'smile', left: null, right: null, fist: false, sweat: 0, zzz: 0, rope: 0 });
/** one act `s` seconds after it began; dir = unit vector to the neighbour on the picture */
export function standOf(act: Act, s: number, dir: P, seed: number): Stand {
  const q = REST(), wave = (f: number, o = 0) => Math.sin(s * f + seed + o), side: P = [-dir[1], dir[0]], hand = (far: number, wide: number): P => [dir[0] * far + side[0] * wide, dir[1] * far + side[1] * wide], two = (far: number, wide: number) => { const a = hand(far, wide), b = hand(far, -wide); [q.left, q.right] = a[0] < b[0] ? [a, b] : [b, a]; };
  if (act === 'look') { const turn = Math.floor(s / 1.3) % 3; const aim = dir[0] || dir[1] ? (turn === 1 ? [0, 0.1] : dir) : [[-0.8, 0], [0.8, -0.1], [0, 0.2]][turn]; q.ex = aim[0]; q.ey = aim[1]; q.brow = -0.15; }
  else if (act === 'push') { const k = 0.5 + 0.5 * Math.sin(s * 3.4 - 1.2), g = 0.1 + 0.16 * k; q.x = dir[0] * g + 0.012 * wave(38); q.y = dir[1] * g; q.sx = 1 + (Math.abs(dir[0]) > 0.5 ? -0.05 : 0.04) * k; q.sy = 1 + (Math.abs(dir[1]) > 0.5 ? -0.05 : 0.04) * k; q.ex = dir[0]; q.ey = dir[1]; q.brow = 0.8; q.mouth = 'strain'; two(1.6, 0.34); q.sweat = c01(s - 0.8) * 0.6; }
  else if (act === 'pull') { const k = 0.5 + 0.5 * Math.sin(s * 3 - 1.2), g = 0.05 + 0.17 * k; q.x = -dir[0] * g; q.y = -dir[1] * g; q.ex = dir[0]; q.ey = dir[1]; q.brow = 0.6; q.mouth = 'strain'; q.fist = true; q.rope = c01(s / 0.3); two(1.62 - 0.15 * k, 0.42); q.sweat = c01(s - 1) * 0.5; }
  else if (act === 'hide') { const k = smooth(s / 0.3), peek = Math.sin(s * 2.1) > 0.55 ? 1 : 0; q.sx = 1 + 0.05 * k; q.sy = 1 - 0.13 * k; q.y = 0.12 * k; q.x = 0.018 * wave(27) * k; q.lid = 0.25; q.brow = -1; q.mouth = 'wave'; q.left = [-0.32 - 0.24 * peek, -0.08 + 0.14 * peek]; q.right = [0.32 + 0.04 * peek, -0.08]; q.ex = dir[0] * 0.8; }
  else if (act === 'sweat') { q.sweat = c01(s / 0.4); q.brow = -0.8; q.mouth = 'wave'; q.ex = 0.8 * Math.sign(wave(2.6)); q.x = 0.01 * wave(21); q.right = [0.62, -0.5 + 0.03 * wave(5)]; }
  else if (act === 'sleep') { const b = Math.sin(s * 1.7); q.lid = smooth(s / 0.5); q.sy = 1 + 0.03 * b; q.sx = 1 - 0.018 * b; q.mouth = 'sleep'; q.zzz = c01(s - 0.5); }
  else if (act === 'laugh') { const j = Math.abs(wave(9)); q.y = -0.06 * j; q.sy = 1 + 0.03 * j; q.lid = 0.55; q.mouth = 'laugh'; q.brow = -0.2; q.left = [-0.62, 0.72]; q.right = [0.62, 0.72]; }
  else if (act === 'angry') { q.brow = 1; q.mouth = 'strain'; q.ex = dir[0]; q.ey = dir[1]; q.x = 0.014 * wave(33); q.fist = true; q.left = [-1.3, 0.45]; q.right = [1.25, -0.4 + 0.13 * wave(11)]; }
  else { const k = outBack(s / 0.25); q.sy = 1 + 0.07 * k; q.y = -0.08 * Math.max(0, 1 - s * 2); q.mouth = 'open'; q.brow = -0.7; q.left = [-1.15, -0.35]; q.right = [1.15, -0.35]; q.ex = dir[0] * 0.6; q.ey = dir[1] * 0.6; }
  return q;
}
const blend = (a: Stand, b: Stand, k: number): Stand => { const n = (x: number, y: number) => lerp(x, y, k), hang: Record<'left' | 'right', P> = { left: [-1.22, 0.6], right: [1.22, 0.6] }, h = (s: 'left' | 'right'): P => { const p = a[s] ?? hang[s], q = b[s] ?? hang[s]; return [n(p[0], q[0]), n(p[1], q[1])]; }; return { x: n(a.x, b.x), y: n(a.y, b.y), sx: n(a.sx, b.sx), sy: n(a.sy, b.sy), lid: n(a.lid, b.lid), ex: n(a.ex, b.ex), ey: n(a.ey, b.ey), brow: n(a.brow, b.brow), sweat: n(a.sweat, b.sweat), zzz: n(a.zzz, b.zzz), rope: n(a.rope, b.rope), mouth: k > 0.5 ? b.mouth : a.mouth, fist: k > 0.5 ? b.fist : a.fist, left: h('left'), right: h('right') }; };

// ---------------------------------------------------------------- the drawing
/** part "body" of all of them first, then the faces and arms, so that a hand can reach onto the neighbour */
export function drawCharacter(ctx: C, e: MapElement, env: ElementEnv, part: 'body' | 'face'): void {
  const { v, u, t } = env, area = env.area(e.place), f = area?.feature, t0 = t - (e.t ?? 0.4); if (!f || t0 <= 0) return; const out = e.until === undefined ? 1 : 1 - smooth((t - e.until) / 0.3); if (out <= 0) return;
  const b = bodyOf(f), world = Math.round((toMerc([v.cam.lon, 0])[0] - b.mid[0])), at = (p: P) => v.at(fromMerc(p[0] + world, p[1]) as LL), m = at(b.mid), e1 = at([b.mid[0] + b.r, b.mid[1]]), e2 = at([b.mid[0], b.mid[1] + b.r]); if (!m || !e1 || !e2) return;
  const pts = b.ring.map(at).filter((p): p is P => !!p); if (pts.length < b.ring.length * 0.8) return; const real = Math.min(Math.hypot(e1[0] - m[0], e1[1] - m[1]), Math.hypot(e2[0] - m[0], e2[1] - m[1])), R = Math.min(Math.max(real * 0.95, 50 * u), 210 * u) * (typeof e.size === 'number' ? e.size : 1), seed = seedOfText(String(e.place)) % 97;
  const l = actsOf(e), i = Math.max(0, l.filter((a) => a.t <= t).length - 1), dirTo = (a: ActAt): P => { const g = a.to === undefined ? null : v.at(Array.isArray(a.to) ? a.to : env.area(a.to).lonLat); if (!g) return [0, 0]; const d = Math.hypot(g[0] - m[0], g[1] - m[1]) || 1; return [(g[0] - m[0]) / d, (g[1] - m[1]) / d]; }, now = l[i], d = dirTo(now), pose = (a: ActAt, dir: P) => standOf(a.do, Math.max(0, t - a.t), dir, seed), k = smooth((t - now.t) / 0.28), q = blend(i ? pose(l[i - 1], dirTo(l[i - 1])) : REST(), pose(now, d), k);
  const come = outBack(t0 / 0.55), breath = 0.012 * Math.sin(t * 2.2 + seed), H = R * 0.2 * come * out, dx = q.x * R, dy = q.y * R - H, sx = q.sx * (1 - breath) * lerp(0.94, 1, come), sy = q.sy * (1 + breath) * lerp(0.94, 1, come), skin = (e.color as string) ?? SKIN[seed % SKIN.length], dark = mix(skin, '#141a2a', 0.55);
  const foot = Math.max(...pts.map((p) => p[1])), trace = (c: C, ox: number, oy: number) => { const Q = pts.map((p): P => [m[0] + (p[0] - m[0]) * sx + ox, foot + (p[1] - foot) * sy + oy]); c.beginPath(); const n = Q.length; c.moveTo((Q[n - 1][0] + Q[0][0]) / 2, (Q[n - 1][1] + Q[0][1]) / 2); for (let j = 0; j < n; j++) { const a = Q[j], z = Q[(j + 1) % n]; c.quadraticCurveTo(a[0], a[1], (a[0] + z[0]) / 2, (a[1] + z[1]) / 2); } c.closePath(); };
  ctx.save(); ctx.globalAlpha *= c01(t0 / 0.15) * out; ctx.lineJoin = ctx.lineCap = 'round';
  if (part === 'body') {
  // the place it stands on, its side, its top
  ctx.save(); ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 30 * u; ctx.shadowOffsetX = 10 * u; ctx.shadowOffsetY = 16 * u; trace(ctx, 0, 0); ctx.fillStyle = '#1b2230'; ctx.fill(); ctx.restore();
  for (let s = 0; s < 6; s++) { trace(ctx, dx, lerp(dy + H, dy, s / 6)); ctx.fillStyle = mix(dark, skin, 0.08 + s * 0.05); ctx.fill(); }
  const box = { x: Math.min(...pts.map((p) => p[0])), y: Math.min(...pts.map((p) => p[1])), X: Math.max(...pts.map((p) => p[0])), Y: foot }; trace(ctx, dx, dy); const g = ctx.createLinearGradient(box.x, box.y, box.x + (box.X - box.x) * 0.35, box.Y); g.addColorStop(0, mix(skin, '#ffffff', 0.3)); g.addColorStop(0.5, skin); g.addColorStop(1, mix(skin, '#141a2a', 0.24)); ctx.fillStyle = g; ctx.fill();
  ctx.save(); ctx.clip(); trace(ctx, dx + R * 0.05, dy + R * 0.07); ctx.lineWidth = R * 0.13; ctx.strokeStyle = 'rgba(255,255,255,0.2)'; ctx.stroke(); trace(ctx, dx - R * 0.04, dy - R * 0.06); ctx.lineWidth = R * 0.13; ctx.strokeStyle = 'rgba(10,14,30,0.16)'; ctx.stroke(); ctx.restore(); trace(ctx, dx, dy); ctx.lineWidth = Math.max(2.5 * u, R * 0.035); ctx.strokeStyle = dark; ctx.stroke();
  ctx.restore(); return; }
  // from here on everything is measured from the face
  ctx.translate(m[0] + dx, foot + (m[1] - foot) * sy + dy); ctx.scale(R * lerp(0.6, 1, come), R * lerp(0.6, 1, come));
  const arm = (hand: P, s: number) => {
    const reach = now.do === 'push' || now.do === 'pull' ? k : 0, from: P = [lerp(s * 0.86, hand[0] * 0.52, reach), lerp(0.22, hand[1] * 0.52 + 0.08, reach)], mx = (from[0] + hand[0]) / 2, my = (from[1] + hand[1]) / 2, len = Math.hypot(hand[0] - from[0], hand[1] - from[1]) || 1, bend = Math.max(0.08, 0.34 - len * 0.16), elbow: P = [mx + (-(hand[1] - from[1]) / len) * bend * s, my + ((hand[0] - from[0]) / len) * bend * s + 0.06];
    for (const [w, c] of [[0.2, dark], [0.125, mix(skin, '#ffffff', 0.12)]] as const) { ctx.beginPath(); ctx.moveTo(...from); ctx.quadraticCurveTo(elbow[0], elbow[1], hand[0], hand[1]); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); }
    ctx.save(); ctx.translate(...hand); ctx.rotate(Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0])); ctx.scale(1.3, 1.3); ctx.fillStyle = mix(skin, '#ffffff', 0.22); ctx.strokeStyle = dark; ctx.lineWidth = 0.032; if (!q.fist) { ctx.beginPath(); ctx.ellipse(0.02, -0.13 * s, 0.05, 0.08, 0.5 * s, 0, 7); ctx.fill(); ctx.stroke(); } ctx.beginPath(); ctx.ellipse(0.05, 0, q.fist ? 0.12 : 0.145, q.fist ? 0.125 : 0.11, 0, 0, 7); ctx.fill(); ctx.stroke(); if (q.fist) { ctx.beginPath(); ctx.moveTo(0.1, -0.05); ctx.lineTo(0.03, -0.05); ctx.moveTo(0.1, 0.03); ctx.lineTo(0.03, 0.03); ctx.stroke(); } ctx.restore();
  };
  if (q.rope > 0.02) { const a = q.left!, z = q.right!, w: P = [(z[0] - a[0]) * 1.1, (z[1] - a[1]) * 1.1], back: P = [d[0] * 0.55, d[1] * 0.55]; ctx.save(); ctx.globalAlpha *= q.rope; for (const [lw, c] of [[0.11, 'rgba(10,14,24,0.75)'], [0.055, '#ffffff']] as const) { ctx.beginPath(); ctx.moveTo(a[0] - w[0] + back[0], a[1] - w[1] + back[1]); ctx.quadraticCurveTo(a[0], a[1], (a[0] + z[0]) / 2, (a[1] + z[1]) / 2); ctx.quadraticCurveTo(z[0], z[1], z[0] + w[0] + back[0], z[1] + w[1] + back[1]); ctx.lineWidth = lw; ctx.strokeStyle = c; ctx.stroke(); } ctx.restore(); }
  const covers = now.do === 'hide'; if (!covers) { arm(q.left!, -1); arm(q.right!, 1); }
  // eyes: tall ovals with a heavy lid in the colour of the body
  const wink = ((t + seed * 0.37) % 2.9) < 0.13 ? 1 : 0, lid = Math.max(q.lid, wink), wide = now.do === 'shock' ? 1.18 : 1;
  for (const s of [-1, 1]) {
    ctx.save(); ctx.translate(s * 0.27, -0.12); ctx.scale(wide, wide); ctx.beginPath(); ctx.ellipse(0, 0, 0.185, 0.25, 0, 0, 7); ctx.fillStyle = '#fdfdf8'; ctx.fill(); ctx.save(); ctx.clip(); ctx.beginPath(); ctx.ellipse(q.ex * 0.085, 0.03 + q.ey * 0.1, 0.092, 0.125, 0, 0, 7); ctx.fillStyle = '#1a2030'; ctx.fill(); ctx.beginPath(); ctx.arc(q.ex * 0.085 - 0.032, -0.02 + q.ey * 0.1, 0.03, 0, 7); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.fillStyle = mix(skin, '#141a2a', 0.14); ctx.fillRect(-0.3, -0.3, 0.6, 0.06 + 0.5 * lid); ctx.restore(); ctx.beginPath(); ctx.ellipse(0, 0, 0.185, 0.25, 0, 0, 7); ctx.lineWidth = 0.034; ctx.strokeStyle = dark; ctx.stroke();
    if (lid > 0.9) { ctx.beginPath(); ctx.arc(0, 0.02, 0.13, 0.35, Math.PI - 0.35); ctx.stroke(); }
    ctx.beginPath(); const by = -0.36 + (q.brow < 0 ? 0.02 : 0); ctx.moveTo(-0.13, by + s * q.brow * 0.085); ctx.lineTo(0.13, by - s * q.brow * 0.085); ctx.lineWidth = 0.062; ctx.stroke(); ctx.restore();
  }
  const y = 0.32; ctx.strokeStyle = dark; ctx.lineWidth = 0.05; ctx.beginPath();
  if (q.mouth === 'smile') { ctx.arc(0, y - 0.12, 0.17, 0.5, Math.PI - 0.5); ctx.stroke(); } else if (q.mouth === 'flat') { ctx.moveTo(-0.12, y); ctx.lineTo(0.12, y); ctx.stroke(); } else if (q.mouth === 'sleep') { ctx.ellipse(0.02, y, 0.05, 0.045 + 0.02 * Math.sin(t * 1.7), 0, 0, 7); ctx.fillStyle = dark; ctx.fill(); }
  else if (q.mouth === 'wave') { for (let n = 0; n <= 16; n++) ctx.lineTo(-0.16 + n * 0.02, y + 0.028 * Math.sin(n * 1.15 + t * 6)); ctx.stroke(); } else if (q.mouth === 'open') { ctx.ellipse(0, y + 0.02, 0.085, 0.12, 0, 0, 7); ctx.fillStyle = '#5a1f2b'; ctx.fill(); ctx.stroke(); }
  else if (q.mouth === 'laugh') { ctx.moveTo(-0.2, y - 0.08); ctx.quadraticCurveTo(0, y - 0.04, 0.2, y - 0.08); ctx.quadraticCurveTo(0.14, y + 0.16, 0, y + 0.16); ctx.quadraticCurveTo(-0.14, y + 0.16, -0.2, y - 0.08); ctx.fillStyle = '#5a1f2b'; ctx.fill(); ctx.stroke(); }
  else { ctx.roundRect(-0.17, y - 0.06, 0.34, 0.13, 0.05); ctx.fillStyle = '#fdfdf8'; ctx.fill(); ctx.stroke(); ctx.beginPath(); for (const n of [-0.085, 0, 0.085]) { ctx.moveTo(n, y - 0.06); ctx.lineTo(n, y + 0.07); } ctx.moveTo(-0.17, y); ctx.lineTo(0.17, y); ctx.lineWidth = 0.022; ctx.stroke(); }
  if (covers) { arm(q.left!, -1); arm(q.right!, 1); }
  if (q.sweat > 0.02) for (let n = 0; n < 3; n++) { const p = (t * 0.75 + n / 3 + rnd(seed, n)) % 1, s = n % 2 ? 1 : -1, X = s * (0.58 + 0.12 * n * 0.5 + p * 0.1), Y = -0.5 + p * p * 0.85; ctx.save(); ctx.globalAlpha *= q.sweat * Math.min(1, p * 6) * (1 - c01((p - 0.75) / 0.25)); ctx.translate(X, Y); ctx.scale(1.6, 1.6); ctx.translate(-X, -Y); ctx.beginPath(); ctx.moveTo(X, Y - 0.12); ctx.quadraticCurveTo(X + 0.085, Y + 0.02, X, Y + 0.055); ctx.quadraticCurveTo(X - 0.085, Y + 0.02, X, Y - 0.12); ctx.fillStyle = '#8fd6ff'; ctx.fill(); ctx.lineWidth = 0.022; ctx.strokeStyle = '#1f6fa8'; ctx.stroke(); ctx.restore(); }
  if (q.zzz > 0.02) for (let n = 0; n < 3; n++) { const p = (t * 0.32 + n / 3) % 1; ctx.save(); ctx.globalAlpha *= q.zzz * Math.sin(Math.PI * p); ctx.translate(0.5 + p * 0.5 + 0.05 * Math.sin(p * 9), -0.45 - p * 0.8); const s = 0.07 + 0.09 * p; for (const [w, c] of [[0.09, dark], [0.042, '#ffffff']] as const) { ctx.beginPath(); ctx.moveTo(-s, -s); ctx.lineTo(s, -s); ctx.lineTo(-s, s); ctx.lineTo(s, s); ctx.lineWidth = w; ctx.strokeStyle = c; ctx.stroke(); } ctx.restore(); }
  ctx.restore(); const F: Box = { x: m[0] + dx - R * 0.65, y: m[1] + dy - R * 0.55, w: R * 1.3, h: R * 1.1 }; env.placed.push(F);
}
