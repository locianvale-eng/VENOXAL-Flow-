// One search over all connected repositories: 3D models, people, cities, sounds, music and stories. Used by scripts/get.mjs and by "find:..." in a story.
// The lists are read from the copies on this computer (npm run repos), so a search needs no network. Nothing is downloaded here.
import fs from 'node:fs';
import path from 'node:path';
import { keptItems } from './kept.mjs';
import { Library, licenseSlug, personWord, tagsOf } from './library.mjs';
import { metres, realSize } from './realsize.mjs';
import { repoDir } from './repos.mjs';
import { catalogDirs, loadCatalog, musicLicence, withdrawnModels } from './venoxalSources.mjs';

export const KINDS = ['city', 'model', 'person', 'sound', 'music', 'story'];
/** the only licences that are ever offered: no conditions, or "name the author" */
export const FREE = ['cc0', 'pdm', 'by', 'own'];
export const licenceName = (l) => ({ cc0: 'CC0', pdm: 'public domain', by: 'CC BY', own: 'our own', odbl: 'ODbL' })[l] ?? l;

const SAME = { plane: ['airplane', 'aeroplane', 'aircraft', 'airliner'], airplane: ['plane', 'aircraft', 'airliner'], car: ['sedan', 'hatchback', 'coupe', 'suv'], truck: ['lorry'], lorry: ['truck'], ship: ['vessel', 'freighter'], phone: ['smartphone'], bike: ['bicycle', 'motorcycle'], tank: [], rocket: ['booster'], train: ['locomotive'], skyscraper: ['tower'] };
/** the same for sounds */
const SOUNDS_LIKE = { skid: ['skidding', 'tire', 'tires', 'screech'], brake: ['brakes', 'braking'], laugh: ['laughter', 'laughing', 'giggle'], scream: ['screaming', 'yell'], breathing: ['breath', 'breathe'], siren: ['sirens'], explosion: ['explode', 'boom'], gun: ['gunshot', 'rifle']  };
const KIND_WORDS = { sound: 'sound', sounds: 'sound', sfx: 'sound', noise: 'sound', music: 'music', song: 'music', track: 'music', story: 'story', stories: 'story', idea: 'story', model: 'model', '3d': 'model', person: 'person', people: 'person' };
/** words that stand for each other when nothing fits all asked words (only then, so that "find:..." in an older story keeps its thing) */
const MEANS = ['skyline skyscraper building city downtown tower', 'downtown city building street', 'building house tower', 'running runner run jogging sprint', 'walking walk hiker', 'jumping jump leap', 'falling fall', 'sitting sit seated', 'dancing dancer dance', 'fighting fighter battle combat', 'flying flight', 'man male guy gentleman', 'woman female lady', 'kid child boy girl', 'soldier army military trooper', 'policeman police officer cop', 'doctor medic surgeon nurse', 'boat ship vessel', 'car automobile vehicle', 'truck lorry', 'plane airplane aircraft jet', 'bike bicycle motorcycle', 'mountain peak hill cliff', 'forest tree jungle wood', 'sea ocean wave', 'temple mosque church shrine cathedral', 'monument statue memorial landmark', 'bridge viaduct', 'road street highway', 'money cash coin dollar', 'rock stone boulder', 'scary horror dread creepy spooky fear', 'tense suspense tension danger', 'epic action battle triumph', 'sad melancholy grief loss reflective', 'happy cheerful celebration comedy warm', 'calm peaceful ambient reflective contemplation', 'mysterious mystery wonder', 'romantic romance tenderness love', 'fast chase action', 'travel journey adventure', 'explosion boom blast explode', 'bang hit impact', 'whoosh swoosh swish', 'footstep step walking', 'crowd people cheer', 'rain storm thunder'].map((l) => l.split(' '));
const means = (w) => MEANS.filter((g) => g.includes(w)).flat().filter((x, i, a) => x !== w && a.indexOf(x) === i);
const one = (w) => (w.length > 3 && /[^s]s$/.test(w) && !/(us|is)$/.test(w) ? w.slice(0, -1) : w);
/** words of a name, also of "HelicopterLoop1" and "fire-truck" */
export const wordsIn = (t) => String(t ?? '').replace(/([a-z])([A-Z0-9])/g, '$1 $2').replace(/(\d)([A-Za-z])/g, '$1 $2').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean).map(one);
/** the kind may be said in the words: "siren sound", "epic music" */
export function readQuery(text) { const w = wordsIn(text), last = w.length > 1 && KIND_WORDS[w.at(-1)]; return last && !(last === 'model' && w.length < 2) ? { words: w.slice(0, -1), kind: last } : { words: w, kind: undefined }; }

