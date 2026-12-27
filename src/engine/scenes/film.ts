/**
 * Film scenes: real beach, night dig, line-up, hotels, a counted field of trucks and a quick satellite flight. A short order becomes a spec that
 * scripts/film/film.py draws. Pure data in, data out: shared by presets.ts, story.mjs and the editor.
 */
import { framePoints, resolvePlace, type Place } from './places';
interface Film { what: string; needs?: string[]; may?: string[]; does?: string[]; example: Record<string, unknown> }
export const FILM_FIELDS = ['texts'];
export const FILMS: Record<string, Film> = {
  'film.beach': { what: 'A real beach from above with parasols; its sand can go and come back', may: ['actions', 'start', 'camera', 'people', 'time'], does: ['vanish', 'plan', 'waves', 'return'], example: { actions: [{ do: 'vanish', word: 'stole' }] } },
  'film.dig': { what: 'Diggers and trucks take the sand of a beach away, at night with their lamps (time: "day")', may: ['trucks', 'diggers', 'time'], example: { diggers: 2 } },
  'film.count': { what: 'A field full of trucks (or of your own cut-out picture), a number counts up while the camera goes back', needs: ['value'], may: ['unit', 'prefix', 'image'], example: { value: 500, prefix: 'Up to', unit: 'truckloads' } },
  'film.building': { what: 'Hotels by the sea from a drone; the beach in front of them can vanish', may: ['actions'], does: ['vanish'], example: { actions: [{ do: 'vanish', word: 'no' }] } },
  'film.lineup': { what: 'Dark figures at a police height wall (people: 1 to 9), and a witness room beside it', may: ['people', 'actions'], does: ['witness', 'phone', 'shadow', 'back', 'fall', 'leave'], example: { people: 5, actions: [{ do: 'witness', word: 'witness' }, { do: 'fall', text: 'CASE', word: 'case' }, { do: 'leave', word: 'Nobody' }] } },
  'film.flight': { what: 'Satellite flight with real heights, moving sea, clouds, pins, a flag in the country (km = width on the screen). Quicker than map.flight without a graphics card', needs: ['keys'], may: ['pins', 'flag', 'clouds'], example: { keys: [{ at: 'Jamaica', km: 1500 }, { at: 'Jamaica', word: 'Jamaica' }, { at: [-77.58, 18.49], km: 12, pitch: 44, word: 'here' }], flag: 'Jamaica' } },
};
export const isFilm = (use: unknown): boolean => typeof use === 'string' && use.startsWith('film.');
const timed = (x: any) => typeof x?.word === 'string' || typeof x?.t === 'number' || !!x?.t?.word, r3 = (x: number) => Math.round(x * 1000) / 1000;
const COLORS = ['white', 'yellow', 'red', 'orange'];

