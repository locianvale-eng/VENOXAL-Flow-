/** What can be put on any map scene with "elements": [{"type": ...}]. Drawn by mapElements.ts; pure data. */
export interface ElementEntry { what: string; needs: string[]; may: string[]; example: Record<string, unknown> }
import { aliveProblem } from './alive';
import { floodProblem } from './earthWater';
import { sunProblem } from './sun';
import { ACTS, characterProblem } from './character';
import { splitYear } from './realms';
import { DO, stickerProblem } from './stickers';
import { repeatProblem } from './mapExtras';
const yearOf = (y: unknown) => (typeof y === 'number' ? y : splitYear(`x ${y}`)?.year ?? NaN);
const T = ['t', 'word', 'until', 'dur', 'color', 'size', 'alive', 'repeat'];
export const ELEMENTS: Record<string, ElementEntry> = {
  name: { what: 'big letters that belong to the map: lying on land or sea at a place, along a river, coast, border or points (curved), inside the shape of a country or realm ("inside"), or with stand:true as 3D letters with a shadow. Mountains, haze and light go over them; km = length on the ground, sink = 0 to 0.7 of the standing letters hidden in the mountains; lift: 1 = flat letters pulled up off the map; glow 0 to 1; sweep:true = a band of light', needs: [], may: ['at', 'inside', 'text', 'river', 'coast', 'border', 'points', 'side', 'reverse', 'stand', 'sink', 'angle', 'km', 'lift', 'glow', 'sweep'], example: { at: 'Arabian Sea' } },
  realm: { what: 'a realm of an old map with its borders of that year; from and to = it grows and shrinks through the years; stays:true = it is there from the first moment. The name stands inside (name: text, or false); year:true shows the running year', needs: ['place'], may: ['stays', 'from', 'to', 'name', 'year', 'scroll'], example: { place: 'Ottoman Empire', from: 1400, to: 1683, year: true } },
  sticker: { what: 'a small picture that lives: drops in, moves a little, answers a word, leaves. name = one of 211 (node scripts/scenes.mjs stickers), or image = your photo. badge: "circle" or "hexagon"; to (and via) = it travels there, trail:true = it draws its line (before = places it came through earlier); react = a spoken word or second, do = jump, shake, pulse, spin, grow, fall or ban; ban = the word on which it is crossed out in red; n = several', needs: ['at'], may: ['name', 'image', 'label', 'badge', 'react', 'do', 'ban', 'to', 'via', 'trail', 'before', 'offset', 'flip', 'n', 'set'], example: { name: 'crown', at: 'London', label: 'The king' } },
  banner: { what: 'a hanging banner with a portrait and a name; image = a photo, or sticker = one of the stickers (default king); side: left, right or center', needs: ['name'], may: ['image', 'sticker', 'sub', 'side', 'set'], example: { name: 'Mehmed II', sub: 'Sultan', sticker: 'crown' } },
  scroll: { what: 'a parchment that unrolls at the top with a year or a few words; from and to = the year runs', needs: [], may: ['text', 'from', 'to', 'set'], example: { from: 1444, to: 1453 } },
  year: { what: 'a big year at the top; from and to = it runs; scroll:true = on a parchment', needs: ['to'], may: ['from', 'scroll'], example: { from: 1900, to: 1947 } },
  years: { what: 'borders that change by year: each frame has year and places', needs: ['frames'], may: [], example: { frames: [{ year: 1914, places: ['Austria', 'Hungary'] }, { year: 1920, places: ['Austria'] }] } },
  count: { what: 'a number that counts up, on a place or at the bottom', needs: ['to'], may: ['from', 'at', 'unit', 'prefix', 'label', 'decimals'], example: { to: 1450, unit: 'M', label: 'people', at: 'India' } },
  ruler: { what: 'a measuring line; the real distance is worked out', needs: ['from', 'to'], may: ['unit', 'label'], example: { from: 'Mumbai', to: 'Dubai' } },
  flag: { what: 'a waving flag on a pole', needs: ['at'], may: ['country'], example: { at: 'India' } },
  flags: { what: 'many flags: one on each of "places", or n of "country" spread "over" a place', needs: [], may: ['places', 'over', 'country', 'n'], example: { places: ['France', 'Germany', 'Italy'] } },
  badge: { what: 'a round flag', needs: ['at'], may: ['country', 'label'], example: { at: 'Japan' } },
  arrow: { what: 'a curved war arrow', needs: ['from', 'to'], may: ['bend', 'label'], example: { from: 'Berlin', to: 'Warsaw' } },
  hatch: { what: 'a disputed area in moving stripes', needs: ['place'], may: ['places'], example: { place: 'Western Sahara' } },
  spread: { what: 'a colour that runs over places from one point', needs: ['places'], may: ['from'], example: { places: ['Italy', 'France', 'Spain'], from: 'Rome' } },
  line: { what: 'a glowing line: border [a, b], river, coast, points, or file (GPX, KML, GeoJSON)', needs: [], may: ['border', 'river', 'coast', 'points', 'reverse', 'file', 'glow'], example: { border: ['India', 'Nepal'] } },
  zone: { what: 'an area that grows from a point (or several) with a rough, living edge: sickness, war, ash, a language; km = how far; edge rough or soft; on: land or all', needs: ['from'], may: ['km', 'edge', 'on', 'seed'], example: { from: 'Goma', km: 180, edge: 'rough' } },
  area: { what: 'an area out of an own file (GeoJSON or KML); only = the properties it must have; then like an entry of "countries"', needs: ['file'], may: ['only', 'name', 'fill', 'enter', 'label', 'value', 'glow', 'sweep'], example: { file: 'examples/areas.geojson', only: { zone: '+5:30' }, fill: 'lines' } },
  ring: { what: 'the ring of a landing: opens fast on the ground and gets thin; n = how many', needs: ['at'], may: ['n', 'glow'], example: { at: 'Rome' } },
  card: { what: 'a photo card (or only text) with a white edge, tied to its place by a line; it grows out of the end of the line', needs: ['at'], may: ['image', 'text', 'sub', 'side', 'sweep'], example: { at: 'Cairo', text: 'Cairo', sub: 'founded in 969' } },
  people: { what: 'dots of people: value / per, or n', needs: ['place'], may: ['places', 'value', 'per', 'n'], example: { place: 'Egypt', n: 110 } },
  shape: { what: 'a country moved over another place, true size kept', needs: ['place', 'over'], may: ['label'], example: { place: 'Greenland', over: 'India' } },
  circle: { what: 'a hand-drawn circle around a place', needs: ['at'], may: [], example: { at: 'Malta' } },
  point: { what: 'a big bouncing arrow at a place', needs: ['at'], may: ['side', 'label'], example: { at: 'Singapore' } },
  cutout: { what: 'a photo or video without its background (cut out by itself) that stands on the map with a shadow, in the colours of the place; what: thing, person or green', needs: ['image', 'at'], may: ['label', 'what', 'flip', 'match', 'shadow', 'loop'], example: { image: 'rocket.jpg', at: 'Florida' } },
  smoke: { what: 'smoke that rises from a place (volcano, factory, fire); color for dark or coloured smoke', needs: ['at'], may: ['label'], example: { at: 'Mount Etna', color: '#4a4a4a' } },
  drop: { what: 'something falls onto the map with a thud: text, image or a flag (country)', needs: ['at'], may: ['text', 'image', 'country'], example: { at: 'Tunguska', text: 'BOOM' } },
  countdown: { what: '3, 2, 1 in the middle of the picture', needs: [], may: ['from'], example: { from: 3 } },
  object: { what: 'a 3D object standing on the map: a built-in vehicle or a model of the library; heading in degrees, spin = degrees per second', needs: ['at'], may: ['vehicle', 'model', 'heading', 'spin', 'label'], example: { at: 'Suez', vehicle: 'ship', heading: 20 } },
  drain: { what: 'the sea runs dry and shows the real sea floor (GEBCO heights): land bridges, trenches, shelves; to = metres the sea falls (120 = ice age; without it everything), dur = seconds, until = the water comes back. The heights are real, the draining is a simulation', needs: [], may: ['to'], example: { to: 200, dur: 3 } },
  flood: { what: `water on the real heights of a place, on tilted maps too: kind sea (default) rises by "rise" metres and stops at every ridge; river swells by "rise" in its valley (at = a point on it); dam breaks at "at" with "rise" metres of water behind it and runs down the valley for "hours" (default 3); tsunami spreads from "at" with its real speed, hours = 8. The word SIMULATION and the metres or hours always stand on the picture (label = other words). No dikes, tides or houses are in it`, needs: [], may: ['kind', 'rise', 'at', 'hours', 'label'], example: { kind: 'sea', rise: 70, dur: 4 } },
  sun: { what: 'the real light of a day and an hour: night line, long shadows of the mountains, city lights on the dark side. date = "2026-06-21" or "06-21", hour = sun time where the camera ends (utc: true = UTC), to = the hour it runs to, toDate = the day it runs to; clock = date and hour on the picture; lights: false = no city lights. Worked out from the position of the sun', needs: [], may: ['date', 'hour', 'to', 'toDate', 'utc', 'clock', 'lights'], example: { date: '06-21', hour: 15, to: 20 } },
  photos: { what: 'the same place in other years: satellite pictures of Landsat, 1984 to today, 30 m per dot, that change on the map while the camera flies; years = list, one may be {"year": 2005, "t": {"word": "five"}}; dur = seconds for all; label false = no year on screen. Each picture is the middle of the year and the years beside it, without clouds', needs: ['years'], may: ['label'], example: { years: [1986, 2000, 2023] } },
  character: { what: `a country as a soft body with eyes and thin arms: do = ${ACTS.join(', ')}; push and pull need "to" (the neighbour), look may have it; acts = several one after the other, each on a word: [{"do":"push","to":"France","word":"pushes"}]`, needs: ['place'], may: ['do', 'to', 'acts'], example: { place: 'Germany', do: 'push', to: 'France' } },
  tiny: { what: 'a place too small to see, enlarged in a glass', needs: ['place'], may: ['label', 'sub', 'flag'], example: { place: 'Monaco' } },
};
/** what is wrong with the elements of an order ('' = fine) */
export function checkElements(use: string, els: any): string {
  if (els === undefined) return ''; if (!Array.isArray(els)) return `${use}: "elements" is a list, such as [{"type":"flag","at":"India"}].`;
  for (const e of els) {
    const d = ELEMENTS[e?.type]; if (!d) return `${use}: unknown element "${e?.type}". Use one of: ${Object.keys(ELEMENTS).join(', ')}.`; const ex = JSON.stringify({ type: e.type, ...d.example });
    const gone = d.needs.filter((k) => e[k] === undefined && !(k === 'place' && e.places) && !(k === 'places' && e.place)); if (gone.length) return `${use}: element "${e.type}" needs ${gone.join(' and ')}. Example: ${ex}`;
    const odd = Object.keys(e).filter((k) => k !== 'type' && ![...T, ...d.needs, ...d.may].includes(k)); if (odd.length) return `${use}: element "${e.type}" does not know ${odd.join(', ')}. It takes: ${[...d.needs, ...d.may, ...T].join(', ')}.`;
    const bad = aliveProblem(e.alive, false); if (bad) return `${use}: element "${e.type}": ${bad}`;
    { const r = repeatProblem(e.repeat); if (r) return `${use}: element "${e.type}": ${r}`; if (typeof e.size === 'string' && !['screen', 'map'].includes(e.size)) return `${use}: element "${e.type}": size is a number, "screen" (stays as big as it is) or "map" (grows with the map).`; }
    if (e.type === 'zone' && ((e.edge && !['rough', 'soft'].includes(e.edge)) || (e.on && !['land', 'all'].includes(e.on)))) return `${use}: element "zone": edge is rough or soft, on is land or all.`;
    if (e.type === 'character') { const p = characterProblem(e); if (p) return `${use}: element "character": ${p}.`; }
    if (e.type === 'flood') { const p = floodProblem(e); if (p) return `${use}: element "flood": ${p}.`; } if (e.type === 'sun') { const p = sunProblem(e as never); if (p) return `${use}: element "sun": ${p}.`; }
    if (e.type === 'drain' && e.to !== undefined && !(Math.abs(e.to) >= 1 && Math.abs(e.to) <= 11000)) return `${use}: element "drain": to is how many metres the sea falls, 1 to 11000.`;
    if (e.type === 'photos') { const l = Array.isArray(e.years) ? e.years.map((y: any) => (typeof y === 'object' ? y?.year : y)) : [], now = new Date().getFullYear(); if (!l.length || l.some((y: unknown) => !Number.isInteger(y) || (y as number) < 1984 || (y as number) > now)) return `${use}: element "photos": years is a list of years from 1984 to ${now} (Landsat has no such pictures before). Example: ${ex}`; }
    if (e.type === 'card') { if (!e.image && !e.text) return `${use}: element "card" needs an image or a text. Example: ${ex}`; if (e.side && !['left', 'right', 'above', 'below'].includes(e.side)) return `${use}: element "card": side is left, right, above or below.`; }
    if (e.type === 'line' && !['border', 'river', 'coast', 'points', 'file'].some((k) => e[k])) return `${use}: element "line" needs border, river, coast, points or file. Example: ${ex}`;
    if (e.type === 'name') { const ways = ['at', 'inside', 'river', 'coast', 'border', 'points'].filter((k) => e[k]); if (ways.length !== 1) return `${use}: element "name" needs one of at, river, coast, border, points or inside. Example: ${ex}`; if ((Array.isArray(e.at) || e.points) && !e.text) return `${use}: element "name" on coordinates needs text. Example: {"type":"name","at":[60,15],"text":"Arabian Sea"}`; if (e.stand && !e.at) return `${use}: standing letters need a place: "at".`; if (e.side && !['over', 'under', 'on'].includes(e.side)) return `${use}: element "name": side is over, under or on.`; }
    if (e.type === 'realm' && e.from === undefined && e.to === undefined && !splitYear(String(e.place))) return `${use}: element "realm" needs a year: "place": "Prussia 1800", or from and to. Example: ${ex}`;
    if (e.type === 'realm') for (const k of ['from', 'to']) if (e[k] !== undefined && Number.isNaN(yearOf(e[k]))) return `${use}: element "realm": ${k} is a year, such as 1683 or "500 BC".`;
    if (e.type === 'sticker') { const p = e.image ? '' : stickerProblem(e.name); if (p) return `${use}: ${p}.`; if (e.do && !DO.includes(e.do)) return `${use}: sticker "do" is one of ${DO.join(', ')}.`; if (e.badge && !['circle', 'hexagon'].includes(e.badge)) return `${use}: sticker "badge" is "circle" or "hexagon".`; if (e.set && !['ggt', 'knowledgia'].includes(e.set)) return `${use}: sticker "set" is "ggt" or "knowledgia".`; }
    if (e.type === 'scroll' && e.text === undefined && e.to === undefined) return `${use}: element "scroll" needs text, or from and to. Example: ${ex}`;
    if (e.type === 'banner') { const p = e.sticker && !e.image ? stickerProblem(e.sticker) : ''; if (p) return `${use}: ${p}.`; if (e.side && !['left', 'right', 'center'].includes(e.side)) return `${use}: element "banner": side is left, right or center.`; }
    if (e.type === 'flags' && !e.over && !e.places) return `${use}: element "flags" needs places, or over and country. Example: ${ex}`;
    if (e.type === 'years' && !(Array.isArray(e.frames) && e.frames.length && e.frames.every((f: any) => f?.year !== undefined && f?.places))) return `${use}: every frame of "years" needs year and places. Example: ${ex}`;
  }
  return '';
}
