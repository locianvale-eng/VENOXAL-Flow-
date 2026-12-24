/**
 * World geometry + country-name resolution (offline; Natural Earth, public domain, built by scripts/maps/build.sh).
 * Borders are Natural Earth's India point of view, so India is drawn as on its official maps.
 * Accepts English names, common aliases (USA, UK, UAE...), ISO alpha-2/alpha-3 codes and Hindi names.
 */
import countries50 from './maps/world-mid.json';
import countries110 from './maps/world-low.json';
import { feature } from 'topojson-client';
import isoCountries from 'i18n-iso-countries';
import en from 'i18n-iso-countries/langs/en.json';
import hi from 'i18n-iso-countries/langs/hi.json';
import { geoArea, geoBounds, geoCentroid, geoDistance } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry } from 'geojson';

isoCountries.registerLocale(en as never);
isoCountries.registerLocale(hi as never);

export type CountryFeature = Feature<Geometry, { name: string }> & { id?: string };
export type LonLat = [number, number];

/** simplifying can squash a tiny enclave to a line, which map projections then read as "the whole planet": drop those */
const sane = (f: CountryFeature): CountryFeature => {
  const g = f.geometry as any, polys: any[] = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  const ok = polys.filter((c) => c[0].length > 8 || geoArea({ type: 'Polygon', coordinates: c } as any) < 2 * Math.PI);
  return ok.length === polys.length ? f : { ...f, geometry: { type: 'MultiPolygon', coordinates: ok } as any };
};
const load = (topo: any): CountryFeature[] => ((feature(topo, topo.objects.countries) as unknown as FeatureCollection<Geometry, { name: string }>).features as CountryFeature[]).map(sane);
let cached: { hi: CountryFeature[]; lo: CountryFeature[] } | null = null;
export function worldFeatures(detail: 'high' | 'low' = 'high'): CountryFeature[] {
  cached ??= { hi: load(countries50), lo: load(countries110) };
  return detail === 'low' ? cached.lo : cached.hi;
}

const ALIASES: Record<string, string> = {
  usa: 'US', 'u.s.': 'US', 'u.s.a.': 'US', america: 'US', 'united states': 'US', uk: 'GB', 'u.k.': 'GB', britain: 'GB', 'great britain': 'GB', england: 'GB',
  uae: 'AE', russia: 'RU', 'south korea': 'KR', 'north korea': 'KP', iran: 'IR', syria: 'SY', vietnam: 'VN', laos: 'LA', bolivia: 'BO', venezuela: 'VE',
  tanzania: 'TZ', 'ivory coast': 'CI', "cote d'ivoire": 'CI', czechia: 'CZ', 'czech republic': 'CZ', turkey: 'TR', turkiye: 'TR', burma: 'MM', myanmar: 'MM',
  palestine: 'PS', 'east timor': 'TL', 'cape verde': 'CV', swaziland: 'SZ', eswatini: 'SZ', macedonia: 'MK', 'north macedonia': 'MK', brunei: 'BN', moldova: 'MD', 'republic of congo': 'CG', drc: 'CD', 'dr congo': 'CD',
};
const norm = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

const byNumeric = (): Map<string, CountryFeature> => {
  const m = new Map<string, CountryFeature>();
  for (const f of worldFeatures()) if (f.id != null) m.set(String(f.id).padStart(3, '0'), f);
  return m;
};
let numIdx: Map<string, CountryFeature> | null = null;

/** Resolve a user-facing country name/code to its feature + ISO alpha-2 (alpha2 may be undefined for disputed areas). */
export function findCountry(query: string, detail: 'high' | 'low' = 'high'): { feature: CountryFeature; alpha2?: string } | null {
  const q = norm(query);
  const feats = worldFeatures(detail);
  numIdx ??= byNumeric();
  let a2: string | undefined = ALIASES[q];
  if (!a2 && /^[a-z]{2}$/i.test(q)) a2 = q.toUpperCase();
  if (!a2 && /^[a-z]{3}$/i.test(q)) a2 = isoCountries.alpha3ToAlpha2(q.toUpperCase());
  if (!a2) a2 = isoCountries.getAlpha2Code(query.trim(), 'en') ?? isoCountries.getAlpha2Code(query.trim(), 'hi');
  if (a2) {
    const num = isoCountries.alpha2ToNumeric(a2);
    const id = num ? String(num).padStart(3, '0') : undefined;
    const f = id ? feats.find((x) => x.id != null && String(x.id).padStart(3, '0') === id) : undefined;
    if (f) return { feature: f, alpha2: a2 };
  }
  const exact = feats.find((f) => norm(f.properties.name) === q) ?? feats.find((f) => norm(f.properties.name).startsWith(q));
  if (exact) {
    const code = exact.id != null ? isoCountries.numericToAlpha2(String(exact.id).padStart(3, '0')) : undefined;
    return { feature: exact, alpha2: code };
  }
  return null;
}

