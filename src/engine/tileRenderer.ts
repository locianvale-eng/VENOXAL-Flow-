/** WebGL renderer for a tilted slippy-map (Web-Mercator XYZ tiles) under a View from mapCamera.ts. Deterministic. */
import { TILE, layersFor, tilesFor, type View, type TileKey } from './mapCamera';

export interface TileCfg { source: string; minZoom?: number; maxZoom?: number; sat?: number; contrast?: number; dim?: number; water?: boolean; harmonise?: number }
const tileUrl = (src: string, z: number, x: number, y: number) => `/__tiles/${src}/${z}/${x}/${y}.jpg`;
const keyOf = (src: string, t: TileKey) => `${src}/${t.z}/${t.x}/${t.y}`;
const images = new Map<string, HTMLImageElement | null>();

/** All tile keys a camera path needs (used by the CLI to pre-download before rendering). */
// ---- harmonise: every fine tile is gain-matched to the mean colour its area has in the coarser (parent) tile, so mosaic
// seams (different acquisition dates / grades between neighbouring tiles) vanish while real detail is untouched ----
let mc: CanvasRenderingContext2D | null = null;
function meanRgb(im: HTMLImageElement, sx = 0, sy = 0, sw = im.naturalWidth, sh = im.naturalHeight): [number, number, number] {
  if (!mc) { const c = document.createElement('canvas'); c.width = c.height = 8; mc = c.getContext('2d', { willReadFrequently: true })!; }
  mc.clearRect(0, 0, 8, 8); mc.drawImage(im, sx, sy, sw, sh, 0, 0, 8, 8);
  const d = mc.getImageData(0, 0, 8, 8).data; let r = 0, g = 0, b = 0;
  for (let i = 0; i < d.length; i += 4) { r += d[i]; g += d[i + 1]; b += d[i + 2]; }
  const n = d.length / 4 * 255; return [r / n, g / n, b / n];
}
const gains = new Map<string, [number, number, number]>();
function gainFor(cfg: TileCfg, t: TileKey): [number, number, number] {
  const strength = cfg.harmonise ?? 0.8; if (strength <= 0) return [1, 1, 1];
  const key = keyOf(cfg.source, t), hit = gains.get(key); if (hit) return hit;
  let out: [number, number, number] = [1, 1, 1];
  const im = images.get(key);
  if (im && im.naturalWidth) {
    for (let d = 1; d <= 3 && t.z - d >= (cfg.minZoom ?? 0); d++) {                    // nearest loaded ancestor
      const pz = t.z - d, px = Math.floor(t.x / 2 ** d), py = Math.floor(t.y / 2 ** d), par = images.get(keyOf(cfg.source, { z: pz, x: px, y: py }));
      if (!par || !par.naturalWidth) continue;
      const sz = par.naturalWidth / 2 ** d, ex = meanRgb(par, (t.x - px * 2 ** d) * sz, (t.y - py * 2 ** d) * sz, sz, sz), me = meanRgb(im);
      out = ex.map((e, i) => { const g = Math.max(0.7, Math.min(1.4, e / Math.max(0.02, me[i]))); return 1 + (g - 1) * strength; }) as [number, number, number];
      break;
    }
  }
  gains.set(key, out); return out;
}

export function planTiles(cfg: TileCfg, views: View[]): string[] {
  const set = new Set<string>(), minZ = cfg.minZoom ?? 0, maxZ = cfg.maxZoom ?? 13;
  for (const v of views) for (const z of layersFor(v, minZ, maxZ)) for (const t of tilesFor(v, z)) set.add(keyOf(cfg.source, t));
  return [...set];
}
export function preloadTiles(keys: string[]): Promise<number> {
  let missing = 0;
  const jobs = keys.filter((k) => !images.has(k)).map((k) => new Promise<void>((res) => {
    const im = new Image();
    im.onload = () => { images.set(k, im); res(); };
    im.onerror = () => { images.set(k, null); missing++; res(); };
    im.src = `/__tiles/${k}.jpg`;
  }));
  return Promise.all(jobs).then(() => missing);
}

const VS = `attribute vec2 a_uw; attribute vec2 a_uv; uniform float u_f; uniform vec2 u_half; uniform float u_sinP; uniform float u_cosP;
varying vec2 v_uv; varying float v_depth;
void main(){ float depth = u_f - a_uw.y*u_sinP; v_depth = depth; v_uv = a_uv;
  gl_Position = vec4(u_f*a_uw.x/u_half.x, -u_f*a_uw.y*u_cosP/u_half.y, 0.0, depth); }`;
const FS = `precision highp float; varying vec2 v_uv; varying float v_depth; uniform sampler2D u_tex; uniform float u_f; uniform float u_dz; uniform float u_base;
uniform float u_sat; uniform float u_con; uniform float u_dim; uniform float u_water; uniform vec3 u_gain;
void main(){ vec4 c = texture2D(u_tex, v_uv); c.rgb = clamp(c.rgb * u_gain, 0.0, 1.0);
  float r = u_dz + log2(u_f / v_depth);
  float a = u_base > 0.5 ? 1.0 : clamp(r + 1.0, 0.0, 1.0);
  float l = dot(c.rgb, vec3(0.299,0.587,0.114));
  vec3 g = mix(vec3(l), c.rgb, u_sat);
  g = (g - 0.5) * u_con + 0.5;
  if (u_water > 0.5) {
    // sea smoothing: classify water on a heavily blurred sample (mip bias) so the mask has no tile-sized flips,
    // paint a smooth depth gradient from the blurred luminance and keep only a little of the original detail
    vec3 cb = texture2D(u_tex, v_uv, 3.0).rgb; cb = clamp(cb * u_gain, 0.0, 1.0);
    float lb = dot(cb, vec3(0.299,0.587,0.114));
    float blueDom = cb.b - max(cb.r, cb.g * 0.92);
    float own = smoothstep(-0.08, 0.0, g.b - max(g.r, g.g));   // the pixel itself must not be clearly land-coloured
    float w = smoothstep(-0.015, 0.05, blueDom) * (1.0 - smoothstep(0.24, 0.42, lb)) * own;
    vec3 deep = vec3(0.05,0.24,0.38), shallow = vec3(0.10,0.55,0.60);
    vec3 sea = mix(deep, shallow, smoothstep(0.05, 0.24, lb)) + (l - lb) * 0.55;
    g = mix(g, sea, w * 0.9);
  }
  g *= (1.0 - u_dim);
  gl_FragColor = vec4(g, a); }`;

