/**
 * Living objects: one option, "alive": true. Sway and bobbing, waves on water, clouds with shadows, smoke, snow, dust and splash.
 * Everything is a pure function of the time and a seed: the same frame always looks the same, so nothing flickers.
 */
import { seenBox, type LL, type MapView } from './mapView';

type C = CanvasRenderingContext2D;
export interface AliveMap { /** 0 to 1 */ clouds?: number; waves?: number; snow?: number; /** direction the wind blows to, degrees (90 = east) */ wind?: number; seed?: number }
export interface AliveThing { /** 1 = natural */ sway?: number; /** dust or splash when it arrives and leaves */ dust?: boolean; smoke?: boolean; seed?: number }
const MAP_KEYS = ['clouds', 'waves', 'snow', 'wind', 'seed'], THING_KEYS = ['sway', 'dust', 'smoke', 'seed'], D = Math.PI / 180;
export const c01 = (x: number) => Math.max(0, Math.min(1, x)), smooth = (x: number) => { const t = c01(x); return t * t * (3 - 2 * t); };
/** 0 to 1 from up to three numbers, always the same */
export const rnd = (a: number, b = 0, c = 0) => { let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647 ^ 0x5bd1e995)) | 0; h = Math.imul(h ^ (h >>> 13), 1274126177); h ^= h >>> 16; return (h >>> 0) / 4294967296; };
export const seedOfText = (s: string) => { let h = 7; for (const c of s) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h & 0xffff; };
/** what is wrong with an "alive" value ('' = fine) */
export function aliveProblem(v: unknown, map: boolean): string {
  if (v === undefined || typeof v === 'boolean') return ''; const keys = map ? MAP_KEYS : THING_KEYS, ex = map ? '{"clouds": 0.6, "waves": 1, "snow": 0}' : '{"sway": 1, "smoke": true}';
  if (!v || typeof v !== 'object' || Array.isArray(v)) return `alive is true, false or an object such as ${ex}.`; const odd = Object.keys(v).filter((k) => !keys.includes(k)); return odd.length ? `alive does not know ${odd.join(', ')}. It takes: ${keys.join(', ')}.` : '';
}

// ---------------------------------------------------------------- movement of one object
export interface Sway { rot: number; x: number; y: number; sx: number; sy: number }
/** gentle movement around the foot; `sea` = it floats. Two slow waves that never meet, so it does not look like a loop */
export function sway(t: number, seed: number, k = 1, sea = false): Sway {
  const p = rnd(seed, 1) * 6.28, q = rnd(seed, 2) * 6.28, w = Math.sin(t * 1.25 + p) * 0.65 + Math.sin(t * 2.07 + q) * 0.35, z = Math.sin(t * 1.6 + q) * 0.7 + Math.sin(t * 2.6 + p) * 0.3;
  return sea ? { rot: w * 0.045 * k, x: 0, y: z * 0.028 * k, sx: 1, sy: 1 } : { rot: w * 0.02 * k, x: 0, y: 0, sx: 1 - z * 0.008 * k, sy: 1 + z * 0.011 * k };
}
export const LEAVE = 0.45;
/** how it goes at `until`: a little stretch, then quickly down and away */
export function leaving(x: number): { k: number; a: number } { if (x <= 0) return { k: 1, a: 1 }; const p = c01(x / LEAVE); return p < 0.3 ? { k: 1 + 0.1 * Math.sin((p / 0.3) * Math.PI * 0.5), a: 1 } : { k: Math.max(0.02, 1.1 * (1 - smooth((p - 0.3) / 0.7))), a: 1 - smooth((p - 0.7) / 0.3) }; }

