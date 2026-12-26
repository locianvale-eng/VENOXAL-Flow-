/** Where the sun stands: the short formulas of the NOAA solar calculator, good to a fraction of a degree. */
const D = Math.PI / 180, DAYS = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334], MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** "2026-06-21", "06-21" -> day of the year (1..366), NaN = not a date */
export function dayOf(date: unknown): number { const m = /^(?:-?\d{1,4}-)?(\d{1,2})-(\d{1,2})$/.exec(String(date ?? '06-21')); if (!m || +m[1] < 1 || +m[1] > 12 || +m[2] < 1 || +m[2] > 31) return NaN; return DAYS[+m[1] - 1] + +m[2]; }
export const dateText = (day: number): string => { let m = 11; while (m && DAYS[m] >= day) m--; return `${Math.max(1, Math.round(day - DAYS[m]))} ${MONTH[m]}`; };
export const hourText = (h: number): string => { const m = Math.round((((h % 24) + 24) % 24) * 60) % 1440; return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
/** latitude over which the sun stands (degrees) and how many minutes the sun runs ahead of the clock */
export function sunOf(day: number, hour = 12): { lat: number; ahead: number } {
  const g = ((2 * Math.PI) / 365) * (day - 1 + (hour - 12) / 24);
  return { lat: (0.006918 - 0.399912 * Math.cos(g) + 0.070257 * Math.sin(g) - 0.006758 * Math.cos(2 * g) + 0.000907 * Math.sin(2 * g) - 0.002697 * Math.cos(3 * g) + 0.00148 * Math.sin(3 * g)) / D, ahead: 229.18 * (0.000075 + 0.001868 * Math.cos(g) - 0.032077 * Math.sin(g) - 0.014615 * Math.cos(2 * g) - 0.040849 * Math.sin(2 * g)) };
}
/** the point on the Earth right under the sun. hour = sun time at the longitude `lon`, or UTC */
export function underSun(day: number, hour: number, lon: number, utc = false): [number, number] { const s = sunOf(day, hour), x = utc ? -15 * (hour - 12 + s.ahead / 60) : lon - 15 * (hour - 12); return [((((x + 180) % 360) + 360) % 360) - 180, s.lat]; }
/** height of the sun over the horizon and the direction it stands in (0 = north, 90 = east), degrees */
export function sunAt(p: [number, number], under: [number, number]): { up: number; from: number } {
  const a = p[1] * D, d = under[1] * D, H = (p[0] - under[0]) * D, s = Math.sin(a) * Math.sin(d) + Math.cos(a) * Math.cos(d) * Math.cos(H); return { up: Math.asin(Math.max(-1, Math.min(1, s))) / D, from: ((Math.atan2(-Math.sin(H) * Math.cos(d), Math.cos(a) * Math.sin(d) - Math.sin(a) * Math.cos(d) * Math.cos(H)) / D) + 360) % 360 };
}
export interface SunElement { t?: number; until?: number; dur?: number; hour?: number; to?: number; date?: unknown; toDate?: unknown; utc?: boolean }
/** day and hour that an element shows at a second */
export function sunNow(e: SunElement, t: number, dur: number): { day: number; hour: number } {
  const t0 = e.t ?? 0.4, len = e.dur ?? Math.max(1, Math.min(dur, e.until ?? dur) - t0), k = Math.max(0, Math.min(1, (t - t0) / len)), a = dayOf(e.date), b = e.toDate === undefined ? a : dayOf(e.toDate), h = e.hour ?? 12; return { day: a + ((b < a ? b + 365 : b) - a) * k > 365 ? a + ((b < a ? b + 365 : b) - a) * k - 365 : a + ((b < a ? b + 365 : b) - a) * k, hour: h + ((e.to ?? h) - h) * k };
}
export function sunProblem(e: SunElement): string {
  for (const k of ['date', 'toDate'] as const) if (e[k] !== undefined && Number.isNaN(dayOf(e[k]))) return `${k} is a day such as "2026-06-21" or "06-21"`; for (const k of ['hour', 'to'] as const) if (e[k] !== undefined && !(typeof e[k] === 'number' && Math.abs(e[k]!) <= 72)) return `${k} is an hour such as 17.5`; return '';
}
export const sunText = (e: SunElement, t: number, dur: number): string => { const n = sunNow(e, t, dur); return `${dateText(n.day)}, ${hourText(n.hour)} ${e.utc ? 'UTC' : 'sun time'}`; };
