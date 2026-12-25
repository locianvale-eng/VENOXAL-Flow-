/**
 * Shared look and drawing helpers of the ready-made scenes (maps, charts, explainers, overlays, backgrounds).
 * A "look" ties everything together so that a whole video matches: colours, fonts, map style and background.
 */
export interface Look {
  id: string; name: string; use: string;
  bg: string; bg2: string; text: string; muted: string; card: string; line: string;
  accent: string; accent2: string;
  /** series colours, in fixed order (checked for colour-blind safety on `bg`) */
  series: string[]; good: string; bad: string;
  display: string; body: string; map: string; background: string; dark: boolean;
}
const MONT = "'Montserrat','Noto Sans','Noto Sans Devanagari',Arial,sans-serif", NOTO = "'Noto Sans','Noto Sans Devanagari','Segoe UI',Arial,sans-serif";
const SERIF = "'Martel','Noto Sans Devanagari',Georgia,serif";
export const LOOKS: Record<string, Look> = {
  midnight: { id: 'midnight', name: 'Midnight', use: 'Default. Deep navy with amber: facts, tech, money, geography', bg: '#0b1220', bg2: '#16233b', text: '#f4f7fb', muted: '#9fb0c6', card: 'rgba(255,255,255,0.07)', line: 'rgba(255,255,255,0.14)', accent: '#ffb020', accent2: '#3fb6ff', series: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'], good: '#2fbf71', bad: '#f0554b', display: MONT, body: NOTO, map: 'dark', background: 'gradient', dark: true },
  earth: { id: 'earth', name: 'Earth', use: 'Satellite maps and nature: documentaries, countries, travel', bg: '#07131c', bg2: '#0f2a33', text: '#f6fbf9', muted: '#a3bcb9', card: 'rgba(255,255,255,0.08)', line: 'rgba(255,255,255,0.15)', accent: '#ffd23f', accent2: '#35d0ba', series: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'], good: '#2fbf71', bad: '#f0554b', display: MONT, body: NOTO, map: 'satellite', background: 'stars', dark: true },
  daylight: { id: 'daylight', name: 'Daylight', use: 'Bright and clean: education, health, business', bg: '#f7f9fc', bg2: '#e6eef8', text: '#122033', muted: '#56677c', card: '#ffffff', line: 'rgba(18,32,51,0.12)', accent: '#e4572e', accent2: '#1f6feb', series: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300'], good: '#14804a', bad: '#c9302c', display: MONT, body: NOTO, map: 'light', background: 'grid', dark: false },
  vintage: { id: 'vintage', name: 'Vintage', use: 'Old paper and ink: history, empires, biographies', bg: '#efe2c4', bg2: '#dfcba0', text: '#33241a', muted: '#6f5a44', card: 'rgba(255,250,235,0.55)', line: 'rgba(51,36,26,0.22)', accent: '#a3321f', accent2: '#2f5d62', series: ['#1f6fa8', '#b5421f', '#1f8a6b', '#a87400', '#a8447a', '#4d7a00'], good: '#3e7d4f', bad: '#a3321f', display: SERIF, body: SERIF, map: 'vintage', background: 'paper', dark: false },
  neon: { id: 'neon', name: 'Neon', use: 'Loud and glowing: gaming, future, space, hooks', bg: '#0a0618', bg2: '#1c0b3a', text: '#ffffff', muted: '#b7a8dd', card: 'rgba(255,255,255,0.07)', line: 'rgba(180,140,255,0.22)', accent: '#ff3d9a', accent2: '#23e5ff', series: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'], good: '#2be38b', bad: '#ff5470', display: MONT, body: NOTO, map: 'neon', background: 'waves', dark: true },
  news: { id: 'news', name: 'News', use: 'Red and white newsroom: headlines, politics, current events', bg: '#101418', bg2: '#2a0f14', text: '#ffffff', muted: '#b9c0c8', card: 'rgba(255,255,255,0.08)', line: 'rgba(255,255,255,0.16)', accent: '#ff3b30', accent2: '#ffd60a', series: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'], good: '#2fbf71', bad: '#ff5a50', display: MONT, body: NOTO, map: 'political', background: 'rays', dark: true },
  ggt: { id: 'ggt', name: 'GGT', use: 'Bright, playful map Shorts on satellite pictures (theme ggt)', bg: '#0b1d3a', bg2: '#12407a', text: '#ffffff', muted: '#bcd3ee', card: 'rgba(255,255,255,0.1)', line: 'rgba(255,255,255,0.2)', accent: '#ffe100', accent2: '#ff3b30', series: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'], good: '#2bd46a', bad: '#ff4b3e', display: MONT, body: NOTO, map: 'satellite', background: 'rays', dark: true },
  knowledgia: { id: 'knowledgia', name: 'Knowledgia', use: 'Historical relief maps, heraldic colours, serif letters (theme knowledgia)', bg: '#2c3947', bg2: '#46586b', text: '#f6eedb', muted: '#c3c7c4', card: 'rgba(246,238,219,0.1)', line: 'rgba(246,238,219,0.24)', accent: '#e0b040', accent2: '#c8423b', series: ['#5b97d6', '#d9604a', '#4ba57a', '#d6a02c', '#a98ad0', '#8d9aa6'], good: '#5fb37c', bad: '#d9604a', display: SERIF, body: SERIF, map: 'relief', background: 'gradient', dark: true },
};
export type LookId = keyof typeof LOOKS;
export type LookInput = string | (Partial<Look> & { base?: string }) | undefined;
export function lookOf(l: LookInput): Look {
  if (typeof l === 'object') return { ...lookOf(l.base), ...l };
  const hit = LOOKS[l ?? 'midnight'];
  if (!hit) throw new Error(`Unknown look "${l}". Use one of: ${Object.keys(LOOKS).join(', ')}.`);
  return hit;
}

// ---- time ----
export const c01 = (x: number) => Math.max(0, Math.min(1, x));
export const smooth = (x: number) => { x = c01(x); return x * x * (3 - 2 * x); };
export const outCubic = (x: number) => 1 - (1 - c01(x)) ** 3;
export const outExpo = (x: number) => (x >= 1 ? 1 : 1 - 2 ** (-10 * c01(x)));
export const outBack = (x: number, s = 1.5) => { x = c01(x) - 1; return 1 + (s + 1) * x ** 3 + s * x * x; };
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
/** deterministic 0..1 noise */
export const rnd = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };

// ---- colour ----
export function rgb(c: string): [number, number, number] {
  let m = /^#([0-9a-f]{3})$/i.exec(c); if (m) c = '#' + [...m[1]].map((x) => x + x).join('');
  m = /^#([0-9a-f]{6})/i.exec(c); if (m) { const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
  const r = /rgba?\(([^)]+)\)/.exec(c); if (r) return r[1].split(',').slice(0, 3).map(Number) as [number, number, number];
  const named = NAMED[c.trim().toLowerCase()]; return named ? rgb(named) : [128, 128, 128];
}
/** colours by their plain name, in the tones of the maps */
export const NAMED: Record<string, string> = { brown: '#8b5a2b', blue: '#2f7fe0', red: '#e0393e', green: '#2fa65a', yellow: '#f5c542', orange: '#f08a24', white: '#ffffff', black: '#10161f', grey: '#8a93a0', gray: '#8a93a0', purple: '#8a4fd0', pink: '#ee5fa7', ice: '#bfe6ff', cyan: '#35c4e8', gold: '#f0b429' };
export const alpha = (c: string, a: number) => { const [r, g, b] = rgb(c); return `rgba(${r},${g},${b},${a})`; };
export function mix(a: string, b: string, u: number): string { const A = rgb(a), B = rgb(b); return `#${A.map((x, i) => Math.round(lerp(x, B[i], u)).toString(16).padStart(2, '0')).join('')}`; }
export const luminance = (c: string) => { const [r, g, b] = rgb(c).map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
/** black or white, whichever reads better on `c` */
export const inkOn = (c: string) => (luminance(c) > 0.32 ? '#10161f' : '#ffffff');

// ---- frame: one unit `u` is 1 px on a 1080 px short side, so sizes hold in 9:16, 16:9 and 1:1 ----
export interface Frame { W: number; H: number; u: number; tall: boolean; /** area for content: clear of captions and of the Shorts buttons */ box: Box }
export interface Box { x: number; y: number; w: number; h: number }
export function frameOf(W: number, H: number, captions = true): Frame {
  const u = Math.min(W, H) / 1080, tall = H > W * 1.2;
  const box = tall ? { x: W * 0.07, y: H * 0.115, w: W * 0.83, h: H * (captions ? 0.475 : 0.66) } : { x: W * 0.07, y: H * 0.09, w: W * 0.86, h: H * (captions ? 0.69 : 0.82) };
  return { W, H, u, tall, box };
}

// ---- text ----
type Ctx = CanvasRenderingContext2D;
export const font = (size: number, weight: number, family: string) => `${weight} ${Math.max(1, size)}px ${family}`;
export function wrapText(ctx: Ctx, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.split('\n')) {
    let cur = '';
    for (const w of para.split(/\s+/).filter(Boolean)) { const n = cur ? `${cur} ${w}` : w; if (cur && ctx.measureText(n).width > maxW) { out.push(cur); cur = w; } else cur = n; }
    out.push(cur);
  }
  return out;
}
export interface Fitted { size: number; lines: string[]; lh: number; h: number; w: number }
/** biggest size (<= max) at which the text fits the box; words are never cut */
export function fitText(ctx: Ctx, text: string, o: { w: number; h: number; max: number; min?: number; weight?: number; family: string; lh?: number; maxLines?: number }): Fitted {
  const lhK = o.lh ?? 1.14, min = o.min ?? o.max * 0.3; let size = o.max, res: Fitted;
  for (;;) {
    ctx.font = font(size, o.weight ?? 800, o.family);
    const lines = wrapText(ctx, text, o.w), w = Math.max(...lines.map((l) => ctx.measureText(l).width));
    res = { size, lines, lh: size * lhK, h: lines.length * size * lhK, w };
    if ((w <= o.w * 1.001 && res.h <= o.h && lines.length <= (o.maxLines ?? 99)) || size <= min) return res;
    size *= 0.94;
  }
}
/** draws fitted lines; `y` is the top of the block. `reveal` 0..1 brings lines up one after the other */
/** "a *hot* word" -> plain text and which words stood between stars */
export function stars(text: string): { text: string; hot: Set<number> } { const hot = new Set<number>(); let on = false; const out = text.split(/\s+/).map((w, i) => { const n = (w.match(/\*/g) ?? []).length; if (on || n) hot.add(i); if (n % 2) on = !on; return w.replace(/\*/g, ''); }); return { text: out.join(' '), hot }; }
export function drawLines(ctx: Ctx, f: Fitted, x: number, y: number, o: { align?: CanvasTextAlign; color: string; weight?: number; family: string; reveal?: number; /** words (counted from 0) in another colour, centred lines only */ hot?: Set<number>; hotColor?: string }) {
  let word = 0; ctx.save(); ctx.font = font(f.size, o.weight ?? 800, o.family); ctx.textAlign = o.align ?? 'left'; ctx.textBaseline = 'alphabetic'; ctx.fillStyle = o.color;
  const n = f.lines.length, a0 = ctx.globalAlpha;
  f.lines.forEach((l, i) => {
    const p = o.reveal === undefined ? 1 : outCubic(o.reveal * (1 + (n - 1) * 0.35) - i * 0.35); if (p <= 0) return;
    ctx.globalAlpha = a0 * p; ctx.fillText(l, x, y + f.lh * i + f.lh / 2 + f.size * 0.355 + (1 - p) * f.size * 0.5);
    if (o.hot?.size) { const y1 = y + f.lh * i + f.lh / 2 + f.size * 0.355 + (1 - p) * f.size * 0.5, ws = l.split(' '), x0 = x - ctx.measureText(l).width / 2; ctx.textAlign = 'left'; ctx.fillStyle = o.hotColor!; ws.forEach((w, k) => { if (o.hot!.has(word + k)) ctx.fillText(w, x0 + ctx.measureText(ws.slice(0, k).join(' ') + (k ? ' ' : '')).width, y1); }); word += ws.length; ctx.textAlign = o.align ?? 'left'; ctx.fillStyle = o.color; }
  });
  ctx.restore();
}
export function oneLine(ctx: Ctx, text: string, size: number, maxW: number, weight: number, family: string): number {
  ctx.font = font(size, weight, family); const w = ctx.measureText(text).width; return w > maxW ? size * (maxW / w) : size;
}
export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number | number[]) { ctx.beginPath(); ctx.roundRect(x, y, Math.max(0, w), Math.max(0, h), r); }
/** card with a soft shadow */
export function card(ctx: Ctx, look: Look, b: Box, r: number, u: number, fill = look.card) {
  ctx.save(); if (!look.dark) { ctx.shadowColor = 'rgba(20,30,50,0.14)'; ctx.shadowBlur = 28 * u; ctx.shadowOffsetY = 8 * u; }
  rr(ctx, b.x, b.y, b.w, b.h, r); ctx.fillStyle = fill; ctx.fill(); ctx.restore();
  rr(ctx, b.x, b.y, b.w, b.h, r); ctx.lineWidth = 1.5 * u; ctx.strokeStyle = look.line; ctx.stroke();
}
/** runs `fn` faded and shifted by the entrance progress p (0..1) */
export function enter(ctx: Ctx, p: number, dx: number, dy: number, fn: () => void) { if (p <= 0) return; ctx.save(); ctx.globalAlpha *= c01(p); ctx.translate(dx * (1 - p), dy * (1 - p)); fn(); ctx.restore(); }

// ---- numbers ----
/** 1234567 -> "1.23M" (short) or "1,234,567" */
export function num(v: number, o: { decimals?: number; short?: boolean; prefix?: string; unit?: string } = {}): string {
  const a = Math.abs(v); let s: string;
  if (o.short && a >= 1e4) { const [d, suf] = a >= 1e12 ? [1e12, 'T'] : a >= 1e9 ? [1e9, 'B'] : a >= 1e6 ? [1e6, 'M'] : [1e3, 'K']; const q = v / d; s = q.toLocaleString('en-US', { maximumFractionDigits: o.decimals ?? (Math.abs(q) >= 100 ? 0 : 1) }) + suf; }
  else s = v.toLocaleString('en-US', { minimumFractionDigits: o.decimals ?? 0, maximumFractionDigits: o.decimals ?? 0 });
  const unit = o.unit ?? ''; return `${o.prefix ?? ''}${s}${unit && /^[a-z]{2}/i.test(unit) ? ' ' : ''}${unit}`;
}
/** how many decimals the given values need (so 62.4 and 58 show as 62.4 and 58.0) */
export const decimalsOf = (vals: number[]) => Math.min(2, Math.max(0, ...vals.map((v) => (Math.abs(v) >= 1e4 ? 0 : (String(Math.round(v * 100) / 100).split('.')[1] ?? '').length))));
export function niceMax(v: number): number { if (v <= 0) return 1; const p = 10 ** Math.floor(Math.log10(v)), m = v / p; return (m <= 1 ? 1 : m <= 1.5 ? 1.5 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 3 ? 3 : m <= 4 ? 4 : m <= 5 ? 5 : m <= 6 ? 6 : m <= 8 ? 8 : 10) * p; }

// ---- pictures (flags, photos) ----
const images = new Map<string, HTMLImageElement>();
export function loadImage(url: string, what = 'picture'): Promise<HTMLImageElement> {
  let im = images.get(url); if (!im) { im = new Image(); im.crossOrigin = 'anonymous'; im.src = url; images.set(url, im); }
  return im.decode().then(() => im!, () => { images.delete(url); throw new Error(`${what} could not be loaded: ${url}`); });
}
export function imageOf(url: string | undefined): HTMLImageElement | null { if (!url) return null; const im = images.get(url); return im?.complete && im.naturalWidth ? im : null; }
export function cover(ctx: Ctx, im: HTMLImageElement, b: Box, zoom = 1) {
  const s = Math.max(b.w / im.naturalWidth, b.h / im.naturalHeight) * zoom, w = im.naturalWidth * s, h = im.naturalHeight * s;
  ctx.drawImage(im, b.x + (b.w - w) / 2, b.y + (b.h - h) / 2, w, h);
}
