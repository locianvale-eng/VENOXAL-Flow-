/**
 * Ready 3D shots: a plane, a ship, a caravan, two people talking ... in a landscape. The camera goes along, then pulls back. A short order becomes
 * a Blender scene (scripts/blender/shots.py builds it). Pure data in, data out, no imports: shared by presets.ts, story.mjs and the editor.
 */
/** at = share of the scene; radius and up in lengths of the model (people: heights); azimuth 0 = behind, 90 = right side, 180 = in front */
type Key = [at: number, radius: number, azimuth: number, elevation: number, up: number, /** looks at a point this far behind the leader */ back?: number];
interface Shot { what: string; /** words for the 3D models, first = leader */ models: string[]; may?: string[]; choices?: Record<string, string[]>; camera: Key[]; fov?: number; example: Record<string, unknown> }

import { checkLandmarks, cityOrder, landmarkKeys, type Landmark } from './landmarks';
import { ACTIONS, checkBuild, DOES, FROMS, PEOPLE, PLACES, planBuild, tallOf } from './build';
const GROUND = ['grass', 'desert', 'snow', 'steppe', 'ice'];
/** who can be "model" in the scenes with people */
const WHO = 'man or farmer, woman, boy, girl, old man, old woman, worker, scientist, pilot, diver, soldier, astronaut, young man, young woman, young indian man, young indian woman, businessman, tourist, police officer, fisherman';
export const SHOTS: Record<string, Shot> = {
  'shot.ground': { what: 'The real ground of a place in 3D (heights and satellite picture): the camera glides down to it. After map.flight it goes on from the very same picture', models: [], may: ['place', 'width', 'pitch', 'heading'], camera: [], example: { place: 'Istanbul' } },
  'shot.city': { what: 'The real buildings of a place in 3D (OpenStreetMap) with windows, streets, trees: the camera comes from the air down into a street (end: "air" = stays above). After map.flight it goes on from the same place. landmarks: real models at their true place and size (Red Fort, Qutub Minar, Jama Masjid, Humayun\'s Tomb or own ones), the camera ends in front of the first; street: "india" = auto-rickshaws, coloured houses with flat roofs, shop signs; houses: "all" = also the houses OpenStreetMap does not have (new stories do this by themselves); across = metres of city that are built; roofs: "flat" = no red roofs (dry countries)', models: [], may: ['place', 'width', 'heading', 'end', 'landmarks', 'street', 'houses', 'across', 'roofs'], choices: { end: ['street', 'air'], houses: ['all', 'map'], roofs: ['flat', 'mixed'] }, camera: [], example: { place: 'New York', time: 'sunset' } },
  'shot.plane': { what: 'A plane flies past above the clouds (over: "land" = above mountains)', models: ['plane'], may: ['over'], choices: { over: ['clouds', 'land'] }, camera: [[0, 1.4, 150, 10, 0], [0.55, 2.1, 65, 9, 0], [1, 3.8, 28, 17, 0]], example: {} },
  'shot.helicopter': { what: 'A helicopter flies to a small green island (place: arctic, desert, sea, city, mountain or island)', models: ['helicopter'], may: ['place'], choices: { place: ['island', 'arctic', 'desert', 'sea', 'city', 'mountain'] }, camera: [[0, 1.9, 128, 7, 0], [0.45, 2.3, 48, 13, 0], [1, 5.6, 16, 20, -0.5]], example: {} },
  'shot.ship': { what: 'A ship at sea with waves and a wake', models: ['ship'], camera: [[0, 0.95, 140, 7, 0.08], [0.45, 1.7, 70, 12, 0.05], [1, 3, 38, 27, 0]], example: {} },
  'shot.train': { what: 'A train on its track through the country', models: ['train'], may: ['ground'], choices: { ground: GROUND }, camera: [[0, 0.62, 158, 7, 0.02], [0.5, 0.95, 122, 12, 0], [1, 2.4, 60, 24, 0]], example: {} },
  'shot.trucks': { what: 'A row of trucks on a road (count 1 to 8)', models: ['truck'], may: ['ground', 'count'], choices: { ground: GROUND }, camera: [[0, 1.5, 155, 8, 0.1], [0.5, 2.9, 128, 15, 0, 0.2], [1, 6.6, 118, 24, 0, 2.6]], example: { ground: 'desert' } },
  'shot.submarine': { what: 'A submarine under water, light from above', models: ['submarine'], camera: [[0, 0.8, 145, 2, 0], [0.5, 1.15, 95, 4, 0], [1, 2.1, 50, 10, 0]], example: {} },
  'shot.caravan': { what: 'Camels walk through the dunes behind their leader (count 1 to 9)', models: ['camel', 'man'], may: ['ground', 'count'], choices: { ground: GROUND }, camera: [[0, 2.4, 140, 6, 0.45], [0.5, 4.2, 105, 9, 0.2, 0.3], [1, 11, 120, 15, 0, 3.6]], example: {} },
  'shot.soldiers': { what: 'Soldiers march in step (count 1 to 16)', models: ['soldier'], may: ['ground', 'count'], choices: { ground: GROUND }, camera: [[0, 2.6, 165, 5, 0.6], [0.5, 4, 142, 9, 0.4], [1, 7.5, 135, 20, 0.2, 1]], example: {} },
  'shot.walk': { what: `One person (model: ${WHO}) walks along a road (action: "run" = runs, "swim" = swims in the sea, "dive" = under water, "climb" = up a ladder on a cliff). road: false = no road, over open ground; trail: "#ffc814" = a glowing line on the ground behind the person`, models: ['man'], may: ['ground', 'action', 'road', 'trail'], choices: { ground: GROUND, action: ['walk', 'run', 'swim', 'dive', 'climb'] }, camera: [[0, 2.1, 160, 4, 0.62], [0.5, 2.8, 110, 6, 0.55], [1, 7.5, 25, 14, 0.4]], example: {} },
  'shot.talk': { what: `Two people face to face, the lips follow the voice (actions for both: ${ACTIONS.join(', ')}; or on a word: [{"who": 2, "do": "shocked", "word": "gone"}])`, models: ['man', 'woman'], may: ['ground', 'actions'], choices: { ground: GROUND }, camera: [[0, 2.05, 24, 3, 0.74], [0.5, 1.95, -20, 3, 0.76], [1, 3, 0, 6, 0.62]], fov: 42, example: {} },
  'shot.wall': { what: `One person stands in front of a real mountain, made from real height data and satellite pictures (place: a mountain or [longitude, latitude] of its top; side: north, east, south, west = where the person stands, usual: where it looks highest). The camera goes from the person's back to the whole wall. action: look, ${ACTIONS.join(', ')}; face: "camera" or "wall". Labels hold on to "peak"`, models: ['man'], may: ['place', 'side', 'action', 'actions', 'face', 'ground'], choices: { action: ['look', ...ACTIONS], side: ['north', 'east', 'south', 'west'], face: ['camera', 'wall'], ground: GROUND }, camera: [[0, 3, 180, 2, 1], [1, 5, 180, 5, 1]], fov: 60, example: { place: 'Nanga Parbat' } },
  'shot.person': { what: `One person faces the camera (action: ${ACTIONS.join(', ')}); with "talk" the lips follow the voice. Several on words: actions: [{"do": "scared", "word": "noise"}]`, models: ['man'], may: ['ground', 'action', 'actions'], choices: { ground: GROUND, action: ACTIONS }, camera: [[0, 1.3, 172, 2, 0.74], [0.5, 1.7, 186, 3, 0.68], [1, 2.6, 196, 5, 0.58]], fov: 42, example: { action: 'wave' } },
  'shot.fall': { what: 'One person falls: place "hole" (runs and leaps into a hole in the ground), "sky" (from high above the clouds) or "tunnel" (deep into the earth). Out again: "up" (rises through the tunnel, slower and slower), "daylight" (the mouth is near), "edge" (comes up out of the hole, stops at the rim: actions: [{"m": 10, "word": "Ten"}, {"do": "reach", "word": "hand"}, {"m": 0, "word": "stop"}], m = metres below the edge). at = second of the leap into the hole', models: ['man'], may: ['place', 'ground', 'at', 'actions'], choices: { place: ['hole', 'sky', 'tunnel', 'up', 'daylight', 'edge'], ground: GROUND }, camera: [[0, 2.5, 128, 7, 0.54], [0.325, 2.6, 112, 18, 0.54], [0.525, 2.85, 128, 56, 0.46], [0.7, 2.5, 160, 78, 0.46], [1, 2.8, 176, 80, 0.46]], fov: 46, example: { place: 'tunnel' } },
  'shot.earth': { what: 'The cut Earth: the globe opens, its layers show, a straight tunnel between any two places, a person falls through it with real depth, speed and time (no air, no friction). closed: true = starts with the whole globe, which then opens; run: [first, last] = minutes of the fall shown in this scene ([0, 20] = to the middle; the way takes about 40, later minutes = back again and again); gravity: true = an arrow to the middle of the Earth; close: true = the camera goes with the person; numbers: false = no speed and depth', models: ['man'], may: ['from', 'to', 'closed', 'run', 'gravity', 'close', 'numbers', 'layers'], camera: [[0, 124, 0, 20, -1], [1, 114, 0, 12, -1]], example: { from: 'Delhi', to: 'New York', closed: true } },
  'shot.explosion': { what: 'A building blows up: flash, fire, smoke, flying pieces (at = second of the blast)', models: [], may: ['ground', 'at'], choices: { ground: GROUND }, camera: [[0, 46, 24, 5, 6], [0.3, 50, 20, 6, 9], [1, 98, 6, 11, 17]], example: { ground: 'desert' } },
  'shot.storm': { what: 'A ship in a storm: high waves, rain, lightning (over: "land" = palms on the shore)', models: ['ship'], may: ['over', 'ground'], choices: { over: ['sea', 'land'], ground: GROUND }, camera: [[0, 1.15, 145, 5, 0.04], [0.5, 1.5, 110, 7, 0.04], [1, 2.5, 66, 11, 0]], example: {} },
  'shot.scan': { what: 'A laser sheet runs over a thing and turns it into a hologram net (model = any model word, or "iceberg" or "island"; sweeps = how often)', models: ['ship'], may: ['color', 'sweeps'], camera: [[0, 1.9, 150, 14, 0], [0.55, 2.35, 112, 17, 0], [1, 2.45, 62, 21, 0]], fov: 42, example: { model: 'submarine' } },
  'shot.size': { what: 'Straight from above: how large a place really is, two rulers count up (area: [30, 60] metres). With to: { name, distance } the camera pulls back and shows the metres to a second place', models: [], may: ['area', 'what', 'ground', 'name', 'to'], choices: { what: ['island', 'iceberg'], ground: ['sea', ...GROUND] }, camera: [[0, 1, 0, 87, 0], [1, 1, 0, 87, 0]], example: { area: [30, 60], name: 'The island', to: { name: 'Next island', distance: 700 } } },
  'shot.build': { what: `One scene built from several things and actions, each on its spoken word. place: ${PLACES.join(', ')}. objects: island or iceberg (size, cover, inside, depth), drill, house, flag or any 3D model. actions: ${DOES.join(', ')}. camera: ${FROMS.join(', ')}`, models: [], may: ['place', 'objects', 'actions', 'camera'], choices: {}, camera: [], example: { place: 'arctic', objects: [{ name: 'island', model: 'island', size: [30, 60], cover: 'dirt' }, { name: 'heli', model: 'helicopter' }], actions: [{ who: 'heli', do: 'land', on: 'island', t: 2.6 }], camera: [{ look: 'heli', from: 'low' }, { look: 'island', from: 'top', t: 3.4 }] } },
};
export const SHOT_FIELDS = ['model', 'models', 'size', 'time', 'seed', 'res', 'samples', 'stand', 'labels'];
import { zoomOfWidth } from './flightPath';
import { resolvePlace } from './places';
export const isShot = (use: unknown): boolean => typeof use === 'string' && use.startsWith('shot.') && use !== 'shot.cutout';   // shot.cutout is drawn from ready pictures, without Blender
/** metres of a model by its word (people: how tall) */
const SIZES: [RegExp, number][] = [[/fighter|jet|hornet/, 17], [/helicopter/, 14], [/submarine/, 110], [/caravel|galleon|viking/, 30], [/boat|canoe|trawler/, 14], [/ship|tanker|carrier/, 180], [/train|locomotive/, 75], [/truck|tank|bus/, 14], [/car|taxi|jeep/, 4.5], [/camel|horse|elephant/, 3.1], [/plane|airliner|globemaster/, 60]];
/** the id of a library model, such as v3d-a320-nologo: its name need not say what it is, so the scene does */
const isId = (word: string): boolean => /^[a-z0-9]+-[a-z0-9-]+$/i.test(word) && !PEOPLE.test(word);
/** other views for other moves: shot.walk by its action, shot.fall by its place */
const VIEWS: Record<string, Key[]> = {
  swim: [[0, 1.9, 62, 12, 0], [0.5, 2.2, 100, 9, 0], [1, 4.6, 35, 24, 0]], dive: [[0, 1.9, 118, -4, 0], [0.5, 1.8, 84, 3, 0], [1, 3, 48, 14, 0]], climb: [[0, 1.75, 62, 4, 0.66], [0.5, 2.3, 42, -8, 0.6], [1, 5.2, 28, 22, 0.35]],
  sky: [[0, 1.95, 150, -14, 0], [0.5, 2.3, 118, 12, 0], [1, 3.4, 92, 40, 0]], tunnel: [[0, 1.55, 130, 54, 0], [0.5, 1.6, 168, 70, 0], [1, 2.6, 200, 82, 0]],
  up: [[0, 1.7, 150, 60, 0.5], [0.5, 1.9, 176, 72, 0.5], [1, 1.6, 205, 58, 0.5]], daylight: [[0, 1.5, 150, -58, 0.5], [1, 1.9, 190, -74, 0.6]], edge: [[0, 3.4, 172, 78, -0.9, 0.1], [0.5, 2.5, 178, 56, -0.45, -0.35], [1, 1.5, 190, 44, -0.3, -0.5]],
};
export const sizeOf = (word: string, use = ''): number => PEOPLE.test(word) && !isId(word) ? tallOf(word) : SIZES.find(([r]) => r.test(word.toLowerCase()))?.[1] ?? { 'shot.plane': 60, 'shot.helicopter': 14, 'shot.ship': 180, 'shot.storm': 180, 'shot.train': 75, 'shot.trucks': 14, 'shot.submarine': 110, 'shot.caravan': 3.1 }[use] ?? 1.75;
const TIMES: Record<string, any> = {
  day: { sun: { azimuth: 140, elevation: 40, energy: 3.2 }, haze: { color: '#bdd2e4', byPitch: false }, clouds: 0.45 },
  sunset: { sun: { azimuth: 215, elevation: 9, energy: 3, color: '#ffb072' }, haze: { color: '#e6b58f', byPitch: false }, clouds: 0.55 },
  grey: { sun: { azimuth: 150, elevation: 55, energy: 1.2 }, haze: { color: '#b4bfc7', byPitch: false }, sky: ['#7f8f9b', '#b9c3ca'] },
  night: { sun: { azimuth: 230, elevation: 32, energy: 0.22, color: '#9db8ff' }, haze: { color: '#1a2740', byPitch: false }, sky: ['#060b18', '#1f2f4d'] },
};

