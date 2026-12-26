/**
 * Text that belongs to the map: it lies on the ground (straight, or along a river, a coast or a border) or stands on it as 3D
 * letters with a shadow. Its size is fixed in map units, so it grows, turns and tilts with the ground. Lying text is drawn into
 * the flat ground picture: mountains, light, haze and perspective are then added to both together (mapTerrain.ts). Standing
 * letters are hidden by mountains in front of them.
 */
import { worldSize, zoomForRes } from '../mapCamera';
import { GROUND_GLSL, bindHeights, heightAt, heightScale, mercY01, restHeight, type GroundCam } from '../mapTerrain';
import { c01, font, outBack, outCubic, smooth } from './kit';
import type { LL, MapView } from './mapView';

export interface TextSpec { text: string; /** straight text: its middle */ at?: LL; /** or along this line */ line?: LL[]; /** which side of the line */ side?: 'over' | 'under' | 'on'; /** degrees, clockwise */ angle?: number; size?: number; /** length of the whole text on the ground */ km?: number; stand?: boolean; sink?: number; /** space between the letters, in letter heights */ gap?: number; /** letter height in map units: the text stands on the middle of the line, whole */ em?: number; family: string }
interface Glyph { /** left and right edge in the picture of the letters, 0..1 */ u0: number; u1: number; /** middle (Mercator 0..1) */ x: number; y: number; /** direction of the baseline */ dx: number; dy: number; /** width with its margin, in letter heights */ w: number }
export interface TextLayout { glyphs: Glyph[]; /** letter height, Mercator 0..1 */ em: number; pic: HTMLCanvasElement; /** which way standing letters look: compass degrees */ heading: number; stand: boolean; /** how deep the letters stand in the ground, in letter heights */ sink: number; mid: [number, number] }
const D = Math.PI / 180, PAD = 0.34, TALL = 1.2 + 2 * PAD;
export const toMerc = (p: LL): [number, number] => [(p[0] + 180) / 360, mercY01(p[1])];
export const fromMerc = (x: number, y: number): LL => [x * 360 - 180, (2 * Math.atan(Math.exp(Math.PI * (1 - 2 * y))) - Math.PI / 2) / D];

/** letters as they are seen: accents and Indian vowel signs stay with their letter */
export const letters = (s: string): string[] => { const S = (Intl as any).Segmenter; return S ? [...new S(undefined, { granularity: 'grapheme' }).segment(s)].map((x: any) => x.segment) : [...s]; };

const pics = new Map<string, { pic: HTMLCanvasElement; adv: number[]; at: number[] }>();
/** all letters in one row; red = the letter, green = its rim, blue = its soft shadow */
function letterPicture(text: string, family: string) {
  const key = `${family}|${text}`, got = pics.get(key); if (got) return got;
  const ls = letters(text), m = document.createElement('canvas').getContext('2d')!; m.font = font(100, 800, family); const adv = ls.map((l) => m.measureText(l).width / 100), all = adv.reduce((a, w) => a + w + 2 * PAD, 0), em = Math.min(150, 4000 / all), W = Math.ceil(all * em), H = Math.ceil(TALL * em);
  const layer = (draw: (x: CanvasRenderingContext2D, l: string, cx: number) => void) => { const c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d', { willReadFrequently: true })!; x.font = font(em, 800, family); x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round'; x.fillStyle = x.strokeStyle = '#fff'; let p = 0; ls.forEach((l, i) => { const w = (adv[i] + 2 * PAD) * em; draw(x, l, p + w / 2); p += w; }); return x.getImageData(0, 0, W, H).data; };
  const y = H / 2 + em * 0.04, a = layer((x, l, cx) => x.fillText(l, cx, y)), b = layer((x, l, cx) => { x.lineWidth = em * 0.13; x.strokeText(l, cx, y); x.fillText(l, cx, y); }), c = layer((x, l, cx) => { x.shadowColor = '#fff'; x.shadowBlur = em * 0.16; x.fillText(l, cx, y); });
  const pic = document.createElement('canvas'); pic.width = W; pic.height = H; const o = pic.getContext('2d')!, d = o.createImageData(W, H); for (let i = 0; i < a.length; i += 4) { d.data[i] = a[i + 3]; d.data[i + 1] = b[i + 3]; d.data[i + 2] = c[i + 3]; d.data[i + 3] = 255; } o.putImageData(d, 0, 0);
  let p = 0; const out = { pic, adv, at: adv.map((w) => { const q = p; p += ((w + 2 * PAD) * em) / W; return q; }) }; pics.set(key, out); return out;
}

