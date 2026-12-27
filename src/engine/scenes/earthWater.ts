/** Element `flood`: water on real heights (flood.ts) as a layer on the ground. Always marked as a simulation on the picture. */
import { derived, heightField, type Piece } from '../earthData';
import type { Field } from '../earthPass';
import { damBreak, riverReach, seaReach, shrink, waveTime } from './flood';
import { c01, smooth } from './kit';
import type { LL } from './mapView';
import { countriesAt } from './places';

export const FLOODS = ['sea', 'river', 'dam', 'tsunami'] as const;
export interface FloodElement { t?: number; until?: number; dur?: number; kind?: string; rise?: number; hours?: number; at?: unknown; label?: unknown }
export function floodProblem(e: FloodElement): string {
  const k = e.kind ?? 'sea'; if (!(FLOODS as readonly string[]).includes(k)) return `kind is one of ${FLOODS.join(', ')}`; if ((k === 'dam' || k === 'tsunami') && e.at === undefined) return k === 'dam' ? 'a broken dam needs "at": the dam (name or [lon, lat])' : 'a tsunami needs "at": where it starts, in the sea';
  if (k !== 'tsunami' && !(typeof e.rise === 'number' && e.rise > 0 && e.rise <= 500)) return `needs "rise": ${k === 'dam' ? 'metres of water behind the dam' : `how many metres the ${k} rises`}, up to 500`; if (e.hours !== undefined && !(e.hours > 0 && e.hours <= (k === 'dam' ? 12 : 30))) return `hours is how much time goes by, up to ${k === 'dam' ? 12 : 30}`; return '';
}
/** how far it has come: metres for sea and river, hours for dam and tsunami */
export function floodNow(e: FloodElement, t: number, dur: number): number {
  const k = e.kind ?? 'sea', t0 = e.t ?? 0.4, len = e.dur ?? (k === 'sea' || k === 'river' ? 3.5 : Math.max(1.5, Math.min(dur, e.until ?? dur) - t0 - 0.3)), u = (t - t0) / len; if (k === 'dam' || k === 'tsunami') return (e.hours ?? (k === 'dam' ? 3 : 8)) * c01(u);
  return (e.rise ?? 0) * smooth(c01(u)) * (e.until === undefined ? 1 : 1 - smooth(c01((t - e.until) / 1)));
}
const span = (h: number) => { const m = Math.round((h * 60) / 5) * 5; return h >= 5 ? `${Math.round(h)} h` : m >= 60 ? `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}` : `${m} min`; };
export function floodText(e: FloodElement, t: number, dur: number): string { const k = e.kind ?? 'sea', n = floodNow(e, t, dur), m = n < 10 && (e.rise ?? 0) < 10 ? n.toFixed(1) : String(Math.round(n)); return typeof e.label === 'string' ? e.label : k === 'sea' || k === 'river' ? `${k} +${m} m` : k === 'dam' ? `${span(n)} after the break` : `${span(n)} after the start`; }

const N = 1024;
/** cells of a piece that are open sea on the map of the countries; the Caspian Sea lies 28 m below the oceans and is no way in */
function openSea(p: Field, h: Float32Array, n: number): Uint8Array {
  const c = document.createElement('canvas'); c.width = c.height = n; const x = c.getContext('2d', { willReadFrequently: true })!, sea = new Uint8Array(n * n); x.fillStyle = '#fff';
  const X = (lon: number) => (((lon + 180) / 360 - p.x) / p.s) * n, Y = (lat: number) => ((0.5 - Math.log(Math.tan(Math.PI / 4 + (Math.max(-85, Math.min(85, lat)) * Math.PI) / 360)) / (2 * Math.PI) - p.y) / p.s) * n, k = n / p.s;
  for (const s of [-k, 0, k]) for (const f of countriesAt('hd')) { const g = f.geometry as any; x.beginPath(); for (const q of g.type === 'Polygon' ? [g.coordinates] : g.coordinates) for (const r of q) { r.forEach((v: LL, i: number) => (i ? x.lineTo(X(v[0]) + s, Y(v[1])) : x.moveTo(X(v[0]) + s, Y(v[1])))); x.closePath(); } x.fill('evenodd'); }
  x.clearRect(0, 0, 0, 0); const d = x.getImageData(0, 0, n, n).data; const cx0 = X(46), cx1 = X(55.5), cy0 = Y(47.5), cy1 = Y(36); for (let i = 0; i < sea.length; i++) { const a = i % n, b = (i / n) | 0; sea[i] = d[i * 4 + 3] < 90 && h[i] < 2 && !(a > cx0 && a < cx1 && b > cy0 && b < cy1) ? 1 : 0; } return sea;
}
const cellOf = (f: Field, n: number, row: number) => { const y = Math.PI * (1 - 2 * (f.y + ((row + 0.5) / n) * f.s)); return (40075016.7 / Math.cosh(y) / n) * f.s; };
const indexOf = (f: Field, n: number, p: LL) => { const x = (((((p[0] + 180) / 360 - f.x) % 1) + 1) % 1) / f.s, y = (0.5 - Math.log(Math.tan(Math.PI / 4 + (p[1] * Math.PI) / 360)) / (2 * Math.PI) - f.y) / f.s; return x < 0 || x >= 1 || y < 0 || y >= 1 ? -1 : Math.floor(y * n) * n + Math.floor(x * n); };

