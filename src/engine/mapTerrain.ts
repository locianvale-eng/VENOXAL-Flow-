/**
 * Last step of every map ground (ready-made maps and satellite tiles): country colours laid on cleanly, real mountains that
 * stand up when the camera tilts, a thin band of haze at the horizon and a sky above it. One full-screen WebGL2 pass.
 *
 * The flat picture is the ground seen by the tilted camera without heights. For each pixel the view ray is followed until it
 * meets the terrain; the colour then comes from where that ground point lies in the flat picture.
 */
import { poolC } from './maskOps';
import { worldSize } from './mapCamera';
import { mapUrl } from './scenes/places';

/** the tilted camera both map engines share; mx, my = place the camera looks at (Web-Mercator, 0..1) */
export interface GroundCam { W: number; H: number; ox: number; oy: number; f: number; sinP: number; cosP: number; sinB: number; cosB: number; mx: number; my: number; /** width of the whole world in px */ world: number; lat: number; zoom: number }
export interface GroundSky { top: string; horizon: string; haze: string }
export const DAY_SKY: GroundSky = { top: '#3f7fc4', horizon: '#dcebf5', haze: '#cfe0ec' };
const D = Math.PI / 180, HMAX = 8900, DONE = 3072;
export const mercY01 = (lat: number) => 0.5 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85.05, Math.min(85.05, lat)) * D) / 2)) / (2 * Math.PI);

// ---- heights of the whole world (offline, public/maps/heights.webp) ----
let globalPic: HTMLImageElement | null = null, globalData: Uint8Array | null = null, loading: Promise<void> | null = null;
export function prepareHeights(): Promise<void> {
  loading ??= (async () => {
    const im = new Image(); im.src = mapUrl('heights.webp'); await im.decode();
    const c = document.createElement('canvas'); c.width = c.height = DONE; const x = c.getContext('2d', { willReadFrequently: true })!; x.drawImage(im, 0, 0);
    const d = x.getImageData(0, 0, DONE, DONE).data, g = new Uint8Array(DONE * DONE); for (let i = 0; i < g.length; i++) g[i] = d[i * 4]; globalData = g; globalPic = im;
  })().catch((e) => { loading = null; throw new Error(`Mountain heights (public/maps/heights.webp) could not be loaded: ${(e as Error).message}`); });
  return loading;
}
const globalAt = (mx: number, my: number): number => {
  if (!globalData) return 0; const x = (((mx % 1) + 1) % 1) * DONE - 0.5, y = Math.max(0, Math.min(DONE - 1.001, my * DONE - 0.5)), x0 = Math.floor(x), y0 = Math.floor(y), u = x - x0, v = y - y0, g = globalData, X = (i: number) => ((i % DONE) + DONE) % DONE;
  const q = (g[y0 * DONE + X(x0)] * (1 - u) + g[y0 * DONE + X(x0 + 1)] * u) * (1 - v) + (g[(y0 + 1) * DONE + X(x0)] * (1 - u) + g[(y0 + 1) * DONE + X(x0 + 1)] * u) * v; return (q / 255) ** 2 * HMAX;
};

