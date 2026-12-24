/**
 * WebGL2 renderer for a tilted slippy-map (Web-Mercator XYZ tiles) under a View from mapCamera.ts. Deterministic.
 *
 * Pipeline (all offscreen, then one canvas):
 *   1. tiles -> FBO "T".  Every level is drawn with a zoom cross-fade; a missing tile is replaced by the nearest loaded
 *      ancestor (z-1..z-5) up-scaled, so there is never an empty patch.  Fine tiles are gain-matched to their parent.
 *   2. water weight: W = (rgb*w, w) with w = "this pixel is sea-coloured"; mip-mapped.
 *   3. final: normalised convolution  sum(c*w)/sum(w)  (a mip lookup of W) low-pass-filters the SEA only, so tile edges,
 *      mixed zoom levels and acquisition-date seams disappear.  Only LARGE water bodies are treated (lakes stay natural),
 *      the edge is feathered, and distance haze is applied for tilted views.
 *   4. a land mask (1 = land) is exposed so 2D overlays (country fills) can be clipped to the real coast.
 */
import { TILE, layersFor, tilesFor, type View, type TileKey } from './mapCamera';

/** detail: B3 synthesis above the native resolution; nativeRes m/px, magnification at the camera centre, anchor = scene z16 tile */
export interface TileCfg { detail?: false | { strength?: number; melt?: number }; nativeRes?: number; mag?: number; anchor?: [number, number]; time?: number; source: string; minZoom?: number; maxZoom?: number; sat?: number; contrast?: number; dim?: number; water?: boolean; harmonise?: number; haze?: number }
const keyOf = (src: string, t: TileKey) => `${src}/${t.z}/${t.x}/${t.y}`;
const images = new Map<string, HTMLImageElement | null>();

// ---- harmonise: every fine tile is gain-matched to the mean colour its area has in the coarser tile ----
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
    for (let d = 1; d <= 3 && t.z - d >= (cfg.minZoom ?? 0); d++) {
      const pz = t.z - d, px = Math.floor(t.x / 2 ** d), py = Math.floor(t.y / 2 ** d), par = images.get(keyOf(cfg.source, { z: pz, x: px, y: py }));
      if (!par || !par.naturalWidth) continue;
      const sz = par.naturalWidth / 2 ** d, ex = meanRgb(par, (t.x - px * 2 ** d) * sz, (t.y - py * 2 ** d) * sz, sz, sz), me = meanRgb(im);
      out = ex.map((e, i) => { const g = Math.max(0.7, Math.min(1.4, e / Math.max(0.02, me[i]))); return 1 + (g - 1) * strength; }) as [number, number, number];
      break;
    }
  }
  gains.set(key, out); return out;
}

