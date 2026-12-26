/**
 * Elements that change the ground of a map itself, from real data: `drain` (the sea runs dry and shows the real sea floor).
 * Each one says which tiles it needs (earthKeys) and draws one transparent layer over the ground (earthLayers).
 */
import { boxAround, heightField, pieceKeys, pieceOf, worldPiece, type DegBox, type Piece } from '../earthData';
import { earthPass, layerOf } from '../earthPass';
import { c01, rgb, smooth } from './kit';
import type { MapElement } from './mapElements';
import type { MapStyle } from './mapStyles';
import { seenBox, type MapView } from './mapView';

const rgbOf = (c: string) => rgb(c).map((x) => x / 255);
export const EARTH = ['drain'];
export const isEarth = (e: { type: string }) => EARTH.includes(e.type);
/** seconds in which the element works */
const span = (e: MapElement, dur: number): [number, number] => [e.t ?? 0.4, Math.min(dur, (e.until ?? dur) + 1)];
export interface EarthScene { /** the camera's view at a second */ view(t: number): MapView; dur: number; /** kept for the whole scene */ plan: Map<MapElement, Piece[]> }
/** what heights a scene reads: a fine piece around the camera and the whole world, coarse */
function pieces(e: MapElement, s: EarthScene): Piece[] {
  let p = s.plan.get(e); if (p) return p; const [a, b] = span(e, s.dur), boxes: DegBox[] = []; for (let i = 0; i <= 8; i++) boxes.push(seenBox(s.view(a + ((b - a) * i) / 8)) as DegBox);
  p = [pieceOf('gebco', boxAround(boxes), 8), worldPiece('gebco')]; s.plan.set(e, p); return p;
}
export const earthKeys = (els: MapElement[], s: EarthScene): string[] => [...new Set(els.filter(isEarth).flatMap((e) => pieces(e, s).flatMap(pieceKeys)))];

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

/** metres the sea has fallen; the shallow shelf first and slowly, the deep sea faster */
export const seaFallen = (e: { t?: number; dur?: number; until?: number; to?: number }, t: number): number => { const to = Math.abs(e.to ?? 11000), k = smooth(c01((t - (e.t ?? 0.4)) / (e.dur ?? 3.5))) * (e.until === undefined ? 1 : 1 - smooth(c01((t - e.until) / 1))); return to * k ** (to > 1500 ? 2.6 : 1.3); };

/** draws all ground elements of this moment; gives back the ground to go on with */
export function earthLayers(ground: CanvasImageSource, els: MapElement[], s: EarthScene, v: MapView, mask: HTMLCanvasElement, st: MapStyle, t: number): CanvasImageSource {
  let c: CanvasRenderingContext2D | null = null;
  for (const e of els) { if (!isEarth(e)) continue; const [a, b] = span(e, s.dur); if (t <= a || (e.until !== undefined && t >= b)) continue;
    const [near, wide] = pieces(e, s).map(heightField); if (!near && !wide) continue; c ??= layerOf(ground, v.W, v.H);
    const fall = seaFallen(e, t), to = Math.abs(e.to ?? 11000); if (fall > 0.05) earthPass(c, 'drain', DRAIN, v, mask, t, { near, wide, u: { uLevel: fall, uGo: c01((fall / to) ** 0.4), uTint: st.photo === 'satellite' ? 0 : 0.6, cShallow: rgbOf(st.seaShallow), cLand: rgbOf(st.land) } }); }
  return c ? c.canvas : ground;
}
