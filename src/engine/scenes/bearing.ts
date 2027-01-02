/** map.bearing: a line of constant direction (loxodrome, rhumb line): every meridian is crossed at the same angle. Straight on the flat map, a spiral into the pole on the globe. */
import { resolvePlace } from './places';
import type { LL } from './mapView';

const D = Math.PI / 180, KM = 6371.0088 * D /* km per degree */, psi = (lat: number) => Math.log(Math.tan(Math.PI / 4 + (lat * D) / 2)), WINDS = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
/** the flat map ends here */
export const FLAT_END = 85;
/** the place `km` along the line from `a`. The longitude goes on counting beyond 180, so that turns around the pole are not lost; at the pole the line ends */
export function rhumb(a: LL, bearing: number, km: number): LL {
  const c = Math.cos(bearing * D), s = Math.sin(bearing * D), d = km / KM; if (Math.abs(c) < 1e-9) return [a[0] + (d * Math.sign(s)) / Math.cos(a[1] * D), a[1]];
  const lat = Math.max(-90, Math.min(90, a[1] + d * c)), end = Math.max(-90 + 1e-7, Math.min(90 - 1e-7, lat)), dy = psi(end) - psi(a[1]), q = Math.abs(dy) > 1e-9 ? ((end - a[1]) * D) / dy : Math.cos(a[1] * D);
  return [a[0] + (Math.abs(s) < 1e-12 ? 0 : (((end - a[1]) / c) * s) / q), lat];
}
/** km along the line to the pole (or to another latitude); due east and west never get there */
export function kmToLat(a: LL, bearing: number, lat = 90): number { const c = Math.cos(bearing * D); return Math.abs(c) < 1e-9 ? Infinity : ((lat * Math.sign(c) - a[1]) / c) * KM; }
/** the whole line; points 15 km apart or nearer, so that the spiral stays round */
export function rhumbLine(a: LL, bearing: number, km: number): LL[] { const n = Math.max(72, Math.min(3000, Math.round(km / 15))); return Array.from({ length: n + 1 }, (_, i) => rhumb(a, bearing, (km * i) / n)); }
/** 45, "45", "NE" or "north-east" -> degrees clockwise from north; NaN = not a direction */
export function degreesOf(b: unknown): number {
  if (typeof b === 'number') return b >= 0 && b <= 360 ? b % 360 : NaN; const w = String(b ?? '').trim(); if (/^\d+(\.\d+)?°?$/.test(w)) return degreesOf(parseFloat(w));
  const i = WINDS.indexOf(w.toLowerCase().replace(/north/g, 'n').replace(/south/g, 's').replace(/east/g, 'e').replace(/west/g, 'w').replace(/[\s-]/g, '').toUpperCase()); return i < 0 ? NaN : i * 22.5;
}
export const nameOfBearing = (b: number) => { const i = b / 22.5; return `${Math.round(b * 10) / 10}°${Number.isInteger(i) ? ` ${WINDS[i]}` : ''}`; };
const startOf = (from: unknown): LL => (Array.isArray(from) ? (from as LL) : (resolvePlace(from as string, 'point').lonLat as LL));

/** what is wrong with the order ('' = fine) */
export function checkBearing(o: any): string {
  const no = (s: string) => `map.bearing: ${s}`, b = degreesOf(o.bearing); if (Number.isNaN(b)) return no('bearing is 0 to 360 degrees clockwise from north, or a word such as "NE" or "north-east".');
  if (o.km !== undefined && !(Number(o.km) >= 50 && Number(o.km) <= 200000)) return no('km is the length of the line, 50 to 200000.'); if (o.view !== undefined && !['flat', 'globe'].includes(o.view)) return no('view is globe or flat.');
  let a: LL; try { a = startOf(o.from); } catch (e) { return no((e as Error).message); } if (Math.abs(a[1]) > 84) return no('the line has to start between 84 degrees north and south.'); return '';
}
/** the order -> camera, route and pin of a map scene */
export function expandBearing(o: any, dur: number, /** width of the picture when its short side is 1080 */ wide = 1080): any {
  const a = startOf(o.from), b = degreesOf(o.bearing), flat = o.view === 'flat', t = o.t ?? 0.6, go = o.dur ?? Math.max(1.5, dur * 0.66), once = (2 * Math.PI * 6371 * Math.cos(a[1] * D)), full = Math.min(kmToLat(a, b), flat ? 1e9 : 120000, Math.abs(Math.cos(b * D)) < 1e-9 ? once : Infinity); let km = Math.min(o.km ?? full, kmToLat(a, b)), note = '';
  if (flat) { // the flat map ends at 85 degrees, and shows the world once
    const most = kmToLat(a, b, FLAT_END); let end = Math.min(km, most); const s = Math.abs(rhumb(a, b, end)[0] - a[0]); if (s > 250) { let lo = 0, hi = end; for (let i = 0; i < 40; i++) { const m = (lo + hi) / 2; if (Math.abs(rhumb(a, b, m)[0] - a[0]) > 250) hi = m; else lo = m; } end = lo; }
    if (o.km !== undefined && end < km - 1) note = `map.bearing: the flat map ends near the pole, so the line stops after ${Math.round(end)} km. view "globe" shows all of it`; km = end;
  }
  const end = rhumb(a, b, km), line = { points: [o.from, [((end[0] + 540) % 360) - 180, end[1]]], bearing: b, km, angle: o.angle, t, dur: go, vehicle: o.vehicle ?? 'dot', model: o.model, size: o.size, color: o.color, label: o.label, line: o.line ?? 'straight', stops: false }, pin = { at: o.from, t: Math.max(0, t - 0.4), style: 'dot', color: o.color };
  if (flat) return { view: 'flat', follow: false, camera: [{ t: 0, fit: 'bearing' }, { t: Math.min(2, dur * 0.4), fit: 'bearing', closer: 0.06 }], routes: [line], pins: [pin], note };
  // the globe turns along with the end of the line; near the pole it stays still and the spiral is seen from the side
  const zoom = wide > 1300 ? 3.05 : 3.45, top = 58, turn = Math.abs(end[0] - a[0]), n = Math.max(4, Math.min(24, Math.ceil(turn / 60))), at = (k: number): LL => { const p = rhumb(a, b, km * k), still = Math.abs(p[1]) > 74 ? rhumb(a, b, Math.max(0, kmToLat(a, b, 74)))[0] : p[0]; return [still, Math.max(-top, Math.min(top, p[1]))]; };
  const keys = Array.from({ length: n + 1 }, (_, i) => { const u = i / n, p = at(u * u * (3 - 2 * u)); return { t: +(t + go * u).toFixed(3), at: [((((p[0] + 180) % 360) + 360) % 360) - 180, p[1]], zoom: +(zoom - 0.12 * u).toFixed(3), ...(i && i < n ? { through: true } : {}) }; });
  return { view: 'globe', flight: true, motion: 'still', camera: [{ ...keys[0], t: 0, zoom: zoom + 0.1 }, ...keys.slice(1)], routes: [line], pins: [pin] };
}
