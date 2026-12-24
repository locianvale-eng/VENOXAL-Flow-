/** Lines the camera can follow and that light up: borders between two countries, rivers, coasts. */
import { geoDistance, geoInterpolate } from 'd3-geo';
import { coastOf, placeKey, resolvePlace, sharedBorder, waterFeatures } from './places';
import type { LL } from './mapView';

export interface LineRef { /** the border between two countries */ border?: [string, string]; river?: string; /** the coast of a country */ coast?: string; points?: LL[]; /** start at the other end */ reverse?: boolean }
/** names a river has on its way */
const RIVERS: Record<string, string[]> = {
  nile: ['Nile', 'El Bahr el Abyad', 'Bahr el Jebel', 'Albert Nile', 'Victoria Nile'], 'blue nile': ['El Bahr el Azraq', 'Abay'], amazon: ['Amazonas'], yangtze: ['Yangtze', 'Chang Jiang', 'Jinsha', 'Tongtian', 'Tuotuo'], 'yellow river': ['Huang', 'Maquan'], 'huang he': ['Huang'],
  danube: ['Danube', 'Donau'], brahmaputra: ['Brahmaputra', 'Dihang', 'Yarlung'], euphrates: ['Euphrates', 'Al Furat', 'Firat', 'Shatt al-Arab'], tigris: ['Tigris', 'Dicle'], rhine: ['Rhine', 'Rhein', 'Rhin', 'Waal'], mekong: ['Mekong', 'Lancang', 'Za'], amur: ['Amur', 'Heilong Jiang', 'Argun’'],
  irrawaddy: ['Ayeyarwady', "N'Mai", 'Irrawaddy Delta'], salween: ['Salween', 'Nu'], congo: ['Congo', 'Lualaba'], dnieper: ['Dnipro', 'Dnepre'], irtysh: ['Irtysh', 'Ertis', 'Ertix'], indus: ['Indus', 'Shiquan'], tagus: ['Tajo', 'Tejo'], senegal: ['Sénégal', 'Bafing'], yenisei: ['Yenisey', 'Verkhniy Yenisey'], 'st lawrence': ['Saint Lawrence'], 'pearl river': ['Xi', 'Xun', 'Hongshui', 'Nanpan'], benue: ['Benue', 'Bénoué'], godavari: ['Godävari'],
};
export const riverNames = () => [...new Set([...Object.keys(RIVERS), ...(waterFeatures()?.rivers ?? []).map((r) => r.properties.name).filter(Boolean)])];

const km = (a: LL, b: LL) => geoDistance(a, b) * 6371;
/** pieces -> one line: always goes on with the nearest free end; pieces far away from the rest are left out */
export function joinLines(parts: LL[][], gap = 260): LL[] {
  const left = parts.filter((p) => p.length > 1).map((p) => [...p]); if (!left.length) return [];
  const len = (p: LL[]) => p.reduce((a, q, i) => a + (i ? km(p[i - 1], q) : 0), 0); left.sort((a, b) => len(b) - len(a)); let line = left.shift()!;
  for (;;) {
    let best = { d: gap, i: -1, how: 0 }; const A = line[0], B = line[line.length - 1];
    left.forEach((p, i) => [km(B, p[0]), km(B, p[p.length - 1]), km(A, p[p.length - 1]), km(A, p[0])].forEach((d, how) => { if (d < best.d) best = { d, i, how }; }));
    if (best.i < 0) return line; const p = left.splice(best.i, 1)[0];
    line = best.how === 0 ? [...line, ...p] : best.how === 1 ? [...line, ...p.reverse()] : best.how === 2 ? [...p, ...line] : [...p.reverse(), ...line];
  }
}
/** the same line with n points, all equally far apart */
export function resample(line: LL[], n = 240): LL[] {
  const at = [0]; for (let i = 1; i < line.length; i++) at.push(at[i - 1] + km(line[i - 1], line[i])); const L = at[at.length - 1]; let j = 1;
  return Array.from({ length: n }, (_, i) => { const d = (L * i) / (n - 1); while (j < line.length - 1 && at[j] < d) j++; const s = at[j] - at[j - 1]; return s > 0 ? (geoInterpolate(line[j - 1], line[j])(Math.min(1, (d - at[j - 1]) / s)) as LL) : line[j]; });
}
export const lengthKm = (line: LL[]) => line.reduce((a, q, i) => a + (i ? km(line[i - 1], q) : 0), 0);

/** a line by name (after loadHd and loadWater); clear message when there is none */
export function lineOf(r: LineRef): LL[] {
  let parts: LL[][] = [], what = '';
  if (r.points) parts = [r.points];
  else if (r.border) { const [a, b] = r.border.map((x) => resolvePlace(x)); what = `a land border between ${a.name} and ${b.name}`; parts = a.a2 && b.a2 ? (sharedBorder(a.a2, b.a2) as LL[][]) : []; }
  else if (r.river) { const k = placeKey(r.river).replace(/^(the )?(river )?/, '').replace(/ river$/, ''), names = (RIVERS[k] ?? RIVERS[`${k} river`] ?? [k]).map(placeKey); what = `a river called "${r.river}". Known: ${riverNames().slice(0, 60).join(', ')}`; parts = (waterFeatures()?.rivers ?? []).filter((f) => names.includes(placeKey(f.properties.name ?? ''))).flatMap((f) => { const g = f.geometry as any; return (g.type === 'LineString' ? [g.coordinates] : g.coordinates) as LL[][]; }); }
  else if (r.coast) { const p = resolvePlace(r.coast); what = `a sea coast of ${p.name}`; parts = p.a2 ? (coastOf(p.a2) as LL[][]) : []; }
  const line = joinLines(parts, r.coast ? 30 : 260); if (line.length < 2) throw new Error(`The map has no ${what.replace(/^a /, '')}.`);
  const out = resample(line); return r.reverse ? out.reverse() : out;
}
/** soft version of a line for the camera: no jitter at every bend */
export function softLine(line: LL[], k = 14): LL[] {
  const lon0 = line[0][0], un = line.map(([x, y]): LL => [x - Math.round((x - lon0) / 360) * 360, y]);
  return un.map((_, i) => { let x = 0, y = 0, w = 0; for (let j = -k; j <= k; j++) { const q = un[Math.max(0, Math.min(un.length - 1, i + j))], g = Math.exp(-((j / k) ** 2) * 2.5); x += q[0] * g; y += q[1] * g; w += g; } return [x / w, y / w]; });
}
export const pointOn = (line: LL[], k: number): LL => { const x = Math.max(0, Math.min(1, k)) * (line.length - 1), i = Math.min(line.length - 2, Math.floor(x)), f = x - i; return [line[i][0] + (line[i + 1][0] - line[i][0]) * f, line[i][1] + (line[i + 1][1] - line[i][1]) * f]; };