/** All tile keys a camera path needs. Includes 3 coarser ancestor levels of the lowest level, so a failed tile can fall back to one. */
export function planTiles(cfg: TileCfg, views: View[]): string[] {
  const set = new Set<string>(), minZ = cfg.minZoom ?? 0, maxZ = cfg.maxZoom ?? 13;
  for (const v of views) {
    const zs = layersFor(v, minZ, maxZ);
    for (const z of zs) for (const t of tilesFor(v, z)) set.add(keyOf(cfg.source, t));
    for (let d = 1; d <= 3; d++) { const z = zs[0] - d; if (z >= minZ) for (const t of tilesFor(v, z)) set.add(keyOf(cfg.source, t)); }
  }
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
/** nearest loaded ancestor of tile t (up to 5 levels up): the image + the sub-rect (in 0..1 of the ancestor) that t covers */
function ancestorOf(source: string, t: TileKey): { im: HTMLImageElement; u0: number; v0: number; s: number } | null {
  for (let d = 1; d <= 5 && t.z - d >= 0; d++) {
    const n = 2 ** d, ax = Math.floor(t.x / n), ay = Math.floor(t.y / n), im = images.get(keyOf(source, { z: t.z - d, x: ax, y: ay }));
    if (im && im.naturalWidth) return { im, u0: (t.x - ax * n) / n, v0: (t.y - ay * n) / n, s: 1 / n };
  }
  return null;
}

const VS = `#version 300 es
in vec2 a_uw; in vec2 a_uv; uniform float u_f; uniform vec2 u_half; uniform float u_sinP; uniform float u_cosP;
out vec2 v_uv; out float v_depth;
void main(){ float depth = u_f - a_uw.y*u_sinP; v_depth = depth; v_uv = a_uv;
  gl_Position = vec4(u_f*a_uw.x/u_half.x, -u_f*a_uw.y*u_cosP/u_half.y, 0.0, depth); }`;
// pass 1: tile -> colour (gain, saturation, contrast), zoom cross-fade alpha
const FS1 = `#version 300 es
precision highp float; in vec2 v_uv; in float v_depth; out vec4 o; uniform sampler2D u_tex; uniform float u_f; uniform float u_dz; uniform float u_base;
uniform float u_sat; uniform float u_con; uniform vec3 u_gain;
// B3 detail synthesis (world-locked): u_tb = tile origin in z16 tiles relative to the scene anchor, u_tk = z16 tiles per tile,
// u_uvr = texture sub-rect (ancestor fallback), u_m16 = metres per z16 tile, u_det = strength (0 at native resolution), u_melt, u_time
uniform vec2 u_tb; uniform float u_tk; uniform vec3 u_uvr; uniform float u_m16; uniform float u_det; uniform float u_melt; uniform float u_time;
float hashi(ivec2 q){ uvec2 v = uvec2(q) * uvec2(1597334673u, 3812015801u); uint n = (v.x ^ v.y) * 1597334673u; n ^= n >> 16; n *= 2246822519u; n ^= n >> 13; return float(n) * (1.0/4294967295.0); }
float vn(vec2 p){ vec2 fi = floor(p), f = p - fi; ivec2 i = ivec2(fi); vec2 u = f*f*(3.0-2.0*f);
  return mix(mix(hashi(i), hashi(i+ivec2(1,0)), u.x), mix(hashi(i+ivec2(0,1)), hashi(i+ivec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.0; for (int k = 0; k < 4; k++){ s += a*vn(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
vec3 detail(vec3 c, vec2 m){
  float l = dot(c, vec3(0.299,0.587,0.114)), sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
  float ice = smoothstep(0.50, 0.70, l) * (1.0 - smoothstep(0.14, 0.30, sat));
  float water = smoothstep(-0.02, 0.05, c.b - max(c.r, c.g*0.92)) * (1.0 - smoothstep(0.30, 0.50, l));
  float land = clamp(1.0 - ice - water, 0.0, 1.0);
  // ice: floe edges (fbm contour lines, only in patches, anti-aliased with fwidth so they never turn into speckle when denser than pixels),
  // pressure ridges (long bright lines with a shadow side), melt ponds, snow grain
  float n1 = fbm(m / 260.0), w1 = fwidth(n1), patchy = smoothstep(0.42, 0.62, fbm(m / 900.0 + 3.1));
  float crack = (1.0 - smoothstep(0.0, w1 * 1.2 + 0.004, abs(n1 - 0.5))) * (1.0 - smoothstep(0.015, 0.05, w1)) * patchy;
  float ang = 6.2832 * fbm(m / 3000.0 + 11.0), ca = cos(ang), sa = sin(ang);   // ridge direction wanders over km
  vec2 rr = mat2(ca, sa, -sa, ca) * m; float n2 = fbm(rr / vec2(520.0, 60.0)), w2 = fwidth(n2);
  float ridgeZone = smoothstep(0.5, 0.62, fbm(m / 1400.0 + 5.7));
  float ridge = (1.0 - smoothstep(0.0, w2 * 1.5 + 0.005, abs(n2 - 0.52))) * (1.0 - smoothstep(0.02, 0.06, w2)) * ridgeZone;
  float sh = (1.0 - smoothstep(0.0, w2 * 1.5 + 0.005, abs(fbm((rr + vec2(0.0, 5.0)) / vec2(520.0, 60.0)) - 0.52))) * (1.0 - smoothstep(0.02, 0.06, w2)) * ridgeZone;
  float pond = smoothstep(0.66, 0.71, fbm(m / 34.0 + 7.3)) * u_melt * (1.0 - smoothstep(0.03, 0.1, fwidth(m.x / 34.0)));
  vec3 ci = c * (1.0 - 0.16*crack) + 0.06*ridge - 0.05*sh*(1.0-ridge);
  float rub = fbm(m / 22.0) * 0.6 + fbm(m / 7.0) * 0.4;                        // rubble / snow drifts: the mid frequencies the low-res picture lacks
  ci = ci * (0.88 + 0.24 * rub);
  ci = mix(ci, vec3(0.42, 0.65, 0.77), pond*0.55) * (0.975 + 0.05*vn(m/2.2));
  // land: rock / gravel at metre scale; water: faint moving ripples
  vec3 cl = c * (0.82 + 0.30*fbm(m/9.0)) * (0.93 + 0.14*vn(m/1.3));
  vec3 cw = c * (0.97 + 0.05*vn(m/5.0 + vec2(u_time*0.6, u_time*0.25)));
  return clamp(ci*ice + cl*land + cw*water, 0.0, 1.0);
}
void main(){ vec4 c = texture(u_tex, v_uv); c.rgb = clamp(c.rgb * u_gain, 0.0, 1.0);
  if (u_det > 0.001) { vec2 lp = (v_uv - u_uvr.xy) / u_uvr.z; vec2 m = (u_tb + lp*u_tk) * u_m16; c.rgb = mix(c.rgb, detail(c.rgb, m), u_det); }
  float r = u_dz + log2(u_f / v_depth);
  float a = u_base > 0.5 ? 1.0 : clamp(r + 1.0, 0.0, 1.0);
  float l = dot(c.rgb, vec3(0.299,0.587,0.114));
  vec3 g = mix(vec3(l), c.rgb, u_sat); g = (g - 0.5) * u_con + 0.5;
  o = vec4(clamp(g,0.0,1.0), a); }`;
const VSQ = `#version 300 es
in vec2 a_p; out vec2 v_p; void main(){ v_p = a_p*0.5+0.5; gl_Position = vec4(a_p,0.0,1.0); }`;
const WATER_FN = `
float waterW(vec3 c){
  float l = dot(c, vec3(0.299,0.587,0.114));
  float blueDom = c.b - max(c.r, c.g * 0.92);
  float w = smoothstep(-0.02, 0.05, blueDom) * (1.0 - smoothstep(0.26, 0.45, l)) * smoothstep(-0.10, -0.01, c.b - max(c.r, c.g));
  float dark = (1.0 - smoothstep(0.07, 0.16, l)) * smoothstep(-0.03, 0.0, c.b - max(c.r, c.g));   // very dark deep sea (tiles at low zoom)
  return max(w, dark);
}`;
// pass 2: premultiplied water weight
const FS2 = `#version 300 es
precision highp float; in vec2 v_p; out vec4 o; uniform sampler2D u_t; ${WATER_FN}
void main(){ vec3 c = texture(u_t, v_p).rgb; float w = waterW(c); o = vec4(c*w, w); }`;
// pass 3: final composite;  u_mode 0 = picture, 1 = land mask
const FS3 = `#version 300 es
precision highp float; in vec2 v_p; out vec4 o; uniform sampler2D u_t; uniform sampler2D u_w; uniform sampler2D u_open; uniform float u_mode; uniform float u_water; uniform float u_dim; uniform float u_haze; uniform vec2 u_res; uniform float u_hz;
${WATER_FN}
void main(){
  // mip levels are tuned for 1080 px; shift them with the output size so previews at other scales grade the sea the same
  float lodK = log2(max(min(u_res.x, u_res.y), 1.0) / 1080.0);
  #define LO(x) max(0.0, (x) + lodK)
  vec3 c = texture(u_t, v_p).rgb;
  float wp = waterW(c);
  vec4 s4 = textureLod(u_w, v_p, LO(4.0));  float frac4 = s4.a;                       // ~16 px neighbourhood
  vec4 s6 = textureLod(u_w, v_p, LO(6.5));  float big = smoothstep(0.12, 0.5, s6.a);   // large water body only (lakes stay natural)
  vec4 s1 = textureLod(u_w, v_p, LO(1.5));  float fine = s1.a;
  float med = smoothstep(0.25, 0.45, textureLod(u_w, v_p, LO(4.5)).a);                // straits / bays > ~20 px wide (ponds stay land)
  if (u_mode > 0.5) { float water = step(0.5, smoothstep(0.35, 0.8, fine) * max(big, med)); o = vec4(vec3(1.0 - water), 1.0); return; }
  vec3 seaC = s4.rgb / max(s4.a, 1e-3);                                            // normalised convolution
  float lb = dot(seaC, vec3(0.299,0.587,0.114)), l = dot(c, vec3(0.299,0.587,0.114));
  // sea colour = smooth function of distance-to-land (land fraction nearby, coarse mip) + a little real texture
  // Part 4 A1: only water connected to the OPEN SEA is graded (CPU flood fill, u_open.r), the shallow tint is a soft, desaturated
  // band hugging the coast (u_open.g = coast distance, 0..120 ref px), and the real shore pixels keep the satellite photo.
  vec2 opn = texture(u_open, vec2(v_p.x, 1.0 - v_p.y)).rg; float openSea = smoothstep(0.35, 0.95, opn.r); float coastD = opn.g * 120.0;
  float landNear = 1.0 - smoothstep(0.0, 1.0, textureLod(u_w, v_p, LO(5.5)).a);
  float landFar = 1.0 - smoothstep(0.0, 1.0, textureLod(u_w, v_p, LO(7.5)).a);           // open ocean (no land within ~180 px) -> deep
  float shore = clamp(landNear * 2.0 - 0.15, 0.0, 1.0);
  vec3 deep = vec3(0.025,0.13,0.25), mid = vec3(0.07,0.30,0.42), shallow = vec3(0.14,0.36,0.40);
  vec3 sea = mix(deep, mid, smoothstep(0.0, 0.35, shore));
  sea = mix(sea, deep * 0.9, (1.0 - smoothstep(0.0, 0.25, landFar)) * 0.35);
  float band = 1.0 - smoothstep(4.0, 40.0, coastD);                                       // N = 40 ref px soft shallow band
  sea = mix(sea, shallow, band * 0.42);
  // A6: keep the picture's own depth/wave texture (local contrast vs a ~16 px mean); the smoothing only kills tile seams
  sea += (l - lb) * 0.55 + (lb - 0.17) * 0.08;
  float k = (u_water > 0.5 ? 1.0 : 0.0) * smoothstep(0.08, 0.4, frac4) * big * smoothstep(0.08, 0.4, wp) * openSea * smoothstep(1.5, 9.0, coastD);
  vec3 g = mix(c, sea, k * 0.88);
  g *= (1.0 - u_dim);
  // haze grows toward the TOP of the screen (v_p.y = 1, the horizon side)
  if (u_haze > 0.0) { float far = smoothstep(0.35, 1.0, v_p.y) * u_hz; g = mix(g, vec3(0.60,0.72,0.84) * (1.0 - u_dim), far * u_haze); }
  o = vec4(g, 1.0);
}`;

class GL {
  c: HTMLCanvasElement; gl: WebGL2RenderingContext;
  p1: WebGLProgram; p2: WebGLProgram; p3: WebGLProgram; buf: WebGLBuffer; quad: WebGLBuffer;
  tex = new Map<string, WebGLTexture>();
  OT!: WebGLTexture; T: WebGLTexture; Wt: WebGLTexture; fbT: WebGLFramebuffer; fbW: WebGLFramebuffer;
  constructor(public W: number, public H: number) {
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H;
    const gl = this.c.getContext('webgl2', { antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true });
    if (!gl) throw new Error('WebGL2 unavailable in this browser (needed for tile maps)');
    this.gl = gl;
    const sh = (t: number, s: string) => { const o = gl.createShader(t)!; gl.shaderSource(o, s); gl.compileShader(o); if (!gl.getShaderParameter(o, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(o) ?? 'shader'); return o; };
    const prog = (vs: string, fs: string) => { const p = gl.createProgram()!; gl.attachShader(p, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link'); return p; };
    this.p1 = prog(VS, FS1); this.p2 = prog(VSQ, FS2); this.p3 = prog(VSQ, FS3);
    this.buf = gl.createBuffer()!; this.quad = gl.createBuffer()!;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1]), gl.STATIC_DRAW);
    const mk = (mip: boolean) => {
      const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, W, H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const fb = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
      return { t, fb };
    };
    this.OT = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.OT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const a = mk(false), b = mk(true); this.T = a.t; this.fbT = a.fb; this.Wt = b.t; this.fbW = b.fb;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.getExtension('EXT_color_buffer_float');
  }
  texture(k: string, im: HTMLImageElement): WebGLTexture {
    const gl = this.gl; let t = this.tex.get(k);
    if (t) { this.tex.delete(k); this.tex.set(k, t); return t; }
    t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, im);
    if (im.naturalWidth === TILE && im.naturalHeight === TILE) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    else gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); // clamp-to-edge: no borders
    const an = gl.getExtension('EXT_texture_filter_anisotropic'); if (an) gl.texParameterf(gl.TEXTURE_2D, an.TEXTURE_MAX_ANISOTROPY_EXT, 4);
    this.tex.set(k, t);
    if (this.tex.size > 600) { const old = this.tex.keys().next().value as string; gl.deleteTexture(this.tex.get(old)!); this.tex.delete(old); }
    return t;
  }
}

