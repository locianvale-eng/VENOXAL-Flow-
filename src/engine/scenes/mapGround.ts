/**
 * The ground of the ready-made maps, drawn by the graphics card (WebGL2): satellite / natural / flat colours shaded with
 * real mountains, sharp vector coasts, sea depth, city lights, globe light and atmosphere. One full-screen pass per frame.
 */
import type { MapView } from './mapView';
import { poolC } from '../maskOps';
import { rgb } from './kit';
import { mapUrl } from './places';

export interface GroundStyle {
  photo?: 'satellite' | 'terrain' | 'night'; land: string; landShade: string; sea: string; seaShallow: string; coast: string;
  /** strength of: mountains, light along the coast (sea side), sea-floor picture, city lights, colour of the photo */
  relief: number; coastGlow: number; seaFloor: number; lights: number; sat: number; bright: number;
  paper: number; sky: string; sky2: string; air: string; vignette: number; grid: number;
}
const VS = `#version 300 es
in vec2 p; void main(){ gl_Position=vec4(p,0.,1.); }`;
const FS = `#version 300 es
precision highp float; precision highp sampler2D;
uniform sampler2D uPhoto,uOcean,uRelief,uHi,uMask,uPaint,uLights,uNear,uWide;
uniform vec4 uHiBox; uniform float uFine; uniform vec2 uRes,uC,uLL,uSB,uP; uniform float uR,uF; uniform int uKind;
uniform vec3 cLand,cShade,cSea,cShallow,cCoast,cSky,cSky2,cAir;
uniform float kPhoto,kRelief,kCoast,kFloor,kLights,kSat,kBright,kPaper,kVig,kGrid,kDim,kSouth,kHaze,kStars,kHi,kPaint;
out vec4 o; const float PI=3.14159265359;
float h1(vec2 q){ q=fract(q*vec2(.1031,.1030)); q+=dot(q,q.yx+33.33); return fract((q.x+q.y)*q.x*q.y*91.7); }
float vn(vec2 q){ vec2 i=floor(q),f=fract(q); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
// a picture shown larger than life needs no smaller copies: one read instead of two (same result as textureGrad)
vec4 tx(sampler2D m, vec2 uv, vec2 gx, vec2 gy){ vec2 z=vec2(textureSize(m,0)); gx*=z; gy*=z; return max(dot(gx,gx),dot(gy,gy))<=1.?textureLod(m,uv,0.):textureGrad(m,uv,gx/z,gy/z); }
float lum(vec3 c){ return dot(c,vec3(.299,.587,.114)); }
void main(){
  vec2 s=vec2(gl_FragCoord.x,uRes.y*uFine-gl_FragCoord.y)/uFine, d=s-uC; float u1=min(uRes.x,uRes.y)/1080.;
  float lon=0.,lat=0.,edge=1.,z=1.,rr=0.; bool on=true;
  if(uKind==0){ float k=max(.03,1.+d.y/uF*uP.x/uP.y), dep=uF/k, u=d.x*dep/uF, w=d.y*dep/(uF*uP.y); vec2 q=vec2(u*uSB.y-w*uSB.x,u*uSB.x+w*uSB.y);
    lon=uLL.x+q.x/uR; float m=log(tan(PI/4.+uLL.y/2.))-q.y/uR; lat=2.*atan(exp(m))-PI/2.; }
  else if(uKind==1){ vec2 q=d/uR; rr=length(q); edge=clamp((1.-rr)*uR+.5,0.,1.); on=rr<1.; z=sqrt(max(0.,1.-rr*rr)); float y=-q.y;
    lat=asin(clamp(y*cos(uLL.y)+z*sin(uLL.y),-1.,1.)); lon=uLL.x+atan(q.x,z*cos(uLL.y)-y*sin(uLL.y)); }
  else { const float A1=1.340264,A2=-.081106,A3=.000893,A4=.003796,M=.86602540378; float t0=uLL.y; float l0=asin(M*sin(t0)),l2=l0*l0,l6=l2*l2*l2; float y0=l0*(A1+A2*l2+l6*(A3+A4*l2));
    float y=y0-d.y/uR,l=y; for(int i=0;i<7;i++){ l2=l*l; l6=l2*l2*l2; l-=(l*(A1+A2*l2+l6*(A3+A4*l2))-y)/(A1+3.*A2*l2+l6*(7.*A3+9.*A4*l2)); }
    l2=l*l; l6=l2*l2*l2; float x=M*d.x/uR*(A1+3.*A2*l2+l6*(7.*A3+9.*A4*l2))/cos(l); float sl=sin(l)/M; on=abs(y)<1.3174&&abs(sl)<1.&&abs(x)<PI; edge=on?1.:0.; lat=asin(clamp(sl,-1.,1.)); lon=uLL.x+x; }
  vec2 bgq=(s/uRes-.5)*vec2(uRes.x/uRes.y,1.); vec3 sky=mix(cSky2,cSky,smoothstep(0.,.95,length(bgq)*1.05));
  if(kStars>0.){ vec2 g=s/(uRes.y/70.)+uLL*6.; vec2 c=floor(g); float n=h1(c); vec2 fp=fract(g)-vec2(.2+.6*h1(c+7.),.2+.6*h1(c+13.)); float r=n>.8?exp(-dot(fp,fp)*mix(700.,160.,h1(c+3.))):0.; sky+=kStars*r*mix(.3,1.,h1(c+5.)); }
  if(!on){ float g=0.; if(uKind==1){ float a=(rr-1.); g=exp(-a*9.)*.75+exp(-a*42.)*.55; } o=vec4(sky+cAir*g,1.); }
  vec2 uv=vec2(lon/(2.*PI)+.5,.5-lat/PI); vec2 gx=dFdx(uv),gy=dFdy(uv); gx.x-=floor(gx.x+.5); gy.x-=floor(gy.x+.5); gx*=uFine; gy*=uFine; if(uKind==1){ float cap=.02; gx=clamp(gx,-cap,cap); gy=clamp(gy,-cap,cap); }
  if(!on) return;
  // Texture reads are what costs time without a graphics card, so each pixel reads only what it shows: land skips the sea floor,
  // sea skips photo and mountains, and the detailed mountains replace the coarse ones wherever they fully cover.
  vec2 sp=s/uRes; vec4 mk=uFine<1.?textureLod(uMask,sp,0.):texelFetch(uMask,ivec2(s),0); float land=mk.r;
  float near=textureLod(uNear,sp,0.).r; vec3 L=vec3(0.),S=vec3(0.);
  if(land>0.){
    float k=0.,hv=0.; vec2 hq=(vec2(fract(uv.x-uHiBox.x),uv.y)-vec2(0.,uHiBox.y))/uHiBox.zw;
    if(kHi>0.&&all(greaterThan(hq,vec2(.001)))&&all(lessThan(hq,vec2(.999)))){ vec2 e=min(hq,1.-hq); k=smoothstep(0.,.03,min(e.x,e.y))*kHi; hv=tx(uHi,hq,gx/uHiBox.zw,gy/uHiBox.zw).r; }
    float hi=k<1.?mix(tx(uRelief,uv,gx,gy).r,hv,k):hv;
    float base=.812, sh=(hi-base); float shade=1.+kRelief*sh*(sh<0.?2.1:3.4);
    L=mix(cLand,cShade,clamp(-sh*kRelief*2.6,0.,1.)); L*=mix(1.,shade,.75);
    if(kPhoto>0.){ vec3 ph=tx(uPhoto,uv,gx,gy).rgb; float bl=textureLod(uRelief,uv,3.).r;
      float cape=uKind==1?smoothstep(1500.,6000.,uR/u1)*smoothstep(1.32,1.42,abs(lat)):0.; if(cape>0.){ ph=mix(ph,textureLod(uPhoto,uv,3.).rgb,cape); hi=mix(hi,bl+(textureLod(uRelief,uv,1.).r-bl)*.3,cape); }   // close to the poles these pictures are coarse and spotty: soft shades until the sharp ones take over
      ph*=max(.4,1.+kRelief*(hi-bl)*2.2); ph=max(vec3(0.),mix(vec3(lum(ph)),ph,kSat)*kBright);
      float pk=max(max(ph.r,ph.g),ph.b); float ice=smoothstep(.72,1.05,lum(ph))*smoothstep(.75,.92,min(min(ph.r,ph.g),ph.b)/max(pk,1e-3));   // snow and desert stay below white, ice shows its slopes
      ph*=(pk>.5?.5+.43*tanh((pk-.5)/.47):pk)/max(pk,1e-3); ph*=mix(1.,.9+clamp((hi-bl)*5.,-.3,.16),ice); ph=mix(ph,ph*vec3(.93,.985,1.05),ice); L=mix(L,ph,kPhoto); }
    if(kPaint>0.){ vec4 pt=uFine<1.?textureLod(uPaint,sp,0.):texelFetch(uPaint,ivec2(s),0); if(pt.a>0.){ vec3 pc=pt.rgb/pt.a; vec3 lit=pc*mix(1.,shade,.6); if(kPhoto>0.) lit=mix(lit,pc*(.45+1.1*lum(L)),.35); L=mix(L,lit,pt.a); } }
  }
  if(land<1.){
    float wide=textureLod(uWide,sp,0.).r; vec3 floorC=tx(uOcean,uv,gx,gy).rgb; float dep=clamp((lum(floorC)-.05)/.30,0.,1.);
    S=mix(cSea,cShallow,mix(.0,dep,kFloor)); S=mix(S,cShallow,wide*.55); S+=cCoast*(near*.55+wide*.25)*kCoast;
  }
  vec3 c=mix(S,L,land); c*=1.-.22*(1.-kPhoto*.4)*smoothstep(.0,.5,land)*smoothstep(.75,.35,near)*min(1.,kRelief);
  if(uKind==0){ float far=max(kSouth*(1.-smoothstep(-1.24,-1.08,lat)),max(1.-smoothstep(-1.488,-1.475,lat),smoothstep(1.475,1.488,lat))); if(far>0.) c=mix(c,mix(cSea,S,.12*step(land,.5)),far*(kPaint>0.?1.-texelFetch(uPaint,ivec2(s),0).a:1.)); }   // the flat map stretches Antarctica without end: there is sea, unless the scene is down there; and nothing is drawn below the edge of the map
  if(kLights>0.){ vec3 nl=tx(uLights,uv,gx,gy).rgb; float li=smoothstep(.02,.42,nl.r-nl.b*.25); vec3 warm=mix(vec3(1.,.58,.18),vec3(1.,.92,.72),li); c+=warm*li*kLights*mix(.3,1.,land)*(uKind==0?1.-smoothstep(6000.,11500.,uR/u1):1.);   /* one dot of this picture is 10 km: closer it would be yellow blocks */ }
  if(kGrid>0.){ vec2 g=vec2(lon,lat)*180./PI/15.; vec2 a=abs(fract(g+.5)-.5)/max(vec2(length(vec2(dFdx(g.y),dFdy(g.y)))),vec2(1e-5)); float gl=1.-clamp(min(a.x*cos(lat),a.y)-.2,0.,1.); c=mix(c,mix(cShade,cCoast,.5),gl*kGrid); }
  if(kDim>0.){ float out_=1.-mk.g; vec3 dk=mix(vec3(lum(c)),c,.45)*.42; c=mix(c,dk,kDim*out_); }
  if(uKind==1){ vec3 n=vec3(d.x/uR,-d.y/uR,z); float li=clamp(dot(n,normalize(vec3(-.45,.5,.78))),0.,1.); c*=mix(kLights>0.?.75:.34,1.12,smoothstep(-.05,.85,li)); float fr=pow(1.-z,2.6); c=mix(c,cAir,fr*.62); c+=cAir*pow(1.-z,7.)*.35; c=mix(sky+cAir*1.1,c,edge); }
  if(kHaze>0.){ float hz=smoothstep(.42,0.,sp.y)*kHaze; c=mix(c,mix(cSky2,cAir,.5),hz*.75); }
  if(kPaper>0.){ float g=vn(s/u1*.0071)*.55+vn(mat2(.8,.6,-.6,.8)*s/u1*.031)*.33+vn(s/u1*.31+vec2(3.7,9.1))*.18; c*=1.+kPaper*(g-.5)*.3; c=mix(c,c*vec3(1.02,.96,.82),kPaper*.5); }
  vec2 vq=sp-.5; c*=1.-kVig*smoothstep(.25,.95,length(vq*vec2(1.,.92))*1.35);
  c+=(h1(s+.5)-.5)/255.*1.6; o=vec4(c,1.);
}`;