/** tops of famous walls that are not in the list of places */
const PEAKS: Record<string, [number, number]> = { 'nanga parbat': [74.5892, 35.2375], eiger: [8.0053, 46.5776], 'el capitan': [-119.6377, 37.7341], 'half dome': [-119.5332, 37.746], annapurna: [83.8203, 28.5961], 'ama dablam': [86.8613, 27.8614], kailash: [81.3119, 31.0672], 'mount kailash': [81.3119, 31.0672], 'fitz roy': [-73.0433, -49.2713], 'cerro torre': [-73.0981, -49.2927], 'mount thor': [-65.3167, 66.5333], 'grandes jorasses': [6.9881, 45.8689], lhotse: [86.9333, 27.9617], makalu: [87.0886, 27.8897], kanchenjunga: [88.1475, 27.7025], 'nanda devi': [79.9708, 30.3758], 'table mountain': [18.403, -33.9575], uluru: [131.0369, -25.345] };
const peakOf = (p: unknown): [number, number] => (Array.isArray(p) ? (p as [number, number]) : PEAKS[String(p).toLowerCase().trim()] ?? (resolvePlace(p as string, 'point').lonLat as [number, number]));
const PERSON = new Set(['shot.wall', 'shot.soldiers', 'shot.walk', 'shot.talk', 'shot.person', 'shot.fall']);
/** rotors, a laser sheet change too much from picture to picture: made-up frames would not be used there, trying them only costs time (measured: 65 s became 73 s) */
const EVERY_FRAME = new Set(['shot.helicopter', 'shot.scan']);

