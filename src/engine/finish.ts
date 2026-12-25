/**
 * The finish of the whole picture: one option, "finish": "cinematic" | "clean" | "documentary".
 * Every scene is brought to the same light and white, then one colour table, soft glow, vignette, a hair of lens colour edge, grain.
 * Texts are drawn again on top, straight from the source: sharp, not coloured, not blurred.
 * All numbers come from the frame and its scene only, so the same frame looks the same in every run and nothing flickers.
 */
import type { StudioProject } from '../types/studio';

export interface FinishLook { /** light and white all scenes are brought to */ level: number; warm: number; contrast: number; sat: number; lift: number; /** colour of the dark and the bright parts */ dark: RGB; light: RGB; glow: number; vignette: number; grain: number; edge: number; blur: number }
export interface Finish extends Partial<FinishLook> { name?: string; strength?: number; /** .cube file */ lut?: string; lutStrength?: number; cube?: string; match?: number }
export type RGB = [number, number, number];
export const FINISHES: Record<string, FinishLook> = {
  cinematic: { level: 0.4, warm: 0.01, contrast: 0.22, sat: 0.96, lift: 0.012, dark: [-0.012, 0.004, 0.022], light: [0.022, 0.006, -0.02], glow: 0.2, vignette: 0.24, grain: 0.03, edge: 0.0016, blur: 6 },
  clean: { level: 0.46, warm: 0, contrast: 0.1, sat: 1.06, lift: 0, dark: [0, 0, 0], light: [0, 0, 0], glow: 0.1, vignette: 0.1, grain: 0.01, edge: 0, blur: 5 },
  documentary: { level: 0.43, warm: 0.015, contrast: 0.06, sat: 0.86, lift: 0.03, dark: [0.008, 0.004, 0], light: [0.012, 0.006, -0.012], glow: 0.13, vignette: 0.18, grain: 0.045, edge: 0.0009, blur: 6 },
};
const NUM: (keyof Finish)[] = ['strength', 'lutStrength', 'match', 'level', 'warm', 'contrast', 'sat', 'lift', 'glow', 'vignette', 'grain', 'edge', 'blur'];
export function finishProblem(f: unknown): string {
  const names = Object.keys(FINISHES).join(', '); if (f === undefined || f === false) return ''; const o = typeof f === 'string' ? { name: f } : (f as Finish);
  if (!o || typeof o !== 'object' || Array.isArray(o)) return `finish is one of ${names}, or {"name": "cinematic", "strength": 0.8}.`;
  if (o.name !== undefined && !FINISHES[o.name]) return `finish does not know "${o.name}". It is one of ${names}.`;
  for (const [k, v] of Object.entries(o)) { if (k === 'name' || k === 'lut') continue; if (!NUM.includes(k as keyof Finish)) return `finish does not know "${k}". It takes: name, lut, ${NUM.join(', ')}.`; if (typeof v !== 'number' || !Number.isFinite(v)) return `finish: ${k} is a number.`; }
  if (o.lut !== undefined && !/\.cube$/i.test(String(o.lut))) return 'finish: lut is a .cube file.'; return '';
}
/** all values, with `strength` worked in; a colour table alone changes the colours only */
export const finishOf = (f: Finish): FinishLook & Finish => {
  const b = FINISHES[f.name ?? 'clean'], k = f.strength ?? 1, only = !f.name && f.lut !== undefined, out = { ...b, ...f } as FinishLook & Finish; for (const x of ['contrast', 'lift', 'warm', 'glow', 'vignette', 'grain', 'edge'] as const) out[x] = (f[x] ?? (only ? 0 : b[x])) * k; out.sat = 1 + ((f.sat ?? (only ? 1 : b.sat)) - 1) * k;
  out.dark = b.dark.map((v) => (only ? 0 : v * k)) as RGB; out.light = b.light.map((v) => (only ? 0 : v * k)) as RGB; out.match = f.match ?? (only ? 0 : k); return out;
};