/** Part 4 A1: from the land mask (alpha = land) find the water connected to the OPEN SEA (touches the frame edge, or is a big body)
 *  and the distance to the coast inside it. Works on a 1/DS grid. Returns RG8 data: R = open sea (255), G = coast distance / 120 ref px. */
export const OPEN_DS = 4, OPEN_MIN_FRAC = 0.012, OPEN_RANGE = 120;
export function openSeaMask(alpha: Uint8ClampedArray | Uint8Array, W: number, H: number, stride = 4, off = 3): { data: Uint8Array; w: number; h: number } {
  const ds = OPEN_DS, w = Math.max(2, Math.floor(W / ds)), h = Math.max(2, Math.floor(H / ds)), n = w * h;
  const water = new Uint8Array(n);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) water[y * w + x] = alpha[(((y * ds + (ds >> 1)) * W) + x * ds + (ds >> 1)) * stride + off] < 128 ? 1 : 0;
  // tiny land specks that do not touch the frame (mis-graded sea, rocks, ships) are not coast: treat them as water
  const flood = (target: 0 | 1, minKeep: number, onKeep: (m: number[]) => void) => {
    const lab = new Uint8Array(n), stack = new Int32Array(n);
    for (let i0 = 0; i0 < n; i0++) {
      if (water[i0] !== target || lab[i0]) continue;
      let sp = 0, edge = false; const members: number[] = []; stack[sp++] = i0; lab[i0] = 1;
      while (sp) {
        const i = stack[--sp]; members.push(i);
        const x = i % w, y = (i / w) | 0;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
        if (x > 0 && water[i - 1] === target && !lab[i - 1]) { lab[i - 1] = 1; stack[sp++] = i - 1; }
        if (x < w - 1 && water[i + 1] === target && !lab[i + 1]) { lab[i + 1] = 1; stack[sp++] = i + 1; }
        if (y > 0 && water[i - w] === target && !lab[i - w]) { lab[i - w] = 1; stack[sp++] = i - w; }
        if (y < h - 1 && water[i + w] === target && !lab[i + w]) { lab[i + w] = 1; stack[sp++] = i + w; }
      }
      if (edge || members.length >= minKeep) continue;
      onKeep(members);
    }
  };
  flood(0, Math.max(6, Math.round(0.0025 * n)), (m) => { for (const i of m) water[i] = 1; });
  // connected components of water (4-neighbour); open = touches the border or covers >= OPEN_MIN_FRAC of the frame
  const open = new Uint8Array(n);
  {
    const lab = new Uint8Array(n), stack = new Int32Array(n);
    for (let i0 = 0; i0 < n; i0++) {
      if (!water[i0] || lab[i0]) continue;
      let sp = 0, edge = false; const members: number[] = []; stack[sp++] = i0; lab[i0] = 1;
      while (sp) {
        const i = stack[--sp]; members.push(i);
        const x = i % w, y = (i / w) | 0;
        if (x === 0 || y === 0 || x === w - 1 || y === h - 1) edge = true;
        if (x > 0 && water[i - 1] && !lab[i - 1]) { lab[i - 1] = 1; stack[sp++] = i - 1; }
        if (x < w - 1 && water[i + 1] && !lab[i + 1]) { lab[i + 1] = 1; stack[sp++] = i + 1; }
        if (y > 0 && water[i - w] && !lab[i - w]) { lab[i - w] = 1; stack[sp++] = i - w; }
        if (y < h - 1 && water[i + w] && !lab[i + w]) { lab[i + w] = 1; stack[sp++] = i + w; }
      }
      if (edge || members.length >= OPEN_MIN_FRAC * n) for (const m of members) open[m] = 1;
    }
  }
  // chamfer distance to land (land = 0) over the grid, in grid cells
  const INF = 1e6, dist = new Float32Array(n); for (let i = 0; i < n; i++) dist[i] = water[i] ? INF : 0;
  const A = 1, B = Math.SQRT2;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const i = y * w + x; let d = dist[i]; if (!d) continue;
    if (x > 0) d = Math.min(d, dist[i - 1] + A); if (y > 0) { d = Math.min(d, dist[i - w] + A); if (x > 0) d = Math.min(d, dist[i - w - 1] + B); if (x < w - 1) d = Math.min(d, dist[i - w + 1] + B); } dist[i] = d; }
  for (let y = h - 1; y >= 0; y--) for (let x = w - 1; x >= 0; x--) { const i = y * w + x; let d = dist[i]; if (!d) continue;
    if (x < w - 1) d = Math.min(d, dist[i + 1] + A); if (y < h - 1) { d = Math.min(d, dist[i + w] + A); if (x < w - 1) d = Math.min(d, dist[i + w + 1] + B); if (x > 0) d = Math.min(d, dist[i + w - 1] + B); } dist[i] = d; }
  // 3x3 box blur of the distance (removes the 4 px staircase of the coarse grid)
  for (let pass = 0; pass < 3; pass++) { const t = new Float32Array(dist); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; if (!t[i]) continue; let sum = 0; for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) sum += Math.min(t[i + dy * w + dx], 1e3); dist[i] = sum / 9; } }
  const refK = ds * 1080 / Math.max(1, Math.min(W, H));               // grid cells -> px of a 1080-wide frame
  const data = new Uint8Array(n * 2);
  for (let i = 0; i < n; i++) { data[i * 2] = open[i] ? 255 : 0; data[i * 2 + 1] = open[i] ? Math.round(Math.min(1, Math.min(dist[i], INF) * refK / OPEN_RANGE) * 255) : 0; }
  return { data, w, h };
}
let glr: GL | null = null;
let landMask: HTMLCanvasElement | null = null;

