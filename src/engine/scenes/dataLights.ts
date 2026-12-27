/**
 * Two elements made of measured data that come with the app (scripts/dev/make-flows.py, make-people.py):
 * `flows` = wind and sea currents of an average year as glowing threads, `towers` = where people live as towers of light.
 */
import { geoContains } from 'd3-geo';
import { rnd } from './alive';
import { alpha, c01, mix, outBack, smooth } from './kit';
import type { ElementEnv, MapElement } from './mapElements';
import { worldPicture } from './mapGround';
import { seenBox, type LL } from './mapView';

type C = CanvasRenderingContext2D;
let flow: Uint8ClampedArray | null = null, crowd: Uint8ClampedArray | null = null;
const pixels = async (n: string) => { const im = await worldPicture(n), c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; const x = c.getContext('2d', { willReadFrequently: true, colorSpace: 'srgb' })!; x.drawImage(im, 0, 0); return x.getImageData(0, 0, c.width, c.height).data; };
export async function prepareLights(els: MapElement[]): Promise<void> { if (els.some((e) => e.type === 'flows')) flow ??= await pixels('flows'); if (els.some((e) => e.type === 'towers')) crowd ??= await pixels('people'); }

// ---------------------------------------------------------------- wind and currents
export const FLOWS = ['wind', 'currents'] as const;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
export function flowsProblem(e: { what?: unknown; month?: unknown; n?: unknown }): string {
  if (/flight|plane|ship|air ?line/i.test(String(e.what))) return 'flight and ship lanes are not there: no free data that may be used in a monetised video was found; use routes for single lines'; if (!FLOWS.includes((e.what ?? 'wind') as never)) return `what is one of ${FLOWS.join(', ')}`;
  if (e.month !== undefined && !(Number.isInteger(e.month) && (e.month as number) >= 1 && (e.month as number) <= 12)) return 'month is 1 to 12 (the average of that month over many years)'; if (e.month !== undefined && e.what === 'currents') return 'currents are the average of a whole year, without month'; return '';
}
export const flowsText = (e: { what?: string; month?: unknown } & object): string => (e.what === 'currents' ? 'sea currents, average of 2012' : `average wind, ${MONTHS[((e.month as number) ?? 7) - 1]}`);
/** metres per second to the east and north, null = no value. `d` = pixels of flows.webp */
export function flowAt(d: ArrayLike<number>, layer: number, lon: number, lat: number): [number, number] | null {
  const x = ((((lon + 179.5) % 360) + 360) % 360), y = 79.5 - lat; if (y < 0 || y > 159) return null; const i = Math.floor(x), j = Math.min(158, Math.floor(y)), fx = x - i, fy = y - j, k = layer === 12 ? 0.012 : 0.15; let u = 0, v = 0, g = 0;
  for (const [a, b, w] of [[i, j, (1 - fx) * (1 - fy)], [(i + 1) % 360, j, fx * (1 - fy)], [i, j + 1, (1 - fx) * fy], [(i + 1) % 360, j + 1, fx * fy]]) { const p = ((layer * 160 + b) * 360 + a) * 4; if (d[p + 2] < 128) continue; g += w; u += (d[p] - 128) * k * w; v += (d[p + 1] - 128) * k * w; } return g < 0.6 ? null : [u / g, v / g];
}
interface Thread { p: LL[]; /** speed against the usual one */ fast: number; at: number; every: number }
const spun = new WeakMap<MapElement, Thread[]>();
/** threads that follow the flow from evenly spread points; `wide` = degrees the picture shows */
export function threads(d: ArrayLike<number>, layer: number, box: [number, number, number, number], wide: number, n: number): Thread[] {
  const out: Thread[] = [], usual = layer === 12 ? 0.22 : 6, dt = (wide * 0.3) / 44 / usual, w = Math.min(360, box[2] - box[0]), s0 = Math.sin((Math.max(-79, box[1]) * Math.PI) / 180), s1 = Math.sin((Math.min(79, box[3]) * Math.PI) / 180);
  for (let i = 1; out.length < n && i < n * (layer === 12 ? 30 : 6); i++) { let lon = box[0] + ((i * 0.7548776662) % 1) * w, lat = (Math.asin(s0 + ((i * 0.5698402909) % 1) * (s1 - s0)) * 180) / Math.PI; const p: LL[] = [[lon, lat]]; let sum = 0;
    const start = flowAt(d, layer, lon, lat); if (!start) continue; if (layer === 12 && rnd(i, 3) > (Math.hypot(...start) / 0.45) ** 1.5 + 0.12) continue; // most threads where the sea really runs
    walk: for (let k = 0; k < 44; k++) { const v0 = flowAt(d, layer, lon, lat); if (!v0) break; const sub = Math.max(1, Math.ceil((Math.hypot(...v0) * dt) / 0.35)), h = dt / sub; // small steps: a stream is only one degree wide
      for (let q = 0; q < sub; q++) { const a = flowAt(d, layer, lon, lat); if (!a) break walk; const c = Math.max(0.25, Math.cos((lat * Math.PI) / 180)), m = flowAt(d, layer, lon + (a[0] * h) / 2 / c, lat + (a[1] * h) / 2) ?? a; lon += (m[0] * h) / c; lat += m[1] * h; sum += Math.hypot(m[0], m[1]) / sub; if (Math.abs(lat) > 79) break walk; } p.push([lon, lat]); }
    const fast = sum / Math.max(1, p.length - 1) / usual; if (p.length < 9 || fast < (layer === 12 ? 0.18 : 0.12)) continue; out.push({ p, fast, at: rnd(i, 5), every: 1.9 + rnd(i, 9) * 1.1 }); } return out;
}
export function drawFlows(ctx: C, e: MapElement, env: ElementEnv, first: () => { box: [number, number, number, number] }): void {
  if (!flow) return; const { v, u, t } = env, t0 = t - (e.t ?? 0.4); if (t0 <= 0) return; const a = smooth(t0 / 0.8) * (e.until === undefined ? 1 : 1 - smooth((t - e.until) / 0.4)), layer = e.what === 'currents' ? 12 : ((e.month as number) ?? 7) - 1; if (a <= 0) return;
  let l = spun.get(e); if (!l) { const b = first().box; spun.set(e, (l = threads(flow, layer, b, Math.min(150, b[2] - b[0], (b[3] - b[1]) * 1.6), Math.round(Math.min(1500, e.n ?? 620))))); }
  const c = e.color ?? (e.what === 'currents' ? '#5fe0ff' : '#ffffff'), seen = seenBox(v), T = 22; ctx.save(); ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.globalCompositeOperation = v.kind === 'flat' || env.st.dark || env.st.photo ? 'lighter' : 'source-over';
  const groups: Path2D[][] = [0, 1, 2].map(() => [0, 1, 2, 3].map(() => new Path2D())), heads: [number, number, number][] = [];
  for (const h of l) { const m = h.p[h.p.length >> 1]; if (v.kind === 'flat' && (m[1] < seen[1] - 12 || m[1] > seen[3] + 12)) continue; const n = h.p.length - 1, q = ((t / h.every + h.at) % 1) * (n + T), g = h.fast < 0.7 ? 0 : h.fast < 1.5 ? 1 : 2;
    // the thread in four pieces, thin and dark at its end
    let last: [number, number] | null = null; for (let s = 0; s < 4; s++) { const from = Math.max(0, q - T + (s * T) / 4), to = Math.min(n, q - T + ((s + 1) * T) / 4); if (to <= from) { last = null; continue; } const path = groups[g][s]; let on = false; for (let k = 0; k <= 3; k++) { const x = from + ((to - from) * k) / 3, i = Math.min(n - 1, Math.floor(x)), f = x - i, A = h.p[i], B = h.p[i + 1], z = v.at([A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f]); if (!z || (last && Math.hypot(z[0] - last[0], z[1] - last[1]) > v.W * 0.3)) { on = false; last = z; continue; } if (on) path.lineTo(z[0], z[1]); else path.moveTo(z[0], z[1]); on = true; last = z; } }
    if (q < n && last) heads.push([last[0], last[1], g]); }
  groups.forEach((gs, g) => gs.forEach((p, s) => { const k = (s + 1) / 4, w = (e.size ?? 1) * u * (1.5 + g * 0.8); ctx.strokeStyle = alpha(c, a * k * 0.13); ctx.lineWidth = w * 4.2 * k; ctx.stroke(p); ctx.strokeStyle = alpha(mix(c, '#ffffff', 0.3 + g * 0.25), a * k * (0.5 + g * 0.2)); ctx.lineWidth = w * (0.5 + 0.5 * k); ctx.stroke(p); }));
  ctx.fillStyle = alpha('#ffffff', a * 0.85); ctx.beginPath(); for (const [x, y, g] of heads) { ctx.moveTo(x + u * 2, y); ctx.arc(x, y, u * (1.5 + g * 0.7) * (e.size ?? 1), 0, 7); } ctx.fill(); ctx.restore();
}