export interface Cube { size: number; dim: 1 | 3; min: RGB; max: RGB; data: Float32Array }
/** .cube colour table (Adobe / Resolve): 1D and 3D, comments and any order of the header */
export function parseCube(text: string): Cube {
  let size = 0, dim: 1 | 3 = 3, min: RGB = [0, 0, 0], max: RGB = [1, 1, 1]; const v: number[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const l = raw.replace(/#.*/, '').trim(); if (!l) continue; const w = l.split(/\s+/);
    if (/^LUT_[13]D_SIZE$/i.test(w[0])) { size = Number(w[1]); dim = w[0][4] === '1' ? 1 : 3; } else if (/^DOMAIN_MIN$/i.test(w[0])) min = w.slice(1, 4).map(Number) as RGB; else if (/^DOMAIN_MAX$/i.test(w[0])) max = w.slice(1, 4).map(Number) as RGB;
    else if (/^LUT_[13]D_INPUT_RANGE$/i.test(w[0])) { min = [Number(w[1]), Number(w[1]), Number(w[1])]; max = [Number(w[2]), Number(w[2]), Number(w[2])]; } else if (/^[-+.\d]/.test(w[0])) { if (w.length < 3) throw new Error(`.cube: a row needs three numbers, found "${l}"`); v.push(Number(w[0]), Number(w[1]), Number(w[2])); }
  }
  const want = dim === 3 ? size ** 3 : size; if (!(size >= 2 && size <= (dim === 3 ? 129 : 65536))) throw new Error('.cube: no LUT_3D_SIZE or LUT_1D_SIZE'); if (v.length !== want * 3 || v.some((x) => !Number.isFinite(x))) throw new Error(`.cube: ${want} rows expected, ${Math.floor(v.length / 3)} found`);
  return { size, dim, min, max, data: Float32Array.from(v) };
}
/** colour through the table, between its points in a straight line */
export function throughCube(c: Cube, rgb: RGB): RGB {
  const n = c.size - 1, p = rgb.map((x, i) => Math.max(0, Math.min(1, (x - c.min[i]) / (c.max[i] - c.min[i]))) * n), lo = p.map((x) => Math.min(n - 1, Math.floor(x))), f = p.map((x, i) => x - lo[i]);
  if (c.dim === 1) return p.map((_, i) => c.data[lo[i] * 3 + i] * (1 - f[i]) + c.data[(lo[i] + 1) * 3 + i] * f[i]) as RGB;
  const out: RGB = [0, 0, 0]; for (let k = 0; k < 8; k++) { const d = [k & 1, (k >> 1) & 1, k >> 2], w = d.reduce((a, x, i) => a * (x ? f[i] : 1 - f[i]), 1); if (!w) continue; const at = ((lo[2] + d[2]) * c.size ** 2 + (lo[1] + d[1]) * c.size + lo[0] + d[0]) * 3; for (let i = 0; i < 3; i++) out[i] += c.data[at + i] * w; } return out;
}
const lum = (c: RGB) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2], c01 = (x: number) => Math.max(0, Math.min(1, x));
/** what the look makes of one colour */
export function lookColor(f: FinishLook, c: RGB): RGB {
  const s = (x: number) => { const y = c01(x), curve = y * y * (3 - 2 * y); return y + (curve - y) * f.contrast * 2; };
  let o = c.map(s) as RGB; const l = lum(o); o = o.map((x) => l + (x - l) * f.sat) as RGB; const d = (1 - l) ** 2 * Math.min(1, l * 6), h = 5 * l * l * (1 - l);   // white stays white
  return o.map((x, i) => c01(f.lift + x * (1 - f.lift) + f.dark[i] * d + f.light[i] * h)) as RGB;
}
/** gain per colour that brings a scene with mean colour `m` to the common light and white; careful on purpose: a dark scene stays a dark scene */
export function sceneGain(m: RGB, f: FinishLook, k = 1): RGB {
  const l = Math.max(0.02, lum(m)), e = Math.max(0.88, Math.min(1.16, (f.level / l) ** 0.3)), white: RGB = [1 + f.warm, 1, 1 - f.warm];
  return m.map((x, i) => 1 + (e * Math.max(0.95, Math.min(1.05, ((l * white[i]) / Math.max(0.02, x)) ** 0.22)) - 1) * k) as RGB;
}
/** gain at time t: constant inside a scene, goes over in the transition */
export function gainAt(scenes: { start: number; end: number; over: number; gain?: RGB }[], t: number): RGB {
  let i = 0; while (i + 1 < scenes.length && t >= scenes[i + 1].start) i++; const s = scenes[i], g = s?.gain ?? ([1, 1, 1] as RGB), p = scenes[i - 1]?.gain; if (!p || !(s.over > 0) || t >= s.start + s.over) return g;
  const w = c01((t - s.start) / s.over); return g.map((x, j) => p[j] + (x - p[j]) * w) as RGB;
}
export const finishScenes = (p: StudioProject) => (p.tracks.find((t) => t.type === 'video')?.clips ?? []).filter((c) => c.assetId).map((c) => ({ start: c.startTime, end: c.startTime + c.duration, over: c.transitionIn && c.transitionIn !== 'none' ? c.transitionDuration ?? 0.4 : 0, gain: undefined as RGB | undefined })).sort((a, b) => a.start - b.start);

