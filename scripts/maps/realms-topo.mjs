#!/usr/bin/env node
// Old borders, step 2 (see realms.sh): one small TopoJSON per realm (its versions share their lines) and the list of names and years.
//   NODE_DEPS=/tmp/topo node scripts/maps/realms-topo.mjs <dir of realms.py> [part/of]
import fs from 'node:fs'; import path from 'node:path'; import { createRequire } from 'node:module'; import { fileURLToPath } from 'node:url';
const req = createRequire(path.resolve(process.env.NODE_DEPS ?? '.', 'x.js'));
const { topology } = req('topojson-server'), { presimplify, simplify, filter, filterAttachedWeight, sphericalTriangleArea } = req('topojson-simplify'), { quantize } = req('topojson-client');
if (process.argv[2] === '--index') { // step 3: the parts of the list into one file
  const dir = process.argv[3], all = Object.assign({}, ...fs.readdirSync(dir).filter((f) => /^index-\d+\.part$/.test(f)).map((f) => JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'))));
  const f = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../src/engine/maps/realms.json'); fs.writeFileSync(f, JSON.stringify(Object.fromEntries(Object.entries(all).sort()))); console.log(Object.keys(all).length, 'realms in', f); process.exit(0);
}
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..'), src = process.argv[2], out = path.join(root, 'public/maps/realms'); fs.mkdirSync(out, { recursive: true });
const [part, of] = (process.argv[3] ?? '0/1').split('/').map(Number), index = {}; let total = 0;
fs.readdirSync(src).filter((f) => f.endsWith('.json')).sort().forEach((f, i) => {
  if (i % of !== part) return; const j = JSON.parse(fs.readFileSync(path.join(src, f), 'utf8')), big = Math.max(...j.features.map((x) => x.properties.km2));
  // detail follows the size: Luxembourg and the Mongol Empire both look sharp when they fill the frame
  const km2 = Math.max(0.5, Math.min(90, big / 40000)); let t = simplify(presimplify(topology({ v: j }), sphericalTriangleArea), km2 / 6371 ** 2); t = filter(t, filterAttachedWeight(t, (km2 * 3) / 6371 ** 2, sphericalTriangleArea));
  t = quantize(t, Math.max(4000, Math.min(1e5, Math.round(Math.max(t.bbox[2] - t.bbox[0], t.bbox[3] - t.bbox[1]) / 0.008))));
  const s = JSON.stringify(t); total += s.length; fs.writeFileSync(path.join(out, f), s);
  index[f.slice(0, -5)] = [j.name, big, j.features.flatMap((x) => [x.properties.from, x.properties.to])];
});
fs.writeFileSync(path.join(src, `../index-${part}.part`), JSON.stringify(index)); console.log(part, Object.keys(index).length, 'realms', (total / 1e6).toFixed(1), 'MB');