/** what is wrong with the fields of a shot ('' = fine) */
export function checkShot(o: any): string {
  const s = SHOTS[o.use]; if (!s) return ''; if (o.use === 'shot.build') { const e = checkBuild(o); if (e) return e; return o.time !== undefined && !TIMES[o.time] ? `shot.build: time is one of ${Object.keys(TIMES).join(', ')}.` : ''; }
  if (o.overlay) return `${o.use} takes no overlay. Use "overlays" of the story scene for words.`;
  for (const [k, all] of Object.entries(s.choices ?? {})) if (o[k] !== undefined && !all.includes(o[k])) return `${o.use}: ${k} is one of ${all.join(', ')}.`;
  if (o.use === 'shot.city') { const e = checkLandmarks(o); if (e) return e; if (o.across !== undefined && !(Number(o.across) >= 1500 && Number(o.across) <= 12000)) return 'shot.city: "across" is 1500 to 12000 (metres of city that are built).'; o = cityOrder(o); }
  if (o.use === 'shot.ground' || o.use === 'shot.city') { if (typeof o.place === 'string') try { resolvePlace(o.place, 'point'); } catch (e) { return `${o.use}: ${(e as Error).message}`; } for (const [k, a, b] of [['width', 300, 40000], ['pitch', 0, 78]] as const) if (o[k] !== undefined && !(Number(o[k]) >= a && Number(o[k]) <= b)) return `${o.use}: "${k}" is ${a} to ${b}${k === 'width' ? ' (metres across the picture)' : ' (0 = straight down)'}.`; }
  if (o.stand !== undefined && !(Array.isArray(o.stand) && o.stand.every((c: any) => c && typeof (c.src ?? c.file) === 'string' && (c.h === undefined || Number(c.h) > 0) && (c.at === undefined || typeof c.at === 'string' || (Array.isArray(c.at) && c.at.length === 2))))) return `${o.use}: "stand" is a list of cut-outs in the scene, such as [{"src": "cat.jpg", "h": 1.2, "at": [2, 1]}] (h = height in metres, at = metres right and towards the camera${['shot.ground', 'shot.city'].includes(o.use) ? ', or a place' : ''}).`;
  if (o.time !== undefined && !TIMES[o.time]) return `${o.use}: time is one of ${Object.keys(TIMES).join(', ')}.`;
  if ((o.model !== undefined || o.models !== undefined) && !s.models.length) return `${o.use} has no model to choose.`;
  if (o.model !== undefined && (typeof o.model !== 'string' || !o.model)) return `${o.use}: "model" is a word, such as "${s.models[0]}".`;
  if (o.models !== undefined && (!Array.isArray(o.models) || !o.models.length || o.models.some((m: any) => typeof m !== 'string' || !m))) return `${o.use}: "models" is a list of words, such as ${JSON.stringify(s.models)}.`;
  if (o.use === 'shot.fall' && o.actions !== undefined) {
    if (o.place !== 'edge') return 'shot.fall: "actions" work with place "edge".';
    if (!Array.isArray(o.actions) || o.actions.some((a: any) => !a || (a.do !== 'reach' && !(a.do === undefined && Number(a.m) >= 0)) || (a.word === undefined && a.t === undefined))) return 'shot.fall: "actions" is a list such as [{"m": 10, "word": "Ten"}, {"do": "reach", "word": "hand"}, {"m": 0, "word": "stop"}].';
    return '';
  }
  if (o.use === 'shot.earth') {
    try { const [a, b] = ends(o); if (Math.hypot(a.lonLat[0] - b.lonLat[0], a.lonLat[1] - b.lonLat[1]) < 3) return 'shot.earth: "from" and "to" are nearly the same place.'; } catch (e) { return `shot.earth: ${(e as Error).message}`; }
    if (o.run !== undefined && !(Array.isArray(o.run) && o.run.length === 2 && o.run.every((x: any) => Number(x) >= 0) && Number(o.run[1]) > Number(o.run[0]))) return 'shot.earth: "run" is the first and the last minute of the fall, such as [0, 20].';
  }
  if (o.use === 'shot.wall') {
    if (o.place === undefined) return 'shot.wall needs "place": a mountain such as "Nanga Parbat" or [longitude, latitude] of its top.';
    try { const p = peakOf(o.place); if (Math.abs(p[1]) > 82) return 'shot.wall: there are no sharp pictures and heights that far north or south.'; } catch (e) { return `shot.wall: ${(e as Error).message}`; }
  }
  if (o.use === 'shot.walk') {
    if (o.road !== undefined && typeof o.road !== 'boolean') return 'shot.walk: "road" is false (open ground) or true.';
    if (o.trail !== undefined && !/^#[0-9a-f]{6}$/i.test(o.trail)) return 'shot.walk: "trail" is a colour such as "#ffc814".';
    const wet = ['swim', 'dive', 'climb'].includes(o.action) && ['road', 'trail'].find((k) => o[k] !== undefined); if (wet) return `shot.walk: "${wet}" is for walking and running, not for "${o.action}".`;
  }
  const timed = Array.isArray(o.actions) && o.actions.length && o.actions.every((a: any) => a && typeof a === 'object');
  if (timed) for (const [i, a] of o.actions.entries()) {
    const odd = Object.keys(a).find((k) => !['do', 'who', 'word', 'occ', 'offset', 't'].includes(k)); if (odd) return `${o.use}: actions[${i}] does not know "${odd}". It takes do, word (or t)${o.use === 'shot.talk' ? ', who (1 or 2)' : ''}.`;
    if (!ACTIONS.includes(a.do) || a.do === 'sit') return `${o.use}: actions[${i}] "do" is one of ${ACTIONS.filter((x) => x !== 'sit').join(', ')}.`;
    if (a.word === undefined && a.t === undefined) return `${o.use}: actions[${i}] (${a.do}) needs "word" (a spoken word) or "t" (seconds into the scene).`;
    if (a.who !== undefined && !(o.use === 'shot.talk' && [1, 2].includes(Number(a.who)))) return `${o.use}: "who" is 1 or 2, and only in shot.talk.`;
  } else if (o.use === 'shot.person' && o.actions !== undefined) return 'shot.person: "actions" is a list such as [{"do": "scared", "word": "noise"}]. For one movement take "action".';
  if (timed && o.action === 'sit') return `${o.use}: who sits stays seated. Take another "action" before the others.`;
  if (!timed && o.actions !== undefined && (!Array.isArray(o.actions) || o.actions.length !== 2 || o.actions.some((a: any) => !ACTIONS.includes(a)))) return `${o.use}: "actions" is a list of two of ${ACTIONS.join(', ')}.`;
  if (o.area !== undefined && !(Array.isArray(o.area) && o.area.length === 2 && o.area.every((x: any) => Number(x) > 0))) return `${o.use}: "area" is width and length in metres, such as [30, 60].`;
  if (o.to !== undefined && o.use !== 'shot.earth' && !(o.to && typeof o.to === 'object' && Number(o.to.distance) > 0)) return `${o.use}: "to" needs a distance in metres, such as {"name": "Next island", "distance": 700}.`;
  if (o.to && o.use === 'shot.size' && Number(o.to.distance) < Math.max(...(o.area ?? [30, 60])) * 1.6) return `${o.use}: the second place is only ${o.to.distance} m away, that is inside or beside the first one.`;
  for (const k of ['count', 'at', 'size', 'sweeps']) if (o[k] !== undefined && !(Number(o[k]) > 0)) return `${o.use}: "${k}" is a number above 0.`;
  return '';
}

/** order -> visual for story.mjs: {type:"blender", spec} for a scene of `dur` seconds. `cast` holds words; scripts/blender.mjs finds the models */
export function expandShot(o: any, dur: number, /** width / height of the picture */ aspect = 9 / 16): { type: 'blender'; spec: any; res?: string; samples?: number } {
  const s = SHOTS[o.use], { use, say, look, captions, background, transition, duration, sfx, overlay, t, dur: _d, step, res, samples, model, models, size, time, stand: _s, labels: _l, ...rest } = o, r2 = (x: number) => Math.round(x * 100) / 100;
  const words: string[] = models ?? (model ? [model, ...s.models.slice(1)] : s.models), side = Number(rest.seed ?? 0) % 2 ? -1 : 1, unit = s.models.length ? PERSON.has(use) ? Math.max(...words.slice(0, 2).map(tallOf)) : Number(size ?? (/^(iceberg|island)$/.test(words[0]) ? 60 : sizeOf(words[0], use))) : 1;
  const people = ['shot.wall', 'shot.soldiers', 'shot.walk', 'shot.talk', 'shot.person', 'shot.fall'].includes(use), storm = use === 'shot.storm', wet = use === 'shot.submarine' || rest.action === 'dive';
  if (use === 'shot.fall' && rest.actions) { rest.plan = (rest.actions as any[]).map((a) => [r2(Math.max(0, Math.min(dur, Number(a.t)))), a.do ?? Number(a.m)]); delete rest.actions; }
  if (use !== 'shot.build' && rest.actions?.[0] && typeof rest.actions[0] === 'object') { const all = rest.actions as any[], plan = (who: number, first: string) => [[0, first], ...all.filter((a) => Number(a.who ?? 1) === who).map((a) => [r2(Math.max(0, Math.min(dur, Number(a.t)))), a.do]).sort((a: any, b: any) => a[0] - b[0])]; if (use === 'shot.talk') rest.plans = [plan(1, 'talk'), plan(2, 'talk')]; else rest.plan = plan(1, rest.action ?? 'idle'); delete rest.actions; }
  if (use === 'shot.wall') { rest.peak = peakOf(rest.place); delete rest.place; if (rest.side) rest.side = { north: 0, east: 90, south: 180, west: 270 }[rest.side as string]; }
  const view = VIEWS[use === 'shot.walk' ? rest.action : use === 'shot.fall' ? rest.place : ''], keys = view ?? (use === 'shot.fall' && rest.at ? s.camera.map(([at, ...k], i) => [[0, at * (Number(rest.at) / dur) / 0.36, Math.min(0.9, Number(rest.at) / dur + 0.17), Math.min(0.95, Number(rest.at) / dur + 0.34), 1][i], ...k] as Key) : s.camera);
  const front = use === 'shot.person', lit = TIMES[time ?? 'day'];   // a face needs the sun in front of it
  const air = front ? { ...lit, sun: { ...lit.sun, azimuth: 330 } } : use === 'shot.wall' && (time ?? 'day') === 'day' ? { ...lit, sun: { ...lit.sun, azimuth: 108, elevation: 36 } } : storm ? { sun: { azimuth: 150, elevation: 50, energy: 0.9 }, haze: { color: '#6f7f88', byPitch: false }, sky: ['#2f3b44', '#7d8b93'] } : wet ? { sun: { azimuth: 170, elevation: 74, energy: 2.2, color: '#9fe3ff' }, haze: { color: '#0b5570', byPitch: false }, sky: ['#2b93b0', '#0b5570'] } : TIMES[time ?? 'day'];
  if (use === 'shot.ground') return groundShot(rest, dur, res, samples, lit);
  if (use === 'shot.earth') return earthShot(rest, dur, res, samples, words[0], side);
  if (use === 'shot.city') return cityShot(rest, dur, res, samples, time ?? 'day');
  if (use === 'shot.build') { const { place, objects: _o, actions: _a, camera: _c, ...more } = rest, p = planBuild(rest, dur, (w) => sizeOf(w), aspect); return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: { ...lit, haze: false, view: 'Khronos PBR Neutral', ...(p.still ? {} : { interpolate: false }), objects: [{ kind: 'shot', name: 'build', air: lit.haze.color, ...more, model: 'build', build: p.build, cast: p.cast }], camera: p.camera } }; }
  if (use === 'shot.size') return sizeShot(rest, dur, res, samples, lit);
  const lumpy = use === 'shot.scan' && /^(iceberg|island)$/.test(words[0]) ? words[0] : null;
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: {
    ...(use === 'shot.scan' ? { ...air, sun: { azimuth: 330, elevation: 40, energy: 2.2 }, sky: ['#03070d', '#0b1a28'] } : air), haze: false, view: 'Khronos PBR Neutral', ...(EVERY_FRAME.has(use) ? { interpolate: false } : {}),
    objects: [{ kind: 'shot', name: 'hero', air: air.haze.color, ...rest, model: use.slice(5), ...(lumpy ? { what: lumpy, size: Number(size ?? 60) } : {}), cast: lumpy ? [] : words.map((word, i) => ({ word, lengthM: PERSON.has(use) || (PEOPLE.test(word) && !(i === 0 && isId(word))) ? tallOf(word) : people || (sizeOf(word) === 1.75 && !(i === 0 && isId(word))) ? 1.75 : Number(size ?? sizeOf(word, use)) })) }],
    camera: keys.map(([at, radius, azimuth, elevation, up, back = 0]) => ({ t: r2(at * dur), ease: 'inOut', orbit: { target: { follow: 'hero', offset: [0, r2(-back * unit), r2(up * unit + (s.models.length && !people && use !== 'shot.caravan' ? unit * 0.05 : 0))] }, radius: r2(radius * unit), azimuth: azimuth * side, elevation }, fov: s.fov ?? 50 })) } };
}

