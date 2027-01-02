/** "map.city": one zoom from the wide map into the real city in 3D. For the story tools it is two pieces that fit picture on picture: a map.flight down to
 *  the city and a shot.city that goes on from its last camera. The editor shows the flight. */
import { cityOrder, landmarkOf } from './landmarks';
import { resolvePlace } from './places';

/** fields that belong to the 3D part, and those that belong to the map part */
const SOLID = ['roofs', 'time', 'end', 'landmarks', 'street', 'width', 'seed', 'res', 'samples', 'stand', 'labels', 'across'], OWN = ['from', 'word', 'occ', 'offset', 'share', 'label', 'sub', 'heading', 'place', 'use'];
/** metres across the picture where the map hands over: closer, satellite pictures of 10 m a dot get soft */
const HAND = 5200;
/** countries where nearly every town house has a flat roof */
const FLAT = new Set('PK BD NP AF IR IQ SY JO IL PS LB SA YE OM AE QA BH KW EG LY TN DZ MA EH SD TD NE ML MR SN BF DJ ER SO GM MX PE BO CV'.split(' '));
export const CITY_MAY = ['from', 'word', 'occ', 'offset', 'label', 'sub', 'heading', ...SOLID];
const SPOT = ['city', 'point'];
/** the name under which the map finds a town: a city state ("Singapore", "Monaco") is the town and not the country; null = no town */
export function townOf(p: unknown): unknown {
  if (Array.isArray(p)) return p.length === 2 && p.every((v) => Number.isFinite(Number(v))) ? p : null; if (typeof p !== 'string') return null; if (landmarkOf(p)) return landmarkOf(p)!.at;
  for (const name of [p, `${p}, ${p}`]) try { if (SPOT.includes(resolvePlace(name, 'point').kind)) return name; } catch { /* the next one */ }
  return null;
}
export const isCity = (p: unknown): boolean => townOf(p) !== null;
/** the country of a town (for the look of its streets) */
export const landOf = (p: unknown): string | undefined => { const t = townOf(p); try { return typeof t === 'string' ? resolvePlace(t, 'point').a2 : undefined; } catch { return undefined; } };

/** order -> [flight, city]; `share` = part of the time the flight takes when no word is given */
export function cityZoom(order: Record<string, any>): [Record<string, any>, Record<string, any>] {
  const o: Record<string, any> = cityOrder({ ...order, use: 'shot.city' }), at = townOf(o.place) ?? o.place, h = Number(o.heading ?? 20), mark = landmarkOf(order.place), name = order.label ?? (typeof order.place === 'string' ? (mark ? mark.name : order.place.split(',')[0]) : undefined), pick = (keys: string[], yes: boolean) => Object.fromEntries(Object.entries(order).filter(([k]) => !OWN.includes(k) && keys.includes(k) === yes));
  const first = order.from === undefined ? { place: at, width: 2400000, pitch: 0 } : { fit: order.from };
  return [
    { ...pick(SOLID, false), use: 'map.flight', style: 'satellite', /* the way down is one even pull: the turns and the blur of a living camera would not fit the first 3D picture */ natural: false, cameraRhythm: 'off', keys: [first, { place: at, width: HAND, pitch: 46, heading: h }], ...(name ? { pins: [{ at, t: 0.5, size: 1.7, label: name, ...(order.sub ? { sub: order.sub } : {}) }, ...(order.pins ?? [])] } : {}) },
    { ...pick(SOLID, true), use: 'shot.city', place: typeof order.place === 'string' && landmarkOf(order.place) ? order.place : at, houses: 'all', end: order.end ?? 'air', ...(order.heading !== undefined ? { heading: h + 30 } : {}) },
  ];
}
/** what is wrong with the place ('' = fine) */
export function checkCityZoom(o: Record<string, any>): string {
  if (!isCity(o.place)) { let kind = ''; try { kind = resolvePlace(String(o.place), 'point').kind; } catch (e) { return `map.city: ${(e as Error).message}`; } return `map.city: "${o.place}" is a ${kind || 'place without a town'}. Give a town, a landmark or [longitude, latitude].`; }
  for (const k of ['word'] as const) if (o[k] !== undefined && typeof o[k] !== 'string') return `map.city: "${k}" is a spoken word: the 3D city is there when it is said.`;
  return '';
}

/** the scenes of a story file with every map.city (and, with `all3d`, every map.place that comes close to a town) as its two pieces. `n` = number in the file */
export function splitCities(scenes: Record<string, any>[], /** "cities": "3d" */ all3d: boolean, india: boolean): Record<string, any>[] {
  return scenes.flatMap((s, i) => {
    if (all3d && s.use === 'shot.city' && s.houses === undefined) s = { ...s, houses: 'all' };
    if (all3d && s.use === 'map.place' && NEAR(s) && !['knowledgia', 'vintage'].includes(s.look) && isCity(s.place)) { const { close: _c, zoom: _z, image: _i, view: _v, ...r } = s; s = { ...r, use: 'map.city' }; }
    if (s.use !== 'map.city') return [{ ...s, n: i + 1 }];
    const land = landOf(s.place); if (s.street === undefined && land === 'IN') s = { ...s, street: india ? 'india' : { look: 'india' } };   // without the model in the library: the houses, no auto-rickshaws
    const { say, narration, word, occ, offset, transition, sfx, sfxVolume, cues, credits, creditIds, opens, closes, overlay, overlays, cutout, fx, duration, dur, caption, avoid, bed, ...order } = s, [map, city] = cityZoom({ ...order });
    return [{ ...clean({ say: say ?? narration, transition, sfx, sfxVolume, cues, credits, creditIds, opens, closes, overlay, overlays, cutout, fx, duration: duration ?? dur, caption, avoid, bed }), ...map, n: i + 1 }, { ...city, ...(FLAT.has(land ?? '') ? { roofs: 'flat' } : {}), n: i + 1, _zoom: clean({ word, occ, offset }) }];
  });
}
const NEAR = (s: Record<string, any>) => s.close === 'city' || s.close === 'district' || Number(s.zoom) >= 10.5, clean = (x: Record<string, any>) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));
