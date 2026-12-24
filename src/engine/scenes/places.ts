/**
 * "Where is it?" for ready-made maps: countries, states/provinces of 211 countries, and ~4,600 cities by plain name.
 * Everything is offline. State shapes and the sharp country shapes load on demand from /maps (public/maps).
 */
import { feature } from 'topojson-client';
import { geoBounds, geoCentroid, geoDistance } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, MultiLineString, MultiPolygon } from 'geojson';
import cityRows from '../maps/cities.json';
import stateNames from '../maps/state-names.json';
import { centroidOf, countryName, findCountry, worldFeatures, type LonLat } from '../geoData';

export type AreaFeature = Feature<Geometry, { name: string; a2?: string; code?: string; local?: string }>;
export interface Place { kind: 'country' | 'state' | 'city' | 'point'; name: string; lonLat: LonLat; a2?: string; feature?: AreaFeature; pop?: number }

const STATES = stateNames as Record<string, string[]>;
type CityRow = [string, number, number, string, number, number, string];
const CITIES = cityRows as unknown as CityRow[];
export const placeKey = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’]/g, '').replace(/&/g, 'and').replace(/[\s-]+/g, ' ').trim();

const CITY_ALIASES: Record<string, string> = { bombay: 'mumbai', bangalore: 'bengaluru', calcutta: 'kolkata', madras: 'chennai', nyc: 'new york', 'new york city': 'new york', la: 'los angeles', sf: 'san francisco', saigon: 'ho chi minh city', peking: 'beijing', howrah: 'haora', benares: 'varanasi', banaras: 'varanasi', gurgaon: 'gurugram', trivandrum: 'thiruvananthapuram', cochin: 'kochi', 'washington dc': 'washington, dc', washington: 'washington, dc', petersburg: 'st petersburg', 'saint petersburg': 'st petersburg' };
const STATE_ALIASES: Record<string, string> = { orissa: 'odisha', uttaranchal: 'uttarakhand', kashmir: 'jammu and kashmir', 'j and k': 'jammu and kashmir', pondicherry: 'puducherry', andaman: 'andaman and nicobar islands', 'andaman and nicobar': 'andaman and nicobar islands', 'new delhi': 'delhi', 'nct of delhi': 'delhi' };

let cityIdx: Map<string, CityRow> | null = null;
function cityIndex() {
  if (cityIdx) return cityIdx;
  cityIdx = new Map();
  for (const c of CITIES) for (const n of [c[0], ...c[6].split('|')]) { const k = placeKey(n); if (k && !cityIdx.has(k)) cityIdx.set(k, c); if (k) { const kk = `${k}, ${c[3].toLowerCase()}`; if (!cityIdx.has(kk)) cityIdx.set(kk, c); } } // biggest first
  return cityIdx;
}
let stateIdx: Map<string, { a2: string; name: string }[]> | null = null;
function stateIndex() {
  if (stateIdx) return stateIdx;
  stateIdx = new Map();
  for (const [a2, names] of Object.entries(STATES)) for (const name of names) { const k = placeKey(name), l = stateIdx.get(k) ?? []; l.push({ a2, name }); stateIdx.set(k, l); }
  return stateIdx;
}
const FIRST = ['IN', 'US', 'GB', 'CA', 'AU', 'PK', 'CN', 'DE', 'FR', 'BR']; // which "Punjab" is meant when the country is not given

/** which country's states file a name needs (null when it is not a state) */
export function stateOf(name: string, homes: string[] = []): { a2: string; name: string } | null {
  const [head, tail] = splitCountry(name);
  const k = placeKey(head), hits = stateIndex().get(STATE_ALIASES[k] ?? k);
  if (!hits) return null;
  if (tail) return hits.find((h) => h.a2 === tail) ?? null;
  return [...homes, ...FIRST].map((a) => hits.find((h) => h.a2 === a)).find(Boolean) ?? hits[0];
}
/** "Punjab, India" -> ["Punjab", "IN"] */
function splitCountry(name: string): [string, string | undefined] {
  const i = name.lastIndexOf(',');
  if (i < 0) return [name, undefined];
  const c = findCountry(name.slice(i + 1).trim());
  return c?.alpha2 ? [name.slice(0, i), c.alpha2] : [name, undefined];
}