// ---- finer heights near the camera from Terrarium tiles (satellite flights) ----
const N = 5, tiles = new Map<string, HTMLImageElement | null>();
export interface FineHeights { key: string; z: number; x0: number; y0: number; data: Float32Array; size: number }
const cornerOf = (c: Pick<GroundCam, 'mx' | 'my' | 'zoom'>) => { const z = Math.max(5, Math.min(13, Math.floor(c.zoom) - 2)), n = 2 ** z; return { z, x0: Math.floor(c.mx * n) - 2, y0: Math.max(0, Math.min(n - N, Math.floor(c.my * n) - 2)) }; };
const keysAt = (c: Pick<GroundCam, 'mx' | 'my' | 'zoom'>) => { const { z, x0, y0 } = cornerOf(c), n = 2 ** z; return Array.from({ length: N * N }, (_, i) => `terrarium/${z}/${(((x0 + (i % N)) % n) + n) % n}/${y0 + Math.floor(i / N)}`); };
/** height tiles a camera path needs: only where it is tilted and close */
export function planHeights(cams: { lon: number; lat: number; zoom: number; pitch: number }[]): string[] {
  const s = new Set<string>(); for (const c of cams) if (c.pitch > 4 && c.zoom > 7) keysAt({ mx: (c.lon + 180) / 360, my: mercY01(c.lat), zoom: c.zoom }).forEach((k) => s.add(k)); return [...s];
}
export async function loadHeightTiles(keys: string[]): Promise<void> {
  await Promise.all(keys.filter((k) => !tiles.has(k)).map(async (k) => { const im = new Image(); im.src = `/__tiles/${k}.png`; tiles.set(k, await im.decode().then(() => im, () => null)); }));
}
let fine: FineHeights | null = null;
function fineFor(c: GroundCam): FineHeights | null {
  if (c.zoom <= 7) return null; const { z, x0, y0 } = cornerOf(c), key = `${z}/${x0}/${y0}`; if (fine?.key === key) return fine;
  const ks = keysAt(c); if (!ks.some((k) => tiles.get(k))) return null;
  const size = N * 256, cv = document.createElement('canvas'); cv.width = cv.height = size; const x = cv.getContext('2d', { willReadFrequently: true })!; ks.forEach((k, i) => { const im = tiles.get(k); if (im) x.drawImage(im, (i % N) * 256, Math.floor(i / N) * 256); });
  const d = x.getImageData(0, 0, size, size).data, data = new Float32Array(size * size), n = 2 ** z * 256;
  for (let i = 0; i < data.length; i++) data[i] = d[i * 4 + 3] ? Math.max(0, d[i * 4] * 256 + d[i * 4 + 1] + d[i * 4 + 2] / 256 - 32768) : globalAt((x0 * 256 + (i % size) + 0.5) / n, (y0 * 256 + Math.floor(i / size) + 0.5) / n);
  despike(data, size, (40075016.7 * Math.cos(c.lat * D)) / n);
  return (fine = { key, z, x0, y0, data, size });
}
/** single wrong dots of the height tiles (a harbour with towers of 1,500 m) take the middle value of the dots around them */
export function despike(h: Float32Array, size: number, metre: number): void {
  const most = Math.max(300, 2 * metre), wrong: [number, number][] = [];
  for (let y = 2; y < size - 2; y++) for (let x = 2; x < size - 2; x++) {
    const i = y * size + x; if (h[i] < most || h[i] - Math.min(h[i - 2], h[i + 2], h[i - 2 * size], h[i + 2 * size]) < most) continue;
    const near: number[] = []; for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) near.push(h[i + b * size + a]); near.sort((a, b) => a - b); if (h[i] - near[12] > most) wrong.push([i, near[12]]);
  }
  for (const [i, v] of wrong) h[i] = v;
}
/** metres above the sea at a place, from the best heights there are for this camera */
export function heightAt(lon: number, lat: number, c?: GroundCam): number {
  const mx = (lon + 180) / 360, my = mercY01(lat), f = c && fineFor(c);
  if (f) { const n = 2 ** f.z * 256; let x = mx * n - f.x0 * 256 - 0.5; const y = my * n - f.y0 * 256 - 0.5; if (x < 0) x += n; else if (x >= n) x -= n; if (x >= 0 && y >= 0 && x < f.size - 1 && y < f.size - 1) { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, g = f.data, k = j * f.size + i; return (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + f.size] * (1 - u) + g[k + f.size + 1] * u) * v; } }
  return globalAt(mx, my);
}
/**
 * World pixels per metre of height. Close up this is nearly the real size; far away mountains are raised more, otherwise a whole
 * country would look like a flat sheet. `relief` 1 = the default, 0 = flat, 2 = twice as high.
 */
