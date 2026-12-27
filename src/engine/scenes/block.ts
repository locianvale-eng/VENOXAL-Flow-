/**
 * `block`: a square piece of the map comes out of the ground as a solid block of real land (real heights, the picture of the map
 * itself on top), tilts and turns, and goes back into its place. The layers on its cut sides are drawn, not measured.
 */
import type { Field } from '../earthPass';
import type { DegBox } from '../earthData';
import { alpha, c01, smooth } from './kit';
import type { ElementEnv, MapElement } from './mapElements';
import type { LL, MapView } from './mapView';

export const GRID = 112;
const KM = 111.2, cosOf = (lat: number) => Math.max(0.05, Math.cos((lat * Math.PI) / 180));
export const blockBox = (c: LL, km: number): DegBox => { const a = km / 2 / KM, o = a / cosOf(c[1]); return [c[0] - o, c[1] - a, c[0] + o, c[1] + a]; };
/** screen dots per kilometre in the middle of a place */
export function dotsPerKm(v: MapView, c: LL): number { const d = 0.5 / v.ppd, a = v.at([c[0] - d, c[1]]), b = v.at([c[0] + d, c[1]]); return a && b ? Math.hypot(b[0] - a[0], (b[1] - a[1]) / Math.max(0.2, v.cosP)) / (2 * d * KM * cosOf(c[1])) : (v.ppd / KM / cosOf(c[1])); }
/** how far it is out of the ground 0..1 and turned -1..1; goes back by itself before the scene ends */
export function blockNow(e: { t?: number; dur?: number; until?: number; stay?: boolean }, t: number, dur: number): { up: number; turn: number } {
  const a = e.t ?? 0.4, d = Math.min(e.dur ?? 1.5, (dur - a) * 0.4), end = e.until ?? (e.stay ? Infinity : dur - 0.25), back = Math.min(1.1, d), up = smooth(c01((t - a) / d)) * (end === Infinity ? 1 : 1 - smooth(c01((t - end + back) / back)));
  return { up, turn: up * c01((t - a) / Math.max(1, Math.min(end, dur) - a)) };
}
/** how many times higher the heights are drawn so that the relief can be seen: about a sixth of the side, from 1 to 12 */
export const heightTimes = (low: number, top: number, km: number): number => Math.max(1, Math.min(12, Math.round((km * 1000) / 6 / Math.max(1, top - low))));
/** heights (metres) on the grid of the block, north-west corner first */
export function gridHeights(f: Field, box: DegBox): Float32Array {
  const out = new Float32Array((GRID + 1) ** 2), my = (la: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (la * Math.PI) / 360)) / (2 * Math.PI);
  for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) { const x = ((((box[0] + ((box[2] - box[0]) * i) / GRID + 180) / 360 - f.x) % 1) + 1) % 1 / f.s, y = (my(box[3] - ((box[3] - box[1]) * j) / GRID) - f.y) / f.s, X = Math.max(0, Math.min(f.w - 1.001, x * f.w - 0.5)), Y = Math.max(0, Math.min(f.h - 1.001, y * f.h - 0.5)), a = Math.floor(X), b = Math.floor(Y), p = X - a, q = Y - b, d = f.data!, k = b * f.w + a; out[j * (GRID + 1) + i] = (d[k] * (1 - p) + d[k + 1] * p) * (1 - q) + (d[k + f.w] * (1 - p) + d[k + f.w + 1] * p) * q; }
  return out;
}

const VS = `#version 300 es
in vec2 g; in vec2 s; in vec4 h; in vec3 n; uniform vec2 uRes,uMid; uniform vec4 uTurn; uniform float uSide,uK,uGrow,uLift,uSinP,uCosP,uZ,uDeep; out vec2 uv; out vec3 vn; out vec4 vh; out float vz;
/* g = place on the block -.5..5 (east, south); s = where that place lies on the picture of the map; h = height drawn, its own height, part of the wall 0..1, is wall */
void main(){ float z=h.x*uZ*uK; if(h.w>.5) z=mix(z,-uDeep*uK,h.z); vec2 q=vec2(g.x*uTurn.x-g.y*uTurn.y,g.x*uTurn.y+g.y*uTurn.x)*uSide*uGrow;
  vec2 b=uMid+vec2(q.x,q.y*uCosP-z*uSinP*uSide*uGrow-uLift); vec2 p=mix(s,b,smoothstep(0.,.3,uK)); float d=q.y*uSinP/uSide+z*uCosP+(n.z<-1.5?.004:0.); gl_Position=vec4(p.x/uRes.x*2.-1.,1.-p.y/uRes.y*2.,clamp(-d*.4,-.99,.99),1.);
  uv=s/uRes; vn=vec3(n.x*uTurn.x-n.y*uTurn.y,n.x*uTurn.y+n.y*uTurn.x,n.z); vh=h; vz=h.w>.5?mix(h.y,-uDeep,h.z):h.y; }`;
