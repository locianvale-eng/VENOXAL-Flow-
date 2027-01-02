// A whole city for shot.city and map.city. OpenStreetMap has few houses in many towns (one piece of Delhi: 796). Overture Maps puts the houses that
// Google and Microsoft found in satellite pictures next to them (the same piece: 14,192), free, no key. Where streets still have no houses at all,
// plain ones are made up beside them (marked "filled"), so that nothing looks empty from above.
import { execFileSync } from 'node:child_process';
import { openPMTiles } from './pmtiles.mjs';
import { estimateHeight, readTile, tilesOf } from './vectortiles.mjs';

const BUCKET = 'https://overturemaps-extras-us-west-2.s3.amazonaws.com', FREE = /^(ODbL|CDLA-Permissive|CC-BY-\d|CC0|PDDL|LicenseRef-Public-Domain)/i;
const text = (url) => execFileSync('curl', ['-sS', '--fail', '-m', '40', '--retry', '2', url], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
/** address of the newest buildings file: old ones are deleted after two months, so it is looked up each time */
export function newestOverture(read = text) { const all = [...read(`${BUCKET}/?list-type=2&prefix=tiles/&delimiter=/`).matchAll(/<Prefix>(tiles\/\d[^<]+\/)<\/Prefix>/g)].map((m) => m[1]).sort(); if (!all.length) throw new Error('Overture Maps lists no release'); return `${BUCKET}/${all.at(-1)}buildings.pmtiles`; }

const area2 = (r) => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };
const mid = (r) => { const m = r.slice(0, -1); return [m.reduce((a, p) => a + p[0], 0) / m.length, m.reduce((a, p) => a + p[1], 0) / m.length]; };
const inside = ([x, y], r) => { let c = false; for (let i = 0, j = r.length - 1; i < r.length; j = i++) if ((r[i][1] > y) !== (r[j][1] > y) && x < ((r[j][0] - r[i][0]) * (y - r[i][1])) / (r[j][1] - r[i][1]) + r[i][0]) c = !c; return c; };
/** one Overture tile -> buildings that are not from OpenStreetMap (those are in the map data already) */
export function overtureHouses({ z, x, y, data }) {
  const l = data && readTile(data).building, out = [], from = new Set(); if (!l) return { features: out, from }; const n = 2 ** z, E = l.extent, ll = ([px, py]) => [+(((x + px / E) / n) * 360 - 180).toFixed(7), +((Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / E)) / n))) * 180) / Math.PI).toFixed(7)];
  for (const f of l.features) {
    const t = f.tags, who = t['@geometry_source']; if (f.type !== 3 || who === 'OpenStreetMap' || t.is_underground) continue; let src = []; try { src = JSON.parse(t.sources ?? '[]'); } catch { continue; } if (!who || !src.length || !src.every((s) => FREE.test(s.license ?? ''))) continue;
    const r = f.parts[0]; if (!r || r.length < 4) continue; const [cx, cy] = mid(r); if (cx < 0 || cy < 0 || cx >= E || cy >= E) continue;   // a house on the edge belongs to the tile with its middle
    const mpu = (40075016.686 * Math.cos((ll([cx, cy])[1] * Math.PI) / 180)) / n / E, areaM2 = Math.abs(area2(r)) * mpu * mpu; if (areaM2 < 12) continue; const real = Number(t.height) || (Number(t.num_floors) || 0) * 3.2;
    from.add(who); out.push({ type: 'Feature', properties: { kind: 'building', height: real > 0 ? +real.toFixed(1) : estimateHeight({ areaM2, seed: x * 7 + y * 13 + cx * 0.37 + cy * 0.73 }), ...(real > 0 ? {} : { estimated: true }), src: 'overture' }, geometry: { type: 'Polygon', coordinates: [r.map(ll)] } });
  }
  return { features: out, from };
}

