// A small picture of a city for the search: its real buildings (OpenStreetMap) seen from the south, drawn as an SVG in a second. The film itself uses shot.city.
import fs from 'node:fs';
import path from 'node:path';
import { bboxFromCenter } from './osm3d.mjs';
import { fetchOSM } from './osm.mjs';

/** -> { svg, houses, bytes } */
export function sketch(gj, [lon, lat], { size = 300, reach = 520 } = {}) {
  const kx = 111320 * Math.cos((lat * Math.PI) / 180), k = size / (reach * 2), flat = 0.5, P = ([a, b], h = 0) => `${(size / 2 + (a - lon) * kx * k).toFixed(1)},${(size * 0.6 - (b - lat) * 110574 * k * flat - h * k * 0.95).toFixed(1)}`, out = [], list = [];
  const line = (r, h) => r.map((p) => P(p, h)).join(' '), col = (h, v) => { const u = Math.min(1, h / 180), c = [[196, 178, 158], [126, 160, 196]].reduce((a, b) => a.map((x, i) => x + (b[i] - x) * u)); return `rgb(${c.map((x) => Math.round(x * v)).join(',')})`; };
  for (const f of gj.features) {
    const g = f.geometry, p = f.properties; if (p.kind === 'water' || p.kind === 'park') for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []) out.push(`<polygon points="${line(poly[0], 0)}" fill="${p.kind === 'water' ? '#6fa3c4' : '#9dbb84'}"/>`);
    if (p.kind === 'road' && g.type === 'LineString') out.push(`<polyline points="${line(g.coordinates, 0)}" fill="none" stroke="#f4f1ea" stroke-width="${/motorway|trunk|primary/.test(p.highway) ? 3 : 1.5}"/>`);
    if (p.kind === 'building') for (const poly of g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : []) { const r = poly[0]; if (r.every(([a, b]) => Math.abs(a - lon) * kx > reach * 1.05 || Math.abs(b - lat) * 110574 > reach * 1.5)) continue; list.push({ r, h: Number(p.height) || (Number(p.levels) || 3) * 3.2, y: Math.min(...r.map((q) => q[1])) }); }
  }
  out.sort((a, b) => b.startsWith('<polygon') - a.startsWith('<polygon')); list.sort((a, b) => b.y - a.y);
  for (const { r, h } of list) { for (let i = 0; i + 1 < r.length; i++) { const [a, b] = [r[i], r[i + 1]]; out.push(`<polygon points="${P(a)} ${P(b)} ${P(b, h)} ${P(a, h)}" fill="${col(h, 0.62 + 0.25 * Math.abs(b[0] - a[0]) * kx / (Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * 110574) || 1))}"/>`); } out.push(`<polygon points="${line(r, h)}" fill="${col(h, 1)}" stroke="rgba(40,50,60,.35)" stroke-width=".4"/>`); }
  return { svg: `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}"><rect width="100%" height="100%" fill="#dcd7cc"/>${out.join('')}</svg>`, houses: list.length };
}
/** the sketch of a place, kept in `dir`; null when the map data cannot be read */
export function citySketch(e, dir, { fetchMap = fetchOSM } = {}) {
  const at = path.join(dir, `city-${e.key.slice(5)}.json`); if (fs.existsSync(at)) return JSON.parse(fs.readFileSync(at, 'utf8'));
  try { const gj = fetchMap(bboxFromCenter(...e.at, 620), ['water', 'parks', 'roads', 'buildings'], { log: () => {} }), s = { ...sketch(gj, e.at), bytes: JSON.stringify(gj).length }; if (s.houses) fs.writeFileSync(at, JSON.stringify(s)); return s; } catch { return null; }
}
