/**
 * shot.build: one 3D scene made of several things and actions. Works out from a short order who stands where, who moves when and
 * where the camera is; scripts/blender/build.py only carries it out. Metres; x = right, y = away from the camera, z = up. No imports.
 */
type P2 = [number, number]; type P3 = [number, number, number];
export const PLACES = ['arctic', 'sea', 'grass', 'desert', 'snow', 'steppe'], COVERS = ['dirt', 'grass', 'forest', 'snow', 'sand', 'rock', 'ice'], INSIDES = ['ice', 'rock', 'earth'];
/** what a person can do on the spot */
export const ACTIONS = ['idle', 'talk', 'point', 'wave', 'shocked', 'sit', 'salute', 'jump', 'land', 'look', 'scared', 'happy'];
/** people: their word and how tall they are in metres (first fit) */
const TALL: [RegExp, number][] = [[/\b(police ?(man|men|officers?)|cops?)\b(?! ?(car|van|boat|hat|cap|station))/, 1.84], [/\bfisherm[ae]n\b(?! ?(boat|hut|house|hat|village))/, 1.78], [/\b(business ?m[ae]n|tourists?|backpackers?)\b(?! ?(bus|boat|ship|train|car|van|place|attraction))/, 1.8], [/\bgirl/, 1.26], [/\b(boy|child|kid)/, 1.42], [/\b(old|elderly)\b.*(wom[ae]n|lady)|\bgrand(ma|mother)|granny/, 1.52], [/\b(old|elderly)\b.*m[ae]n|\bgrand(pa|father)/, 1.68], [/\bindian (wom[ae]n|lady)/, 1.64], [/\byoung (wom[ae]n|lady)/, 1.68], [/\bindian (m[ae]n|guy)\b/, 1.76], [/\byoung (m[ae]n|guy)\b/, 1.78], [/wom[ae]n|\blady/, 1.7], [/astronaut|cosmonaut/, 1.95], [/scientist|doctor|\bchemist/, 1.8], [/soldier|\bpilot|\bdiver|worker|builder|engineer/, 1.84], [/\bm[ae]n\b|person|people|walk|leader|farmer|male/, 1.75]];
export const PEOPLE = new RegExp(TALL.map(([r]) => r.source).join('|'), 'i');
export const tallOf = (word: string): number => TALL.find(([r]) => r.test(word.toLowerCase().replace(/[_-]/g, ' ')))?.[1] ?? 1.75;
export const DOES = ['move', 'land', 'takeoff', 'appear', 'disappear', 'dissolve', 'cut', 'drill', 'scan'], FROMS = ['low', 'side', 'top', 'orbit', 'follow', 'section', 'away'];
/** made here from numbers; every other word is a 3D model (library or built in) */
const LUMPS = ['island', 'iceberg'], MADE = ['drill', 'house', 'flag'], MADE_SIZE: Record<string, P3> = { drill: [5, 5, 11], house: [9, 7, 6], flag: [3, 1, 7] }, FLIES = /heli|plane|jet|fighter|drone|rocket|airliner/i;
const GESTURES = ACTIONS.filter((a) => a !== 'sit' && a !== 'land');
const OBJECT_FIELDS = ['name', 'model', 'size', 'at', 'on', 'height', 'depth', 'heading', 'cover', 'inside', 'layer'], ACTION_FIELDS = ['who', 'do', 'on', 'to', 'word', 'occ', 'offset', 't', 'dur', 'depth', 'color'], CAMERA_FIELDS = ['look', 'from', 'with', 'word', 'occ', 'offset', 't', 'distance', 'azimuth', 'elevation'];
const isP2 = (p: any) => Array.isArray(p) && (p.length === 2 || p.length === 3) && p.every((x: any) => Number.isFinite(x)), r2 = (x: number) => Math.round(x * 100) / 100, r3 = (p: number[]) => p.map(r2), rad = Math.PI / 180;