// ---- files loaded on demand ----
const base = (import.meta as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
export const mapUrl = (rel: string) => `${base}maps/${rel}`;
const json = new Map<string, Promise<unknown>>();
async function getJson<T>(rel: string): Promise<T> {
  let p = json.get(rel);
  if (!p) {
    p = fetch(mapUrl(rel)).then((r) => { if (!r.ok) throw new Error(`map data ${rel} is missing (HTTP ${r.status}). It belongs in public/maps/.`); return r.json(); });
    p.catch(() => json.delete(rel));
    json.set(rel, p);
  }
  return p as Promise<T>;
}
const states = new Map<string, AreaFeature[]>();
let hd: AreaFeature[] | null = null;
let water: { lakes: AreaFeature[]; rivers: Feature<MultiLineString, { name: string; rank: number }>[] } | null = null;
const toFeatures = (topo: any, obj: string) => (feature(topo, topo.objects[obj]) as unknown as FeatureCollection).features;
export async function loadStates(a2: string): Promise<void> {
  if (states.has(a2)) return;
  if (!STATES[a2]) throw new Error(`No states/provinces are available for ${countryName(a2, 'en', a2)}.`);
  states.set(a2, (toFeatures(await getJson(`states/${a2}.json`), 'states') as AreaFeature[]).map((f) => ({ ...f, properties: { ...f.properties, a2 } })));
}
export async function loadHd(): Promise<void> { hd ??= toFeatures(await getJson('world-hd.json'), 'countries') as AreaFeature[]; }
export async function loadWater(): Promise<void> { if (!water) { const t = await getJson<any>('water.json'); water = { lakes: toFeatures(t, 'lakes') as AreaFeature[], rivers: toFeatures(t, 'rivers') as never }; } }
export const statesOf = (a2: string) => states.get(a2) ?? [];
export const waterFeatures = () => water;
export function countriesAt(detail: 'low' | 'mid' | 'hd'): AreaFeature[] { return detail === 'hd' && hd ? hd : (worldFeatures(detail === 'low' ? 'low' : 'high') as unknown as AreaFeature[]); }

export function hasStates(a2: string) { return !!STATES[a2]; }

/** Country / state / city by name, or [lon, lat]. `want` decides ties: "Delhi" is a state when highlighted, a city when pinned. */
export function resolvePlace(p: string | LonLat, want: 'area' | 'point' = 'area', homes: string[] = []): Place {
  if (Array.isArray(p)) return { kind: 'point', name: '', lonLat: p };
  const [head, tail] = splitCountry(p), k = placeKey(head);
  const country = () => {
    const c = findCountry(p);
    if (!c || (!c.alpha2 && placeKey(c.feature.properties.name) !== k)) return null;
    if (!c.alpha2 && placeKey(c.feature.properties.name).startsWith(k) && k.length < 4) return null;
    const f = c.feature as unknown as AreaFeature;
    return { kind: 'country' as const, name: shortName(c.alpha2, f.properties.name), lonLat: centroidOf(c.feature), a2: c.alpha2, feature: f };
  };
  const state = () => {
    const s = stateOf(p, homes); if (!s) return null;
    const f = statesOf(s.a2).find((x) => x.properties.name === s.name);
    return { kind: 'state' as const, name: s.name, lonLat: f ? centroidOf(f as never) : ([0, 0] as LonLat), a2: s.a2, feature: f };
  };
  const city = () => {
    const kk = CITY_ALIASES[k] ?? k, c = tail ? cityIndex().get(`${kk}, ${tail.toLowerCase()}`) : (cityIndex().get(kk) ?? cityIndex().get(CITY_ALIASES[placeKey(p)] ?? placeKey(p)));
    return c ? { kind: 'city' as const, name: c[0].replace(/,.*$/, ''), lonLat: [c[1], c[2]] as LonLat, a2: c[3], pop: c[4] * 1000 } : null;
  };
  // an exact country name always wins except for city-states pinned as points; then states or cities depending on the use
  const exactCountry = country();
  const hit = want === 'point' ? (homes.length ? city() ?? state() ?? exactCountry : exactCountry ?? city() ?? state()) : exactCountry ?? state() ?? city();
  if (!hit) throw new Error(`Map place "${p}" is not known. Did you mean: ${suggestPlaces(p).join(', ') || 'a country, state or bigger city'}? You can also give [longitude, latitude].`);
  return hit;
}
const SHORT: Record<string, string> = { US: 'USA', GB: 'United Kingdom', AE: 'UAE', RU: 'Russia', KR: 'South Korea', KP: 'North Korea', IR: 'Iran', SY: 'Syria', VN: 'Vietnam', LA: 'Laos', CD: 'DR Congo', CG: 'Congo', TZ: 'Tanzania', VE: 'Venezuela', BO: 'Bolivia', MD: 'Moldova', TW: 'Taiwan', CZ: 'Czechia', TR: 'Turkey', CI: 'Ivory Coast', PS: 'Palestine', MK: 'North Macedonia', FM: 'Micronesia', BN: 'Brunei' };
export function shortName(a2: string | undefined, fallback: string) { return (a2 && SHORT[a2]) || countryName(a2, 'en', fallback).replace(/, .*$/, ''); }

function distance(a: string, b: string): number {
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) { let prev = d[0]; d[0] = i; for (let j = 1; j <= b.length; j++) { const tmp = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = tmp; } }
  return d[b.length];
}
export function suggestPlaces(q: string, n = 5): string[] {
  const k = placeKey(q), seen = new Map<string, number>();
  const add = (name: string, bonus: number) => { const m = placeKey(name), s = (m.startsWith(k) || k.startsWith(m) ? 0.5 : distance(k, m)) + bonus; if (s <= Math.max(2, k.length * 0.4) && !(seen.get(name)! <= s)) seen.set(name, s); };
  worldFeatures('high').forEach((f) => add(f.properties.name, 0));
  Object.values(STATES).flat().forEach((s) => add(s, 0.3));
  CITIES.slice(0, 2500).forEach((c) => add(c[0], 0.4));
  return [...seen].sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);
}

