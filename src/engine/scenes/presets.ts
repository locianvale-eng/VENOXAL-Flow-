/**
 * Short orders for the ready-made scenes, so nobody has to write drawing code or long specs.
 *   {"use":"map.route","from":"India","to":"Dubai","vehicle":"plane"}   -> a full scene spec
 *   {"recipe":"top5","data":{...}}                                      -> all scenes of a video
 * Pure data in, data out (no browser): used by scripts/story.mjs, the MCP server and the editor.
 */
import { curveRef } from '../curves';
import { aliveProblem } from './alive';
import { loadHd, loadRealmOf, loadStates, loadWater, readMapsWith, resolvePlace } from './places';
import { checkCut, CUT_FIELDS, CUTS, isCut } from './cuts';
import { checkFilm, FILM_FIELDS, FILMS, filmSounds, isFilm } from './film';
import { checkShot, isShot, SHOT_FIELDS, SHOTS } from './shots';
import { actsOf } from './character';
import { checkElements } from './elementList';
import { splitYear } from './realms';
import { FEELINGS, structureNotes, TEMPLATES } from './templates';
import { stickerProblem, stickerSound } from './stickers';
import { cardProblem } from './mapCard';
import { repeated, repeatProblem } from './mapExtras';
import { inNaip, NAIP_ZOOM, pointOf, sharpestFor } from './groundSource';
import { checkBearing, expandBearing } from './bearing';
import { badFlight, flightCamera, kmBetween, LANDSAT_ZOOM, NO_S2, zoomOfWidth } from './flightPath';
import { lineOf } from './mapLines';
import { moveProblem, MOVES } from './moves';
export { expandCut, isCut } from './cuts';
export { expandShot, isShot } from './shots';
import { FALL, walks } from './readyPeople';
import { checkCutout, CUTOUT, CUTOUT_FIELDS, expandCutout } from './cutoutOrder';
export { expandFilm, isFilm } from './film';
export { ELEMENTS } from './elementList';
import { HOOKS, isHook } from './hooks';
import { islandZoom } from './islands';
import { checkCityZoom, CITY_MAY, cityZoom } from './cityZoom';
export { splitCities } from './cityZoom';
export { cityFlow } from './shots';
import { questionGaps, STORY_RECIPES } from './storyRecipes';
export interface Order { use: string; look?: string; background?: unknown; captions?: boolean; overlay?: unknown[]; [field: string]: any }
export interface RecipeScene extends Order { say: string }
interface Entry { what: string; needs: string[]; may?: string[]; example: Record<string, unknown> }
/** fields every order may have */
const COMMON = ['opens', 'closes', 'use', 'say', 'look', 'background', 'captions', 'overlay', 'cutout', 'transition', 'duration', 't', 'dur', 'step', 'sfx', 'sfxVolume', 'cues', 'bed', 'credits', 'creditIds'];
const MAP = ['table', 'era', 'year', 'borders', 'curve', 'mapCard', 'glow', 'shapes', 'morphFrom', 'alive', 'countries', 'elements', 'source', 'style', 'title', 'subtitle', 'labels', 'rivers', 'focus', 'view', 'pins', 'highlights', 'routes', 'camera', 'relief', 'motion', 'cameraRhythm', 'natural', 'living', 'cloudDive', 'guide', 'seed', 'follow', 'labelHold', 'change'], HEAD = ['title', 'subtitle', 'source'], NUM = [...HEAD, 'unit', 'prefix', 'decimals', 'short', 'highlight'];

export const SCENES: Record<string, Entry> = {
  'map.country': { what: 'Fly from the globe to one country (or state/city) and make it glow', needs: ['place'], may: [...MAP, 'from', 'label', 'value', 'show', 'color', 'closer'], example: { place: 'India', value: '1.45 billion people' } },
  'map.place': { what: 'Zoom to a city or point and drop a pin; close: "city" or "district" flies down onto real satellite pictures', needs: ['place'], may: [...MAP, 'from', 'label', 'sub', 'image', 'zoom', 'close'], example: { place: 'Istanbul', sub: 'Turkey' } },
  'map.city': { what: 'One zoom from the map into the real city in 3D, for every town: satellite map, then all its houses with streets and trees from the air (end: "street" = on down into a street). Only for a close look at a town, a country stays a map. word = the 3D city is there on that spoken word; from = where the zoom begins; time, landmarks, street as in shot.city. Blender', needs: ['place'], may: [...MAP.filter((k) => !['labels', 'style', 'view', 'camera', 'routes', 'follow'].includes(k)), ...CITY_MAY], example: { place: 'Delhi' } },
  'map.flight': { what: 'One flight without a stop, from a few seconds to a whole video: points with place + width (metres across the picture) or fit (countries), pitch, heading, and t or word (arrives on that spoken word; "leave": true = leaves on it); follow = goes along with a route or line; style = the map changes on the way. "shot.*" and "cut.*" after it are entered and left without a cut', needs: ['keys'], may: [...MAP, 'label', 'sub'], example: { keys: [{ place: 'Istanbul', width: 14000000 }, { place: 'Istanbul', width: 90000 }, { place: 'Istanbul', width: 7000, pitch: 55, heading: 40 }] } },
  'map.move': { what: `A satellite move by name, never still: ${Object.entries(MOVES).map(([k, v]) => `${k} = ${v}`).join('; ')}. width = metres across the picture close up, far = far away; word = arrives on that word; side: -1 = turns the other way`, needs: ['move'], may: [...MAP, 'place', 'places', 'from', 'to', 'via', 'along', 'width', 'far', 'turn', 'side', 'pitch', 'heading', 'word', 'occ', 'vehicle', 'model', 'size', 'color', 'line', 'label', 'sub'], example: { move: 'spiral', place: 'Lae', label: 'Lae', width: 30000 } },
  'map.route': { what: 'A line travels between places with a plane, ship, car, train, truck or walker (model: "farmer", "woman", "soldier" ... = a real person who walks there). Ships stay on the sea (canals:false = no Suez or Panama)', needs: ['from', 'to'], may: [...MAP, 'via', 'vehicle', 'model', 'size', 'label', 'line', 'color', 'pitch', 'canals', 'until'], example: { from: 'Mumbai', to: 'Dubai', vehicle: 'plane', label: '1,930 km' } },
  'map.bearing': { what: 'A line of constant compass direction from a place: always the same angle to north. Straight on the flat map (view: "flat"), a spiral into the pole on the globe (usual). bearing = degrees clockwise from north or "NE"; km = length (usual: to the pole); angle: false = without the angle marks', needs: ['from', 'bearing'], may: [...MAP, 'km', 'angle', 'vehicle', 'model', 'size', 'label', 'line', 'color'], example: { from: 'Delhi', bearing: 60, label: 'Always 60°' } },
  'map.states': { what: 'A country with all its states; some can glow', needs: ['country'], may: [...MAP, 'places', 'show', 'color', 'pitch'], example: { country: 'India', places: ['Kerala', 'Goa'] } },
  'map.state': { what: 'Zoom from a country into one of its states and lift it up', needs: ['country', 'state'], may: [...MAP, 'label', 'value', 'show', 'color'], example: { country: 'India', state: 'Kerala', value: '35 million people' } },
  'map.values': { what: 'Colour countries or states by a number, with a legend', needs: ['data'], may: [...MAP, 'country', 'unit', 'prefix', 'ramp', 'legend', 'showValues'], example: { data: { India: 1451, China: 1419, USA: 345 }, unit: 'M', legend: 'People, 2024' } },
  'map.flags': { what: 'Countries filled with their own flags, one after another; the camera shows all of them', needs: ['countries'], may: [...MAP, 'show'], example: { countries: ['Switzerland', 'Denmark'] } },
  'map.world': { what: 'Flat world map with some countries filled in, one after another', needs: ['places'], may: [...MAP, 'color', 'show'], example: { places: ['India', 'Brazil', 'Egypt'] } },
  'map.versus': { what: 'Two countries in two colours', needs: ['a', 'b'], may: MAP, example: { a: 'India', b: 'Pakistan' } },
  'map.tour': { what: 'The camera visits several places in turn, a pin at each', needs: ['places'], may: [...MAP, 'zoom'], example: { places: ['Paris', 'Rome', 'Athens'] } },
  'map.realms': { what: 'Realms of old maps with the true borders of their years, one colour each, names inside. from and to = they grow and shrink while the year runs; era: 1812 = also the borders of everybody else in that year', needs: ['realms'], may: [...MAP, 'from', 'to', 'year', 'frame', 'color', 'closer', 'pitch', 'until'], example: { realms: ['Ottoman Empire'], from: 1400, to: 1683 } },
  'map.globe': { what: 'The Earth turning slowly, countries may glow', needs: [], may: [...MAP, 'places'], example: { places: ['India'] } },
  'map.border': { what: 'Fly along the border between two neighbours while it lights up', needs: ['a', 'b'], may: [...MAP, 'zoom', 'pitch', 'reverse', 'color'], example: { a: 'India', b: 'Nepal' } },
  'map.river': { what: 'Fly along a river from its source, it lights up', needs: ['river'], may: [...MAP, 'zoom', 'pitch', 'reverse', 'color'], example: { river: 'Nile' } },
  'map.coast': { what: 'Fly along the coast of a country', needs: ['place'], may: [...MAP, 'zoom', 'pitch', 'reverse', 'color'], example: { place: 'Norway' } },
  'map.island': { what: 'A lonely island: far away a dot in the ocean, then the dive to its satellite picture. to = nearest land, the distance is measured', needs: ['place'], may: [...MAP, 'to', 'label', 'zoom', 'color'], example: { place: 'Easter Island', to: 'Santiago' } },
  'map.skydive': { what: 'Fall from space down to a place without a cut (zoom 13 = streets as fields of houses)', needs: ['place'], may: [...MAP, 'zoom', 'pitch', 'label', 'sub'], example: { place: 'Istanbul' } },
  'map.zoomout': { what: 'From the ground up into space without a cut: the place becomes a dot', needs: ['place'], may: [...MAP, 'zoom', 'pitch', 'label'], example: { place: 'Istanbul' } },
  'map.orbit': { what: 'The camera circles around a place (mountain, city, bay)', needs: ['place'], may: [...MAP, 'zoom', 'pitch', 'turn', 'label', 'sub'], example: { place: 'Mount Fuji' } },
  'map.truesize': { what: 'A country is lifted and laid over another place, with its true size', needs: ['place', 'over'], may: [...MAP, 'color', 'label'], example: { place: 'Greenland', over: 'India' } },
  'map.loop': { what: 'Last scene: the camera flies back to the first picture of the video, so a Short loops without a jump', needs: [], may: MAP, example: {} },
  'chart.bars': { what: 'Bars lying down, biggest first (3 to 8 items, flags or pictures)', needs: ['items'], may: [...NUM, 'sort', 'max'], example: { title: 'Largest economies', unit: 'T', prefix: '$', items: [{ label: 'USA', value: 29.2, flag: 'USA' }, { label: 'China', value: 18.7, flag: 'China' }] } },
  'chart.columns': { what: 'Standing columns (2 to 6 items)', needs: ['items'], may: [...NUM, 'max'], example: { title: 'Users', unit: 'M', items: [{ label: '2023', value: 12 }, { label: '2024', value: 31 }], highlight: '2024' } },
  'chart.line': { what: 'A line that draws itself over time (1 to 4 lines)', needs: ['labels', 'series'], may: [...NUM, 'min', 'area'], example: { title: 'World population', unit: 'B', labels: ['1950', '1990', '2020'], series: [{ name: 'World', values: [2.5, 5.3, 7.8] }] } },
  'chart.race': { what: 'Ranking race: bars overtake each other as time runs', needs: ['frames', 'series'], may: [...NUM, 'top'], example: { title: 'Most people', unit: 'M', frames: ['1950', '2024'], series: [{ name: 'India', values: [357, 1451], flag: 'India' }, { name: 'China', values: [544, 1419], flag: 'China' }] } },
  'chart.donut': { what: 'Shares of a whole as a ring (2 to 5 parts)', needs: ['items'], may: [...NUM, 'center'], example: { title: 'What is air made of?', unit: '%', items: [{ label: 'Nitrogen', value: 78 }, { label: 'Oxygen', value: 21 }, { label: 'Other', value: 1 }] } },
  'chart.counter': { what: 'One huge number that counts up', needs: ['value'], may: [...NUM, 'from', 'label', 'note', 'change'], example: { value: 14400, label: 'blinks every day' } },
  'chart.stats': { what: 'Cards with 2 to 6 numbers', needs: ['items'], may: NUM, example: { title: 'India in numbers', items: [{ label: 'States', value: 28 }, { label: 'Union territories', value: 8 }] } },
  'chart.ranking': { what: 'Numbered top list, counts down to number 1', needs: ['items'], may: NUM, example: { title: 'Longest rivers', unit: 'km', items: [{ label: 'Nile', value: 6650 }, { label: 'Amazon', value: 6400 }] } },
  'chart.progress': { what: 'Percent rings (1 to 4)', needs: ['items'], may: NUM, example: { items: [{ label: 'Water on Earth', value: 71 }] } },
  'chart.people': { what: '"7 out of 10" drawn as people', needs: ['value'], may: [...NUM, 'of', 'label'], example: { value: 7, of: 10, label: '7 out of 10 people' } },
  'text.title': { what: 'Big opening title; *stars* colour a word', needs: ['text'], may: [...HEAD, 'kicker', 'image'], example: { kicker: 'History', text: 'The *fall* of Rome', subtitle: 'In 60 seconds' } },
  'text.chapter': { what: 'Chapter card with a big number', needs: ['text'], may: [...HEAD, 'number'], example: { number: 2, text: 'The escape' } },
  'text.list': { what: 'List, items appear one by one (marks: check, cross, dot)', needs: ['items'], may: [...HEAD, 'marks', 'numbered'], example: { title: 'Three reasons', items: ['Water', 'Soil', 'Trade'] } },
  'text.steps': { what: 'Steps joined by a line', needs: ['items'], may: HEAD, example: { title: 'How it works', items: [{ text: 'Melt sand', note: '1,414 °C' }, { text: 'Slice it' }] } },
  'text.timeline': { what: 'Years on a line (2 to 7 events)', needs: ['events'], may: [...HEAD, 'highlight'], example: { title: 'Road to freedom', events: [{ at: '1857', text: 'First uprising' }, { at: '1947', text: 'Independence' }] } },
  'text.compare': { what: 'A against B: points, or rows with a winner', needs: ['left', 'right'], may: [...HEAD, 'rows'], example: { left: { title: 'India', flag: 'India' }, right: { title: 'China', flag: 'China' }, rows: [{ label: 'People', left: '1.45B', right: '1.42B', winner: 'left' }] } },
  'text.quote': { what: 'Quote with name and photo', needs: ['text'], may: [...HEAD, 'by', 'role', 'image'], example: { text: 'I think, therefore I *am*.', by: 'René Descartes', role: 'Philosopher' } },
  'text.headline': { what: 'Newspaper cutting, a marker runs over key words. Only for real headlines or clearly invented examples', needs: ['text'], may: [...HEAD, 'outlet', 'date', 'body', 'mark', 'image'], example: { text: 'Water found under the surface of Mars', mark: 'under the surface' } },
  'text.definition': { what: 'A word and its meaning', needs: ['word', 'text'], may: [...HEAD, 'kind', 'example'], example: { word: 'Inflation', text: 'When the same money buys less.' } },
  'text.question': { what: 'Question, with 2 to 4 options and the answer revealed (answer = 0 for the first)', needs: ['text'], may: [...HEAD, 'options', 'answer', 'reveal'], example: { text: 'Which country has the most time zones?', options: ['Russia', 'France'], answer: 1 } },
  'text.myth': { what: 'Myth struck out, then the fact', needs: ['myth', 'fact'], may: [...HEAD, 'flip', 'labels'], example: { myth: 'Bats are blind.', fact: 'Bats can see.' } },
  'text.profile': { what: 'A person or thing: photo, name, facts', needs: ['name'], may: [...HEAD, 'role', 'image', 'flag', 'facts'], example: { name: 'Marie Curie', role: 'Physicist', facts: [{ label: 'Born', value: '1867' }] } },
  'text.picture': { what: 'Full-screen photo with slow zoom and a caption', needs: ['image'], may: [...HEAD, 'caption', 'mark'], example: { image: '/path/photo.jpg', caption: 'Cairo, 1920' } },
  'text.outro': { what: 'Ending with a subscribe button that gets clicked', needs: ['text'], may: [...HEAD, 'handle', 'button'], example: { text: 'Follow for *more*', handle: '@yourchannel' } },
  ...Object.fromEntries(Object.entries(CUTS).map(([k, c]) => [k, { what: `${c.what}. Blender; words on: ${c.parts.join(', ')}`, needs: [], may: [...CUT_FIELDS, ...(c.may ?? [])], example: c.example }])),
  ...Object.fromEntries(Object.entries(SHOTS).map(([k, c]) => [k, { what: `${c.what}. Blender`, needs: [], may: [...SHOT_FIELDS, ...(c.may ?? [])], example: c.example }])),
  'shot.cutout': { ...CUTOUT, may: [...MAP, ...CUTOUT_FIELDS] },
  ...Object.fromEntries(Object.entries(FILMS).map(([k, c]) => [k, { what: c.what, needs: c.needs ?? [], may: [...FILM_FIELDS, ...(c.may ?? [])], example: c.example }])),
  ...Object.fromEntries(Object.entries(HOOKS).map(([k, h]) => [k, { what: h.what, needs: h.needs, may: [...MAP, ...(h.may ?? [])], example: h.example }])),
  background: { what: 'Only a moving background', needs: [], may: [], example: { background: 'waves' } },
};
export const OVERLAYS: Record<string, Record<string, unknown>> = {
  name: { type: 'name', text: 'Asha Rao', sub: 'Historian', flag: 'India', t: 0.5, dur: 3 }, subscribe: { type: 'subscribe', t: 1 }, location: { type: 'location', text: 'Istanbul', sub: 'Turkey' }, source: { type: 'source', text: 'World Bank' }, handle: { type: 'handle', text: '@yourchannel', platform: 'youtube' },
  progress: { type: 'progress' }, stamp: { type: 'stamp', text: 'FALSE', t: 1.5 }, breaking: { type: 'breaking', text: 'What happened, in one line' }, number: { type: 'number', value: 3, text: 'The Nile' },
  sticker: { type: 'sticker', name: 'passport', at: [50, 40], label: 'No visa' }, bet: { type: 'bet', question: 'How long is it?', a: '3 km', b: '300 km', t: 0.3 }, split: { type: 'split', image: '/path/photo.jpg', side: 'top', label: 'Lae, 1937' },
};
export const LOOK_LIST: Record<string, string> = { ggt: 'bright, playful, satellite (theme ggt)', knowledgia: 'relief maps, heraldic colours, serif (theme knowledgia)', midnight: 'navy and amber (default): facts, tech, money', earth: 'satellite maps: countries, nature, travel', daylight: 'bright and clean: education, health', vintage: 'old paper: history', neon: 'loud: gaming, space, future', news: 'red newsroom: current events' };
export const MAP_STYLE_LIST = ['satellite', 'terrain', 'dark', 'night', 'vintage', 'relief', 'light', 'neon', 'political'];
export const BACKGROUND_LIST = ['gradient', 'grid', 'particles', 'bokeh', 'paper', 'rays', 'waves', 'stars', 'dots', 'plain'];