const WIDE = { motorway: 15, trunk: 13, primary: 12, secondary: 10, tertiary: 9, residential: 7, unclassified: 7, living_street: 5.5, service: 4, pedestrian: 7 }, LIVED = new Set(['residential', 'living_street', 'unclassified', 'tertiary', 'secondary', 'primary', 'pedestrian']);
/** metres round the middle of a box, and a grid of `step` metres over it */
function groundOf([w, s, e, n], step) {
  const lon = (w + e) / 2, lat = (s + n) / 2, kx = 111320 * Math.cos((lat * Math.PI) / 180), ky = 110574, X = ((e - w) * kx) / 2, Y = ((n - s) * ky) / 2, nx = Math.ceil((2 * X) / step), ny = Math.ceil((2 * Y) / step);
  return { nx, ny, X, Y, step, xy: ([a, b]) => [(a - lon) * kx, (b - lat) * ky], ll: ([x, y]) => [+(lon + x / kx).toFixed(7), +(lat + y / ky).toFixed(7)], cell: (x, y) => { const i = Math.floor((x + X) / step), j = Math.floor((y + Y) / step); return i < 0 || j < 0 || i >= nx || j >= ny ? -1 : j * nx + i; } };
}
/** fills the cells of a ring (metres), row by row */
function stamp(G, mark, rings, val = 1) {
  const ys = rings[0].map((p) => p[1]), j0 = Math.max(0, Math.floor((Math.min(...ys) + G.Y) / G.step)), j1 = Math.min(G.ny - 1, Math.floor((Math.max(...ys) + G.Y) / G.step));
  for (let j = j0; j <= j1; j++) { const y = (j + 0.5) * G.step - G.Y, xs = []; for (const r of rings) for (let i = 0, k = r.length - 1; i < r.length; k = i++) if ((r[i][1] > y) !== (r[k][1] > y)) xs.push(((r[k][0] - r[i][0]) * (y - r[i][1])) / (r[k][1] - r[i][1]) + r[i][0]); xs.sort((a, b) => a - b); for (let k = 0; k + 1 < xs.length; k += 2) { const a = Math.max(0, Math.round((xs[k] + G.X) / G.step)), b = Math.min(G.nx, Math.round((xs[k + 1] + G.X) / G.step)); if (b > a) mark.fill(val, j * G.nx + a, j * G.nx + b); } }
}
const rand = (...a) => { const s = Math.sin(a.reduce((q, v, i) => q + v * [12.9898, 78.233, 37.719, 9.131][i], 0)) * 43758.5453; return s - Math.floor(s); };
/** made-up houses in rows beside streets where the map data has none. Open land stays open: only where many streets lie close together, never in parks, water or on roads */
export function fillGaps(gj, bbox, { rows = 3 } = {}) {
  const G = groundOf(bbox, 2), full = new Uint8Array(G.nx * G.ny), B = groundOf(bbox, 50), near = new Float32Array(B.nx * B.ny), len = new Float32Array(B.nx * B.ny), roads = [], out = [];
  for (const f of gj.features) { const p = f.properties, g = f.geometry; if (g.type !== 'Polygon' || !['building', 'park', 'water'].includes(p.kind)) continue; const rings = g.coordinates.map((r) => r.map(G.xy)); stamp(G, full, rings); if (p.kind === 'building') { const c = B.cell(...mid(rings[0])); if (c >= 0) near[c] += Math.abs(area2(rings[0])); } }
  for (const f of gj.features) { if (f.properties.kind !== 'road' || f.geometry.type !== 'LineString') continue; const hw = f.properties.highway, w = WIDE[hw]; if (!w) continue; const p = f.geometry.coordinates.map(G.xy); roads.push({ p, w, hw, air: f.properties.brunnel });
    for (let i = 0; i + 1 < p.length; i++) { const [a, b] = [p[i], p[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]), r = w / 2 + 1; for (let s = 0; s <= l; s += 2) { const x = a[0] + ((b[0] - a[0]) * s) / (l || 1), y = a[1] + ((b[1] - a[1]) * s) / (l || 1); for (let u = -r; u <= r; u += 2) for (let v = -r; v <= r; v += 2) { const c = G.cell(x + u, y + v); if (c >= 0) full[c] = 1; } if (LIVED.has(hw)) { const c = B.cell(x, y); if (c >= 0) len[c] += 2; } } } }
  const sum = (m, x, y, k) => { let s = 0; for (let i = -k; i <= k; i++) for (let j = -k; j <= k; j++) { const c = B.cell(x + i * 50, y + j * 50); if (c >= 0) s += m[c]; } return s; };
  const box = (x, y, ux, uy, w, d) => [[-w / 2, 0], [w / 2, 0], [w / 2, d], [-w / 2, d]].map(([a, b]) => [x + ux * a - uy * b, y + uy * a + ux * b]), free = (q) => { for (let a = 0; a <= 4; a++) for (let b = 0; b <= 4; b++) { const [s, t] = [0.02 + a * 0.24, 0.02 + b * 0.24], c = G.cell(q[0][0] + (q[1][0] - q[0][0]) * s + (q[3][0] - q[0][0]) * t, q[0][1] + (q[1][1] - q[0][1]) * s + (q[3][1] - q[0][1]) * t); if (c < 0 || full[c]) return false; } return true; };
  for (let row = 0; row < rows; row++) for (const { p, w, hw, air } of roads) { if (!LIVED.has(hw) || air) continue;
    for (let i = 0; i + 1 < p.length; i++) { const [a, b] = [p[i], p[i + 1]], l = Math.hypot(b[0] - a[0], b[1] - a[1]); if (l < 9) continue; const ux = (b[0] - a[0]) / l, uy = (b[1] - a[1]) / l;
      for (const side of [1, -1]) for (let s = 4 + 3 * rand(a[0], a[1], side); s < l - 4;) { const r = rand(Math.round(a[0] + ux * s), Math.round(a[1] + uy * s), side, row), wide = 8 + 8 * r, deep = 9 + 6 * rand(r, s, row), off = w / 2 + 2.6 + row * 17, x = a[0] + ux * (s + wide / 2), y = a[1] + uy * (s + wide / 2); s += wide + (r > 0.7 ? 2.5 : 0.3);
        // empty all round (150 m: less than 2 % built), and a street net as thick as in a town
        if (sum(near, x, y, 1) > 450 || sum(len, x, y, 3) < 980) continue; const q = box(x - uy * side * off, y + ux * side * off, side * ux, side * uy, wide, deep); if (!free(q)) continue;
        stamp(G, full, [[...q, q[0]]]); const ring = [...q, q[0]].map(G.ll); out.push({ type: 'Feature', properties: { kind: 'building', height: +((r < 0.18 ? 4 : 6.5) + 7 * rand(s, r)).toFixed(1), estimated: true, filled: true }, geometry: { type: 'Polygon', coordinates: [ring] } }); } } }
  return out;
}
/** where houses stand close together they are higher: three to five floors instead of two */
function raise(houses, bbox) {
  const G = groundOf(bbox, 100), m2 = new Float32Array(G.nx * G.ny), at = houses.map((f) => { const r = f.geometry.coordinates[0].map(G.xy), c = G.cell(...mid(r)); if (c >= 0) m2[c] += Math.abs(area2(r)); return c; });
  houses.forEach((f, i) => { const p = f.properties; if (!p.estimated || p.filled || at[i] < 0) return; const k = Math.max(0, Math.min(1, (m2[at[i]] / 1e4 - 0.25) / 0.35)); p.height = +(p.height * (1 + 0.75 * k)).toFixed(1); });
}
/** the map data of a box with every house there is -> { gj, added, filled, whole }; whole false = Overture was away, do not keep it. Without Overture the city is filled all the same, `log` says so */
export function fullHouses(gj, bbox, { log = () => {}, open = () => openPMTiles(newestOverture()), fill = true } = {}) {
  const G = groundOf(bbox, 20), cells = new Map(), put = (ring, r) => { const xs = r.map((p) => p[0]), ys = r.map((p) => p[1]); for (let x = Math.min(...xs); x < Math.max(...xs) + 20; x += 20) for (let y = Math.min(...ys); y < Math.max(...ys) + 20; y += 20) { const k = `${Math.floor(x / 20)},${Math.floor(y / 20)}`; if (!cells.has(k)) cells.set(k, []); cells.get(k).push(r); } };
  const own = gj.features.filter((f) => f.properties.kind === 'building' && f.geometry.type === 'Polygon'); for (const f of own) put(f, f.geometry.coordinates[0].map(G.xy));
  const taken = (r) => { const c = mid(r); return [c, ...r.slice(0, -1).map((p) => [(p[0] + c[0] * 2) / 3, (p[1] + c[1] * 2) / 3])].some((q) => (cells.get(`${Math.floor(q[0] / 20)},${Math.floor(q[1] / 20)}`) ?? []).some((h) => inside(q, h))); };
  let more = [], from = new Set(), whole = true;
  try { const file = open(); for (const t of tilesOf(bbox)) { const r = overtureHouses({ ...t, data: file.tile(t.z, t.x, t.y) }); more.push(...r.features); r.from.forEach((x) => from.add(x)); } }
  catch (e) { whole = false; more = []; from = new Set(); log(`city: WARNING Overture Maps could not be read (${(String(e.stderr || '') || e.message).trim().split('\n').pop().slice(0, 120)}), more houses are made up`); }
  const [w, s, e, n] = bbox; more = more.filter((f) => { const r = f.geometry.coordinates[0], c = mid(r); return c[0] > w && c[0] < e && c[1] > s && c[1] < n && !taken(r.map(G.xy)); });
  raise([...own, ...more], bbox); const all = { ...gj, features: [...gj.features, ...more] }, made = fill ? fillGaps(all, bbox) : []; all.features.push(...made);
  if (more.length) all.buildings = [...from].sort(); all.filled = made.length; log(`city: ${own.length} houses in OpenStreetMap, ${more.length} more from Overture Maps${made.length ? `, ${made.length} made up where the data has none` : ''}`);
  return { gj: all, added: more.length, filled: made.length, whole };
}
/** the lines for the description of the video */
export function buildingCredits(from = []) {
  if (!from.length) return []; const name = (x) => (/8174931/.test(x) ? 'East Asian buildings (Shi et al., CC BY 4.0, doi.org/10.5281/zenodo.8174931)' : x); return [`Buildings: Overture Maps Foundation (ODbL) - overturemaps.org, with ${from.map(name).join(', ')}`];
}
