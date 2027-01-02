// Checks hand-written "geo" and "blender" specs before anything is downloaded or rendered: unknown countries, misspelled keys and
// camera targets that do not exist, each with a "did you mean".
// The known keys are read from the renderers' own source, so this list can never be out of date.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

import { tooClose } from './imagery.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const memo = (fn) => { let v; return () => (v ??= fn()); };
/** keys with free text or data inside, never looked into */
const DATA = new Set(['data', 'geojson', 'properties', 'geometry', 'features', 'urls', 'credits', '_comment', 'after', 'parts']);
/** always fine: notes, spoken-word cues, and the fog of the browser 3D scenes that Blender does not use */
const FREE = new Set(['word', 'occ', 'offset', 'fog', 'near', 'far', 'comment', 'note', 'notes', 'description', 'id', 'title']);

const geoKeys = memo(() => {
  const src = ['geoRenderer', 'geoData', 'mapSprites', 'mapOverlays', 'mapModels', 'mapCamera', 'tileRenderer', 'seaMask', 'labelAnchor'].map((f) => { try { return read(`src/engine/${f}.ts`); } catch { return ''; } }).join('\n') + read('scripts/lib/renderer.mjs') + read('scripts/geo.ts');
  return new Set([...src.matchAll(/(?<![\w$])([A-Za-z_]\w*)\??\s*:/g), ...src.matchAll(/\.([A-Za-z_]\w*)/g)].map((m) => m[1]));
});
const blenderKeys = memo(() => {
  const py = read('scripts/blender/render3d.py') + read('scripts/blender/cutaway.py') + read('scripts/blender/shots.py') + read('scripts/blender/tunnel.py') + read('scripts/blender/build.py') + read('scripts/blender/city.py'), js = read('scripts/blender.mjs') + read('scripts/lib/place.mjs') + read('scripts/lib/cityview.mjs') + read('scripts/lib/library.mjs');
  return new Set([...py.matchAll(/(?:\.get\(|\[|\bin \(?|, )\s*['"]([A-Za-z_]\w*)['"]/g), ...py.matchAll(/['"]([A-Za-z_]\w*)['"]\s+(?:not )?in\b/g), ...js.matchAll(/\.([A-Za-z_]\w*)/g)].map((m) => m[1]));
});
function distance(a, b) {
  let p = Array.from({ length: b.length + 1 }, (_, j) => j), pp = p;   // two swapped letters count as one mistake
  for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1), i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1] ? pp[j - 2] + 1 : Infinity); pp = p; p = r; }
  return p[b.length];
}
export function closest(word, list, n = 3) {
  const w = word.toLowerCase();
  return [...new Set(list)].map((x) => [x, distance(w, x.toLowerCase())]).filter(([x, d]) => d <= Math.max(1, Math.floor(Math.max(w.length, x.length) / 3))).sort((a, b) => a[1] - b[1]).slice(0, n).map(([x]) => x);
}
function keyProblems(spec, known, where) {
  const out = [];
  const visit = (v, at) => {
    if (Array.isArray(v)) { if (v.length > 400) return; v.forEach((x, i) => visit(x, `${at}[${i}]`)); return; }
    if (!v || typeof v !== 'object') return;
    for (const [k, x] of Object.entries(v)) {
      if (k.startsWith('_') || DATA.has(k)) continue;
      if (!known.has(k) && !FREE.has(k)) { const near = closest(k, [...known].filter((y) => y.length > 2)); out.push(`${at}: unknown key "${k}"${near.length ? `, did you mean ${near.map((y) => `"${y}"`).join(' or ')}?` : ''}`); }
      visit(x, `${at}.${k}`);
    }
  };
  visit(spec, where);
  return out;
}

const countries = memo(() => {
  const iso = createRequire(import.meta.url)('i18n-iso-countries'), req = createRequire(import.meta.url);
  for (const l of ['en', 'hi']) iso.registerLocale(req(`i18n-iso-countries/langs/${l}.json`));
  const aliases = JSON.parse(read('src/engine/maps/country-aliases.json'));
  const world = JSON.parse(read('src/engine/maps/world-mid.json')).objects.countries.geometries.map((g) => g.properties.name);
  return { iso, aliases, world };
});
/** Same rules as findCountry() in src/engine/geoData.ts. */
export function knownCountry(q) {
  const { iso, aliases, world } = countries(), n = q.trim().toLowerCase().replace(/\s+/g, ' ');
  return !!(aliases[n] || (/^[a-z]{2}$/.test(n) && iso.alpha2ToNumeric(n.toUpperCase())) || (/^[a-z]{3}$/.test(n) && iso.alpha3ToAlpha2(n.toUpperCase()))
    || iso.getAlpha2Code(q.trim(), 'en') || iso.getAlpha2Code(q.trim(), 'hi') || world.some((w) => w.toLowerCase().startsWith(n)));
}
function placeProblem(q, at) {
  if (typeof q !== 'string' || /^-?\d/.test(q) || knownCountry(q)) return [];
  const { iso, world, aliases } = countries(), near = closest(q, [...world, ...Object.values(iso.getNames('en')), ...Object.keys(aliases)]);
  return [`${at}: unknown country "${q}"${near.length ? `, did you mean ${near.map((y) => `"${y}"`).join(' or ')}?` : ' (cities need [longitude, latitude])'}`];
}

export function geoSpecProblems(spec, where = 'spec') {
  if (!spec || typeof spec !== 'object') return [`${where}: needs an object`];
  const list = (k) => (Array.isArray(spec[k]) ? spec[k] : []);
  return [...keyProblems(spec, geoKeys(), where), ...tooClose(spec, where),
    ...list('countries').flatMap((c, i) => placeProblem(c?.name, `${where}.countries[${i}]`)), ...list('pins').flatMap((c, i) => placeProblem(c?.at, `${where}.pins[${i}]`)),
    ...list('labels').flatMap((c, i) => placeProblem(c?.at, `${where}.labels[${i}]`)), ...list('camera').flatMap((c, i) => placeProblem(c?.center, `${where}.camera[${i}]`)),
    ...list('routes').flatMap((r, i) => (r?.points ?? []).flatMap((p, j) => placeProblem(p, `${where}.routes[${i}].points[${j}]`)))];
}
export function blenderSpecProblems(spec, where = 'spec') {
  if (spec?.engine === 'film') return [];   // checked by film.ts
  if (!spec || typeof spec !== 'object') return [`${where}: needs an object`];
  const out = keyProblems(spec, blenderKeys(), where), names = (Array.isArray(spec.objects) ? spec.objects : []).flatMap((o) => [o?.name, ...(o?.build?.things ?? []).map((q) => q.name)]).filter(Boolean);
  const keys = Array.isArray(spec.camera) ? spec.camera : spec.camera?.keys ?? [];
  keys.forEach((k, i) => { const f = k?.orbit?.target?.follow; if (typeof f === 'string' && names.length && !names.includes(f)) { const near = closest(f, names); out.push(`${where}.camera[${i}]: follows "${f}", but no object has that "name" (${near.length ? `did you mean "${near[0]}"?` : `names: ${names.join(', ')}`})`); } });
  return out;
}