const FS = `#version 300 es
precision highp float; in vec2 uv; in vec3 vn; in vec4 vh; in float vz; uniform sampler2D uPic; uniform float uK,uDeep,uZ,uLow; uniform vec2 uSea; out vec4 o;
float h1(vec2 q){ q=fract(q*vec2(.1031,.1030)); q+=dot(q,q.yx+33.33); return fract((q.x+q.y)*q.x*q.y*91.7); }
float ns(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
void main(){ vec3 n=normalize(vn), l=normalize(vec3(-.55,.35,.8));
  if(vh.w<.5){ vec3 c=texture(uPic,uv).rgb; float li=clamp(dot(n,l)/.8,.35,1.45); o=vec4(c*mix(1.,li,uK*.75),1.); return; }
  float top=vh.x, z=mix(top*uZ,-uDeep,vh.z), below=(top*uZ-z)/(uDeep+top*uZ+1e-4), a=vh.y; /* wall: turf, earth, then bands of rock that swing with the land */
  float y=z*15.+ns(vec2(a*7.,1.))*1.5+ns(vec2(a*22.,z*30.))*.35-top*uZ*9.; float b=floor(y); float r=h1(vec2(b,3.7)); vec3 c=mix(vec3(.45,.33,.24),vec3(.66,.53,.39),r); c=mix(c,vec3(.5,.47,.45),step(.72,h1(vec2(b,9.1)))); c*=.86+.2*ns(vec2(a*90.,z*220.)); c*=1.-.28*smoothstep(.86,1.,fract(y)); 
  float dz=(top*uZ-z); c=mix(vec3(.24,.17,.11),c,smoothstep(.006,.016,dz)); c=mix(c,vec3(.2,.13,.1),smoothstep(.55,1.,vh.z)*.45);
  if(uSea.x>.5&&vn.z<-1.5) c=mix(vec3(.13,.42,.56),vec3(.05,.2,.32),smoothstep(0.,.1,dz));
  o=vec4(c*(vn.z<-1.5?1.:clamp(.62+.42*dot(normalize(vn.xy+1e-5),vec2(-.75,.66)),.35,1.1)),1.); }`;
