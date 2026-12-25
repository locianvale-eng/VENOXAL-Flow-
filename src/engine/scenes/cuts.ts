/**
 * Cut-aways: the inside of a mountain, an iceberg above and below water, the layers of the Earth. A short order becomes a Blender scene
 * (scripts/blender/cutaway.py builds the model). Pure data in, data out, no imports: shared by presets.ts, story.mjs and the editor.
 */
type Key = [at: number, z: number, radius: number, azimuth: number, elevation: number];
interface Cut { what: string; /** parts that can carry words */ parts: string[]; may?: string[]; /** camera: share of the scene, height it looks at, distance, side, height angle */ camera: Key[]; /** height of the words */ size?: number; choices?: Record<string, string[]>; sky?: string[]; example: Record<string, unknown> }

export const CUTS: Record<string, Cut> = {
  'cut.mountain': { what: 'A mountain sliced open: a cave, bunker or tunnel inside', parts: ['inside', 'peak', 'rock'], may: ['inside', 'snow'], choices: { inside: ['cave', 'bunker', 'tunnel'] }, camera: [[0, 14, 138, 0, 8], [1, 4, 98, 0, 6]], example: { inside: 'bunker', parts: { inside: 'Hidden bunker' } } },
  'cut.lake': { what: 'A lake (crater: true for a crater lake) cut in half, with depth marks', parts: ['water', 'bottom', 'shore'], may: ['crater', 'marks', 'deepest'], camera: [[0, 0, 118, 0, 9], [1, -14, 99, 0, 6]], example: { crater: true, marks: [100, 300], parts: { bottom: 'Lake bed' } } },
  'cut.trench': { what: 'An ocean trench: the camera sinks past the depth marks', parts: ['surface', 'seabed', 'bottom'], may: ['marks', 'deepest'], camera: [[0, 4, 84, 0, 5], [0.2, 4, 84, 0, 5], [0.85, -46, 130, 0, 4], [1, -47, 128, 0, 4]], size: 4.6, example: { marks: [2000, 6000, 10000], parts: { bottom: 'Deepest point' } } },
  'cut.volcano': { what: 'A volcano with its magma chamber, vent and smoke', parts: ['magma', 'vent', 'crater', 'lava'], may: ['smoke'], camera: [[0, 16, 138, 0, 8], [1, 3, 108, 0, 6]], example: { parts: { magma: 'Magma chamber', vent: 'Vent', crater: 'Crater' } } },
  'cut.iceberg': { what: 'An iceberg: first only the tip above the water, then the camera sinks and shows the rest. With cover: "dirt", size: [30, 60] and depth: 26 (metres) it is sliced: dirt, ice, sea floor, bedrock, a depth ruler that counts up; reveal = second when the dirt dissolves (false = never), grounded: false = it floats', parts: ['above', 'below', 'waterline', 'dirt', 'ice', 'seabed', 'bedrock', 'water'], may: ['marks', 'deepest', 'cover', 'size', 'depth', 'height', 'grounded', 'reveal', 'revealTime', 'dirt', 'ruler', 'count'], choices: { cover: ['dirt', 'ice'] }, camera: [[0, 28, 82, 0, 3], [0.28, 27, 79, 0, 3], [0.75, -20, 118, 0, 5], [1, -21, 115, 0, 5]], size: 4.6, example: { parts: { above: 'What you see', below: 'What you do not' } } },
  'cut.tunnel': { what: 'A rail tunnel under the sea, a train runs through', parts: ['tunnel', 'sea', 'seabed'], may: ['color', 'marks', 'deepest'], camera: [[0, -8, 122, 0, 8], [1, -24, 94, 0, 5]], example: { parts: { tunnel: 'Rail tunnel', sea: 'Sea' } } },
  'cut.layers': { what: 'The Earth cut open: crust, mantle, core', parts: ['crust', 'mantle', 'lower', 'outer', 'inner'], may: ['turn'], camera: [[0, -8, 165, -34, 12], [1, -13, 124, -14, 9]], sky: ['#050b18', '#1c2f52'], example: { parts: { crust: 'Crust', mantle: 'Upper mantle', lower: 'Lower mantle', outer: 'Outer core', inner: 'Inner core' } } },
  'cut.dam': { what: 'A dam in section: lake behind it, river below, pipe to the turbines', parts: ['wall', 'lake', 'river', 'pipe'], camera: [[0, 12, 126, 9, 10], [1, 7, 100, -3, 7]], example: { parts: { wall: 'Concrete wall', pipe: 'To the turbines' } } },
  'cut.fence': { what: 'A border fence between two sides, and how deep it goes (left, right = ground colours, depth = 2 to 25)', parts: ['fence', 'foundation', 'left', 'right'], may: ['left', 'right', 'depth', 'color'], camera: [[0, 5, 96, 30, 17], [1, 4, 91, 17, 11]], example: { parts: { fence: 'Border fence', foundation: 'Goes underground' } } },
  'cut.island': { what: 'A small island is the top of a mountain on the seabed: the camera sinks along it', parts: ['island', 'mountain', 'seabed'], may: ['marks', 'deepest'], camera: [[0, 25, 74, 0, 3], [0.25, 24, 71, 0, 3], [0.8, -22, 124, 0, 5], [1, -23, 121, 0, 5]], size: 4.6, example: { parts: { island: 'The island', mountain: 'A whole mountain' } } },
};
export const CUT_FIELDS = ['parts', 'unit', 'seed', 'res', 'samples', 'textSize', 'labels'];
export const isCut = (use: unknown): boolean => typeof use === 'string' && use.startsWith('cut.');