/** the two mouths of the tunnel */
const ends = (o: any) => [o.from ?? 'Delhi', o.to ?? 'New York'].map((p) => { const l = Array.isArray(p) ? { lonLat: p as [number, number], name: '' } : resolvePlace(p, 'point'); return { lonLat: l.lonLat as [number, number], name: Array.isArray(p) ? '' : String(p) }; });
/** the globe cut open along the plane of both places (scripts/blender/tunnel.py works out the fall) */
function earthShot(o: any, dur: number, res: any, samples: any, word: string, side: number): { type: 'blender'; spec: any; res?: string; samples?: number } {
  const [a, b] = ends(o), { from: _f, to: _t, run, close, ...rest } = o, r2 = (x: number) => Math.round(x * 100) / 100, near = close ?? false;
  const key = (at: number, radius: number, azimuth: number, elevation: number, target: any) => ({ t: r2(at * dur), ease: 'inOut', orbit: { target, radius, azimuth: azimuth * side, elevation }, fov: 50 }), mid = [0, 1, 0], go = { follow: 'hero', offset: [0, 0, 1] };
  const camera = near ? [key(0, 80, -16, 12, go), key(1, 62, 8, 7, go)] : o.closed ? [key(0, 134, -52, 24, mid), key(0.36, 120, -36, 21, mid), key(1, 112, -20, 15, mid)] : [key(0, 122, -24, 17, mid), key(1, 113, 14, 12, mid)];
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: { sun: { azimuth: 215, elevation: 42, energy: 2.6 }, haze: false, view: 'Khronos PBR Neutral', sky: ['#02050c', '#0a1730'], interpolate: false, objects: [{ kind: 'shot', name: 'hero', ...rest, model: 'earth', a: a.lonLat, b: b.lonLat, names: [a.name, b.name], close: near, layers: o.layers ?? !!o.closed, ...(run ? { run: run.map(Number) } : {}), cast: [{ word, lengthM: 1.75 }] }], camera } };
}

