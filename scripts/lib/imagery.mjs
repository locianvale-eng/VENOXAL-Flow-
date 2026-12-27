// One table of map picture and height sources: licence, credit line and whether a monetised video may use them.
// Used by validate, render, qa, credits and pack. A source that is not here is refused.
import fs from 'node:fs'; import path from 'node:path'; import { fileURLToPath } from 'node:url';
import { closest } from './speccheck.mjs';

const EOX = (y) => `Sentinel-2 cloudless${y === 2016 ? '' : ' ' + y} - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${y})`;
const NC = Object.fromEntries([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => [`eox${y}`, { name: `EOX Sentinel-2 cloudless ${y}`, license: 'CC BY-NC-SA 4.0', commercial: false, credit: EOX(y), instead: 'use "eox" (2016 data, CC BY 4.0) or "s2"' }]));
export const IMAGERY = {
  eox: { name: 'EOX Sentinel-2 cloudless 2016', license: 'CC BY 4.0', commercial: true, credit: `${EOX(2016)} — CC BY 4.0` },
  ...NC,
  s2: { name: 'Sentinel-2 L2A (Copernicus, AWS Open Data)', license: 'Copernicus free and open data', commercial: true, credit: 'Contains modified Copernicus Sentinel data [year]; coasts: © ESA WorldCover project / Contains modified Copernicus Sentinel data (2021) processed by ESA WorldCover consortium (CC BY 4.0)' },
  landsat: { name: 'Landsat (USGS)', license: 'Public domain', commercial: true, credit: 'Landsat image courtesy of the U.S. Geological Survey' },
  blackmarble: { name: 'NASA Black Marble 2016 (city lights)', license: 'Public domain (NASA)', commercial: true, credit: 'City lights: NASA Black Marble, NASA EOSDIS GIBS' },
  gibs: { name: 'NASA GIBS', license: 'Public domain (NASA)', commercial: true, credit: 'Imagery: NASA EOSDIS GIBS' },
  usgs: { name: 'USGS The National Map aerial photos (United States)', license: 'Public domain (U.S. Geological Survey)', commercial: true, credit: 'Map services and data available from U.S. Geological Survey, National Geospatial Program' },
  naip: { name: 'NAIP aerial photos (United States)', license: 'Public domain (U.S. Department of Agriculture; https://www.usgs.gov/media/images/tnmcorps-naip-imagery-layer)', commercial: true, credit: 'Aerial photos: USDA Farm Production and Conservation - Business Center, Geospatial Enterprise Operations (NAIP)' },
  ne: { name: 'Natural Earth', license: 'Public domain', commercial: true, credit: 'Natural Earth' },
  terrarium: { name: 'Terrain tiles', license: 'Open data', commercial: true, credit: 'Terrain tiles: Mapzen/AWS Open Data (SRTM, GMTED, ETOPO1, NOAA and others)' },
  gebco: { name: 'GEBCO Grid (heights of the sea floor)', license: 'Public domain (https://www.gebco.net/data-products/gridded-bathymetry/terms-of-use)', commercial: true, credit: 'Sea floor: GEBCO Compilation Group (2020) GEBCO 2020 Grid, doi:10.5285/a29c5465-b138-234d-e053-6c86abc040b9' },
  psl: { name: 'NCEP/NCAR Reanalysis, average winds', license: 'Free to use, a mention is asked for (https://psl.noaa.gov/data/gridded/data.ncep.reanalysis.derived.html)', commercial: true, credit: 'Wind: NCEP/NCAR Reanalysis, NOAA PSL, Boulder, Colorado, USA (https://psl.noaa.gov)' },
  oscar: { name: 'OSCAR sea surface currents', license: 'May be used and redistributed for free (https://coastwatch.pfeg.noaa.gov/erddap/info/jplOscar/index.html)', commercial: true, credit: 'Sea currents: OSCAR, Earth & Space Research / NASA, through NOAA CoastWatch' },
  ghspop: { name: 'GHS-POP population grid', license: 'CC BY 4.0 (https://registry.opendata.aws/ghs-pop/)', commercial: true, credit: 'Population: GHS-POP R2023A, European Commission, Joint Research Centre, CC BY 4.0 (simplified)' },
  dem: { name: 'Terrain tiles', license: 'Open data', commercial: true, credit: 'Terrain tiles: Mapzen/AWS Open Data (SRTM, GMTED, ETOPO1, NOAA and others)' },
  eoxsim: { name: 'test tiles', license: 'test', commercial: true, credit: '' },
};
/** Hosts whose pictures may not be used in a rendered video on the free plan, whatever the link looks like. */
const REFUSED = [[/maptiler\.com|^maptiler/i, 'MapTiler'], [/(google(apis)?|gstatic|ggpht)\.com|^google/i, 'Google Maps/Earth'], [/arcgis(online)?\.com|esri|^arcgis/i, 'Esri/ArcGIS'], [/mapbox/i, 'Mapbox'], [/bing\.com|virtualearth/i, 'Bing']];

