/**
 * Texts, arrows, circles and pictures that hold on to something in an imported video (story field "track").
 * scripts/lib/track.py has measured where the thing is in every frame of the file; here the overlay is laid on it, through
 * the same cut, speed change and camera move as the video itself, so that nothing slides.
 */
import { evalCam, remapTime, type CamKey, type RemapPoint } from './clipFx';
import { imageFor } from './mapSprites';
import { pickFrame } from './frameTimes';

export type M3 = number[];
export interface TrackVideo { ts: number[]; end: number; width: number; height: number; offset?: number; remap?: RemapPoint[]; cam?: CamKey[] }
export interface FxTrack {
  type: 'track'; kind: 'text' | 'arrow' | 'circle' | 'picture'; t?: number; dur?: number; fade?: number;
  /** share of the video picture, at the moment it was picked */ at?: [number, number]; surface?: [number, number][];
  /** number of the first frame, and for each frame the matrix (in widths of the video) */ first: number; m: M3[];
  text?: string; src?: string; url?: string; offset?: [number, number]; color?: string; stroke?: string; font?: string; scale?: number; width?: number; r?: number; w?: number; opacity?: number; paint?: boolean; turn?: boolean; grow?: boolean; fit?: 'contain' | 'fill';
}
type P = [number, number];
const c01 = (x: number) => Math.max(0, Math.min(1, x)), outC = (x: number) => 1 - (1 - c01(x)) ** 3;
export const mul = (a: M3, b: M3): M3 => [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => a[r * 3] * b[c] + a[r * 3 + 1] * b[c + 3] + a[r * 3 + 2] * b[c + 6]));
export const put = (m: M3, [x, y]: P): P => { const w = m[6] * x + m[7] * y + m[8]; return [(m[0] * x + m[1] * y + m[2]) / w, (m[3] * x + m[4] * y + m[5]) / w]; };

/** picture at pick time (in widths of the video) -> pixel of the frame at scene second t */
export function trackMatrix(it: Pick<FxTrack, 'first' | 'm'>, v: TrackVideo, t: number, W: number, H: number): M3 {
  const src = v.remap?.length ? remapTime(v.remap, t) : (v.offset ?? 0) + t, f = pickFrame({ ts: v.ts, end: v.end, first: 0 }, src, !v.remap?.length);
  const m = it.m[Math.max(0, Math.min(it.m.length - 1, f - it.first))], k = Math.max(W / v.width, H / v.height) * v.width, h = v.height / v.width, c = evalCam(v.cam, t), a = (c.rot * Math.PI) / 180, cs = Math.cos(a) * c.zoom, sn = Math.sin(a) * c.zoom;
  // the video fills the frame, then the camera move of the clip
  const cover: M3 = [k, 0, -k / 2, 0, k, (-k * h) / 2, 0, 0, 1], cam: M3 = [cs, -sn, W * (0.5 + c.x / 100), sn, cs, H * (0.5 + c.y / 100), 0, 0, 1];
  return mul(mul(cam, cover), m);
}
/** how big (1 = as when it was picked) and how far turned (radians) the thing is */
export function sizeAndTurn(m: M3, at: P, unit: number): { scale: number; turn: number } {
  const e = 0.004, a = put(m, at), b = put(m, [at[0] + e, at[1]]), c = put(m, [at[0], at[1] + e]), area = Math.abs((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]));
  return { scale: Math.sqrt(area) / (e * unit), turn: Math.atan2(b[1] - a[1], b[0] - a[0]) };
}
/** matrix that takes the unit square to four corners (clockwise from the top left) */
export function squareTo(q: P[]): M3 {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = q, dx1 = x1 - x2, dx2 = x3 - x2, sx = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, sy = y0 - y1 + y2 - y3, d = dx1 * dy2 - dx2 * dy1, g = (sx * dy2 - dx2 * sy) / d, h = (dx1 * sy - sx * dy1) / d;
  return [x1 - x0 + g * x1, x3 - x0 + h * x3, x0, y1 - y0 + g * y1, y3 - y0 + h * y3, y0, g, h, 1];
}

