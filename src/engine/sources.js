// Imagery sources shared by the browser renderer (TS imports this file) and the node CLI (scripts/lib/tiles.mjs).
// A geo spec basemap is one of:
//   {"source":"eox"}                                              plain XYZ source
//   {"source":"gibs","layer":"MODIS_Terra_CorrectedReflectance_TrueColor","date":"2021-07-12"}   NASA GIBS (daily, 250 m)
//   {"source":"img_<name>"}                                       a mosaic built by scripts/imagery.mjs (library/tiles/img_<name>/source.json)
//   {"chain":[{"source":"eox","maxLat":82.8},{"source":"img_qeq"},{"source":"gibs","date":"2021-07-12"}]}
// Parameterised sources and chains get a stable derived key ("gibs_xxxx", "chain_xxxx") so tiles are cached per parameter set.

/** native ground resolution (m/px at the equator-independent native sampling), fetch zoom limit, file type, credit */
export const SOURCE_INFO = {
  eox: { nativeRes: 10, maxZoom: 13, fetchMaxZoom: 13, credit: 'Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)', license: 'CC BY 4.0', maxLat: 85 },
  eox2021: { nativeRes: 10, maxZoom: 13, fetchMaxZoom: 13, credit: 'Sentinel-2 cloudless 2021 - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2021)', license: 'CC BY 4.0', maxLat: 85 },
  gibs: { nativeRes: 250, maxZoom: 12, fetchMaxZoom: 9, credit: 'Imagery: NASA EOSDIS GIBS / Worldview (MODIS Terra Corrected Reflectance)', license: 'public domain (NASA)' },
  ne: { nativeRes: 1500, maxZoom: 5, fetchMaxZoom: 5, credit: 'Natural Earth (public domain)', license: 'public domain' },
  dem: { nativeRes: 30, maxZoom: 15, fetchMaxZoom: 15, credit: 'Terrain tiles: Mapzen/AWS Open Data', license: 'various open' },
  terrarium: { nativeRes: 30, maxZoom: 15, fetchMaxZoom: 15, credit: 'Terrain tiles: Mapzen/AWS Open Data', license: 'various open' },
};
export const GIBS_DEFAULT = { layer: 'MODIS_Terra_CorrectedReflectance_TrueColor', date: '2021-07-12', level: 9 };

/** FNV-1a 32 bit, base36: stable across node and browser */
export function fnv(str) {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(36);
}
const canon = (o) => (Array.isArray(o) ? o.map(canon) : o && typeof o === 'object' ? Object.fromEntries(Object.keys(o).sort().map((k) => [k, canon(o[k])])) : o);

/** normalise one source entry: fills gibs defaults */
export function normMember(m) {
  if (typeof m === 'string') m = { source: m };
  if (m.source === 'gibs') return { ...m, layer: m.layer ?? GIBS_DEFAULT.layer, date: m.date ?? GIBS_DEFAULT.date, level: m.level ?? GIBS_DEFAULT.level };
  return { ...m };
}
/** tile-cache key of a plain/parameterised source (no chain) */
export function memberKey(m) {
  m = normMember(m);
  if (m.source === 'gibs') return `gibs_${fnv(JSON.stringify(canon({ layer: m.layer, date: m.date, level: m.level })))}`;
  return m.source;
}
/** the source key the renderer draws for a basemap spec (chain -> chain_<hash>) */
export function sourceKey(bm) {
  if (!bm) return null;
  if (bm.chain?.length) return `chain_${fnv(JSON.stringify(canon({ chain: bm.chain.map(normMember), harmonise: bm.chainHarmonise ?? 1 })))}`;
  if (!bm.source) return null;
  return memberKey(bm);
}
/** info for a member: SOURCE_INFO entry, or a registered mosaic's info (node passes registry; browser gets basemap.nativeRes hints) */
export function infoOf(m, registry = {}) {
  m = normMember(m);
  return { ...(SOURCE_INFO[m.source] ?? {}), ...(registry[m.source] ?? {}), ...(m.nativeRes ? { nativeRes: m.nativeRes } : {}), ...(m.maxZoom ? { maxZoom: m.maxZoom } : {}) };
}
/** does member m cover lon/lat (maxLat/minLat/bbox limits; registry bounds for mosaics) */
export function covers(m, lon, lat, registry = {}) {
  const i = infoOf(m, registry), mx = m.maxLat ?? i.maxLat ?? 85.06, mn = m.minLat ?? i.minLat ?? -85.06, bb = m.bbox ?? i.bounds;
  if (lat > mx || lat < mn) return false;
  if (bb && (lon < bb[0] || lon > bb[2] || lat < bb[1] || lat > bb[3])) return false;
  return true;
}
/** the member that governs a point (first covering one; else the last = fallback) */
export function memberAt(bm, lon, lat, registry = {}) {
  const ms = bm.chain?.length ? bm.chain.map(normMember) : [normMember(bm)];
  return ms.find((m) => covers(m, lon, lat, registry)) ?? ms[ms.length - 1];
}
/** native m/px of the imagery that is visible at lon/lat (A4 resolution guard) */
export function nativeResAt(bm, lon, lat, registry = {}) {
  if (bm?.nativeRes) return bm.nativeRes;
  const m = memberAt(bm, lon, lat, registry);
  return infoOf(m, registry).nativeRes ?? 30;
}
/** zoom limit the renderer should request for a basemap */
export function maxZoomOf(bm, registry = {}) {
  if (bm.maxZoom) return bm.maxZoom;
  const ms = bm.chain?.length ? bm.chain.map(normMember) : [normMember(bm)];
  return Math.max(...ms.map((m) => infoOf(m, registry).maxZoom ?? 13));
}
/** "blurry" when one screen pixel shows less ground than native/1.5 (the picture is being magnified > 1.5x) */
export const isBlurry = (screenMpp, nativeRes) => screenMpp < nativeRes / 1.5;