/** looks whose maps are drawn, never satellite pictures */
const drawnLook = (o: any, base: any) => (o.style !== undefined ? o.style !== 'satellite' : ['knowledgia', 'vintage'].includes(o.look ?? base.look));
const near = (x: string, all: string[]) => { const a = x.toLowerCase().replace(/[^a-z]/g, ''); return all.filter((y) => { const b = y.toLowerCase().replace(/[^a-z]/g, ''); return b.includes(a) || a.includes(b) || a.slice(0, 4) === b.slice(0, 4); }); };
/** the free scene "map" goes to the engine as it is; only the things that came later are checked */
function checkFree(o: Order): string {
  const els = Array.isArray(o.elements) ? (o.elements as any[]).filter((e) => ['zone', 'area', 'ring', 'card', 'realm', 'sticker', 'banner', 'scroll', 'character'].includes(e?.type) || e?.repeat) : [], bad = cardProblem(o.mapCard); if (bad) return `map: ${bad}`;
  if (o.curve !== undefined) try { curveRef(o.curve); } catch (e) { return `map: ${(e as Error).message}`; } return els.length ? checkElements('map', els) : '';
}
/** what is wrong with an order, in words ('' = fine) */
export function checkOrder(o: Order): string {
  if (o.use === 'map') return checkFree(o); const e = SCENES[o.use]; if (!e) { const n = near(String(o.use), Object.keys(SCENES)); return `Unknown scene "${o.use}". ${n.length ? `Did you mean ${n.join(' or ')}?` : `Use one of: ${Object.keys(SCENES).join(', ')}.`}`; }
  const gone = e.needs.filter((k) => o[k] === undefined || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)); if (gone.length) return `${o.use} needs ${gone.join(' and ')}. Example: ${JSON.stringify({ use: o.use, ...e.example })}`;
  const known = [...COMMON, ...e.needs, ...(e.may ?? [])], odd = Object.keys(o).filter((k) => !known.includes(k)); if (odd.length) return `${o.use} does not know ${odd.join(', ')}. It takes: ${[...e.needs, ...(e.may ?? [])].join(', ')}.`;
  if (o.look && !LOOK_LIST[o.look]) return `Unknown look "${o.look}". Use one of: ${Object.keys(LOOK_LIST).join(', ')}.`; if (o.style && !MAP_STYLE_LIST.includes(o.style)) return `Unknown map style "${o.style}". Use one of: ${MAP_STYLE_LIST.join(', ')}.`;
  const bg = typeof o.background === 'string' ? o.background : (o.background as any)?.kind; if (bg && !BACKGROUND_LIST.includes(bg)) return `Unknown background "${bg}". Use one of: ${BACKGROUND_LIST.join(', ')}.`;
  for (const k of ['items', 'series'] as const) { const bad = o.use.startsWith('chart.') && Array.isArray(o[k]) && (o[k] as any[]).find((i) => (k === 'items' ? typeof i?.value !== 'number' : !Array.isArray(i?.values) || i.values.length !== (o.labels ?? o.frames)?.length)); if (bad) return k === 'items' ? `${o.use}: every item needs a label and a number as value, got ${JSON.stringify(bad)}.` : `${o.use}: "${bad.name}" must have one value for each of the ${(o.labels ?? o.frames)?.length} ${o.labels ? 'labels' : 'frames'}.`; }
  for (const c of [o.change, ...((Array.isArray(o.pins) ? o.pins : []) as any[]).map((p) => p?.change)]) if (c !== undefined) { const e = badChange(c); if (e) return `${o.use}: ${e}.`; } if (o.change && !(o.pins as any[])?.length) return `${o.use}: change turns the pins of the scene, and there are no "pins".`;
  if (o.alive !== undefined) { const bad = aliveProblem(o.alive, true); if (bad) return `${o.use}: ${bad}`; }
  if (o.cameraRhythm !== undefined && !['kick', 'off'].includes(o.cameraRhythm as string)) return `${o.use}: cameraRhythm is "kick" or "off".`;
  { const e = badGuide(o.guide); if (e) return `${o.use}: ${e}`; }
  if (o.curve !== undefined) try { curveRef(o.curve); } catch (e) { return `${o.use}: ${(e as Error).message}`; }
  if (o.living !== undefined && typeof o.living !== 'boolean') return `${o.use}: living is true or false.`;
  if (o.natural !== undefined && typeof o.natural !== 'boolean') return `${o.use}: natural is true or false.`;
  { const bad = cardProblem(o.mapCard) || (o.glow !== undefined && !(typeof o.glow === 'number' && o.glow >= 0 && o.glow <= 1) ? 'glow is a number from 0 to 1' : '') || (Array.isArray(o.pins) ? (o.pins as any[]).map((p) => repeatProblem(p?.repeat)).find(Boolean) : '') || Object.entries((o.shapes ?? {}) as Record<string, any>).filter(([, x]) => !x?.file && !x?.coordinates).map(([n]) => `shapes: "${n}" needs a file. Example: {"${n}":{"file":"areas.geojson","only":{"zone":"+5:30"}}}`)[0]; if (bad) return `${o.use}: ${bad}.`; }
  if (o.use === 'map.bearing') { const e = checkBearing(o); if (e) return e; }
  if (o.use === 'map.city') { const e = checkCityZoom(o); if (e) return e; for (const x of cityZoom(o)) { const b = checkOrder(x as Order); if (b) return b.replace(/^(map\.flight|shot\.city)/, 'map.city'); } return ''; }
  if (o.use === 'map.move') { const e = moveProblem(o); if (e) return e; }
  if (o.use === 'map.flight') { const e = badFlight(o.keys, o as any); if (e) return e; }
  if (isFilm(o.use)) return checkFilm(o); if (isCut(o.use)) return checkCut(o); if (isShot(o.use)) return checkShot(o); if (o.use === 'shot.cutout') { const e = checkCutout(o); if (e) return e; } { const e = checkElements(o.use, o.elements); if (e) return e; }
  if (o.close !== undefined && !CLOSE[o.close as string]) return o.close === 'street' ? `${o.use}: satellite pictures are not sharp at street level (10 m per pixel). Use close: "district", then a 3D scene ("blender" with the buildings of the place) for the street.` : `${o.use}: close is one of ${Object.keys(CLOSE).join(', ')}.`;
  if (Number(o.zoom) > SHARP && !['usgs', 'naip', 'sharpest'].includes(o.source as string)) return `${o.use}: zoom ${o.zoom} is closer than the satellite pictures are sharp (10 m per pixel, at most ${SHARP}). Stop there and go on with a 3D scene. "node scripts/imagery.mjs check <place>" shows what a place has.`;
  for (const v of (o.overlay ?? []) as any[]) if (v?.type === 'split' && (typeof v.image !== 'string' || (v.side !== undefined && !['top', 'bottom'].includes(v.side)) || (v.share !== undefined && !(v.share >= 0.2 && v.share <= 0.6)))) return `${o.use}: a split needs "image" (a photo file); side is top or bottom, share 0.2 to 0.6.`; else if (!OVERLAYS[v?.type]) return `Unknown overlay "${v?.type}". Use one of: ${Object.keys(OVERLAYS).join(', ')}.`; else if (v.type === 'sticker' && !v.image && stickerProblem(v.name)) return `${o.use}: ${stickerProblem(v.name)}.`;
  return '';
}