const markOf = (m: any, unit: string) => { const value = Number(typeof m === 'object' && m ? m.value : m); return { value, label: String((typeof m === 'object' && m?.label) || `${value.toLocaleString('en-US')} ${unit}`), t: typeof m === 'object' ? m?.t : undefined }; };

/** the sliced iceberg: a look from above at the dirt, then down along the cut */
const DIRT_CAMERA: Key[] = [[0, -11, 86, -14, 36], [0.28, -14, 82, -8, 24], [0.6, -21, 90, 0, 6], [0.72, -21, 88, 1, 7], [1, -18, 84, 5, 14]];   // the berg stands above the middle: captions lie on the dark rock
const sliced = (o: any) => o.use === 'cut.iceberg' && (o.cover === 'dirt' || o.size !== undefined || o.depth !== undefined);

/** what is wrong with the fields of a cut-away ('' = fine) */
export function checkCut(o: any): string {
  const c = CUTS[o.use]; if (!c) return '';
  if (o.overlay) return `${o.use} takes no overlay. Put the words on the model with "parts", or use "overlays" of the story scene.`;
  if (o.parts !== undefined && (typeof o.parts !== 'object' || !o.parts || Array.isArray(o.parts))) return `${o.use}: "parts" is an object, such as ${JSON.stringify({ [c.parts[0]]: 'Words' })}.`;
  const odd = Object.keys(o.parts ?? {}).filter((k) => !c.parts.includes(k)); if (odd.length) return `${o.use} has no part ${odd.join(', ')}. It has: ${c.parts.join(', ')}.`;
  const empty = Object.entries(o.parts ?? {}).find(([, v]: any) => !(typeof v === 'string' ? v : v?.label)); if (empty) return `${o.use}: part "${empty[0]}" needs words.`;
  for (const [k, all] of Object.entries(c.choices ?? {})) if (o[k] !== undefined && !all.includes(o[k])) return `${o.use}: ${k} is one of ${all.join(', ')}.`;
  if (o.use === 'cut.iceberg') {
    if (o.size !== undefined && !(Array.isArray(o.size) && o.size.length === 2 && o.size.every((x: any) => Number(x) > 0))) return `${o.use}: "size" is width and length in metres, such as [30, 60].`;
    for (const k of ['depth', 'height', 'dirt', 'revealTime']) if (o[k] !== undefined && !(Number(o[k]) > 0)) return `${o.use}: "${k}" is a number of ${k === 'revealTime' ? 'seconds' : 'metres'} above 0.`;
    if (o.count !== undefined && !(Array.isArray(o.count) && o.count.length === 2 && Number(o.count[1]) > Number(o.count[0]))) return `${o.use}: "count" is [start, end] in seconds, such as [1.5, 3].`;
    const only = Object.keys(o.parts ?? {}).filter((k) => ['dirt', 'ice', 'seabed', 'bedrock', 'water'].includes(k)); if (only.length && !sliced(o)) return `${o.use}: part ${only.join(', ')} needs the sliced berg: add "cover": "dirt" or "depth".`;
  }
  if (o.marks !== undefined) { if (!Array.isArray(o.marks) || o.marks.some((m: any) => !(markOf(m, '').value > 0))) return `${o.use}: "marks" is a list of depths, such as [100, 300] or [{"value": 300, "label": "300 m"}].`; const top = Math.max(...o.marks.map((m: any) => markOf(m, '').value)); if (o.deepest !== undefined && !(Number(o.deepest) >= top)) return `${o.use}: "deepest" (${o.deepest}) is less than the mark ${top}.`; }
  return '';
}