// ---------------------------------------------------------------- texts: found while drawing, kept out of the finish
let mask: CanvasRenderingContext2D | null = null, hide = false;
/** a plate that belongs to a label: stays as clear as its text */
export function maskPlate(ctx: CanvasRenderingContext2D, path: (c: CanvasRenderingContext2D) => void) { if (!mask || ctx.canvas.width !== mask.canvas.width || ctx.canvas.height !== mask.canvas.height) return; mask.save(); mask.setTransform(ctx.getTransform()); mask.globalAlpha = ctx.globalAlpha; mask.fillStyle = '#fff'; path(mask); mask.fill(); mask.restore(); }
/** draw with every text also noted on `m`, or (m = null) without any text */
export function withTexts(m: CanvasRenderingContext2D | null, W: number, H: number, run: () => void) {
  const P = CanvasRenderingContext2D.prototype, fill = P.fillText, stroke = P.strokeText; mask = m; hide = !m;
  const wrap = (old: typeof fill, line: boolean) => function (this: CanvasRenderingContext2D, text: string, x: number, y: number, max?: number) {
    const full = this.canvas.width === W && this.canvas.height === H; if (!(full && hide)) { if (max === undefined) old.call(this, text, x, y); else old.call(this, text, x, y, max); } if (!full || !mask || this === mask) return;
    const st = String(line ? this.strokeStyle : this.fillStyle), al = /rgba\([^)]*,\s*([\d.]+)\)/.exec(st); mask.save(); mask.setTransform(this.getTransform()); mask.font = this.font; mask.textAlign = this.textAlign; mask.textBaseline = this.textBaseline; mask.letterSpacing = this.letterSpacing; mask.lineWidth = this.lineWidth; mask.lineJoin = this.lineJoin; mask.miterLimit = this.miterLimit; mask.globalAlpha = this.globalAlpha * (al ? Number(al[1]) : 1); mask.fillStyle = mask.strokeStyle = '#fff';
    if (max === undefined) old.call(mask, text, x, y); else old.call(mask, text, x, y, max); mask.restore();
  };
  P.fillText = wrap(fill, false); P.strokeText = wrap(stroke, true); try { run(); } finally { P.fillText = fill; P.strokeText = stroke; mask = null; hide = false; }
}

