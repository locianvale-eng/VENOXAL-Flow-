/** Short order shot.cutout -> a map with a person on it, or a person on a ready ground. Pure data, like shots.ts */
import { personProblem } from './elementList';
import { READY_MOVES, walks } from './readyPeople';
import { resolvePlace } from './places';

export const GROUNDS = ['grass', 'desert', 'snow', 'steppe', 'ice'], WAYS = ['right', 'left', 'near', 'away'];
export const CUTOUT_FIELDS = ['model', 'action', 'actions', 'size', 'shadow', 'place', 'from', 'to', 'via', 'heading', 'label', 'walk', 'pitch', 'zoom', 'color', 'ground', 'image', 'horizon', 'go', 'distance', 'face', 'first'];
export const CUTOUT = { what: 'A real person out of ready pictures, 30 to 40 times quicker than shot.person: on a map or the globe (place, or from and to; view: "globe"), on ready ground (ground: grass, desert, snow, steppe, ice; go: right, left, near, away), on a photo (image, horizon 0 to 1) or a background. Feet stay fixed to the ground. first: true = on a map the person is there from the very first picture, not after a moment. model = man, woman, boy, girl, old man, old woman, worker, scientist, pilot, diver, soldier, astronaut; moves: walk, run, idle, talk, point, wave, shocked, fall; actions on words', needs: [] as string[], example: { place: 'Cairo', actions: [{ do: 'wave', t: 2 }] } };
const ONLY_GROUND = ['ground', 'image', 'horizon', 'go', 'distance', 'face'], onMap = (o: any) => o.place !== undefined || o.from !== undefined || o.to !== undefined;
export function checkCutout(o: any): string {
  const map = onMap(o), no = (s: string) => `shot.cutout: ${s}`;
  if (o.action !== undefined && !READY_MOVES.includes(o.action)) return no(`action is one of ${READY_MOVES.join(', ')}. Others: shot.person.`);
  if (map) { const odd = ONLY_GROUND.find((k) => o[k] !== undefined); if (odd) return no(`"${odd}" is for a person on ready ground, not on a map.`); if (o.place === undefined && !(o.from && o.to)) return no('a walk over the map needs "from" and "to".'); if (o.view !== undefined && !['flat', 'globe', 'dive'].includes(o.view)) return no('view is flat, globe or dive.'); }
  if (o.ground !== undefined && !GROUNDS.includes(o.ground)) return no(`ground is one of ${GROUNDS.join(', ')}.`); if (o.go !== undefined && !WAYS.includes(o.go)) return no(`go is one of ${WAYS.join(', ')}.`);
  if ([o.ground, o.image, o.background].filter((x) => x !== undefined).length > 1) return no('take one of ground, image and background.');
  for (const [k, a, b] of [['horizon', 0, 1], ['distance', 2, 40], ['size', 0.2, 4], ['face', -180, 180]] as const) if (o[k] !== undefined && !(Number(o[k]) >= a && Number(o[k]) <= b)) return no(`${k} is ${a} to ${b}.`);
  if (o.actions !== undefined && !(Array.isArray(o.actions) && o.actions.length)) return no('actions is a list such as [{"do":"wave","word":"hello"}].');
  const p = personProblem({ at: [0, 0], acts: o.actions, first: o.first }); return p ? no(p) : '';
}
const clean = <T extends object>(o: T): T => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as T;
/** the order for the free scene "map", or the spec of the scene "cutout" */
export function expandCutout(o: any, dur: number): { map?: any; spec?: any } {
  const { use: _u, say: _s, model = 'man', action, actions, size, shadow, place, from, to, via, heading, label, walk, pitch, zoom, color, ground, image, horizon, go, distance, face, first, elements, background, ...rest } = o, acts = (actions ?? []).map((a: any) => ({ do: a.do, ...(a.t !== undefined ? { t: a.t } : {}), ...(a.word !== undefined ? { word: a.word } : {}) }));
  if (!onMap(o)) { const first = action ?? (go ? 'walk' : 'idle'); return { spec: clean({ scene: 'cutout', model, acts: [...(acts.some((a: any) => a.t !== undefined && a.t <= 0.02) ? [] : [{ t: 0, do: first }]), ...acts], go: go ?? (walks(first) || acts.some((a: any) => walks(a.do)) ? 'right' : undefined), size, shadow, distance, face, horizon, image, background, ground: image || background !== undefined ? undefined : ground ?? 'grass' }) }; }
  const globe = rest.view === 'globe', person = clean({ type: 'person', model, ...(place !== undefined ? { at: place } : { from, via, to }), t: first ? 0 : 0.35, first: first || undefined, dur: walk, action, acts: acts.length ? acts : undefined, size: 1.7 * (size ?? 1), heading, label, shadow, color }), t1 = Math.max(1.2, Math.min(3, dur * 0.5)), many = (x: any) => (x === undefined ? [] : Array.isArray(x) && typeof x[0] !== 'number' ? x : [x]);
  const spot = place !== undefined && (Array.isArray(place) || (() => { try { return !['country', 'state', 'group'].includes(resolvePlace(place, 'area').kind); } catch { return true; } })()), lean = pitch ?? (globe ? undefined : 42);
  const end = globe && place !== undefined ? { at: place, ...(zoom !== undefined ? { zoom } : {}) } : spot ? { at: place, zoom: zoom ?? 5.6, pitch: lean } : { fit: place !== undefined ? place : [from, ...many(via), to], closer: zoom === undefined ? (globe ? -2 : -0.2) : undefined, pitch: lean };
  const camera = globe && place !== undefined ? [{ t: 0, ...end, spin: -35 }, { t: t1, ...end, ease: 'inOut' }] : [{ t: 0, ...end, ...(end.zoom !== undefined ? { zoom: end.zoom - 0.6 } : { closer: globe ? -2 : -0.65 }) }, { t: t1, ...end, ease: 'inOut' }];
  return { map: clean({ camera: camera.map(clean), motion: 'calm', ...rest, use: 'map', background, elements: [person, ...(elements ?? [])] }) };
}