class Mesh {
  c = document.createElement('canvas'); gl: WebGL2RenderingContext; p: WebGLProgram; b: Record<string, WebGLBuffer> = {}; tex: WebGLTexture; made = ''; n = 0; loc = new Map<string, WebGLUniformLocation | null>();
  constructor() { const gl = this.c.getContext('webgl2', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true, depth: true }); if (!gl) throw new Error('The element "block" needs WebGL2.'); this.gl = gl; const mk = (t: number, s: string) => { const h = gl.createShader(t)!; gl.shaderSource(h, s); gl.compileShader(h); if (!gl.getShaderParameter(h, gl.COMPILE_STATUS)) throw new Error(`block shader: ${gl.getShaderInfoLog(h)}`); return h; }; this.p = gl.createProgram()!; gl.attachShader(this.p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(this.p, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(this.p); if (!gl.getProgramParameter(this.p, gl.LINK_STATUS)) throw new Error(`block shader: ${gl.getProgramInfoLog(this.p)}`); this.tex = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.tex); for (const [k, x] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, x); }
  u(n: string) { let l = this.loc.get(n); if (l === undefined) { l = this.gl.getUniformLocation(this.p, n); this.loc.set(n, l); } return l; }
  put(n: string, d: Float32Array, size: number, kind: number = this.gl.STATIC_DRAW) { const gl = this.gl, l = gl.getAttribLocation(this.p, n); if (l < 0) return; gl.bindBuffer(gl.ARRAY_BUFFER, (this.b[n] ??= gl.createBuffer()!)); gl.bufferData(gl.ARRAY_BUFFER, d as BufferSource, kind); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, size, gl.FLOAT, false, 0, 0); }
}
let mesh: Mesh | null = null;
interface Solid { key: string; src: Int32Array; g: Float32Array; h: Float32Array; n: Float32Array; ix: Uint32Array; low: number; top: number; sea: boolean }
const solids = new WeakMap<MapElement, Solid>();
/** all corners of the block: the top as a grid, then the four walls (and what is water on them) */
export function solidOf(key: string, H: Float32Array, km: number): Solid {
  const N = GRID + 1, at = (i: number, j: number) => j * N + i, up = Float32Array.from(H, (x) => Math.max(0, x)); let low = Infinity, top = -Infinity, wet = false; for (let i = 0; i < H.length; i++) { low = Math.min(low, up[i]); top = Math.max(top, up[i]); if (H[i] < -2) wet = true; }
  const m = 1 / (km * 1000), src: number[] = [], g: number[] = [], h: number[] = [], n: number[] = [], ix: number[] = [], step = (km * 1000) / GRID, x = heightTimes(low, top, km);
  const add = (i: number, j: number, hh: [number, number, number, number], nn: [number, number, number]) => { src.push(at(i, j)); g.push(i / GRID - 0.5, j / GRID - 0.5); h.push(...hh); n.push(...nn); return src.length - 1; };
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = (a: number, b: number) => up[at(Math.max(0, Math.min(GRID, a)), Math.max(0, Math.min(GRID, b)))]; add(i, j, [(up[at(i, j)] - low) * m, 0, 0, 0], [(-(q(i + 1, j) - q(i - 1, j)) * x) / (2 * step), (-(q(i, j + 1) - q(i, j - 1)) * x) / (2 * step), 1]); }
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = at(i, j); ix.push(a, a + 1, a + N, a + 1, a + N + 1, a + N); }
  const sides: [(k: number) => [number, number], [number, number]][] = [[(k) => [k, GRID], [0, 1]], [(k) => [GRID - k, 0], [0, -1]], [(k) => [0, k], [-1, 0]], [(k) => [GRID, GRID - k], [1, 0]]];
  sides.forEach(([p, d], s) => { for (let k = 0; k <= GRID; k++) { const [i, j] = p(k), z = (up[at(i, j)] - low) * m, w = H[at(i, j)] < -2 ? Math.min(0.55, (Math.sqrt(-H[at(i, j)] * m) * 1.1) + 0.05) : 0, a = s + k / GRID; const v0 = add(i, j, [z, a, 0, 1], [d[0], d[1], 0]); add(i, j, [z, a, 1, 1], [d[0], d[1], 0]); if (k < GRID) ix.push(v0, v0 + 1, v0 + 4, v0 + 1, v0 + 5, v0 + 4); add(i, j, [z, a, 0, 1], [d[0] * 1.0, d[1] * 1.0, -2]); const e = add(i, j, [z, a, w, 1], [d[0], d[1], -2]); if (k < GRID && w > 0 && H[at(...p(k + 1))] < -2) ix.push(e - 1, e, e + 3, e, e + 4, e + 3); } });
  return { key, src: Int32Array.from(src), g: Float32Array.from(g), h: Float32Array.from(h), n: Float32Array.from(n), ix: Uint32Array.from(ix), low, top, sea: wet };
}
export interface BlockGround { at: LL; km: number; heights: Field | null; pic: CanvasImageSource }
/** draws the hole in the map, the shadow and the block; gives back what the small line on the picture says */
export function drawBlock(ctx: CanvasRenderingContext2D, e: MapElement, env: ElementEnv, G: BlockGround): string {
  const { v, t, u } = env, { up, turn } = blockNow(e, t, env.dur); if (up < 0.004 || !G.heights) return ''; const box = blockBox(G.at, G.km), key = `${G.heights.key}/${box.join()}`; let s = solids.get(e); if (s?.key !== key) solids.set(e, (s = solidOf(key, gridHeights(G.heights, box), G.km)));
  const mid = v.at(G.at); if (!mid) return ''; const N = GRID + 1, pos = new Float32Array(N * N * 2); for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { const q = v.at([box[0] + ((box[2] - box[0]) * i) / GRID, box[3] - ((box[3] - box[1]) * j) / GRID]) ?? mid; pos[(j * N + i) * 2] = q[0]; pos[(j * N + i) * 2 + 1] = q[1]; }
  const side = dotsPerKm(v, G.at) * G.km, d = 0.5 / v.ppd, l = v.at([G.at[0] - d, G.at[1]]) ?? mid, r = v.at([G.at[0] + d, G.at[1]]) ?? mid, a0 = Math.atan2((r[1] - l[1]) / Math.max(0.2, v.cosP), r[0] - l[0]), pitch0 = v.kind === 'flat' ? Math.asin(Math.min(1, Math.max(0, v.sinP))) : 0, tilt = pitch0 + (Math.max(pitch0, 1.02) - pitch0) * up, ang = a0 + (((e.turn ?? 40) * Math.PI) / 180) * turn;
  const times = e.high ?? heightTimes(s.low, s.top, G.km), deep = 0.2, grow = 1 + 0.08 * up, lift = side * (0.1 + ((s.top - s.low) / (G.km * 1000)) * times * 0.3) * up;
  // the hole it leaves: dark, with the far wall in sight
  const rim: [number, number][] = []; for (const f of [(k: number) => k, (k: number) => k * N + GRID, (k: number) => GRID * N + GRID - k, (k: number) => (GRID - k) * N]) for (let k = 0; k < GRID; k += 4) { const i = f(k) * 2; rim.push([pos[i], pos[i + 1]]); }
  const hole = new Path2D(); rim.forEach(([x, y], i) => (i ? hole.lineTo(x, y) : hole.moveTo(x, y))); hole.closePath(); ctx.save(); ctx.globalAlpha = c01(up * 5); ctx.fillStyle = '#120d0a'; ctx.fill(hole); ctx.save(); ctx.clip(hole); const fall = side * 0.13 * Math.max(0.25, v.sinP || 0.25), ys = rim.map((p) => p[1]), y0 = Math.min(...ys), y1 = Math.max(...ys);
  ctx.lineJoin = 'round'; for (let i = 0; i < 6; i++) { ctx.strokeStyle = alpha(['#8a6b4c', '#745a42', '#5d4735', '#473629', '#33271e', '#211913'][i], 0.95); ctx.lineWidth = fall / 6 + 1; ctx.save(); ctx.translate(0, (fall * (i + 0.5)) / 6); ctx.beginPath(); rim.forEach(([x, y], k) => { const n = rim[(k + 1) % rim.length]; if (n[0] > x - 0.01) { ctx.moveTo(x, y); ctx.lineTo(n[0], n[1]); } }); ctx.stroke(); ctx.restore(); } const g = ctx.createLinearGradient(0, y0, 0, y1); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.5)'); ctx.fillStyle = g; ctx.fillRect(0, y0, v.W, y1 - y0); ctx.restore();
  ctx.strokeStyle = 'rgba(255,255,255,0.75)'; ctx.lineWidth = 2.5 * u; ctx.stroke(hole); ctx.restore();
  // its shadow on the map
  const c = Math.cos(ang), n = Math.sin(ang), foot = ([x, y]: [number, number]): [number, number] => [mid[0] + (x * c - y * n) * side * grow, mid[1] + (x * n + y * c) * side * grow * Math.cos(tilt)]; ctx.save(); ctx.shadowColor = `rgba(0,0,0,${0.55 * up})`; ctx.shadowBlur = 46 * u * up; ctx.shadowOffsetX = 9000 + 18 * u; ctx.shadowOffsetY = deep * side * 0.55 * up; ctx.fillStyle = '#000'; ctx.beginPath(); ([[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]] as [number, number][]).map(foot).forEach(([x, y], i) => (i ? ctx.lineTo(x - 9000, y) : ctx.moveTo(x - 9000, y))); ctx.fill(); ctx.restore();
  const M = (mesh ??= new Mesh()), gl = M.gl; if (M.c.width !== v.W || M.c.height !== v.H) { M.c.width = v.W; M.c.height = v.H; } gl.viewport(0, 0, v.W, v.H); gl.useProgram(M.p); if (M.made !== s.key) { M.put('g', s.g, 2); M.put('h', s.h, 4); M.put('n', s.n, 3); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, (M.b.ix ??= gl.createBuffer()!)); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, s.ix as BufferSource, gl.STATIC_DRAW); M.made = s.key; }
  const sp = new Float32Array(s.src.length * 2); s.src.forEach((k, i) => { sp[i * 2] = pos[k * 2]; sp[i * 2 + 1] = pos[k * 2 + 1]; }); M.put('s', sp, 2, gl.DYNAMIC_DRAW); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, M.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, G.pic as HTMLCanvasElement);
  const f = (k: string, x: number) => gl.uniform1f(M.u(k), x); gl.uniform1i(M.u('uPic'), 0); gl.uniform2f(M.u('uRes'), v.W, v.H); gl.uniform2f(M.u('uMid'), mid[0], mid[1]); gl.uniform4f(M.u('uTurn'), c, n, 0, 0); gl.uniform2f(M.u('uSea'), s.sea ? 1 : 0, 0); f('uSide', side); f('uK', up); f('uGrow', grow); f('uLift', lift); f('uSinP', Math.sin(tilt)); f('uCosP', Math.cos(tilt)); f('uZ', times); f('uDeep', deep); f('uLow', s.low);
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.drawElements(gl.TRIANGLES, s.ix.length, gl.UNSIGNED_INT, 0); ctx.drawImage(M.c, 0, 0, v.W, v.H);
  return up > 0.6 ? `${times === 1 ? 'true heights' : `heights drawn ${times} times as high`}, layers are drawn` : '';
}