/** how near `close` goes (map.place), and where 10 m satellite pictures stop being sharp */
export const CLOSE: Record<string, number> = { region: 8.8, city: 11, district: 13.4 };
const SHARP = 14.6;
/** order -> full scene spec for a scene of `dur` seconds */
export { THEMES, checkTheme } from './themes';
export { naturalSpec } from '../natural';
export { curveRef } from '../curves';
export { badGuide } from '../guide';
import { badGuide, type GuideField } from '../guide';
export function expandScene(o: Order, dur: number, base: { /** named curve for the camera moves (curves.ts) */ curve?: unknown; look?: string; captions?: boolean; /** another number = other directions, angles and speeds */ seed?: number; /** theme: below 1 = faster camera */ pace?: number; motion?: string; /** "kick" = kick and settle, on spoken words (kick.ts) */ cameraRhythm?: string; /** natural motion, see ../natural.ts */ natural?: boolean; /** borders of that year on every map: 1812 or "117 AD" */ year?: number | string; /** guided eye, see ../guide.ts */ guide?: GuideField; /** width of the picture when its short side is 1080 px (default 1080) */ wide?: number; /** the caller puts the pictures of ready people into the spec (story tools) */ people?: boolean } = {}): any {
  if (o.use?.startsWith('map') && o.use !== 'map.realms' && (o.year ?? base.year) !== undefined) { const { year, ...x } = o; o = { ...x, era: o.era ?? year ?? base.year } as Order; }
  const bad = checkOrder(o); if (bad) throw new Error(bad); if (o.use === 'map.city') return expandScene(cityZoom(o)[0] as Order, dur, base); if (isHook(o.use)) { const { use: h, ...x } = o; const near = h === 'hook.zoom' && x.zoom === undefined ? islandZoom(x.place) : null; return expandScene(clean(HOOKS[h].make(near ? { ...x, zoom: drawnLook(o, base) ? Math.min(9.4, near.zoom) : near.zoom, ...(drawnLook(o, base) || near.zoom > 9.8 ? {} : { nearZoom: [+(near.zoom - 0.9).toFixed(2), +(near.zoom - 0.1).toFixed(2)] }) } : x, dur)) as Order, dur, base); } const { use, say, overlay, transition, duration, sfx, cues, bed, credits, creditIds, ...f } = o, common = { look: o.look ?? base.look, captions: o.captions ?? base.captions };
  if (isCut(use) || isShot(use) || isFilm(use)) throw new Error(`${use} is drawn on the computer: put it in a story.json and run "node scripts/make.mjs story.json out/" (the editor cannot draw it live).`);
  if (use === 'shot.cutout') { if (!base.people) throw new Error('shot.cutout takes its people from the 3D library: put it in a story.json and run "npm run video" (the editor cannot draw it live).'); const c = expandCutout(f, dur); return c.map ? expandScene({ ...c.map, look: o.look, captions: o.captions }, dur, base) : clean({ ...c.spec, ...common }); }
  if (!use.startsWith('map')) return clean({ ...f, scene: use, ...common }); if (use === 'map') return withCountries({ seed: base.seed, ...rhythmOf(o, base), ...f, ...(f.flyTo ? { flyTo: { place: f.flyTo, dur } } : {}), scene: 'map', ...common });
  const { place, from, to, via, label, value, show, color, closer, sub, image, zoom, vehicle, line, canals, model, size, pitch, country, state, places, data, unit, prefix, ramp, legend, showValues, a, b, t, dur: fd, step, until, ...rest } = f, go = Math.max(1, Math.min(3, dur * 0.42) * (base.pace ?? 1) * (base.seed === undefined ? 1 : 0.88 + ((base.seed * 7919) % 25) / 100)), arrive = { ease: 'inOut', dur: go - 0.35 }, out = (x: Record<string, unknown>) => { delete rest.over; return withCountries({ scene: 'map', seed: base.seed, motion: base.motion, ...x, ...rhythmOf(o, base, x), ...common, ...rest, ...(x.elements ? { elements: x.elements } : {}) }); }, list: string[] = places ?? [];
  switch (use) {
    case 'map.country': return out({ view: from ? 'flat' : 'globe', camera: [{ t: 0, fit: from ?? 'world' }, { t: go, fit: place, closer, ...arrive }], highlights: [{ place, t: Math.max(0.3, go - 0.8), label, value, look: show ?? 'glow', color }] });
    case 'map.place': {
      const z = Number(zoom ?? (f.close ? CLOSE[f.close as string] : 5.4)), deep = z > 8; delete rest.close; // the globe cannot come this close
      if (deep) return out({ view: 'flat', camera: [from ? { t: 0, fit: from } : { t: 0, at: place, zoom: 3.4 }, { t: go, at: place, zoom: z, pitch: pitch ?? 32, ease: 'inOut', dur: go - 0.15 }], pins: [{ at: place, t: Math.max(0.3, go - 0.35), label, sub, image }] });
      return out({ view: from ? 'flat' : 'globe', camera: [{ t: 0, fit: from ?? 'world' }, { t: go, at: place, zoom: z, ...arrive }], flyTo: zoom === undefined ? { place, dur } : undefined, pins: [{ at: place, t: Math.max(0.3, go - 0.35), label, sub, image }] });
    }
    case 'map.border': case 'map.river': case 'map.coast': {
      const along = clean({ ...(use === 'map.border' ? { border: [a, b] } : use === 'map.river' ? { river: f.river } : { coast: place }), reverse: f.reverse }), t0 = Math.min(1, dur * 0.18); delete rest.river; delete rest.reverse;
      return out({ camera: [{ t: 0, ...(use === 'map.river' ? { fit: 'ride' } : { fit: use === 'map.border' ? [a, b] : place }) }], ride: clean({ along, t: t ?? t0, dur: fd ?? Math.max(1.5, dur - t0 - 1.5), zoom, pitch, color }), ...(use === 'map.border' ? { highlights: [{ place: a, t: 0.2, look: 'fill', color: '#ffb020', until: t0 + 0.6 }, { place: b, t: 0.35, look: 'fill', color: '#3fb6ff', until: t0 + 0.6 }] } : {}) });
    }
    case 'map.island': {
      const g = Math.max(1.6, dur * 0.5), to2 = rest.to ?? to; delete rest.to;
      return out({ view: 'dive', camera: [{ t: 0, at: place, spin: -25 }, { t: g * 0.45, at: place, zoom: 3 }, { t: g + 0.6, at: place, zoom: zoom ?? 10.5, pitch: 30, ease: 'inOut', dur: g * 0.5 }], pins: [{ at: place, t: g + 0.3, label }], elements: [{ type: 'point', at: place, t: 0.5, until: g * 0.7, color }, ...(to2 ? [{ type: 'ruler', from: place, to: to2, t: g * 0.45, dur: 1, until: g + 0.2 }] : []), ...(rest.elements ?? [])].map(clean) });
    }
    case 'map.skydive': case 'map.zoomout': {
      const z = zoom ?? 13, down = use === 'map.skydive', g = Math.max(1.8, Math.min(5.5, dur * 0.72)), far = { at: place, spin: down ? -40 : 30 }, near = { at: place, zoom: z, pitch: pitch ?? 40 };
      return out({ view: 'dive', labels: 'none', camera: down ? [{ t: 0, ...far }, { t: g, ...near, ease: 'inOut', dur: g - 0.2 }] : [{ t: 0, ...near }, { t: Math.max(g, dur - 0.7), ...far, ease: 'inOut', dur: g - 0.4 }], pins: [{ at: place, t: down ? g - 0.5 : 0.3, label, sub }] });
    }
    case 'map.flight': {
      const c = flightCamera(f.keys as any, dur, { wide: base.wide, source: f.source, routes: f.routes, elements: f.elements, kick: rhythmOf(o, base).cameraRhythm === 'kick' }), end = c.keys.at(-1)!; delete rest.keys;
      return { ...out({ view: 'dive', style: common.look === 'knowledgia' ? 'relief' : 'satellite', labels: 'none', flight: true, motion: 'still', camera: c.keys, track: c.track.length ? c.track : undefined, styles: c.styles.length ? c.styles : undefined, source: c.source, pins: label || sub ? [{ at: c.end, t: Math.max(0.2, end.t - 0.6), label, sub }] : undefined }), ...(c.notes.length ? { note: c.notes.join('; ') } : {}) };
    }
    case 'map.move': return expandMove(o, f, rest, dur, base, out);
    case 'map.orbit': { const turn = f.turn ?? 70; delete rest.turn; return out({ relief: 2.6, camera: [{ t: 0, at: place, zoom: zoom ?? 11.6, pitch: pitch ?? 60, bearing: -turn / 2 }, { t: dur, at: place, zoom: (zoom ?? 11.6) + 0.35, pitch: pitch ?? 60, bearing: turn / 2, ease: 'linear' }], motion: 'still', pins: [{ at: place, t: 0.5, label, sub }] }); }
    case 'map.truesize': return out({ relief: 0, camera: [{ t: 0, fit: place, closer: -0.4 }, { t: Math.max(1.6, dur * 0.5), fit: f.over, closer: -0.55, ease: 'inOut', dur: Math.max(1.1, dur * 0.36) }], elements: [{ type: 'shape', place, over: f.over, t: 0.3, dur: Math.max(1.2, dur * 0.42), color, label }, ...(rest.elements ?? [])].map(clean) });
    case 'map.loop': return out({ view: 'dive', motion: 'calm', camera: [{ t: 0, fit: 'world' }] });
    case 'map.route': { const pts = [from, ...(Array.isArray(via) ? via : via ? [via] : []), to]; return out({ camera: [{ t: 0, fit: pts, pitch: pitch ?? 0 }], focus: 0.25, routes: [{ points: pts, t: t ?? 0.5, dur: fd ?? Math.max(1.5, dur * 0.6), vehicle: vehicle ?? 'plane', label, line, color, canals, model, size, stops: true, until }].map(clean), pins: pts.map((p, i) => ({ at: p, t: (t ?? 0.5) + (i ? (fd ?? Math.max(1.5, dur * 0.6)) * (i / (pts.length - 1)) - 0.3 : -0.3), style: 'dot', color, until })).map(clean) }); }
    case 'map.bearing': { const { note, ...x } = expandBearing(f, dur, base.wide); for (const k of ['bearing', 'km', 'angle', 'view']) delete rest[k]; return { ...out({ ...x, routes: x.routes.map(clean), pins: x.pins.map(clean), elements: rest.elements }), cameraRhythm: undefined, motion: 'still', ...(note ? { note } : {}) }; }
    case 'map.states': return out({ camera: [{ t: 0, fit: country, closer: -0.35 }, { t: Math.min(1.6, go), fit: country, pitch: pitch ?? 0 }], states: [country], labels: list.length ? 'none' : 'states', highlights: list.map((p, i) => ({ place: p, t: 0.8 + i * Math.min(1, (dur * 0.5) / list.length), look: show ?? 'glow', color })) });
    case 'map.state': return out({ camera: [{ t: 0, fit: country }, { t: go, fit: state, closer: -0.7, ...arrive }], states: [country], highlights: [{ place: state, t: Math.max(0.4, go - 0.9), look: show ?? 'lift', label, value, color }] });
    case 'map.values': { const keys = Object.keys(data); return out({ view: country || keys.length < 6 ? 'flat' : 'world', camera: [{ t: 0, fit: country ?? (keys.length < 6 ? keys : 'world') }], states: country ? [country] : undefined, labels: country ? 'states' : 'none', values: { data, unit, prefix, ramp, title: legend, showValues: showValues ?? keys.length <= 40, t: t ?? 0.4, dur: fd } }); }
    case 'map.world': return out({ view: 'world', camera: [{ t: 0, fit: 'world' }], highlights: list.map((p, i) => ({ place: p, t: 0.5 + i * Math.min(0.8, (dur * 0.6) / list.length), look: show ?? 'fill', color, label: list.length <= 8 ? undefined : false })) });
    case 'map.flags': { const c = countryFills(o.countries).map((x) => x.place); return out({ camera: [{ t: 0, fit: c, closer: -0.6 }, { t: Math.min(1.8, go), fit: c, closer: 0.05 }] }); }
    case 'map.versus': return out({ camera: [{ t: 0, fit: [a, b], closer: -0.4 }, { t: Math.min(1.8, go), fit: [a, b] }], focus: 0.5, highlights: [{ place: a, t: 0.5, look: 'fill', color: '#ffb020' }, { place: b, t: 1.1, look: 'fill', color: '#3fb6ff' }] });
    case 'map.tour': { const each = dur / list.length; return out({ view: 'globe', camera: list.flatMap((p, i) => (i ? [{ t: i * each + Math.min(1.2, each * 0.5), at: p, zoom: zoom ?? 5, ease: 'inOut', dur: Math.min(1.8, each * 0.8) }] : [{ t: 0, at: p, zoom: (zoom ?? 5) - 0.6 }, { t: Math.min(1.2, each * 0.5), at: p, zoom: zoom ?? 5 }])), pins: list.map((p, i) => ({ at: p, t: i * each + (i ? Math.min(1, each * 0.4) : 0.3) })) }); }
    case 'map.realms': {
      const near = (closer ?? 0) + (o.frame ? 0 : 0.22), rs: any[] = (Array.isArray(o.realms) ? o.realms : [o.realms]).map((r: any) => (typeof r === 'string' ? { place: r } : r)), colors = [color, '#c8452f', '#2f6fb3', '#3f8f5a', '#d19a2a', '#7a4fa3', '#2a9a99'].filter(Boolean) as string[], whole = o.era, a0 = o.from as any, b0 = (o.to ?? o.year ?? whole) as any; delete rest.realms; delete rest.year; delete rest.frame;
      const els = rs.map((r, i) => clean({ type: 'realm', color: colors[i % colors.length], from: a0 ?? (splitYear(r.place) ? undefined : b0), to: b0 !== undefined && !splitYear(r.place) ? b0 : undefined, t: 0.4 + (a0 === undefined ? i * Math.min(0.9, (dur * 0.45) / rs.length) : 0), until, year: i === 0 && (a0 !== undefined || typeof o.year === 'number') ? true : undefined, ...r }));
      const at = (e: any, y: unknown) => (y === undefined || splitYear(e.place) ? e.place : `${e.place} ${typeof y === 'number' && y < 0 ? `${-y} BC` : y}`), first: string[] = (o.frame as string[]) ?? els.map((e) => at(e, e.from ?? e.to)), last: string[] = (o.frame as string[]) ?? els.map((e) => at(e, e.to ?? e.from)), big = o.frame ? first : [...new Set([...first, ...last])], end = a0 === undefined ? go : Math.max(go, dur * 0.8);
      return out({ camera: [{ t: 0, fit: first, closer: near - 0.35, pitch: 0 }, { t: Math.min(1.5, go), fit: a0 === undefined ? big : first, closer: near - (a0 === undefined ? 0 : 0.15), pitch: pitch ?? 0 }, ...(a0 === undefined ? [] : [{ t: end, fit: big, closer: near, pitch: pitch ?? 0 }])], labels: o.labels ?? 'none', elements: [...els, ...((o.elements as any[]) ?? [])] });
    }
    default: return out({ view: 'globe', camera: [{ t: 0, fit: 'world', drift: { lon: 7 } }], highlights: list.map((p, i) => ({ place: p, t: 0.6 + i * 0.5 })) });
  }
}
/** ground across the picture of a named move when the order says nothing, in metres */
const MOVE_WIDTH: Record<string, number> = { spiral: 30000, hop: 70000, orbit: 24000, slide: 26000, low: 15000, reveal: 12000, tilt: 22000 };
function expandMove(o: Order, f: any, rest: any, dur: number, base: any, out: (x: Record<string, unknown>) => any): any {
  const kind = f.move as string, wide = base.wide ?? 1080, drawn = drawnLook(o, base), ll = (p: any): [number, number] => resolvePlace(p?.place ?? p, 'point').lonLat as [number, number], when = (x: any) => (x?.word ? clean({ word: x.word, occ: x.occ }) : x?.t), key = (p: any, width: number, t = 0) => { const at = ll(p), z = zoomOfWidth(width, at[1], wide); return { t, at, zoom: +(drawn ? Math.min(9.4, z) : z).toFixed(3) }; };
  for (const k of ['move', 'far', 'width', 'turn', 'side', 'heading', 'along', 'word', 'occ']) delete rest[k]; const width = Number(f.width ?? MOVE_WIDTH[kind]), far = Number(f.far ?? (kind === 'reveal' ? 6e6 : 1.4e7)), t = when(f) ?? f.t, color = f.color, seed = base.seed;
  const move: any = clean({ kind, t, turn: f.turn, side: f.side ?? ((seed ?? 0) % 2 ? -1 : 1), pitch: f.pitch, heading: f.heading, seed }), pin = (p: any, at: unknown, label = f.label, sub = f.sub) => (label || sub ? [{ at: p, t: at, label, sub }] : undefined), done = (x: any) => ({ ...out({ view: 'dive', style: drawn ? undefined : 'satellite', labels: 'none', relief: 1.3, ...x, move, living: true }), cameraRhythm: undefined, motion: 'still' });
  if (kind === 'hop') { const ps = f.places as any[], n = ps.length, end = dur * 0.84; move.at = ps.map((p) => clean({ t: when(p) })); if (!ps.some((p) => p?.word || p?.t !== undefined)) move.at = ps.map((_, i) => ({ t: +((end * i) / (n - 1)).toFixed(3) })); return done({ camera: ps.map((p, i) => key(p, Number(p?.width ?? width), i)), pins: ps.map((p, i) => ({ at: p?.place ?? p, t: when(p) ?? Math.max(0.2, (end * i) / (n - 1) - 0.25), label: p?.label ?? (typeof (p?.place ?? p) === 'string' ? p?.place ?? p : undefined), sub: p?.sub })).map(clean) }); }
  if (kind === 'chase') {
    const t0 = typeof t === 'number' ? t : 0.5, len = Math.max(1.5, dur - t0 - 0.9), pts = f.along ? lineOf(f.along) : [f.from, ...(Array.isArray(f.via) ? f.via : f.via ? [f.via] : []), f.to].map(ll), km = pts.slice(1).reduce((s: number, p: any, i: number) => s + kmBetween(pts[i], p), 0), w = Number(f.width ?? Math.max(9000, Math.min(1.2e6, (km * 1000) / Math.max(2, len * 0.5)))), names = f.along ? [] : [f.from, f.to];
    return done({ camera: [key(pts[0], w), key(pts.at(-1), w, dur)], ...(f.along ? { elements: [{ type: 'line', ...f.along, t: t0, dur: len, ...(color ? { color } : {}) }, ...((o.elements as any[]) ?? [])] } : { follow: false, routes: [clean({ points: [f.from, ...(Array.isArray(f.via) ? f.via : f.via ? [f.via] : []), f.to], t: t0, dur: len, vehicle: f.vehicle ?? 'car', model: f.model, size: f.size, line: f.line, color })], pins: names.map((p, i) => ({ at: p, t: i ? t0 + len - 0.5 : 0.15, label: typeof p === 'string' ? p : undefined })).map(clean) }) });
  }
  const close = key(f.place, width, dur * 0.8), high = key(f.place, far), arrive = typeof t === 'object' ? t : Math.max(0.3, (t ?? Math.min(dur * 0.7, 4)) - 0.4);
  if (kind === 'spiral') return done({ cloudDive: !drawn && far > 6e5 && width < 9e4 ? true : undefined, camera: [{ ...high, at: [high.at[0] - 32 * move.side, high.at[1]] }, close], pins: pin(f.place, arrive) });
  if (kind === 'reveal') return done({ camera: [{ ...close, t: 0 }, { ...high, t: dur * 0.8 }], pins: pin(f.place, 0.3) });
  return done({ camera: [{ ...close, t: 0 }, close], pins: pin(f.place, 0.35) });
}
/** the rhythm wins over the calm or still camera a scene would have by itself, but not over the word of the user */
function rhythmOf(o: Order, base: { curve?: unknown; motion?: string; cameraRhythm?: string; natural?: boolean; guide?: GuideField }, x: any = {}): any {
  const curve = o.curve ?? base.curve; const guide = o.guide ?? base.guide; if (curve !== undefined) return { ...(o.natural ?? base.natural ? { natural: true } : {}), ...(guide ? { guide } : {}), curve, motion: o.motion ?? 'calm' };
  const natural = o.natural ?? base.natural, own = natural && base.motion === undefined ? 'kick' : undefined, kick = (o.cameraRhythm ?? (o.motion === undefined ? base.cameraRhythm ?? own : undefined)) === 'kick', n = { ...(natural ? { natural: true } : {}), ...(guide ? { guide } : {}) }; return kick ? { ...n, cameraRhythm: 'kick', motion: undefined } : { ...n, motion: x.motion ?? base.motion };
}
/** closest zoom at which Landsat (30 m per dot) is sharp: one dot covers at most two screen dots */
const landsatZoom = (lat: number) => Math.floor(Math.log2((156543.03 * Math.cos((lat * Math.PI) / 180) * 2) / 30) * 10) / 10;
/**
 * Scenes that come close to the ground need satellite pictures: the drawn styles have nothing to show there. Far north and south
 * (no Sentinel-2) take Landsat, stop where it is still sharp and are seen on the globe, not on the stretched flat map.
 */
