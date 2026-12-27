/**
 * Guided eye, story or scene field "guide": true. Five rules so that nobody gets lost, dizzy or left behind:
 *  where   before a dive of more than x10 a ring marks the target; after the landing one known thing is on the picture
 *  mini    a thumb-sized globe with a dot when the next place lies on another continent
 *  comfort zoom, way and turn of 2 s are added up; too much is slowed down, a sudden turn back gets a rest
 *  path    the next thing comes near the last one, or a moving light leads the eye there
 *  star    what is spoken about in this sentence stays as it is, all the rest is a little darker (at most 15 %), evenly to the end of the scene
 *  read    every text stands long enough to be read
 * "guide": { "star": false } switches one part off. Pure functions, no browser code; without the field nothing changes.
 * The plan is made once when the job is written (scripts/lib/guide.mjs) and kept in spec.guided; drawing: scenes/guideDraw.ts.
 */
import type { Cam } from './mapCamera';
export type LL = [number, number];
export const GUIDE_PARTS = ['where', 'mini', 'comfort', 'path', 'star', 'read'] as const;
export type GuidePart = (typeof GUIDE_PARTS)[number];
export type GuideField = boolean | Partial<Record<GuidePart, boolean>>;
export interface Guided {
  /** seconds of the scene -> seconds of the planned camera, straight lines in between */ warp?: [number, number][];
  rings?: { at: LL; t: number; until: number }[]; /** small sign after a landing where nothing known is in view */ signs?: { at: LL; text: string; a2?: string; t: number; until: number }[];
  mini?: { from: LL; to: LL; t: number; until: number; corner?: number }[]; leads?: { from: LL; to: LL; t: number; until: number }[];
  stars?: { items: string[]; t: number; until: number }[]; /** second from which the rest is a little darker, until the end of the scene; below zero: already in the scene before */ veil?: number;
}
/** what is wrong with the field ('' = fine) */
export function badGuide(g: unknown): string {
  if (g === undefined || typeof g === 'boolean') return ''; if (!g || typeof g !== 'object' || Array.isArray(g)) return `guide is true, false or an object like {"star": false}. Parts: ${GUIDE_PARTS.join(', ')}.`;
  const odd = Object.entries(g).find(([k, v]) => !GUIDE_PARTS.includes(k as GuidePart) || typeof v !== 'boolean'); return odd ? `guide: "${odd[0]}" is not a part with true or false. Parts: ${GUIDE_PARTS.join(', ')}.` : '';
}
export const guideOn = (g: GuideField | undefined, part: GuidePart): boolean => (typeof g === 'object' && g ? g[part] !== false : !!g);

