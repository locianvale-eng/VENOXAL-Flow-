// OpenFreeMap vector tiles (OpenMapTiles layout, zoom 14) -> the same GeoJSON the Overpass route gives: buildings with a height,
// roads, water, parks. No key, no request limit. Data (c) OpenStreetMap contributors (ODbL), tiles by OpenFreeMap.
import { execFileSync } from 'node:child_process';
import zlib from 'node:zlib';

export const OPENFREEMAP = 'https://tiles.openfreemap.org/planet';
export const OFM_CREDIT = '© OpenStreetMap contributors (ODbL) — openstreetmap.org/copyright, OpenFreeMap © OpenMapTiles';
const Z = 14, MAX_TILES = 400;

/** minimal protobuf reader: calls f(field, value) for each field; bytes stay a view */
function pb(buf, f) {
  let i = 0;
  const varint = () => { let r = 0, m = 1, b; do { b = buf[i++]; r += (b & 127) * m; m *= 128; } while (b & 128); return r; };
  while (i < buf.length) {
    const k = varint(), type = k & 7, field = Math.floor(k / 8);
    if (type === 0) f(field, varint());
    else if (type === 1) { f(field, buf.readDoubleLE(i)); i += 8; }
    else if (type === 5) { f(field, buf.readFloatLE(i)); i += 4; }
    else if (type === 2) { const n = varint(); f(field, buf.subarray(i, i + n)); i += n; }
    else throw new Error(`vector tile: unknown field type ${type}`);
  }
}
const packed = (b) => { const out = []; let i = 0; while (i < b.length) { let r = 0, m = 1, c; do { c = b[i++]; r += (c & 127) * m; m *= 128; } while (c & 128); out.push(r); } return out; };
const zig = (n) => (n % 2 ? -(n + 1) / 2 : n / 2);

/** one Mapbox vector tile -> { layer: { extent, features: [{ type: 1|2|3, tags, parts: [[x, y], ...][] }] } } */
export function readTile(bytes) {
  const buf = bytes[0] === 0x1f && bytes[1] === 0x8b ? zlib.gunzipSync(bytes) : Buffer.from(bytes), layers = {};
  pb(buf, (f, layer) => {
    if (f !== 3) return;
    const keys = [], values = [], raw = []; let name = '', extent = 4096;
    pb(layer, (g, v) => {
      if (g === 1) name = v.toString('utf8'); else if (g === 2) raw.push(v); else if (g === 3) keys.push(v.toString('utf8')); else if (g === 5) extent = v;
      else if (g === 4) pb(v, (h, x) => values.push(h === 1 ? x.toString('utf8') : h === 6 ? zig(x) : h === 7 ? !!x : x));
    });
    layers[name] = { extent, features: raw.map((r) => {
      let type = 0, tags = {}, geom = [];
      pb(r, (h, v) => { if (h === 3) type = v; else if (h === 2) { const t = packed(v); for (let i = 0; i + 1 < t.length; i += 2) tags[keys[t[i]]] = values[t[i + 1]]; } else if (h === 4) geom = packed(v); });
      const parts = []; let x = 0, y = 0, cur = null;
      for (let i = 0; i < geom.length;) {
        const cmd = geom[i] & 7, n = geom[i] >> 3; i++;
        if (cmd === 7) { if (cur) cur.push([...cur[0]]); continue; }
        for (let k = 0; k < n; k++) { x += zig(geom[i++]); y += zig(geom[i++]); if (cmd === 1) parts.push(cur = [[x, y]]); else cur.push([x, y]); }
      }
      return { type, tags, parts };
    }) };
  });
  return layers;
}

const signed = (r) => { let a = 0; for (let i = 0; i + 1 < r.length; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1]; return a / 2; };

/** Height of a building without one, from its kind and the size of its footprint. The same building always gets the same height. */
export function estimateHeight({ type = '', areaM2 = 100, seed = 0 } = {}) {
  const near = { house: 7, detached: 7, residential: 9, apartments: 18, commercial: 15, office: 24, retail: 7, hotel: 26, industrial: 9, warehouse: 9, garage: 3, garages: 3, shed: 3, hut: 3, roof: 5, church: 16, cathedral: 32, mosque: 16, temple: 12, school: 10, hospital: 20, university: 14, train_station: 14, stadium: 28, hangar: 14, skyscraper: 120 }[String(type).toLowerCase()];
  const base = near ?? (areaM2 < 30 ? 3.2 : areaM2 < 150 ? 6.5 : areaM2 < 500 ? 9.5 : areaM2 < 2500 ? 13 : areaM2 < 8000 ? 11 : 9);
  const h = Math.abs(Math.sin(seed * 12.9898 + 4.1) * 43758.5453) % 1; return Math.round(base * (0.8 + 0.45 * h) * 10) / 10;
}