let gl: WebGL2RenderingContext | null = null, prog: WebGLProgram | null = null; const tex = new WeakMap<object, WebGLTexture>();
/** a flat picture laid on four corners, in true perspective */
function onSurface(ctx: CanvasRenderingContext2D, pic: HTMLCanvasElement, m: M3, W: number, H: number) {
  if (!gl) {
    gl = document.createElement('canvas').getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); if (!gl) throw new Error('"track" on a surface needs WebGL2, which this browser does not offer.');
    prog = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, '#version 300 es\nuniform mat3 m;uniform vec2 r;out vec2 u;void main(){u=vec2(gl_VertexID&1,gl_VertexID>>1);vec3 p=m*vec3(u,1.);gl_Position=vec4(p.x/r.x*2.-p.z,p.z-p.y/r.y*2.,0.,p.z);}'], [gl.FRAGMENT_SHADER, '#version 300 es\nprecision highp float;in vec2 u;uniform sampler2D t;out vec4 o;void main(){o=texture(t,u);}']] as const) { const q = gl.createShader(t)!; gl.shaderSource(q, s); gl.compileShader(q); gl.attachShader(prog, q); }
    gl.linkProgram(prog); if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(`track: ${gl.getProgramInfoLog(prog)}`); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  }
  const c = gl.canvas as HTMLCanvasElement; if (c.width !== W || c.height !== H) { c.width = W; c.height = H; } gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.useProgram(prog);
  let t = tex.get(pic); if (!t) { t = gl.createTexture()!; tex.set(pic, t); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  gl.bindTexture(gl.TEXTURE_2D, t); gl.uniformMatrix3fv(gl.getUniformLocation(prog!, 'm'), true, m); gl.uniform2f(gl.getUniformLocation(prog!, 'r'), W, H); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); ctx.drawImage(c, 0, 0);
}
const cards = new Map<string, HTMLCanvasElement>(), fontOf = (it: FxTrack, px: number) => `800 ${px}px ${it.font ?? 'Montserrat'}, "Noto Sans Devanagari", sans-serif`;
/** the text or picture of a surface, drawn once, in the shape of the surface */
function cardOf(it: FxTrack, ratio: number): HTMLCanvasElement | null {
  const key = JSON.stringify([it.kind, it.text, it.url ?? it.src, it.color, it.stroke, it.font, it.scale, it.fit, ratio.toFixed(3)]); let c = cards.get(key); if (c) return c;
  c = document.createElement('canvas'); c.width = 1024; c.height = Math.max(32, Math.min(2048, Math.round(1024 / ratio))); const x = c.getContext('2d')!, w = c.width, h = c.height;
  if (it.kind === 'picture') { const im = imageFor((it.url ?? it.src)!); if (!im) return null; const k = it.fit === 'contain' ? Math.min(w / im.naturalWidth, h / im.naturalHeight) : Math.max(w / im.naturalWidth, h / im.naturalHeight), a = im.naturalWidth * k, b = im.naturalHeight * k; x.drawImage(im, (w - a) / 2, (h - b) / 2, a, b); }
  else { const ls = String(it.text ?? '').split('\n'); x.font = fontOf(it, 100); const wide = Math.max(...ls.map((l) => x.measureText(l).width)), fs = Math.min((w * 0.92) / wide, (h * 0.86) / (ls.length * 1.1)) * 100 * (it.scale ?? 1); x.font = fontOf(it, fs); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    ls.forEach((l, i) => { const y = h / 2 + (i - (ls.length - 1) / 2) * fs * 1.1 + fs * 0.03; if (it.stroke) { x.lineWidth = fs * 0.14; x.strokeStyle = it.stroke; x.strokeText(l, w / 2, y); } x.fillStyle = it.color ?? '#fff'; x.fillText(l, w / 2, y); }); }
  cards.set(key, c); return c;
}

