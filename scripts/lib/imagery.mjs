// One table of map picture and height sources: licence, credit line and whether a monetised video may use them.
// Used by validate, render, qa, credits and pack. A source that is not here is refused.
import { closest } from './speccheck.mjs';

const EOX = (y) => `Sentinel-2 cloudless${y === 2016 ? '' : ' ' + y} - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data ${y})`;
const NC = Object.fromEntries([2018, 2019, 2020, 2021, 2022, 2023, 2024, 2025].map((y) => [`eox${y}`, { name: `EOX Sentinel-2 cloudless ${y}`, license: 'CC BY-NC-SA 4.0', commercial: false, credit: EOX(y), instead: 'use "eox" (2016 data, CC BY 4.0) or "s2"' }]));
export const IMAGERY = {
  eox: { name: 'EOX Sentinel-2 cloudless 2016', license: 'CC BY 4.0', commercial: true, credit: `${EOX(2016)} — CC BY 4.0` },
  ...NC,
  s2: { name: 'Sentinel-2 L2A (Copernicus, AWS Open Data)', license: 'Copernicus free and open data', commercial: true, credit: 'Contains modified Copernicus Sentinel data [year]' },
  landsat: { name: 'Landsat (USGS)', license: 'Public domain', commercial: true, credit: 'Landsat image courtesy of the U.S. Geological Survey' },
  gibs: { name: 'NASA GIBS', license: 'Public domain (NASA)', commercial: true, credit: 'Imagery: NASA EOSDIS GIBS' },
  ne: { name: 'Natural Earth', license: 'Public domain', commercial: true, credit: 'Natural Earth' },
  terrarium: { name: 'Terrain tiles', license: 'Open data', commercial: true, credit: 'Terrain tiles: Mapzen/AWS Open Data (SRTM, GMTED, ETOPO1, NOAA and others)' },
  dem: { name: 'Terrain tiles', license: 'Open data', commercial: true, credit: 'Terrain tiles: Mapzen/AWS Open Data (SRTM, GMTED, ETOPO1, NOAA and others)' },
  eoxsim: { name: 'test tiles', license: 'test', commercial: true, credit: '' },
};
/** Hosts whose pictures may not be used in a rendered video on the free plan, whatever the link looks like. */
const REFUSED = [[/maptiler\.com|^maptiler/i, 'MapTiler'], [/(google(apis)?|gstatic|ggpht)\.com|^google/i, 'Google Maps/Earth'], [/arcgis(online)?\.com|esri|^arcgis/i, 'Esri/ArcGIS'], [/mapbox/i, 'Mapbox'], [/bing\.com|virtualearth/i, 'Bing']];

/** Every imagery source a job uses: [{where, source}] (geo basemaps, Blender drapes, links). */
export function imageryUsed(job) {
  const out = [];
  for (const [id, a] of Object.entries(job.assets ?? {})) {
    const bm = a.spec?.basemap; if (bm?.source) out.push({ where: `assets.${id}`, source: bm.source });
    for (const u of [bm?.url, a.src]) if (typeof u === 'string' && /^https?:/.test(u)) out.push({ where: `assets.${id}`, source: u, link: true });
    for (const s of a.credits?.imagery ?? []) out.push({ where: `assets.${id}`, source: s });
    for (const o of a.spec?.objects ?? []) if (o?.kind === 'place') out.push({ where: `assets.${id}`, source: o.drape?.source ?? o.source ?? 'eox' });
  }
  return out;
}
/** One line per source that must not be in a published video. */
export function imageryProblem(source, { link = false } = {}) {
  const r = REFUSED.find(([re]) => re.test(source));
  if (r) return `${r[1]} pictures are not allowed in a published video; use "eox", "s2" or a ready-made map`;
  if (link) return null;
  const s = IMAGERY[source];
  if (!s) { const near = closest(source, Object.keys(IMAGERY)); return `unknown map source "${source}"${near.length ? `, did you mean "${near[0]}"?` : ` (known: ${Object.keys(IMAGERY).filter((k) => IMAGERY[k].commercial && k !== 'eoxsim').join(', ')})`}`; }
  return s.commercial ? null : `${s.name} is ${s.license}: not allowed in a monetised video; ${s.instead}`;
}
export const imageryProblems = (job) => [...new Set(imageryUsed(job).flatMap(({ where, source, link }) => { const p = imageryProblem(source, { link }); return p ? [`${where}: ${p}`] : []; }))];
export const imageryCredits = (job) => [...new Set(imageryUsed(job).filter((x) => !x.link).map((x) => IMAGERY[x.source]?.credit).filter(Boolean))];
