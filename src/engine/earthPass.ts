/**
 * One full-screen WebGL2 pass over any ready-made map (flat and tilted, globe, whole world): every pixel knows its place on the
 * Earth and can read real heights there. Used for what is laid on the ground of a map: a sea that runs dry, floods, sun and
 * shadow, pictures of other years. The result is a transparent layer; the ground under it is not touched.
 */
import { poolC } from './maskOps';
import { groundFineness } from './scenes/mapGround';
import type { MapView } from './scenes/mapView';

/** a square piece of the web map (0..1, 0 = date line / north), as numbers or as a picture */
export interface Field { key: string; x: number; y: number; s: number; w: number; h: number; data?: Float32Array; /** numbers per dot, 1 or 2 */ n?: 1 | 2; pic?: HTMLCanvasElement }
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;
/** what every pass starts with. `ll` = longitude, latitude in radians; `mc` = place on the web map 0..1; `mpp` = metres per screen dot */
const HEAD = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uMask,uNear,uWide,uA,uB; uniform vec3 uNearBox,uABox,uBBox; uniform float uDots,uR,uF,uTime,uU; uniform vec2 uRes,uC,uLL,uSB,uP; uniform int uKind; uniform bool hasNear,hasWide,hasA,hasB;
out vec4 o; const float PI=3.14159265359, EARTH=40075016.7; vec2 ll,mc,scr; float mpp;
float h1(vec2 q){ q=fract(q*vec2(.1031,.1030)); q+=dot(q,q.yx+33.33); return fract((q.x+q.y)*q.x*q.y*91.7); }
float vn(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
vec2 inBox(vec2 m, vec3 b){ return vec2(fract(m.x-b.x+.5)-.5+(b.z>.5&&fract(m.x-b.x+.5)<.5?1.:0.),m.y-b.y)/b.z; }
float rim(vec2 t){ vec2 e=min(t,1.-t); return smoothstep(0.,.05,min(e.x,e.y)); }
/* metres above the sea at a place of the web map: the fine piece near the camera, the coarse world around it */
float metres(vec2 m){ float g=0.,a=0.; if(hasNear){ vec2 t=vec2(fract(m.x-uNearBox.x),m.y-uNearBox.y)/uNearBox.z; a=rim(t); if(a>0.) g=textureLod(uNear,t,0.).r; } if(a<1.&&hasWide) g=mix(textureLod(uWide,vec2(fract(m.x),m.y),0.).r,g,a); return g; }
bool place(){ scr=vec2(gl_FragCoord.x,uRes.y*uDots-gl_FragCoord.y)/uDots; vec2 d=scr-uC; bool on=true; float k=1.;
  if(uKind==0){ k=1.+d.y/uF*uP.x/uP.y; if(k<.03) return false; float dep=uF/k, u=d.x*dep/uF, w=d.y*dep/(uF*uP.y); vec2 q=vec2(u*uSB.y-w*uSB.x,u*uSB.x+w*uSB.y); ll.x=uLL.x+q.x/uR; ll.y=2.*atan(exp(log(tan(PI/4.+uLL.y/2.))-q.y/uR))-PI/2.; mpp=EARTH*cos(ll.y)/(2.*PI*uR)/k; }
  else if(uKind==1){ vec2 q=d/uR; float rr=length(q); if(rr>=1.) return false; float z=sqrt(1.-rr*rr),y=-q.y; ll.y=asin(clamp(y*cos(uLL.y)+z*sin(uLL.y),-1.,1.)); ll.x=uLL.x+atan(q.x,z*cos(uLL.y)-y*sin(uLL.y)); mpp=EARTH/(2.*PI*uR)/max(.25,z); }
  else { const float A1=1.340264,A2=-.081106,A3=.000893,A4=.003796,M=.86602540378; float l0=asin(M*sin(uLL.y)),l2=l0*l0,l6=l2*l2*l2,y=l0*(A1+A2*l2+l6*(A3+A4*l2))-d.y/uR,l=y; for(int i=0;i<7;i++){ l2=l*l; l6=l2*l2*l2; l-=(l*(A1+A2*l2+l6*(A3+A4*l2))-y)/(A1+3.*A2*l2+l6*(7.*A3+9.*A4*l2)); }
    l2=l*l; l6=l2*l2*l2; float x=M*d.x/uR*(A1+3.*A2*l2+l6*(7.*A3+9.*A4*l2))/cos(l),sl=sin(l)/M; if(abs(y)>=1.3174||abs(sl)>=1.||abs(x)>=PI) return false; ll=vec2(uLL.x+x,asin(clamp(sl,-1.,1.))); mpp=EARTH/(2.*PI*uR); }
  mc=vec2(ll.x/(2.*PI)+.5,clamp(.5-log(tan(PI/4.+clamp(ll.y,-1.484,1.484)/2.))/(2.*PI),0.,1.)); return on; }
/* slope (metres per metre, east and south) measured over px screen dots */
vec2 slope(float px){ float e=max(mpp*px,1.), m=e/(EARTH*cos(ll.y)); return vec2(metres(mc+vec2(m,0.))-metres(mc-vec2(m,0.)),metres(mc+vec2(0.,m))-metres(mc-vec2(0.,m)))/(2.*e); }
float land(){ return textureLod(uMask,scr/uRes,0.).r; }
`;
interface Prog { p: WebGLProgram; loc: Map<string, WebGLUniformLocation | null> }
class Pass {
  c = document.createElement('canvas'); gl: WebGL2RenderingContext; progs = new Map<string, Prog>(); fields = new Map<string, { t: WebGLTexture; used: number }>(); mask: WebGLTexture; blank: WebGLTexture; n = 0; smooth: boolean;
  constructor() {
    const gl = this.c.getContext('webgl2', { antialias: false, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: true }); if (!gl) throw new Error('Maps need WebGL2, which this browser does not offer.');
    this.gl = gl; this.smooth = !!gl.getExtension('OES_texture_float_linear'); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); this.mask = this.tex(); this.blank = this.tex(); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
  }
  private tex() { const gl = this.gl, t = gl.createTexture()!; gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, t); for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v); return t; }
  private field(f: Field): WebGLTexture {
    let e = this.fields.get(f.key); const gl = this.gl;
    if (!e) { const t = this.tex(); e = { t, used: 0 }; if (f.pic) { gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, f.pic); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
      else { gl.texImage2D(gl.TEXTURE_2D, 0, f.n === 2 ? gl.RG32F : gl.R32F, f.w, f.h, 0, f.n === 2 ? gl.RG : gl.RED, gl.FLOAT, f.data!); if (!this.smooth) { gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST); } }
      this.fields.set(f.key, e); if (this.fields.size > 10) { const old = [...this.fields].sort((a, b) => a[1].used - b[1].used)[0]; if (old[0] !== f.key) { gl.deleteTexture(old[1].t); this.fields.delete(old[0]); } } }
    e.used = ++this.n; return e.t;
  }
  private prog(id: string, body: string): Prog {
    let q = this.progs.get(id); if (q) return q; const gl = this.gl, mk = (t: number, s: string) => { const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(`earth shader "${id}": ${gl.getShaderInfoLog(sh)}`); return sh; };
    const p = gl.createProgram()!; gl.attachShader(p, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(p, mk(gl.FRAGMENT_SHADER, HEAD + body)); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p); if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`earth shader "${id}": ${gl.getProgramInfoLog(p)}`);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); this.progs.set(id, (q = { p, loc: new Map() })); return q;
  }
  draw(id: string, body: string, v: MapView, mask: HTMLCanvasElement | null, t: number, o: PassInput): HTMLCanvasElement {
    const gl = this.gl, dots = groundFineness(), w = Math.round(v.W * dots), h = Math.round(v.H * dots), { p, loc } = this.prog(id, body); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; } gl.viewport(0, 0, w, h); gl.useProgram(p);
    const L = (n: string) => { let l = loc.get(n); if (l === undefined) { l = gl.getUniformLocation(p, n); loc.set(n, l); } return l; }, f = (n: string, x: number) => gl.uniform1f(L(n), x), D = Math.PI / 180;
    const all: [string, string, Field | null | undefined][] = [['uNear', 'hasNear', o.near], ['uWide', 'hasWide', o.wide], ['uA', 'hasA', o.a], ['uB', 'hasB', o.b]], ts = all.map(([, , x]) => (x ? this.field(x) : this.blank));   // made first: a new texture is bound to unit 0, where the mask goes next
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.mask); if (mask) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, mask); else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.uniform1i(L('uMask'), 0);
    all.forEach(([n, has, x], i) => { gl.activeTexture(gl.TEXTURE1 + i); gl.bindTexture(gl.TEXTURE_2D, ts[i]); gl.uniform1i(L(n), i + 1); gl.uniform1i(L(has), x ? 1 : 0); if (x && n !== 'uWide') gl.uniform3f(L(n + 'Box'), x.x, x.y, x.s); });
    gl.uniform1i(L('uKind'), v.kind === 'flat' ? 0 : v.kind === 'globe' ? 1 : 2); gl.uniform2f(L('uRes'), v.W, v.H); f('uDots', h / v.H); gl.uniform2f(L('uC'), v.ox, v.oy); gl.uniform2f(L('uLL'), v.cam.lon * D, v.cam.lat * D); gl.uniform2f(L('uSB'), v.sinB, v.cosB); gl.uniform2f(L('uP'), v.sinP, v.cosP); f('uR', v.R); f('uF', v.f); f('uTime', t); f('uU', Math.min(v.W, v.H) / 1080);
    for (const [n, x] of Object.entries(o.u ?? {})) { if (typeof x === 'number') f(n, x); else if (x.length === 2) gl.uniform2f(L(n), x[0], x[1]); else gl.uniform3f(L(n), x[0], x[1], x[2]); }
    gl.disable(gl.BLEND); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); gl.drawArrays(gl.TRIANGLES, 0, 3); return this.c;
  }
}
export interface PassInput { near?: Field | null; wide?: Field | null; a?: Field | null; b?: Field | null; /** numbers of this pass */ u?: Record<string, number | number[]> }
let pass: Pass | null = null;
/** draws `body` (GLSL with a main() that writes a premultiplied colour) over the ground */
export function earthPass(ctx: CanvasRenderingContext2D, id: string, body: string, v: MapView, mask: HTMLCanvasElement | null, t: number, o: PassInput): void {
  pass ??= new Pass(); const c = pass.draw(id, body, v, mask, t, o); ctx.save(); ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'medium'; ctx.drawImage(c, 0, 0, v.W, v.H); ctx.restore();
}
export const layerOf = (ground: CanvasImageSource, W: number, H: number) => { const c = poolC('earth-ground', W, H); c.drawImage(ground, 0, 0, W, H); return c; };