// ---------------------------------------------------------------- comfort
/** most movement in 2 s that is still pleasant: doublings of the zoom + ways of one picture width + turns of 45 degrees. Our own limit, not a measured one */
export const COMFORT = 6;
export const WINDOW = 2;
/** a turn back needs this long a rest */
export const REST = 0.8;
export interface Step { t: number; /** movement in this step: zoom (signed doublings), way east and south (picture widths), turn (45 degrees) */ v: [number, number, number, number]; load: number }
const near = (a: number, b: number) => a - 360 * Math.round((a - b) / 360);
/** how much the picture moves from step to step */
export function steps(cam: (t: number) => Cam, dur: number, dt = 1 / 30): Step[] {
  const out: Step[] = [], n = Math.max(1, Math.round(dur / dt)); let a = cam(0);
  for (let i = 1; i <= n; i++) { const t = (i * dur) / n, b = cam(t), k = (256 * 2 ** Math.min(a.zoom, b.zoom)) / 360 / 1080, c = Math.max(0.1, Math.cos((a.lat * Math.PI) / 180)), v: Step['v'] = [b.zoom - a.zoom, (near(b.lon, a.lon) - a.lon) * k, ((a.lat - b.lat) * k) / c, (Math.abs(near(b.bearing, a.bearing) - a.bearing) + Math.abs(b.pitch - a.pitch)) / 45]; out.push({ t, v, load: Math.abs(v[0]) + Math.min(2, Math.hypot(v[1], v[2])) + v[3] }); a = b; }
  return out;
}
/** the most movement within any 2 s: { t, load } */
export function busiest(s: Step[], win = WINDOW): { t: number; load: number } {
  let sum = 0, j = 0, best = { t: 0, load: 0 }; for (let i = 0; i < s.length; i++) { sum += s[i].load; while (s[i].t - s[j].t >= win) sum -= s[j++].load; if (sum > best.load + 1e-9) best = { t: s[j].t, load: sum }; } return best;
}
/** seconds at which the camera turns back at once: a big move one way, then a big one the other way with less than 0.4 s between them */
export function turnsBack(s: Step[]): number[] {
  if (s.length < 3) return []; const dt = s[1].t - s[0].t, n = Math.max(1, Math.round(0.55 / dt)), out: { t: number; k: number }[] = [];
  const sum = (a: number, b: number) => { const o = [0, 0, 0]; for (let i = Math.max(0, a); i < Math.min(s.length, b); i++) for (let k = 0; k < 3; k++) o[k] += s[i].v[k]; return o; };
  for (let i = 1; i < s.length; i++) { const a = sum(i - n, i), b = sum(i, i + n), la = Math.hypot(...a), lb = Math.hypot(...b); if (Math.min(la, lb) < 0.55) continue; const cos = (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / la / lb; if (cos > -0.5) continue; const k = Math.min(la, lb), o = out.at(-1); if (o && s[i].t - o.t < 0.8) { if (k > o.k) Object.assign(o, { t: s[i].t, k }); } else out.push({ t: s[i].t, k }); }
  return out.map((x) => x.t);
}
export interface WarpAsk { dur: number; /** times in which the camera goes with something that moves: nothing may be shifted there */ fixed?: [number, number][]; /** the camera waits a little before these seconds */ holds?: number[]; budget?: number }
/** slows down what is too much and takes the time from quiet parts nearby. null = nothing to do. Start, end and `fixed` parts keep their time */
export function comfortWarp(s: Step[], o: WarpAsk): [number, number][] | null {
  const n = s.length; if (n < 10) return null; const dt = o.dur / n, budget = o.budget ?? COMFORT, d = new Float64Array(n).fill(dt), locked = (i: number) => (o.fixed ?? []).some(([a, b]) => s[i].t > a - 0.05 && s[i].t < b + 0.05), w = Math.round(WINDOW / dt); let want = false;
  const add = (t: number, sec: number, wide: number) => { const l: number[] = []; for (let i = 0; i < n; i++) if (Math.abs(s[i].t - t) <= wide && !locked(i)) l.push(i); if (!l.length) return; const k = l.map((i) => 1 / (0.004 + s[i].load)), q = k.reduce((a, b) => a + b, 0); l.forEach((i, m) => { d[i] += (sec * k[m]) / q; }); want = true; };
  for (const t of turnsBack(s)) add(t, REST, 0.18); for (const t of o.holds ?? []) add(Math.max(0.05, t), 0.4, 0.14);
  for (let round = 0; round < 6; round++) { // movement per real second: windows that hold too much are stretched
    let hit = false; const cum = [0]; for (let i = 0; i < n; i++) cum.push(cum[i] + d[i]); const more = new Float64Array(n).fill(1);
    for (let i = 0, j = 0, sum = 0; i < n; i++) { sum += s[i].load; while (cum[i + 1] - cum[j] > WINDOW) sum -= s[j++].load; if (sum > budget * 1.02) { hit = true; for (let k = j; k <= i; k++) if (!locked(k) && s[k].load > 0.2 * (sum / Math.max(1, i - j + 1))) more[k] = Math.max(more[k], Math.min(1.35, sum / budget)); } }
    if (!hit) break; want = true; for (let i = 0; i < n; i++) d[i] *= more[i];
  }
  if (!want) return null;
  // every free part keeps its length: what was added is taken from its quiet steps, at most down to 0.6 of their time
  for (let a = 0; a < n; ) { if (locked(a)) { d[a++] = dt; continue; } let b = a; while (b < n && !locked(b)) b++;
    let extra = 0; for (let i = a; i < b; i++) extra += d[i] - dt; const calm = (i: number) => d[i] <= dt * 1.001, room = (i: number) => { let m = 0; for (let k = Math.max(a, i - (w >> 2)); k < Math.min(b, i + (w >> 2)); k++) m = Math.max(m, s[k].load / dt); return calm(i) ? 0.4 * dt * Math.max(0, 1 - m / (budget / WINDOW)) : 0; }, r: number[] = []; let have = 0; for (let i = a; i < b; i++) { r.push(room(i)); have += r.at(-1)!; }
    const take = Math.min(extra, have); for (let i = a; i < b; i++) if (!calm(i) && extra > 0) d[i] = dt + (d[i] - dt) * (take / extra); for (let i = a; i < b; i++) if (have > 0) d[i] -= (r[i - a] * take) / have; a = b; }
  // soft changes of pace, then the length of every free part again exactly
  const q = Math.max(1, Math.round(0.1 / dt)), f = d.slice(); for (let i = 0; i < n; i++) { if (locked(i)) continue; let m = 0, c = 0; for (let k = i - q; k <= i + q; k++) if (k >= 0 && k < n && !locked(k)) { m += d[k]; c++; } f[i] = m / c; }
  for (let a = 0; a < n; ) { if (locked(a)) { f[a++] = dt; continue; } let b = a, sum = 0; while (b < n && !locked(b)) sum += f[b++]; for (let i = a; i < b; i++) f[i] *= ((b - a) * dt) / sum; a = b; }
  const out: [number, number][] = [[0, 0]]; let t = 0, far = 0; for (let i = 0; i < n; i++) { t += f[i]; far = Math.max(far, Math.abs(t - (i + 1) * dt)); if ((i + 1) % 3 === 0 || i === n - 1) out.push([+t.toFixed(4), +((i + 1) * dt).toFixed(4)]); }
  out[out.length - 1] = [o.dur, o.dur]; return far < 0.02 ? null : out;
}
/** camera time of a scene time */
export function warped(w: [number, number][] | undefined, t: number): number { if (!w?.length || t <= 0 || t >= w[w.length - 1][0]) return t; let a = 0, b = w.length - 1; while (b - a > 1) { const m = (a + b) >> 1; if (w[m][0] <= t) a = m; else b = m; } const [x0, y0] = w[a], [x1, y1] = w[b]; return x1 > x0 ? y0 + ((y1 - y0) * (t - x0)) / (x1 - x0) : y1; }

// ---------------------------------------------------------------- reading
/** seconds a text needs once it stands: 0.35 + 0.25 for every word; a number is one word */
export const wordsIn = (s: string): number => s.trim().split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
export const readSeconds = (s: string): number => { const n = wordsIn(s); return n ? 0.35 + 0.25 * n : 0; };
/** how many words fit into these seconds */
export const wordsFor = (sec: number): number => Math.max(0, Math.floor((sec - 0.35) / 0.25 + 1e-6));

// ---------------------------------------------------------------- continents
const LAND: Record<string, string> = {
  Africa: 'DZ AO BJ BW BF BI CM CV CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG MW ML MR MU MA MZ NA NE NG RW ST SN SC SL SO ZA SS SD TZ TG TN UG ZM ZW EH RE YT SH',
  'South America': 'AR BO BR CL CO EC GY PY PE SR UY VE FK GF GS', 'North America': 'US CA MX GL GT BZ SV HN NI CR PA CU JM HT DO PR BS TT BB LC VC GD DM AG KN BM PM TC VG VI AI MS MQ GP AW CW SX MF BL KY',
  Europe: 'AL AD AT BY BE BA BG HR CZ DK EE FI FR DE GR HU IS IE IT XK LV LI LT LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SE CH UA GB VA FO GG JE IM GI AX SJ',
  Asia: 'AF AM AZ BH BD BT BN KH CN CY GE IN ID IR IQ IL JP JO KZ KW KG LA LB MY MV MN MM NP KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE HK MO IO',
  Oceania: 'AU NZ PG FJ SB VU NC PF WS TO TV KI NR PW FM MH GU MP AS CK NU TK WF NF PN CX CC', Antarctica: 'AQ TF HM BV',
};
const BY = new Map(Object.entries(LAND).flatMap(([c, l]) => l.split(' ').map((a) => [a, c] as const)));
export const continentOf = (a2: string | undefined): string | undefined => (a2 ? BY.get(a2) : undefined);