type P2 = [number, number];
/** soft curve through a line at arc length s: the letters do not follow every small bend */
export function along(line: P2[]): { L: number; at(s: number, soft: number): { p: P2; d: P2 } } {
  const S = [0]; for (let i = 1; i < line.length; i++) S.push(S[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1])); const L = S.at(-1)!, n = line.length;
  const raw = (s: number): P2 => { if (s <= 0 || s >= L) { const [a, b, o] = s <= 0 ? [line[0], line[Math.min(n - 1, 4)], s] : [line[Math.max(0, n - 5)], line[n - 1], s - L], q = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, e = s <= 0 ? a : b; return [e[0] + ((b[0] - a[0]) / q) * o, e[1] + ((b[1] - a[1]) / q) * o]; } let lo = 0, hi = n - 1; while (hi - lo > 1) { const m = (lo + hi) >> 1; if (S[m] <= s) lo = m; else hi = m; } const f = (s - S[lo]) / Math.max(1e-15, S[hi] - S[lo]); return [line[lo][0] + (line[hi][0] - line[lo][0]) * f, line[lo][1] + (line[hi][1] - line[lo][1]) * f]; };
  const mean = (s: number, w: number): P2 => { let x = 0, y = 0, k = 0; for (let j = -10; j <= 10; j++) { const g = Math.exp(-((j / 10) ** 2) * 2.2), q = raw(s + (j / 10) * w); x += q[0] * g; y += q[1] * g; k += g; } return [x / k, y / k]; };
  return { L, at: (s, soft) => { const a = mean(s - soft * 0.25, soft), b = mean(s + soft * 0.25, soft), l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return { p: mean(s, soft), d: [(b[0] - a[0]) / l, (b[1] - a[1]) / l] }; } };
}