/** straight down on a place, then back until the second one is in the picture too */
function sizeShot(o: any, dur: number, res: any, samples: any, air: any): { type: 'blender'; spec: any; res?: string; samples?: number } {
  const [w, l] = [...(o.area ?? [30, 60])].map(Number).sort((a, b) => a - b), r1 = (x: number) => Math.round(x * 100) / 100, near = Math.max((l * 1.75) / 0.93, (w * 2.6) / 0.52), d = Number(o.to?.distance ?? 0), size = Number(o.to?.size ?? l);
  const key = (at: number, y: number, radius: number, elevation: number) => ({ t: r1(at * dur), ease: 'inOut', orbit: { target: { follow: 'hero', offset: [0, r1(y), 0] }, radius: r1(radius), azimuth: 0, elevation }, fov: 50 });
  const camera = d ? [key(0, 0, near * 0.9, 80), key(0.2, 0, near, 88), key(0.46, 0, near * 1.02, 88), key(0.72, d / 2, (d * 1.32 + size) / 0.93, 88), key(1, d / 2, (d * 1.38 + size) / 0.93, 88)] : [key(0, 0, near * 0.85, 74), key(0.3, 0, near, 88), key(1, 0, near * 1.06, 88)];
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: { ...air, haze: false, view: 'Khronos PBR Neutral', interpolate: false, objects: [{ kind: 'shot', air: air.haze.color, ...o, name: 'hero', ...(o.name ? { title: String(o.name) } : {}), area: [w, l], model: 'size', cast: [] }], camera } };
}