const UNUSUAL = /\b(attack|military|army|wrecked|crashed|abandoned|burnt?|broken|rusty|vintage|antique|classic|retro|old|ancient|futuristic|sci|steampunk|demolition|derby|monster|19\d\ds|cutaway|cross|section|interior|chassis|frame|parts?|diorama|concept|landspeed|racing|race|police|fire|toon|amphibious|experimental|stunt|aerobatic|robotic|dental|sleeping|space|head|hero|low ?rider|unmarked|train|firework|hobby|bottle|glove|boot|wheel|tire)\b/;
/** what most people mean when they say nothing more */
const USUAL = /\b(passenger|commercial|civilian|container|sedan|modern|ordinary|standard|family|adult|realistic)\b/;
const COLOUR = /^(red|blue|green|yellow|white|black|brown|beige|bronze|gr[ae]y|silver|gold|golden|orange|pink|purple|cream|burgundy|maroon|navy|teal|dark|light|tan)$/;
const TOY = /\b(toys?|cartoons?|low[- ]?poly|lowpoly|chibi|figurines?|miniature|plush|plushie|lego|voxel|remote control|rc|kawaii|anime|keychain|ornament|action figure|model kit|stylized)\b/i;
/** how well an entry answers the words.  3 = the thing itself, 2 = named after it, 1 = only described so, 0 = no. Every asked word must be there */
function fit(words, { title: name, tags, text, kind }) {
  const same = kind === 'model' ? SAME : SOUNDS_LIKE;
  const n = wordsIn(name), t = new Set(tags.flatMap(wordsIn)), d = new Set(wordsIn(text)); let tier = 3, syn = 0;
  for (const w of words) { const like = same[w] ?? []; if (n.includes(w)) continue; if (n.some((x) => like.includes(x))) { syn++; continue; } if (t.has(w) || like.some((x) => t.has(x))) tier = Math.min(tier, 2); else if (d.has(w)) tier = Math.min(tier, 1); else return null; }
  const last = n.filter((x) => !/^\d+$/.test(x)).at(-1), head = words.at(-1), isHead = last === head || (same[head] ?? []).includes(last); if (tier === 3 && !isHead && kind === 'model') tier = 2;
  const odd = UNUSUAL.exec(n.join(' '))?.[0]; return { tier, score: (kind === 'model' && USUAL.test(n.join(' ')) ? (words.length > 1 ? 0.1 : 0.5) : 0) - syn * 0.3 - Math.max(0, n.length - words.length) * 0.1 - (odd && !words.some((w) => odd.includes(w)) ? 1 : 0) };
}
/** something asked about a person that our people can do: the move of that name */
const DOES = { running: 'run', run: 'run', runner: 'run', walking: 'walk', walk: 'walk', marching: 'march', talking: 'talk', waving: 'wave', pointing: 'point', saluting: 'salute', shocked: 'shocked', sitting: 'sit', jumping: 'jump', falling: 'fall', scared: 'scared', happy: 'happy', climbing: 'climb', swimming: 'swim', diving: 'dive', standing: 'idle', moving: 'walk', animated: 'walk' };
const HUMAN = /^(man|men|woman|women|boy|girl|lady|person|people|human|child|kid|baby|soldier|astronaut|worker|pilot|diver|doctor|nurse|farmer|scientist|policeman|firefighter|knight|samurai|ninja|king|queen|warrior|dancer|runner|athlete|character|chef|teacher|student|guard|sailor|explorer|adventurer|witch|wizard|figure)$/;
/** packs of people with a skeleton that our moves fit on: looked at with arms up, running and falling (scripts/dev/people-test.py; the picture of our own twelve: docs/people-test.jpg) */
const MOVERS = { modular_men: 'man', modular_women: 'woman' }, STIFF = /^quaternius:modular-men\/adventurer$/;
/** true = can move (ours and the tested ones), false = a statue, undefined = no person */
export const moving = (e) => (e.kind === 'person' || e.moves ? true : e.kind === 'model' && (e.group === 'characters' || HUMAN.test(wordsIn(e.title).filter((x) => !/^\d+$/.test(x)).at(-1) ?? '')) ? false : undefined);
/** look: 0 realistic, 1 drawn or made simply, 2 toy and low-poly */
const LOOK = { realistic: 0, stylized: 1, 'low-poly': 2 }, look = (style, name) => (TOY.test(String(name).replace(/[-_]/g, ' ')) ? 2 : LOOK[style] ?? 1);
const mint = (m, page) => ({ key: `mint:${m.slug}`, kind: 'model', title: m.name, tags: [m.category], text: m.description, look: look(m.style, m.name), license: 'cc0', creator: 'Mint', source: 'Mint (free-3d-models)', page: page ?? `https://mint.gg/free-3d-models/${m.slug}`, picture: `https://mint.gg/free-3d-models/${m.slug}.webp`, bytes: m.glbBytes, group: m.category, url: m.glbUrl, front: '+z', up: '+y' });
const raw = (r, p) => `https://raw.githubusercontent.com/${r}/${p.split('/').map(encodeURIComponent).join('/')}`, file = (p) => path.basename(p).replace(/\.[^.]+$/, ''), slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** every list as one kind of entry: { key, kind, title, tags, text, look, license, creator, source, page, url | files | local, picture?, bytes?, seconds?, group? } */
const LISTS = {
  async library({ lib }) {   // what the app and the 3D library hold already
    const own = lib.items.map((i) => [i, lib.filePath(i)]), dir = catalogDirs().find((d) => fs.existsSync(path.join(d, 'assets/index.json'))), had = new Set(lib.items.map((i) => i.id)), theirs = dir ? JSON.parse(fs.readFileSync(path.join(dir, 'assets/index.json'), 'utf8')).items : [], at = new Map(theirs.map((i) => [i.id, path.join(dir, 'assets', i.file)]));
    return [...own.map(([i, f]) => [i, fs.existsSync(f) ? f : at.get(i.id)]), ...theirs.filter((i) => !had.has(i.id)).map((i) => [i, at.get(i.id)])].filter(([i, f]) => f && fs.existsSync(f) && !i.byName && ['model3d', 'audio'].includes(i.type) && !String(i.id).startsWith('sfx-synth-') && !/\/person-\w+\.glb$/.test(i.file)).map(([i, f]) => ({
      key: i.id, kind: i.type === 'model3d' ? 'model' : tagsOf(i).includes('music') ? 'music' : 'sound', title: String(i.title ?? i.id).replace(/\.(wav|mp3|ogg|m4a|flac)$/i, ''), tags: i.tags ?? [], text: '', look: i.type === 'audio' ? 0 : /amvlab|microsoft/i.test(i.creator ?? '') ? 0 : 2, license: licenseSlug(i.license), creator: i.creator, source: 'our library', page: i.source_url, local: f, bytes: fs.statSync(f).size, seconds: i.duration, metres: i.pose?.sure > 0.5 && i.pose.lengthM, here: true }));
  },
  /** what was good in an earlier video (npm run keep): comes first among its equals */
  async kept() { return keptItems().filter((i) => ['model3d', 'audio'].includes(i.type) && fs.existsSync(i.at)).map((i) => ({ key: i.id, kind: i.type === 'model3d' ? 'model' : tagsOf(i).includes('music') ? 'music' : 'sound', title: i.title ?? i.id, tags: i.tags ?? [], text: '', look: i.look ?? 0, license: licenseSlug(i.license), creator: i.creator, source: 'our library', page: i.source_url, picture: /^https:\/\/mint\.gg\/free-3d-models\/[\w-]+$/.test(i.source_url ?? '') ? `${i.source_url}.webp` : undefined, local: i.at, bytes: fs.statSync(i.at).size, seconds: i.duration, metres: i.pose?.lengthM, keepsSize: true, kept: i, here: true })); },
  async mint() {
    const dir = repoDir('models'), f = dir && path.join(dir, 'catalog.json'), list = f && fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : await loadCatalog('catalogs/mintdotgg-3d.json');
    return list.filter((m) => m.glbUrl && !withdrawnModels.has(m.slug)).map((m) => mint(m, m.url));
  },
  async polyhaven() { return (await loadCatalog('catalogs/polyhaven-3d.json')).map((p) => ({ key: `polyhaven:${p.id}`, kind: 'model', title: p.name.replace(/ \d+$/, ''), tags: [...(p.categories ?? []), ...(p.tags ?? [])], text: '', look: 0, license: 'cc0', creator: 'Poly Haven', source: 'Poly Haven', page: p.infoUrl, picture: `https://cdn.polyhaven.com/asset_img/thumbs/${p.id}.png?width=420`, files: p.apiFilesUrl, keepsSize: true })); },
  async nasa() { return (await loadCatalog('catalogs/nasa-3d.json')).filter((n) => /\.(glb|gltf)$/i.test(n.path)).map((n) => ({ key: `nasa:${slug(n.name)}`, kind: 'model', title: n.name, tags: ['nasa', 'space'], text: '', look: 0, license: 'pdm', creator: 'NASA', source: 'NASA 3D Resources', page: 'https://github.com/nasa/NASA-3D-Resources', url: n.url })); },
  async khronos() { return (await loadCatalog('catalogs/khronos-gltf.json')).filter((k) => k.variants?.['glTF-Binary'] && !/test|^(compare|simple|box|animated|morph|scatter)|cube|triangle|grid/i.test(k.name)).map((k) => ({ key: `khronos:${slug(k.name)}`, kind: 'model', title: k.label, tags: [], text: '', look: look('realistic', k.label), license: 'ask', ask: raw('KhronosGroup/glTF-Sample-Assets/main', `Models/${k.name}/metadata.json`), creator: '', source: 'Khronos samples', page: `https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/${k.name}`, picture: raw('KhronosGroup/glTF-Sample-Assets/main', `Models/${k.name}/${k.screenshot}`), url: raw('KhronosGroup/glTF-Sample-Assets/main', `Models/${k.name}/glTF-Binary/${k.variants['glTF-Binary']}`) })); },
  async kenney() { return (await loadCatalog('catalogs/kenney-3d.json')).map((k) => ({ key: `kenney:${slug(k.kit)}/${slug(k.name)}`, kind: 'model', title: k.name, tags: [k.kit], text: '', look: 2, license: 'cc0', creator: 'Kenney', source: 'Kenney', page: 'https://kenney.nl', bytes: k.size, url: raw('shorepine/kenney/main', k.path) })); },
  async quaternius() { return (await loadCatalog('catalogs/quaternius-3d.json')).filter((q) => q.url).map((q) => ({ key: `quaternius:${slug(q.pack)}/${slug(q.name)}`, kind: 'model', title: q.name, tags: [q.pack, ...(MOVERS[q.pack] ? [MOVERS[q.pack], 'person'] : [])], text: '', look: 2, license: 'cc0', creator: 'Quaternius', source: 'Quaternius', page: 'https://quaternius.com', url: q.url })).map((e) => (MOVERS[e.tags[0]] && !STIFF.test(e.key) ? { ...e, moves: true, group: 'characters' } : e)); },
  async toxsam() { return (await loadCatalog('catalogs/toxsam-3d.json')).filter((t) => t.url).map((t) => ({ key: `toxsam:${slug(t.id ?? t.name)}`, kind: 'model', title: t.name.replace(/_Art$/, ''), tags: t.tags ?? [], text: '', look: 2, license: 'cc0', creator: 'Polygonal Mind', source: 'Polygonal Mind', page: 'https://github.com/ToxSam/cc0-models-Polygonal-Mind', url: t.url })); },
  async freesfx() {
    const seen = new Map(); for (const line of (await loadCatalog('catalogs/free-sfx.csv', { asText: true })).split(/\r?\n/).slice(1)) { const [p, src, cat, dur] = line.split(','); if (!p || src === 'source') continue; const k = `${path.dirname(p).replace(/\/(wav|ogg|m4a|mp3)$/, '')}/${file(p)}`, best = (x) => ['.ogg', '.mp3', '.wav', '.m4a', '.flac'].indexOf(path.extname(x).toLowerCase()); const had = seen.get(k); if (!had || best(p) < best(had[0])) seen.set(k, [p, src, cat, dur]); }
    return [...seen.values()].map(([p, src, cat, dur]) => ({ key: `freesfx:${slug(p.replace(/^sounds\//, '').replace(/\.[^.]+$/, ''))}`, kind: 'sound', title: file(p), tags: [cat], text: path.dirname(p).split('/').slice(1).join(' '), look: /retro|arcade|8[-_ ]?bit|chiptune/i.test(p) ? 2 : /lavender|redeclipse|soundkit|stargate/.test(src) ? 1 : 2, license: 'cc0', creator: src, source: `free-sfx (${src})`, page: 'https://github.com/Robj1925/free-sfx-library', seconds: Number(dur) || undefined, url: raw('Robj1925/free-sfx-library/main', p) }));
  },
  async effects() {
    const e = await loadCatalog('catalogs/audioscape-effects.json'), a = await loadCatalog('catalogs/audioscape-ambience.json'), li = (x) => musicLicence({ licence: x }).license;
    return [...e.effects.map((x) => ({ key: `effect:${x.id}`, kind: 'sound', title: x.id.replaceAll('-', ' '), tags: [x.kind], text: '', look: 0, license: li(x.licence), creator: x.source.author, source: 'AudioScape', page: x.source.url, seconds: x.duration, bytes: x.bytes, url: e.baseURL + x.file })),
      ...a.beds.filter((b) => b.remote).map((b) => ({ key: `ambience:${b.id}`, kind: 'sound', title: b.title, tags: [b.bed, b.variant ?? ''], text: (b.world ?? []).join(' '), look: 0, license: li(b.licence.licence), licenceText: b.licence.licence, creator: b.licence.author ?? 'unknown', source: 'AudioScape', page: b.licence.source, seconds: b.duration, bytes: b.remote.bytes, url: b.remote.url }))];
  },
  async uisfx() { return ((await loadCatalog('catalogs/uisfx-manifest.json')).assets ?? []).map((u) => ({ u, rel: u.files?.mp3?.path ?? u.files?.ogg?.path })).filter((x) => x.rel).map(({ u, rel }) => ({ key: `uisfx:${slug(u.pack)}-${slug(u.cue)}`, kind: 'sound', title: `${u.pack} ${u.cue}`, tags: [u.category, 'ui'], text: '', look: 2, license: 'cc0', creator: 'romainsimon', source: 'uisfx', page: 'https://github.com/romainsimon/uisfx', seconds: u.duration, url: raw('romainsimon/uisfx/main/packages/uisfx', rel) })); },
  async music() {
    const d = await loadCatalog('catalogs/audioscape-music.json'), duru = await loadCatalog('catalogs/duru-bgm.json');
    return [...(d.tracks ?? []).filter((t) => t.url).map((t) => ({ key: `music:${slug(t.id)}`, kind: 'music', title: t.title, tags: [...(t.moods ?? []), ...(t.instruments ?? [])], moods: t.moods ?? [], text: [t.artist, ...Object.keys(t.scenes ?? {}), ...(t.places ?? [])].join(' '), look: 0, ...musicLicence(t), creator: t.artist, source: 'AudioScape', page: t.url, seconds: t.duration, url: t.url })),
      ...duru.map((t) => ({ key: `duru:${slug(file(t.name))}`, kind: 'music', title: file(t.name), tags: ['electronic', 'modern'], text: '', look: 1, license: 'cc0', creator: 'DURU-AI', source: 'duru-bgm', page: 'https://github.com/uncle-sheepsky/duru-ai-cc0-bgm', bytes: t.size, url: t.url }))];
  },
  async vault() {
    const dir = repoDir('vault'); if (!dir) return [];
    return JSON.parse(fs.readFileSync(path.join(dir, 'ideas.json'), 'utf8')).ideas.map((i) => ({ key: `story:${i.id}`, kind: 'story', title: i.title, tags: i.id.split('-'), text: [i.hook, ...(i.science ?? []), ...(i.assets_needed ?? [])].join(' '), look: 0, license: 'own', creator: 'Venoxal', source: 'Venoxal-story-vault', local: i.blueprint && path.join(dir, i.blueprint), hook: i.hook, here: true }));
  },
};
const FOR = { city: [], model: ['kept', 'library', 'mint', 'polyhaven', 'nasa', 'khronos', 'kenney', 'quaternius', 'toxsam'], person: ['library', 'mint'], sound: ['kept', 'library', 'freesfx', 'effects', 'uisfx'], music: ['kept', 'library', 'music'], story: ['vault'] };
const kept = new Map();
async function entries(name, o) { if (name === 'library') return LISTS.library(o); if (name === 'kept') return LISTS.kept(); if (!kept.has(name)) kept.set(name, LISTS[name]()); return kept.get(name); }