/** where every letter lies. `v` = the camera when the text is read: size, direction and the part of the line follow from what it sees */
export function layoutText(s: TextSpec, v: MapView, box: { x: number; y: number; w: number; h: number }, picture = letterPicture): TextLayout {
  const L = picture(s.text, s.family), gap = s.gap ?? (s.line ? 0.1 : s.stand ? 0.04 : 0.2), wide = L.adv.reduce((a, w) => a + w + gap, -gap), k = s.size ?? 1;
  const scaleAt = (x: number, y: number) => { const e = 1e-5, a = v.at(fromMerc(x - e, y)), b = v.at(fromMerc(x + e, y)); return a && b ? Math.max(1, Math.hypot(b[0] - a[0], b[1] - a[1]) / (2 * e)) : (2 * Math.PI * v.R); };
  const kmEm = (lat: number) => (s.km ? s.km / (40075 * Math.cos(lat * D)) / wide : 0), glyphs: Glyph[] = [];
  const put = (i: number, p: P2, d: P2) => glyphs.push({ u0: L.at[i], u1: L.at[i + 1] ?? 1, x: p[0], y: p[1], dx: d[0], dy: d[1], w: L.adv[i] + 2 * PAD });
  let em: number, mid: P2;
  if (s.line) {
    const x0 = s.line[0][0], M = s.line.map(([lo, la]) => toMerc([lo - Math.round((lo - x0) / 360) * 360, la])), q = s.line.map((p) => v.at(p)), inn = q.map((p) => !!p && p[0] > box.x && p[0] < box.x + box.w && p[1] > box.y && p[1] < box.y + box.h);
    let best = [0, M.length - 1], run = 0; { let from = -1, top = 0; for (let i = 0; i <= inn.length; i++) { if (inn[i]) { if (from < 0) { from = i; run = 0; } else run += Math.hypot(q[i]![0] - q[i - 1]![0], q[i]![1] - q[i - 1]![1]); if (run > top) { top = run; best = [from, i]; } } else from = -1; } }
    if (s.em) best = [0, M.length - 1];
    let part = M.slice(best[0], best[1] + 1), a = v.at(fromMerc(...part[0])), b = v.at(fromMerc(...part.at(-1)!)); if (a && b && (Math.abs(b[0] - a[0]) > 0.25 * Math.abs(b[1] - a[1]) ? b[0] < a[0] : b[1] < a[1])) { M.reverse(); part = [...part].reverse(); best = [M.length - 1 - best[1], M.length - 1 - best[0]]; }
    const way = along(M), start = along(M.slice(0, best[0] + 1).length > 1 ? M.slice(0, best[0] + 1) : [M[0], M[0]]).L, seen = along(part).L, m0 = way.at(start + seen / 2, seen * 0.1).p;
    const fixed = s.em ? Math.min(s.em, seen / wide) : kmEm(fromMerc(...m0)[1]); em = (fixed || Math.min((seen * 0.72) / wide, (Math.min(v.W, v.H) * 0.085) / scaleAt(...m0))) * k;
    // the letters stand on a curve beside the line; their distances are measured on that curve, so that they never touch in a bend
    const row = (middle: number, em: number) => {
      const soft = em * 2.2, off = (s.side === 'on' ? 0 : s.side === 'under' ? 0.95 : -0.85) * em, half = wide * em, steps = 160, beside = along(Array.from({ length: steps + 1 }, (_, i): P2 => { const c = way.at(middle + (i / steps - 0.5) * 2 * half, soft); return [c.p[0] - c.d[1] * off, c.p[1] + c.d[0] * off]; })), out: { p: P2; d: P2 }[] = []; let pos = beside.L / 2 - (wide * em) / 2, turn = 0, most = 0;
      L.adv.forEach((w, i) => { const c = beside.at(pos + (w * em) / 2, em * 0.8), t0 = beside.at(pos - gap * em, em * 0.8).d, t1 = beside.at(pos + (w + gap) * em, em * 0.8).d, bend = Math.abs(t0[0] * t1[1] - t0[1] * t1[0]) * 0.45; if (i) { pos += bend * em; const b = out[i - 1].d, q = Math.abs(Math.atan2(b[0] * c.d[1] - b[1] * c.d[0], b[0] * c.d[0] + b[1] * c.d[1])); const near = Math.hypot(c.p[0] - out[i - 1].p[0], c.p[1] - out[i - 1].p[1]) / (em * (w + L.adv[i - 1]) * 0.5) < 0.9; turn += q ** 1.5; most = Math.max(most, near ? 1.5 : q); } out.push(c); pos += (w + gap + bend) * em; }); return { row: out, turn, most, em };
    };
    // the calmest part of the line that is in the picture, rather near its middle; where every part is too crooked, the letters get smaller
    const best2 = (size: number) => { const room = Math.max(0, seen - wide * size * 1.05) / 2; return Array.from({ length: 13 }, (_, i) => (i - 6) / 6).map((q) => { const r = row(start + seen / 2 + q * room, size); return { ...r, bad: r.turn + 0.25 * Math.abs(q) + Math.max(0, r.most - 0.35) * 3 }; }).reduce((a, b) => (b.bad < a.bad ? b : a)); };
    let done = best2(em); for (let n = 0; n < 6 && done.most > 0.4 && !fixed; n++) done = best2(done.em * 0.84); em = done.em; done.row.forEach((c, i) => put(i, c.p, c.d)); mid = m0;
  } else {
    mid = toMerc(s.at!); em = (kmEm(s.at![1]) || Math.min((Math.min(v.W, box.w * 1.1) * (s.stand ? 0.62 : 0.66)) / wide, Math.min(v.W, v.H) * (s.stand ? 0.17 : 0.12)) / scaleAt(...mid)) * k;
    const turn = ((s.angle ?? 0) + (s.stand ? v.cam.bearing : 0)) * D, d: P2 = [Math.cos(turn), Math.sin(turn)]; let pos = (-wide * em) / 2; L.adv.forEach((w, i) => { const c = pos + (w * em) / 2; put(i, [mid[0] + d[0] * c, mid[1] + d[1] * c], d); pos += (w + gap) * em; });
  }
  return { glyphs, em, pic: L.pic, heading: (s.angle ?? 0) + v.cam.bearing, stand: !!s.stand, sink: Math.max(0, Math.min(0.7, s.sink ?? 0.04)), mid };
}

