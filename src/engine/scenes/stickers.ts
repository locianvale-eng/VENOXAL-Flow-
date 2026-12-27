/**
 * Stickers: about 210 small pictures by plain name ("crown", "cannon", "passport"). The most used ones are realistic (3D scans and models, all in one light:
 * scripts/stickers/real), kings and famous people are old paintings (people.ts), the others are drawn in two styles that are never mixed:
 * glossy with a white edge (theme ggt) and painted wood, metal and parchment with a dark edge (theme knowledgia). They live: they
 * drop in, move a little, answer a spoken word, and leave. Pure functions of time. Built by scripts/stickers/build.mjs.
 */
import list from './stickerList.json';
import real from './realStickers.json';
import { personOf, personPicture } from './people';
import { rnd, seedOfText } from './alive';
import { c01, lerp, mix, outBack, outCubic, smooth, type Box, type Look } from './kit';

type C = CanvasRenderingContext2D;
type Idle = 'calm' | 'bob' | 'rock' | 'swim' | 'spin' | 'turn' | 'flicker' | 'wave' | 'pulse' | 'march' | 'drive';
const LIST = list as unknown as Record<string, [also: string, sound: string, idle: Idle]>;
export const STICKER_NAMES = Object.keys(LIST);
/** these have a realistic picture (3D scan, 3D model, old painting): scripts/stickers/real */
export const REAL = new Set<string>(real.names);
export type StickerSet = 'ggt' | 'knowledgia';
export const DO = ['jump', 'shake', 'pulse', 'spin', 'grow', 'fall', 'ban'] as const;
/** the old-map looks take the painted set */
export const setOf = (look: Look | undefined, own?: string): StickerSet => (own === 'ggt' || own === 'knowledgia' ? own : look && ['knowledgia', 'vintage'].includes(look.id) ? 'knowledgia' : 'ggt');

const key = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '');
let names: Map<string, string> | null = null;
/** "Gold bars" -> "gold" */
export function findSticker(q: string): string | null {
  if (!names) { names = new Map(); for (const [k, [also]] of Object.entries(LIST)) for (const w of also.split(' ')) if (w && !names.has(w)) names.set(w, k); for (const k of STICKER_NAMES) names.set(k, k); }
  const k = key(q), hit = (x: string) => names!.get(x) ?? names!.get(x.replace(/s$/, '')) ?? names!.get(x.replace(/ies$/, 'y')); return hit(k) ?? (/\s/.test(q.trim()) ? q.trim().split(/\s+/).map((w) => hit(key(w))).filter(Boolean).at(-1) ?? null : null);
}
export function stickerProblem(q: unknown): string {
  if (typeof q !== 'string' || !q) return 'a sticker needs a name, such as "crown"'; if (findSticker(q) || personOf(q)) return '';
  const k = key(q), far = (a: string, b: string) => { let p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = r; } return p[b.length]; };
  const near = [...names!].map(([n, id]): [string, number] => [n === id ? id : `${n} (${id})`, n.startsWith(k) || k.startsWith(n) && n.length > 2 ? 0.5 : far(k, n)]).filter(([, d]) => d <= Math.max(1, k.length * 0.4)).sort((a, b) => a[1] - b[1]).slice(0, 4).map(([n]) => n);
  return `there is no sticker "${q}"${near.length ? `. Did you mean ${near.join(', ')}?` : ''} All names: node scripts/scenes.mjs stickers`;
}
export const stickerSound = (q: string | undefined): string => (q && LIST[findSticker(q) ?? '']?.[1]) || 'pop';
/** vehicles and animals that look to the right in their picture; the others look to the left */
const RIGHT = new Set(['plane', 'rocket', 'submarine', 'tank', 'galleon', 'cannon', 'dog']), REAL_RIGHT = new Set<string>(real.right);
export const facesRight = (q: string | undefined, drawn?: boolean): boolean => { const n = findSticker(q ?? '') ?? ''; return (REAL.has(n) && !drawn ? REAL_RIGHT : RIGHT).has(n); };
export const searchStickers = (q: string): string[] => { const k = key(q); return Object.entries(LIST).filter(([n, [also]]) => !k || n.includes(k) || also.includes(k)).map(([n, [also]]) => (also ? `${n} (${also.split(' ').join(', ')})` : n)); };
/** where a moment is meant: a second, or a spoken word that syncLabels has turned into a second */
export const moment = (x: unknown): number | undefined => (typeof x === 'number' ? x : undefined);

