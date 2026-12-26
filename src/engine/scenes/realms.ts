/**
 * Old borders: about 1,400 realms, empires and kingdoms from 3400 BC to 1945, each with its versions by year. A realm is a place
 * like any other when a year stands behind its name: "Ottoman Empire 1683", "Prussia 1800", "Roman Empire 117 AD", "Persia 500 BC".
 * Data: Cliopatria (Seshat), CC BY 4.0, built by scripts/maps/realms.sh. The shapes load on demand (public/maps/realms).
 */
import { feature } from 'topojson-client';
import type { LonLat } from '../geoData';
import list from '../maps/realms.json';
import type { AreaFeature } from './places';

type Row = [name: string, km2: number, years: number[]];
const REALMS = list as unknown as Record<string, Row>;
export interface RealmHit { id: string; /** name in the data */ name: string; year: number; /** which version */ v: number; from: number; to: number }
/** goes into the credits of a video that shows old borders */
export const REALM_CREDIT = 'Historical borders: Cliopatria, Seshat Global History Databank (CC BY 4.0, simplified) - doi.org/10.5281/zenodo.24518977';

const key = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[.'’]/g, '').replace(/[\s-]+/g, ' ').replace(/^the /, '').trim();
/** "Kingdom of Prussia" -> "prussia" */
const core = (k: string) => k.replace(/^((first|second|third|new|old|grand|free|crown|united|imperial) )*(kingdom|empire|duchy|county|republic|tsardom|khanate|sultanate|emirate|principality|caliphate|confederation|crown|electorate|margraviate|landgraviate|state) of (the )?/, '').replace(/ (empire|kingdom|khanate|sultanate|caliphate|dynasty|republic|confederacy|confederation|shogunate)$/, '');
/** everyday names for a line of realms, in the order in which they are asked */
export const REALM_ALIASES: Record<string, string[]> = {
  france: ['Kingdom of the Franks', 'West Franks', 'Kingdom of France', 'French First Republic', 'French Directory', 'French Consulate', 'First French Empire', 'Bourbon Kingdom of France', 'French Second Republic', 'Second French Empire', 'French Third Republic', 'Vichy France'],
  england: ['Anglo-Saxon England', 'Kingdom of England', 'Norman England', 'Commonwealth of England'], britain: ['Kingdom of England', 'Kingdom of Great Britain', 'United Kingdom'], 'great britain': ['Kingdom of Great Britain', 'United Kingdom'],
  russia: ['Grand Principality of Moscow', 'Tsardom of Russia', 'Russian Empire', 'Russian Republic'], muscovy: ['Grand Principality of Moscow'], moscow: ['Grand Principality of Moscow'], 'soviet union': ['Union of Soviet Socialist Republics'], ussr: ['Union of Soviet Socialist Republics'],
  prussia: ['Duchy of Prussia', 'Brandenburg-Prussia', 'Kingdom of Prussia'], brandenburg: ['Margraviate of Brandenburg', 'Electorate of Brandenburg', 'Brandenburg-Prussia'],
  germany: ['East Franks', 'Kingdom of Germany', 'Holy Roman Empire', 'German Confederation', 'North German Confederation', 'German Empire', 'Weimar Republic', 'Nazi Germany'],
  austria: ['Habsburg Monarchy', 'Austrian Empire', 'Austria-Hungary', 'Republic of Austria'], poland: ['Kingdom of Poland', 'Duchies of Poland', 'Polish-Lithuania Kingdom', 'Polish-Lithuanian Commonwealth', 'Second Polish Republic'], 'poland lithuania': ['Polish-Lithuania Kingdom', 'Polish-Lithuanian Commonwealth'],
  luxembourg: ['House of Luxembourg', 'Duchy of Luxembourg', 'Luxembourg'], burgundy: ['Burgundian Kingdom', 'Duchy of Burgundy'], spain: ['Kingdom of Spain', 'First Spanish Republic', 'Second Spanish Republic', 'Francoist Spain'], portugal: ['County of Portugal', 'Kingdom of Portugal', 'Portuguese Republic'],
  netherlands: ['Dutch Republic', 'Netherlands'], sweden: ['Kingdom of Sweden', 'Swedish Empire'], denmark: ['Kingdom of Denmark', 'Denmark-Norway', 'Denmark'], venice: ['Republic of Venice'], italy: ['Kingdom of Italy'], greece: ['First Hellenic Republic', 'Kingdom of Greece', 'Second Hellenic Republic'],
  rome: ['Roman Kingdom', 'Roman Republic', 'Roman Empire', 'Western Roman Empire'], 'roman empire': ['Roman Empire', 'Western Roman Empire'], byzantium: ['Eastern Roman Empire', 'Byzantine Empire'], 'byzantine empire': ['Byzantine Empire', 'Eastern Roman Empire'], turkey: ['Ottoman Empire', 'Republic of Turkey'],
  persia: ['Achaemenid Empire', 'Parthian Empire', 'Sasanian Empire', 'Safavid Dynasty', 'Afsharid Iran', 'Zand Dynasty', 'Qajar Dynasty', 'Pahlavi Dynasty'], iran: ['Safavid Dynasty', 'Afsharid Iran', 'Zand Dynasty', 'Qajar Dynasty', 'Pahlavi Dynasty'], 'persian empire': ['Achaemenid Empire', 'Parthian Empire', 'Sasanian Empire'],
  china: ['Shang Dynasty', 'Zhou Dynasty', 'Qin Dynasty', 'Han Dynasty', 'Xin Dynasty', 'Western Jin', 'Sui Dynasty', 'Tang Dynasty', 'Northern Song', 'Southern Song', 'Yuan Dynasty', 'Ming Dynasty', 'Qing Dynasty', 'Republic of China'], 'song dynasty': ['Northern Song', 'Southern Song'],
  japan: ['Asuka Japan', 'Nara Japan', 'Heian Japan', 'Kamakura Shogunate', 'Ashikaga Shogunate', 'Warring States Japan', 'Tokugawa Shogunate', 'Empire of Japan'], korea: ['Joseon', 'Korean Empire'], mongolia: ['Mongol Empire'], sibir: ['Khanate of Sibir'], sikhs: ['Sikhs', 'Sikh Confederacy', 'Sikh Empire'],
  mexico: ['First Mexican Empire', 'Federated Republic of Mexico', 'Centralist Republic of Mexico', 'Second Federal Republic of Mexico', 'Second Mexican Empire', 'Mexico'], usa: ['United States of America'], 'united states': ['United States of America'], brazil: ['Empire of Brazil', 'Brazilian Republic'], 'aztec empire': ['Aztec Triple Alliance'], texas: ['Republic of Texas'], hawaii: ["Republic of Hawai'i"],
  egypt: ['Old Kingdom of Egypt', 'Middle Kingdom of Egypt', 'New Kingdom of Egypt', 'Ptolemaic Kingdom', 'Khedivate of Egypt', 'Kingdom of Egypt'], 'british india': ['British East India Company', 'British Raj'], 'east india company': ['British East India Company'], 'ancient egypt': ['Old Kingdom of Egypt', 'Middle Kingdom of Egypt', 'New Kingdom of Egypt'],
};
let idx: { exact: Map<string, string>; core: Map<string, string[]> } | null = null;
function index() {
  if (idx) return idx; idx = { exact: new Map(), core: new Map() };
  for (const [id, [name]] of Object.entries(REALMS)) { const k = key(name), c = core(k); idx.exact.set(k, id); idx.core.set(c, [...(idx.core.get(c) ?? []), id]); }
  for (const l of idx.core.values()) l.sort((a, b) => REALMS[b][1] - REALMS[a][1]);
  return idx;
}
const versionAt = (id: string, y: number) => { const l = REALMS[id][2]; for (let i = 0; i < l.length; i += 2) if (l[i] <= y && y <= l[i + 1]) return i / 2; return -1; };
/** realms a name can mean, the most likely first */
function candidates(name: string): string[] {
  const { exact, core: cores } = index(), k = key(name), id = exact.get(k);
  return [...new Set([...(id && !REALM_ALIASES[k] ? [id] : []), ...(REALM_ALIASES[k] ?? []).map((n) => exact.get(key(n))!), ...(id ? [id] : []), ...(cores.get(k) ?? []), ...(cores.get(core(k)) ?? [])])].filter(Boolean);
}
export const isRealmName = (name: string) => candidates(name).length > 0;
/** "Prussia, 1800", "Rome (117 AD)", "Persia 500 BC" -> name and year; years before Christ are negative */
export function splitYear(text: string): { name: string; year: number } | null {
  const m = /^(.*\D)[,\s(]\s*(\d{1,4})(?:\s*(BCE|BC|CE|AD))?\)?$/i.exec(text.trim()); if (!m) return null;
  const name = m[1].replace(/[\s,(]+$/, '').replace(/\s+(in|of|ad)$/i, ''); return name ? { name, year: /^b/i.test(m[3] ?? '') ? -Number(m[2]) : Number(m[2]) } : null;
}
export const yearText = (y: number) => (y < 0 ? `${-y} BC` : String(y));
/** the years for which borders are known, joined where they follow each other */
export function yearsOf(id: string): [number, number][] { const l = REALMS[id][2], out: [number, number][] = []; for (let i = 0; i < l.length; i += 2) { const p = out.at(-1); if (p && p[1] >= l[i] - 1) p[1] = Math.max(p[1], l[i + 1]); else out.push([l[i], l[i + 1]]); } return out; }
const spans = (id: string) => `${REALMS[id][0]} (${yearsOf(id).map(([a, b]) => (a === b ? yearText(a) : `${yearText(a)} to ${yearText(b)}`)).join(', ')})`;
export function findRealm(name: string, year: number): RealmHit | null { for (const id of candidates(name)) { const v = versionAt(id, year); if (v >= 0) return { id, name: REALMS[id][0], year, v, from: REALMS[id][2][v * 2], to: REALMS[id][2][v * 2 + 1] }; } return null; }
/** why there is no such realm in that year; '' when the name is no realm at all */
export function realmProblem(name: string, year: number): string { const c = candidates(name); return c.length ? `No borders of "${name}" are known for ${yearText(year)}. Known: ${c.slice(0, 5).map(spans).join('; ')}.` : ''; }
/** every version of a realm (or line of realms, "France") between two years, the oldest first */
export function realmVersions(name: string, from: number, to: number): RealmHit[] {
  const out: RealmHit[] = []; let y = from; const all = [...new Set(candidates(name).flatMap((id) => REALMS[id][2].filter((_, i) => i % 2 === 0)))].filter((x) => x > from && x <= to).sort((a, b) => a - b);
  for (y of [from, ...all]) { const h = findRealm(name, y), p = out.at(-1); if (h && !(p && p.id === h.id && p.v === h.v)) out.push(h); } return out;
}
/** ids of all realms that have borders in a year */
export const realmsAt = (year: number): RealmHit[] => Object.keys(REALMS).flatMap((id) => { const v = versionAt(id, year); return v < 0 ? [] : [{ id, name: REALMS[id][0], year, v, from: REALMS[id][2][v * 2], to: REALMS[id][2][v * 2 + 1] }]; });
export const realmNames = () => Object.values(REALMS).map((r) => r[0]);
/** names that a misspelled one can mean */
export function suggestRealms(q: string): string[] {
  const k = key(q), far = (a: string, b: string) => { let p = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const r = [i]; for (let j = 1; j <= b.length; j++) r[j] = Math.min(p[j] + 1, r[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); p = r; } return p[b.length]; };
  return [...new Set([...realmNames(), ...Object.keys(REALM_ALIASES).map((n) => n.replace(/\b[a-z]/g, (c) => c.toUpperCase()))])].map((n): [string, number] => [n, far(k, key(n))]).filter(([, d]) => d > 0 && d <= Math.max(1, k.length * 0.22)).sort((a, b) => a[1] - b[1]).slice(0, 3).map(([n]) => n);
}
/** the list for people: "node scripts/scenes.mjs realms prussia" */
export const searchRealms = (q: string): string[] => { const k = key(q), c = candidates(q); return [...new Set([...c, ...Object.keys(REALMS).filter((id) => key(REALMS[id][0]).includes(k))])].map(spans); };

// ---- shapes, loaded on demand ----
const shapes = new Map<string, AreaFeature[]>(), spots = new Map<string, LonLat[]>();
const area = (r: number[][]) => r.reduce((a, p, i) => { const q = r[(i + 1) % r.length]; return a + p[0] * q[1] - q[0] * p[1]; }, 0);
/** (outlines pressed flat, without any area, are left out: d3 would take them for the whole Earth) */
/** d3 wants the outline clockwise and holes the other way round */
const wound = (rings: number[][][]) => rings.map((r, i) => (area(r) > 0 === (i === 0) ? [...r].reverse() : r));
export async function loadRealm(id: string, getJson: <T>(rel: string) => Promise<T>): Promise<void> {
  if (shapes.has(id)) return; const t = await getJson<any>(`realms/${id}.json`), fs = (feature(t, t.objects.v) as any).features as any[];
  spots.set(id, fs.map((f) => f.properties.at)); shapes.set(id, fs.map((f) => { const g = f.geometry, polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates ?? []).filter((c: number[][][]) => Math.abs(area(c[0])) > 1e-6).map(wound); return { type: 'Feature', properties: { name: REALMS[id][0] }, geometry: { type: 'MultiPolygon', coordinates: polys } } as AreaFeature; }));
}
export const realmShape = (h: Pick<RealmHit, 'id' | 'v'>): AreaFeature | undefined => shapes.get(h.id)?.[h.v];
export const realmSpot = (h: Pick<RealmHit, 'id' | 'v'>): LonLat => spots.get(h.id)?.[h.v] ?? [0, 0];