/** speed with which the 3D part of a map.city begins and ends (1 = even) */
const LAND = [2.3, 0.14];
/** zoom steps a second with which a shot.city of `dur` seconds takes over from the map: the flight before arrives with the same speed */
export function cityFlow(spec: any, dur: number): number {
  const [a, b] = spec.camera, m = a?.map; if (!m || !b?.orbit || !Array.isArray(b.ease)) return 0; const far = (2880 * 40075016.686 * Math.cos((m.center[1] * Math.PI) / 180)) / (256 * 2 ** m.zoom);
  return Math.max(0, Math.log2(far / b.orbit.radius)) * b.ease[0] / Math.max(0.3, b.t || dur);
}
/** real buildings: from the air (or from where the flight stopped) around the place, then down into a street that place.mjs finds in the map data */
function cityShot(order: any, dur: number, res: any, samples: any, time: string): { type: 'blender'; spec: any; res?: string; samples?: number } {
  const { use: _u, ...o } = cityOrder({ ...order, use: 'shot.city' }), marks = o.landmarks as Landmark[] | undefined;
  if (!o.place && !o.start && !marks) throw new Error('shot.city needs a place (or a map.flight right before it). Example: {"use":"shot.city","place":"New York"}');
  const at = (marks ? marks[0].at : o.place ? (Array.isArray(o.place) ? o.place : resolvePlace(o.place, 'point').lonLat) : o.start.center) as [number, number], air = TIMES[time], lit = ({ sunset: 0.45, night: 1, grey: 0.15 } as Record<string, number>)[time] ?? 0, width = Number(o.width ?? 900), h = Number(o.heading ?? (o.start?.bearing ?? 0) + 30), r2 = (x: number) => Math.round(x * 100) / 100, dark = time === 'night';
  const first = o.start ?? { center: at, zoom: zoomOfWidth(width * 2, at[1]), pitch: 38, bearing: h - 40 }, orbit = (radius: number, elevation: number, turn: number) => ({ orbit: { target: { at, alt: 20 }, radius: r2(radius), azimuth: r2(-h - turn), elevation }, fov: 45 }), low = o.end !== 'air' && !(marks && o.end === undefined);
  const camera: any[] = marks && !low ? landmarkKeys(marks[0], dur, first) : [{ t: 0, ease: 'inOut', map: { ...first, groundZ: 'auto' } }, { t: r2(dur * (low ? 0.4 : 0.5)), ease: low ? 'linear' : 'inOut', ...orbit(width * 1.35, 30, 0) }, ...(low ? [{ t: r2(dur * 0.66), ease: 'linear', street: 'over' }, { t: r2(dur), ease: 'out', street: 'in' }] : [{ t: r2(dur), ease: 'inOut', ...orbit(width * 0.85, 17, 35) }])];
  if (o.flows) {   // after the flight of a map.city: one long soft landing, no stop where the map hands over
    const over = o.start.bearing ?? 0; if (low) camera[1].ease = [LAND[0], 1]; else if (!marks) camera.splice(1, 2, { t: r2(dur), ease: LAND, orbit: { target: { at, alt: 20 }, radius: r2(width * 1.3), azimuth: r2(-over - 32), elevation: 24 }, fov: 45 }); else camera[1].ease = [LAND[0], 0.6];
  }
  const all = o.houses === 'all', built = Math.round(Number(o.across ?? (all ? Math.max(7000, width * 4) : Math.max(3000, width * 3))));
  const c = o.flows && all && !marks ? o.start.center as [number, number] : at, mid = c === at ? at : [0, 1].map((k) => +(at[k] + (c[k] - at[k]) * 0.75).toFixed(5));   // the map looks from the side: the houses reach under the camera
  const glow = dark ? { handoffEmission: 0.05, drapeEmission: 0.03 } : time === 'sunset' ? { drapeEmission: 0.25 } : {};
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: { sun: air.sun, clear: 1.8, ...(dark ? { sky: air.sky } : {}), ...(time === 'day' ? {} : { haze: { color: air.haze.color } }), objects: [{ kind: 'place', center: mid, sizeM: Math.max(built, Math.round(Math.max(5000, width * 3))), aspect: 1.4, near: false, value: 1.05, ...(all && !dark ? { sat: 1 } : {}), osm: { auto: true, sizeM: built }, city: { lit, fill: dark ? 0.03 : time === 'sunset' ? 0.22 : 0.32, sizeM: built, seed: Number(o.seed ?? 7), ...(all ? { full: true } : {}), ...(mid === at ? {} : { point: at }), ...(o.roofs === 'flat' ? { roofs: 'flat' } : {}), ...(marks ? { landmarks: marks.map(({ wide: _w, ...l }) => l) } : {}), ...(o.street ? { street: o.street } : {}) }, ...glow }, ...(dark ? [{ kind: 'water', emission: 0.04 }] : [])], camera } };
}

