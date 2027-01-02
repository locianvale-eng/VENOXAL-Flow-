/**
 * WebGL2 renderer for a tilted slippy-map (Web-Mercator XYZ tiles) under a View from mapCamera.ts. Deterministic.
 *
 * Pipeline (all offscreen, then one canvas):
 *   1. tiles -> FBO "T".  Every level is drawn with a zoom cross-fade; a missing tile is replaced by the nearest loaded
 *      ancestor (z-1..z-5) up-scaled, so there is never an empty patch.  Fine tiles are gain-matched to their parent.
 *   2. water weight: W = (rgb*w, w) with w = "this pixel is sea-coloured"; mip-mapped.
 *   3. final: normalised convolution  sum(c*w)/sum(w)  (a mip lookup of W) low-pass-filters the SEA only, so tile edges,
 *      mixed zoom levels and acquisition-date seams disappear.  Only LARGE water bodies are treated (lakes stay natural),
 *      the edge is feathered. Mountains, haze and sky come later (mapTerrain.ts).
 *   4. a land mask (1 = land) is exposed so 2D overlays (country fills) can be clipped to the real coast.
 */
import { ROW_FAR, TILE, layersFor, tilesFor, worldToLonLat, type View, type TileKey } from './mapCamera';
import { seaMask, type SeaMaskOpts } from './seaMask';

export interface TileCfg { source: string; /** tiles row by row of the picture: a strongly tilted camera gets sharp ground at its feet too (tilesByRow) */ rows?: boolean; /** nobody asks for getLandMask() afterwards: saves a full pass and a read-back */ noMask?: boolean; minZoom?: number; maxZoom?: number; sat?: number; contrast?: number; dim?: number; water?: boolean; harmonise?: number; /** a ready-made map lies under the tiles: far tiles fade into it */ under?: boolean; /** with `under`: land of the ready-made map (red), same size as the picture; far from it only sea is expected */ land?: HTMLCanvasElement; /** with `under`: the ready-made map itself; the tiles take its colours */ ground?: CanvasImageSource & { width: number };
  /** with `under`: how far the tiles have come in, 0..1; they appear in soft patches with a ragged edge, never as a square */ enter?: number; /** zoom at which those patches are a sixth of the picture wide */ grainZoom?: number; /** with `under`: 0..1, how far the land leaves the painted colours of the ready-made map for those of the picture */ natural?: number; /** with `under`: how wide the areas are (power of two, in dots) that take the colours of the ready-made map; 7 when left out. A small number also hides the squares of pictures taken in different seasons */ matchArea?: number; /** with `under`: show the pictures as they are (polar ice: white sea, no recolouring, nothing taken away) */ asIs?: boolean;
  /** shallow-sea band width in px at 1080 (default 24); sea-region rule, see seaMask.ts */ seaBand?: number; sea?: SeaMaskOpts }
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
  const strength = cfg.asIs ? 0 : cfg.harmonise ?? 0.8; if (strength <= 0) return [1, 1, 1];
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
    const zs = layersFor(v, minZ, maxZ, cfg.rows ? 7 : 5);
    for (const z of zs) for (const t of tilesFor(v, z, undefined, cfg.rows)) set.add(keyOf(cfg.source, t));
    if (!cfg.under) for (let d = 1; d <= 3; d++) { const z = zs[0] - d; if (z >= minZ) for (const t of tilesFor(v, z)) set.add(keyOf(cfg.source, t)); }
  }
  return [...set];
}
export function preloadTiles(keys: string[]): Promise<number> {
  let missing = 0;
  const jobs = keys.filter((k) => !images.has(k)).map((k) => new Promise<void>((res) => {
    const im = new Image();
    im.onload = () => { images.set(k, im); res(); };
    im.onerror = () => { images.set(k, null); missing++; res(); };
    im.src = `/__tiles/${k}.${/^(s2|naip|landsat\d*)\//.test(k) ? 'webp' : /^(gebco|terrarium|blackmarble)\//.test(k) ? 'png' : 'jpg'}`;
  }));
  return Promise.all(jobs).then(() => missing);
}
/** a loaded tile, or null */
export const tileImage = (key: string): HTMLImageElement | null => { const im = images.get(key); return im && im.naturalWidth ? im : null; };
/** nearest loaded ancestor of tile t (up to 5 levels up): the image + the sub-rect (in 0..1 of the ancestor) that t covers */
function ancestorOf(source: string, t: TileKey): { im: HTMLImageElement; u0: number; v0: number; s: number } | null {
  for (let d = 1; d <= 5 && t.z - d >= 0; d++) {
    const n = 2 ** d, ax = Math.floor(t.x / n), ay = Math.floor(t.y / n), im = images.get(keyOf(source, { z: t.z - d, x: ax, y: ay }));
    if (im && im.naturalWidth) return { im, u0: (t.x - ax * n) / n, v0: (t.y - ay * n) / n, s: 1 / n };
  }
  return null;
}