/** licences that stand in a file of their own (Khronos): every part must be free, else the model is not offered */
export async function askLicence(e, f = fetch) {
  if (e.license !== 'ask') return e;
  try { const r = await f(e.ask, { signal: AbortSignal.timeout(15000) }); if (!r.ok) return null; const { legal = [] } = await r.json(), all = legal.map((l) => licenseSlug(l.license ?? l.spdx)); if (!all.length || all.some((l) => !['cc0', 'pdm', 'by'].includes(l))) return null; return { ...e, license: all.includes('by') ? 'by' : 'cc0', licenceText: legal.map((l) => l.license ?? l.spdx).find((l) => /BY/i.test(l)), creator: [...new Set(legal.map((l) => l.artist || l.owner))].filter(Boolean).join(', ') }; } catch { return null; }
}
const sized = (e) => { if (e.kind !== 'model') return e; const s = e.keepsSize ? null : realSize(e.group === 'characters' ? e.title.replace(/ (in|with|on|from) .*$/i, '') : e.title, e.group); return { ...e, metres: s?.m ?? (e.metres || undefined), metresSure: s ? s.sure : !!e.metres, ...(s?.tall ? { tall: true } : {}) }; };
/** where the file comes from: "github" (also what is here already), else the other site */
export const comesFrom = (e) => { const u = e.here || e.local ? '' : e.url ?? e.files; if (!u) return 'github'; const h = new URL(u).hostname; return /(^|\.)github(usercontent)?\.(com|io)$/.test(h) ? 'github' : h.replace(/^(cdn|api|dl)\./, ''); };
let places; /** the city in these words and the words that are left: "new york skyline" -> { name: "New York", rest: ["skyline"] } */
async function cityIn(text) {
  const t = String(text).toLowerCase().replace(/[^\p{L}\p{N}' -]+/gu, ' ').split(/\s+/).filter(Boolean); if (!t.length || t.length > 6) return null;
  places ??= process.versions.bun ? import('../../src/engine/scenes/places.ts') : import('tsx/esm/api').then((x) => x.tsImport('../../src/engine/scenes/places.ts', import.meta.url)); const { resolvePlace } = await places;
  for (let n = t.length; n; n--) for (let i = 0; i + n <= t.length; i++) { const words = t.slice(i, i + n), rest = [...t.slice(0, i), ...t.slice(i + n)]; if (n === 1 && (words[0].length < 4 || HUMAN.test(words[0]))) continue; try { const p = resolvePlace(words.join(' '), 'point'); if (p.kind === 'city') return { name: p.name, at: p.lonLat, words: words.flatMap(wordsIn), rest: rest.flatMap(wordsIn) }; } catch { /* no place */ } }
  return null;
}
const ABOUT_CITY = /^(city|skyline|downtown|skyscraper|building|tower|street|night|sunset|aerial|view|map|3d|landmark|town|centre|center)$/;
/** words that only describe the thing */
const SIDE = /^(red|blue|green|yellow|white|black|brown|gr[ae]y|silver|gold|golden|orange|pink|purple|dark|light|old|new|big|small|huge|little|large|tall|long|short|young|modern|ancient|beautiful|real|realistic|famous|fast|slow|the|a|an|of|in|at|on|with|and|for|to|by|from)$/;
/** of these, the words that say which person is meant: "young man" is not "man" */
const AGE = /^(old|young)$/;
/** how well an entry answers only some of the words, or words that mean the same. units: [["new", "york"]], ["skyline"]] with what stands for each */
function loosely(units, { title: name, tags, text }) {
  const n = new Set(wordsIn(name)), t = new Set(tags.flatMap(wordsIn)), d = new Set(wordsIn(text)); let sum = 0; const used = [];
  for (const u of units) { let best = 0, by = ''; for (const [i, w] of u.entries()) { const v = (w.every((x) => n.has(x)) ? 3 : w.every((x) => t.has(x)) ? 2.5 : w.every((x) => x.length > 3 && [...n].some((y) => y.startsWith(x))) ? 2.7 : w.every((x) => d.has(x)) ? 0.6 : 0) - (i && 0.2); if (v > best) { best = v; by = w.join(' '); } } sum += best * (u[0].every((x) => SIDE.test(x)) ? 0.6 : 1); if (best > 1) used.push(by); }
  return { sum, used };
}
/**
 * Everything that fits, best first: the thing itself before things named after it, then realistic before drawn before toys.
 * When nothing fits all the words: similar words, then fewer of them (`loose` says which were used). without: lists that are not asked.
 * -> { found: [...], missing: ["which lists could not be read"], loose: "new york, building" }
 */
export async function findAll(query, { kind, lib = new Library(path.resolve(import.meta.dirname, '../../library')), lists = entries, without = [] } = {}) {
  const q = readQuery(query), want = kind ?? q.kind, { words } = q; if (!words.length) return { found: [], missing: [] };
  const names = [...new Set(want ? FOR[want] : Object.values(FOR).flat())].filter((n) => !without.includes(n)), missing = [], out = [], all = [], picture = (e) => e.kind === 'model' || e.kind === 'person';
  for (const n of names) {
    let list = []; try { list = await lists(n, { lib }); } catch (e) { missing.push(`${n}: ${e.message.split('\n')[0].slice(0, 120)}`); continue; }
    for (const e of list) { if (want && e.kind !== want && !(want === 'person' && e.group === 'characters')) continue; if (e.license !== 'ask' && !FREE.includes(e.license)) continue; all.push(e); const f = fit(words, e); if (f) out.push({ ...e, ...f, ...(e.kept ? { score: f.score + 1 } : {}) }); }
  }
  const does = words.map((w) => DOES[w]).find(Boolean), who = words.filter((w) => !DOES[w] && !(SIDE.test(w) && !AGE.test(w))), person = !want || want === 'person' ? personWord((who.length ? who : words).join(' ')) ?? personWord(who.filter((w) => !AGE.test(w)).join(' ')) : null, ours = person && who.every((w) => AGE.test(w) || wordsIn(person.words).includes(w)) && { key: `person:${person.name}`, kind: 'person', title: person.name, tags: [], text: '', look: 0, license: 'cc0', creator: 'Mint, Quaternius', source: 'our library', local: person.file, bytes: fs.statSync(person.file).size, metres: person.tall, metresSure: true, moves: true, ...(does ? { does } : {}), here: true, tier: 4, score: 0 };
  const city = !want || want === 'city' ? await cityIn(query) : null, good = out.filter((e) => e.tier >= 2 && e.kind !== (want === 'music' ? '' : 'music')); let loose = '';
  if (!good.length || (ours && does && !good.some(picture))) {
    const parts = city ? [city.words, ...city.rest.map((w) => [w])] : words.map((w) => [w]), units = parts.map((p) => [p, ...(p.length === 1 ? means(p[0]).map((x) => [x]) : [])]), had = new Set(out.filter((e) => e.tier >= 2).map((e) => e.key)), near = all.filter((e) => !had.has(e.key)).map((e) => ({ e, ...loosely(units, e) })).filter((x) => x.used.length).map((x) => (ours && x.e.kind === 'model' && moving(x.e) === undefined ? { ...x, sum: x.sum - 1 } : x)), used = new Map();
    for (const k of KINDS) {      // pictures as near as they get; a sound, a song or a story only when it nearly fits or was asked for
      const mine = near.filter((x) => x.e.kind === k), most = Math.max(0, ...mine.map((x) => x.sum)); if (!mine.length || (k !== 'model' && k !== want && most < units.reduce((s, u) => s + (u[0].every((x) => SIDE.test(x)) ? 0.6 : 1), 0) * 2.1)) continue;
      const odd = (x) => x.sum - (UNUSUAL.test(wordsIn(x.e.title).join(' ')) ? 0.3 : 0); mine.sort((a, b) => odd(b) - odd(a) || a.e.look - b.e.look || a.e.key.localeCompare(b.e.key)); const close = mine.filter((x) => x.sum > most - 0.6), fill = close.length < 4 && !city ? mine.slice(close.length, 4).filter((x) => x.sum >= 2.7) : [];
      for (const x of [...close, ...fill]) { const first = x.sum > most - 0.6; out.push({ ...x.e, tier: first ? 3 : 2, score: odd(x) - wordsIn(x.e.title).length * 0.1, loose: true }); if (first && (k === 'model' || k === want)) for (const w of x.used) used.set(w, (used.get(w) ?? 0) + 1); }
    }
    loose = [...used].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w).join(', ');
  }
  if (ours) out.push(ours);
  // a city stands first when it is what was asked for, not when its name is also the name of a thing ("orange", "mobile")
  if (city && (want === 'city' || (city.rest.every((w) => ABOUT_CITY.test(w)) && (city.rest.length || city.words.length > 1 || out.filter((e) => e.tier >= 3 && picture(e)).length < 3)))) out.push({ key: `city:${slug(city.name)}`, kind: 'city', title: city.name, tags: [], text: '', look: 0, license: 'odbl', creator: 'OpenStreetMap contributors', source: 'OpenStreetMap', page: 'https://www.openstreetmap.org/copyright', attribution: '© OpenStreetMap contributors', at: city.at, here: true, tier: 5, score: 0 });
  const seen = new Set(), own = new Set(out.filter((e) => e.kept).map((e) => e.key)), best = new Map(); for (const e of out) if (!best.has(e.key) || best.get(e.key).tier < e.tier) best.set(e.key, e);
  return { found: [...best.values()].filter((e) => e.kept || (!own.has(e.key) && !own.has(gotId(e.key)))).sort((a, b) => b.tier - a.tier || a.look - b.look || b.score - a.score || a.key.localeCompare(b.key)).filter((e) => { const k = `${e.kind}|${e.title.toLowerCase()}|${e.source}${e.moves ? e.tags[0] : ''}`; if (seen.has(k)) return false; seen.add(k); return true; }).map(sized), missing, ...(loose ? { loose } : {}) };
}
/** at most `limit` of them for the sheet: pictures first, and when nothing else was asked for, room for the best sound, music or story */
export async function choose(found, { limit = 6, f = fetch } = {}) {
  const seen = (e) => ['city', 'model', 'person'].includes(e.kind), got = { pic: [], rest: [] }, heard = new Set();
  const strong = found.some((e) => e.tier >= 3), pictured = found.some((e) => seen(e) && e.tier >= 3), list = found.filter((e) => !strong || (seen(e) ? pictured && e.tier >= 2 : e.tier >= 2)), pics = list.filter(seen), others = list.filter((e) => !seen(e) && !(e.kind === 'music' && found.some((x) => x.kind !== 'music')));   // a song called "Grumpy Lion" is no help when a lion is wanted: say "lion music"
  const first = [...new Set(others.map((e) => e.kind))].map((k) => others.find((e) => e.kind === k)).filter((e) => e.tier >= 2), room = pics.length ? Math.min(2, first.length) : limit;
  for (const e of [...(pics.length ? first : []), ...others]) if (got.rest.length < Math.max(room, limit - pics.length) && !heard.has(e.key) && !heard.has(`${e.title}|${e.seconds?.toFixed(1)}`)) { heard.add(e.key).add(`${e.title}|${e.seconds?.toFixed(1)}`); got.rest.push(e); }
  const like = new Set(), plain = (e) => wordsIn(e.title).filter((w) => !COLOUR.test(w)).join(' ');   // not five times the same car in five colours
  for (const e of [...pics.filter((p) => !like.has(plain(p)) && like.add(plain(p))), ...pics]) { if (got.pic.length >= limit - got.rest.length) break; if (got.pic.some((p) => p.key === e.key)) continue; const x = await askLicence(e, f); if (x) got.pic.push(x); }
  return [...got.pic.sort((a, b) => a.look - b.look), ...got.rest.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || a.look - b.look)];
}
/** the name an import gets in the library: "mint:attack-helicopter" -> "got-mint-attack-helicopter" */
export const gotId = (key) => `got-${slug(key)}`;
/** the entry behind such a name, for a story that was written on another computer */
export async function byId(id) {
  const list = { mint: 'mint', polyhaven: 'polyhaven', nasa: 'nasa', khronos: 'khronos', kenney: 'kenney', quaternius: 'quaternius', toxsam: 'toxsam', freesfx: 'freesfx', effect: 'effects', ambience: 'effects', uisfx: 'uisfx', music: 'music', duru: 'music' }[id.split('-')[1]]; if (!list) return null;
  const e = (await entries(list, {})).find((x) => gotId(x.key) === id); return e ? askLicence(sized(e)) : null;
}