/** the last camera key stays high over a small island: after a look at where it lies, the camera flies down to the satellite picture */
function flyDown({ flyTo, ...s }: any): any {
  const i = islandZoom(flyTo.place); if (!i || !s.camera?.length || s.source === false) return s; const drawn = s.style !== undefined ? s.style !== 'satellite' : ['knowledgia', 'vintage'].includes(s.look), zoom = drawn ? Math.min(9.4, i.zoom) : i.zoom, last = s.camera.at(-1), t0 = last.t ?? 0, dur = flyTo.dur, t = +Math.min(dur - 0.4, t0 + Math.max(1.5, Math.min(2.3, dur * 0.3))).toFixed(3), down = { at: i.at, zoom, pitch: drawn ? 0 : 24, ease: 'inOut' };
  const camera = dur < 4 || t - t0 < 1.2 ? [...s.camera.slice(0, -1), { ...down, t: t0, ...(last.dur !== undefined ? { dur: last.dur } : {}) }] : [...s.camera, { ...down, t }];
  return { ...s, camera, view: s.view === undefined || s.view === 'flat' ? s.view : 'dive', ...(drawn ? { style: s.style ?? (s.look === 'vintage' ? 'vintage' : 'relief') } : { nearZoom: [Math.min(8.6, zoom - 0.9), Math.min(9.8, zoom - 0.1)].map((x) => +x.toFixed(2)) }) };
}
function nearGround(s: any): any {
  if (s.flyTo) s = flyDown(s);
  const cam: any[] = s.camera ?? [], top = Math.max(s.ride?.zoom ?? 0, ...cam.map((k) => (k.zoom ?? 0) + (k.closer ?? 0))), lats = cam.map((k) => (Array.isArray(k.at) ? Math.abs(Number(k.at[1])) : 0)), lat = Math.max(0, ...lats), soft = lat > NO_S2 ? LANDSAT_ZOOM[0] : s.nearZoom?.[0] ?? 8.6, notes: string[] = [];
  let o = s; const flat = s.view === undefined || s.view === 'flat' || s.view === 'dive';
  if (s.source === 'sharpest' || s.source === 'naip') {   // the best allowed pictures for the places the camera comes close to
    const near = cam.filter((k) => (k.zoom ?? 0) > 12 && k.at !== undefined).map((k) => pointOf(k.at)).filter((p) => p !== null), got = sharpestFor(near), end = (k: any) => { const p = pointOf(k.at); return p && got && inNaip(p) ? NAIP_ZOOM : SHARP; }; o = { ...o, source: got, camera: cam.map((k) => (k.zoom > end(k) ? { ...k, zoom: end(k) } : k)) };
    if (near.length && s.source === 'sharpest' && !s.flight) notes.push(got ? `sharpest pictures here: NAIP aerial photos (0.6 m per dot), closest zoom ${NAIP_ZOOM}` : `sharpest allowed pictures here: Sentinel-2 (10 m per dot), closest zoom ${SHARP}`);
  }
  if (flat && top > soft && s.style === undefined && s.source !== false) o = { ...o, style: 'satellite' };
  if (lat > 74 && flat && !s.flight && cam.length && cam.every((k) => k.at !== undefined)) o = { ...o, view: top > Math.min(8, soft) ? 'dive' : 'globe' };
  if (flat && top > soft && lat > NO_S2 && (s.source === undefined || s.source === 's2')) {
    const z = landsatZoom(lat); o = { ...o, source: 'landsat', camera: cam.map((k) => (k.zoom > z ? { ...k, zoom: z, pitch: Math.min(k.pitch ?? 0, 34) } : k)) };
    notes.push(`Sentinel-2 has no pictures at ${lat.toFixed(1)} degrees: using Landsat (30 m per dot)${top > z ? `, the camera stops at zoom ${z}, the closest that is still sharp` : ''}`);
  }
  return notes.length ? { ...o, note: notes.join('; ') } : o;
}
const FILLS = ['flag', 'glow', 'fill', 'lift', 'outline', 'lines', 'dots', 'grid'], ENTERS = ['pop', 'wipe', 'trace2', 'grow'];
/**
 * countries: ["Denmark"] or [{ name, fill: "flag", enter, t, until, label, value, color }] -> highlights; plain names get their flag.
 * { group: ["France", "Spain"] } = one outline round all of them; { file, only } = an area from an own file.
 */