/** what is wrong with the order, in words ('' = fine) */
export function checkBuild(o: any): string {
  const is = 'shot.build', list = (k: string, need: boolean) => (o[k] === undefined && !need ? '' : !Array.isArray(o[k]) || !o[k].length || o[k].some((x: any) => !x || typeof x !== 'object') ? `${is}: "${k}" is a list${k === 'objects' ? ' such as [{"name":"island","model":"island","size":[30,60],"cover":"dirt"},{"name":"heli","model":"helicopter"}]' : k === 'actions' ? ' such as [{"who":"heli","do":"land","on":"island","word":"landed"}]' : ' such as [{"look":"island","from":"top","word":"30"}]'}.` : '');
  for (const [k, need] of [['objects', true], ['actions', false], ['camera', false]] as const) { const e = list(k, need); if (e) return e; }
  if (o.place !== undefined && !PLACES.includes(o.place)) return `${is}: place is one of ${PLACES.join(', ')}.`;
  const odd = (x: any, all: string[], at: string) => { const k = Object.keys(x).filter((q) => !all.includes(q)); return k.length ? `${is}, ${at}: does not know ${k.join(', ')}. It takes: ${all.join(', ')}.` : ''; };
  const names = o.objects.map((x: any) => x.name ?? x.model), known = (n: any) => names.includes(n), of = (n: any) => o.objects[names.indexOf(n)], who = `The objects are: ${names.join(', ')}.`;
  for (const [i, x] of o.objects.entries()) {
    const at = `object ${i + 1}`, e = odd(x, OBJECT_FIELDS, at); if (e) return e;
    if (typeof x.model !== 'string' || !x.model) return `${is}, ${at}: needs "model": island, iceberg, ${MADE.join(', ')} or the word for a 3D model such as helicopter, ship, truck.`;
    if (names.indexOf(names[i]) !== i) return `${is}: two objects are called "${names[i]}". Give each its own "name".`; if (/[.]/.test(names[i])) return `${is}: the name "${names[i]}" must not have a dot in it.`;
    const lump = LUMPS.includes(x.model); if (x.size !== undefined && !(lump ? isP2(x.size) && x.size.every((q: number) => q > 0) : Number(x.size) > 0 || (isP2(x.size) && MADE.includes(x.model)))) return `${is}, ${at}: "size" is ${lump ? 'width and length in metres (and height), such as [30, 60] or [30, 60, 4]' : 'the length in metres, one number (people: how tall)'}.`;
    if (x.at !== undefined && !isP2(x.at)) return `${is}, ${at}: "at" is [metres to the right, metres away, and height if it flies].`; if (x.on !== undefined && (!known(x.on) || !LUMPS.includes(of(x.on).model))) return `${is}, ${at}: "on" is the name of an island or iceberg. ${who}`;
    if (x.cover !== undefined && (!lump || !COVERS.includes(x.cover))) return `${is}, ${at}: "cover" (islands only) is one of ${COVERS.join(', ')}.`; if (x.inside !== undefined && (!lump || !INSIDES.includes(x.inside))) return `${is}, ${at}: "inside" (islands only) is one of ${INSIDES.join(', ')}.`;
    for (const k of ['height', 'depth', 'layer']) if (x[k] !== undefined && !(Number(x[k]) > 0)) return `${is}, ${at}: "${k}" is a number of metres above 0.`;
  }
  for (const [i, a] of (o.actions ?? []).entries()) {
    const at = `action ${i + 1}`, e = odd(a, ACTION_FIELDS, at); if (e) return e; if (!known(a.who)) return `${is}, ${at}: who is "${a.who}"? ${who}`; if (GESTURES.includes(a.do)) { if (!PEOPLE.test(of(a.who).model)) return `${is}, ${at}: only a person can "${a.do}".`; } else if (!DOES.includes(a.do)) return `${is}, ${at}: "do" is one of ${DOES.join(', ')}; people also ${GESTURES.join(', ')}.`;
    if (a.word === undefined && a.t === undefined) return `${is}, ${at}: needs "word" (a spoken word) or "t" (seconds into the scene).`; const lump = LUMPS.includes(of(a.who).model);
    if (a.do === 'land' && (lump || (!known(a.on) && !isP2(a.on)))) return `${is}, ${at}: landing needs "on": the name of an object or [x, y]. ${who}`; if (a.do === 'move' && (lump || (!known(a.to) && !isP2(a.to)))) return `${is}, ${at}: moving needs "to": the name of an object or [x, y] in metres; islands stay where they are. ${who}`;
    if (['dissolve', 'cut'].includes(a.do) && !lump) return `${is}, ${at}: only an island or iceberg can ${a.do === 'cut' ? 'be cut open' : 'lose its cover'}.`; if (a.do === 'dissolve' && of(a.who).cover === 'forest') return `${is}, ${at}: a forest cannot dissolve. Take cover "grass" or "dirt".`;
    if (a.do === 'drill' && !(lump || (of(a.who).model === 'drill' && (known(a.on) || of(a.who).on)))) return `${is}, ${at}: drilling needs who = an island, or a "drill" that stands "on" one.`; if (a.do === 'takeoff' && lump) return `${is}, ${at}: an island cannot take off.`;
  }
  if ((o.actions ?? []).filter((a: any) => a.do === 'cut').length > 1) return `${is}: one scene can cut open one thing. Use a second scene for the other.`;
  for (const [i, c] of (o.camera ?? []).entries()) {
    const at = `camera ${i + 1}`, e = odd(c, CAMERA_FIELDS, at); if (e) return e; if (!known(c.look)) return `${is}, ${at}: look at "${c.look}"? ${who}`; if (c.from !== undefined && !FROMS.includes(c.from)) return `${is}, ${at}: "from" is one of ${FROMS.join(', ')}.`;
    if (i && c.word === undefined && c.t === undefined) return `${is}, ${at}: needs "word" or "t" (only the first one starts by itself).`; if (c.from === 'away' && (!known(c.with) || c.with === c.look)) return `${is}, ${at}: "away" shows two places: add "with": the name of the other one. ${who}`; if (c.from === 'section' && !LUMPS.includes(of(c.look).model)) return `${is}, ${at}: "section" looks into an island that is cut open.`;
    if (c.distance !== undefined && !(Number(c.distance) > 0)) return `${is}, ${at}: "distance" is a number: 1 = as usual, 2 = twice as far.`;
  }
  return '';
}