/** order -> visual for story.mjs: {type:"blender", spec} for a scene of `dur` seconds */
export function expandCut(o: any, dur: number): { type: 'blender'; spec: any; res?: string; samples?: number } {
  const c = sliced(o) ? { ...CUTS[o.use], camera: DIRT_CAMERA } : CUTS[o.use], { use, say, look, captions, background, transition, duration, sfx, overlay, t, dur: _d, step, res, samples, unit = 'm', parts, marks, labels: _l, ...rest } = o, r2 = (x: number) => Math.round(x * 100) / 100;
  const side = Number(rest.seed ?? 0) % 2 ? -1 : 1, first = c.camera.length > 2 ? c.camera[c.camera.length - 2][0] * 0.6 : 0.15;   // a sinking camera reaches the lower parts late
  const words = Object.entries(parts ?? {}).map(([k, v]: any, i) => { const p = typeof v === 'string' ? { label: v } : { ...v }, early = i === 0 && c.camera.length > 2 && k === c.parts[0]; if (p.t === undefined) { p.t = r2(Math.min(dur * 0.85, early ? 0.4 : dur * first + i * 0.45)); p.auto = true; } return [k, p]; });
  const lines = (marks ?? []).map((m: any, i: number) => { const x: any = markOf(m, unit); if (x.t === undefined) x.t = r2(Math.min(dur * 0.85, dur * first + i * 0.4)); return x; });
  if (sliced(o) && o.cover === 'dirt' && rest.reveal === undefined) { const ice: any = words.find(([k]) => k === 'ice')?.[1]; rest.reveal = ice ? ice.t : r2(dur * 0.7); if (!ice || ice.auto) rest._revealAuto = true; }
  if (sliced(o)) { rest.unit = unit; rest.count ??= [r2(dur * 0.34), r2(dur * 0.62)]; }
  return { type: 'blender', ...(res ? { res } : {}), ...(samples ? { samples } : {}), spec: {
    sun: { azimuth: 215, elevation: 42, energy: 2.7 }, haze: false, view: 'Khronos PBR Neutral', sky: c.sky ?? ['#3f8fd0', '#d7e9f3'],
    objects: [{ kind: 'cut', model: use.slice(4), ...(c.size ? { textSize: c.size } : {}), ...rest, ...(words.length ? { parts: Object.fromEntries(words) } : {}), ...(lines.length ? { marks: lines } : {}) }],
    camera: c.camera.map(([at, z, radius, azimuth, elevation]) => ({ t: r2(at * dur), ease: c.camera.length > 2 ? 'inOut' : 'linear', orbit: { target: [0, z, 0], radius, azimuth: azimuth * side, elevation }, fov: 50 })) } };
}