function countryFills(list: unknown, shapes: Record<string, any> = {}): any[] {
  return (Array.isArray(list) ? list : [list]).map((c: any) => (typeof c === 'string' ? { name: c } : c)).map(({ name, place, group, file, only, fill, ...x }: any) => {
    if (group && !(Array.isArray(group) && group.length > 1)) throw new Error('countries: a group is a list of two or more names. Example: {"group":["France","Spain"],"enter":"trace2"}');
    if (file) { name ??= Object.values(only ?? {}).join(' ') || String(file).replace(/^.*[\\/]|\.\w+$/g, ''); shapes[name] = { file, only }; }
    const who = group ? group.join(' + ') : name ?? place; if (!who) throw new Error(`countries: every entry needs a name, a group or a file, got ${JSON.stringify(x)}. Example: {"name":"Denmark","fill":"flag"}`);
    if (fill && !FILLS.includes(fill) && !/^#/.test(fill)) throw new Error(`countries: "${who}" has the fill "${fill}". Use one of: ${FILLS.join(', ')}, or a colour like "#ff8800".`);
    if (x.enter && !ENTERS.includes(x.enter)) throw new Error(`countries: enter is one of ${ENTERS.join(', ')}, not "${x.enter}".`); if (x.enter && fill === 'lift') throw new Error('countries: a lifted country comes up from the ground, it takes no "enter".');
    if (x.size !== undefined && !['screen', 'map'].includes(x.size)) throw new Error('countries: size (of the name) is "screen" or "map".');
    return { place: who, look: /^#/.test(fill ?? '') ? 'fill' : fill ?? (group || file || x.morphFrom ? 'glow' : 'flag'), ...(/^#/.test(fill ?? '') ? { color: fill } : {}), ...x, ...(group ? { label: typeof x.label === 'string' ? x.label : typeof name === 'string' ? name : false } : {}) };
  });
}
/** areas from files, copies by one rule and the shape a scene starts from: all of them become plain highlights, elements and pins */
function plainThings(s: any): any {
  if (!s.elements && !s.pins && s.morphFrom === undefined) return s; const o = { ...s }, seen = new Map<string, [number, number]>();
  const find = (p: any): [number, number] => { if (Array.isArray(p)) return p as [number, number]; let q = seen.get(p); if (!q) { const r = resolvePlace(p, 'point'); if (r.kind === 'state' && !r.lonLat[0] && !r.lonLat[1]) throw new Error(`repeat: give a city or [longitude, latitude] instead of "${p}".`); seen.set(p, (q = r.lonLat as [number, number])); } return q; };
  const areas = (o.elements ?? []).filter((e: any) => e.type === 'area'); if (areas.length) { o.countries = [...(o.countries ? (Array.isArray(o.countries) ? o.countries : [o.countries]) : []), ...areas.map(({ type, ...x }: any) => ({ fill: 'glow', ...x }))]; }
  if (o.elements) { const els = o.elements.filter((e: any) => e.type !== 'area').flatMap((e: any, i: number) => repeated(e, find, (s.seed ?? 1) + i * 7)); if (els.length || !areas.length) o.elements = els; else delete o.elements; }
  if (o.pins) o.pins = o.pins.flatMap((p: any, i: number) => repeated(p, find, (s.seed ?? 1) + 90 + i * 7)); return o;
}
/** highlights may be written like countries: a name, { name, fill }, { group } or { file } */
const friendly = (h: any) => typeof h === 'string' || (h && (h.place === undefined || h.fill !== undefined));
/** puts `countries` among the highlights (the same country counts once) and shows them all when no camera is given */
function withCountries(given: any): any {
  const { countries, morphFrom, curve, ...s } = plainThings(given), shapes = { ...(s.shapes ?? {}) };
  if (Array.isArray(s.highlights) && s.highlights.some(friendly)) { s.highlights = s.highlights.map((h: any) => (friendly(h) ? countryFills([{ fill: 'glow', ...(typeof h === 'string' ? { name: h } : h) }], shapes)[0] : h)); if (Object.keys(shapes).length) s.shapes = shapes; }
  if (curve !== undefined && s.camera) { const ease = curveRef(curve); s.camera = s.camera.map((k: any, i: number) => (!i || k.through || k.ease === 'linear' ? k : { ...k, ease })); }
  if (s.pins) s.pins = s.pins.map((p: any) => ({ ...p })); if (s.change && !s.change.word) turnPins(s);
  if (morphFrom && s.highlights?.[0] && !countries) s.highlights = [{ ...s.highlights[0], morphFrom, t: Math.min(s.highlights[0].t ?? 0, 0.3) }, ...s.highlights.slice(1)]; if (!countries) return nearGround(clean(s)); const add: any[] = countryFills(countries, shapes).map((c, i) => ({ ...c, ...(c.t === undefined ? { onName: true } : {}), t: c.t ?? (s.highlights?.find((h: any) => h.place === c.place)?.t ?? 0.6 + i * 0.6) }));
  if (morphFrom && add[0]) { add[0].morphFrom ??= morphFrom; add[0].t = Math.min(add[0].t, 0.3); delete add[0].onName; } if (Object.keys(shapes).length) s.shapes = shapes; const highlights = [...(s.highlights ?? []).filter((h: any) => !add.some((c) => c.place === h.place)), ...add]; return nearGround(clean({ ...s, highlights, camera: s.camera ?? [{ t: 0, fit: add.map((c) => c.place) }] }));
}
/** `change` of the scene goes to every pin without its own, one after the other; a word becomes its second */
function turnPins(spec: any, when: (n: unknown, from?: number) => number | undefined = () => undefined): void {
  const all = spec.change; delete spec.change; let n = 0;
  for (const p of spec.pins ?? []) {
    const own = p.change, c = own ?? all; if (!c) continue; let t = c.t; if (c.word) { t = when(c.word); if (t === undefined) throw new Error(`change: the word "${c.word}" is not spoken in this scene. Write it into "say", or give the second as "t".`); }
    const { word, ...rest } = c; p.change = { ...rest, t: +((t ?? 0) + (own ? 0 : 0.09 * n++)).toFixed(3) };
  }
}
const badChange = (c: any): string => (typeof c !== 'object' || !c ? 'change is an object such as {"word":"ice","color":"blue"}' : Object.keys(c).find((k) => !['word', 't', 'color', 'label', 'sub'].includes(k)) ? `change does not know ${Object.keys(c).find((k) => !['word', 't', 'color', 'label', 'sub'].includes(k))}. It takes: word, t, color, label, sub` : c.word === undefined && c.t === undefined ? 'change needs "word" (a spoken word) or "t" (a second)' : c.color === undefined && c.label === undefined && c.sub === undefined ? 'change needs a color, label or sub to turn into' : '');
const clean = (x: any) => Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined));

