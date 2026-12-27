/**
 * "Where is it?" for ready-made maps: countries, states/provinces of 211 countries, and ~4,600 cities by plain name.
 * Everything is offline. State shapes and the sharp country shapes load on demand from /maps (public/maps).
 */
import { feature, merge, mesh } from 'topojson-client';
import { geoArea, geoBounds, geoCentroid, geoDistance } from 'd3-geo';
import type { Feature, FeatureCollection, Geometry, MultiLineString, MultiPolygon } from 'geojson';
import cityRows from '../maps/cities.json';
import moreCities from '../maps/cities-more.json';
import englishNames from '../maps/cities-en.json';
import { REGIONS, type Region } from './regions';
import stateNames from '../maps/state-names.json';
import { findRealm, loadRealm, realmProblem, realmShape, realmSpot, splitYear, suggestRealms, type RealmHit } from './realms';
import { centroidOf, countryName, findCountry, worldFeatures, worldTopo, type LonLat } from '../geoData';

export type AreaFeature = Feature<Geometry, { name: string; a2?: string; code?: string; local?: string }>;
export interface Place { /** region = desert, mountains, sea ...: `span` degrees round lonLat when it has no outline */ kind: 'country' | 'state' | 'city' | 'point' | 'region' | /** borders of an old year */ 'realm'; realm?: RealmHit; span?: number; water?: boolean; name: string; lonLat: LonLat; a2?: string; feature?: AreaFeature; pop?: number; /** a group ("France + Spain"): the codes of its countries */ members?: string[] }

const STATES = stateNames as Record<string, string[]>;
type CityRow = [string, number, number, string, number, number, string];
const EN = englishNames as Record<string, string>, english = (c: CityRow) => EN[`${c[0]}|${c[3]}`];
const CITIES = cityRows as unknown as CityRow[], MORE = (moreCities as unknown as [string, number, number, string, number, number][]).map((c): CityRow => [...c, '']);
export const placeKey = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’]/g, '').replace(/&/g, 'and').replace(/[\s-]+/g, ' ').trim();

const CITY_ALIASES: Record<string, string> = { bombay: 'mumbai', bangalore: 'bengaluru', calcutta: 'kolkata', madras: 'chennai', nyc: 'new york', 'new york city': 'new york', la: 'los angeles', sf: 'san francisco', saigon: 'ho chi minh city', peking: 'beijing', howrah: 'haora', benares: 'varanasi', banaras: 'varanasi', gurgaon: 'gurugram', trivandrum: 'thiruvananthapuram', cochin: 'kochi', 'washington dc': 'washington, dc', washington: 'washington, dc', petersburg: 'st petersburg', 'saint petersburg': 'st petersburg' };
const STATE_ALIASES: Record<string, string> = { tibet: 'xizang', orissa: 'odisha', uttaranchal: 'uttarakhand', kashmir: 'jammu and kashmir', 'j and k': 'jammu and kashmir', pondicherry: 'puducherry', andaman: 'andaman and nicobar islands', 'andaman and nicobar': 'andaman and nicobar islands', 'new delhi': 'delhi', 'nct of delhi': 'delhi' };