type Tex = WebGLTexture;
const pics = new Map<string, Promise<ImageBitmap | HTMLImageElement>>();
function pic(rel: string): Promise<HTMLImageElement> {
  let p = pics.get(rel) as Promise<HTMLImageElement> | undefined;
  if (!p) { const im = new Image(); im.src = mapUrl(rel); p = im.decode().then(() => im, () => { pics.delete(rel); throw new Error(`Map picture ${rel} is missing. It belongs in public/maps/.`); }); pics.set(rel, p); }
  return p;
}
/** mountains in high detail for one part of the world */
export interface HiRelief { key: string; canvas: HTMLCanvasElement; box: [number, number, number, number] /* uv x, y, w, h */ }
const TW = 45, MAXPX = 6144;
const hiCache = new Map<string, Promise<HiRelief>>();
/** `box` = [west, south, east, north] degrees; west may be < -180 */
export function loadHiRelief(box: [number, number, number, number]): Promise<HiRelief | null> {
  const c0 = Math.floor((box[0] + 180) / TW), c1 = Math.min(c0 + 7, Math.floor((box[2] + 180 - 1e-6) / TW)), r0 = Math.max(0, Math.floor((90 - box[3]) / TW)), r1 = Math.min(3, Math.floor((90 - box[1] - 1e-6) / TW));
  const nx = c1 - c0 + 1, ny = r1 - r0 + 1; if (nx < 1 || ny < 1) return Promise.resolve(null);
  const s = Math.min(2700, Math.floor(MAXPX / Math.max(nx, ny))); if (s < 700) return Promise.resolve(null); // the whole-world picture is as sharp
  const key = `${c0},${r0},${nx},${ny}`; let p = hiCache.get(key);
  if (!p) {
    p = (async () => {
      const canvas = document.createElement('canvas'); canvas.width = nx * s; canvas.height = ny * s; const x = canvas.getContext('2d')!; x.imageSmoothingQuality = 'high';
      await Promise.all(Array.from({ length: nx * ny }, async (_, i) => { const c = i % nx, r = Math.floor(i / nx); x.drawImage(await pic(`relief/${(((c0 + c) % 8) + 8) % 8}_${r0 + r}.webp`), c * s, r * s, s, s); }));
      return { key, canvas, box: [((((c0 * TW) / 360) % 1) + 1) % 1, (r0 * TW) / 180, (nx * TW) / 360, (ny * TW) / 180] } as HiRelief;
    })();
    p.catch(() => hiCache.delete(key));
    if (hiCache.size >= 3) hiCache.delete(hiCache.keys().next().value!);
    hiCache.set(key, p);
  }
  return p;
}
const loaded: Record<string, HTMLImageElement> = {};
/** a picture of the whole Earth, longitude and latitude evenly spread */
export const worldPicture = async (n: string) => (loaded[n] ??= await pic(`${n}.webp`));
export async function prepareGround(st: GroundStyle): Promise<void> {
  const need = ['relief-low', 'ocean', ...(st.photo && st.photo !== 'night' ? [st.photo] : []), ...(st.lights ? ['night'] : [])];
  await Promise.all(need.map(async (n) => { loaded[n] = await pic(`${n}.webp`); }));
}