// ---------------------------------------------------------------- the picture
export interface Sticker { pic: HTMLCanvasElement; grey: HTMLCanvasElement; shade: HTMLCanvasElement; /** width over height */ ratio: number; name: string; /** a realistic picture: soft edge, shadow at its foot */ real?: boolean; photo?: CanvasImageSource & { naturalWidth: number; naturalHeight: number } }
const S = 360, EDGE = 13, ready = new Map<string, Sticker>(), making = new Map<string, Promise<Sticker>>();
const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
const canvas = (w: number, h: number): [HTMLCanvasElement, C] => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.round(w)); c.height = Math.max(1, Math.round(h)); return [c, c.getContext('2d', { willReadFrequently: true })!]; };
/** paint of an old map: fewer colours, warm light, a brushed surface */
function painted(x: C, w: number, h: number, seed: number) {
  const im = x.getImageData(0, 0, w, h), d = im.data; for (let i = 0; i < d.length; i += 4) { if (!d[i + 3]) continue; const X = (i / 4) % w, Y = (i / 4 / w) | 0, L = 0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2], g = 1 + (rnd(seed, (X >> 1) + (Y >> 3) * 999, 3) - 0.5) * 0.13 + (rnd(seed, X, Y) - 0.5) * 0.05, steep = (v: number) => 255 * smooth((v / 255) * 0.86 + 0.02); [1.02, 0.93, 0.74].forEach((m, k) => { d[i + k] = Math.min(255, (steep(L + (d[i + k] - L) * 0.62) * 0.55 + (L + (d[i + k] - L) * 0.62) * 0.4) * m * g); }); }
  x.putImageData(im, 0, 0);
}
/** a realistic picture gets no outline: a soft dark air around it keeps it clear of the map; in the old look it is a little warmer */
function plain(im: CanvasImageSource, iw: number, ih: number, set: StickerSet, name: string): Sticker {
  const k = 480 / Math.max(iw, ih), W = Math.round(iw * k), H = Math.round(ih * k), E = 14, [pic, x] = canvas(W + 2 * E, H + 2 * E); x.imageSmoothingQuality = 'high'; const old = set === 'knowledgia' ? ' sepia(0.22) saturate(0.9) contrast(1.04)' : ' saturate(1.08) contrast(1.05)';
  const [soft, hx] = canvas(pic.width, pic.height); hx.filter = 'blur(7px)'; hx.drawImage(im, E, E, W, H); hx.filter = 'none'; hx.globalCompositeOperation = 'source-in'; hx.fillStyle = '#05070c'; hx.fillRect(0, 0, soft.width, soft.height); x.globalAlpha = 0.5; x.drawImage(soft, 0, 0); x.globalAlpha = 1; x.filter = old.trim(); x.drawImage(im, E, E, W, H); x.filter = 'none';
  const [grey, gx] = canvas(pic.width, pic.height); gx.filter = 'grayscale(1) brightness(0.86)'; gx.drawImage(pic, 0, 0); gx.filter = 'none'; const q = 0.25, [shade, sx] = canvas(pic.width * q + 24, pic.height * q + 24); sx.filter = 'blur(3px)'; sx.drawImage(im, 12 + E * q, 12 + E * q, W * q, H * q); sx.filter = 'none'; sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#05070c'; sx.fillRect(0, 0, shade.width, shade.height); return { pic, grey, shade, ratio: pic.width / pic.height, name, real: true };
}
function dress(im: CanvasImageSource, iw: number, ih: number, set: StickerSet, name: string): Sticker {
  // cut to what is drawn, then the same height for all
  const k0 = 480 / Math.max(iw, ih), [raw, rx] = canvas(iw * k0, ih * k0); rx.drawImage(im, 0, 0, raw.width, raw.height); const a = rx.getImageData(0, 0, raw.width, raw.height).data; let l = raw.width, r = 0, t = raw.height, b = 0;
  for (let y = 0; y < raw.height; y++) for (let x = 0; x < raw.width; x++) if (a[(y * raw.width + x) * 4 + 3] > 20) { if (x < l) l = x; if (x > r) r = x; if (y < t) t = y; if (y > b) b = y; } if (r <= l || b <= t) { l = t = 0; r = raw.width - 1; b = raw.height - 1; }
  const w = r - l + 1, h = b - t + 1, k = (S - 2 * EDGE) / Math.max(w, h), W = Math.round(w * k), H = Math.round(h * k), [cut, cx] = canvas(W, H); cx.imageSmoothingQuality = 'high'; cx.drawImage(im, l / k0, t / k0, w / k0, h / k0, 0, 0, W, H); if (set === 'knowledgia') painted(cx, W, H, seedOfText(name));
  const [sil, sx] = canvas(W, H); sx.drawImage(cut, 0, 0); sx.globalCompositeOperation = 'source-in'; const [pic, px] = canvas(W + 2 * EDGE, H + 2 * EDGE), ring = (color: string, q: number) => { sx.fillStyle = color; sx.fillRect(0, 0, W, H); for (let i = 0; i < 32; i++) px.drawImage(sil, EDGE + Math.cos((i / 32) * 6.2832) * q, EDGE + Math.sin((i / 32) * 6.2832) * q); };
  if (set === 'ggt') { ring('#ffffff', EDGE - 3); } else { ring('#24160c', EDGE - 5); } px.drawImage(cut, EDGE, EDGE);
  const [grey, gx] = canvas(pic.width, pic.height); gx.drawImage(pic, 0, 0); { const m = gx.getImageData(0, 0, grey.width, grey.height), d = m.data; for (let i = 0; i < d.length; i += 4) { const L = (0.3 * d[i] + 0.59 * d[i + 1] + 0.11 * d[i + 2]) * 0.86; d[i] = d[i + 1] = d[i + 2] = L; } gx.putImageData(m, 0, 0); }
  const q = 0.25, [shade, hx] = canvas(pic.width * q + 24, pic.height * q + 24); hx.filter = 'blur(3px)'; hx.drawImage(pic, 12, 12, pic.width * q, pic.height * q); hx.filter = 'none'; hx.globalCompositeOperation = 'source-in'; hx.fillStyle = '#05070c'; hx.fillRect(0, 0, shade.width, shade.height);
  return { pic, grey, shade, ratio: pic.width / pic.height, name };
}
/** what a sticker shows: its name (or a person's, then an old painting), or the address of a picture; `drawn` = the drawing instead of the realistic picture */
export interface Pick { name?: string; image?: string; drawn?: boolean }
const NO_DRAWING = new Set(['knight']);
/** the file behind a sticker */
export function fileOf(q: Pick): { id: string; url: string; kind: 'photo' | 'real' | 'drawn' } {
  if (q.image) return { id: q.image, url: q.image, kind: 'photo' }; const n = findSticker(q.name ?? ''), p = personOf(q.name ?? ''); if (p && !(n && n === key(q.name ?? ''))) return { id: `person/${p.id}`, url: base + personPicture(p), kind: 'photo' };
  return n && REAL.has(n) && (!q.drawn || NO_DRAWING.has(n)) ? { id: `real/${n}`, url: `${base}stickers/real/${n}.webp`, kind: 'real' } : { id: `${n}`, url: `${base}stickers/${n}.svg`, kind: 'drawn' };
}
/** loads one; a photo or painting gets a white edge */
export function loadSticker(q: Pick, set: StickerSet): Promise<Sticker> {
  const f = fileOf(q), id = `${set}/${f.id}`, had = making.get(id); if (had) return had;
  const p = (async () => { const im = new Image(); im.crossOrigin = 'anonymous'; im.src = f.url; await im.decode().catch(() => { making.delete(id); throw new Error(`sticker could not be loaded: ${q.image ?? q.name}`); }); const s = (f.kind === 'real' ? plain : dress)(im, im.naturalWidth, im.naturalHeight, set, id); if (f.kind === 'photo') s.photo = im; ready.set(id, s); return s; })(); making.set(id, p); return p;
}
export const stickerOf = (q: Pick, set: StickerSet): Sticker | undefined => ready.get(`${set}/${fileOf(q).id}`);
/** width and height it takes when it is asked to be h high: wide things get wider, not taller */
export const stickerSize = (s: Sticker, h: number, badge?: unknown): [number, number] => { if (badge) return [h, h]; const w = (h * s.ratio) / Math.sqrt(Math.max(1, s.ratio)); return [w, w / s.ratio]; };

