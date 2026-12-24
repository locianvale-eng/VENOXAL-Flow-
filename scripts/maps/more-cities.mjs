// Extra towns and English names for the place search, from GeoNames (CC BY 4.0, https://www.geonames.org) through the npm package "all-the-cities".
//   npm i all-the-cities (in any folder) ; node scripts/maps/more-cities.mjs <folder>/node_modules/all-the-cities
// The country of a town is the one whose shape on OUR map holds it, so India's official borders stay as they are everywhere.
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module';
import { feature } from 'topojson-client'; import { geoBounds, geoContains } from 'd3-geo';
const all = createRequire(import.meta.url)(path.resolve(process.argv[2])), M = 'src/engine/maps';
const cities = JSON.parse(fs.readFileSync(`${M}/cities.json`)), topo = JSON.parse(fs.readFileSync('public/maps/world-hd.json'));
const areas = feature(topo, topo.objects.countries).features.map((f) => ({ f, b: geoBounds(f) }));
const key = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const km = (a, b, c, d) => Math.hypot((a - c) * Math.cos(b * Math.PI / 180), b - d) * 111.2;
const home = (x, y, dflt) => { for (const { f, b } of areas) if (y >= b[0][1] - 0.01 && y <= b[1][1] + 0.01 && (b[0][0] > b[1][0] || (x >= b[0][0] - 0.01 && x <= b[1][0] + 0.01)) && geoContains(f, [x, y])) return f.properties.a2 ?? dflt; return dflt; };
const grid = new Map(), cell = (x, y) => `${Math.round(x)},${Math.round(y)}`; cities.forEach((c) => { const k = cell(c[1], c[2]); grid.set(k, [...(grid.get(k) ?? []), c]); });
const near = (x, y) => [-1, 0, 1].flatMap((i) => [-1, 0, 1].flatMap((j) => grid.get(cell(x + i, y + j)) ?? []));
const more = [], en = {}, best = new Map();
for (const c of all) {
  const [x, y] = c.loc.coordinates, main = ['PPLC', 'PPLA', 'PPLG'].includes(c.featureCode); if (c.featureCode === 'PPLX' || !(main || c.population >= (c.country === 'IN' ? 15000 : 30000))) continue;
  const n = near(x, y).map((q) => ({ q, d: km(q[1], q[2], x, y) })), same = n.find((o) => o.d < 40 && [o.q[0], ...o.q[6].split('|')].some((s) => key(s) === key(c.name))); if (same) continue;
  const twin = n.filter((o) => o.d < 9 && c.population / 1000 > o.q[4] * 0.35 && c.population / 1000 < o.q[4] * 2.8).sort((a, b) => a.d - b.d)[0];
  if (twin) { const k = `${twin.q[0]}|${twin.q[3]}`; if (!best.has(k) || best.get(k) < c.population) { best.set(k, c.population); en[k] = c.name; } continue; }
  more.push([c.name, +x.toFixed(2), +y.toFixed(2), home(x, y, c.country), Math.round(c.population / 1000), c.featureCode === 'PPLC' ? 1 : 0]);
}
more.sort((a, b) => b[4] - a[4]); fs.writeFileSync(`${M}/cities-more.json`, JSON.stringify(more)); fs.writeFileSync(`${M}/cities-en.json`, JSON.stringify(en));
console.log(more.length, 'towns,', Object.keys(en).length, 'English names');