/**
 * Puts every name on the map in the moment it is spoken. `words` are the spoken words of the scene with their second in it.
 */
export function syncLabels(spec: any, words: { text: string; start: number }[]): void {
  const cut = spec?.objects?.find((o: any) => o.kind === 'cut'); if (spec?.scene !== 'map' && !cut) return; const norm = (x: string) => x.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, ''), w = words.map((x) => norm(x.text));
  const when = (name: unknown, from = 0) => { if (typeof name !== 'string') return undefined; const n = name.split(/\s+/).map(norm).filter(Boolean); if (!n.length) return undefined; const hits = w.flatMap((_, i) => (n.every((y, j) => w[i + j] === y || (j === n.length - 1 && w[i + j]?.replace(/s$/, '') === y)) ? [words[i].start] : [])); return hits.find((x) => x >= from - 0.3) ?? hits.at(-1); };
  if (cut) { for (const p of Object.values(cut.parts ?? {}) as any[]) { if (p.auto) p.t = +(when(p.label) ?? p.t).toFixed(2); delete p.auto; } if (cut._revealAuto) { cut.reveal = cut.parts?.ice?.t ?? cut.reveal; delete cut._revealAuto; } return; }
  for (const h of spec.highlights ?? []) h.said ??= when(typeof h.label === 'string' ? h.label : h.place) ?? when(h.place);
  for (const h of spec.highlights ?? []) { if (h.onName && h.said !== undefined) h.t = +Math.max(0.2, h.said - 0.25).toFixed(3); delete h.onName; }   // a flag comes in with its name
  for (const p of spec.pins ?? []) p.said ??= when(typeof p.label === 'string' ? p.label : p.at) ?? when(p.at);
  turnPins(spec, when);
  // anything on the map can come on a spoken word, and a sticker answers to one
  for (const e of spec.elements ?? []) { const at = (w: string, what: string) => { const x = when(w); if (x === undefined) throw new Error(`element "${e.type}": the word "${w}" (${what}) is not spoken in this scene. Write it into "say", or give a second.`); return +Math.max(0, x - 0.08).toFixed(3); }; if (e.word) { e.t = at(e.word, 'word'); delete e.word; } for (const k of ['until', 'react', 'ban']) if (typeof e[k] === 'string') e[k] = at(e[k], k); if (e.type === 'character' || e.type === 'object' || e.type === 'person') for (const a of e.acts ?? []) if (a.word) { a.t = at(a.word, 'act'); delete a.word; } }
  for (const x of [...(spec.highlights ?? []), ...(spec.pins ?? [])]) { if (x.said === undefined) delete x.said; else x.said = +x.said.toFixed(3); }
}
/** detailed borders and rivers, needed before a flight can follow a line */
export const loadLines = async (orders: any[], read?: (rel: string) => Promise<unknown>) => { if (read) readMapsWith(read); if (orders.some((o) => (o?.use === 'map.move' && o.along) || o?.use === 'map.flight' && (o.keys ?? []).some((k: any) => k?.follow === 'line'))) await Promise.all([loadHd(), loadWater()]);
  for (const n of orders.flatMap((o) => (o?.use === 'map.flight' ? (o.keys ?? []).flatMap((k: any) => k?.fit ?? []) : []))) { let p; try { p = resolvePlace(n, 'area'); } catch { continue; } if (p.kind === 'state') await loadStates(p.a2!); if (p.realm) await loadRealmOf(p.realm); } };
/** Blender scenes, and the transition that goes through the middle of the picture into them */
export const isSolid = (use: any): boolean => isCut(use) || isShot(use);
const isDive = (t: any) => (typeof t === 'string' ? t : t?.type) === 'dive';
/** scenes the camera can fly through without a cut */
const flies = (s: any) => !!s && ((s.scene === 'map' && s.view !== 'world') || (!!s.basemap?.source && !s.scene));
/**
 * Two map scenes in a row are one flight: the second starts where the camera of the first stopped. Give `transition` (or
 * `"transition": "none"` for a hard cut) to the second one to stop that. Returns true for every scene that was joined to the one before.
 */
export function chainMaps(list: { spec?: any; /** spec of a Blender scene */ shot?: any; dur: number; /** its order, when it was made from one */ order?: any; transition?: unknown }[]): boolean[] {
  // the way back to the first picture: same place, same style as the first map of the video
  // a shape that turns out of the shape of the scene before
  list.forEach((s, i) => { for (const h of s.spec?.scene === 'map' ? s.spec.highlights ?? [] : []) if (h.morphFrom === 'previous') { const b = list.slice(0, i).reverse().find((x) => x.spec?.scene === 'map' && x.spec.highlights?.length)?.spec, last = b?.highlights.at(-1)?.place; if (!last || last === h.place) delete h.morphFrom; else { h.morphFrom = last; if (b.shapes?.[last]) s.spec.shapes = { ...s.spec.shapes, [last]: b.shapes[last] }; } } });
  const top = list.find((s) => s.spec?.scene === 'map'); for (const s of list) if (['map.loop', 'end.loop'].includes(s.order?.use) && top && top !== s) { const f = top.spec, k = { ...(f.camera?.[0] ?? { fit: 'world' }) }; Object.assign(s.spec, clean({ look: f.look, style: f.style, view: f.view === 'globe' ? 'dive' : f.view, title: f.title, subtitle: f.subtitle }), { camera: [{ ...k, t: Math.max(0.6, s.dur - 0.25), ease: s.order.natural ? 'kick' /* starts at once: the camera before it is still moving */ : 'inOut' }], motion: 'still' }); }
  return list.map((s, i) => {
    // out of a 3D scene or a cut-away: the map goes on where the camera went in (or, after shot.ground, where it stopped)
    const p3 = list[i - 1], m = list[i - 2]; if (p3 && flies(s.spec) && isSolid(p3.order?.use) && (s.transition === undefined || isDive(s.transition)) && (isDive(s.transition) || s.order?.use === 'map.flight' || m?.order?.use === 'map.flight')) {
      const g = p3.order.use === 'shot.ground' ? p3.shot?.camera?.at(-1)?.map : null; if (g) { const { groundZ, ...c } = g; s.spec.from = c; } else if (m && flies(m.spec)) { const { after, ...before } = m.spec; s.spec.after = { spec: after ? { ...before, after: { spec: null, dur: 0 } } : before, dur: m.dur }; }
      if (s.spec.view === 'globe') s.spec.view = 'dive'; return false;
    }
    const p = list[i - 1], end = p?.spec?.camera?.at?.(-1); if (end && Array.isArray(end.at) && Math.abs(end.at[1]) > 78 && end.zoom > 7) return false;   // from the ground near a pole there is no way out on the flat map: it would tear
    if (!p || !flies(p.spec) || !flies(s.spec) || (s.transition !== undefined && s.transition !== 'fly')) return false;
    // a named move on another continent: no flight could get there in time without racing, so it is a cut
    if (s.spec.move && s.transition !== 'fly' && end && Array.isArray(end.at)) { const k = s.spec.camera[0], px = (kmBetween(end.at, k.at) / 40075) * 256 * 2 ** Math.min(end.zoom ?? 3, k.zoom ?? 3); if ((2 * Math.log2(Math.max(1, px / 800))) / 4.2 > s.dur * 0.38) return false; }
    if (s.spec.view === 'globe' && p.spec.view !== 'globe' && s.order && !s.order.view && s.order.use !== 'map.globe' && s.order.use !== 'map.bearing') s.spec.view = 'flat';
    const { after, ...before } = p.spec; s.spec.after = { spec: after ? { ...before, after: { spec: null, dur: 0 } } : before, dur: p.dur }; return true;
  });
}