// ---------------------------------------------------------------- drawing
const VS_LIE = `#version 300 es
in vec2 p; in vec3 q; uniform vec2 uRes; out vec2 uv; out float a; void main(){ uv=q.xy; a=q.z; gl_Position=vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,0.,1.); }`;
const FS_LIE = `#version 300 es
precision highp float; uniform sampler2D uText,uLand; uniform vec2 uRes; uniform vec3 uCol; uniform int uPart; uniform float uA; in vec2 uv; in float a; out vec4 o;
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
void main(){ vec3 t=texture(uText,uv).rgb; float k=uPart==0?t.g*.62:(uPart==1||uPart==3)?t.r:textureLod(uText,uv,2.).b*.62; vec2 s=vec2(gl_FragCoord.x,uRes.y-gl_FragCoord.y)/uRes; vec3 c=uCol;
  if(uPart==1){ float B=max(.1,lum(textureLod(uLand,s,5.).rgb)), L=lum(textureLod(uLand,s,1.).rgb); c*=clamp(1.+.5*(L-B)/B,.62,1.25); k*=.95; } /* the ground is still felt under the paint */
  k*=a*uA; o=vec4(min(c,1.)*k,k); }`;
// standing letters: p = right, towards the viewer, height (world pixels, turned with the camera)
const VS_UP = `#version 300 es
in vec3 p; in vec4 q; uniform vec2 uRes,uC,uP; uniform float uF; out vec3 at; out vec2 uv; out float a,sh; void main(){ uv=q.xy; a=q.z; sh=q.w; at=p; float z=max(.05*uF,uF-p.y*uP.x-p.z*uP.y); vec2 s=uC+uF*vec2(p.x,p.y*uP.y-p.z*uP.x)/z; gl_Position=vec4((s.x/uRes.x*2.-1.)*z,(1.-s.y/uRes.y*2.)*z,0.,z); }`;
const FS_UP = `#version 300 es
precision highp float; uniform sampler2D uText,uGlobal,uFine; uniform vec2 uB,uM,uP; uniform vec3 uFineBox,uCol,uHazeCol; uniform float uF,uWorld,uK,uH0,uA; uniform bool hasFine; uniform int uPart; in vec3 at; in vec2 uv; in float a,sh; out vec4 o;
${GROUND_GLSL}
void main(){ vec3 t=texture(uText,uv).rgb; float k=smoothstep(.35,.65,uPart==0?t.g:t.r)*(uPart==0?.75:1.)*a*uA; if(k<.004) discard;
  float low=smoothstep(.4,.62,uP.x); /* seen from high above nothing stands in front of the letters */
  if(uK*low>0.){ vec3 cam=vec3(0.,uF*uP.x,uF*uP.y), d=cam-at; float hid=0.; for(int i=1;i<=28;i++){ float s=pow(float(i)/28.,1.7)*.92; vec3 q=at+d*s; hid=max(hid,metres(q.xy)*uK-q.z-1.5-s*6.); } k*=1.-low*smoothstep(0.,4.,hid); }
  float far=clamp((uF-at.y*uP.x)/uF,.2,90.); vec3 c=mix(uCol*sh,uHazeCol,(1.-exp(-max(0.,far-2.)*.24))); o=vec4(c*k,k); }`;

