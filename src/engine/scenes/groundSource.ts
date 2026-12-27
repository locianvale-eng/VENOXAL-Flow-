/** Which satellite or aerial pictures a place has, and how close the camera may come. "source": "sharpest" lets the app choose. */
import { geoContains } from 'd3-geo';
import { visible } from './baseMap';
import { countriesAt, resolvePlace } from './places';

type LL = [number, number];
/** metres of ground per dot, as sharp as the pictures really look */ export const DOT: Record<string, number> = { s2: 10, landsat: 30, usgs: 1.2, naip: 0.8, gibs: 250 };
/** closest zoom of a map scene whose pictures end there */ export const NAIP_ZOOM = 18.2;
const BOX = [-124.8, 24.4, -66.9, 49.4];   // the 48 states: NAIP has no Alaska and only a few islands
/** has this point NAIP aerial photos? */
export function inNaip(p: LL): boolean {
  const q: LL = [((((p[0] + 180) % 360) + 360) % 360) - 180, p[1]]; if (q[0] < BOX[0] || q[0] > BOX[2] || q[1] < BOX[1] || q[1] > BOX[3]) return false;
  const at = ([x, y]: LL) => visible(countriesAt('mid'), [x, y, x, y]).find((f) => geoContains(f as never, [x, y])), here = at(q); if (here) return here.properties.a2 === 'US';
  return [[0.06, 0], [-0.06, 0], [0, 0.06], [0, -0.06]].some(([x, y]) => at([q[0] + x, q[1] + y])?.properties.a2 === 'US');   // on the shore: the outline of the map is rough there
}
/** metres per dot of a source at a point: NAIP goes on with Sentinel-2 outside the United States */
export const dotAt = (source: string | undefined, p: LL): number => (source === 'naip' && !inNaip(p) ? DOT.s2 : DOT[source ?? 's2'] ?? 10);
/** "sharpest" -> the source to use for these close points, undefined = the usual one */
export const sharpestFor = (points: LL[]): 'naip' | undefined => (points.some(inNaip) ? 'naip' : undefined);
export const pointOf = (p: unknown): LL | null => { try { return (Array.isArray(p) ? p : typeof p === 'string' ? resolvePlace(p, 'point').lonLat : null) as LL | null; } catch { return null; } };
export const widthText = (m: number) => (m >= 1e4 ? `${Math.round(m / 1000)} km` : m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.round(m / 10) * 10} m`);