// ---------------------------------------------------------------- life
export interface Life { /** seconds since it came */ t: number; /** seconds since it goes; below 0 = stays */ gone?: number; idle?: Idle; seed?: number; /** seconds since the word it answers to; below 0 = not yet */ react?: number; does?: string; /** size 0..1 of the small movements */ calm?: number }
export interface Pose { x: number; y: number; rot: number; sx: number; sy: number; a: number; /** 0..1: how far it is forbidden */ ban: number; skew: number }
/** where and how a sticker stands, in parts of its height. Four states: arrives, stands, answers, leaves */
export function poseOf(l: Life): Pose {
  const { t } = l, q: Pose = { x: 0, y: 0, rot: 0, sx: 1, sy: 1, a: c01(t / 0.1), ban: 0, skew: 0 }; if (t <= 0) return { ...q, a: 0 };
  // it falls the last bit, lands and is squeezed for a moment
  const land = 0.24, k = c01(t / land); q.y -= (1 - k * k) * 0.55; const s0 = lerp(0.55, 1, outCubic(k)), hit = t - land, sq = hit > 0 ? Math.exp(-hit * 8.5) * Math.cos(hit * 24) * 0.17 : -0.08 * k; q.sx = s0 * (1 + sq); q.sy = s0 * (1 - sq);
  const p = rnd(l.seed ?? 1, 1) * 6.28, m = c01((t - 0.5) / 0.8) * (l.calm ?? 1), sin = (f: number, o = 0) => Math.sin(t * f + p + o);
  switch (l.idle ?? 'calm') {
    case 'bob': q.y -= (0.035 + 0.035 * sin(2.1)) * m; q.rot += 0.03 * sin(1.3) * m; break;
    case 'rock': q.rot += 0.06 * sin(1.7) * m; q.y += 0.02 * sin(2.3, 1) * m; break;
    case 'swim': q.x += 0.05 * sin(1.4) * m; q.rot += 0.05 * sin(2.2, 1) * m; q.y += 0.02 * sin(1.9, 2) * m; break;
    case 'spin': { const w = ((t + p) % 3.4) / 0.75; if (w < 1 && t > 1) q.sx *= Math.cos(smooth(w) * Math.PI * 2); else q.rot += 0.015 * sin(1.4) * m; break; }
    case 'turn': q.rot += (t - 0.5) * 0.35 * m; break;
    case 'flicker': q.sy *= 1 + (0.05 * sin(7.3) + 0.035 * sin(11.9, 2)) * m; q.skew += 0.05 * sin(5.1, 1) * m; break;
    case 'wave': q.skew += 0.06 * sin(1.9) * m; break;
    case 'pulse': { const w = 1 + 0.04 * Math.max(0, sin(3.6)) * m; q.sx *= w; q.sy *= w; break; }
    case 'march': q.y -= 0.045 * Math.abs(sin(5.2)) * m; q.rot += 0.035 * sin(5.2) * m; break;
    case 'drive': q.y -= 0.012 * Math.abs(sin(9)) * m; q.rot += 0.01 * sin(7, 1) * m; break;
    default: q.rot += 0.018 * sin(1.35) * m; q.sy *= 1 + 0.01 * sin(1.8, 1) * m;
  }
  const r = l.react ?? -1; if (r > 0) switch (l.does ?? 'jump') {
    case 'shake': q.rot += Math.exp(-r * 4) * Math.sin(r * 34) * 0.24; break;
    case 'pulse': { const w = 1 + 0.38 * Math.sin(Math.PI * c01(r / 0.45)); q.sx *= w; q.sy *= w; break; }
    case 'grow': { const w = 1 + 0.5 * outBack(r / 0.45); q.sx *= w; q.sy *= w; break; }
    case 'spin': q.sx *= Math.cos(smooth(r / 0.8) * Math.PI * 4); break;
    case 'fall': { const w = c01(r / 0.55); q.rot += (w * w * 1.45 - (r > 0.55 ? Math.exp(-(r - 0.55) * 7) * Math.sin((r - 0.55) * 20) * 0.12 : 0)); q.a *= 1 - 0.25 * w; break; }
    case 'ban': q.ban = c01(r / 0.28); q.rot += Math.exp(-r * 5) * Math.sin(r * 30) * 0.12; break;
    default: { const w = r / 0.46; if (w < 1) { q.y -= Math.sin(Math.PI * w) * 0.42; q.sy *= 1 + 0.12 * Math.sin(Math.PI * w); } else { const e = Math.exp(-(r - 0.46) * 9) * Math.cos((r - 0.46) * 24) * 0.16; q.sx *= 1 + e; q.sy *= 1 - e; } }
  }
  const g = l.gone ?? -1; if (g > 0) { const w = c01(g / 0.32), z = w < 0.3 ? 1 + 0.1 * Math.sin((w / 0.3) * Math.PI * 0.5) : 1.1 * (1 - smooth((w - 0.3) / 0.7)); q.sx *= z; q.sy *= z; q.a *= 1 - smooth((w - 0.6) / 0.4); }
  return q;
}
export interface Draw { x: number; /** foot */ y: number; /** height in px */ h: number; life: Life; badge?: 'circle' | 'hexagon' | false; color?: string; flip?: boolean; set: StickerSet; a?: number; /** no shadow on the ground (over a picture) */ flat?: boolean }
const BAN = '#e3202b';
/** draws one sticker and gives the box it takes */
export function drawSticker(ctx: C, s: Sticker, o: Draw): Box {
  const l = { ...o.life }, idle = LIST[s.name.split('/').at(-1)!]?.[2]; l.idle ??= o.badge || (s.real && ['spin', 'flicker', 'wave', 'turn'].includes(idle)) ? 'calm' : idle; const p = poseOf(l), { h } = o, [pw, ph] = stickerSize(s, h), box = o.badge ? { x: o.x - h / 2, y: o.y - h, w: h, h } : { x: o.x - pw / 2, y: o.y - ph, w: pw, h: ph }; if (p.a <= 0) return box;
  const old = o.set === 'knowledgia', a0 = ctx.globalAlpha * p.a * (o.a ?? 1), cy = -h / 2; ctx.save(); ctx.imageSmoothingQuality = 'high'; ctx.translate(o.x, o.y);
  if (s.real && !o.badge && !o.flat) { const up = Math.max(0, -p.y), R = pw * 0.44 * (1 + up * 0.4); ctx.save(); ctx.globalAlpha = a0 * 0.55 * (1 - 0.8 * c01(up / 0.5)); ctx.translate(0, -ph * 0.045); ctx.scale(1, 0.24); const g = ctx.createRadialGradient(0, 0, R * 0.2, 0, 0, R); g.addColorStop(0, 'rgba(5,7,12,0.9)'); g.addColorStop(1, 'rgba(5,7,12,0)'); ctx.fillStyle = g; ctx.fillRect(-R, -R, 2 * R, 2 * R); ctx.restore(); }
  // the shadow lies on the map: light comes from the upper left; it stays on the ground when the sticker jumps
  if (!o.flat) { const up = Math.max(0, -p.y); ctx.save(); ctx.globalAlpha = a0 * 0.42 * (1 - 0.6 * c01(up / 0.6)); ctx.translate(up * h * 0.5, up * h * 0.12); if (o.badge) { ctx.beginPath(); ctx.ellipse(h * 0.07, cy + h * 0.09, h * 0.53 * Math.abs(p.sx), h * 0.53 * p.sy, 0, 0, 7); ctx.fillStyle = '#05070c'; ctx.filter = 'none'; ctx.fill(); } else { ctx.transform(1, 0, -0.55, 0.36, 0, 0); ctx.scale(p.sx * (o.flip ? -1 : 1), p.sy); ctx.drawImage(s.shade, -pw / 2 - pw * 0.03, -ph * 1.03, pw * 1.06, ph * 1.06); } ctx.restore(); }
  ctx.globalAlpha = a0; ctx.translate(p.x * h, p.y * h); const mid = o.badge || l.idle === 'turn' || l.does === 'spin' ? (o.badge ? cy : -ph / 2) : 0; ctx.translate(0, mid); ctx.rotate(p.rot); ctx.transform(1, 0, p.skew, 1, 0, 0); ctx.scale(p.sx, p.sy); ctx.translate(0, -mid);
  if (o.badge) {
    const R = h / 2, path = (r: number) => { ctx.beginPath(); if (o.badge === 'hexagon') { const c = r * 0.16; for (let i = 0; i < 6; i++) { const w = (i / 6) * Math.PI * 2 - Math.PI / 2, v = ((i + 1) / 6) * Math.PI * 2 - Math.PI / 2, A = [Math.cos(w) * r, Math.sin(w) * r], B = [Math.cos(v) * r, Math.sin(v) * r], n = Math.hypot(B[0] - A[0], B[1] - A[1]); const e = (q: number) => [A[0] + ((B[0] - A[0]) * q) / n, cy + A[1] + ((B[1] - A[1]) * q) / n]; const s1 = e(c), s2 = e(n - c); if (i) ctx.lineTo(s1[0], s1[1]); else ctx.moveTo(s1[0], s1[1]); ctx.lineTo(s2[0], s2[1]); ctx.quadraticCurveTo(B[0], cy + B[1], B[0] + ((Math.cos(((i + 2) / 6) * Math.PI * 2 - Math.PI / 2) * r - B[0]) * c) / n, cy + B[1] + ((Math.sin(((i + 2) / 6) * Math.PI * 2 - Math.PI / 2) * r - B[1]) * c) / n); } ctx.closePath(); } else ctx.arc(0, cy, r, 0, 7); };
    const c = mix(o.color ?? (old ? '#7a5a33' : '#2f7fe0'), BAN, p.ban), g = ctx.createLinearGradient(0, cy - R, 0, cy + R); g.addColorStop(0, mix(c, '#ffffff', old ? 0.18 : 0.32)); g.addColorStop(0.5, c); g.addColorStop(1, mix(c, '#000000', 0.32)); path(R); ctx.fillStyle = old ? '#2a190c' : '#ffffff'; ctx.fill(); path(R * 0.91); ctx.fillStyle = g; ctx.fill(); if (old) { path(R * 0.84); ctx.lineWidth = R * 0.035; ctx.strokeStyle = 'rgba(255,226,160,0.65)'; ctx.stroke(); }
    if (s.photo) { const iw = s.photo.naturalWidth, ih = s.photo.naturalHeight, f = (2 * R * 0.86) / Math.min(iw, ih); ctx.save(); path(R * 0.86); ctx.clip(); ctx.drawImage(s.photo, (-iw * f) / 2, cy - (ih * f) * (ih > iw ? 0.42 : 0.5), iw * f, ih * f); ctx.restore(); }
    else { const z = (h * 0.62) / Math.max(1, s.ratio), w = z * s.ratio, im = p.ban > 0.5 ? s.grey : s.pic; ctx.scale(o.flip ? -1 : 1, 1); ctx.drawImage(im, -w / 2, cy - z / 2, w, z); ctx.scale(o.flip ? -1 : 1, 1); }
  } else { ctx.save(); if (o.flip) ctx.scale(-1, 1); ctx.drawImage(s.pic, -pw / 2, -ph, pw, ph); if (p.ban > 0) { ctx.globalAlpha = a0 * p.ban; ctx.drawImage(s.grey, -pw / 2, -ph, pw, ph); } ctx.restore(); }
  if (p.ban > 0) { const y = o.badge ? cy : -ph / 2, R = (o.badge ? h * 0.44 : Math.max(pw, ph) * 0.53) * lerp(1.7, 1, outCubic(p.ban)), to = c01(p.ban * 1.4 - 0.4); ctx.globalAlpha = a0 * c01(p.ban * 2); ctx.lineCap = 'round'; for (const [c, w] of [['rgba(255,255,255,0.95)', 0.2], [o.badge ? '#ffffff' : BAN, 0.13]] as [string, number][]) { if (o.badge && w > 0.15) continue; ctx.strokeStyle = c; ctx.lineWidth = R * w; ctx.beginPath(); ctx.arc(0, y, R, 0, 7); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-R * 0.7, y - R * 0.7); ctx.lineTo(lerp(-R * 0.7, R * 0.7, to), y + lerp(-R * 0.7, R * 0.7, to)); ctx.stroke(); } }
  ctx.restore(); return box;
}
