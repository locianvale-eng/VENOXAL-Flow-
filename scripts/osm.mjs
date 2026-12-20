#!/usr/bin/env node
// Fetch OpenStreetMap features for a bounding box into library/osm/<name>.geojson (needs overpass-api.de).
//   node scripts/osm.mjs fetch halifax --bbox -63.70,44.60,-63.50,44.70 --layers coast,buildings,roads
//   node scripts/osm.mjs list
// Use in a geo spec:  "osm": [{ "file": "halifax", "layer": "buildings", "color": "#ffffff", "alpha": 0.5, "t": 1.0 }]
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildQuery, toGeoJSON, OVERPASS } from './lib/osm.mjs';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dir = path.join(root, 'library/osm'); fs.mkdirSync(dir, { recursive: true });
const [cmd, name, ...rest] = process.argv.slice(2);
const flag = (n) => { const i = rest.indexOf('--' + n); return i >= 0 ? rest[i + 1] : undefined; };
if (cmd === 'list') { for (const f of fs.readdirSync(dir)) console.log(f, `${(fs.statSync(path.join(dir, f)).size / 1e6).toFixed(2)} MB`); }
else if (cmd === 'fetch' && name && flag('bbox')) {
  const bbox = flag('bbox').split(',').map(Number), layers = (flag('layers') ?? 'coast,buildings').split(',');
  if (bbox.length !== 4 || bbox.some(Number.isNaN)) { console.error('--bbox W,S,E,N'); process.exit(2); }
  if ((bbox[2] - bbox[0]) * (bbox[3] - bbox[1]) > 0.5) { console.error('bbox too large (> 0.5 deg²): use a city-sized box'); process.exit(2); }
  const q = buildQuery(bbox, layers), out = path.join(dir, `${name}.geojson`);
  const raw = execFileSync('curl', ['-sS', '--fail', '-m', '120', '--data-urlencode', `data=${q}`, process.env.OVERPASS_URL ?? OVERPASS], { maxBuffer: 1 << 30 }).toString();
  const gj = toGeoJSON(JSON.parse(raw)); fs.writeFileSync(out, JSON.stringify(gj));
  const by = {}; for (const f of gj.features) by[f.properties.kind] = (by[f.properties.kind] ?? 0) + 1;
  console.log(`saved ${path.relative(root, out)}: ${gj.features.length} features ${JSON.stringify(by)}\n${gj.attribution}`);
} else { console.error('usage: osm.mjs fetch <name> --bbox W,S,E,N [--layers coast,water,buildings,roads,borders,parks] | list'); process.exit(2); }