/** what is wrong with the fields of a film scene ('' = fine) */
export function checkFilm(o: any): string {
  const f = FILMS[o.use]; if (!f) return ''; if (o.overlay) return `${o.use} takes no overlay. Use "texts", or "overlays" of the story scene.`;
  for (const k of ['actions', 'texts', 'keys', 'pins']) if (o[k] !== undefined && !Array.isArray(o[k])) return `${o.use}: "${k}" is a list, such as ${JSON.stringify(f.example[k] ?? (k === 'texts' ? [{ text: 'WEEK 1', word: 'weeks' }] : [{ at: 'Kingston', word: 'here', label: 'Kingston' }]))}.`;
  for (const [i, a] of (o.actions ?? []).entries()) { if (!f.does!.includes(a?.do)) return `${o.use}: actions[${i}] "do" is one of ${f.does!.join(', ')}, got ${JSON.stringify(a?.do)}.`; if (!timed(a) && o.actions.length > 1) return `${o.use}: actions[${i}] (${a.do}) needs "word" (the spoken word it starts on) or "t" (seconds).`; }
  for (const [i, x] of (o.texts ?? []).entries()) { if (typeof x?.text !== 'string' || !timed(x)) return `${o.use}: texts[${i}] needs "text" and "word" (or "t").`; if (x.color && !COLORS.includes(x.color) && !/^#[0-9a-f]{6}$/i.test(x.color)) return `${o.use}: texts[${i}] color is ${COLORS.join(', ')} or "#rrggbb".`; }
  if (o.time !== undefined && !['day', 'night'].includes(o.time)) return `${o.use}: time is "day" or "night".`; if (o.camera !== undefined && !['in', 'out', 'still'].includes(o.camera)) return `${o.use}: camera is "in", "out" or "still".`; if (o.start !== undefined && !['full', 'gone'].includes(o.start)) return `${o.use}: start is "full" or "gone".`;
  for (const [k, a, b] of [['people', 1, 9], ['diggers', 0, 3], ['trucks', 1, 14], ['value', 1, 1e12]] as const) if (typeof o[k] !== 'boolean' && o[k] !== undefined && !(o[k] >= a && o[k] <= b)) return `${o.use}: "${k}" is a number from ${a} to ${b}.`;
  if (o.use !== 'film.flight') return '';
  if (o.keys.length < 1) return 'film.flight: "keys" needs at least one place.';
  for (const [name, list] of [['keys', o.keys], ['pins', o.pins ?? []]] as const) for (const [i, k] of list.entries()) { if (k?.at === undefined) return `film.flight: ${name}[${i}] needs "at" (a place or [longitude, latitude]).`; try { resolvePlace(k.at, 'point'); } catch (e) { return `film.flight: ${name}[${i}]: ${(e as Error).message}`; } if ((name === 'pins' || i) && !timed(k)) return `film.flight: ${name}[${i}] needs "word" or "t".`; if (k.km !== undefined && !(k.km >= 3 && k.km <= 4000)) return `film.flight: ${name}[${i}] km is 3 to 4000 (width on the screen).`; if (k.pitch !== undefined && !(k.pitch >= 0 && k.pitch <= 65)) return `film.flight: ${name}[${i}] pitch is 0 to 65.`; }
  const fl = typeof o.flag === 'string' ? o.flag : o.flag?.of; if (o.flag && fl) { let p: Place | null = null; try { p = resolvePlace(fl, 'area'); } catch { /* said below */ } if (p?.kind !== 'country') return `film.flight: flag needs a country, got ${JSON.stringify(fl)}.`; }
  return '';
}
const rad = Math.PI / 180, kmPx = (lat: number) => 40075 * Math.cos(lat * rad);
/** two places in zoom-0 units, distance in km */
const far = (a: number[], b: number[]) => { const k = kmPx((a[1] + b[1]) / 2) / 360; return Math.hypot((a[0] - b[0]) * k, (a[1] - b[1]) * 111.2); };
function width(p: Place): number { if (p.kind === 'city') return 40; const q = framePoints(p); if (p.kind === 'point' || q.length < 2) return 12; const x = q.map((v) => v[0]), y = q.map((v) => v[1]), w = Math.min(360, Math.max(...x) - Math.min(...x)), h = Math.max(...y) - Math.min(...y), lat = p.lonLat[1]; return Math.round(Math.min(3800, Math.max(w * kmPx(lat) / 360, h * 111.2 * 0.7) * 1.35)); }
/** seconds a move needs so that the eye can follow (never more than 4.2 doublings a second) */
export const flySeconds = (doublings: number, screens = 0) => 0.5 + 0.35 * Math.max(Math.abs(doublings), 1.3 * Math.log2(1 + screens));

/** the camera of film.flight; a move that would be too fast gets more time, or stops earlier when there is no time. notes = what was changed */
export function flightKeys(list: any[], dur: number): { keys: any[]; notes: string[] } {
  const notes: string[] = [], K = list.map((k) => { const p = resolvePlace(k.at, 'point'), km = Number(k.km ?? width(p.kind === 'country' ? resolvePlace(k.at, 'area') : p)); return { at: p.lonLat.map(r3), km, name: typeof k.at === 'string' ? k.at : 'the place', pitch: Number(k.pitch ?? (km > 900 ? 5 : km > 150 ? 28 : 42)), heading: Number(k.heading ?? 0), t: k.t as number | undefined }; });
  if (K[0].t !== undefined && K[0].t > 0.2) K.unshift({ ...K[0], km: Math.min(4000, K[0].km * 5), pitch: 5, t: 0 }); if (K.length === 1) K.push({ ...K[0], t: 0.05 }), K[0] = { ...K[0], km: Math.min(4000, K[0].km * 5), pitch: 5 };
  const out: any[] = [{ at: K[0].at, width: K[0].km * 1000, pitch: K[0].pitch, heading: K[0].heading, from: 0, t: 0 }];
  for (let i = 1; i < K.length; i++) {
    const a = out[i - 1], b = K[i], w0 = a.width / 1000, need = flySeconds(Math.log2(w0 / b.km), far(a.at, b.at) / Math.max(w0, b.km)), from = Math.max(a.t, Math.min(b.t! - 0.3 * need, dur - need - 0.15), i === 1 ? 0.05 : 0), next = K[i + 1]?.t !== undefined ? Math.min(dur, K[i + 1].t! - 0.1) : dur, room = Math.max(0.3, next - from); let t = from + need, km = b.km;
    if (room < need) { t = from + room; const can = Math.max(0, (room - 0.5) / 0.35), z = Math.log2(w0 / b.km); if (Math.abs(z) > can) { km = w0 * 2 ** (-Math.sign(z) * can); if (Math.max(km / b.km, b.km / km) > 1.5) notes.push(`the flight to ${b.name} had ${room.toFixed(1)} s and needs ${need.toFixed(1)} s: it stops at ${Math.round(km)} km instead of ${b.km} km. For the whole way, say its word earlier or make the sentence longer`); } }
    out.push({ at: b.at, width: Math.round(km * 1000), pitch: b.pitch, heading: b.heading, from: r3(i === 1 && from < 0.4 ? -0.25 : from), t: r3(t) });   // the first flight is on its way already in the first picture
  }
  return { keys: out, notes };
}

/** order -> visual for story.mjs. Times are seconds in the scene already */
export function expandFilm(o: any, dur: number): { type: 'blender'; res: string; samples: number; spec: any; note?: string } {
  const bad = checkFilm(o); if (bad) throw new Error(bad); const kind = o.use.slice(5), { texts, actions, time, unit, prefix } = o, spec: any = { engine: 'film', film: kind }, up = (s: any) => (s === undefined ? undefined : String(s).toUpperCase());
  if (kind === 'dig') Object.assign(spec, { night: time === 'day' ? 0 : 1, trucks: o.trucks ?? 7, diggers: o.diggers ?? 2 });
  if (kind === 'beach') Object.assign(spec, { night: time === 'night' ? 1 : 0, start: o.start ?? ((actions ?? [])[0] && ['return', 'waves'].includes(actions[0].do) ? 'gone' : 'full'), camera: o.camera, people: o.people });
  if (kind === 'count') Object.assign(spec, { value: Math.round(o.value), unit: up(unit), prefix: up(prefix), image: o.image });
  if (kind === 'lineup') spec.people = o.people ?? 5;
  if (actions) spec.actions = actions.map((a: any) => ({ do: a.do, t: r3(Math.max(0, a.t ?? dur * 0.35)), ...(a.dur ? { dur: Number(a.dur) } : {}), ...(a.text ? { text: up(a.text) } : {}), ...(a.count ? { count: Number(a.count) } : {}) })).sort((a: any, b: any) => a.t - b.t);
  const T = [...(texts ?? [])].sort((a: any, b: any) => a.t - b.t); if (T.length) spec.texts = T.map((x: any, i: number) => ({ text: x.text, t: r3(Math.max(0, x.t)), until: r3(Math.min(x.until ?? (x.dur ? x.t + x.dur : Infinity), T[i + 1]?.t ?? Infinity, x.dur || x.until ? Infinity : x.t + 1.8, dur + 1)), ...(x.y ? { y: x.y } : {}), ...(x.size ? { size: x.size } : {}), ...(x.color ? { color: x.color } : {}) }));
  let note: string | undefined;
  if (kind === 'flight') {
    const f = flightKeys(o.keys, dur); spec.keys = f.keys; note = f.notes.join('; ') || undefined; if (o.clouds === false) spec.clouds = false;
    if (o.pins) spec.pins = o.pins.map((p: any) => ({ at: resolvePlace(p.at, 'point').lonLat, t: r3(p.t), ...(p.until ? { until: p.until } : {}), ...(p.label ?? (typeof p.at === 'string' ? p.at : '') ? { label: p.label ?? p.at } : {}), ...(p.mark ? { mark: p.mark } : {}), ...(p.color ? { color: p.color } : {}) }));
    if (o.flag) { const of = typeof o.flag === 'string' ? o.flag : o.flag.of, t = r3(o.flag.t ?? 0.1), close = f.keys.find((k) => k.t > t && k.width < width(resolvePlace(of, 'area')) * 250); spec.flag = { of, t, until: r3(o.flag.until ?? (close ? close.from : dur + 1)) }; }
  }
  return { type: 'blender', res: '1080x1920', samples: 1, spec: JSON.parse(JSON.stringify(spec)), ...(note ? { note } : {}) };
}

/** sounds that belong to a film scene (kinds of scripts/lib/sounds.mjs) */
export function filmSounds(spec: any, dur: number): { t: number; kind: string; gain?: number; dur?: number }[] {
  const out: any[] = [], at = (t: number, kind: string, gain?: number, len?: number) => { if (t < dur - 0.1) out.push({ t: Math.max(0, r3(t)), kind, ...(gain ? { gain } : {}), ...(len ? { dur: len } : {}) }); };
  const bed = { beach: 'bed:sea', building: 'bed:sea', flight: 'bed:wind', dig: 'bed:sea' }[spec.film as string]; if (bed) at(0, bed, spec.film === 'dig' ? 0.6 : 1, dur);
  if (spec.film === 'dig') at(0, 'vehicle:truck', 0.8, dur); if (spec.film === 'count') { for (let i = 0; i < 10; i++) at(0.12 + 1.25 * (i / 10) ** 1.6, 'tick'); at(1.4, 'thud'); }
  if (spec.film === 'lineup') for (let i = 0; i < Math.min(5, spec.people); i++) at(0.02 + 0.12 * i, 'click', 0.9);
  const DO: Record<string, (t: number, a: any) => void> = { vanish: (t) => { at(t, 'whoosh'); at(t + 0.5, 'thud'); }, plan: (t) => at(t, 'draw'), return: (t) => at(t, 'splash'), waves: (t, a) => { const n = a.count ?? 3, L = Math.min(0.98, Math.max(0.7, (dur - t - 0.4) / n)); for (let i = 0; i < n; i++) at(t + i * L, 'splash', 0.8); at(t + n * L, 'ding'); }, witness: (t) => at(t - 0.45, 'move:m'), back: (t) => at(t, 'move:m'), phone: (t) => at(t, 'ring'), shadow: (t) => at(t, 'riser', 0.5), fall: (t) => { at(t, 'move:s'); at(t + 0.55, 'thud'); }, leave: (t) => at(t, 'whoosh', 0.6) };
  for (const a of spec.actions ?? []) DO[a.do]?.(a.t, a); for (const x of spec.texts ?? []) at(x.t, 'pop'); for (const p of spec.pins ?? []) at(p.t, 'pin'); if (spec.flag) at(spec.flag.t, 'flag');
  for (const k of (spec.keys ?? []).slice(1)) at(k.from, Math.abs(k.t - k.from) > 1.6 ? 'move:l' : 'move:m', 0.8);
  return out;
}