/** a ready-made map uses satellite pictures only where its camera comes close (see closeSource in mapScene.ts, LANDSAT_ZOOM in flightPath.ts) */
const closeMap = (s) => { const from = s.source === 'landsat' ? 5.4 : 8.6; return s.source !== false && s.view !== 'globe' && ((s.ride?.zoom ?? 0) > from || (s.camera ?? []).some((k) => (k.zoom ?? 0) + (k.closer ?? 0) > from)); };
/** data that map elements read */
const elementSources = (e) => ({ drain: ['gebco'], flood: [e?.kind === 'tsunami' ? 'gebco' : 'terrarium'], sun: e?.lights === false ? ['terrarium'] : ['terrarium', 'blackmarble'], block: ['terrarium'], flows: [e?.what === 'currents' ? 'oscar' : 'psl'], towers: ['ghspop'], photos: (e?.years ?? []).map((y) => `landsat${y?.year ?? y}`) })[e?.type] ?? [];
/** Every imagery source a job uses: [{where, source}] (geo basemaps, Blender drapes, links). */
export function imageryUsed(job) {
  const out = [];
  for (const [id, a] of Object.entries(job.assets ?? {})) {
    if (a.spec?.scene === 'map' && closeMap(a.spec)) out.push({ where: `assets.${id}`, source: a.spec.source ?? 's2' }, ...(a.spec.source === 'naip' ? [{ where: `assets.${id}`, source: 's2' }] : []));
    if (a.spec?.scene === 'map') for (const e of a.spec.elements ?? []) for (const s of elementSources(e)) out.push({ where: `assets.${id}`, source: s });
    const bm = a.spec?.basemap; if (bm?.source) out.push({ where: `assets.${id}`, source: bm.source });
    for (const u of [bm?.url, a.src]) if (typeof u === 'string' && /^https?:/.test(u)) out.push({ where: `assets.${id}`, source: u, link: true });
    for (const s of a.credits?.imagery ?? []) out.push({ where: `assets.${id}`, source: s });
    for (const o of a.spec?.objects ?? []) if (o?.kind === 'place') out.push({ where: `assets.${id}`, source: o.drape?.source ?? o.source ?? 's2' });
  }
  return out;
}
/** One line per source that must not be in a published video. */
export function imageryProblem(source, { link = false } = {}) {
  const r = REFUSED.find(([re]) => re.test(source));
  if (r) return `${r[1]} pictures are not allowed in a published video; use "eox", "s2" or a ready-made map`;
  if (link) return null;
  const s = IMAGERY[/^landsat\d{4}$/.test(source) ? 'landsat' : source];
  if (!s) { const near = closest(source, Object.keys(IMAGERY)); return `unknown map source "${source}"${near.length ? `, did you mean "${near[0]}"?` : ` (known: ${Object.keys(IMAGERY).filter((k) => IMAGERY[k].commercial && k !== 'eoxsim').join(', ')})`}`; }
  return s.commercial ? null : `${s.name} is ${s.license}: not allowed in a monetised video; ${s.instead}`;
}
export const imageryProblems = (job) => [...new Set(imageryUsed(job).flatMap(({ where, source, link }) => { const p = imageryProblem(source, { link }); return p ? [`${where}: ${p}`] : []; }))];
/** years of the satellite pictures a job shows; the reader takes pictures of the last three full years */
function yearsOf(job) {
  const pts = Object.values(job.assets ?? {}).flatMap((a) => [...(a.spec?.camera ?? [])].flatMap?.((k) => [k.center, k.at]) ?? []).filter((p) => Array.isArray(p) && typeof p[0] === 'number');
  const y = [...new Set(pts.flatMap(([lon, lat]) => s2Dates(lon, lat)).map((d) => d.slice(0, 4)))].sort(), now = new Date().getFullYear(); return y.length === pts.length && y.length ? y.join(', ') : `${now - 3}-${now - 1}`;
}
export const imageryCredits = (job) => [...new Set(imageryUsed(job).filter((x) => !x.link).map((x) => IMAGERY[/^landsat\d{4}$/.test(x.source) ? 'landsat' : x.source]?.credit).filter(Boolean))].map((c) => (c.includes('[year]') ? c.replace('[year]', yearsOf(job)) : c));

