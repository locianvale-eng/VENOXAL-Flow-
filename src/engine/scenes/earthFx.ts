/**
 * Elements that change the ground of a map itself, from real data: `drain` (the sea runs dry and shows the real sea floor),
 * `photos` (the same place in other years), `flood` (water on real heights), `sun` (light and shadow of a day and an hour).
 * Each one says which tiles it needs (earthKeys) and draws one transparent layer over the ground (earthLayers).
 */
import { boxAround, heightField, keysIn, pictureField, pieceKeys, pieceOf, worldPiece, type DegBox, type Piece } from '../earthData';
import { earthPass, layerOf } from '../earthPass';
import { c01, rgb, smooth } from './kit';
import type { MapElement } from './mapElements';
import type { MapStyle } from './mapStyles';
import { seenBox, type LL, type MapView } from './mapView';
import { SUN } from './earthSun';
import { FLOOD, floodField, floodNow, FLOODS } from './earthWater';
import { worldPicture } from './mapGround';
import { sunNow, underSun } from './sun';
import type { Field } from '../earthPass';
import { blockBox, dotsPerKm, type BlockGround } from './block';

const rgbOf = (c: string) => rgb(c).map((x) => x / 255);
export const EARTH = ['drain', 'photos', 'flood', 'sun', 'block'];
export const isEarth = (e: { type: string }) => EARTH.includes(e.type);
/** seconds in which the element works */
const span = (e: MapElement, dur: number): [number, number] => [e.t ?? 0.4, Math.min(dur, (e.until ?? dur) + 1)];
let night: Field | null = null;
/** pictures that ground elements need besides tiles */
export async function prepareEarth(els: MapElement[]): Promise<void> { if (night || !els.some((e) => e.type === 'sun')) return; const im = await worldPicture('night'), c = document.createElement('canvas'); c.width = im.naturalWidth; c.height = im.naturalHeight; c.getContext('2d')!.drawImage(im, 0, 0); night = { key: 'night', x: 0, y: 0, s: 1, w: c.width, h: c.height, pic: c }; }
export interface EarthScene { /** where a named thing is */ point(p: unknown): LL | null; /** the camera's view at a second */ view(t: number): MapView; dur: number; /** kept for the whole scene */ plan: Map<MapElement, Piece[]>; /** the part of the Earth those pieces are for */ box: Map<MapElement, DegBox> }
const shownBoxes = new WeakMap<MapElement, DegBox>();
/** the part of the Earth seen where the camera comes to rest under an element, at most twice as wide as that */
export function shownBox(s: EarthScene, e: MapElement): DegBox { let b = shownBoxes.get(e); if (b) return b; const [a, z] = span(e, s.dur), l: DegBox[] = []; for (let i = 0; i <= 8; i++) l.push(seenBox(s.view(a + ((z - a) * i) / 8)) as DegBox); shownBoxes.set(e, (b = boxAround(l, 2))); return b; }
const blocks = new WeakMap<MapElement, [LL, number]>();
/** where a block stands and how many km its side is; without `km` it fills a good part of the picture */
function blockPlace(e: MapElement, s: EarthScene): [LL, number] { let b = blocks.get(e); if (b) return b; const v = s.view(Math.min(s.dur, (e.t ?? 0.4) + (e.dur ?? 1.5))), c: LL = (e.at === undefined ? null : s.point(e.at)) ?? [v.cam.lon, v.cam.lat]; blocks.set(e, (b = [c, e.km ?? Math.max(1, Math.min(2500, (Math.min(v.W, v.H) * 0.6) / dotsPerKm(v, c)))])); return b; }
export function blockGround(e: MapElement, s: EarthScene, pic: CanvasImageSource): BlockGround { const [at, km] = blockPlace(e, s); return { at, km, heights: heightField(pieces(e, s)[0]), pic }; }
/** what heights a scene reads: a fine piece around the camera and the whole world, coarse */
function pieces(e: MapElement, s: EarthScene): Piece[] {
  let p = s.plan.get(e); if (p) return p; const [a, b] = span(e, s.dur), boxes: DegBox[] = []; for (let i = 0; i <= 8; i++) boxes.push(seenBox(s.view(a + ((b - a) * i) / 8)) as DegBox);
  if (e.type === 'block') { const b = blockBox(...blockPlace(e, s)); s.box.set(e, b); p = [pieceOf('terrarium', b, 13, 4)]; s.plan.set(e, p); return p; }
  if (e.type === 'sun') { const b = boxAround(boxes, 1.4); s.box.set(e, b); p = b[2] - b[0] > 30 ? [] : [pieceOf('terrarium', b, 13), ...(e.lights === false ? [] : [pieceOf('blackmarble', b, 8)])]; s.plan.set(e, p); return p; }
  if (e.type === 'flood') { const k = e.kind ?? 'sea', b = boxAround(boxes, k === 'tsunami' ? 3 : k === 'sea' ? 2 : 1.3), q = e.at === undefined ? null : s.point(e.at); if (q) { const lon = q[0] + Math.round(((b[0] + b[2]) / 2 - q[0]) / 360) * 360, m = (b[2] - b[0]) * 0.12; b[0] = Math.min(b[0], lon - m); b[2] = Math.max(b[2], lon + m); b[1] = Math.min(b[1], q[1] - m); b[3] = Math.max(b[3], q[1] + m); }
    s.box.set(e, b); p = k === 'tsunami' ? [b[2] - b[0] > 45 ? worldPiece('gebco') : pieceOf('gebco', b, 8)] : k === 'sea' ? [pieceOf('terrarium', b, 12), worldPiece('terrarium')] : [pieceOf('terrarium', b, 13)]; s.plan.set(e, p); return p; }
  const near = boxAround(boxes, e.type === 'photos' ? 1.25 : 3); s.box.set(e, near); p = e.type === 'photos' ? photoYears(e, s.dur).map((y) => pieceOf(`landsat${y.year}`, near, 12, 10)) : [pieceOf('gebco', near, 8), worldPiece('gebco')]; s.plan.set(e, p); return p;
}
export const earthKeys = (els: MapElement[], s: EarthScene): string[] => [...new Set(els.filter(isEarth).flatMap((e) => pieces(e, s).flatMap((p) => (e.type === 'photos' ? keysIn(p, s.box.get(e)!) : pieceKeys(p)))))];