class GL {
  c: HTMLCanvasElement; gl: WebGLRenderingContext; prog: WebGLProgram; buf: WebGLBuffer;
  tex = new Map<string, WebGLTexture>(); loc: Record<string, WebGLUniformLocation | number> = {}; aniso: any;
  constructor(public W: number, public H: number) {
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H;
    const gl = this.c.getContext('webgl', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL unavailable in this browser (needed for tile maps)');
    this.gl = gl;
    const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) ?? 'shader'); return o; };
    this.prog = gl.createProgram()!; gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(this.prog);
    gl.useProgram(this.prog);
    for (const u of ['u_f', 'u_half', 'u_sinP', 'u_cosP', 'u_tex', 'u_dz', 'u_base', 'u_sat', 'u_con', 'u_dim', 'u_water', 'u_gain']) this.loc[u] = gl.getUniformLocation(this.prog, u)!;
    this.loc.a_uw = gl.getAttribLocation(this.prog, 'a_uw'); this.loc.a_uv = gl.getAttribLocation(this.prog, 'a_uv');
    this.buf = gl.createBuffer()!;
    this.aniso = gl.getExtension('EXT_texture_filter_anisotropic');
    gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  }
  texture(k: string, im: HTMLImageElement): WebGLTexture {
    const gl = this.gl; let t = this.tex.get(k);
    if (t) { this.tex.delete(k); this.tex.set(k, t); return t; }
    t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
    if (im.naturalWidth === TILE && im.naturalHeight === TILE) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.tex.set(k, t);
    if (this.tex.size > 600) { const old = this.tex.keys().next().value as string; gl.deleteTexture(this.tex.get(old)!); this.tex.delete(old); }
    return t;
  }
}
let glr: GL | null = null;

/** Draws the tile map for `v`; returns the (shared) WebGL canvas. */
export function renderTiles(v: View, cfg: TileCfg): HTMLCanvasElement {
  if (!glr || glr.W !== v.W || glr.H !== v.H) glr = new GL(v.W, v.H);
  const g = glr, gl = g.gl, L = g.loc;
  gl.viewport(0, 0, v.W, v.H); gl.clearColor(0.05, 0.16, 0.27, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(g.prog);
  gl.uniform1f(L.u_f as WebGLUniformLocation, v.f); gl.uniform2f(L.u_half as WebGLUniformLocation, v.W / 2, v.H / 2);
  gl.uniform1f(L.u_sinP as WebGLUniformLocation, v.sinP); gl.uniform1f(L.u_cosP as WebGLUniformLocation, v.cosP);
  gl.uniform1f(L.u_sat as WebGLUniformLocation, cfg.sat ?? 1.15); gl.uniform1f(L.u_con as WebGLUniformLocation, cfg.contrast ?? 1.08);
  gl.uniform1f(L.u_dim as WebGLUniformLocation, cfg.dim ?? 0); gl.uniform1f(L.u_water as WebGLUniformLocation, cfg.water === false ? 0 : 1);
  gl.uniform1i(L.u_tex as WebGLUniformLocation, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
  gl.enableVertexAttribArray(L.a_uw as number); gl.enableVertexAttribArray(L.a_uv as number);
  gl.vertexAttribPointer(L.a_uw as number, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(L.a_uv as number, 2, gl.FLOAT, false, 16, 8);
  const layers = layersFor(v, cfg.minZoom ?? 0, cfg.maxZoom ?? 13);
  layers.forEach((z, li) => {
    gl.uniform1f(L.u_dz as WebGLUniformLocation, v.cam.zoom - z); gl.uniform1f(L.u_base as WebGLUniformLocation, li === 0 ? 1 : 0);
    const k = Math.pow(2, v.cam.zoom - z);
    for (const t of tilesFor(v, z)) {
      const key = keyOf(cfg.source, t), im = images.get(key); if (!im) continue;
      const N = Math.pow(2, z), tx = ((t.x % N) + N) % N; void tx;
      const corners: number[][] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => {
        const wx = (t.x + i) * TILE * k, wy = (t.y + j) * TILE * k, dx = wx - v.cx, dy = wy - v.cy;
        return [dx * v.cosB + dy * v.sinB, -dx * v.sinB + dy * v.cosB, i, j];
      });
      if (corners.some((c) => v.f - c[1] * v.sinP < 0.25 * v.f)) continue;
      const q = (c: number[]) => [c[0], c[1], c[2], c[3]];
      const gn = li === 0 ? [1, 1, 1] : gainFor(cfg, t); gl.uniform3f(L.u_gain as WebGLUniformLocation, gn[0], gn[1], gn[2]);
      gl.bindTexture(gl.TEXTURE_2D, g.texture(key, im));
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...q(corners[0]), ...q(corners[1]), ...q(corners[2]), ...q(corners[0]), ...q(corners[2]), ...q(corners[3])]), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  });
  return g.c;
}
