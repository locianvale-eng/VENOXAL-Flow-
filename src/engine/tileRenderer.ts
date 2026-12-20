/** WebGL renderer for a tilted slippy-map (Web-Mercator XYZ tiles) under a View from mapCamera.ts. Deterministic. */
import { TILE, layersFor, tilesFor, type View, type TileKey } from './mapCamera';

export interface TileCfg { source: string; minZoom?: number; maxZoom?: number; sat?: number; contrast?: number; dim?: number; water?: boolean }
const tileUrl = (src: string, z: number, x: number, y: number) => `/__tiles/${src}/${z}/${x}/${y}.jpg`;
const keyOf = (src: string, t: TileKey) => `${src}/${t.z}/${t.x}/${t.y}`;
const images = new Map<string, HTMLImageElement | null>();

/** All tile keys a camera path needs (used by the CLI to pre-download before rendering). */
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
uniform float u_sat; uniform float u_con; uniform float u_dim; uniform float u_water;
void main(){ vec4 c = texture2D(u_tex, v_uv);
  float r = u_dz + log2(u_f / v_depth);
  float a = u_base > 0.5 ? 1.0 : clamp(r + 1.0, 0.0, 1.0);
  float l = dot(c.rgb, vec3(0.299,0.587,0.114));
  vec3 g = mix(vec3(l), c.rgb, u_sat);
  g = (g - 0.5) * u_con + 0.5;
  if (u_water > 0.5) { float w = step(g.g + 0.01, g.b) * step(g.r + 0.05, g.b) * (1.0 - smoothstep(0.20, 0.38, l)); vec3 deep = vec3(0.05,0.24,0.38); vec3 shallow = vec3(0.10,0.55,0.60);
    g = mix(g, mix(deep, shallow, smoothstep(0.06, 0.26, l)), w * 0.8); }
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
    for (const u of ['u_f', 'u_half', 'u_sinP', 'u_cosP', 'u_tex', 'u_dz', 'u_base', 'u_sat', 'u_con', 'u_dim', 'u_water']) this.loc[u] = gl.getUniformLocation(this.prog, u)!;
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
      gl.bindTexture(gl.TEXTURE_2D, g.texture(key, im));
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...q(corners[0]), ...q(corners[1]), ...q(corners[2]), ...q(corners[0]), ...q(corners[2]), ...q(corners[3])]), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  });
  return g.c;
}
