/**
 * Small islands: how big the land round a place is, and how close the camera has to come so that it is more than a dot in the sea.
 * Used by map.place, hook.zoom and the recipe "feeling". Pure functions; the outlines are the ones of the ready-made maps.
 */
import { geoBounds, geoContains } from 'd3-geo';
import { nearLon } from '../mapCamera';
import { zoomOfWidth } from './flightPath';
import type { LonLat } from '../geoData';
import { countriesAt, resolvePlace } from './places';

interface Part { box: [number, number, number, number]; km: number; ring: LonLat[][] }
const D = Math.PI / 180, lists = new WeakMap<object, Part[]>();
/** every piece of land of the world with its size */
function parts(): Part[] {
  const all = countriesAt('hd'); let l = lists.get(all); if (l) return l; l = [];
  for (const f of all) { const g: any = f.geometry; for (const c of g?.type === 'MultiPolygon' ? g.coordinates : g ? [g.coordinates] : []) { const [[x0, y0], [x1, y1]] = geoBounds({ type: 'Polygon', coordinates: c } as any), w = (x1 - x0 + 360) % 360; l.push({ box: [x0, y0, x0 + w, y1], ring: c as never, km: Math.max(w * Math.cos(((y0 + y1) / 2) * D), y1 - y0) * 111.32 }); } }
  lists.set(all, l); return l;
}
/** widest side of an island (or a small group of islands) in km and its middle; null = not an island, or a big one */
export function islandAt(at: LonLat, span = 0): { km: number; at: LonLat } | null {
  const r = span ? Math.max(0.18, span * 0.6) : 0.35, rx = r / Math.max(0.1, Math.cos(at[1] * D)), hit = parts().filter(({ box: b }) => { const x0 = nearLon((b[0] + b[2]) / 2, at[0]) - (b[2] - b[0]) / 2, x1 = x0 + b[2] - b[0]; return x0 < at[0] + rx && x1 > at[0] - rx && b[1] < at[1] + r && b[3] > at[1] - r; });
  if (!hit.length) return { km: 12, at };    // too small for the maps
  // the box of a big country reaches far: only its coast itself counts
  const near = (p: Part) => p.ring[0].some(([x, y]) => Math.abs(nearLon(x, at[0]) - at[0]) < rx && Math.abs(y - at[1]) < r) || geoContains({ type: 'Polygon', coordinates: p.ring } as any, at); if (hit.some((p) => p.km > 330 && near(p))) return null; const own = hit.filter((p) => p.km <= 330); if (!own.length) return { km: 12, at };
  const x = own.map(({ box: b }) => { const m = nearLon((b[0] + b[2]) / 2, at[0]), h = (b[2] - b[0]) / 2; return [m - h, m + h]; }), a = Math.min(...x.map((q) => q[0])), b = Math.max(...x.map((q) => q[1])), c = Math.min(...own.map((p) => p.box[1])), d = Math.max(...own.map((p) => p.box[3])), km = Math.max((b - a) * Math.cos(((c + d) / 2) * D), d - c) * 111.32;
  return km > 330 ? null : { km, at: [(a + b) / 2, (c + d) / 2] };
}
/** the zoom at which a small island is a good part of the picture (10 to 14), or null when the place is no small island */
export function islandZoom(place: unknown, wide = 1080): { zoom: number; at: LonLat; km: number } | null {
  if (typeof place !== 'string') return null; let p; try { p = resolvePlace(place, 'point'); } catch { return null; }
  if (p.kind === 'city' || p.kind === 'state' || p.kind === 'realm' || (p.water as unknown)) return null; const i = islandAt(p.lonLat, p.span ?? 0); if (!i) return null;
  return { ...i, zoom: +Math.min(13.2, zoomOfWidth(Math.max(14, i.km * 1.7) * 1000, i.at[1], wide)).toFixed(2) };
}