/** Real size of one picture dot in metres. */
export const METRES = { s2: 10, eox: 10, usgs: 1, naip: 0.6, landsat: 30, gibs: 500 };
/** Closest zoom at which a source still looks sharp on a 1080 px wide video: one picture dot covers at most 2 screen dots. */
export function sharpZoom(source, lat) {
  const top = { usgs: 17, naip: 18.4 }[source] ?? 99, m = METRES[source]; if (!m) return 99;
  return Math.floor(Math.min(top, Math.log2((156543.03 * Math.cos((lat * Math.PI) / 180) * 2) / m)) * 10) / 10;
}
/** Rough outline of where the USGS photos exist (48 states, Hawaii, Puerto Rico; NAIP has only some of the islands; most of Alaska is in neither). */
const US = [[-124.8, 24.4, -66.9, 49.4], [-160.3, 18.9, -154.8, 22.3], [-67.3, 17.9, -65.2, 18.6]];
/** Sources for a point, best first. */
export function sourcesAt(lon, lat, { inUS = true } = {}) {
  const us = inUS && US.some((b) => lon >= b[0] && lon <= b[2] && lat >= b[1] && lat <= b[3]);
  return [...(us ? ['naip', 'usgs'] : []), ...(lat > 82.7 || lat < -80 ? ['landsat', 'gibs'] : ['s2', 'eox'])];
}
/** Camera keys of a satellite scene that come closer than its pictures are sharp. */
export function tooClose(spec, where = 'spec') {
  const src = spec?.basemap?.source; if (!['s2', 'landsat', 'usgs', 'gibs'].includes(src) || spec.inserts?.length || spec.basemap.blurOk) return [];
  return (spec.camera ?? []).flatMap((k, i) => { const lat = Array.isArray(k.center) ? k.center[1] : 0, z = sharpZoom(src, lat); return (k.zoom ?? 0) > z + 0.05 ? [`${where}.camera[${i}]: zoom ${k.zoom} is closer than these pictures are sharp ("${src}": ${METRES[src]} m per dot, at most zoom ${z} here). Stop at ${z} and go on with a 3D scene of the place, or run: node scripts/imagery.mjs check "<place>"`] : []; });
}

/** Sentinel-2 square of a point (100 km military grid), the same sum as in s2_tiles.py */
export function s2Square(lon, lat) {
  lon = ((((lon + 180) % 360) + 360) % 360) - 180; const r = Math.PI / 180; let zone = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3 && lon < 12) zone = 32; if (lat >= 72 && lat < 84 && lon >= 0 && lon < 42) zone = lon < 9 ? 31 : lon < 21 ? 33 : lon < 33 ? 35 : 37;
  const band = 'CDEFGHJKLMNPQRSTUVWX'[Math.min(19, Math.max(0, Math.floor((lat + 80) / 8)))], a = 6378137, f = 1 / 298.257223563, e2 = f * (2 - f), ep = e2 / (1 - e2), k0 = 0.9996, p = lat * r, l = (lon - (zone * 6 - 183)) * r;
  const N = a / Math.sqrt(1 - e2 * Math.sin(p) ** 2), T = Math.tan(p) ** 2, C = ep * Math.cos(p) ** 2, A = l * Math.cos(p);
  const M = a * ((1 - e2 / 4 - (3 * e2 ** 2) / 64 - (5 * e2 ** 3) / 256) * p - ((3 * e2) / 8 + (3 * e2 ** 2) / 32 + (45 * e2 ** 3) / 1024) * Math.sin(2 * p) + ((15 * e2 ** 2) / 256 + (45 * e2 ** 3) / 1024) * Math.sin(4 * p) - ((35 * e2 ** 3) / 3072) * Math.sin(6 * p));
  const x = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep) * A ** 5) / 120) + 500000, y = k0 * (M + N * Math.tan(p) * ((A * A) / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24)) + (lat >= 0 ? 0 : 1e7);
  return `${zone}${band}${['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'][(zone - 1) % 3][Math.min(7, Math.max(0, Math.floor(x / 1e5) - 1))]}${'ABCDEFGHJKLMNPQRSTUV'[(((Math.floor(y / 1e5) + (zone % 2 ? 0 : 5)) % 20) + 20) % 20]}`;
}
const scenesDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../library/tiles/s2/scenes');
/** days on which the pictures of a point were taken (after they were read once) */
export function s2Dates(lon, lat, dir = scenesDir) { const f = path.join(dir, `${s2Square(lon, lat)}.json`); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')).slice(0, 1).map((i) => i.date) : []; }