/** 2D canvas, white where land / opaque = land (1), 0 over sea — valid after the last renderTiles(). Used to clip overlays to the coast. */
export function getLandMask(): HTMLCanvasElement | null { return landMask; }

/** Draws the tile map for `v`; returns the (shared) WebGL canvas. */
export function renderTiles(v: View, cfg: TileCfg): HTMLCanvasElement {
  if (!glr || glr.W !== v.W || glr.H !== v.H) { glr = new GL(v.W, v.H); landMask = null; }
  const g = glr, gl = g.gl;
  const U = (p: WebGLProgram, n: string) => gl.getUniformLocation(p, n);
  // ---- pass 1: tiles ----
  gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbT); gl.viewport(0, 0, v.W, v.H); gl.clearColor(0.05, 0.16, 0.27, 1); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE);
  gl.useProgram(g.p1);
  gl.uniform1f(U(g.p1, 'u_f'), v.f); gl.uniform2f(U(g.p1, 'u_half'), v.W / 2, v.H / 2);
  gl.uniform1f(U(g.p1, 'u_sinP'), v.sinP); gl.uniform1f(U(g.p1, 'u_cosP'), v.cosP);
  gl.uniform1f(U(g.p1, 'u_sat'), cfg.sat ?? 1.15); gl.uniform1f(U(g.p1, 'u_con'), cfg.contrast ?? 1.08);
  gl.uniform1i(U(g.p1, 'u_tex'), 0);
  // B3: detail strength grows from 0 at 1.5x magnification to full at 6x (continuous, no pop); off with basemap.detail:false
  const dOpt = cfg.detail === false ? null : (cfg.detail ?? {}), mag = cfg.mag ?? 0;
  const det = dOpt ? (dOpt.strength ?? 0.85) * Math.min(1, Math.max(0, (mag - 1.5) / 4.5)) : 0;
  const anc = cfg.anchor ?? [0, 0], latR = v.cam.lat * Math.PI / 180;
  gl.uniform1f(U(g.p1, 'u_det'), det); gl.uniform1f(U(g.p1, 'u_melt'), dOpt?.melt ?? 0.55); gl.uniform1f(U(g.p1, 'u_time'), cfg.time ?? 0);
  gl.uniform1f(U(g.p1, 'u_m16'), 40075016.686 * Math.cos(latR) / 65536);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
  const aUw = gl.getAttribLocation(g.p1, 'a_uw'), aUv = gl.getAttribLocation(g.p1, 'a_uv');
  gl.enableVertexAttribArray(aUw); gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUw, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
  const layers = layersFor(v, cfg.minZoom ?? 0, cfg.maxZoom ?? 13);
  layers.forEach((z, li) => {
    gl.uniform1f(U(g.p1, 'u_dz'), v.cam.zoom - z); gl.uniform1f(U(g.p1, 'u_base'), li === 0 ? 1 : 0);
    const k = Math.pow(2, v.cam.zoom - z);
    for (const t of tilesFor(v, z)) {
      const key = keyOf(cfg.source, t);
      let im = images.get(key) ?? null, u0 = 0, v0 = 0, s = 1, texKey = key, gn = li === 0 ? [1, 1, 1] : gainFor(cfg, t);
      if (!im || !im.naturalWidth) {                         // missing tile -> nearest ancestor, up-scaled
        const an = ancestorOf(cfg.source, t); if (!an) continue;
        im = an.im; u0 = an.u0; v0 = an.v0; s = an.s; gn = [1, 1, 1]; texKey = `${key}#anc`;
        texKey = keyOfImage(im);
      }
      const corners: number[][] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([i, j]) => {
        const wx = (t.x + i) * TILE * k, wy = (t.y + j) * TILE * k, dx = wx - v.cx, dy = wy - v.cy;
        return [dx * v.cosB + dy * v.sinB, -dx * v.sinB + dy * v.cosB, u0 + i * s, v0 + j * s];
      });
      if (corners.some((c) => v.f - c[1] * v.sinP < 0.25 * v.f)) continue;
      gl.uniform3f(U(g.p1, 'u_gain'), gn[0], gn[1], gn[2]);
      if (det > 0) { const tk = Math.pow(2, 16 - z); gl.uniform2f(U(g.p1, 'u_tb'), t.x * tk - anc[0], t.y * tk - anc[1]); gl.uniform1f(U(g.p1, 'u_tk'), tk); gl.uniform3f(U(g.p1, 'u_uvr'), u0, v0, s); }
      gl.bindTexture(gl.TEXTURE_2D, g.texture(texKey, im));
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([...corners[0], ...corners[1], ...corners[2], ...corners[0], ...corners[2], ...corners[3]]), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }
  });
  gl.disable(gl.BLEND);
  gl.disableVertexAttribArray(aUw); gl.disableVertexAttribArray(aUv);
  // ---- pass 2: water weights (mip-mapped) ----
  const aP = (p: WebGLProgram) => { gl.bindBuffer(gl.ARRAY_BUFFER, g.quad); const a = gl.getAttribLocation(p, 'a_p'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); return a; };
  gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbW); gl.useProgram(g.p2); const a2 = aP(g.p2);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.T); gl.uniform1i(U(g.p2, 'u_t'), 0);
  gl.drawArrays(gl.TRIANGLES, 0, 6);
  gl.bindTexture(gl.TEXTURE_2D, g.Wt); gl.generateMipmap(gl.TEXTURE_2D);
  // ---- pass 3: land mask (to a 2D canvas) then the picture ----
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.p3); const a3 = aP(g.p3);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.T); gl.uniform1i(U(g.p3, 'u_t'), 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.Wt); gl.uniform1i(U(g.p3, 'u_w'), 1);
  gl.uniform1f(U(g.p3, 'u_water'), cfg.water === false ? 0 : 1); gl.uniform1f(U(g.p3, 'u_dim'), cfg.dim ?? 0); gl.uniform2f(U(g.p3, 'u_res'), v.W, v.H);
  // distance haze only for clearly tilted views: none below ~15 deg pitch, up to 0.55 at 45 deg+
  const pitchDeg = Math.asin(Math.min(1, v.sinP)) * 180 / Math.PI;
  gl.uniform1f(U(g.p3, 'u_haze'), cfg.haze ?? 0.55 * Math.min(1, Math.max(0, (pitchDeg - 15) / 30))); gl.uniform1f(U(g.p3, 'u_hz'), 1.0 + v.sinP * 0.6);
  gl.viewport(0, 0, v.W, v.H);
  gl.uniform1f(U(g.p3, 'u_mode'), 1); gl.drawArrays(gl.TRIANGLES, 0, 6);
  if (!landMask || landMask.width !== v.W || landMask.height !== v.H) { landMask = document.createElement('canvas'); landMask.width = v.W; landMask.height = v.H; }
  const mctx = landMask.getContext('2d')!; mctx.globalCompositeOperation = 'copy'; mctx.drawImage(g.c, 0, 0); mctx.globalCompositeOperation = 'source-over';
  // red channel (1 = land) -> alpha so the canvas can be used with destination-in / destination-out
  const id = mctx.getImageData(0, 0, v.W, v.H), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 255; } mctx.putImageData(id, 0, 0);
  { const om = openSeaMask(d, v.W, v.H); gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, g.OT); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, om.w, om.h, 0, gl.RG, gl.UNSIGNED_BYTE, om.data); gl.uniform1i(U(g.p3, 'u_open'), 2); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); gl.activeTexture(gl.TEXTURE0); }
  gl.uniform1f(U(g.p3, 'u_mode'), 0); gl.drawArrays(gl.TRIANGLES, 0, 6);
  gl.disableVertexAttribArray(a2); gl.disableVertexAttribArray(a3);
  gl.activeTexture(gl.TEXTURE0);
  return g.c;
}
const imgIds = new WeakMap<HTMLImageElement, string>(); let imgN = 0;
function keyOfImage(im: HTMLImageElement) { let k = imgIds.get(im); if (!k) { k = `img#${imgN++}`; imgIds.set(im, k); } return k; }
