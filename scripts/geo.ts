// Helpers so Claude never guesses map numbers.   npx tsx scripts/geo.ts find "USA"   |   frame "India,China" [--aspect 1.777]
import { findCountry, frameCountries, centroidOf, countryName, suggestCountries } from '../src/engine/geoData';
const [cmd, arg, ...rest] = process.argv.slice(2);
if (cmd === 'find' && arg) {
  const c = findCountry(arg);
  if (!c) { console.log(`not found. Did you mean: ${suggestCountries(arg).join(', ') || '-'}`); process.exit(1); }
  const [lon, lat] = centroidOf(c.feature);
  console.log(JSON.stringify({ name: c.feature.properties.name, short: countryName(c.alpha2, 'en', c.feature.properties.name), hindi: countryName(c.alpha2, 'hi', ''), alpha2: c.alpha2, centroid: [+lon.toFixed(2), +lat.toFixed(2)] }));
} else if (cmd === 'frame' && arg) {
  const i = rest.indexOf('--aspect'); const aspect = i >= 0 ? Number(rest[i + 1]) : 16 / 9;
  const f = frameCountries(arg.split(',').map((s) => s.trim()), aspect);
  console.log(JSON.stringify({ center: f.center.map((n) => +n.toFixed(2)), zoom: +f.zoom.toFixed(2) }));
} else if (cmd === 'osm' && arg) {
  // node --import tsx scripts/geo.ts osm "Sable Island" [--bbox W,S,E,N] [--layers coast,buildings] [--radius 0.05]
  const { execFileSync } = await import('node:child_process');
  const fs = await import('node:fs'), path = await import('node:path');
  const { buildQuery, toGeoJSON, OVERPASS } = await import('./lib/osm.mjs');
  const flag = (n: string) => { const i = rest.indexOf('--' + n); return i >= 0 ? rest[i + 1] : undefined; };
  let bbox = flag('bbox')?.split(',').map(Number);
  if (!bbox) {
    const q = encodeURIComponent(arg);
    const raw = execFileSync('curl', ['-sS', '--fail', '-m', '30', '-A', 'venoxal-flow/1.0', `https://nominatim.openstreetmap.org/search?q=${q}&format=json&limit=1`]).toString();
    const hit = JSON.parse(raw)[0];
    if (!hit) { console.error(`place "${arg}" not found (try --bbox W,S,E,N)`); process.exit(1); }
    const r = Number(flag('radius') ?? 0.05), lon = Number(hit.lon), lat = Number(hit.lat);
    const bb = hit.boundingbox?.map(Number); // S,N,W,E
    bbox = bb && (bb[1] - bb[0]) * (bb[3] - bb[2]) < 0.4 ? [bb[2], bb[0], bb[3], bb[1]] : [lon - r, lat - r, lon + r, lat + r];
  }
  const layers = (flag('layers') ?? 'coast,buildings').split(',');
  const name = (flag('name') ?? arg).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  const out = path.join(path.dirname(new URL(import.meta.url).pathname), '../library/osm'); fs.mkdirSync(out, { recursive: true });
  let body = '';
  try { body = execFileSync('curl', ['-sS', '--fail', '-m', '120', '--data-urlencode', `data=${buildQuery(bbox as [number, number, number, number], layers)}`, process.env.OVERPASS_URL ?? OVERPASS], { maxBuffer: 1 << 30, stdio: ['ignore', 'pipe', 'pipe'] }).toString(); } catch (e) { console.error(`Overpass request failed (${process.env.OVERPASS_URL ?? OVERPASS}): ${String((e as Error).message).split('\n')[0]}\nNeeds internet access to overpass-api.de (set OVERPASS_URL for a mirror).`); process.exit(1); }
  const gj = toGeoJSON(JSON.parse(body)); fs.writeFileSync(path.join(out, `${name}.geojson`), JSON.stringify(gj));
  const by: Record<string, number> = {}; for (const f of gj.features) by[f.properties.kind] = (by[f.properties.kind] ?? 0) + 1;
  console.log(`saved library/osm/${name}.geojson  bbox=${bbox.map((n) => +n.toFixed(4))}  ${gj.features.length} features ${JSON.stringify(by)}`);
  console.log(`use in a geo spec:  "osm": [{ "file": "${name}", "layer": "coast" }, { "file": "${name}", "layer": "buildings", "rise": true }]\n${gj.attribution}`);
} else { console.error('usage: geo.ts osm "<place>" [--bbox W,S,E,N] [--layers coast,buildings,roads] | find <country> | frame "<c1,c2,...>" [--aspect 1.777]'); process.exit(2); }