// ---- outline points used to frame a place: far-flung islands and overseas parts are left out ----
const frameCache = new Map<string, LonLat[]>();
export function framePoints(p: Place): LonLat[] {
  if (!p.feature) return p.kind === 'city' || p.kind === 'point' ? [p.lonLat] : [];
  const key = `${p.kind}:${p.a2}:${p.name}`, hit = frameCache.get(key); if (hit) return hit;
  const g = p.feature.geometry, polys = g.type === 'MultiPolygon' ? (g as MultiPolygon).coordinates : [(g as any).coordinates];
  const parts = polys.map((c: any) => { const gj = { type: 'Polygon', coordinates: c } as Geometry, [[x0, y0], [x1, y1]] = geoBounds(gj as any); return { ring: c[0] as LonLat[], c: geoCentroid(gj as any) as LonLat, area: Math.abs(((x1 - x0 + 360) % 360) * (y1 - y0) * Math.cos(((y0 + y1) / 2) * Math.PI / 180)) }; });
  const main = parts.reduce((a, b) => (b.area > a.area ? b : a));
  const size = Math.sqrt(main.area) * Math.PI / 180;
  const pts: LonLat[] = [];
  for (const q of parts) {
    const d = geoDistance(q.c, main.c);
    if (q !== main && !(d < size * 1.6 && (q.area > main.area * 0.004 || d < size * 0.7))) continue;
    const step = Math.max(1, Math.floor(q.ring.length / 160)); for (let i = 0; i < q.ring.length; i += step) pts.push(q.ring[i]);
  }
  frameCache.set(key, pts); return pts;
}

/** biggest cities of a country, capital first */
export function biggestCities(a2: string, n = 5): Place[] {
  return CITIES.filter((c) => c[3] === a2).sort((a, b) => b[5] - a[5] || b[4] - a[4]).slice(0, n).map((c) => ({ kind: 'city', name: c[0].replace(/,.*$/, ''), lonLat: [c[1], c[2]], a2, pop: c[4] * 1000 }));
}