const VS = `#version 300 es
in vec2 a_uw; in vec2 a_uv; uniform float u_f; uniform vec2 u_half; uniform vec2 u_off; uniform float u_sinP; uniform float u_cosP;
out vec2 v_uv; out float v_depth;
void main(){ float depth = u_f - a_uw.y*u_sinP; v_depth = depth; v_uv = a_uv;
  gl_Position = vec4((u_f*a_uw.x+u_off.x*depth)/u_half.x, -(u_f*a_uw.y*u_cosP+u_off.y*depth)/u_half.y, 0.0, depth); }`;
// pass 1: tile -> colour (gain, saturation, contrast), zoom cross-fade alpha
const FS1 = `#version 300 es
precision highp float; in vec2 v_uv; in float v_depth; out vec4 o; uniform sampler2D u_tex; uniform float u_f; uniform float u_dz; uniform float u_base; uniform float u_far; uniform vec2 u_fade;
uniform float u_sat; uniform float u_con; uniform vec3 u_gain;
void main(){ vec4 c = texture(u_tex, v_uv); float seen = mix(1.0, smoothstep(0.004, 0.014, max(c.r, max(c.g, c.b))), u_far); c.rgb = clamp(c.rgb * u_gain, 0.0, 1.0);
  float r = u_dz + log2(u_f / v_depth);
  float a = u_base > 0.5 ? 1.0 : clamp(r + 1.0, 0.0, 1.0);
  a *= c.a * seen; a *= 1.0 - u_far * smoothstep(u_fade.x, u_fade.y, v_depth / u_f);
  float l = dot(c.rgb, vec3(0.299,0.587,0.114));
  vec3 g = mix(vec3(l), c.rgb, u_sat); g = (g - 0.5) * u_con + 0.5;
  o = vec4(clamp(g,0.0,1.0), a); }`;
