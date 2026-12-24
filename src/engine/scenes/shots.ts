/**
 * Ready 3D shots: a plane, a ship, a caravan, two people talking ... in a landscape. The camera goes along, then pulls back. A short order becomes
 * a Blender scene (scripts/blender/shots.py builds it). Pure data in, data out, no imports: shared by presets.ts, story.mjs and the editor.
 */
/** at = share of the scene; radius and up in lengths of the model (people: heights); azimuth 0 = behind, 90 = right side, 180 = in front */
type Key = [at: number, radius: number, azimuth: number, elevation: number, up: number, /** looks at a point this far behind the leader */ back?: number];
interface Shot { what: string; /** words for the 3D models, first = leader */ models: string[]; may?: string[]; choices?: Record<string, string[]>; camera: Key[]; fov?: number; example: Record<string, unknown> }

const GROUND = ['grass', 'desert', 'snow', 'steppe'], ACTIONS = ['idle', 'talk', 'point', 'wave', 'shocked', 'sit', 'salute'];
export const SHOTS: Record<string, Shot> = {
  'shot.plane': { what: 'A plane flies past above the clouds (over: "land" = above mountains)', models: ['plane'], may: ['over'], choices: { over: ['clouds', 'land'] }, camera: [[0, 1.4, 150, 10, 0], [0.55, 2.1, 65, 9, 0], [1, 3.8, 28, 17, 0]], example: {} },
  'shot.helicopter': { what: 'A helicopter flies to a small green island', models: ['helicopter'], camera: [[0, 1.9, 128, 7, 0], [0.45, 2.3, 48, 13, 0], [1, 5.6, 16, 20, -0.5]], example: {} },
  'shot.ship': { what: 'A ship at sea with waves and a wake', models: ['ship'], camera: [[0, 0.95, 140, 7, 0.08], [0.45, 1.7, 70, 12, 0.05], [1, 3, 38, 27, 0]], example: {} },
  'shot.train': { what: 'A train on its track through the country', models: ['train'], may: ['ground'], choices: { ground: GROUND }, camera: [[0, 0.62, 158, 7, 0.02], [0.5, 0.95, 122, 12, 0], [1, 2.4, 60, 24, 0]], example: {} },
  'shot.trucks': { what: 'A row of trucks on a road (count 1 to 8)', models: ['truck'], may: ['ground', 'count'], choices: { ground: GROUND }, camera: [[0, 1.5, 155, 8, 0.1], [0.5, 2.9, 128, 15, 0, 0.2], [1, 6.6, 118, 24, 0, 2.6]], example: { ground: 'desert' } },
  'shot.submarine': { what: 'A submarine under water, light from above', models: ['submarine'], camera: [[0, 0.8, 145, 2, 0], [0.5, 1.15, 95, 4, 0], [1, 2.1, 50, 10, 0]], example: {} },
  'shot.caravan': { what: 'Camels walk through the dunes behind their leader (count 1 to 9)', models: ['camel', 'man'], may: ['ground', 'count'], choices: { ground: GROUND }, camera: [[0, 2.4, 140, 6, 0.45], [0.5, 4.2, 105, 9, 0.2, 0.3], [1, 11, 120, 15, 0, 3.6]], example: {} },
  'shot.soldiers': { what: 'Soldiers march in step (count 1 to 16)', models: ['soldier'], may: ['ground', 'count'], choices: { ground: GROUND }, camera: [[0, 2.6, 165, 5, 0.6], [0.5, 4, 142, 9, 0.4], [1, 7.5, 135, 20, 0.2, 1]], example: {} },
  'shot.walk': { what: 'One person walks (action: "run" = runs) along a road', models: ['man'], may: ['ground', 'action'], choices: { ground: GROUND, action: ['walk', 'run'] }, camera: [[0, 2.1, 160, 4, 0.62], [0.5, 2.8, 110, 6, 0.55], [1, 7.5, 25, 14, 0.4]], example: {} },
  'shot.talk': { what: `Two people face to face, the lips follow the voice (actions for both: ${ACTIONS.join(', ')})`, models: ['man', 'woman'], may: ['ground', 'actions'], choices: { ground: GROUND }, camera: [[0, 2.05, 24, 3, 0.74], [0.5, 1.95, -20, 3, 0.76], [1, 3, 0, 6, 0.62]], fov: 42, example: {} },
  'shot.person': { what: `One person faces the camera (action: ${ACTIONS.join(', ')}); with "talk" the lips follow the voice`, models: ['man'], may: ['ground', 'action'], choices: { ground: GROUND, action: ACTIONS }, camera: [[0, 1.3, 172, 2, 0.74], [0.5, 1.7, 186, 3, 0.68], [1, 2.6, 196, 5, 0.58]], fov: 42, example: { action: 'wave' } },
  'shot.explosion': { what: 'A building blows up: flash, fire, smoke, flying pieces (at = second of the blast)', models: [], may: ['ground', 'at'], choices: { ground: GROUND }, camera: [[0, 46, 24, 5, 6], [0.3, 50, 20, 6, 9], [1, 98, 6, 11, 17]], example: { ground: 'desert' } },
  'shot.storm': { what: 'A ship in a storm: high waves, rain, lightning (over: "land" = palms on the shore)', models: ['ship'], may: ['over', 'ground'], choices: { over: ['sea', 'land'], ground: GROUND }, camera: [[0, 1.15, 145, 5, 0.04], [0.5, 1.5, 110, 7, 0.04], [1, 2.5, 66, 11, 0]], example: {} },
};
export const SHOT_FIELDS = ['model', 'models', 'size', 'time', 'seed', 'res', 'samples'];
export const isShot = (use: unknown): boolean => typeof use === 'string' && use.startsWith('shot.');
/** metres of a model by its word (people: how tall) */
const SIZES: [RegExp, number][] = [[/fighter|jet|hornet/, 17], [/helicopter/, 14], [/submarine/, 110], [/caravel|galleon|viking/, 30], [/boat|canoe|trawler/, 14], [/ship|tanker|carrier/, 180], [/train|locomotive/, 75], [/truck|tank|bus/, 14], [/car|taxi|jeep/, 4.5], [/camel|horse|elephant/, 3.1], [/plane|airliner|globemaster/, 60]];
export const sizeOf = (word: string, use = ''): number => SIZES.find(([r]) => r.test(word.toLowerCase()))?.[1] ?? { 'shot.plane': 60, 'shot.helicopter': 14, 'shot.ship': 180, 'shot.storm': 180, 'shot.train': 75, 'shot.trucks': 14, 'shot.submarine': 110, 'shot.caravan': 3.1 }[use] ?? 1.75;
const TIMES: Record<string, any> = {
  day: { sun: { azimuth: 140, elevation: 40, energy: 3.2 }, haze: { color: '#bdd2e4', byPitch: false }, clouds: 0.45 },
  sunset: { sun: { azimuth: 215, elevation: 9, energy: 3, color: '#ffb072' }, haze: { color: '#e6b58f', byPitch: false }, clouds: 0.55 },
  grey: { sun: { azimuth: 150, elevation: 55, energy: 1.2 }, haze: { color: '#b4bfc7', byPitch: false }, sky: ['#7f8f9b', '#b9c3ca'] },
};