export function heightScale(c: Pick<GroundCam, 'world' | 'lat' | 'sinP' | 'W' | 'H'>, relief = 1): number {
  const mpp = (40075016.7 * Math.cos(c.lat * D)) / c.world, u = Math.min(c.W, c.H) / 1080, tilt = Math.min(1, Math.max(0, (c.sinP - 0.05) / 0.2));
  // a whole continent in the picture: single mountains would stand up like thorns
  const wide = Math.min(1, Math.max(0.08, (Math.log2(c.world / 256 / u) - 3.4) / 1.8));
  const real = 1 / mpp, seen = (92 * u) / 5000; return relief * tilt * wide * Math.max(real * 1.35, Math.min(real * 45, seen));
}
/** metres that count as "flat": the land around the place the camera looks at, so that place stays where it is on the screen */
export function restHeight(c: Pick<GroundCam, 'mx' | 'my' | 'world' | 'H'>): number {
  const r = (0.22 * c.H) / c.world; let s = 0; for (let i = 0; i < 12; i++) { const a = (i * Math.PI) / 6, q = r * (i % 2 ? 1 : 0.45); s += globalAt(c.mx + Math.cos(a) * q, c.my + Math.sin(a) * q); } return s / 12;
}
/** where a ground point `h` px high is on the screen; dx, dy = world px from the camera's place */
export function liftPoint(c: Pick<GroundCam, 'ox' | 'oy' | 'f' | 'sinP' | 'cosP' | 'sinB' | 'cosB'>, dx: number, dy: number, h: number): [number, number, number] {
  const u = dx * c.cosB + dy * c.sinB, w = -dx * c.sinB + dy * c.cosB, z = c.f - w * c.sinP - h * c.cosP, q = Math.max(0.05 * c.f, z); return [c.ox + (c.f * u) / q, c.oy + (c.f * (w * c.cosP - h * c.sinP)) / q, z];
}

/** GLSL: height above the resting level (metres) at a ground point; q = right and towards the viewer, in world pixels */
export const GROUND_GLSL = `float metres(vec2 q){ vec2 m=uM+vec2(q.x*uB.y-q.y*uB.x,q.x*uB.x+q.y*uB.y)/uWorld; float g=0.,a=0.;
  if(hasFine){ vec2 t=vec2(fract(m.x-uFineBox.x),m.y-uFineBox.y)/uFineBox.z; vec2 e=min(t,1.-t); a=smoothstep(0.,.08,min(e.x,e.y)); if(a>0.) g=textureLod(uFine,t,0.).r; }
  if(a<1.){ float w=textureLod(uGlobal,m,0.).r; g=mix(w*w*${HMAX}.,g,a); } return g-uH0; }`;