const VSQ = `#version 300 es
in vec2 a_p; out vec2 v_p; void main(){ v_p = a_p*0.5+0.5; gl_Position = vec4(a_p,0.0,1.0); }`;
const WATER_FN = `
float waterW(vec3 c){
  float l = dot(c, vec3(0.299,0.587,0.114));
  float blueDom = c.b - max(c.r, c.g * 0.92);
  return smoothstep(-0.02, 0.05, blueDom) * (1.0 - smoothstep(0.26, 0.45, l)) * smoothstep(-0.10, -0.01, c.b - max(c.r, c.g));
}`;
// pass 2: premultiplied water weight
const FS2 = `#version 300 es
precision highp float; in vec2 v_p; out vec4 o; uniform sampler2D u_t; ${WATER_FN}
void main(){ vec3 c = texture(u_t, v_p).rgb; float w = waterW(c); o = vec4(c*w, w); }`;
// pass 3: final composite;  u_mode 0 = picture, 1 = land mask
const FS3 = `#version 300 es
precision highp float; in vec2 v_p; out vec4 o; uniform sampler2D u_t; uniform sampler2D u_w; uniform float u_mode; uniform float u_water; uniform float u_dim; uniform vec2 u_res; uniform sampler2D u_sea; uniform float u_band; uniform float u_under; uniform sampler2D u_land; uniform float u_far; uniform sampler2D u_gnd; uniform float u_match; uniform float u_mlod; uniform float u_asis; uniform float u_enter; uniform float u_white; uniform vec4 u_eye; uniform vec4 u_turn; uniform float u_grain;
float h2(vec2 p){ p = mod(p, 289.0); return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h2(i), h2(i + vec2(1, 0)), f.x), mix(h2(i + vec2(0, 1)), h2(i + vec2(1, 1)), f.x), f.y); }
// uneven patches lying on the ground (they move with it): u_eye = focal length, half width, half height, -; u_turn = sin/cos pitch, sin/cos bearing
float patches(vec2 p){ vec2 n = p * 2.0 - 1.0; float yn = n.y * u_eye.z, y = yn * u_eye.x / min(yn * u_turn.x - u_eye.x * u_turn.y, -1.0), d = u_eye.x - y * u_turn.x, x = n.x * u_eye.y * d / u_eye.x;
  vec2 w = vec2(x * u_turn.w - y * u_turn.z, x * u_turn.z + y * u_turn.w) * u_grain + 40.0; return vn(w) * 0.55 + vn(w * 2.3 + 7.0) * 0.28 + vn(w * 5.1 + 3.0) * 0.17; }
${WATER_FN}
void main(){
  // mip levels are tuned for 1080 px; shift them with the output size so previews at other scales grade the sea the same
  float lodK = log2(max(min(u_res.x, u_res.y), 1.0) / 1080.0);
  #define LO(x) max(0.0, (x) + lodK)
  if (u_under > 0.0 && texture(u_t, v_p).a < 0.002) { o = vec4(0.0); return; }   // no picture here: nothing to work out
  vec4 c4 = texture(u_t, v_p); vec3 c = c4.rgb;
  float wp = waterW(c);
  // Texture reads are what costs time without a graphics card: every value is read only where it changes the picture
  vec4 s6 = textureLod(u_w, v_p, LO(6.5));  float big = smoothstep(0.12, 0.5, s6.a);   // large water body only (lakes stay natural)
  // open-sea mask (CPU flood fill on the 1/4-res water weights, seaMask.ts): inland ponds / bluish roofs are NOT sea
  // u_sea is 1/4 of the output size, so its mip level = full-res level - 2
  #define LS(x) max(0.0, (x) + lodK - 2.0)
  float seaF = smoothstep(0.35, 0.75, texture(u_sea, v_p).r);
  if (u_mode > 0.5) {
    float fine = textureLod(u_w, v_p, LO(1.5)).a, med = smoothstep(0.25, 0.45, textureLod(u_w, v_p, LO(4.5)).a);   // straits / bays > ~20 px wide (ponds stay land)
    float water = step(0.5, smoothstep(0.35, 0.8, fine) * max(big, med) * seaF); o = vec4(vec3(1.0 - water), 1.0); return; }
  float l = dot(c, vec3(0.299,0.587,0.114)), keep = 1.0;
  // land = everything that is not open sea (ponds count as land); band width u_band px at 1080
  float landNear = big > 0.0 ? 1.0 - smoothstep(0.0, 1.0, textureLod(u_sea, v_p, LS(log2(max(u_band, 2.0)))).r) : 1.0;
  if (u_asis < 0.5) {
    // open sea belongs to the ready-made map below: one even sea, no dark squares, no loose clouds or edges of pictures
    float open = u_under * big * (1.0 - smoothstep(0.02, 0.4, landNear)), grey = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    float cloud = smoothstep(0.13, 0.22, l) * (1.0 - smoothstep(0.09, 0.17, grey)) * smoothstep(0.55, 0.8, s6.a) * u_under;
    float gone = max(u_under * big * (1.0 - smoothstep(0.03, 0.07, l)), max(open * max(smoothstep(0.05, 0.3, wp), 1.0 - smoothstep(0.05, 0.12, l)), cloud));
    // where the coarse map below has land by mistake (a fjord, a harbour) the picture is right: keep its water
    if (u_far >= 0.0 && gone > 0.0) gone *= 1.0 - smoothstep(0.0, 0.2, texture(u_land, vec2(v_p.x, 1.0 - v_p.y)).r);
    // more than about 10 km from any land: sun glint, cloud banks and picture edges go, green islands and reefs stay
    float lost = u_far < 0.0 || grey >= 0.24 ? 0.0 : (1.0 - smoothstep(0.004, 0.05, textureLod(u_land, vec2(v_p.x, 1.0 - v_p.y), max(0.0, u_far + lodK)).r)) * (1.0 - smoothstep(0.14, 0.24, grey));
    keep = 1.0 - max(gone, lost);
  }
  if (u_under > 0.0 && keep > 0.0) {   // where pictures end, and while they come in: a soft ragged edge
    float all = textureLod(u_t, v_p, LO(7.4)).a, n = all >= 0.97 && u_enter >= 1.0 ? 0.0 : patches(v_p); keep *= smoothstep(0.2 + 0.5 * n, 0.55 + 0.42 * n, all);
    keep *= smoothstep(0.0, 1.0, clamp(u_enter * 1.6 - (1.0 - smoothstep(0.2, 0.8, n)) * 0.6, 0.0, 1.0));
  }
  if (keep * c4.a < 0.002) { o = vec4(0.0); return; }
  // never tint grey/dark urban pixels: the pixel itself must be clearly blue (b > r)
  float blueish = smoothstep(0.05, 0.10, c.b - c.r), k = 0.0; vec3 g = c;
  if (u_asis < 0.5 && u_water > 0.5 && big * smoothstep(0.08, 0.4, wp) * seaF * blueish > 0.0) {
    vec4 s4 = textureLod(u_w, v_p, LO(4.0));  float frac4 = s4.a;                       // ~16 px neighbourhood
    vec3 seaC = s4.rgb / max(s4.a, 1e-3);                                            // normalised convolution
    float lb = dot(seaC, vec3(0.299,0.587,0.114));
    // sea colour = smooth function of distance-to-land (land fraction nearby, coarse mip) + a little real texture:
    // light turquoise shallows hugging the coast -> deep blue offshore, no dark ring
    float landFar = 1.0 - smoothstep(0.0, 1.0, textureLod(u_sea, v_p, LS(7.5)).r);          // open ocean (no land within ~180 px) -> deep
    float shore = clamp(landNear * 2.0 - 0.15, 0.0, 1.0);
    // natural Sentinel-2 sea colours (muted teal shallows, not neon)
    vec3 deep = vec3(0.03,0.12,0.22), mid = vec3(0.06,0.21,0.31), shallow = vec3(0.12,0.31,0.35);
    vec3 sea = mix(mix(deep, mid, smoothstep(0.0, 0.35, shore)), shallow, smoothstep(0.4, 1.0, shore));
    sea = mix(sea, deep * 0.9, (1.0 - smoothstep(0.0, 0.25, landFar)) * 0.35);
    // A6: keep the picture's own depth/wave texture (local contrast vs a ~16 px mean); the smoothing only kills tile seams
    sea += (l - lb) * 0.55 + (lb - 0.17) * 0.08;
    k = smoothstep(0.08, 0.4, frac4) * big * smoothstep(0.08, 0.4, wp) * seaF * blueish; g = mix(c, sea, k * 0.88);
  }
  // the wide-area colour of the land comes from the ready-made map, all detail from the picture: no colour jump when flying in
  if (u_match > 0.0) { vec4 lo = textureLod(u_t, v_p, LO(u_mlod)); vec3 gl = textureLod(u_gnd, vec2(v_p.x, 1.0 - v_p.y), LO(u_mlod)).rgb; float wide = u_mlod < 7.0 ? 1.6 : 1.0; g *= mix(vec3(1.0), clamp((gl + 0.02) / (lo.rgb / max(lo.a, 0.05) + 0.02), 0.5 / wide, 1.7 * wide), u_match * (1.0 - s6.a) * (1.0 - k)); }
  // water of the picture where the coarse map has land by mistake: the colour of the sea round it, or the wrong outline shows as a dark shape
  if ((u_match > 0.0 || u_mlod < 7.0) && u_far >= 0.0 && big * wp > 0.05) { float wrong = smoothstep(0.0, 0.2, textureLod(u_land, vec2(v_p.x, 1.0 - v_p.y), 1.0).r) * smoothstep(0.05, 0.3, wp) * big * (1.0 - smoothstep(0.05, 0.12, g.r));
    if (wrong > 0.02) { vec4 near = vec4(0.0); float W = min(u_res.x, u_res.y); for (int n = 0; n < 48; n++) { if (n >= 24 && u_mlod >= 7.0) break; float ring = float(n / 8), far = ring < 3.0 ? 0.05 + 0.09 * ring : 0.17 * ring - 0.12; float an = float(n) * 0.7854 + float(n / 8) * 0.39; vec2 q = v_p + vec2(cos(an), sin(an)) * W * far / u_res, p = vec2(q.x, 1.0 - q.y); float w = max(0.0, 1.0 - 3.0 * textureLod(u_land, p, LO(2.0)).r) / (1.0 + 2.0 * float(n / 8)); near += vec4(textureLod(u_gnd, p, LO(3.0)).rgb * w, w); } if (near.a > 0.05) g = mix(g, near.rgb / near.a, wrong * 0.92); } }
  // deep narrow water (canals, rivers) stays blue, not black; bright sand gets a soft shoulder, not burnt-out white (ready-made scenes only)
  if (u_under > 0.0 && u_asis < 0.5) { g += vec3(0.012, 0.06, 0.085) * (1.0 - smoothstep(0.0, 0.14, max(g.r, max(g.g, g.b)))); float top = max(g.r, max(g.g, g.b)); if (top > 0.6) g *= (0.6 + 0.24 * (1.0 - exp((0.6 - top) / 0.24))) / top; }
  if (u_white > 0.0) { g = 1.0 - pow(1.0 - clamp(g, 0.0, 1.0), vec3(1.16)); float hue = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)), w = smoothstep(0.34, 0.5, l) * (1.0 - smoothstep(0.07, 0.15, hue)); g = mix(g, vec3(0.5, 0.51, 0.53) + 0.42 * (l - 0.5), w); }   // clouds and snow stay white under the colours of the map
  g *= (1.0 - u_dim);
  o = vec4(g, c4.a * keep);
}`;

