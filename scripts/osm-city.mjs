#!/usr/bin/env node
// One-command Real City 3D builder for headless Blender & Zoom transitions.
//   node scripts/osm-city.mjs presets
//   node scripts/osm-city.mjs fetch los-angeles [--glb]
//   node scripts/osm-city.mjs fetch custom --lat 34.05 --lon -118.25 --radius 600 [--glb]
//   node scripts/osm-city.mjs bake library/osm/los-angeles.geojson --out library/media/model3d/city-los-angeles.glb
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CITY_PRESETS, fetchCityGeoJSON, buildSampleCityGeoJSON, bakeCityGlb } from './lib/osm3d.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, name, ...rest] = process.argv.slice(2);
const flag = (k) => { const i = rest.indexOf('--' + k); return i >= 0 ? rest[i + 1] : undefined; };
const has = (k) => rest.includes('--' + k);

if (cmd === 'presets') {
  for (const [k, v] of Object.entries(CITY_PRESETS)) {
    console.log(`${k.padEnd(16)} ${v.label} (${v.lat}, ${v.lon}, r=${v.radiusM}m)`);
  }
} else if (cmd === 'fetch' && name) {
  const key = name.toLowerCase().replace(/[^a-z0-9-_]+/g, '-');
  let info;
  if (has('offline-sample')) {
    const preset = CITY_PRESETS[key] ?? { lon: Number(flag('lon') ?? -118.2518), lat: Number(flag('lat') ?? 34.0489) };
    const gj = buildSampleCityGeoJSON(preset.lon, preset.lat);
    const out = path.join(root, 'library/osm', `${key}.geojson`);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(gj));
    info = { name: key, file: out, features: gj.features.length, attribution: gj.attribution };
  } else {
    const bbox = flag('bbox') ? flag('bbox').split(',').map(Number) : undefined;
    info = fetchCityGeoJSON({ name: key, bbox, lat: flag('lat'), lon: flag('lon'), radiusM: Number(flag('radius') ?? 600) });
  }
  console.log(`saved ${path.relative(root, info.file)} (${info.features} features)`);
  if (has('glb')) {
    const glb = flag('out') ?? path.join(root, 'library/media/model3d', `city-${key}.glb`);
    bakeCityGlb(info.file, glb);
    console.log(`baked 3D city GLB -> ${path.relative(root, glb)}`);
  }
} else if (cmd === 'bake' && name) {
  const inFile = path.resolve(name);
  const base = path.basename(inFile, path.extname(inFile));
  const glb = flag('out') ?? path.join(root, 'library/media/model3d', `city-${base}.glb`);
  bakeCityGlb(inFile, glb);
  console.log(`baked 3D city GLB -> ${path.relative(root, glb)}`);
} else {
  console.error('usage: osm-city.mjs presets | fetch <city> [--lat .. --lon .. --radius 600 | --bbox W,S,E,N | --offline-sample] [--glb] | bake <file.geojson|file.osm> [--out city.glb]');
  process.exit(2);
}