// ---------------------------------------------------------------- the picture, in one pass on the graphics card
const FRAG = `#version 300 es
precision highp float; precision highp sampler3D; in vec2 v; out vec4 o; uniform sampler2D pic, texts, glowT; uniform sampler3D table; uniform vec3 gain; uniform vec2 res; uniform float n, glow, vig, grain, edge, seed;
float hash(vec3 p) { p = fract(p * vec3(.1031, .1030, .0973)); p += dot(p, p.yzx + 33.33); return fract((p.x + p.y) * p.z); }
void main() {
  vec2 d = v - .5, q = d * vec2(res.x / res.y, 1.) / length(vec2(res.x / res.y, 1.)) * 2.; float r2 = dot(q, q); vec3 c = texture(pic, v).rgb;
  if (edge > 0.) { vec2 e = d * edge * r2; c.r = texture(pic, v + e).r; c.b = texture(pic, v - e).b; }
  c = clamp(c * gain / (1. + max(gain - 1., 0.) * c), 0., 1.); vec3 g = texture(glowT, v).rgb * glow; c = 1. - (1. - c) * (1. - g);
  c = texture(table, c * (n - 1.) / n + .5 / n).rgb; c *= 1. - vig * smoothstep(.25, 1.15, r2);
  vec2 px = floor(v * res); float l = dot(c, vec3(.3, .59, .11)), z = hash(vec3(px, seed)) + hash(vec3(px + 71., seed)) - 1.; c += z * grain * (1. - .6 * abs(l * 2. - 1.));
  c += (hash(vec3(px + 13., 1.)) - .5) / 255.; vec4 t = texture(texts, v); o = vec4(clamp(c, 0., 1.) * (1. - t.a) + t.rgb, 1.);
}`;
export class FinishPass {
  private gl: WebGL2RenderingContext; private prog: WebGLProgram; private tex: WebGLTexture[]; readonly canvas = document.createElement('canvas'); private small = document.createElement('canvas'); private bright = document.createElement('canvas'); private u = (k: string) => this.gl.getUniformLocation(this.prog, k); readonly f: FinishLook & Finish;
  constructor(readonly W: number, readonly H: number, f: Finish) {
    this.f = finishOf(f); this.canvas.width = W; this.canvas.height = H; const gl = (this.gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true, antialias: false, alpha: false })!); if (!gl) throw new Error('finish: this browser has no WebGL2');
    const sh = (type: number, src: string) => { const s = gl.createShader(type)!; gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('finish: ' + gl.getShaderInfoLog(s)); return s; };
    const p = (this.prog = gl.createProgram()!); gl.attachShader(p, sh(gl.VERTEX_SHADER, '#version 300 es\nout vec2 v; void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); v = vec2(p.x, 1. - p.y); gl_Position = vec4(p * 2. - 1., 0., 1.); }')); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, FRAG)); gl.linkProgram(p); gl.useProgram(p); gl.bindVertexArray(gl.createVertexArray());
    const N = 33, cube = f.cube ? parseCube(f.cube) : null, a = new Uint8Array(N ** 3 * 4), k = f.lutStrength ?? 1; for (let i = 0; i < N ** 3; i++) { let c = lookColor(this.f, [(i % N) / (N - 1), (Math.floor(i / N) % N) / (N - 1), Math.floor(i / N ** 2) / (N - 1)]); if (cube) { const t = throughCube(cube, c); c = c.map((x, j) => x + (t[j] - x) * k) as RGB; } for (let j = 0; j < 3; j++) a[i * 4 + j] = Math.round(c01(c[j]) * 255); a[i * 4 + 3] = 255; }
    this.tex = ['pic', 'texts', 'glowT'].map((name, i) => { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); for (const x of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, x, gl.CLAMP_TO_EDGE); for (const x of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, x, gl.LINEAR); gl.uniform1i(this.u(name), i); return t; });
    gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_3D, gl.createTexture()); gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA8, N, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, a); for (const x of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, x, gl.CLAMP_TO_EDGE); for (const x of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_3D, x, gl.LINEAR);
    gl.uniform1i(this.u('table'), 3); gl.uniform1f(this.u('n'), N); gl.uniform2f(this.u('res'), W, H); gl.uniform1f(this.u('glow'), this.f.glow); gl.uniform1f(this.u('vig'), this.f.vignette); gl.uniform1f(this.u('edge'), this.f.edge); gl.viewport(0, 0, W, H); for (const c of [this.small, this.bright]) { c.width = Math.round(W / 6); c.height = Math.round(H / 6); }
  }
  /** `pic` without the finish, `texts` = the texts alone; both as big as the frame */
  run(pic: HTMLCanvasElement, texts: HTMLCanvasElement | null, gain: RGB, frame: number): HTMLCanvasElement {
    const { gl, small, bright } = this, w = small.width, h = small.height, s = small.getContext('2d')!, b = bright.getContext('2d')!;
    s.globalCompositeOperation = 'copy'; s.imageSmoothingQuality = 'medium'; s.drawImage(pic, 0, 0, w, h); if (texts) { s.globalCompositeOperation = 'destination-out'; s.drawImage(texts, 0, 0, w, h); s.globalCompositeOperation = 'destination-over'; s.fillStyle = '#000'; s.fillRect(0, 0, w, h); }   // white letters do not glow
    b.globalCompositeOperation = 'copy'; b.filter = `brightness(0.8) contrast(2.6) blur(${(w / 34).toFixed(2)}px)`; b.drawImage(small, 0, 0); b.filter = 'none';   // only what is bright glows, without a hard limit
    [pic, texts, bright].forEach((c, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, this.tex[i]); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); if (c) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, c); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); });
    gl.uniform3f(this.u('gain'), ...gain); gl.uniform1f(this.u('grain'), this.f.grain * (this.W / 1080) ** 0.5); gl.uniform1f(this.u('seed'), (frame % 997) + 1); gl.drawArrays(gl.TRIANGLES, 0, 3); return this.canvas;
  }
}
/** mean colour of a picture, 0 to 1 */
export function meanColor(c: HTMLCanvasElement): RGB { const s = document.createElement('canvas'); s.width = 27; s.height = 48; const x = s.getContext('2d')!; x.imageSmoothingQuality = 'high'; x.drawImage(c, 0, 0, 27, 48); const d = x.getImageData(0, 0, 27, 48).data, m: RGB = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) m[j] += d[i + j]; return m.map((v) => v / (27 * 48 * 255)) as RGB; }