export function drawTrack(ctx: CanvasRenderingContext2D, it: FxTrack, v: TrackVideo, t: number, p: number, alpha: number, W: number, H: number) {
  const m = trackMatrix(it, v, t, W, H), hv = v.height / v.width, unit = Math.max(W / v.width, H / v.height) * v.width, e = outC(p / 0.4), color = it.color ?? '#FFD60A';
  ctx.save(); ctx.globalAlpha *= alpha * (it.opacity ?? 1);
  if (it.surface) {
    const q0 = it.surface.map(([x, y]): P => [x, y * hv]), len = (a: P, b: P) => Math.hypot(b[0] - a[0], b[1] - a[1]), ratio = (len(q0[0], q0[1]) + len(q0[3], q0[2])) / Math.max(1e-6, len(q0[1], q0[2]) + len(q0[0], q0[3]));
    if (it.kind === 'circle' || it.kind === 'arrow') { const q = q0.map((a) => put(m, a)); ctx.strokeStyle = color; ctx.lineWidth = it.width ?? Math.max(4, W * 0.007); ctx.lineJoin = 'round'; const per = q.reduce((s, a, i) => s + len(a, q[(i + 1) % 4]), 0); ctx.setLineDash([per * e, per * 2]); ctx.beginPath(); q.forEach((a, i) => (i ? ctx.lineTo(...a) : ctx.moveTo(...a))); ctx.closePath(); ctx.stroke(); }
    else { const c = cardOf(it, ratio); if (c) { ctx.globalAlpha *= e; if (it.paint) ctx.globalCompositeOperation = 'overlay'; onSurface(ctx, c, mul(m, squareTo(q0)), W, H); if (it.paint) { ctx.globalCompositeOperation = 'source-over'; ctx.globalAlpha *= 0.45; onSurface(ctx, c, mul(m, squareTo(q0)), W, H); } } }
    ctx.restore(); return;
  }
  const at: P = [it.at![0], it.at![1] * hv], [x, y] = put(m, at), st = sizeAndTurn(m, at, unit), k = it.grow === false ? 1 : Math.max(0.5, Math.min(2.5, st.scale)), pop = p < 0.45 ? outC(p / 0.3) * (1 + 0.12 * Math.sin(c01(p / 0.45) * Math.PI)) : 1;
  const lw = (it.width ?? Math.max(4, W * 0.007)), off = it.offset ?? (it.kind === 'arrow' ? [0, -16] : it.kind === 'text' ? [0, -6] : [0, 0]), bx = x + ((off[0] / 100) * W) * k, by = y + ((off[1] / 100) * W) * k;
  if (it.kind === 'circle') { const r = ((it.r ?? 7) / 100) * W * k; ctx.strokeStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = lw * 1.5; ctx.beginPath(); ctx.ellipse(bx, by, r, r * 0.94, -0.25, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * e); ctx.stroke(); }
  if (it.kind === 'arrow') { const L = Math.hypot(x - bx, y - by) || 1, ux = (x - bx) / L, uy = (y - by) / L, tip: P = [x - ux * lw * 1.5, y - uy * lw * 1.5], hs = lw * 4.4, s0 = it.text ? W * 0.012 : 0, a: P = [bx + ux * s0, by + uy * s0], n = c01(p / 0.35), end: P = [a[0] + (tip[0] - ux * hs * 0.8 - a[0]) * n, a[1] + (tip[1] - uy * hs * 0.8 - a[1]) * n];
    ctx.strokeStyle = ctx.fillStyle = color; ctx.lineWidth = lw; ctx.lineCap = 'round'; ctx.shadowColor = 'rgba(0,0,0,.6)'; ctx.shadowBlur = lw * 1.5; ctx.beginPath(); ctx.moveTo(...a); ctx.lineTo(...end); ctx.stroke();
    if (n > 0.6) { const h = hs * c01((n - 0.6) / 0.4), g = Math.atan2(uy, ux), T: P = [end[0] + ux * hs * 0.8, end[1] + uy * hs * 0.8]; ctx.beginPath(); ctx.moveTo(...T); ctx.lineTo(T[0] - Math.cos(g - 0.45) * h, T[1] - Math.sin(g - 0.45) * h); ctx.lineTo(T[0] - Math.cos(g + 0.45) * h, T[1] - Math.sin(g + 0.45) * h); ctx.closePath(); ctx.fill(); } }
  if (it.kind === 'picture') { const im = imageFor((it.url ?? it.src)!); if (im) { const w = ((it.w ?? 18) / 100) * W * k * pop, h = (w * im.naturalHeight) / im.naturalWidth; ctx.translate(bx, by); if (it.turn) ctx.rotate(st.turn); ctx.drawImage(im, -w / 2, -h / 2, w, h); } }
  else if (it.text) {
    const fs = 0.052 * W * (it.scale ?? 1) * k, ls = it.text.split('\n'), up = it.kind === 'arrow' ? (off[1] <= 0 ? -1 : 1) : 0; ctx.shadowColor = 'transparent'; ctx.translate(bx, by + up * (fs * 0.62 + (ls.length - 1) * fs * 0.55)); if (it.turn) ctx.rotate(st.turn); ctx.scale(pop, pop);
    ctx.font = fontOf(it, fs); ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round'; ls.forEach((l, i) => { const ly = (i - (ls.length - 1) / 2) * fs * 1.1; ctx.lineWidth = fs * 0.16; ctx.strokeStyle = it.stroke ?? '#000'; ctx.strokeText(l, 0, ly); ctx.fillStyle = it.kind === 'text' ? it.color ?? '#fff' : '#fff'; ctx.fillText(l, 0, ly); });
  }
  ctx.restore();
}
