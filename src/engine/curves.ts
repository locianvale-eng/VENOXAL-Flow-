/**
 * Named curves for a move: how fast it starts and how it lands. One name and one strength (0..1) instead of handles to drag.
 * Written as "snap" or, with a strength, "snap@0.8". Used by map cameras (`curve`, or `ease` of a camera key) and by the
 * keyframes of the editor. Pure functions.
 */
export const CURVES = {
  steady: 'the same speed all the way',
  smooth: 'starts and stops softly',
  settle: 'starts at once, lands slowly',
  launch: 'starts slowly, ends at full speed',
  snap: 'one quick jerk in the first third, then a long landing',
  overshoot: 'goes a little too far and comes back',
} as const;
export type CurveName = keyof typeof CURVES;
export type CurveRef = CurveName | `${CurveName}@${number}`;
export const CURVE_STRENGTH = 0.6;
const c01 = (x: number) => Math.max(0, Math.min(1, x));
export function readCurve(ref: unknown): { name: CurveName; strength: number } | null {
  if (typeof ref !== 'string') return null; const [n, s] = ref.split('@'); if (!Object.prototype.hasOwnProperty.call(CURVES, n)) return null; const k = s === undefined ? CURVE_STRENGTH : Number(s); return Number.isFinite(k) ? { name: n as CurveName, strength: c01(k) } : null;
}
export const isCurve = (ref: unknown): ref is CurveRef => readCurve(ref) !== null;
/** "snap", "snap@0.8" or { name, strength } -> the short form; throws what is wrong */
export function curveRef(v: unknown): CurveRef {
  const o = v && typeof v === 'object' ? (v as { name?: unknown; strength?: unknown }) : null, ref = o ? `${o.name}${o.strength === undefined ? '' : `@${o.strength}`}` : v;
  if (!isCurve(ref) || (o?.strength !== undefined && !(Number(o.strength) >= 0 && Number(o.strength) <= 1))) throw new Error(`curve is one of ${Object.keys(CURVES).join(', ')}, with a strength from 0 to 1 if wanted. Example: {"name":"snap","strength":0.8}`);
  return ref;
}
/** way done; plain "smooth" is the smoothstep that keyframes always had (0 to 1; "overshoot" goes a little above) at the part u of the time */
export function curveAt(ref: unknown, u: number): number {
  const c = readCurve(ref), x = c01(u); if (!c || ref === 'smooth') return x * x * (3 - 2 * x); if (x === 0 || x === 1) return x; const s = c.strength, inOut = (y: number, p: number) => (y < 0.5 ? 0.5 * (2 * y) ** p : 1 - 0.5 * (2 - 2 * y) ** p);
  switch (c.name) {
    case 'steady': return x;
    case 'smooth': return inOut(x, 1 + 3 * s);
    case 'settle': return 1 - (1 - x) ** (1 + 4 * s);
    case 'launch': return x ** (1 + 3 * s);
    case 'snap': return inOut(x ** (1 - 0.45 * s), 1 + 4.5 * s);
    case 'overshoot': { const b = 2.8 * s, y = x - 1; return 1 + (b + 1) * y ** 3 + b * y * y; }
  }
}
/** the curve as an SVG path in a box of w x h, for a small picture on a button */
export function curvePath(ref: unknown, w: number, h: number, pad = 3): string {
  const top = pad + (h - 2 * pad) * 0.18, low = h - pad; return Array.from({ length: 25 }, (_, i) => `${i ? 'L' : 'M'}${(pad + ((w - 2 * pad) * i) / 24).toFixed(1)} ${(low - (low - top) * curveAt(ref, i / 24)).toFixed(1)}`).join('');
}
