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
} else { console.error('usage: geo.ts find <country> | frame "<c1,c2,...>" [--aspect 1.777]'); process.exit(2); }