/** the real ground: starts at `start` (where the flight before stopped) and glides low over the place */
function groundShot(o: any, dur: number, res: any, samples: any, air: any): { type: 'blender'; spec: any; res?: string; samples?: number } {
  if (!o.place && !o.start) throw new Error('shot.ground needs a place (or a map.flight right before it). Example: {"use":"shot.ground","place":"Istanbul"}');
  const at = (o.place ? (Array.isArray(o.place) ? o.place : resolvePlace(o.place, 'point').lonLat) : o.start.center) as [number, number]; if (Math.abs(at[1]) > 82.7) throw new Error('shot.ground: there are no sharp pictures and heights that far north or south (limit 82.7 degrees).');
  const width = Number(o.width ?? 3200), first = o.start ?? { center: at, zoom: zoomOfWidth(width * 2.6, at[1]), pitch: 30, bearing: Number(o.heading ?? 0) - 35 }, last = { center: at, zoom: +zoomOfWidth(width, at[1]).toFixed(3), pitch: Number(o.pitch ?? 66), bearing: Number(o.heading ?? first.bearing + 35) }, key = (t: number, m: any) => ({ t, ease: 'inOut', map: { ...m, groundZ: 'auto' } });
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: { sun: air.sun, objects: [{ kind: 'place', center: at, sizeM: Math.round(Math.max(5000, width * 2.4)), aspect: 1.4, near: false }], camera: [key(0, first), key(dur, last)] } };
}