// ---------------------------------------------------------------- recipes: whole videos
export interface Recipe { what: string; needs: string[]; may: string[]; look: string; example: Record<string, unknown>; build(d: any): (RecipeScene | null)[] }
/** the subscribe scene, only when it was asked for */
const outro = (d: any): RecipeScene | null => (d.outro || d.outroText || d.handle ? { use: 'text.outro', say: d.outro ?? 'Follow for more.', text: d.outroText ?? 'Follow for *more*', handle: d.handle } : null);
const S = ['outro', 'outroText', 'handle'];
export const RECIPES: Record<string, Recipe> = {
  ...STORY_RECIPES,
  ...TEMPLATES,
  top5: { what: 'Top list, counts down to number 1 (any length). Each item: say, plus place, image or value for its picture. List the best first', look: 'midnight', needs: ['title', 'intro', 'items'], may: ['unit', 'prefix', 'recap', 'kicker', ...S],
    example: { title: 'Longest *rivers* on Earth', intro: 'These are the longest rivers on Earth.', unit: 'km', items: [{ name: 'Nile', place: 'Egypt', value: 6650, say: 'Number one, the Nile.' }, { name: 'Amazon', place: 'Brazil', value: 6400, say: 'Number two, the Amazon.' }] },
    build: (d) => { const it = d.items as any[], n = it.length, vals = it.every((x) => typeof x.value === 'number'); return [{ use: 'text.title', say: d.intro, kicker: d.kicker ?? `Top ${n}`, text: d.title }, ...it.map((x, i): RecipeScene => { const num = i + 1, overlay = [{ type: 'number', value: num, text: x.name }], say = x.say; if (x.use) { const { name, ...o } = x; return { overlay, ...o }; } if (x.image) return { use: 'text.picture', say, image: x.image, overlay }; if (x.place) return { use: 'map.country', say, place: x.place, from: 'world', title: undefined, value: x.note ?? (typeof x.value === 'number' ? fmt(x.value, d) : undefined), overlay }; if (typeof x.value === 'number') return { use: 'chart.counter', say, title: `#${num}  ${x.name}`, value: x.value, unit: d.unit, prefix: d.prefix, note: x.note }; return { use: 'text.chapter', say, number: num, text: x.name, subtitle: x.note }; }).reverse(), ...(vals && n > 1 ? [{ use: 'chart.ranking', say: d.recap ?? 'Here is the full list.', title: d.title.replace(/\*/g, ''), unit: d.unit, prefix: d.prefix, items: it.map((x) => ({ label: x.name, value: x.value })) }] : []), outro(d)]; } },
  history: { what: 'History story. Each event: year, text, say, plus place, from+to (journey), or image', look: 'vintage', needs: ['title', 'intro', 'events'], may: ['kicker', 'subtitle', 'recap', 'image', ...S],
    example: { title: 'The *Titanic*', intro: 'She was called unsinkable.', events: [{ year: '1912', text: 'Sets sail', from: 'Southampton', to: 'New York', vehicle: 'ship', say: 'In April 1912 she left for New York.' }] },
    build: (d) => { const ev = d.events as any[]; return [{ use: 'text.title', say: d.intro, kicker: d.kicker ?? 'History', text: d.title, subtitle: d.subtitle, image: d.image }, ...ev.map((e, i): RecipeScene => { const say = e.say, title = `${e.year}: ${e.text}`; if (e.use) { const { year, text, ...o } = e; return { title, ...o }; } if (e.from && e.to) return { use: 'map.route', say, from: e.from, to: e.to, via: e.via, vehicle: e.vehicle ?? 'ship', canals: Number(String(e.year).match(/\d{3,4}/)?.[0] ?? 2000) >= 1869, title }; if (e.place) return { use: 'map.place', say, place: e.place, title, sub: e.sub }; if (e.image) return { use: 'text.picture', say, image: e.image, caption: title, mark: String(e.year) }; return { use: 'text.chapter', say, number: i + 1, text: e.text, subtitle: String(e.year) }; }), ...(ev.length > 1 && ev.length < 8 ? [{ use: 'text.timeline', say: d.recap ?? 'And that is how it all happened.', title: d.title.replace(/\*/g, ''), events: ev.map((e) => ({ at: String(e.year), text: e.text })) }] : []), outro(d)]; } },
  country: { what: 'Facts about a country: globe zoom, numbers, capital, states, neighbours, extra facts (any scene order with say)', look: 'earth', needs: ['country', 'intro'], may: ['stats', 'capital', 'neighbours', 'states', 'facts', 'value', ...S],
    example: { country: 'Japan', intro: 'Japan is made of thousands of islands.', stats: { say: 'It is home to 124 million people.', items: [{ label: 'People', value: 124000000 }, { label: 'Prefectures', value: 47 }] }, capital: { city: 'Tokyo', say: 'Its capital is Tokyo.' }, facts: [{ use: 'chart.counter', value: 100, label: 'active volcanoes, about', say: 'It has about 100 active volcanoes.' }] },
    build: (d) => [{ use: 'map.country', say: d.intro, place: d.country, value: d.value }, ...(d.stats ? [{ use: 'chart.stats', say: d.stats.say, title: `${d.country} in numbers`, items: d.stats.items, source: d.stats.source }] : []), ...(d.capital ? [{ use: 'map.place', say: d.capital.say, from: d.country, place: d.capital.city, sub: d.capital.sub ?? 'Capital' }] : []), ...(d.states ? [{ use: 'map.states', say: d.states.say, country: d.country, places: d.states.places, title: d.states.title }] : []), ...(d.neighbours ? [{ use: 'map', say: d.neighbours.say, camera: [{ t: 0, fit: [d.country, ...d.neighbours.places] }], title: d.neighbours.title ?? 'Neighbours', highlights: [{ place: d.country, t: 0.2 }, ...d.neighbours.places.map((p: string, i: number) => ({ place: p, t: 0.9 + i * 0.35, look: 'fill', color: '#35d0ba' }))] }] : []), ...((d.facts ?? []) as RecipeScene[]), outro(d)] },
  compare: { what: 'A against B in rounds; each round has label, a, b (numbers) and say', look: 'midnight', needs: ['a', 'b', 'intro', 'rounds'], may: ['title', 'verdict', 'flags', ...S],
    example: { a: 'India', b: 'China', intro: 'India against China. Who is bigger?', rounds: [{ label: 'People', a: 1451, b: 1419, unit: 'M', say: 'India has more people.' }], verdict: 'So, who wins for you?' },
    build: (d) => { const fl = d.flags !== false, side = (n: string) => ({ title: n, ...(fl ? { flag: n } : {}) }), low = (r: any) => (r.lowerWins ? -1 : 1); return [{ use: 'text.compare', say: d.intro, title: d.title, left: side(d.a), right: side(d.b), points: undefined } as any, ...(d.rounds as any[]).map((r): RecipeScene => (r.use ? r : { use: 'chart.columns', say: r.say, title: r.label, unit: r.unit, prefix: r.prefix, source: r.source, highlight: r.a === r.b ? undefined : (r.a - r.b) * low(r) > 0 ? d.a : d.b, items: [{ label: d.a, value: r.a, ...(fl ? { flag: d.a } : {}) }, { label: d.b, value: r.b, ...(fl ? { flag: d.b } : {}) }] })), { use: 'text.compare', say: d.verdict ?? 'So, who wins for you?', left: side(d.a), right: side(d.b), rows: (d.rounds as any[]).filter((r) => !r.use).slice(0, 5).map((r) => ({ label: r.label, left: fmt(r.a, r), right: fmt(r.b, r), ...(r.a === r.b ? {} : { winner: (r.a - r.b) * low(r) > 0 ? 'left' : 'right' }) })) }, outro(d)]; } },
  news: { what: 'News explained: headline, where, key points, number, quote', look: 'news', needs: ['headline', 'say'], may: ['outlet', 'date', 'mark', 'body', 'place', 'points', 'number', 'quote', 'more', 'source', ...S],
    example: { headline: 'New bridge opens', say: 'A new bridge has opened.', place: { at: 'Istanbul', say: 'It stands in Istanbul.' }, points: { title: 'What changes', items: ['Shorter trips', 'Less traffic'], say: 'Trips get shorter and traffic drops.' } },
    build: (d) => [{ use: 'text.headline', say: d.say, text: d.headline, outlet: d.outlet, date: d.date, mark: d.mark, body: d.body, overlay: d.source ? [{ type: 'source', text: d.source }] : undefined }, ...(d.place ? [{ use: 'map.place', say: d.place.say, place: d.place.at, sub: d.place.sub }] : []), ...(d.points ? [{ use: 'text.list', ...d.points }] : []), ...(d.number ? [{ use: 'chart.counter', ...d.number }] : []), ...(d.quote ? [{ use: 'text.quote', ...d.quote }] : []), ...((d.more ?? []) as RecipeScene[]), outro(d)] },
  data: { what: 'Story of one chart: title, the chart, what it means', look: 'midnight', needs: ['title', 'intro', 'chart'], may: ['kicker', 'takeaway', 'more', ...S],
    example: { title: 'How *fast* we grew', intro: 'In 70 years the world tripled.', chart: { use: 'chart.line', say: 'From 2.5 to almost 8 billion people.', unit: 'B', labels: ['1950', '2020'], series: [{ name: 'World', values: [2.5, 7.8] }] }, takeaway: { text: 'Three times more people', say: 'That is three times more people.' } },
    build: (d) => [{ use: 'text.title', say: d.intro, kicker: d.kicker ?? 'In numbers', text: d.title }, d.chart, ...((d.more ?? []) as RecipeScene[]), ...(d.takeaway ? [{ use: 'text.chapter', ...d.takeaway }] : []), outro(d)] },
  quiz: { what: 'Quiz: questions with options, the answer is revealed', look: 'neon', needs: ['title', 'intro', 'questions'], may: ['kicker', ...S],
    example: { title: 'Can you get *all* right?', intro: 'Only one in ten people gets all of these right.', questions: [{ text: 'Largest ocean?', options: ['Atlantic', 'Pacific'], answer: 1, say: 'Which ocean is the largest? It is the Pacific.' }] },
    build: (d) => [{ use: 'text.title', say: d.intro, kicker: d.kicker ?? 'Quiz', text: d.title }, ...(d.questions as any[]).map((q, i): RecipeScene => ({ use: 'text.question', duration: 7, ...q, overlay: [{ type: 'progress' }] })), outro(d)] },
};
const fmt = (v: number, o: { unit?: string; prefix?: string }) => `${o.prefix ?? ''}${v.toLocaleString('en-US', { maximumFractionDigits: 2 })}${o.unit ? (/^[a-z]{2,}/i.test(o.unit) ? ' ' : '') + o.unit : ''}`;

/** recipe + data -> checked scenes with the narration in `say` */
/** two moods: the story, then the turn (the reveal, or a scene past the middle), where the second track's drop falls */
const RECIPE_MOOD: Record<string, [string, string]> = { border: ['mysterious', 'epic'], island: ['calm', 'epic'], formed: ['medieval', 'epic'], war: ['tense', 'march'], vanished: ['tense', 'dramatic'], wonder: ['modern', 'epic'], disaster: ['tense', 'action'], history: ['dramatic', 'epic'], country: ['happy', 'epic'], top5: ['modern', 'action'], compare: ['modern', 'epic'], news: ['tense', 'dramatic'], data: ['modern', 'modern'], quiz: ['playful', 'happy'], reasons: ['playful', 'epic'], journey: ['calm', 'epic'], conquest: ['medieval', 'march'], whycountry: ['mysterious', 'epic'] };
function recipeMusic(name: string, scenes: RecipeScene[], data?: any) { const m = name === 'feeling' ? FEELINGS[data?.feeling]?.music : RECIPE_MOOD[name], r = scenes.findIndex((s) => Array.isArray(s.sfx)), at = (r > 0 ? r : Math.floor(scenes.length * 0.6)) + 1; if (!m) return []; return scenes.length < 4 || at < 3 ? [{ mood: m[0], auto: true as const }] : [{ mood: m[0], auto: true as const }, { mood: m[1], auto: true as const, at, drop: at }]; }
export { choiceMarks } from './templates';
export const isTemplate = (name: unknown): boolean => typeof name === 'string' && name in TEMPLATES;
export function buildRecipe(name: string, data: any): { look: string; title: string; scenes: RecipeScene[]; /** advice, not errors */ notes: string[]; /** moods from the library, left out when there is no music in it */ music: { mood: string; auto: true; at?: number; drop?: number }[]; story: Record<string, unknown> } {
  const r = RECIPES[name]; if (!r) throw new Error(`Unknown recipe "${name}". Use one of: ${Object.keys(RECIPES).join(', ')}.`); const gone = r.needs.filter((k) => data?.[k] === undefined); if (gone.length) throw new Error(`Recipe ${name} needs ${gone.join(' and ')}. Example: ${JSON.stringify(r.example)}`);
  const odd = Object.keys(data).filter((k) => ![...r.needs, ...r.may, 'look'].includes(k)); if (odd.length) throw new Error(`Recipe ${name} does not know ${odd.join(', ')}. It takes: ${[...r.needs, ...r.may].join(', ')}.`);
  const scenes = r.build(data).filter((s): s is RecipeScene => !!s).map((s) => clean(s) as RecipeScene); if (name in TEMPLATES) for (const s of scenes) if (/^(map|end\.loop)/.test(s.use)) s.natural ??= data.natural ?? true; checkScenes(scenes, true);
  // two maps are one flight (see chainMaps), a map and a text melt into each other; two text scenes cut, because their words would show through each other
  const map = (s: Order) => /^(map|hook|end)/.test(s.use); scenes.forEach((s, i) => { if (i) if (!(map(s) && map(scenes[i - 1]))) s.transition ??= map(s) || map(scenes[i - 1]) ? 'dissolve' : 'none'; }); return { look: data.look ?? r.look, title: String(data.title ?? data.headline ?? (data.country ? `${data.country} facts` : data.place ?? `${data.a} vs ${data.b}`)).replace(/\*/g, ''), scenes, music: recipeMusic(name, scenes, data), /** fields of the story that this recipe switches on */ story: name === 'feeling' ? { hush: true } : {}, notes: name in TEMPLATES ? structureNotes(scenes) : name in STORY_RECIPES ? questionGaps(scenes) : [] };
}
/** throws one message that lists every problem, so all of them can be fixed in one go */
export function checkScenes(scenes: Order[], needSay = false): void { const bad = scenes.flatMap((s, i) => { const e = checkOrder(s) || (needSay && !s.say ? `${s.use} has no "say" (the words spoken over it).` : ''); return e ? [`Scene ${i + 1}: ${e}`] : []; }); if (bad.length) throw new Error(bad.join('\n')); }