/** what the shader reads for a piece: sea and river one number, dam level + hour, tsunami hour */
export function floodField(e: FloodElement, p: Piece, at: LL | null): Field | null {
  const src = heightField(p); if (!src?.data) return null; const k = e.kind ?? 'sea';
  return derived(`flood/${k}/${src.key}/${at?.join() ?? ''}/${k === 'dam' ? `${e.rise}/${e.hours ?? 3}` : ''}`, () => {
    const n = Math.min(k === 'dam' ? 512 : N, src.w), h = shrink(src.data!, src.w, n, k === 'river' || k === 'dam'), i = at ? indexOf(src, n, at) : -1, base = { x: src.x, y: src.y, s: src.s, w: n, h: n }, key = `flood/${k}/${src.key}/${at?.join() ?? ''}/${k === 'dam' ? `${e.rise}/${e.hours ?? 3}` : ''}`;
    if (k === 'sea') return { ...base, key, data: seaReach(h, n, openSea(src, h, n)) };
    if (k === 'river') return { ...base, key, data: riverReach(h, n, i < 0 ? null : i) };
    if (i < 0) return null;
    if (k === 'tsunami') { const sea = Float32Array.from(h); return { ...base, key, data: waveTime(sea, n, (y) => cellOf(src, n, y), i, src.s >= 1) }; }
    const r = damBreak(h, n, cellOf(src, n, (i / n) | 0), i, e.rise!, e.hours ?? 3), two = new Float32Array(n * n * 2); for (let j = 0; j < n * n; j++) { two[j * 2] = r.level[j]; two[j * 2 + 1] = Math.min(99, r.come[j]); } return { ...base, key, data: two, n: 2 };
  });
}

/** uKind2: 0 sea, 1 river, 2 dam, 3 tsunami */
export const FLOOD = `uniform float uWhat,uNow,uShow,uHours,uMud; uniform vec3 cSea;
vec2 at2(sampler2D s, vec3 b, out bool ok){ vec2 t=vec2(fract(mc.x-b.x),mc.y-b.y)/b.z; ok=t.x<=1.&&t.y>=0.&&t.y<=1.; return textureLod(s,t,0.).rg; }
float inA(vec3 b){ vec2 t=vec2(fract(mc.x-b.x),mc.y-b.y)/b.z; if(t.x>1.||t.y>1.||t.y<0.) return 0.; vec2 e=min(t,1.-t); return b.z>=1.?1.:smoothstep(0.,.03,min(e.x,e.y)); }
void main(){ o=vec4(0.); if(!place()||abs(ll.y)>1.47) return; bool ok; vec2 a=vec2(1e6,99.); float k=0.; float ln=land();
  if(uWhat>2.5){ if(!hasA) return; k=inA(uABox); a=at2(uA,uABox,ok); if(k<=0.||a.x>50.||ln>.6) return; float T=a.x, w=max(uHours*.035,.02), d=uNow-T; if(d<-w*.2) return;
    float px=max(fwidth(T),1e-5), front=exp(-pow(d/w,2.)*2.2), tail=0.; for(int i=1;i<5;i++){ float f=float(i); tail+=exp(-pow((d-f*w*2.1)/w,2.)*3.)*.42/f; }
    float each=uHours>12.?2.:uHours>3.?1.:.5, r=abs(fract(T/each+.5)-.5)*each/px, ring=(1.-smoothstep(.7*uU,1.9*uU,r))*step(T,uNow)*step(.05*each,T)*.5;
    vec3 c=mix(vec3(.35,.85,1.),vec3(1.),front*.8); float al=clamp(front*.92+tail+ring+.10*step(0.,d),0.,.95)*uShow*k*(1.-smoothstep(.3,.6,ln)); o=vec4(c*al,al); return; }
  float h=metres(mc), surf, body=1.;
  if(uWhat<.5){ float need=1e6; if(hasA){ k=inA(uABox); if(k>0.) need=at2(uA,uABox,ok).x; } if(k<1.&&hasB){ float w=at2(uB,uBBox,ok).x; need=k>0.?mix(w,need,step(.5,k)):w; } if(need>uNow+.5*max(1.,uNow*.03)||ln<.02) return; surf=uNow; }
  else if(uWhat<1.5){ if(!hasA) return; k=inA(uABox); a=at2(uA,uABox,ok); if(k<=0.||a.x<-1e4) return; surf=a.x+uNow; body=k*smoothstep(0.,.08*uHours,uNow); }
  else { if(!hasA) return; k=inA(uABox); a=at2(uA,uABox,ok); if(k<=0.||a.y>uNow) return; surf=mix(h,a.x,smoothstep(0.,uHours*.04,uNow-a.y+(a.y<=0.?1.:0.))); body=k; }
  float deep=surf-h, per=max(length(slope(1.))*mpp,.03), wet=clamp(deep/per+.5,0.,1.)*body; if(wet<=0.) return; deep=max(deep,0.);
  float big=vn(mc*EARTH/mpp*.018+vec2(uTime*.22,uTime*.1)), fine=vn(mc*EARTH/mpp*.075+vec2(-uTime*.8,uTime*.5));
  vec3 shallow=mix(cSea*1.35+.06,vec3(.56,.47,.33),uMud), dark=mix(cSea*.62,vec3(.27,.22,.16),uMud), c=mix(shallow,dark,1.-exp(-deep/(uWhat<.5?14.:9.))); c*=.9+.12*big+.1*fine; c+=smoothstep(.72,.95,fine)*.09;
  float line=1.-smoothstep(.6*uU,3.4*uU,deep/per); c=mix(c,vec3(.94,.98,1.),line*.8); if(uWhat>1.5){ float f=1.-smoothstep(0.,uHours*.03,uNow-a.y); c=mix(c,vec3(.93,.92,.88),f*.75*step(.001,a.y)); }
  float al=mix(.74,.93,1.-exp(-deep/6.))*wet*uShow; if(uWhat<.5) al*=smoothstep(.02,.5,ln); o=vec4(c*al,al); }`;