class TextGL {
  c = document.createElement('canvas'); gl: WebGL2RenderingContext; lie: WebGLProgram; up: WebGLProgram; buf: WebGLBuffer; land: WebGLTexture; tex = new WeakMap<HTMLCanvasElement, WebGLTexture>(); loc = new Map<string, WebGLUniformLocation | null>(); heights: Record<string, unknown> = {};
  constructor() {
    const gl = this.c.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); if (!gl) throw new Error('Text on maps needs WebGL2, which this browser does not offer.'); this.gl = gl; gl.getExtension('OES_texture_float_linear');
    const prog = (vs: string, fs: string) => { const p = gl.createProgram()!; for (const [t, s] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const q = gl.createShader(t)!; gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error('map text shader: ' + gl.getShaderInfoLog(q)); gl.attachShader(p, q); } gl.bindAttribLocation(p, 0, 'p'); gl.bindAttribLocation(p, 1, 'q'); gl.linkProgram(p); return p; };
    this.lie = prog(VS_LIE, FS_LIE); this.up = prog(VS_UP, FS_UP); this.buf = gl.createBuffer()!; gl.bindBuffer(gl.ARRAY_BUFFER, this.buf); gl.enableVertexAttribArray(0); gl.enableVertexAttribArray(1); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); this.land = gl.createTexture()!;
  }
  size(W: number, H: number) { if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; } this.gl.viewport(0, 0, W, H); this.gl.clearColor(0, 0, 0, 0); this.gl.clear(this.gl.COLOR_BUFFER_BIT); }
  u(p: WebGLProgram, n: string) { const k = (p === this.lie ? 'l' : 'u') + n; let l = this.loc.get(k); if (l === undefined) this.loc.set(k, (l = this.gl.getUniformLocation(p, n))); return l; }
  mip(t: WebGLTexture, pic: HTMLCanvasElement) { const gl = this.gl; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, pic); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); }
  text(pic: HTMLCanvasElement) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0); let t = this.tex.get(pic); if (!t) { this.tex.set(pic, (t = gl.createTexture()!)); this.mip(t, pic); const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 8); } else gl.bindTexture(gl.TEXTURE_2D, t); }
  mesh(data: number[], a: number, b: number) { const gl = this.gl, s = (a + b) * 4; gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STREAM_DRAW); gl.vertexAttribPointer(0, a, gl.FLOAT, false, s, 0); gl.vertexAttribPointer(1, b, gl.FLOAT, false, s, a * 4); gl.drawArrays(gl.TRIANGLES, 0, data.length / (a + b)); }
}
let G: TextGL | null = null;
const rgb = (c: string): [number, number, number] => { const x = document.createElement('canvas').getContext('2d')!; x.fillStyle = c; const s = String(x.fillStyle), m = /rgba?\(([\d.]+), ([\d.]+), ([\d.]+)/.exec(s); if (m) return [+m[1] / 255, +m[2] / 255, +m[3] / 255]; const n = parseInt(s.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };
/** letter i of n at time t0 after the start: 0..1 (above 1 = overshoot) */
const come = (t0: number, i: number, n: number) => (t0 - (i / Math.max(1, n)) * Math.min(0.5, n * 0.05)) / 0.45;
const N = 4, SQ = [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]];

export interface TextInk { /** drawn alone: no ground shows through the paint */ alone?: boolean; color: string; rim: string; a: number; t0: number }
/** lying text (or the shadow of standing letters) on the flat ground picture. Returns the box it takes on the screen */
export function lieOnGround(ctx: CanvasRenderingContext2D, x: TextLayout, v: MapView, ink: TextInk, shadow?: { lean: number }): { x: number; y: number; w: number; h: number } | null {
  const data: number[] = [], n = x.glyphs.length; let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  x.glyphs.forEach((g, i) => { const p = come(ink.t0, i, n), a = shadow ? c01(p) : outCubic(c01(p)); if (a <= 0) return; const rise = shadow ? outBack(c01(p)) : 0, drop = shadow ? 0 : (1 - a) * 0.35, grid: ([number, number] | null)[] = [];
    for (let j = 0; j <= N; j++) for (let k = 0; k <= N; k++) { const r = (k / N - 0.5) * g.w * x.em, d = (j / N - 0.5) * TALL * x.em; let mx: number, my: number;
      if (shadow) { const up = Math.max(0, 0.55 * x.em - d) * rise, h = up * Math.cos(shadow.lean), back = up * Math.sin(shadow.lean), B = v.cam.bearing * D, [sx, sy] = [h * 0.62, h * 0.3]; mx = g.x + g.dx * r + g.dy * back + sx * Math.cos(B) - sy * Math.sin(B); my = g.y + g.dy * r - g.dx * back + sx * Math.sin(B) + sy * Math.cos(B); }
      else { const e = d + drop * x.em; mx = g.x + g.dx * r - g.dy * e; my = g.y + g.dy * r + g.dx * e; }
      grid.push(v.at(fromMerc(mx, my))); }
    if (grid.some((q) => !q || Math.abs(q[0] - v.W / 2) > v.W * 4 || Math.abs(q[1] - v.H / 2) > v.H * 4)) return;
    for (const q of [grid[N + 1 + 1], grid[N * (N + 1) - 2]]) { x0 = Math.min(x0, q![0]); x1 = Math.max(x1, q![0]); y0 = Math.min(y0, q![1]); y1 = Math.max(y1, q![1]); }
    for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) for (const [s, t] of SQ) { const q = grid[(j + t) * (N + 1) + k + s]!; data.push(q[0], q[1], g.u0 + (g.u1 - g.u0) * ((k + s) / N), (j + t) / N, a); } });
  if (!data.length || x1 < 0 || y1 < 0 || x0 > v.W || y0 > v.H) return null;
  G ??= new TextGL(); const gl = G.gl, p = G.lie; G.size(v.W, v.H); gl.useProgram(p); G.text(x.pic); gl.activeTexture(gl.TEXTURE1); if (!shadow && !ink.alone) G.mip(G.land, ctx.canvas); gl.uniform1i(G.u(p, 'uText'), 0); gl.uniform1i(G.u(p, 'uLand'), 1); gl.uniform2f(G.u(p, 'uRes'), v.W, v.H); gl.uniform1f(G.u(p, 'uA'), ink.a);
  const part = (n2: number, c: string) => { gl.uniform1i(G!.u(p, 'uPart'), n2); gl.uniform3f(G!.u(p, 'uCol'), ...rgb(c)); G!.mesh(data, 2, 3); }; if (shadow) part(2, '#000'); else { part(0, ink.rim); part(ink.alone ? 3 : 1, ink.color); }
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.shadowColor = 'transparent'; ctx.drawImage(G.c, 0, 0); ctx.restore(); return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}
/** seen from straight above, letters lean back so that they can still be read */
export const leanOf = (pitch: number) => Math.max(0, 52 - pitch) * D;
/** 3D letters on the finished ground */
export function standOnGround(ctx: CanvasRenderingContext2D, x: TextLayout, v: MapView, given: GroundCam, ink: TextInk, o: { relief: number; haze: string }): { x: number; y: number; w: number; h: number } | null {
  const round = v.kind !== 'flat', c: GroundCam = round ? { ...given, f: 1e5, sinP: 0, cosP: 1, sinB: 0, cosB: 1 } : given;   // on the globe the picture has no depth: the letters are laid out on the screen
  const k = round ? 0 : heightScale(c, o.relief), world = worldSize(zoomForRes(v.cam.zoom, v.W, v.H)), em = x.em * world, lean = leanOf(round ? 0 : v.cam.pitch), n = x.glyphs.length, LAYERS = 12, thick = 0.15 * em, hs = x.glyphs.map((g) => heightAt(...fromMerc(g.x, g.y), c)).sort((a, b) => a - b), base = k > 0 ? -x.sink * em + (hs[Math.floor(hs.length * 0.35)] - restHeight(c)) * k : 0;
  const front: number[] = [], sides: number[] = [], near = Math.round(c.mx - x.mid[0]); let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  const point = (g: Glyph, r: number, up: number, deep: number): [number, number, number] => { if (round) { const b = (up * em * Math.sin(lean) + deep) / world, q = v.at(fromMerc(g.x + g.dx * r * x.em + g.dy * b, g.y + g.dy * r * x.em - g.dx * b)); return q ? [q[0] - c.ox, q[1] - c.oy, 0] : [1e5, 1e5, 0]; } const X = (g.x + near - c.mx) * world + g.dx * r * em + g.dy * (up * em * Math.sin(lean) + deep), Y = (g.y - c.my) * world + g.dy * r * em - g.dx * (up * em * Math.sin(lean) + deep); return [X * c.cosB + Y * c.sinB, -X * c.sinB + Y * c.cosB, base + up * em * Math.cos(lean)]; };
  for (let l = LAYERS; l >= 0; l--) x.glyphs.forEach((g, i) => { const p = come(ink.t0, i, n); if (p <= 0 || (round && !v.at(fromMerc(g.x, g.y)))) return; const grow = outBack(c01(p)), out = l ? sides : front, sh = l ? 0.42 + 0.22 * (1 - l / LAYERS) : 1; for (const [s, t] of SQ) { const up = Math.max(-0.1, 0.55 + (0.5 - t) * TALL) * grow, q = point(g, (s - 0.5) * g.w, up, (l / LAYERS) * thick); out.push(...q, g.u0 + (g.u1 - g.u0) * s, t, 1, l ? sh : 1.06 - 0.2 * t); if (!l) { const z = Math.max(0.05 * c.f, c.f - q[1] * c.sinP - q[2] * c.cosP), sx = c.ox + (c.f * q[0]) / z, sy = c.oy + (c.f * (q[1] * c.cosP - q[2] * c.sinP)) / z; x0 = Math.min(x0, sx); x1 = Math.max(x1, sx); y0 = Math.min(y0, sy); y1 = Math.max(y1, sy); } } });
  if (!front.length || x1 < 0 || y1 < 0 || x0 > v.W || y0 > v.H) return null;
  G ??= new TextGL(); const gl = G.gl, p = G.up, f = (m: string, a: number) => gl.uniform1f(G!.u(p, m), a), w2 = (m: string, a: number, b: number) => gl.uniform2f(G!.u(p, m), a, b); G.size(v.W, v.H); gl.useProgram(p); const fine = bindHeights(gl, G.heights, c, k > 0); G.text(x.pic);
  gl.uniform1i(G.u(p, 'uText'), 0); gl.uniform1i(G.u(p, 'uGlobal'), 2); gl.uniform1i(G.u(p, 'uFine'), 3); w2('uRes', v.W, v.H); w2('uC', c.ox, c.oy); w2('uP', c.sinP, c.cosP); w2('uB', c.sinB, c.cosB); w2('uM', c.mx, c.my); f('uF', c.f); f('uWorld', c.world); f('uK', k); f('uH0', k > 0 ? restHeight(c) : 0); f('uA', ink.a); gl.uniform1i(G.u(p, 'hasFine'), fine ? 1 : 0); if (fine) gl.uniform3f(G.u(p, 'uFineBox'), ...fine); gl.uniform3f(G.u(p, 'uHazeCol'), ...rgb(o.haze));
  const col = rgb(ink.color); gl.uniform3f(G.u(p, 'uCol'), ...col); gl.uniform1i(G.u(p, 'uPart'), 1); if (sides.length) G.mesh(sides, 3, 4); gl.uniform3f(G.u(p, 'uCol'), ...(rgb(ink.color).map((q) => q * 0.16) as [number, number, number])); gl.uniform1i(G.u(p, 'uPart'), 0); G.mesh(front, 3, 4); gl.uniform3f(G.u(p, 'uCol'), ...col); gl.uniform1i(G.u(p, 'uPart'), 1); G.mesh(front, 3, 4);
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.drawImage(G.c, 0, 0); ctx.restore(); const m = PAD * 0.8 * (y1 - y0) * 0.4; return { x: x0 + m, y: y0 + m, w: x1 - x0 - 2 * m, h: y1 - y0 - 2 * m };
}