/** sounds of the things on a map: kinds of scripts/lib/sounds.mjs */
const ELEMENT_SOUND: Record<string, string> = { sun: 'move:l', photos: 'paper', flows: 'move:m', block: 'thud', towers: 'riser', drain: 'bed:sea', banner: 'flag', scroll: 'paper', realm: 'move:m', name: 'key', cutout: 'pop', smoke: 'whoosh', year: 'stamp', ruler: 'ruler', flag: 'flag', flags: 'flag', badge: 'pop', arrow: 'arrow', hatch: 'draw', zone: 'move:m', ring: 'thud', card: 'paper', years: 'paper', line: 'draw', shape: 'move:m', spread: 'move:m', people: 'steps', circle: 'ring', point: 'arrow', tiny: 'pop', drop: 'thud', stamp: 'stamp' };
export interface SceneSound { t: number; kind: string; gain?: number; dur?: number; /** when a big camera move arrives */ land?: number }
export function sceneSounds(spec: any, dur: number): SceneSound[] {
  if (spec.engine === 'film') return filmSounds(spec, dur);
  const out: SceneSound[] = [], at = (t: number, kind: string, gain?: number, len?: number) => { if (t < dur - 0.1) out.push({ t: Math.max(0, t), kind, ...(gain ? { gain } : {}), ...(len ? { dur: len } : {}) }); }, s = String(spec.scene), n = (spec.items ?? spec.events ?? spec.rows ?? []).length, t0 = spec.t ?? 0.4, gap = spec.step ?? Math.max(0.35, Math.min(1.8, (dur * 0.62) / Math.max(1, n)));
  const ride = (name: unknown, t: number, len: number) => { at(t, `vehicle:${name}`, undefined, Math.max(1.5, len)); if (/ship|boat|ferry|sail|tanker/.test(String(name))) at(t, 'bed:sea', undefined, Math.min(len + 0.5, dur - t)); };
  if (s === 'map') {
    (spec.camera ?? []).forEach((k: any, i: number) => { if (!i) return; const p = spec.camera[i - 1], z = Math.abs((k.zoom ?? 0) - (p.zoom ?? 0)), size = k.fit === p.fit && z < 1 ? 's' : typeof k.zoom === 'number' && typeof p.zoom === 'number' ? (z > 3 ? 'l' : z > 1 ? 'm' : 's') : 'l'; const from = out.length; at(k.t - (k.dur ?? Math.min(2, k.t)) * 0.95, `move:${size}`, 0.8); if (size === 'l' && out.length > from) out[from].land = k.t; });
    for (const h of (spec.highlights ?? []).slice(0, 8)) at(h.t ?? 0, h.morphFrom ? 'move:m' : h.enter === 'trace2' ? 'draw' : h.look === 'flag' ? 'flag' : spec.highlights.length > 3 ? 'pop' : 'ding');
    const pins = spec.pins ?? []; for (const p of pins) if (!((p.copy ?? 0) > 6)) at(p.t ?? 0, 'pin'); if (pins.some((p: any) => p.change?.t !== undefined)) { const ts = pins.flatMap((p: any) => (p.change?.t === undefined ? [] : [p.change.t])).sort((a: number, b: number) => a - b); ts.forEach((x: number, i: number) => (!i || x - ts[i - 1] > 0.05) && at(x, 'pop', 0.9)); if (ts.at(-1) - ts[0] < 1) at(ts.at(-1), 'ding'); } for (const [i, l] of (Array.isArray(spec.labels) ? spec.labels : []).entries()) if (typeof l === 'object' && l.t !== undefined) at(l.t, 'key'); else if (i < 6) at(0.3 + i * 0.2, 'key', 0.8);
    for (const r of spec.routes ?? []) { const t = r.t ?? 0; if (r.vehicle && r.vehicle !== 'none') ride(r.vehicle, t, Math.min(r.dur ?? dur - t, (r.until ?? Infinity) - t)); else at(t, 'move:m', 0.7); }
    for (const h of (spec.highlights ?? []).slice(0, 8)) if (h.sweep) at(typeof h.sweep === 'number' ? h.sweep : (h.t ?? 0) + (h.dur ?? (h.enter === 'trace2' ? 2 : 0.6)) + 0.35, 'move:s', 0.5);
    if (spec.ride && !spec.ride.vehicle) at(spec.ride.t ?? 0, 'draw');
    if (spec.ride?.vehicle) ride(spec.ride.vehicle, spec.ride.t ?? 0, dur); if (spec.values) at(spec.values.t ?? 0.3, 'riser', 0.35);
    for (const e of spec.elements ?? []) { const t = e.t ?? 0.4; if (e.copy > 6 || (e.copy && ['name', 'line'].includes(e.type))) continue;
      if (e.type === 'count') { for (let i = 0; i < 10; i++) at(t + (e.dur ?? 1.6) * (i / 10) ** 1.6, 'tick'); at(t + (e.dur ?? 1.6), 'ding'); }
      else if (e.type === 'countdown') { const m = e.from ?? 3, each = (e.dur ?? m) / m; for (let i = 0; i < m; i++) at(t + i * each, 'clock'); at(t + m * each, 'hit'); }
      else if (e.type === 'drop') { at(t, 'move:s', 0.7); at(t + 0.42, 'thud'); }
      else if (e.type === 'object') { at(t, 'move:s', 0.7); at(t + 0.35, 'thud', 0.6); if (/ship|boat|ferry|sail|tanker/.test(String(e.vehicle))) at(t, 'bed:sea', undefined, Math.min(3, dur - t)); }
      else if (e.type === 'character') { at(t, 'pop'); for (const a of actsOf(e)) { const k = { push: 'thud', pull: 'draw', hide: 'move:s', shock: 'pop', angry: 'thud', laugh: 'pop' }[a.do as string]; if (k && a.t > t + 0.2) at(a.t + 0.15, k, 0.7); } }
      else if (e.type === 'flood') { at(t, 'bed:sea', undefined, Math.min((e.dur ?? 3.5) + 0.8, dur - t)); at(t, 'move:l', 0.7); }
      else if (e.type === 'drain') { at(t, 'bed:sea', undefined, Math.min((e.dur ?? 3.5) + 0.8, dur - t)); at(t, 'move:l', 0.7); }
      else if (e.type === 'sticker') { if (!e.hidden) at(t + 0.15, e.image ? 'pop' : stickerSound(e.name), 0.8); if (typeof e.ban === 'number') at(e.ban, 'wrong'); if (typeof e.react === 'number') at(e.react + (e.do === 'fall' ? 0.45 : 0), e.do === 'fall' ? 'thud' : 'move:s', 0.6); }
      else if (e.type === 'person') { if (e.from && e.to) at(t, 'steps', undefined, e.dur ?? Math.max(1, Math.min(...(e.acts ?? []).map((a: any) => Number(a.t ?? dur)), dur - 1) - t)); else if (e.action !== 'fall' && !e.first) at(t, 'pop', 0.7); for (const a of [...(e.action === 'fall' ? [{ t, do: 'fall' }] : []), ...(e.acts ?? [])]) if (a.do === 'fall' && a.t !== undefined) { at(a.t, 'move:s', 0.7); at(a.t + FALL - 0.05, 'thud'); } }
      else if (ELEMENT_SOUND[e.type]) at(t, ELEMENT_SOUND[e.type], 0.85, e.type === 'people' || e.type === 'spread' ? 2.5 : undefined); }
  }
  else if (s === 'overlay') for (const o of spec.items) { const t = o.t ?? 0; if (o.type === 'subscribe') { at(t, 'pop'); at(t + 1.15, 'type', 1.8); at(t + 1.2, 'ding'); } else if (o.type === 'sticker') { at(t + 0.15, o.image ? 'pop' : stickerSound(o.name), 0.8); if (typeof o.ban === 'number') at(o.ban, 'wrong'); } else if (o.type === 'stamp') at(t + 0.12, 'stamp'); else if (o.type === 'number') at(t, 'number'); else if (o.type === 'bet') { at(t + 0.12, 'pop', 0.8); at(t + 0.25, 'pop', 0.8); if (o.right) at(t + 0.75, 'ding'); } else if (o.type === 'breaking') at(t, 'move:m'); else if (['name', 'location', 'handle'].includes(o.type)) at(t, 'key'); }
  else if (s === 'cutout') for (const [i, a] of spec.acts.entries()) { if (walks(a.do)) at(a.t, 'steps', undefined, (spec.acts[i + 1]?.t ?? dur) - a.t); else if (a.do === 'fall') { at(a.t, 'move:s', 0.7); at(a.t + FALL - 0.05, 'thud'); } }
  else if (s === 'chart.counter' || s === 'chart.stats') { const d = s === 'chart.stats' ? 1.3 : spec.dur ?? 2; for (let i = 0; i < 12; i++) at(0.3 + d * (i / 12) ** 1.6, 'tick'); at(0.3 + d, 'ding'); }
  else if (s === 'chart.bars' || s === 'chart.columns') for (let i = 0; i < n; i++) at((spec.t ?? 0.45) + i * 0.13, 'pop', 0.7);
  else if (s === 'chart.ranking') { for (let i = 0; i < n; i++) at((spec.t ?? 0.45) + i * 0.32, 'pop', 0.8); at((spec.t ?? 0.45) + n * 0.32, 'ding'); }
  else if (s === 'chart.line' || s === 'chart.race') at(0.4, 'move:l', 0.6); else if (s === 'chart.donut' || s === 'chart.progress') { at(0.4, 'move:m', 0.7); at(1.9, 'ding', 0.8); }
  else if (s === 'chart.people') for (let i = 0; i < Math.min(12, spec.of ?? 10); i++) at(0.45 + i * (1.4 / (spec.of ?? 10)), 'pop', 0.6);
  else if (s === 'text.list' || s === 'text.steps' || s === 'text.timeline') for (let i = 0; i < n; i++) at(t0 + i * gap, 'pop'); else if (s === 'text.compare') { at(t0, 'move:m'); at(t0 + 0.4, 'thud'); for (let i = 0; i < (spec.rows?.length ?? 0); i++) at(t0 + 0.7 + i * gap, 'pop', 0.8); }
  else if (s === 'text.headline') { at(0.05, 'thud'); if (spec.mark) at(0.95, 'move:s'); } else if (s === 'text.question') { at(0.1, 'pop'); if (spec.answer !== undefined) at(spec.reveal ?? dur * 0.72, 'ding'); } else if (s === 'text.myth') { at(0.15, 'pop'); at((spec.flip ?? dur * 0.42) - 0.4, 'move:s'); at((spec.flip ?? dur * 0.42) + 0.1, 'ding'); }
  else if (s === 'text.title' || s === 'text.chapter') at(0.1, 'hit', 0.6); else if (s === 'text.quote') at(0.1, 'paper'); else if (s === 'text.outro') { at(0.6, 'pop'); at(1.75, 'type', 1.8); at(1.8, 'ding'); } else if (s.startsWith('text.')) at(0.1, 'pop', 0.8);
  return out;
}