const ROAD = { minor: 'residential', busway: 'service', track: 'track', path: 'footway', raceway: 'service' };
/** vector tiles -> FeatureCollection like osm.mjs toGeoJSON; a building on a tile edge is taken from the tile that holds its middle */
export function tilesToGeoJSON(tiles, layers = ['buildings', 'roads', 'water', 'parks']) {
  const want = new Set(layers), features = [];
  for (const { z, x, y, data } of tiles) {
    const t = data ? readTile(data) : {}, n = 2 ** z;
    const add = (name, use) => { const l = t[name]; if (!l) return; const E = l.extent, ll = ([px, py]) => [((x + px / E) / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * (y + py / E)) / n))) * 180) / Math.PI].map((v) => +v.toFixed(7)); for (const f of l.features) use(f, ll, E); };
    // outer rings turn one way, holes the other
    const polys = (f, ll, props) => { const list = []; for (const r of f.parts) { if (r.length < 4) continue; if (signed(r) > 0 || !list.length) list.push([r]); else list.at(-1).push(r); } for (const p of list) { const pr = typeof props === 'function' ? props(p[0]) : props; if (pr) features.push({ type: 'Feature', properties: pr, geometry: { type: 'Polygon', coordinates: p.map((r) => r.map(ll)) } }); } };
    if (want.has('buildings')) add('building', (f, ll, E) => { if (f.type !== 3 || f.tags.hide_3d) return; polys(f, ll, (r) => {
      const m = r.slice(0, -1), cx = m.reduce((a, p) => a + p[0], 0) / m.length, cy = m.reduce((a, p) => a + p[1], 0) / m.length; if (cx < 0 || cy < 0 || cx >= E || cy >= E) return null;
      const lat = ll([cx, cy])[1], mpu = (40075016.686 * Math.cos((lat * Math.PI) / 180)) / n / E, areaM2 = Math.abs(signed(r)) * mpu * mpu, given = Number(f.tags.render_height) || 0, real = given === 5 && !Number(f.tags.render_min_height) ? 0 : given;   // the tiles say 5 where nobody entered a height
      return { kind: 'building', height: real > 0 ? real : estimateHeight({ type: f.tags.type ?? f.tags.class, areaM2, seed: x * 7 + y * 13 + cx * 0.37 + cy * 0.73 }), ...(real > 0 ? {} : { estimated: true }), ...(Number(f.tags.render_min_height) ? { minHeight: Number(f.tags.render_min_height) } : {}), ...(f.tags.colour ? { color: f.tags.colour } : {}) }; }); });
    if (want.has('roads')) add('transportation', (f, ll) => { const c = String(f.tags.class ?? ''); if (f.type !== 2 || f.tags.brunnel === 'tunnel' || /^(ferry|aerialway|pier)/.test(c)) return; const rail = /rail|transit/.test(c);
      for (const p of f.parts) if (p.length > 1) features.push({ type: 'Feature', properties: { kind: rail ? 'rail' : 'road', ...(rail ? {} : { highway: ROAD[c] ?? c }), ...(f.tags.brunnel ? { brunnel: f.tags.brunnel } : {}) }, geometry: { type: 'LineString', coordinates: p.map(ll) } }); });
    if (want.has('water')) add('water', (f, ll) => { if (f.type === 3 && f.tags.brunnel !== 'tunnel') polys(f, ll, { kind: 'water', class: f.tags.class }); });
    if (want.has('parks')) for (const l of ['landcover', 'landuse', 'park']) add(l, (f, ll) => { const c = f.tags.class; if (f.type === 3 && (l === 'park' || ['grass', 'wood', 'cemetery', 'pitch'].includes(c))) polys(f, ll, { kind: 'park', class: c }); });
  }
  return { type: 'FeatureCollection', features, attribution: OFM_CREDIT };
}

/** tiles covering a bbox [W,S,E,N] */
export function tilesOf([w, s, e, n], z = Z) {
  const N = 2 ** z, X = (l) => Math.floor(((l + 180) / 360) * N), Y = (l) => Math.floor(((1 - Math.asinh(Math.tan((l * Math.PI) / 180)) / Math.PI) / 2) * N), out = [];
  for (let x = X(w); x <= X(e); x++) for (let y = Y(n); y <= Y(s); y++) out.push({ z, x: ((x % N) + N) % N, y });
  return out;
}

/** tiles reach far past the box: keep what touches it or a small rim around it (fewer shapes for Blender) */
export function cropToBox(fc, [w, s, e, n], rim = 0.15) {
  const mx = Math.max((e - w) * rim, 0.001), my = Math.max((n - s) * rim, 0.001);
  const near = (f) => { let a = Infinity, b = Infinity, c = -Infinity, d = -Infinity; for (const [x, y] of f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates) { a = Math.min(a, x); b = Math.min(b, y); c = Math.max(c, x); d = Math.max(d, y); } return a <= e + mx && c >= w - mx && b <= n + my && d >= s - my; };
  return { ...fc, features: fc.features.filter(near) };
}

const curl = (url) => execFileSync('curl', ['-sS', '--fail', '--compressed', '-m', '40', '--retry', '2', url], { maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
/** buildings, roads, water and parks of a box; `get(url)` can be replaced in tests */
export function fetchVector(bbox, layers, get = curl) {
  const list = tilesOf(bbox); if (list.length > MAX_TILES) throw new Error(`area too large: ${list.length} tiles (at most ${MAX_TILES}, about 30 x 30 km). Use a smaller box.`);
  const url = JSON.parse(get(process.env.OPENFREEMAP_URL ?? OPENFREEMAP).toString()).tiles[0];   // the address has the date of the data in it
  return cropToBox(tilesToGeoJSON(list.map((t) => ({ ...t, data: get(url.replace('{z}', t.z).replace('{x}', t.x).replace('{y}', t.y)) })), layers), bbox);
}