const DRAIN = `uniform float uLevel,uGo,uTint; uniform vec3 cShallow,cLand;
vec3 bed(float d){ vec3 c=mix(vec3(.82,.74,.57),vec3(.66,.56,.43),smoothstep(0.,180.,d)); c=mix(c,vec3(.44,.39,.36),smoothstep(180.,2400.,d)); c=mix(c,vec3(.27,.27,.31),smoothstep(2400.,5200.,d)); return mix(c,vec3(.12,.13,.2),smoothstep(5200.,9000.,d)); }
void main(){ o=vec4(0.); if(!place()) return; float sea=1.-land(); if(sea<=0.||abs(ll.y)>1.48) return;
  float h=min(metres(mc),0.), lv=-uLevel; vec2 g=slope(1.2); float steep=length(g), per=max(steep*mpp,.02), dry=clamp((h-lv)/per+.5,0.,1.);
  /* the slopes of the sea floor are small: they are drawn steeper the farther away the camera is */
  float ex=clamp(mpp/80.,2.,40.); vec3 n=normalize(vec3(-g*ex,1.)); float li=clamp(dot(n,normalize(vec3(-.55,-.62,.72)))/.72,.28,1.5);
  vec3 c=bed(-h); c=mix(c,cLand*(1.15-.55*smoothstep(0.,5200.,-h)),uTint); float grain=vn(mc*EARTH/mpp*.045)*.6+vn(mc*EARTH/mpp*.17+7.)*.4; c*=li*(.93+.14*grain);
  float wet=exp(-max(0.,h-lv)/max(30.,uLevel*.06)); c*=1.-.34*wet; /* just fallen dry: still dark and wet */
  float d=max(0.,lv-h), thin=exp(-d/max(25.,uLevel*.22)); vec3 w=mix(cShallow*.75,cShallow*1.15,thin); float wa=thin*.72*uGo; /* what is left gets lighter where it is shallow */
  float edge=(1.-smoothstep(0.,2.2*uU,abs(h-lv)/per))*smoothstep(.0,.04,uGo)*(1.-smoothstep(.97,1.,uGo)*.6); w=mix(w,vec3(.93,.97,1.),edge*.75); wa=max(wa,edge*.75);
  vec4 water=vec4(w*wa,wa), floor_=vec4(c,1.); o=mix(water,floor_,dry)*sea*smoothstep(0.,.03,uGo); }`;

/** the years of `photos` with the second each one is there; given times stay, the others share the rest */
export function photoYears(e: { t?: number; dur?: number; until?: number; years?: unknown }, dur: number): { year: number; t: number }[] {
  const l = (e.years as (number | { year: number; t?: number })[]).map((y) => (typeof y === 'number' ? { year: y, t: undefined } : { year: y.year, t: y.t })), a = e.t ?? 0.4, all = e.dur ?? Math.max(1, (e.until ?? dur) - a), out: { year: number; t: number }[] = [];
  l.forEach((y, i) => { let j = i; while (j < l.length && l[j].t === undefined) j++; const before = i ? out[i - 1].t : a, end = j < l.length ? l[j].t! : a + all, n = i ? j - i + 1 : j - i; out.push({ year: y.year, t: y.t ?? (i ? before + (end - before) / Math.max(1, n) : a) }); }); return out;
}
/** which two years are seen at a second, and how far the second one has come */
export function yearsAt(l: { year: number; t: number }[], t: number): { a: number; b: number; k: number } { let i = 0; while (i + 1 < l.length && t >= l[i + 1].t) i++; const k = i ? smooth(c01((t - l[i].t) / 0.55)) : 1; return k < 1 ? { a: i - 1, b: i, k } : { a: i, b: i, k: 0 }; }
const PHOTOS = `uniform float uMix,uShow;
vec4 pic(sampler2D s, vec3 b){ vec2 t=vec2(fract(mc.x-b.x),mc.y-b.y)/b.z; if(t.x>1.||t.y>1.||t.y<0.) return vec4(0.); vec2 e=min(t,1.-t); return texture(s,t)*smoothstep(0.,.07,min(e.x,e.y)); }
void main(){ o=vec4(0.); bool on=place(); vec4 a=hasA?pic(uA,uABox):vec4(0.), b=hasB?pic(uB,uBBox):vec4(0.); if(!on) return; if(!hasA) a=b; if(!hasB) b=a; o=mix(a,b,uMix)*uShow; }`;

