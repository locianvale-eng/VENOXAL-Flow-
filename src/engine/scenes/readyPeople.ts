/**
 * Ready people: every move of a person was rendered once from 16 sides and two camera heights (scripts/blender/cutouts.py, 3D library
 * assets/people/<name>). Here is the plain arithmetic: which picture shows a move at a second, from which side a person is seen, and how far
 * a step goes, so that the feet stay where they stand. No browser, no pictures: readyPeoplePictures.ts draws.
 */
export const READY_MOVES = ['walk', 'run', 'idle', 'talk', 'point', 'wave', 'shocked', 'fall'];
/** pre = pictures of the way in (once), loop = pictures that repeat, foot = the middle between the feet in the picture, metres = how far one loop walks */
export interface PersonClip { pre: number; loop: number; fps: number; w: number; h: number; foot: [number, number]; shadow?: [number, number]; shadowFoot?: [number, number]; metres?: number }
export interface PersonSheet { /** pixels of a metre */ ppm: number; tall: number; sides: number; cams: number[]; /** the shadow is this much smaller */ shadowScale: number; clips: Record<string, PersonClip> }
/** what the job tools add: where the pictures are, one file for each side */
export interface Who { sheet: PersonSheet; files: Record<string, string[]> }
/** the pictures come from the 3D library: only the story tools know where they are */
export function needsWho(x: { who?: unknown; model?: unknown }): void { if (!x.who) throw new Error(`The pictures of the ready person "${x.model ?? 'man'}" are in the 3D library: put the scene in a story.json and run "npm run video" (the editor cannot draw it live).`); }
export interface PersonAct { t: number; do: string }
export interface PersonPart { move: string; /** number of the picture */ i: number; /** strength 0..1 */ a: number }

const FADE = 0.13, smooth = (x: number) => { x = Math.max(0, Math.min(1, x)); return x * x * (3 - 2 * x); };
export const walks = (move: string) => move === 'walk' || move === 'run';
/** usual metres per second */
export const PACE: Record<string, number> = { walk: 1.4, run: 3.9 };

interface Seg { from: number; move: string; /** goes back out of the move, from this picture */ out?: number }
function segments(sheet: PersonSheet, acts: PersonAct[]): Seg[] {
  const clip = (m: string) => sheet.clips[`${m}-${sheet.cams[0]}`], segs: Seg[] = [], plan = [...acts].sort((a, b) => a.t - b.t).filter((a, i, l) => !i || a.do !== l[i - 1].do);
  plan.forEach((a, i) => {
    const last = segs.at(-1), c = last && clip(last.move), reached = last && c?.pre ? Math.min(c.pre - 1, Math.floor((a.t - last.from) * c.fps)) : 0;
    if (last && reached > 1 && a.do !== 'fall') { segs.push({ from: a.t, move: last.move, out: reached }); const t = a.t + (reached + 1) / c!.fps; if (!plan[i + 1] || plan[i + 1].t > t) segs.push({ from: t, move: a.do }); } else segs.push({ from: a.t, move: a.do });
  }); return segs;
}
/** who falls lands after a moment and then stands, before anything else is done */
export function landed(acts: PersonAct[]): PersonAct[] { const l = [...acts].sort((a, b) => a.t - b.t), i = l.findIndex((a) => a.do === 'fall'); if (i < 0) return l; const down = l[i].t + FALL, after = l.slice(i + 1).map((a) => ({ ...a, t: Math.max(a.t, down) })); return [...l.slice(0, i + 1), ...(after[0]?.t <= down ? [] : [{ t: down, do: 'idle' }]), ...after]; }
/** a body does not jump round: from one side to another in about a third of a second, the short way */
export function turning(from: number, to: number, x: number): number { const d = ((((to - from) % 360) + 540) % 360) - 180; return from + d * smooth(x / 0.35); }
/** the pictures at second t: one, or two while one move goes over into the next. walked(a, b) = metres on the ground between two seconds, null = on the spot */
export function partsAt(sheet: PersonSheet, acts: PersonAct[], t: number, walked?: (from: number, to: number) => number): PersonPart[] {
  const segs = segments(sheet, acts); let n = 0; while (n + 1 < segs.length && segs[n + 1].from <= t + 1e-6) n++; if (!segs.length) return [];
  const at = (s: Seg): number => {
    const c = sheet.clips[`${s.move}-${sheet.cams[0]}`], x = Math.max(0, t - s.from), f = Math.floor(x * c.fps + 1e-6); if (s.out !== undefined) return Math.max(0, s.out - f);
    if (c.metres && walked) return Math.floor((walked(s.from, t) / c.metres) * c.loop + 1e-6) % c.loop; return f < c.pre ? f : c.pre + ((f - c.pre) % c.loop);
  }, s = segs[n], now = { move: s.move, i: at(s), a: 1 }, k = (t - s.from) / FADE; if (!n || s.out !== undefined || k >= 1) return [now];
  const p = segs[n - 1]; return [{ move: p.move, i: at(p), a: 1 }, { ...now, a: smooth(Math.max(0, k)) }];
}
/** degrees -> number of the picture's side: 0 = looks at us, 90 = to the right, 180 = away, 270 = to the left */
export const sideOf = (sheet: PersonSheet, deg: number): number => { const n = sheet.sides; return ((Math.round((deg / 360) * n) % n) + n) % n; };
/** the camera height whose pictures fit a view from `deg` degrees above the ground */
export const camOf = (sheet: PersonSheet, deg: number): number => sheet.cams.reduce((a, b) => (Math.abs(b - deg) < Math.abs(a - deg) ? b : a));
/** a way on the picture -> metres of ground and the side the walker is seen from. sx to the right, sy down, both in pixels; px = pixels of a metre */
export function stepOf(sx: number, sy: number, cam: number, px: number): { metres: number; deg: number } { const y = sy / Math.sin((cam * Math.PI) / 180); return { metres: Math.hypot(sx, y) / px, deg: (Math.atan2(sx, y) * 180) / Math.PI }; }