// ---------------------------------------------------------------- people
export interface Tower { at: LL; people: number }
/** people of the cells of a box, put together to cells of k x kx tenths of a degree. `d` = pixels of people.webp */
export function peopleIn(d: ArrayLike<number>, box: [number, number, number, number], k: number, inside?: (p: LL) => boolean): Tower[] {
  const mid = Math.cos((((box[1] + box[3]) / 2) * Math.PI) / 180), kx = Math.max(1, Math.round(k / Math.max(0.3, mid))), out: Tower[] = [], y0 = Math.max(0, Math.floor(((85 - box[3]) * 10) / k)), y1 = Math.min(Math.ceil(1450 / k), Math.ceil(((85 - box[1]) * 10) / k)), x0 = Math.floor(((box[0] + 180) * 10) / kx), x1 = Math.min(x0 + Math.floor(3600 / kx) - 1, Math.ceil(((box[2] + 180) * 10) / kx));
  for (let j = y0; j < y1; j++) for (let i = x0; i <= x1; i++) { let s = 0, sx = 0, sy = 0; for (let b = j * k; b < Math.min(1450, (j + 1) * k); b++) for (let a = i * kx; a < (i + 1) * kx; a++) { const q = d[(b * 3600 + ((a % 3600) + 3600) % 3600) * 4]; if (!q) continue; const p = Math.expm1(q / 14), at: LL = [(a + 0.5) / 10 - 180, 85 - (b + 0.5) / 10]; if (inside && !inside(at)) continue; s += p; sx += p * at[0]; sy += p * at[1]; } if (s >= 1) out.push({ at: [sx / s, sy / s], people: s }); }
  return out;
}
const built = new WeakMap<MapElement, { l: Tower[]; top: number }>(); const beams = new Map<string, HTMLCanvasElement>();
function beam(c: string): HTMLCanvasElement { let b = beams.get(c); if (b) return b; b = document.createElement('canvas'); b.width = 32; b.height = 128; const x = b.getContext('2d')!; const g = x.createLinearGradient(0, 0, 0, 128); g.addColorStop(0, alpha(mix(c, '#ffffff', 0.75), 1)); g.addColorStop(0.1, alpha(mix(c, '#ffffff', 0.3), 0.95)); g.addColorStop(0.55, alpha(c, 0.75)); g.addColorStop(1, alpha(mix(c, '#7a1d00', 0.45), 0.6)); x.fillStyle = g; x.fillRect(9, 0, 14, 128); const s = x.createLinearGradient(0, 0, 32, 0); s.addColorStop(0, alpha(c, 0)); s.addColorStop(0.5, alpha(c, 0.32)); s.addColorStop(1, alpha(c, 0)); x.fillStyle = s; x.fillRect(0, 0, 32, 128); x.fillStyle = 'rgba(0,0,0,0.22)'; x.fillRect(17, 0, 6, 128); beams.set(c, b); return b; }
export function drawTowers(ctx: C, e: MapElement, env: ElementEnv, first: () => { box: [number, number, number, number] }): void {
  if (!crowd) return; const { v, u, t, H } = { ...env, H: env.v.H }, t0 = t - (e.t ?? 0.4); if (t0 <= 0) return; const out = e.until === undefined ? 1 : 1 - smooth((t - e.until) / 0.5); if (out <= 0) return;
  let b = built.get(e); if (!b) { const s = first().box, fs = (e.place ? [e.place] : []).concat(e.places ?? []).map((p: any) => env.area(p).feature).filter(Boolean), W = Math.min(s[2] - s[0], (s[3] - s[1]) * 1.4), k = Math.max(1, Math.round((W * 10) / 52)), l = peopleIn(crowd, s, k, fs.length ? (p) => fs.some((f) => geoContains(f as never, p)) : undefined).sort((x, y) => y.at[1] - x.at[1]); built.set(e, (b = { l, top: Math.max(1, ...l.map((x) => x.people)) })); }
  const pic = beam(e.color ?? '#ffb02e'), high = H * 0.2 * (e.size ?? 1), d = e.dur ?? 1.8, l = b.l; let gap = 9 * u; { const c = l.length ? l[l.length >> 1].at : null, q = c && v.at(c), z = c && v.at([c[0] + (((first().box[2] - first().box[0]) || 1) / 52), c[1]]); if (q && z) gap = Math.max(4 * u, Math.min(26 * u, Math.abs(z[0] - q[0]) * 0.8)); }
  ctx.save(); for (const x of l) { const share = x.people / b.top; if (share < 0.004) continue; const q = v.at(x.at); if (!q || q[0] < -40 * u || q[0] > v.W + 40 * u || q[1] < -40 * u || q[1] > v.H + high) continue; const k = outBack(c01((t0 - (1 - share) * d * 0.55 - rnd(Math.round(x.at[0] * 50), Math.round(x.at[1] * 50)) * d * 0.2) / (d * 0.45)), 0.8) * out; if (k <= 0) continue; const h = Math.max(2.5 * u, share * high * k); ctx.globalAlpha = Math.min(1, 0.45 + share * 6) * out; ctx.drawImage(pic, q[0] - gap, q[1] - h, gap * 2, h); }
  ctx.restore();
}
/** what one full tower stands for */
export const towerText = (e: MapElement): string => { const b = built.get(e); if (!b) return ''; const n = b.top; return `tallest tower: ${n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1)} million` : `${Math.round(n / 1000)},000`} people`; };