// ---------------------------------------------------------------- soft pictures, made once
const made = new Map<string, HTMLCanvasElement>();
const noise = (x: number, y: number, s: number) => { const X = Math.floor(x), Y = Math.floor(y), f = x - X, g = y - Y, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g), n = (a: number, b: number) => rnd(X + a, Y + b, s); return (n(0, 0) * (1 - u) + n(1, 0) * u) * (1 - v) + (n(0, 1) * (1 - u) + n(1, 1) * u) * v; };
const fbm = (x: number, y: number, s: number) => { let a = 0, k = 0.5; for (let i = 0; i < 5; i++) { a += noise(x, y, s + i) * k; x *= 2.03; y *= 2.03; k *= 0.5; } return a / 0.97; };
/** kind: cloud (lit from the upper left), shade (its shadow), puff (round, for smoke and dust; white, coloured when drawn) */
function soft(kind: 'cloud' | 'shade' | 'puff', i: number, color = '#ffffff'): HTMLCanvasElement {
  const key = `${kind}${i}${kind === 'puff' ? color : ''}`, had = made.get(key); if (had) return had; const w = kind === 'puff' ? 96 : 240, h = kind === 'puff' ? 96 : 150, c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d')!, im = x.createImageData(w, h), s = 100 + i * 17, rgb = [1, 3, 5].map((j) => parseInt(color.slice(j, j + 2), 16));
  const dens = (px: number, py: number) => { const u = (px / w) * 2 - 1, v = (py / h) * 2 - 1, r = Math.hypot(u, v), f = fbm((px / w) * (kind === 'puff' ? 3 : 4.6), (py / w) * (kind === 'puff' ? 3 : 5.4), s); return kind === 'puff' ? c01((1 - r) * 1.5) * c01(f * 1.7 - 0.25) : c01((f - 0.3 - r * r * 0.42) * 4.2) * c01((1 - r) * 4); };
  for (let py = 0; py < h; py++) for (let px = 0; px < w; px++) { const d = dens(px, py), o = (py * w + px) * 4; let l = 1; if (kind === 'cloud' && d > 0) l = 0.97 + 0.5 * (d - dens(Math.max(0, px - 7), Math.max(0, py - 7))) + 0.06 * (1 - py / h) * 2 - 0.1 * d * (py / h); const g = kind === 'shade' ? [6, 12, 24] : kind === 'puff' ? rgb : [255 * l, 255 * l, 255 * Math.min(1, l * 1.01 + 0.01)]; for (let j = 0; j < 3; j++) im.data[o + j] = Math.max(0, Math.min(255, g[j])); im.data[o + 3] = 255 * (kind === 'cloud' ? d * 0.94 : d); }
  x.putImageData(im, 0, 0); made.set(key, c); return c;
}
/** one of the soft clouds, lit from the upper left */
export const softCloud = (i: number) => soft('cloud', i);
const hex = (c: string) => (/^#[0-9a-f]{6}$/i.test(c) ? c : /^#[0-9a-f]{3}$/i.test(c) ? '#' + [...c.slice(1)].map((x) => x + x).join('') : '#e6e6e6');

// ---------------------------------------------------------------- dust, splash, smoke, rings, snow (on the picture)
/** `t` seconds after something touched the ground at (x, y); `s` = its size */
export function puff(ctx: C, x: number, y: number, s: number, t: number, sea: boolean, seed: number) {
  const L = sea ? 0.85 : 0.95; if (t <= 0 || t >= L) return; const p = t / L, out = 1 - (1 - p) ** 3; ctx.save();
  if (sea) {
    ctx.strokeStyle = '#ffffff'; for (const j of [0, 0.22]) { const q = c01((p - j) / (1 - j)); if (q <= 0) continue; ctx.globalAlpha = 0.65 * (1 - q); ctx.lineWidth = s * 0.05 * (1 - q * 0.6); ctx.beginPath(); ctx.ellipse(x, y, s * (0.3 + 0.95 * q), s * (0.12 + 0.36 * q), 0, 0, 7); ctx.stroke(); }
    ctx.fillStyle = '#eef9ff'; for (let i = 0; i < 26; i++) { const a = rnd(seed, i, 3) * Math.PI * 2, v = 0.45 + rnd(seed, i, 4) * 0.75, up = 1.3 + rnd(seed, i, 5) * 1.5, X = x + Math.cos(a) * s * v * p * 1.1, Y = y + Math.sin(a) * s * 0.3 * v * p - s * (up * p - up * 1.15 * p * p) * 0.75; ctx.globalAlpha = 0.95 * (1 - p * p); ctx.beginPath(); ctx.arc(X, Y, s * (0.05 - 0.028 * p) * (0.5 + rnd(seed, i, 6)), 0, 7); ctx.fill(); }
  } else for (let i = 0; i < 18; i++) { const a = (i / 18) * Math.PI * 2 + rnd(seed, i, 3) * 0.5, v = 0.7 + rnd(seed, i, 4) * 0.6, r = s * (0.16 + 0.3 * out) * (0.7 + rnd(seed, i, 5) * 0.6), X = x + Math.cos(a) * s * (0.25 + 0.8 * out) * v, Y = y + Math.sin(a) * s * (0.08 + 0.22 * out) * v - s * 0.16 * out * rnd(seed, i, 6); ctx.globalAlpha = 0.62 * (1 - p) ** 1.3; ctx.drawImage(soft('puff', i % 4, '#d9cbb0'), X - r, Y - r, r * 2, r * 2); }
  ctx.restore();
}
/** smoke that rises from (x, y); `t` since it began, `stop` = seconds after which no more comes out */
export function smoke(ctx: C, x: number, y: number, s: number, t: number, seed: number, color = '#e6e6e6', stop = Infinity) {
  const n = 30, life = 4.2, a0 = ctx.globalAlpha, col = hex(color); ctx.save();
  const all = Array.from({ length: n }, (_, i) => { const at = (t / life + i / n), round = Math.floor(at), p = at - round, born = t - p * life; return { i, p, born, s: seed + round * 7 }; }).filter((q) => q.born >= 0 && q.born <= stop).sort((a, b) => b.p - a.p);
  for (const q of all) { const w = Math.sin(q.p * 5 + rnd(q.s, q.i, 1) * 6.28) * 0.12 * q.p, X = x + s * (0.85 * q.p ** 1.5 + w + (rnd(q.s, q.i, 2) - 0.5) * 0.1), Y = y - s * 1.75 * q.p ** 0.85, r = s * (0.1 + 0.42 * q.p) * (0.8 + rnd(q.s, q.i, 3) * 0.4); ctx.globalAlpha = a0 * 0.95 * Math.min(1, q.p * 9) * (1 - q.p) ** 1.1; ctx.save(); ctx.translate(X, Y); ctx.rotate((rnd(q.s, q.i, 4) - 0.5) * (2 + q.p * 1.5)); ctx.drawImage(soft('puff', q.i % 4, col), -r, -r, r * 2, r * 2); ctx.restore(); }
  ctx.restore();
}
/** rings that run out from something that floats */
export function rings(ctx: C, x: number, y: number, s: number, t: number, flat: number) { ctx.save(); const a0 = ctx.globalAlpha; ctx.strokeStyle = '#fff'; for (let i = 0; i < 3; i++) { const p = (t / 2.6 + i / 3) % 1; if (t < (1 - i / 3) * 0.5) continue; ctx.globalAlpha = a0 * 0.4 * Math.sin(p * Math.PI) ** 1.2; ctx.lineWidth = s * 0.018; ctx.beginPath(); ctx.ellipse(x, y, s * (0.38 + 0.32 * p), s * (0.38 + 0.32 * p) * flat, 0, 0, 7); ctx.stroke(); } ctx.restore(); }
export function snowfall(ctx: C, W: number, H: number, t: number, k: number, seed: number) {
  const u = Math.min(W, H) / 1080; ctx.save(); ctx.fillStyle = '#fff'; const n = Math.round(230 * k);
  for (let i = 0; i < n; i++) { const z = 0.35 + rnd(seed, i, 1) ** 2 * 1.1, h = H + 60 * u, y = ((rnd(seed, i, 2) * h + t * (150 + 170 * z) * u) % h) - 30 * u, x = ((rnd(seed, i, 3) * W * 1.1 + Math.sin(t * (0.7 + rnd(seed, i, 4)) + i) * 26 * u * z + t * 38 * u * z) % (W * 1.1)) - W * 0.05, r = u * (1.6 + 4.4 * z); ctx.globalAlpha = Math.min(1, t / 0.8) * (z > 1.1 ? 0.5 : 0.85); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fill(); }
  ctx.restore();
}

// ---------------------------------------------------------------- the map itself
const mercDeg = (lat: number) => Math.asinh(Math.tan(Math.max(-84, Math.min(84, lat)) * D)) / D, latOf = (m: number) => Math.atan(Math.sinh(m * D)) / D;
/** a grid that lies on the ground: cells of about `px` pixels; when the camera comes nearer, the next finer grid fades in */
export function groundCells(v: Pick<MapView, 'ppd' | 'cam'>, box: [number, number, number, number], px: number, most = 900): { i: number; j: number; o: number; size: number; a: number }[] {
  const deg = px / Math.max(1e-6, v.ppd * (Math.cos(v.cam.lat * D) > 0 ? 1 : 1)), oct = Math.log2(deg), o0 = Math.floor(oct), f = oct - o0, out = [];
  for (const [o, a] of [[o0, 1 - smooth(f)], [o0 + 1, smooth(f)]] as const) { if (a < 0.02) continue; const s = 2 ** o, i0 = Math.floor(box[0] / s) - 1, i1 = Math.ceil(box[2] / s) + 1, j0 = Math.floor(mercDeg(box[1]) / s) - 1, j1 = Math.ceil(mercDeg(box[3]) / s) + 1; if ((i1 - i0) * (j1 - j0) > most * 8) continue; for (let j = j1; j >= j0; j--) for (let i = i0; i <= i1; i++) out.push({ i, j, o, size: s, a }); }
  return out;
}
export const cellAt = (c: { i: number; j: number; size: number }, dx: number, dy: number): LL => [(((c.i + dx) * c.size + 540) % 360 + 360) % 360 - 180, latOf((c.j + dy) * c.size)];

/** short crests that come and go on the open sea */
export function waves(ctx: C, v: MapView, t: number, k: number, u: number, sea: (p: LL) => boolean, seed: number) {
  ctx.save(); ctx.lineCap = 'round'; ctx.strokeStyle = '#ffffff'; const flat = 1 - 0.5 * v.sinP;
  for (const c of groundCells(v, seenBox(v), 74 * u)) {
    const r = rnd(c.i + seed, c.j, c.o), ph = r * 6.28, w = Math.sin(t * (0.9 + rnd(c.i, c.j, 5) * 0.7) + ph); if (w <= 0.05 || r < 0.35) continue; const p = cellAt(c, 0.2 + 0.6 * rnd(c.i, c.j, 6) + 0.05 * Math.sin(t * 0.5 + ph), 0.2 + 0.6 * rnd(c.i, c.j, 7)), q = v.at(p); if (!q || q[0] < -20 || q[0] > v.W + 20 || q[1] < -20 || q[1] > v.H + 20 || !sea(p)) continue;
    const L = (9 + 15 * rnd(c.i, c.j, 8)) * u * (0.6 + 0.4 * w); ctx.globalAlpha = k * c.a * 0.42 * w * w; ctx.lineWidth = 2.6 * u; ctx.beginPath(); ctx.moveTo(q[0] - L, q[1]); ctx.quadraticCurveTo(q[0] - L * 0.45, q[1] - 7 * u * flat, q[0], q[1]); ctx.quadraticCurveTo(q[0] + L * 0.45, q[1] - 7 * u * flat, q[0] + L, q[1]); ctx.stroke();
  }
  ctx.restore();
}
/** clouds that drift over the ground, each with its shadow; the middle of the picture, where the story is, stays clear */
export function clouds(ctx: C, v: MapView, t: number, k: number, wind: number, seed: number) {
  const W = v.W, H = v.H, wx = Math.sin(wind * D), wy = Math.cos(wind * D), list: { q: [number, number]; w: number; h: number; a: number; i: number; far: number }[] = [];
  for (const c of groundCells(v, seenBox(v), W * 0.42, 260)) {
    const r = rnd(c.i + seed * 3, c.j, c.o + 50); if (r > 0.5) continue; const dr = 0.02 * t, p = cellAt(c, 0.5 + (rnd(c.i, c.j, 61) - 0.5) * 0.7 + wx * dr, 0.5 + (rnd(c.i, c.j, 62) - 0.5) * 0.7 + wy * dr); if (Math.abs(p[1]) > 82) continue; const q = v.at(p), e = v.at([p[0] + c.size * 0.2, p[1]]); if (!q || !e) continue;
    const w = Math.min(W * 1.5, Math.hypot(e[0] - q[0], e[1] - q[1]) * 5 * (0.75 + rnd(c.i, c.j, 63) * 0.7)), h = w * 0.62 * (1 - 0.45 * v.sinP); if (w < 30 || q[0] < -w || q[0] > W + w || q[1] < -h || q[1] > H + h * 1.5) continue;
    const mid = Math.exp(-(((q[0] - v.ox) / (W * 0.36)) ** 2 + ((q[1] - v.oy) / (H * 0.24)) ** 2)); list.push({ q, w, h, a: k * c.a * (1 - 0.88 * mid) * smooth(t / 0.6 + 0.4), i: Math.floor(r * 2 * 6), far: q[1] });
  }
  ctx.save(); ctx.imageSmoothingQuality = 'medium'; list.sort((a, b) => a.far - b.far);
  for (const c of list) { ctx.globalAlpha = c.a * 0.42; ctx.drawImage(soft('shade', c.i), c.q[0] - c.w / 2 + c.w * 0.13, c.q[1] - c.h / 2 + c.h * 0.3, c.w, c.h); }
  for (const c of list) { ctx.globalAlpha = Math.min(1, c.a * 1.25); ctx.drawImage(soft('cloud', c.i), c.q[0] - c.w / 2, c.q[1] - c.h / 2 - c.h * (0.1 + 0.5 * v.sinP), c.w, c.h); }
  ctx.restore();
}
/** values of a map's "alive", or null */
export const aliveMap = (a: unknown): Required<AliveMap> | null => (!a ? null : { clouds: 0.75, waves: 1, snow: 0, wind: 70, seed: 1, ...(typeof a === 'object' ? (a as AliveMap) : {}) });
export const aliveThing = (a: unknown, seed: number): Required<AliveThing> | null => (!a ? null : { sway: 1, dust: true, smoke: false, seed, ...(typeof a === 'object' ? (a as AliveThing) : {}) });