interface Thing { name: string; what: string; cast?: number; size: P3; at: P2; z?: number; on?: string; heading: number; cover?: string; inside?: string; layer?: number; depth: number; flies: boolean; path: any[]; show: [number, number][]; flat: P3[]; dissolve?: [number, number]; scans: any[]; drills: any[]; plan?: [number, string, number][] }
const FOV = 50, H2 = Math.tan((FOV / 2) * rad);

/** order (with seconds instead of words) -> the plan for Blender and the camera keys */
export function planBuild(o: any, dur: number, sizeOf: (w: string) => number, aspect = 9 / 16): { build: any; cast: any[]; camera: any[]; still: boolean } {
  const place = o.place ?? 'sea', cast: any[] = [], things: Thing[] = []; let right = 0;
  const actions = (o.actions ?? []).map((a: any, i: number) => ({ ...a, t: Math.max(0, Math.min(dur, Number(a.t))), i })).sort((a: any, b: any) => a.t - b.t || a.i - b.i);
  for (const x of o.objects) {
    const lump = LUMPS.includes(x.model), made = MADE.includes(x.model), n = Number(x.size ?? (lump || made ? 0 : sizeOf(x.model))), s: P3 = lump ? [...(x.size ?? [30, 60])] as P3 : made ? (Array.isArray(x.size) ? [...x.size] : x.size ? MADE_SIZE[x.model].map((q) => (q * n) / MADE_SIZE[x.model][x.model === 'house' ? 0 : 2]) : [...MADE_SIZE[x.model]]) as P3 : PEOPLE.test(x.model) ? [n * 0.5, n * 0.5, n] : [n * 0.8, n, n * 0.32];
    if (lump) s[2] = Number(x.height ?? s[2] ?? Math.max(1.5, Math.min(s[0], s[1]) * (x.model === 'iceberg' ? 0.32 : 0.075))); else if (x.height) s[2] = Number(x.height);
    const flies = FLIES.test(x.model) && !lump, th: Thing = { name: x.name ?? x.model, what: lump || made ? x.model : 'model', size: s, at: [0, 0], heading: Number(x.heading ?? (PEOPLE.test(x.model) ? 180 : 0)), depth: Number(x.depth ?? Math.max(8, Math.min(s[0], s[1]) * 0.85)), flies, path: [], show: [], flat: [], scans: [], drills: [] };
    if (lump) { th.cover = x.cover ?? (x.model === 'iceberg' ? 'ice' : place === 'arctic' || place === 'snow' ? 'snow' : place === 'desert' ? 'sand' : 'grass'); th.inside = x.inside ?? (x.model === 'iceberg' || place === 'arctic' ? 'ice' : 'rock'); th.layer = Number(x.layer ?? Math.max(0.6, th.depth * 0.06)); }
    if (th.what === 'model' && PEOPLE.test(x.model)) th.plan = [[0, 'idle', 0]];
    if (th.what === 'model') { th.cast = cast.length; cast.push({ word: x.model, lengthM: n, ...(PEOPLE.test(x.model) ? { tall: true } : {}) }); }
    if (x.at) { th.at = [x.at[0], x.at[1]]; if (x.at.length > 2) th.z = x.at[2]; } if (x.on) th.on = x.on; things.push(th);
  }
  const by = (n: string) => things.find((q) => q.name === n)!, landed = (h: Thing, who: Thing): P3 => [h.at[0], h.at[1] + Math.min(h.size[1] * 0.35, Math.max(h.size[1] * 0.2, who.size[1] * 0.55)), 0];
  // where nobody said it: islands and things side by side, a flyer in the air to the left of where it lands, the rest on the ground in front
  for (const [i, x] of o.objects.entries()) { const th = things[i]; if (x.at || th.flies || th.on) continue; if (i && right) { th.at = [right + th.size[0] * 0.8, 0]; } right = th.at[0] + th.size[0] * 0.8; }
  for (const th of things) if (th.on && !o.objects[things.indexOf(th)].at) { const h = by(th.on); th.at = th.what === 'drill' ? [h.at[0] - h.size[0] * 0.2, h.at[1]] : (landed(h, th).slice(0, 2) as P2); } else if (th.on) th.at = [by(th.on).at[0] + th.at[0], by(th.on).at[1] + th.at[1]];
  for (const th of things) if (th.on) by(th.on).flat.push([th.at[0], th.at[1], Math.max(th.size[0], th.size[1]) * 0.4]);
  const goal = (g: any, who: Thing): { p: P3; on?: string } => { if (!Array.isArray(g)) { const h = by(g); return LUMPS.includes(h.what) ? { p: landed(h, who), on: h.name } : { p: [h.at[0], h.at[1] - h.size[1] * 0.5 - who.size[1], 0], on: h.on }; } const h = things.find((q) => LUMPS.includes(q.what) && Math.abs(g[0] - q.at[0]) < q.size[0] / 2 && Math.abs(g[1] - q.at[1]) < q.size[1] / 2); return { p: [g[0], g[1], g[2] ?? 0], on: g[2] ? undefined : h?.name }; };
  let cut: any = null; const moves: Record<string, number> = {};
  for (const th of things) if (th.flies && !o.objects[things.indexOf(th)].at && !th.on) { const first = actions.find((a: any) => a.who === th.name && (a.do === 'land' || a.do === 'move')), far = Math.max(60, th.size[1] * 5), g = first ? goal(first.on ?? first.to, th).p : [things[0].at[0], things[0].at[1], 0]; th.at = first ? [g[0] - far, g[1] - far * 0.35] : [g[0], g[1]]; th.z = Math.max(24, th.size[1] * (first ? 2.2 : 1.6)); }
  for (const a of actions) {
    const th = by(a.who), last = th.path.at(-1), from: P3 = last ? last.to : [th.at[0], th.at[1], th.z ?? 0], fromOn = last ? last.toOn : th.on, free = moves[a.who];
    const go = (kind: string, to: P3, toOn: string | undefined, t0: number, t1: number) => { th.path.push({ do: kind, t0: r2(t0), t1: r2(Math.max(t0 + 0.3, t1)), from: r3(from), to: r3(to), ...(fromOn ? { on: fromOn } : {}), ...(toOn ? { toOn } : {}) }); moves[a.who] = Math.max(t0 + 0.3, t1); };
    if (a.do === 'land') { const g = goal(a.on, th), d = Number(a.dur ?? 3), t1 = Math.max(a.t, free ? free + 0.8 : 0.6); go('land', [g.p[0], g.p[1], 0], g.on, free === undefined ? t1 - d : Math.max(free, t1 - d), t1); if (g.on) by(g.on).flat.push([g.p[0], g.p[1], Math.max(th.size[0], th.size[1]) * 0.42]); }
    if (a.do === 'takeoff') go('takeoff', a.to ? [...goal(a.to, th).p.slice(0, 2), Math.max(24, th.size[1] * 2)] as P3 : [from[0] + Math.max(50, th.size[1] * 4), from[1] + Math.max(30, th.size[1] * 2), Math.max(24, th.size[1] * 2.4)], undefined, Math.max(a.t, free ?? 0), Math.max(a.t, free ?? 0) + Number(a.dur ?? 3.2));
    if (a.do === 'move') { const g = goal(a.to, th), t0 = Math.max(a.t, free ?? 0), up = th.flies ? Math.max(from[2], th.size[1] * 1.3) : g.p[2]; go('move', [g.p[0], g.p[1], th.flies ? g.p[2] || up : g.p[2]], th.flies ? undefined : g.on, t0, t0 + Number(a.dur ?? (th.plan ? Math.max(0.6, Math.hypot(g.p[0] - from[0], g.p[1] - from[1]) / (Math.hypot(g.p[0] - from[0], g.p[1] - from[1]) > 9 ? 3.9 : 1.4)) : 2.4))); if (th.plan) { const m = th.path.at(-1), v = Math.hypot(m.to[0] - m.from[0], m.to[1] - m.from[1]) / (m.t1 - m.t0); if (v > 0.1) th.plan.push([m.t0, v > 2.2 ? 'run' : 'walk', r2(v)], [m.t1, 'idle', 0]); } }
    if (GESTURES.includes(a.do)) th.plan?.push([r2(a.t), a.do, 0]);
    if (a.do === 'appear' || a.do === 'disappear') { if (a.do === 'appear' && !th.show.length) th.show.push([-1, 0]); th.show.push([r2(a.t), a.do === 'appear' ? 1 : 0]); }
    if (a.do === 'dissolve') th.dissolve = [r2(a.t), r2(a.t + Number(a.dur ?? 1.3))];
    if (a.do === 'scan') th.scans.push({ t0: r2(a.t), t1: r2(a.t + Number(a.dur ?? 2)), color: a.color ?? '#38e1ff' });
    if (a.do === 'cut') cut = { who: th.name, t0: r2(a.t), t1: r2(a.t + Number(a.dur ?? 1)) };
    if (a.do === 'drill') { let rig = th; if (LUMPS.includes(th.what)) { rig = things.find((q) => q.what === 'drill' && q.on === th.name) ?? { ...th, name: `${th.name} drill`, what: 'drill', on: th.name, size: [...MADE_SIZE.drill] as P3, at: [th.at[0] - th.size[0] * 0.2, th.at[1]], path: [], show: [], flat: [], scans: [], drills: [], dissolve: undefined, cover: undefined, inside: undefined }; if (!things.includes(rig)) { things.push(rig); th.flat.push([rig.at[0], rig.at[1], 3]); rig.show = [[-1, 0], [r2(Math.max(0, a.t - 0.5)), 1]]; } } const h = by(rig.on ?? a.on); rig.drills.push({ t0: r2(a.t), t1: r2(a.t + Number(a.dur ?? 2.5)), depth: r2(Number(a.depth ?? h.depth * 0.95)) }); }
  }
  // ------------------------------------------------------------ the camera
  const cams = (o.camera ?? [{ look: (things.find((q) => q.path.length) ?? things[0]).name, from: 'orbit' }]).map((c: any, i: number) => ({ from: 'low', ...c, t: i ? Math.max(0, Math.min(dur, Number(c.t))) : 0 })).sort((a: any, b: any) => a.t - b.t);
  if (cut && !cams.some((c: any) => c.from === 'section')) { for (let i = cams.length - 1; i > 0; i--) if (cams[i].look === cut.who && Math.abs(cams[i].t - cut.t0) < 0.6) cams.splice(i, 1); cams.push({ look: cut.who, from: 'section', t: cut.t0 }); cams.sort((a: any, b: any) => a.t - b.t); }
  if (cut) { const next = cams.find((c: any) => c.t > cut.t0 + 0.3 && c.from !== 'section' && cams.some((s: any) => s.from === 'section' && s.t < c.t)); if (next) cut.close = r2(next.t); }
  /** distance and look point for a box (metres) seen from this side, so that it fills the free part of the picture above the captions */
  const fit = (box: P3, az: number, el: number, wide = 0.8, tall = 0.46) => { const a = az * rad, e = el * rad, hw = (Math.abs(Math.cos(a)) * box[0] + Math.abs(Math.sin(a)) * box[1]) / 2, hd = (Math.abs(Math.sin(a)) * box[0] + Math.abs(Math.cos(a)) * box[1]) / 2, hh = (Math.cos(e) * box[2]) / 2 + Math.sin(e) * hd, deep = Math.cos(e) * hd * 0.8, r = Math.max(hw / (wide * H2 * aspect), hh / (tall * H2)) + deep; return { r, drop: aspect < 1 ? 0.2 * H2 * r : 0.08 * H2 * r }; };
  const view = (c: any, end: boolean) => {
    const th = by(c.look), lump = LUMPS.includes(th.what), k = Number(c.distance ?? 1); let az = 0, el = 0, box: P3 = [...th.size], mid: P3 = [0, 0, th.size[2] / 2], grow = end ? 1.07 : 1;
    if (!lump) { const l = Math.max(th.size[0], th.size[1]); box = th.what === 'model' && !PEOPLE.test(cast[th.cast!].word) ? [l, l, th.size[2] * 1.3] : box; box = box.map((q) => q * 1.35) as P3; }
    if (c.from === 'low') { az = 26 + (end ? 9 : 0); el = lump ? 9 : 7; if (lump) box[2] = Math.max(box[2], Math.min(box[0], box[1]) * 0.35); }
    if (c.from === 'side') { az = 72 + (end ? 10 : 0); el = 13; }
    if (c.from === 'top') { az = 0; el = end ? 88 : 87; box = [box[0] * 1.5, box[1] * 1.45, box[2]]; grow = end ? 1.05 : 1; }
    if (c.from === 'orbit') { az = end ? 48 : -38; el = 20; }
    if (c.from === 'follow') { const p = th.path.find((q) => q.t1 > c.t) ?? th.path[0], h = p ? Math.atan2(-(p.to[0] - p.from[0]), p.to[1] - p.from[1]) / rad : th.heading; az = -h + (end ? 40 : 22); el = 15; }
    if (c.from === 'section') { az = end ? 9 : -5; el = 4; box = [th.size[0] * 1.3, 2, th.depth + th.size[2] * 1.6]; mid = [0, 0, (th.size[2] - th.depth) / 2]; }
    if (c.from === 'away') { const b = by(c.with), dx = b.at[0] - th.at[0], dy = b.at[1] - th.at[1], d = Math.hypot(dx, dy); az = Math.atan2(dx, dy) / rad; if (az > 90) az -= 180; if (az < -90) az += 180; az += end ? 4 : -4; el = aspect < 1 ? 52 : 34; const ea = Math.max(th.size[0], th.size[1]) / 2, eb = Math.max(b.size[0], b.size[1]) / 2, u = (eb - ea) / 2 / Math.max(1, d); box = [Math.max(ea, eb) * 1.7, d + ea + eb, 1]; mid = [dx * (0.5 + u), dy * (0.5 + u), 0]; const f = fit(box, 0, el, 0.8, 0.36); return { name: th.name, mid, az: c.azimuth ?? az, el: c.elevation ?? el, r: f.r * k * grow, drop: f.drop }; }
    if (c.azimuth !== undefined) az = Number(c.azimuth) + (end ? 8 : 0); if (c.elevation !== undefined) el = Number(c.elevation);
    const f = fit(box, az, el); return { name: th.name, mid, az, el, r: f.r * k * grow, drop: f.drop };
  };
  const key = (t: number, v: any, ease: string) => { const a = v.az * rad, e = v.el * rad, up: P3 = [-Math.sin(e) * Math.sin(a), Math.sin(e) * Math.cos(a), Math.cos(e)]; return { t: r2(t), ease, orbit: { target: { follow: v.name, offset: r3(v.mid.map((q: number, i: number) => q - up[i] * v.drop)) }, radius: r2(v.r), azimuth: r2(v.az), elevation: r2(v.el) }, fov: FOV }; };
  const camera: any[] = []; cams.forEach((c: any, i: number) => { const next = cams[i + 1]?.t ?? dur, hold = next - c.t, mv = i ? Math.min(1.25, Math.max(0.5, hold * 0.55)) : 0; camera.push(key(c.t + mv, view(c, false), 'inOut')); if (next > c.t + mv + 0.1) { if (c.from === 'orbit') for (const q of [1 / 3, 2 / 3]) { const v0 = view(c, false), v1 = view(c, true); camera.push(key(c.t + mv + (next - c.t - mv) * q, { ...v1, az: v0.az + (v1.az - v0.az) * q, r: v0.r + (v1.r - v0.r) * q }, 'linear')); } camera.push(key(next, view(c, true), 'linear')); } });
  return { build: { place, things: things.map((q) => ({ ...q, at: r3(q.at), size: r3(q.size), ...(q.z !== undefined ? { z: q.z } : {}) })), ...(cut ? { cut } : {}) }, cast, camera, still: !things.some((q) => q.flies || q.path.length || q.scans.length || q.drills.length || q.dissolve) && !cut };
}
/** things of the scene that words and rulers can hold on to, for messages */
export const holdsOf = (o: any): string[] => (o.objects ?? []).map((x: any) => x.name ?? x.model);