const VS = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;
/** size of a cell of the first pass in pixels */
const CELL = 6;
const FS = `#version 300 es
#define CELL ${CELL}
precision highp float; uniform sampler2D uFlat,uPaint,uGlobal,uFine; uniform vec2 uRes,uC,uP,uB,uM; uniform vec3 uFineBox; uniform float uDots,uF,uWorld,uK,uHm,uH0,uHaze,uShade; uniform bool hasFine,hasPaint,onlyPaint; uniform vec3 cTop,cHor,cHaze; out vec4 o;
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
${GROUND_GLSL}
uniform sampler2D uStart; uniform float uCell; uniform float uSteps; /* uCell > 0: first a small picture is drawn that says after how many steps the ray of each cell meets the ground */
void main(){ vec2 s=vec2(gl_FragCoord.x,uRes.y*uDots-gl_FragCoord.y)/uDots; if(uCell>0.) s=vec2(gl_FragCoord.x*uCell,uRes.y-gl_FragCoord.y*uCell); vec2 d=s-uC; float k=1.+d.y/uF*uP.x/uP.y; bool sky=k<.012; vec2 sp=s; float light=1., far=sky?1.:clamp(1./k,1.,90.);
  if(uK>0.){ // follow the view ray: h(z) falls or rises along it, ground point (u,w) at depth z
    float a=uP.y+d.y/uF*uP.x, hm=max(1.,uHm-uH0)*uK, z0=max(uF*.02,(uF*uP.y-hm)/max(a,1e-4)), z1=sky?uF*80.:min(uF*120.,(uF*uP.y+uH0*uK)/a); if(a<=0.) z0=uF*uP.y>hm?uF*81.:uF*.05; bool thin=uSteps>40.; if(thin){ z0=max(z0,uF*.1); z1=min(z1,uF*40.); if(a<0.) z1=min(z1,max(z0*1.01,(hm-uF*uP.y)/-a)); }
    if(z0<z1){ float r=pow(z1/z0,1./uSteps), z=z0, pz=z0; bool hit=false; vec2 q; int from=0;
      if(uCell==0.){ ivec2 c=ivec2(gl_FragCoord.xy/uDots)/CELL, top=textureSize(uStart,0)-1; float m=1.; for(int y=-1;y<=1;y++) for(int x=-1;x<=1;x++) m=min(m,texelFetch(uStart,clamp(c+ivec2(x,y),ivec2(0),top),0).r); from=max(0,int(m*255.+.5)-int(uSteps)/20); if(from>0){ pz=z0*pow(r,float(from-1)); z=pz*r; } }
      int S=int(uSteps), n=S+1; float c0=1e9,c1=1e9; for(int i=from;i<=S;i++){ q=vec2(d.x*z/uF,d.y*z/uF*uP.y+(uF-z)*uP.x); float over=uF*uP.y-z*a-metres(q)*uK; if(over<=0.){ hit=true; n=i; break; }
        if(thin){ /* a sharp ridge between two looks: came closer, then further away again */ if(c1<=c0&&c1<over&&c1<1.5*(c0+over-2.*c1)){ float lo=pz/r,hi=z; for(int j=0;j<6;j++){ float u=mix(lo,hi,.38),w=mix(lo,hi,.62); vec2 A=vec2(d.x*u/uF,d.y*u/uF*uP.y+(uF-u)*uP.x),B=vec2(d.x*w/uF,d.y*w/uF*uP.y+(uF-w)*uP.x); float cu=uF*uP.y-u*a-metres(A)*uK,cw=uF*uP.y-w*a-metres(B)*uK; if(min(cu,cw)<=0.){ hit=true; if(cu<=0.) hi=u; else { lo=u; hi=w; } break; } if(cu<cw) hi=w; else lo=u; } if(hit){ n=i-1; pz=lo; z=hi; break; } } c0=c1; c1=over; }
        pz=z; z*=r; }
      if(uCell>0.){ o=vec4(vec3(float(n)/255.),1.); return; }
      if(hit||!sky){ float lo=pz,hi=min(z,z1); if(hit) for(int i=0;i<6;i++){ float m=(lo+hi)*.5; q=vec2(d.x*m/uF,d.y*m/uF*uP.y+(uF-m)*uP.x); if(uF*uP.y-m*a<=metres(q)*uK) hi=m; else lo=m; } z=hi;
        q=vec2(d.x*z/uF,d.y*z/uF*uP.y+(uF-z)*uP.x); float gz=max(uF*.05,uF-q.y*uP.x); sp=uC+uF*vec2(q.x,q.y*uP.y)/gz; far=clamp(gz/uF,.2,90.); sky=false;
        float e=max(3.,z/uF*3.); vec2 g=vec2(metres(q+vec2(e,0.))-metres(q-vec2(e,0.)),metres(q+vec2(0.,e))-metres(q-vec2(0.,e)))*uK/(2.*e); light=clamp(1.+uShade*dot(g,vec2(.75,.55)),.5,1.5); } } }
  if(uCell>0.){ o=vec4(0.,0.,0.,1.); return; }
  float up=clamp((uC.y-uF*uP.y/max(uP.x,.001)-s.y)/(uRes.y*.55),0.,1.); vec3 skyC=mix(cHor,cTop,pow(up,.62));
  if(onlyPaint){ sky=false; sp=s; light=1.; }
  if(sky){ o=vec4(skyC,1.); return; }
  vec2 uv=sp/uRes; uv=abs(uv); uv=clamp(uv-2.*max(vec2(0.),uv-.999),vec2(.0005),vec2(.9995)); /* just outside the picture: mirrored */ vec3 c=textureLod(uFlat,uv,0.).rgb;
  if(hasPaint){ vec4 pt=textureLod(uPaint,uv,0.); if(pt.a>0.){ vec3 pc=pt.rgb/pt.a; float L=lum(c),B=max(.1,lum(textureLod(uFlat,uv,5.).rgb)); vec3 lit=pc*clamp(1.+.62*(L-B)/B,.55,1.45); lit=mix(lit,pc*(.45+1.1*L),.3); c=mix(c,lit,pt.a); } }
  c*=light; float hz=(1.-exp(-max(0.,far-2.)*.24))*uHaze; if(uSteps>40.) hz=max(hz,smoothstep(0.,.03,-sp.y/uRes.y)); /* low land seen past the top edge of the picture: haze, not its mirror image */ o=vec4(mix(c,mix(cHaze,cHor,smoothstep(5.,18.,far)),hz),1.); }`;

