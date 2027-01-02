/** Real models at their true place and size in shot.city ("landmarks") and the look of Indian streets ("street": "india"). Everything here is asked for by name: a city without these fields looks as before. */
type LonLat = [number, number];
export interface Landmark { name: string; /** library id, model file or "find:words" */ model: string; at: LonLat; /** metres from the ground to the tip */ high: number; /** metres from side to side, for the distance of the camera */ wide?: number; /** compass direction its front looks to */ face?: number }

/** places from the footprints in OpenStreetMap; heights: Wikipedia (Red Fort 18 to 33 m: the model is its Lahori Gate), Delhi Tourism */
const KNOWN: (Landmark & { also: RegExp })[] = [
  { name: 'Red Fort', also: /^(the )?(red fort|lal qila|lal quila|lahori gate)( delhi)?$/, model: 'got-mint-red-fort', at: [77.238, 28.6557], high: 33, wide: 55, face: 270 },
  { name: 'Qutub Minar', also: /^(the )?(qutub|qutb|kutub) minar( delhi)?$/, model: 'got-mint-qutub-minar', at: [77.18545, 28.52438], high: 72.5, wide: 26, face: 120 },
  { name: 'Jama Masjid', also: /^(the )?jama masjid( delhi)?$/, model: 'got-mint-jama-masjid-delhi', at: [77.2334, 28.6507], high: 41, wide: 76, face: 90 },
  { name: "Humayun's Tomb", also: /^humayuns? tomb( delhi)?$/, model: 'got-mint-humayuns-tomb', at: [77.25065, 28.5933], high: 47, wide: 59, face: 180 },
];
const AUTO = 'got-mint-auto-rickshaw', plain = (s: string) => s.toLowerCase().replace(/['’.,]/g, '').replace(/\s+/g, ' ').trim();
export const landmarkOf = (name: unknown): Landmark | undefined => { const k = typeof name === 'string' ? KNOWN.find((l) => l.also.test(plain(name))) : undefined; if (!k) return undefined; const { also: _, ...l } = k; return { ...l }; };
export const LANDMARKS = KNOWN.map((l) => l.name);

/** metres between two places (short ways) */
export const apart = (a: LonLat, b: LonLat) => Math.hypot((a[0] - b[0]) * 111320 * Math.cos((a[1] * Math.PI) / 180), (a[1] - b[1]) * 110574);

/** names become model, place and size; a landmark as "place" stands in the picture too. Done before the story looks for its models ("find:", "got-") */
export function cityOrder<T extends Record<string, any>>(o: T): T {
  if (o.use !== 'shot.city') return o; const here = landmarkOf(o.place), list = o.landmarks ?? (here ? [here.name] : undefined), out: any = { ...o };
  if (here) out.place = here.at;
  if (Array.isArray(list)) out.landmarks = list.map((l: any) => (typeof l === 'string' ? landmarkOf(l) ?? l : l && typeof l === 'object' ? { ...landmarkOf(l.name), ...l } : l));
  if (o.street === 'india') out.street = { look: 'india', model: AUTO };
  return out;
}
/** what is wrong with "landmarks" and "street" ('' = fine) */
export function checkLandmarks(order: any): string {
  const o = cityOrder(order), say = `"landmarks" is a list: ready names (${LANDMARKS.join(', ')}) or an own one: {"name": "Eiffel Tower", "model": "find:eiffel tower", "at": [2.2945, 48.8584], "high": 330, "face": 135} (high = metres to the tip, face = compass direction of its front).`;
  if (o.street !== undefined && o.street?.look !== 'india') return 'shot.city: street is "india" (auto-rickshaws, coloured houses with flat roofs, shop signs) or left out.';
  if (o.landmarks === undefined) return ''; if (!Array.isArray(o.landmarks) || !o.landmarks.length) return `shot.city: ${say}`;
  for (const l of o.landmarks) { if (typeof l === 'string') return `shot.city: the landmark "${l}" is not ready-made. ${say}`; if (typeof l?.model !== 'string' || !Array.isArray(l.at) || l.at.length !== 2 || !l.at.every((v: any) => Number.isFinite(Number(v))) || !(Number(l.high) > 0)) return `shot.city: ${say}`; }
  const [first, ...more] = o.landmarks as Landmark[], far = more.find((l) => apart(first.at, l.at) > 1400); if (far) return `shot.city: ${far.name ?? far.model} stands ${(apart(first.at, far.at) / 1000).toFixed(1)} km from ${first.name ?? first.model}, both do not fit in one picture at their true place. Give it a scene of its own.`;
  return '';
}
/** the camera for the first landmark: round its front, from above down to the eye of a bird. A landmark further than the model of the city reaches moves the city to it */
export function landmarkKeys(l: Landmark, dur: number, first: any): any[] {
  const r2 = (x: number) => Math.round(x * 100) / 100, far = Math.max(60, l.high * 1.7, (l.wide ?? l.high * 0.6) * 2.5), orbit = (t: number, radius: number, elevation: number, turn: number, up: number) => ({ t: r2(dur * t), ease: 'inOut', orbit: { target: { at: l.at, alt: r2(l.high * up) }, radius: r2(radius), azimuth: r2(-((l.face ?? 180) + 180) - turn), elevation }, fov: 45 });
  return [{ t: 0, ease: 'inOut', map: { ...first, groundZ: 'auto' } }, orbit(0.5, far * 2.2, 27, 38, 0.3), orbit(1, far, 9, 14, 0.5)];
}