/** what is wrong with the fields of a shot ('' = fine) */
export function checkShot(o: any): string {
  const s = SHOTS[o.use]; if (!s) return '';
  if (o.overlay) return `${o.use} takes no overlay. Use "overlays" of the story scene for words.`;
  for (const [k, all] of Object.entries(s.choices ?? {})) if (o[k] !== undefined && !all.includes(o[k])) return `${o.use}: ${k} is one of ${all.join(', ')}.`;
  if (o.time !== undefined && !TIMES[o.time]) return `${o.use}: time is one of ${Object.keys(TIMES).join(', ')}.`;
  if ((o.model !== undefined || o.models !== undefined) && !s.models.length) return `${o.use} has no model to choose.`;
  if (o.model !== undefined && (typeof o.model !== 'string' || !o.model)) return `${o.use}: "model" is a word, such as "${s.models[0]}".`;
  if (o.models !== undefined && (!Array.isArray(o.models) || !o.models.length || o.models.some((m: any) => typeof m !== 'string' || !m))) return `${o.use}: "models" is a list of words, such as ${JSON.stringify(s.models)}.`;
  if (o.actions !== undefined && (!Array.isArray(o.actions) || o.actions.length !== 2 || o.actions.some((a: any) => !ACTIONS.includes(a)))) return `${o.use}: "actions" is a list of two of ${ACTIONS.join(', ')}.`;
  for (const k of ['count', 'at', 'size']) if (o[k] !== undefined && !(Number(o[k]) > 0)) return `${o.use}: "${k}" is a number above 0.`;
  return '';
}

/** order -> visual for story.mjs: {type:"blender", spec} for a scene of `dur` seconds. `cast` holds words; scripts/blender.mjs finds the models */
export function expandShot(o: any, dur: number): { type: 'blender'; spec: any; res?: string; samples?: number } {
  const s = SHOTS[o.use], { use, say, look, captions, background, transition, duration, sfx, overlay, t, dur: _d, step, res, samples, model, models, size, time, ...rest } = o, r2 = (x: number) => Math.round(x * 100) / 100;
  const words: string[] = models ?? (model ? [model, ...s.models.slice(1)] : s.models), side = Number(rest.seed ?? 0) % 2 ? -1 : 1, unit = s.models.length ? Number(size ?? sizeOf(words[0], use)) : 1;
  const people = ['shot.soldiers', 'shot.walk', 'shot.talk', 'shot.person'].includes(use), storm = use === 'shot.storm', wet = use === 'shot.submarine';
  const front = use === 'shot.person', lit = TIMES[time ?? 'day'];   // a face needs the sun in front of it
  const air = front ? { ...lit, sun: { ...lit.sun, azimuth: 330 } } : storm ? { sun: { azimuth: 150, elevation: 50, energy: 0.9 }, haze: { color: '#6f7f88', byPitch: false }, sky: ['#2f3b44', '#7d8b93'] } : wet ? { sun: { azimuth: 170, elevation: 74, energy: 2.2, color: '#9fe3ff' }, haze: { color: '#0b5570', byPitch: false }, sky: ['#2b93b0', '#0b5570'] } : TIMES[time ?? 'day'];
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: {
    ...air, haze: false, view: 'Khronos PBR Neutral',
    objects: [{ kind: 'shot', name: 'hero', air: air.haze.color, ...rest, model: use.slice(5), cast: words.map((word) => ({ word, lengthM: people || sizeOf(word) === 1.75 ? 1.75 : Number(size ?? sizeOf(word, use)) })) }],
    camera: s.camera.map(([at, radius, azimuth, elevation, up, back = 0]) => ({ t: r2(at * dur), ease: 'inOut', orbit: { target: { follow: 'hero', offset: [0, r2(-back * unit), r2(up * unit + (s.models.length && !people && use !== 'shot.caravan' ? unit * 0.05 : 0))] }, radius: r2(radius * unit), azimuth: azimuth * side, elevation }, fov: s.fov ?? 50 })) } };
}