class Post {
  c = document.createElement('canvas'); gl: WebGL2RenderingContext; prog: WebGLProgram; loc = new Map<string, WebGLUniformLocation | null>(); tex: Record<string, WebGLTexture> = {}; fineKey = ''; hasGlobal = false; float: boolean; fb: WebGLFramebuffer | null = null; cells = '';
  constructor() {
    const gl = this.c.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!gl) throw new Error('Maps need WebGL2, which this browser does not offer.');
    this.gl = gl; this.float = !!gl.getExtension('OES_texture_float_linear'); const sh = (t: number, s: string) => { const q = gl.createShader(t)!; gl.shaderSource(q, s); gl.compileShader(q); if (!gl.getShaderParameter(q, gl.COMPILE_STATUS)) throw new Error('terrain shader: ' + gl.getShaderInfoLog(q)); return q; };
    this.prog = gl.createProgram()!; gl.attachShader(this.prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(this.prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(this.prog); gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const l = gl.getAttribLocation(this.prog, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    ['flat', 'paint', 'global', 'fine'].forEach((n, i) => { const t = (this.tex[n] = gl.createTexture()!); gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, n === 'global' ? gl.REPEAT : gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, n === 'flat' ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); gl.uniform1i(gl.getUniformLocation(this.prog, 'u' + n[0].toUpperCase() + n.slice(1)), i); });
  }
  u(n: string) { let l = this.loc.get(n); if (l === undefined) { l = this.gl.getUniformLocation(this.prog, n); this.loc.set(n, l); } return l; }
  draw(flat: HTMLCanvasElement, c: GroundCam, o: PostOptions): HTMLCanvasElement {
    const gl = this.gl, dots = o.dots ?? 1, w0 = Math.round(c.W * dots), h0 = Math.round(c.H * dots); if (this.c.width !== w0 || this.c.height !== h0) { this.c.width = w0; this.c.height = h0; } gl.viewport(0, 0, w0, h0);
    gl.activeTexture(gl.TEXTURE0); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, flat); gl.generateMipmap(gl.TEXTURE_2D);
    if (o.paint) { gl.activeTexture(gl.TEXTURE1); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, o.paint); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); }
    if (globalPic && !this.hasGlobal) { gl.activeTexture(gl.TEXTURE2); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, globalPic); this.hasGlobal = true; }
    const k = globalPic ? heightScale(c, o.relief) : 0, fi = k > 0 ? fineFor(c) : null;
    if (fi && fi.key !== this.fineKey) { gl.activeTexture(gl.TEXTURE3); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1); gl.texImage2D(gl.TEXTURE_2D, 0, this.float ? gl.R32F : gl.R16F, fi.size, fi.size, 0, gl.RED, gl.FLOAT, fi.data); gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4); this.fineKey = fi.key; }
    const f = (n: string, x: number) => gl.uniform1f(this.u(n), x), v = (n: string, x: number, y: number) => gl.uniform2f(this.u(n), x, y), col = (n: string, h: string) => { const q = parseInt(h.slice(1), 16); gl.uniform3f(this.u(n), (q >> 16) / 255, ((q >> 8) & 255) / 255, (q & 255) / 255); };
    v('uRes', c.W, c.H); f('uDots', h0 / c.H); v('uC', c.ox, c.oy); v('uP', c.sinP, c.cosP); v('uB', c.sinB, c.cosB); v('uM', c.mx, c.my); f('uF', c.f); f('uWorld', c.world); f('uK', k); f('uHaze', o.haze ?? 1); f('uShade', k > 0 ? o.shade ?? 0.55 : 0); f('uSteps', o.steps ?? 40);
    let hm = HMAX; if (fi && k > 0) { hm = 60; for (let i = 0; i < fi.data.length; i += 7) if (fi.data[i] > hm) hm = fi.data[i]; hm = Math.min(HMAX, hm * 1.15 + 50); if (c.sinP > 0.8) hm = Math.max(hm, 5200); } f('uHm', hm); f('uH0', k > 0 ? restHeight(c) : 0);
    if (fi) { const n = 2 ** fi.z; gl.uniform3f(this.u('uFineBox'), (((fi.x0 / n) % 1) + 1) % 1, fi.y0 / n, N / n); } gl.uniform1i(this.u('hasFine'), fi ? 1 : 0); gl.uniform1i(this.u('hasPaint'), o.paint ? 1 : 0); gl.uniform1i(this.u('onlyPaint'), o.flatOnly ? 1 : 0);
    // software graphics spend nearly all their time on following the view rays: a small first pass finds where each ray may start
    if (k > 0) { const w = Math.ceil(c.W / CELL), h = Math.ceil(c.H / CELL); if (!this.fb) this.fb = gl.createFramebuffer()!; gl.activeTexture(gl.TEXTURE4); if (this.cells !== `${w}x${h}`) { gl.deleteTexture(this.tex.start ?? null); const t = (this.tex.start = gl.createTexture()!); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); this.cells = `${w}x${h}`; }
      gl.bindTexture(gl.TEXTURE_2D, null); gl.uniform1i(this.u('uStart'), 4); gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex.start, 0); gl.viewport(0, 0, w, h); f('uCell', CELL); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, w0, h0); gl.bindTexture(gl.TEXTURE_2D, this.tex.start); } f('uCell', 0);
    const s = o.sky ?? DAY_SKY; col('cTop', s.top); col('cHor', s.horizon); col('cHaze', s.haze); gl.drawArrays(gl.TRIANGLES, 0, 3); if (dots === 1) return this.c;
    const x = poolC('terrain-full', c.W, c.H); x.imageSmoothingQuality = 'medium'; x.drawImage(this.c, 0, 0, c.W, c.H); return x.canvas;
  }
}
/** the same heights for another WebGL context: world on texture unit 2, fine tiles on unit 3. Returns the box of the fine ones */
export function bindHeights(gl: WebGL2RenderingContext, mem: Record<string, any>, c: GroundCam, on: boolean): [number, number, number] | null {
  const make = (n: number, wrap: number) => { const t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); return t; };
  if (!mem.world) { mem.world = make(2, gl.REPEAT); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1)); } if (!mem.fine) { mem.fine = make(3, gl.CLAMP_TO_EDGE); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array(1)); }
  if (!on) return null; if (globalPic && !mem.has) { gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, mem.world); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, globalPic); mem.has = true; }
  const fi = fineFor(c); if (!fi) return null; if (mem.key !== fi.key) { gl.activeTexture(gl.TEXTURE3); gl.bindTexture(gl.TEXTURE_2D, mem.fine); gl.texImage2D(gl.TEXTURE_2D, 0, gl.getExtension('OES_texture_float_linear') ? gl.R32F : gl.R16F, fi.size, fi.size, 0, gl.RED, gl.FLOAT, fi.data); mem.key = fi.key; }
  const n = 2 ** fi.z; return [(((fi.x0 / n) % 1) + 1) % 1, fi.y0 / n, N / n];
}
export interface PostOptions { /** country colours, transparent elsewhere */ paint?: HTMLCanvasElement | null; relief?: number; /** 0..1, 1 = default band near the horizon */ haze?: number; /** only mix in the colours */ flatOnly?: boolean; /** how strongly slopes are lit and shaded (default 0.55) */ shade?: number; /** pieces a view ray is followed in (default 40, at most 250): more = no steps on the edge of steep mountains */ steps?: number; /** dots per side this pass is drawn with (1 = every dot); the result has full size */ dots?: number; sky?: GroundSky }
let post: Post | null = null;
export function finishGround(flat: HTMLCanvasElement, c: GroundCam, o: PostOptions = {}): HTMLCanvasElement { post ??= new Post(); return post.draw(flat, c, o); }
export const groundCam = (v: { W: number; H: number; f: number; sinP: number; cosP: number; sinB: number; cosB: number; cam: { lon: number; lat: number; zoom: number }; ox?: number; oy?: number }, zoom0: number): GroundCam => ({ W: v.W, H: v.H, ox: v.ox ?? v.W / 2, oy: v.oy ?? v.H / 2, f: v.f, sinP: v.sinP, cosP: v.cosP, sinB: v.sinB, cosB: v.cosB, mx: (v.cam.lon + 180) / 360, my: mercY01(v.cam.lat), world: worldSize(v.cam.zoom), lat: v.cam.lat, zoom: zoom0 });