/** the land mask softly blurred over `r` px (at 1080), at an eighth of the size: light along the coast */
function soft(name: string, mask: HTMLCanvasElement, r: number): HTMLCanvasElement {
  const w = Math.max(8, Math.round(mask.width / 8)), h = Math.max(8, Math.round(mask.height / 8)), u = Math.min(mask.width, mask.height) / 1080, c = poolC('sm-' + name, w, h);
  c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.imageSmoothingQuality = 'medium'; c.filter = `blur(${((r * u) / 8).toFixed(2)}px)`; c.drawImage(mask, 0, 0, w, h); c.filter = 'none'; return c.canvas;
}

class Ground {
  c = document.createElement('canvas'); gl: WebGL2RenderingContext; prog: WebGLProgram; u = new Map<string, WebGLUniformLocation | null>(); tex = new Map<string, Tex>(); hiKey = ''; blank: Tex; screen: Record<string, { t: Tex; w: number; h: number }> = {};
  constructor() {
    const gl = this.c.getContext('webgl2', { antialias: false, alpha: false, preserveDrawingBuffer: true }); if (!gl) throw new Error('Ready-made maps need WebGL2, which this browser does not offer.');
    this.gl = gl; const mk = (t: number, s: string) => { const sh = gl.createShader(t)!; gl.shaderSource(sh, s); gl.compileShader(sh); if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error('map shader: ' + gl.getShaderInfoLog(sh)); return sh; };
    this.prog = gl.createProgram()!; gl.attachShader(this.prog, mk(gl.VERTEX_SHADER, VS)); gl.attachShader(this.prog, mk(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(this.prog); if (!gl.getProgramParameter(this.prog, gl.LINK_STATUS)) throw new Error('map shader: ' + gl.getProgramInfoLog(this.prog)); gl.useProgram(this.prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const l = gl.getAttribLocation(this.prog, 'p'); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, 2, gl.FLOAT, false, 0, 0);
    this.blank = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, this.blank); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4)); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }
  private params(wrapX: number, mip = true) { const gl = this.gl; gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrapX); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR); }
  world(name: string, grey: boolean): Tex {
    let t = this.tex.get(name); if (t) return t; const gl = this.gl, im = loaded[name]; if (!im) return this.blank;
    t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, grey ? gl.R8 : gl.RGB8, grey ? gl.RED : gl.RGB, gl.UNSIGNED_BYTE, im); gl.generateMipmap(gl.TEXTURE_2D); this.params(gl.REPEAT); this.tex.set(name, t); return t;
  }
  hi(h: HiRelief | null): Tex {
    if (!h) return this.blank; const gl = this.gl; let t = this.tex.get('hi'); if (t && this.hiKey === h.key) return t; if (t) gl.deleteTexture(t);
    t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, gl.RED, gl.UNSIGNED_BYTE, h.canvas); gl.generateMipmap(gl.TEXTURE_2D); this.params(gl.CLAMP_TO_EDGE); this.tex.set('hi', t); this.hiKey = h.key; return t;
  }
  screenTex(name: string, c: HTMLCanvasElement, mip: boolean): Tex {
    const gl = this.gl; let s = this.screen[name]; if (!s) s = this.screen[name] = { t: gl.createTexture()!, w: 0, h: 0 }; gl.bindTexture(gl.TEXTURE_2D, s.t); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, c); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); if (mip) gl.generateMipmap(gl.TEXTURE_2D); this.params(gl.CLAMP_TO_EDGE, mip); return s.t;
  }
  draw(v: MapView, st: GroundStyle, mask: HTMLCanvasElement, paint: HTMLCanvasElement | null, hi: HiRelief | null, o: { dim: number; stars: number; /** 1: Antarctica is left out (flat map, camera not down there) */ south?: number; /** 0: no light along the coast (the satellite picture has the real one) */ coast?: number }): HTMLCanvasElement {
    const gl = this.gl; const w = Math.round(v.W * fine), h = Math.round(v.H * fine); if (this.c.width !== w || this.c.height !== h) { this.c.width = w; this.c.height = h; } gl.viewport(0, 0, w, h);
    const loc = (n: string) => { let l = this.u.get(n); if (l === undefined) { l = gl.getUniformLocation(this.prog, n); this.u.set(n, l); } return l; };
    const T: [string, Tex][] = [['uPhoto', st.photo && st.photo !== 'night' ? this.world(st.photo, false) : this.blank], ['uOcean', this.world('ocean', false)], ['uRelief', this.world('relief-low', true)], ['uHi', this.hi(hi)], ['uMask', this.screenTex('mask', mask, false)], ['uNear', this.screenTex('near', soft('near', mask, 10), false)], ['uWide', this.screenTex('wide', soft('wide', mask, 38), false)], ['uPaint', paint ? this.screenTex('paint', paint, false) : this.blank], ['uLights', st.lights ? this.world('night', false) : this.blank]];
    T.forEach(([n, t], i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); gl.uniform1i(loc(n), i); });
    const D = Math.PI / 180, f = (n: string, x: number) => gl.uniform1f(loc(n), x), v2 = (n: string, x: number, y: number) => gl.uniform2f(loc(n), x, y), col = (n: string, c: string) => { const [r, g, b] = rgb(c); gl.uniform3f(loc(n), r / 255, g / 255, b / 255); };
    gl.uniform1i(loc('uKind'), v.kind === 'flat' ? 0 : v.kind === 'globe' ? 1 : 2); v2('uRes', v.W, v.H); f('uFine', h / v.H); v2('uC', v.ox, v.oy); v2('uLL', v.cam.lon * D, v.cam.lat * D); v2('uSB', v.sinB, v.cosB); v2('uP', v.sinP, v.cosP); f('uR', v.R); f('uF', v.f);
    gl.uniform4f(loc('uHiBox'), ...(hi?.box ?? [0, 0, 1, 1])); f('kHi', hi ? 1 : 0);
    col('cLand', st.land); col('cShade', st.landShade); col('cSea', st.sea); col('cShallow', st.seaShallow); col('cCoast', st.coast); col('cSky', st.sky); col('cSky2', st.sky2); col('cAir', st.air);
    f('kPhoto', st.photo && st.photo !== 'night' ? 1 : 0); f('kRelief', st.relief); f('kCoast', st.coastGlow * (o.coast ?? 1)); f('kFloor', st.seaFloor); f('kLights', st.lights); f('kSat', st.sat); f('kBright', st.bright); f('kPaper', st.paper); f('kVig', st.vignette); f('kGrid', st.grid);
    f('kPaint', paint ? 1 : 0); f('kDim', o.dim); f('kStars', o.stars); f('kSouth', o.south ?? 0); f('kHaze', 0); /* haze, sky and mountains: mapTerrain.ts */
    gl.drawArrays(gl.TRIANGLES, 0, 3); if (fine === 1) return this.c;
    const x = poolC('sm-ground', v.W, v.H); x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'medium'; x.drawImage(this.c, 0, 0, v.W, v.H); return x.canvas;
  }
}
let ground: Ground | null = null, fine = 1;
/** dots per side the ground is drawn with, 1 = every dot. Without a graphics card the headless render uses 0.75: lines, names and models are drawn over it in full size */
export function setGroundFineness(k: number) { fine = Math.max(0.4, Math.min(1, k)); }
export const groundFineness = () => fine;
export function drawGround(v: MapView, st: GroundStyle, mask: HTMLCanvasElement, paint: HTMLCanvasElement | null, hi: HiRelief | null, o: { dim: number; stars: number; /** 1: Antarctica is left out (flat map, camera not down there) */ south?: number; /** 0: no light along the coast (the satellite picture has the real one) */ coast?: number }): HTMLCanvasElement { ground ??= new Ground(); return ground.draw(v, st, mask, paint, hi, o); }