// ---------------------------------------------------------------- a person on ready ground
/** a camera `high` metres above flat ground looks level; everything is measured in parts of the distance: u = to the right, v = down from the horizon */
export interface GroundShot { model: string; acts: PersonAct[]; go?: 'right' | 'left' | 'near' | 'away'; /** metres from the camera */ distance?: number; size?: number; plate?: { u: number; top: number; bottom: number; high: number } | null; /** height of the horizon, 0 = top of the picture */ horizon?: number; face?: number }
export interface Stand { u: number; v: number; /** pixels of a metre = k * picture height */ k: number; deg: number; cam: number; /** parts of the picture height above the ground */ lift: number; /** the part of the plate in the picture: middle and height */ win: { u: number; v: number; h: number } }
export const LENS = 1.5, HIGH = 1.4, FALL = 0.95, LEVEL = 0.45;      // picture heights from eye to picture, metres, seconds of a fall, horizon of a plain background
/** seconds in which the person walks or runs: [from, to, metres per second] */
const going = (acts: PersonAct[], dur: number): [number, number, number][] => acts.flatMap((a, i): [number, number, number][] => (walks(a.do) ? [[a.t, acts[i + 1]?.t ?? dur + 0.2, PACE[a.do]]] : []));
/** metres walked between two seconds */
export function walkedOn(s: GroundShot, dur: number, aspect: number): (from: number, to: number) => number { const w = going(s.acts, dur), k = paceOf(s, dur, aspect).k; return (a, b) => w.reduce((m, [x, y, v]) => m + Math.max(0, Math.min(b, y) - Math.max(a, x)) * v * k, 0); }
/** how far away, and how quick: on a plain background the person crosses the picture a little slower instead of getting tiny */
function paceOf(s: GroundShot, dur: number, aspect: number): { k: number; far: number; way: number } {
  const way = going(s.acts, dur).reduce((m, [a, b, v]) => m + (b - a) * v, 0), side = s.go !== 'near' && s.go !== 'away'; if (!way) return { k: 1, far: s.distance ?? 5, way: 0 };
  if (!side) return { k: 1, far: s.distance ?? (s.plate ? 3.4 : 5.2), way };
  if (s.plate) { const u = s.plate.u - 0.12, far = s.distance ?? Math.max(6, Math.min(11, way / 2 / u)), k = Math.min(1, (2 * far * u) / way); return { k, far, way: way * k }; }   // high grass begins at 13 m
  const far = s.distance ?? Math.max(5.5, Math.min(13, (way * 0.65 - 1) / (aspect / LENS))), all = (far * aspect) / LENS + 1, k = Math.max(0.55, Math.min(1, all / way)); return { k, far, way: way * k };
}
export function standAt(s: GroundShot, t: number, dur: number, aspect: number): Stand {
  const p = paceOf(s, dur, aspect), gone = walkedOn(s, dur, aspect)(0, t), dir = s.go ?? 'right', size = s.size ?? 1, now = s.acts.filter((a) => a.t <= t + 1e-6).at(-1) ?? s.acts[0], fell = now?.do === 'fall' ? t - now.t : 9, plate = s.plate;
  let x = 0, z = p.far; const d = dir === 'right' ? 1 : -1, flat = dir === 'right' || dir === 'left', looks = (a?: PersonAct) => (a && walks(a.do) ? (flat ? 90 * d : dir === 'near' ? -6.3 : 173.7) : s.face ?? (p.way && flat ? 30 * d : 14));
  if (p.way) { if (flat) x = d * (gone - p.way / 2); else { const a = dir === 'near' ? p.way - gone : gone; z = p.far + a; x = 0.11 * a; } }
  const last = s.acts.filter((a) => now && a.t < now.t).at(-1), deg = last ? turning(looks(last), looks(now), t - now.t) : looks(now);
  const u = x / z, tall = 1.8 * size, full = 1 / LENS, horizon = s.horizon ?? LEVEL;
  let h = full; if (plate) { h = full / Math.max(1, Math.min(1.6, (0.4 * z) / (tall * LENS))); h = Math.min(h, (2 * plate.u) / aspect, plate.bottom - plate.top); }
  const v = (plate?.high ?? HIGH) / z, half = (h * aspect) / 2, hold = (a: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.max(lo, Math.min(hi, a)));
  const win = plate ? { u: hold(u * 0.92, half - plate.u, plate.u - half), v: hold(v - 0.25 * h, plate.top + h / 2, plate.bottom - h / 2), h } : { u: 0, v: (0.5 - horizon) * h, h };
  return { u, v, k: size / z / h, deg: deg + (Math.atan(u) * 180) / Math.PI, cam: (Math.atan2(plate?.high ?? HIGH, z) * 180) / Math.PI, lift: fell < FALL ? 1.15 * (1 - (fell / FALL) ** 2) : 0, win };
}