let cityIdx: Map<string, CityRow> | null = null;
function cityIndex() {
  if (cityIdx) return cityIdx;
  cityIdx = new Map();
  for (const c of [...CITIES, ...MORE]) for (const n of [c[0], ...c[6].split('|'), english(c) ?? '']) { const k = placeKey(n); if (k && !cityIdx.has(k)) cityIdx.set(k, c); if (k) { const kk = `${k}, ${c[3].toLowerCase()}`; if (!cityIdx.has(kk)) cityIdx.set(kk, c); } } // biggest first
  return cityIdx;
}
const regionIdx = new Map(REGIONS.flatMap((g) => [g.name, ...(g.also ?? [])].map((n) => [placeKey(n), g] as const)));
/** a rough ring, rounded off */
function roundRing(ring: LonLat[]): LonLat[] { let q = ring; for (let k = 0; k < 3; k++) q = q.flatMap((a, i) => { const b = q[(i + 1) % q.length]; return [[a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]] as LonLat[]; }); return [...q, q[0]]; }
const regionFeature = new Map<string, AreaFeature>();
function regionPlace(g: Region): Place {
  let f = regionFeature.get(g.name);
  if (g.ring && !f) { let ring = g.name === 'Bermuda Triangle' ? [...g.ring, g.ring[0]] : roundRing(g.ring); if (geoArea({ type: 'Polygon', coordinates: [ring] } as never) > 2 * Math.PI) ring = [...ring].reverse(); f = { type: 'Feature', properties: { name: g.name }, geometry: { type: 'Polygon', coordinates: [ring] } }; regionFeature.set(g.name, f); }
  if (g.land && !f && hdTopo) { const a2 = new Set(g.land.split(' ')); f = { type: 'Feature', properties: { name: g.name }, geometry: merge(hdTopo, hdTopo.objects.countries.geometries.filter((x: any) => a2.has(x.properties.a2))) } as AreaFeature; regionFeature.set(g.name, f); }
  return { kind: g.ring || g.span ? 'region' : 'point', name: g.name, lonLat: g.at, span: g.span, water: g.water, feature: f };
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
/** tools without a browser read the map files from the disk */
let reader: ((rel: string) => Promise<unknown>) | null = null;
export const readMapsWith = (f: (rel: string) => Promise<unknown>) => { reader = f; };
async function getJson<T>(rel: string): Promise<T> {
  let p = json.get(rel);
  if (!p) {
    p = reader ? reader(rel) : fetch(mapUrl(rel)).then((r) => { if (!r.ok) throw new Error(`map data ${rel} is missing (HTTP ${r.status}). It belongs in public/maps/.`); return r.json(); });
    p.catch(() => json.delete(rel));
    json.set(rel, p);
  }
  return p as Promise<T>;
}
const states = new Map<string, AreaFeature[]>(), stateTopo = new Map<string, any>();
let hd: AreaFeature[] | null = null;
let water: { lakes: AreaFeature[]; rivers: Feature<MultiLineString, { name: string; rank: number }>[] } | null = null;
const toFeatures = (topo: any, obj: string) => (feature(topo, topo.objects[obj]) as unknown as FeatureCollection).features;
export async function loadStates(a2: string): Promise<void> {
  if (states.has(a2)) return;
  if (!STATES[a2]) throw new Error(`No states/provinces are available for ${countryName(a2, 'en', a2)}.`);
  const topo = await getJson(`states/${a2}.json`); stateTopo.set(a2, topo); states.set(a2, (toFeatures(topo, 'states') as AreaFeature[]).map((f) => ({ ...f, properties: { ...f.properties, a2 } })));
}
let hdTopo: any = null;
export async function loadHd(): Promise<void> { if (hd) return; const t = await getJson<any>('world-hd.json'); hdTopo = t; hd = toFeatures(t, 'countries') as AreaFeature[]; }
/** the line between two countries, in pieces (after loadHd) */
export function sharedBorder(a2: string, b2: string): LonLat[][] {
  if (!hdTopo) return []; const id = (g: any) => g.properties.a2;
  return mesh(hdTopo, hdTopo.objects.countries, ((x: any, y: any) => x !== y && ((id(x) === a2 && id(y) === b2) || (id(x) === b2 && id(y) === a2))) as never).coordinates as LonLat[][];
}
/** the sea coast of a country, longest piece first (after loadHd) */
export function coastOf(a2: string): LonLat[][] {
  if (!hdTopo) return []; return (mesh(hdTopo, hdTopo.objects.countries, ((x: any, y: any) => x === y && x.properties.a2 === a2) as never).coordinates as LonLat[][]);
}
export async function loadWater(): Promise<void> { if (!water) { const t = await getJson<any>('water.json'); water = { lakes: toFeatures(t, 'lakes') as AreaFeature[], rivers: toFeatures(t, 'rivers') as never }; } }
/** the old borders a place needs */
export const loadRealmOf = (h: RealmHit): Promise<void> => loadRealm(h.id, getJson);
export const realmPlace = (h: RealmHit, name = h.name): Place => ({ kind: 'realm', name, lonLat: realmSpot(h), feature: realmShape(h), realm: h });
export const statesOf = (a2: string) => states.get(a2) ?? [];
export const waterFeatures = () => water;
export function countriesAt(detail: 'low' | 'mid' | 'hd'): AreaFeature[] { return detail === 'hd' && hd ? hd : (worldFeatures(detail === 'low' ? 'low' : 'high') as unknown as AreaFeature[]); }

/** country by its code. In the finest map a few far islands carry the code of their country (Clipperton: FR, Coral Sea: AU): the country itself comes first and stays */
export function byCode(all: AreaFeature[]): Map<string, AreaFeature> { const m = new Map<string, AreaFeature>(); for (const f of all) { const k = f.properties.a2 ?? f.properties.name; if (!m.has(k)) m.set(k, f); } return m; }

export function hasStates(a2: string) { return !!STATES[a2]; }

// ---- several places as one: "France + Spain" ----
const merged = new Map<string, AreaFeature>();
/** countries joined to one area, only the outer borders are left */
function joinCountries(members: string[], detail: 'low' | 'mid' | 'hd'): AreaFeature | undefined {
  const lv = detail === 'hd' && !hdTopo ? 'mid' : detail, key = `${lv}:${members.join()}`, got = merged.get(key); if (got) return got;
  const topo = lv === 'hd' ? hdTopo : worldTopo(lv === 'low' ? 'low' : 'high'), feats = countriesAt(lv), ids = new Set(feats.filter((f) => members.includes(f.properties.a2 ?? '')).map((f) => f.properties.name)), gs = topo.objects.countries.geometries.filter((g: any) => members.includes(g.properties.a2) || ids.has(g.properties.name)); if (!gs.length) return undefined;
  const f = { type: 'Feature', properties: { name: members.join(' + ') }, geometry: merge(topo, gs) } as AreaFeature; merged.set(key, f); return f;
}
/** the shape of a place in the detail the picture needs */
export const groupAt = (p: Place, detail: 'low' | 'mid' | 'hd'): AreaFeature | undefined => (p.members ? joinCountries(p.members, detail) : p.feature);
function groupPlace(name: string, homes: string[]): Place {
  const names = name.split('+').map((x) => x.trim()).filter(Boolean), ps = names.map((n) => resolvePlace(n, 'area', homes)), centre = (f: AreaFeature): LonLat => { const g = f.geometry as any, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((c: any) => ({ type: 'Polygon', coordinates: c })); return geoCentroid(polys.reduce((a: any, b: any) => (geoArea(b) > geoArea(a) ? b : a))) as LonLat; };
  if (ps.every((p) => p.kind === 'country' && p.a2)) { const members = ps.map((p) => p.a2!), f = joinCountries(members, 'hd'); if (f) return { kind: 'country', name: names.join(' + '), lonLat: centre(f), feature: f, members }; }
  const a2 = ps[0]?.a2; if (a2 && ps.every((p) => p.kind === 'state' && p.a2 === a2)) { const topo = stateTopo.get(a2), ids = new Set(ps.map((p) => p.name)), f = topo && ({ type: 'Feature', properties: { name: names.join(' + ') }, geometry: merge(topo, topo.objects.states.geometries.filter((g: any) => ids.has(g.properties.name))) } as AreaFeature); return { kind: 'state', name: names.join(' + '), lonLat: f ? centre(f) : ps[0].lonLat, a2, feature: f || undefined }; }
  throw new Error(`Group "${name}": give only countries, or only states of one country.`);
}
// ---- areas from own files (GeoJSON, KML), known by the name the story gave them ----
const own = new Map<string, Place>();
export function ownShapes(shapes: Record<string, any> | undefined): void {
  for (const [name, g] of Object.entries(shapes ?? {})) { if (!g?.coordinates || own.get(placeKey(name))?.feature?.geometry === g) continue; const f = { type: 'Feature', properties: { name }, geometry: g } as AreaFeature; own.set(placeKey(name), { kind: 'region', name, lonLat: geoCentroid(f as never) as LonLat, feature: f }); }
}

const asAsked = (s: string) => (s === s.toLowerCase() ? s.replace(/(^|\s)\S/g, (c) => c.toUpperCase()) : s.length < 4 ? s.toUpperCase() : s);
/** Country / state / city by name, or [lon, lat]. `want` decides ties: "Delhi" is a state when highlighted, a city when pinned. */
export function resolvePlace(p: string | LonLat, want: 'area' | 'point' = 'area', homes: string[] = []): Place {
  if (Array.isArray(p)) return { kind: 'point', name: '', lonLat: p };
  const mine = own.get(placeKey(p)); if (mine) return mine; if (p.includes('+')) return groupPlace(p, homes);
  const old = splitYear(p), realm = old && findRealm(old.name, old.year); if (realm) return realmPlace(realm, asAsked(old.name));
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
    return { kind: 'state' as const, name: STATE_ALIASES[k] && !['j and k'].includes(k) ? asAsked(head) : s.name, lonLat: f ? centroidOf(f as never) : ([0, 0] as LonLat), a2: s.a2, feature: f };
  };
  const city = () => {
    const kk = CITY_ALIASES[k] ?? k, c = tail ? cityIndex().get(`${kk}, ${tail.toLowerCase()}`) : (cityIndex().get(kk) ?? cityIndex().get(CITY_ALIASES[placeKey(p)] ?? placeKey(p)));
    // shown the way it was asked for: "Mecca" stays "Mecca" on the map
    const own = c && placeKey(c[0]) !== kk && english(c) && placeKey(english(c)) === kk ? english(c) : kk !== k ? asAsked(head) : c?.[0];
    return c ? { kind: 'city' as const, name: own!.replace(/,.*$/, ''), lonLat: [c[1], c[2]] as LonLat, a2: c[3], pop: c[4] * 1000 } : null;
  };
  // an exact country name always wins except for city-states pinned as points; then states or cities depending on the use
  const exactCountry = country(), rg = regionIdx.get(k), region = () => (rg && !tail ? regionPlace(rg) : null);
  const hit = want === 'point' ? (homes.length ? city() ?? state() ?? exactCountry ?? region() : exactCountry ?? region() ?? city() ?? state()) : exactCountry ?? region() ?? state() ?? city();
  if (!hit && old) { const why = realmProblem(old.name, old.year); if (why) throw new Error(`Map place "${p}": ${why}`); }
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
  REGIONS.forEach((g) => [g.name, ...(g.also ?? [])].forEach((n) => add(n, 0.2)));
  const old = splitYear(q); if (old) { const w = old.name, y = q.slice(q.indexOf(w) + w.length); for (const name of suggestRealms(w)) seen.set(name + y, 0.1); }
  CITIES.slice(0, 2500).forEach((c) => add(english(c) ?? c[0], 0.4));
  return [...seen].sort((a, b) => a[1] - b[1]).slice(0, n).map((x) => x[0]);
}

// ---- outline points used to frame a place: far-flung islands and overseas parts are left out ----
const frameCache = new Map<string, LonLat[]>();
export function framePoints(p: Place): LonLat[] {
  if (p.span) { const s = p.span, y = (v: number) => Math.max(-88, Math.min(88, v)); return [[p.lonLat[0] - s, y(p.lonLat[1])], [p.lonLat[0] + s, y(p.lonLat[1])], [p.lonLat[0], y(p.lonLat[1] - s * 0.7)], [p.lonLat[0], y(p.lonLat[1] + s * 0.7)]]; }
  if (!p.feature) return p.kind === 'city' || p.kind === 'point' ? [p.lonLat] : [];
  const key = `${p.kind}:${p.realm ? `${p.realm.id}/${p.realm.v}` : p.a2}:${p.name}`, hit = frameCache.get(key); if (hit) return hit;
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
  return CITIES.filter((c) => c[3] === a2).sort((a, b) => b[5] - a[5] || b[4] - a[4]).slice(0, n).map((c) => ({ kind: 'city', name: (english(c) ?? c[0]).replace(/,.*$/, ''), lonLat: [c[1], c[2]], a2, pop: c[4] * 1000 }));
}
