#!/usr/bin/env node
// Step 2 of the ready-made map pack (see build.sh): GeoJSON -> small TopoJSON with shared borders.
//   NODE_DEPS=/tmp/topo node scripts/maps/build-topo.mjs <geojson-dir>
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const req = createRequire(path.resolve(process.env.NODE_DEPS ?? '.', 'x.js'));
const { topology } = req('topojson-server'), { presimplify, simplify, quantile, filter, filterAttachedWeight, sphericalTriangleArea } = req('topojson-simplify'), { quantize } = req('topojson-client');
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), src = process.argv[2];
const read = (f) => JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
const out = (rel, topo) => { const f = path.join(root, rel); fs.mkdirSync(path.dirname(f), { recursive: true }); const s = JSON.stringify(topo); fs.writeFileSync(f, s); return (s.length / 1024).toFixed(0) + ' KB'; };
/** km2 = triangles smaller than this are dropped; every shape keeps at least its outline (small islands of a multi-part country may go) */
function make(objects, km2, q, dropIslandsKm2 = 0) {
  const sr = km2 / 6371 ** 2;
  let t = presimplify(topology(objects), sphericalTriangleArea);
  t = simplify(t, sr);
  if (dropIslandsKm2) t = filter(t, filterAttachedWeight(t, dropIslandsKm2 / 6371 ** 2, sphericalTriangleArea));
  return quantize(t, q);
}
const countries = read('countries.json');
console.log('world-low ', out('src/engine/maps/world-low.json', make({ countries }, 260, 2e4, 60)));
console.log('world-mid ', out('src/engine/maps/world-mid.json', make({ countries }, 14, 1e5, 4)));
console.log('world-hd  ', out('public/maps/world-hd.json', make({ countries }, 1.1, 1e6)));
const index = read('admin1-index.json'); let total = 0;
for (const a2 of Object.keys(index)) {
  const st = read(`admin1/${a2}.json`);
  // detail follows the size of the country, so India and Luxembourg both look sharp when they fill the frame
  const pts = []; const walk = (c) => (typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk)); st.features.forEach((f) => walk(f.geometry.coordinates));
  let y0 = 90, y1 = -90; for (const [, y] of pts) { y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const spanKm = Math.max(30, (y1 - y0) * 111), t = make({ states: st }, Math.min(9, (spanKm / 1500) ** 2 * 0.9), 1e5);
  total += Number(out(`public/maps/states/${a2}.json`, t).split(' ')[0]);
}
console.log('states    ', total, 'KB in', Object.keys(index).length, 'files; IN', (fs.statSync(path.join(root, 'public/maps/states/IN.json')).size / 1024).toFixed(0), 'KB');
fs.writeFileSync(path.join(root, 'src/engine/maps/state-names.json'), JSON.stringify(index));
console.log('water     ', out('public/maps/water.json', make({ lakes: read('lakes.json'), rivers: read('rivers.json') }, 3, 1e5)));
// cities: [name, lon, lat, country, population in thousands, capital, "other names"]
const cities = read('cities.json').filter((c) => c[4] >= 40000 || c[5]).map((c) => {
  const name = c[0].replace(/\s+/g, ' '), alt = [...new Set([c[6], ...c[7].split('|')].map((x) => x.replace(/\s+/g, ' ').trim()).filter((x) => x && x !== name && !/[?]| nh /.test(x)))].slice(0, 3).join('|');
  return [name, +c[1].toFixed(2), +c[2].toFixed(2), c[3], Math.round(c[4] / 1000), c[5], alt];
});
fs.writeFileSync(path.join(root, 'src/engine/maps/cities.json'), JSON.stringify(cities));
console.log('cities    ', cities.length, (fs.statSync(path.join(root, 'src/engine/maps/cities.json')).size / 1024).toFixed(0), 'KB');