class GL {
  c: HTMLCanvasElement; gl: WebGL2RenderingContext;
  p1: WebGLProgram; p2: WebGLProgram; p3: WebGLProgram; buf: WebGLBuffer; quad: WebGLBuffer;
  tex = new Map<string, WebGLTexture>(); Lt?: WebGLTexture; Gt?: WebGLTexture;
  T: WebGLTexture; Wt: WebGLTexture; fbT: WebGLFramebuffer; fbW: WebGLFramebuffer; St: WebGLTexture; fbR: WebGLFramebuffer; rd: Uint8Array;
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
    const a = mk(false), b = mk(true); this.T = a.t; this.fbT = a.fb; this.Wt = b.t; this.fbW = b.fb;
    this.St = gl.createTexture()!; this.fbR = gl.createFramebuffer()!; this.rd = new Uint8Array(Math.max(1, W >> 2) * Math.max(1, H >> 2) * 4);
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
  gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbT); gl.viewport(0, 0, v.W, v.H); gl.clearColor(0.05, 0.16, 0.27, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA); // alpha = covered by a tile
  gl.useProgram(g.p1);
  gl.uniform1f(U(g.p1, 'u_f'), v.f); gl.uniform2f(U(g.p1, 'u_half'), v.W / 2, v.H / 2); gl.uniform2f(U(g.p1, 'u_off'), v.bend ? 0 : v.off?.[0] ?? 0, v.bend ? 0 : v.off?.[1] ?? 0);
  gl.uniform1f(U(g.p1, 'u_sinP'), v.sinP); gl.uniform1f(U(g.p1, 'u_cosP'), v.cosP);
  gl.uniform1f(U(g.p1, 'u_sat'), cfg.sat ?? 1.15 - 0.15 * (cfg.natural ?? 0)); gl.uniform1f(U(g.p1, 'u_con'), cfg.contrast ?? 1.08 - 0.08 * (cfg.natural ?? 0));
  gl.uniform1f(U(g.p1, 'u_far'), cfg.under ? 1 : 0); gl.uniform1i(U(g.p1, 'u_tex'), 0); gl.uniform2f(U(g.p1, 'u_fade'), cfg.rows ? 9 : 5, cfg.rows ? ROW_FAR : 8);
  gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
  const aUw = gl.getAttribLocation(g.p1, 'a_uw'), aUv = gl.getAttribLocation(g.p1, 'a_uv');
  gl.enableVertexAttribArray(aUw); gl.enableVertexAttribArray(aUv);
  gl.vertexAttribPointer(aUw, 2, gl.FLOAT, false, 16, 0); gl.vertexAttribPointer(aUv, 2, gl.FLOAT, false, 16, 8);
  const layers = layersFor(v, cfg.minZoom ?? 0, cfg.maxZoom ?? 13, cfg.rows ? 7 : 5);
  layers.forEach((z, li) => {
    gl.uniform1f(U(g.p1, 'u_dz'), v.cam.zoom - z); gl.uniform1f(U(g.p1, 'u_base'), li === 0 ? 1 : 0);
    const k = Math.pow(2, v.cam.zoom - z);
    for (const t of tilesFor(v, z, undefined, cfg.rows)) {
      const key = keyOf(cfg.source, t);
      let im = images.get(key) ?? null, u0 = 0, v0 = 0, s = 1, texKey = key, gn = li === 0 ? [1, 1, 1] : gainFor(cfg, t);
      if (!im || !im.naturalWidth) {                         // missing tile -> nearest ancestor, up-scaled
        const an = ancestorOf(cfg.source, t); if (!an) continue;
        im = an.im; u0 = an.u0; v0 = an.v0; s = an.s; gn = [1, 1, 1]; texKey = `${key}#anc`;
        texKey = keyOfImage(im);
      }
      const corner = ([i, j]: number[]) => {
        const wx = ((t.wx ?? t.x) + i) * TILE * k, wy = (t.y + j) * TILE * k;
        if (v.bend) { const g = worldToLonLat(wx, wy, v.cam.zoom), q = v.bend.to(g[0], g[1]); return q ? [q[0] - v.W / 2, q[1] - v.H / 2, u0 + i * s, v0 + j * s] : [0, 0, NaN, NaN]; }
        const dx = wx - v.cx, dy = wy - v.cy;
        return [dx * v.cosB + dy * v.sinB, -dx * v.sinB + dy * v.cosB, u0 + i * s, v0 + j * s];
      }, corners: number[][] = [[0, 0], [1, 0], [1, 1], [0, 1]].map(corner);
      const behind = (c: number[]) => v.f - c[1] * v.sinP < 0.25 * v.f, cut = !v.bend && corners.some(behind); if (cut && !cfg.rows) continue;
      gl.uniform3f(U(g.p1, 'u_gain'), gn[0], gn[1], gn[2]);
      gl.bindTexture(gl.TEXTURE_2D, g.texture(texKey, im));
      const two = (c: number[][]) => [...c[0], ...c[1], ...c[2], ...c[0], ...c[2], ...c[3]], N = cut ? 16 : 6;   // on a globe a tile is bent: drawn in small pieces. A big tile that reaches behind the camera too: only its pieces in front
      const pts = v.bend || cut ? Array.from({ length: N * N }, (_, n) => { const i = n % N, j = Math.floor(n / N), c = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]].map(([a, b]) => corner([a / N, b / N])); return c.some((x) => Number.isNaN(x[2]) || (cut && behind(x))) ? [] : two(c); }).flat() : two(corners);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(pts), gl.STREAM_DRAW);
      gl.drawArrays(gl.TRIANGLES, 0, pts.length / 4);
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
  // ---- open-sea mask: read the 1/4-res mip of the water weights, flood fill on the CPU, upload as u_sea ----
  {
    const gw = Math.max(1, v.W >> 2), gh = Math.max(1, v.H >> 2);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbR); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.Wt, 2);
    gl.readPixels(0, 0, gw, gh, gl.RGBA, gl.UNSIGNED_BYTE, g.rd);
    const al = new Uint8Array(gw * gh); for (let i = 0; i < al.length; i++) al[i] = g.rd[i * 4 + 3];
    const sm = cfg.water === false ? new Uint8Array(gw * gh) : seaMask(al, gw, gh, cfg.sea, true);
    gl.bindTexture(gl.TEXTURE_2D, g.St); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gw, gh, 0, gl.RED, gl.UNSIGNED_BYTE, sm); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
  }
  // ---- pass 3: land mask (to a 2D canvas) then the picture ----
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.useProgram(g.p3); const a3 = aP(g.p3);
  gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.T); gl.uniform1i(U(g.p3, 'u_t'), 0);
  gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, g.Wt); gl.uniform1i(U(g.p3, 'u_w'), 1);
  gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, g.St); gl.uniform1i(U(g.p3, 'u_sea'), 2); gl.uniform1f(U(g.p3, 'u_band'), cfg.seaBand ?? 24); gl.uniform1f(U(g.p3, 'u_under'), cfg.under ? 1 : 0);
  const mpp = (156543 * Math.cos((v.cam.lat * Math.PI) / 180)) / 2 ** v.zoom0; gl.activeTexture(gl.TEXTURE3); gl.uniform1i(U(g.p3, 'u_land'), 3); gl.uniform1f(U(g.p3, 'u_far'), cfg.under && cfg.land ? Math.max(3, Math.min(9, Math.log2(10000 / mpp))) : -1);
  const put = (unit: number, old: WebGLTexture | undefined, img: TexImageSource) => { const t = old ?? gl.createTexture()!; gl.activeTexture(unit); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); return t; };
  if (cfg.under && cfg.land) g.Lt = put(gl.TEXTURE3, g.Lt, cfg.land);
  gl.uniform1i(U(g.p3, 'u_gnd'), 4); gl.uniform1f(U(g.p3, 'u_match'), cfg.under && cfg.ground && !cfg.asIs ? (cfg.matchArea ? 0.95 : 0.8) * (1 - (cfg.natural ?? 0)) : 0); gl.uniform1f(U(g.p3, 'u_mlod'), cfg.matchArea ?? 7); gl.uniform1f(U(g.p3, 'u_asis'), cfg.asIs ? 1 : 0); gl.uniform1f(U(g.p3, 'u_enter'), cfg.enter ?? 1); gl.uniform1f(U(g.p3, 'u_white'), cfg.rows ? 1 : 0);
  gl.uniform4f(U(g.p3, 'u_eye'), v.f, v.W / 2, v.H / 2, 0); gl.uniform4f(U(g.p3, 'u_turn'), v.sinP, v.cosP, v.sinB, v.cosB); gl.uniform1f(U(g.p3, 'u_grain'), 2 ** (cfg.grainZoom ?? v.cam.zoom) / 2 ** v.cam.zoom / (Math.min(v.W, v.H) * 0.16));
  if (cfg.under && cfg.ground) g.Gt = put(gl.TEXTURE4, g.Gt, cfg.ground as TexImageSource);
  if (cfg.under) { gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, g.T); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
  gl.uniform1f(U(g.p3, 'u_water'), cfg.water === false ? 0 : 1); gl.uniform1f(U(g.p3, 'u_dim'), cfg.dim ?? 0); gl.uniform2f(U(g.p3, 'u_res'), v.W, v.H);
  gl.viewport(0, 0, v.W, v.H);
  if (!cfg.noMask) {
  gl.uniform1f(U(g.p3, 'u_mode'), 1); gl.drawArrays(gl.TRIANGLES, 0, 6);
  if (!landMask || landMask.width !== v.W || landMask.height !== v.H) { landMask = document.createElement('canvas'); landMask.width = v.W; landMask.height = v.H; }
  const mctx = landMask.getContext('2d')!; mctx.globalCompositeOperation = 'copy'; mctx.drawImage(g.c, 0, 0); mctx.globalCompositeOperation = 'source-over';
  // red channel (1 = land) -> alpha so the canvas can be used with destination-in / destination-out
  const id = mctx.getImageData(0, 0, v.W, v.H), d = id.data; for (let i = 0; i < d.length; i += 4) { d[i + 3] = d[i]; d[i] = d[i + 1] = d[i + 2] = 255; } mctx.putImageData(id, 0, 0);
  }
  gl.uniform1f(U(g.p3, 'u_mode'), 0); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 6);
  gl.disableVertexAttribArray(a2); gl.disableVertexAttribArray(a3);
  gl.activeTexture(gl.TEXTURE0);
  return g.c;
}
const imgIds = new WeakMap<HTMLImageElement, string>(); let imgN = 0;
function keyOfImage(im: HTMLImageElement) { let k = imgIds.get(im); if (!k) { k = `img#${imgN++}`; imgIds.set(im, k); } return k; }
