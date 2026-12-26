/**
 * Whole Shorts for a map channel: hook, beats (each may ask a new question), the reveal only at the end, then an ending. Every beat
 * is a few words; the picture is chosen from what it holds (beatScene). Pure data in, data out.
 */
import type { Recipe, RecipeScene } from './presets';

export const VISUAL = 'use, cut, border, river, coast, from+to, frames, places, image, value, items, year+text, or place (with close or value)';
/** the picture for a beat, from the fields it has */
export function beatScene(b: any, d: { place?: string; war?: boolean } = {}): RecipeScene {
  const { q, year, ...x } = b, top = { title: q ?? x.title, ...(year !== undefined && !x.text ? { elements: [...(x.elements ?? []), { type: 'year', to: year }] } : {}) };
  if (x.use) return { ...x, ...(q ? { title: q } : {}) };
  if (x.cut) { const { cut, title, ...r } = x; return { ...r, use: `cut.${cut}` }; }
  if (x.border) { const { border, ...r } = x; return { ...r, use: 'map.border', a: border[0], b: border[1], ...top }; }
  if (x.river) return { ...x, use: 'map.river', ...top };
  if (x.coast) { const { coast, ...r } = x; return { ...r, use: 'map.coast', place: coast, ...top }; }
  if (x.from && x.to) { if (d.war && !x.vehicle) { const { from, to, label, ...r } = x; return { ...r, use: 'map', camera: [{ t: 0, fit: [from, to] }], pins: [{ at: from, t: 0.2 }, { at: to, t: 0.9 }], ...top, elements: [{ type: 'arrow', from, to, label, t: 0.6, color: '#e5402f' }, ...(top.elements ?? r.elements ?? [])] }; } return { ...x, use: 'map.route', ...top }; }
  if (x.frames) { const { frames, ...r } = x, places = [...new Set(frames.flatMap((f: any) => [f.places].flat()))]; return { ...r, use: 'map', camera: [{ t: 0, fit: places }], title: q ?? x.title, elements: [{ type: 'years', frames }, ...(x.elements ?? [])] }; }
  if (x.places) return x.places.length > 6 ? { ...x, use: 'map.world', ...top } : { ...x, places: undefined, use: 'map', camera: [{ t: 0, fit: x.places }], ...top, highlights: x.places.map((place: string, i: number) => ({ place, t: 0.4 + i * 0.5, look: 'fill' })) };
  if (x.image) return { ...x, use: 'text.picture', ...(q ? { title: q } : {}), ...(year !== undefined ? { mark: String(year) } : {}), ...(top.elements ? { elements: undefined } : {}) };
  if (x.items) return typeof x.items[0]?.value === 'number' ? { ...x, use: 'chart.bars', title: q ?? x.title } : { ...x, use: 'text.list', title: q ?? x.title };
  if (typeof x.value === 'number' && !x.place) return { ...x, use: 'chart.counter', title: q ?? x.title };
  if (year !== undefined && x.text) return { ...x, use: 'text.chapter', number: undefined, subtitle: String(year) };
  if (x.at && !x.place) { const { at, ...r } = x; return { ...r, use: 'map.place', place: at, ...top }; }   // a town or a spot
  const place = x.place ?? d.place; if (!place) throw new Error(`This beat has no picture: ${JSON.stringify(b).slice(0, 120)}. Give it one of: ${VISUAL}.`);
  if (x.close || x.sub || x.zoom) return { ...x, use: 'map.place', place, ...top };
  return { ...x, use: 'map.country', place, from: x.from ?? 'world', ...(typeof x.value === 'number' ? { value: x.value.toLocaleString('en-US') } : {}), ...top };
}
const part = (x: any, name: string) => { if (!x || typeof x !== 'object' || !x.say) throw new Error(`"${name}" needs at least {"say": "the spoken words"}.`); return x; };
/** hook + beats + reveal + ending */
function story(d: any, hook: any, end: any, o: { place?: string; war?: boolean } = {}, extra: RecipeScene[] = []): RecipeScene[] {
  const h = part(d.hook, 'hook'), e = d.end && part(d.end, 'end'), beats = (d.beats ?? []).map((b: any, i: number) => beatScene(part(b, `beats[${i}]`), o)), reveal = d.reveal ? [{ sfx: [{ t: -1.9, kind: 'riser', dur: 1.95 }, { t: 0, kind: 'hit' }], ...beatScene(part((({ answer, ...r }) => r)(d.reveal), 'reveal'), o) }] : [];
  const said = [h, ...(d.beats ?? [])].findIndex((x: any) => d.reveal?.answer && String(x.say).toLowerCase().includes(String(d.reveal.answer).toLowerCase())); if (said >= 0) throw new Error(`The answer "${d.reveal.answer}" is already said in ${said ? `beats[${said - 1}]` : 'the hook'}. Keep it for the reveal at the end.`);
  return [h.use ? h : { ...hook, ...h }, ...extra, ...beats, ...reveal, ...(e ? [e.use ? e : { ...(e.text && e.text.includes('?') ? { use: 'end.question', place: o.place } : end), ...e }] : [])];
}
const MAY = ['title', 'reveal', 'end'], end = { say: 'And that brings us back to where we started.' };
export const STORY_RECIPES: Record<string, Recipe> = {
  border: { what: `Strange border: flight along it, why it is there, the reveal. beats: list of {say, q (question on the screen), and a picture: ${VISUAL}}`, look: 'earth', needs: ['a', 'b', 'hook', 'beats'], may: MAY,
    example: { a: 'Spain', b: 'Portugal', hook: { say: 'This border has hardly moved in seven hundred years. Why?', text: 'Europe\'s *oldest* border?' }, beats: [{ say: 'It runs for more than a thousand kilometres.', q: 'How long is it?', places: ['Spain', 'Portugal'] }, { say: 'A treaty drew it in 1297.', year: 1297, text: 'Treaty of Alcañices' }], reveal: { say: 'And for much of the way, the border is simply a river.', river: 'Tagus' }, end },
    build: (d) => story(d, { use: 'hook.border', a: d.a, b: d.b }, { use: 'end.loop' }, { place: d.a }) },
  island: { what: 'Lonely island: a dot in the ocean, how far it is, who lives there. to = nearest land; seabed: words show the mountain under it', look: 'earth', needs: ['place', 'hook', 'beats'], may: [...MAY, 'to', 'seabed'],
    example: { place: 'Easter Island', to: 'Santiago', hook: { say: 'This tiny dot is one of the loneliest places on Earth.' }, seabed: { say: 'What you see is only the top of a mountain.', parts: { island: 'Island', mountain: 'Volcano' } }, beats: [{ say: 'So how did people ever find it?', q: 'Who found it first?', from: 'Tahiti', to: 'Easter Island', vehicle: 'ship' }], end },
    build: (d) => story(d, { use: 'map.island', place: d.place, to: d.to }, { use: 'end.pullback', place: d.place }, { place: d.place }, d.seabed ? [{ use: 'cut.island', ...part(d.seabed, 'seabed') }] : []) },
  formed: { what: 'How a country formed: its land year by year. frames: {year, places (countries or states of today), say}', look: 'vintage', needs: ['country', 'hook', 'frames'], may: [...MAY, 'beats'],
    example: { country: 'Italy', hook: { say: 'Two hundred years ago, Italy was not a country.', text: 'Italy did *not* exist' }, frames: [{ year: 1861, places: ['Italy'], say: 'In 1861 the kingdom was proclaimed.' }], end },
    build: (d) => { const fr = (d.frames as any[]).map((f, i) => { part(f, `frames[${i}]`); if (f.year === undefined || !f.places) throw new Error(`frames[${i}] needs year and places.`); return f; }), all = [...new Set([d.country, ...fr.flatMap((f) => f.places)])]; return story(d, { use: 'map', camera: [{ t: 0, fit: all }], elements: [{ type: 'hatch', place: d.country, t: 0.3 }] , title: d.hook?.text }, { use: 'end.twist', place: d.country, text: String(fr[fr.length - 1].year) }, { place: d.country }, fr.map((f, i): RecipeScene => ({ use: 'map', say: f.say, title: f.q, camera: [{ t: 0, fit: all }], elements: [{ type: 'years', t: 0.1, frames: [...(i ? [{ year: fr[i - 1].year, places: fr[i - 1].places }] : []), { year: f.year, places: f.places }] }, ...(f.elements ?? [])] }))).map((s) => { if (s.use === 'map' && 'text' in s) { const { text, ...r } = s; return { ...r, title: r.title ?? text } as RecipeScene; } return s; }); } },
  war: { what: 'Why a war started: two sides, red arrows for from+to, the spark as the reveal', look: 'vintage', needs: ['a', 'b', 'hook', 'beats'], may: [...MAY, 'year'],
    example: { a: 'Germany', b: 'Poland', year: 1939, hook: { say: 'One morning in 1939 changed the world.' }, beats: [{ say: 'Troops crossed the border before dawn.', q: 'Who moved first?', from: 'Berlin', to: 'Warsaw' }], end },
    build: (d) => story(d, { use: 'map.versus', a: d.a, b: d.b, title: d.hook?.text, ...(d.year !== undefined ? { elements: [{ type: 'year', to: d.year }] } : {}) }, { use: 'end.loop' }, { war: true, place: d.a }).map(({ text, ...s }: any) => (s.use === 'map.versus' ? s : { ...s, ...(text !== undefined ? { text } : {}) })) },
  vanished: { what: 'Vanished place: it is struck off the map, what was there, where it went', look: 'earth', needs: ['place', 'hook', 'beats'], may: MAY,
    example: { place: 'Aral Sea', hook: { say: 'The fourth largest lake in the world is gone.', text: 'Where did it *go?*' }, beats: [{ say: 'Its rivers were turned towards cotton fields.', q: 'Who took the water?', river: 'Amu Darya' }], end },
    build: (d) => story(d, { use: 'hook.missing', place: d.place, stamp: 'GONE' }, { use: 'end.pullback', place: d.place, zoom: 6 }, { place: d.place }) },
  wonder: { what: 'Engineering wonder: hard zoom to it, how it is built (cut: tunnel, dam ...), numbers', look: 'earth', needs: ['place', 'hook', 'beats'], may: MAY,
    example: { place: 'Channel Tunnel', hook: { say: 'Under this water, trains run at 160 kilometres an hour.', text: 'Wait, *what?*' }, beats: [{ say: 'The tunnel lies deep below the sea.', cut: 'tunnel', parts: { tunnel: 'Rail tunnel', sea: 'English Channel' } }, { say: 'It is fifty kilometres long.', q: 'How long is it?', value: 50, unit: 'km' }], end },
    build: (d) => story(d, { use: 'hook.zoom', place: d.place }, { use: 'end.pullback', place: d.place }, { place: d.place }) },
  disaster: { what: 'Disaster story: countdown, what happened hour by hour, the cause as the reveal', look: 'news', needs: ['place', 'hook', 'beats'], may: [...MAY, 'count'],
    example: { place: 'Krakatoa', hook: { say: 'Three, two, one. The loudest sound ever heard.' }, beats: [{ say: 'Below the island, magma had been rising for months.', cut: 'volcano', parts: { magma: 'Magma chamber' } }, { say: 'People heard it almost five thousand kilometres away.', q: 'How far did it reach?', use: 'map', camera: [{ t: 0, fit: ['Krakatoa', 'Mauritius'] }], elements: [{ type: 'ruler', from: 'Krakatoa', to: 'Mauritius' }] }], end },
    build: (d) => story(d, { use: 'hook.countdown', place: d.place, from: d.count }, { use: 'end.pullback', place: d.place }, { place: d.place }) },
};
/** spoken stretches of more than 12 s without a new question */
export function questionGaps(scenes: RecipeScene[]): string[] {
  const out: string[] = []; let since = 0, first = 1; scenes.forEach((s, i) => { const asks = /\?/.test(String(s.say) + String(s.title ?? '') + String(s.text ?? '')); if (asks) { since = 0; first = i + 1; } since += s.say.split(/\s+/).length / 2.6; if (since > 12.5) { out.push(`Scenes ${first} to ${i + 1}: about ${Math.round(since)} s without a new question. Add "q": "..." to a beat.`); since = 0; first = i + 2; } }); return out;
}