export function suggestCountries(query: string, n = 5): string[] {
  const q = norm(query);
  return worldFeatures().map((f) => f.properties.name).filter((name) => norm(name).includes(q.slice(0, 3)) || q.includes(norm(name).slice(0, 3))).slice(0, n);
}

export function countryName(alpha2: string | undefined, lang: 'en' | 'hi', fallback: string): string {
  if (!alpha2) return fallback;
  const alias = isoCountries.getName(alpha2, lang, { select: 'alias' });   // short common name ("China", "Russia") when one exists
  return alias || isoCountries.getName(alpha2, lang) || fallback;
}

export function centroidOf(f: CountryFeature): LonLat {
  // largest polygon centroid (so e.g. USA/France/Norway sit on the mainland, not mid-ocean)
  const g = f.geometry;
  if (g.type === 'MultiPolygon') {
    let best: any = null, bestA = -1;
    for (const coords of g.coordinates) {
      const poly = { type: 'Polygon', coordinates: coords } as Geometry;
      const [[x0, y0], [x1, y1]] = geoBounds({ type: 'Feature', properties: {}, geometry: poly } as any);
      const a = Math.abs((x1 - x0) * (y1 - y0));
      if (a > bestA) { bestA = a; best = poly; }
    }
    return geoCentroid(best) as LonLat;
  }
  return geoCentroid(f) as LonLat;
}

/** Camera that frames the given countries: centre + zoom (zoom 1 = whole world across the frame width).
 *  Far-flung overseas territories (French Guiana for France, Alaska-vs-Hawaii...) are ignored: only polygons near the biggest one count. */
export function frameCountries(names: string[], aspect = 16 / 9, padding = 1.3): { center: LonLat; zoom: number } {
  const boxes: { x0: number; x1: number; y0: number; y1: number; c: LonLat; area: number }[] = [];
  for (const n of names) {
    const hit = findCountry(n);
    if (!hit) throw new Error(`unknown country "${n}"`);
    const g = hit.feature.geometry;
    const polys = g.type === 'MultiPolygon' ? g.coordinates.map((p) => ({ type: 'Polygon', coordinates: p })) : [g];
    for (const p of polys) {
      const f = { type: 'Feature', properties: {}, geometry: p } as any;
      const [[x0, y0], [x1r, y1]] = geoBounds(f);
      const x1 = x1r < x0 ? x1r + 360 : x1r; // polygon crossing the antimeridian
      if (x1 - x0 > 270) continue; // degenerate sliver polygon along the antimeridian
      boxes.push({ x0, x1, y0, y1, c: geoCentroid(f) as LonLat, area: (x1 - x0) * (y1 - y0) });
    }
  }
  const main = boxes.reduce((a, b) => (b.area > a.area ? b : a));
  const mx = (main.x0 + main.x1) / 2;
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const b of boxes) {
    if (geoDistance(b.c, main.c) > 0.5) continue; // > ~28 degrees away from the main landmass
    let x0 = b.x0, x1 = b.x1;
    while ((x0 + x1) / 2 - mx > 180) { x0 -= 360; x1 -= 360; }
    while ((x0 + x1) / 2 - mx < -180) { x0 += 360; x1 += 360; }
    minX = Math.min(minX, x0); maxX = Math.max(maxX, x1); minY = Math.min(minY, b.y0); maxY = Math.max(maxY, b.y1);
  }
  const w = Math.max(2, (maxX - minX) * padding), h = Math.max(2, (maxY - minY) * padding);
  let cx = (minX + maxX) / 2; while (cx > 180) cx -= 360; while (cx < -180) cx += 360;
  return { center: [cx, (minY + maxY) / 2], zoom: Math.max(1, Math.min(60, Math.min(360 / w, 360 / (aspect * h)))) };
}