const LOOKS = ['realistic', 'drawn', 'toy or low-poly'];
/** one line about an entry; named: its licence stands in the credit beside it */
export function describe(e, named) {
  const mb = e.bytes ? (e.bytes >= 1e5 ? `${(e.bytes / 1e6).toFixed(1)} MB` : `${Math.max(1, Math.round(e.bytes / 1000))} KB`) : '', long = e.seconds ? (e.seconds >= 60 ? `${Math.floor(e.seconds / 60)}:${String(Math.round(e.seconds % 60)).padStart(2, '0')} min` : `${+e.seconds.toFixed(1)} s`) : '';
  const mark = moving(e), h = e.heard ?? {}, at = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
  if (e.kind === 'city') return [licenceName(e.license), 'real buildings in 3D', e.houses ? `${e.houses} houses` : '', mb].filter(Boolean).join(', ');
  return [named ? '' : licenceName(e.license), ...(e.kind === 'model' || e.kind === 'person' ? [mark === undefined ? '' : mark ? `can move${e.does ? ` (${e.does})` : ''}` : 'statue', LOOKS[e.look], e.metres ? `${e.metresSure ? '' : 'about '}${metres(e.metres)}` : '', mb] : e.kind === 'story' ? [e.local ? 'ready story' : 'idea only'] : [long || 'length unknown', mb, ...(e.kind === 'music' ? [(e.moods ?? e.tags.filter((t) => t !== 'music' && !/^(got-|find:|v3d-)/.test(t))).slice(0, 2).join(' + '), h.bpm ? `${h.bpm} BPM` : h.energy ? 'no steady beat' : '', h.energy ? `${h.energy} energy` : '', h.strongest !== undefined ? `strongest from ${at(h.strongest)}` : ''] : [])])].filter(Boolean).join(', ');
}
/** who is named in the video's description; short: for a list, without the address */
export const credit = (e, short) => (short ? (['by', 'odbl'].includes(e.license) ? (e.attribution ?? plainCredit(e)).replace(/\s*https?:\S+/g, '') : '') : e.attribution ?? plainCredit(e));
const plainCredit = (e) => `"${e.title}" by ${e.creator || 'unknown'} (${e.licenceText && e.license === 'by' ? e.licenceText.replace(/^CC-BY-/, 'CC BY ') : licenceName(e.license)}) ${e.page ?? ''}`.trim();