/** metres the sea has fallen; the shallow shelf first and slowly, the deep sea faster */
export const seaFallen = (e: { t?: number; dur?: number; until?: number; to?: number }, t: number): number => { const to = Math.abs(e.to ?? 11000), k = smooth(c01((t - (e.t ?? 0.4)) / (e.dur ?? 3.5))) * (e.until === undefined ? 1 : 1 - smooth(c01((t - e.until) / 1))); return to * k ** (to > 1500 ? 2.6 : 1.3); };

/** draws all ground elements of this moment; gives back the ground to go on with */
export function earthLayers(ground: CanvasImageSource, els: MapElement[], s: EarthScene, v: MapView, mask: HTMLCanvasElement, st: MapStyle, t: number): CanvasImageSource {
  let c: CanvasRenderingContext2D | null = null;
  for (const e of els) { if (!isEarth(e) || e.type === 'block') continue; const [a, b] = span(e, s.dur); if (t <= a || (e.until !== undefined && t >= b)) continue;
    if (e.type === 'photos') { const now = yearsAt(photoYears(e, s.dur), t), ps = pieces(e, s), A = pictureField(ps[now.a]), B = now.b === now.a ? A : pictureField(ps[now.b]); if (!A && !B) continue; c ??= layerOf(ground, v.W, v.H);
      earthPass(c, 'photos', PHOTOS, v, mask, t, { a: A, b: B, u: { uMix: now.k, uShow: smooth(c01((t - a) / 0.5)) * (e.until === undefined ? 1 : 1 - smooth(c01((t - e.until) / 0.6))) } }); continue; }
    const gone = e.until === undefined ? 1 : 1 - smooth(c01((t - e.until) / 0.8));
    if (e.type === 'sun') { const ps = pieces(e, s), h = ps[0] ? heightField(ps[0]) : null, n = sunNow(e, t, s.dur), under = underSun(n.day, n.hour, s.view(Math.min(s.dur, (e.t ?? 0.4) + (e.dur ?? s.dur))).cam.lon, e.utc === true); c ??= layerOf(ground, v.W, v.H); earthPass(c, 'sun', SUN, v, mask, t, { near: h, a: night, b: ps[1] ? pictureField(ps[1]) : null, u: { uUnder: [(under[0] * Math.PI) / 180, (under[1] * Math.PI) / 180], uShow: smooth(c01((t - a) / 0.8)) * gone, uLights: e.lights === false ? 0 : 1, uNearby: h ? 1 : 0 } }); continue; }
    if (e.type === 'flood') { const at = e.at === undefined ? null : s.point(e.at), k = FLOODS.indexOf((e.kind ?? 'sea') as never), ps = pieces(e, s), A = floodField(e, ps[0], at), B = k === 0 ? floodField(e, ps[1], at) : null; if (!A && !B) continue; const now = floodNow(e, t, s.dur); if (k < 2 && now < 0.02) continue; c ??= layerOf(ground, v.W, v.H);
      earthPass(c, 'flood', FLOOD, v, mask, t, { near: heightField(ps[0]), wide: ps[1] ? heightField(ps[1]) : null, a: A, b: B, u: { uWhat: k, uNow: now, uShow: smooth(c01((t - a) / 0.5)) * gone, uHours: k < 2 ? (e.rise ?? 1) : (e.hours ?? (k === 2 ? 3 : 8)), uMud: k === 1 || k === 2 ? 1 : 0, cSea: st.photo === 'satellite' ? [0.05, 0.25, 0.4] : rgbOf(st.seaShallow) } }); continue; }
    const [near, wide] = pieces(e, s).map(heightField); if (!near && !wide) continue; c ??= layerOf(ground, v.W, v.H);
    const fall = seaFallen(e, t), to = Math.abs(e.to ?? 11000); if (fall > 0.05) earthPass(c, 'drain', DRAIN, v, mask, t, { near, wide, u: { uLevel: fall, uGo: c01((fall / to) ** 0.4), uTint: st.photo === 'satellite' ? 0 : 0.6, cShallow: rgbOf(st.seaShallow), cLand: rgbOf(st.land) } }); }
  return c ? c.canvas : ground;
}
