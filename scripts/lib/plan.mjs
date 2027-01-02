// A first story file from a spoken text: sentence -> ready-made scene, by rules (no model, no network). It is a draft to
// correct with patch.mjs or by hand, not a finished edit. Every scene keeps its own words, so timing and captions follow.
import { splitSentences } from './sync.mjs';

const W = (t) => t.toLowerCase().replace(/[^a-z0-9' -]+/g, ' ').split(/\s+/).filter(Boolean);
const STOP = new Set('a an the and or but so if then than that this these those there here is are was were be been being am do does did done have has had will would can could should may might must not no nor of in on at to for from by with without into onto over under about after before during while when where why how what who whom which whose it its it\'s he she they we you i him her them us me my your his their our as just only very really also even still yet ever never again more most much many some any every each all both few one two three first last next new old good bad big small long short own same other another out up down off back away now today years year later day days week weeks month months time times thing things people way lot kind part called named made make makes making go goes going went gone get gets getting got come comes came take takes took say says said know knows knew see sees saw look looks looking find finds found think thought want wanted turn turned become became start started began keep kept happen happened nobody somebody someone anyone everyone nothing something anything strangest because reportedly slowly almost nearly around exactly simply don\'t didn\'t isn\'t wasn\'t here\'s there\'s that\'s let\'s need needs needed use used'.split(' '));
const NUM = /(?<![\w.])(\$|€|£)?(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)(?:\s*(%|percent|million|billion|trillion|thousand))?/i, WORDNUM = { hundred: 100, thousand: 1000 };
const SMALL = Object.fromEntries('one two three four five six seven eight nine ten eleven twelve'.split(' ').map((w, i) => [w, i + 1]));

/** the first real number that is said (years are no numbers), as { value, prefix, unit, word } */
export function numberIn(text) {
  for (const m of text.matchAll(new RegExp(NUM, 'gi'))) {
    const raw = +m[2].replace(/,/g, ''); if (!m[1] && !m[3] && /^(1[5-9]|20)\d\d$/.test(m[2])) continue;
    const scale = m[3]?.toLowerCase(), after = text.slice(m.index + m[0].length).match(/^[\s-]+([a-z]+)/i)?.[1], before = /(up to|more than|over|about|almost|nearly|only|less than)\s+$/i.exec(text.slice(0, m.index))?.[1];
    if (raw < 3 && !scale) continue;
    return { value: raw, word: m[2], prefix: [before && before[0].toUpperCase() + before.slice(1), m[1]].filter(Boolean).join(' ') || undefined, unit: scale === '%' || scale === 'percent' ? '%' : [scale, after && !STOP.has(after.toLowerCase()) ? after : ''].filter(Boolean).join(' ') || undefined };
  }
  const h = /\b(a|one|two|three|four|five|six|seven|eight|nine)\s+(hundred|thousand)\s+([a-z]+)/i.exec(text); if (h) return { value: (SMALL[h[1].toLowerCase()] ?? 1) * WORDNUM[h[2].toLowerCase()], word: h[1], unit: STOP.has(h[3].toLowerCase()) ? undefined : h[3] };
  return null;
}
export const yearIn = (text) => /(?<![\d,.$€£])\b(1[0-9]\d\d|20\d\d)\b(?!\s*(?:%|percent|million|billion|km|kilomet|met(?:er|re)|people|trucks?))/i.exec(text)?.[1];

/** names of places that are said: [{ name, kind, word }]; `find(name)` is resolvePlace (throws for unknown names) */
export function placesIn(text, find) {
  const out = [], runs = [...text.matchAll(/\b[A-Z][\w'’-]*(?:\s+(?:of\s+|the\s+)?[A-Z][\w'’-]*)*/g)];
  for (const m of runs) {
    const words = m[0].replace(/['’]s\b/g, '').split(/\s+/); let hit = null;
    for (let n = words.length; n > 0 && !hit; n--) for (let i = 0; i + n <= words.length && !hit; i++) {
      const name = words.slice(i, i + n).join(' '); if (name.length < 4 && name !== name.toUpperCase()) continue; if (n === 1 && (STOP.has(name.toLowerCase()) || /^(north|south|east|west|central|northern|southern|eastern|western|coast|island|new|great|united|people)$/i.test(name))) continue;
      try { const p = find(name); if (p.kind === 'point' || (p.kind === 'city' && (p.pop ?? 0) < 100000)) continue; hit = { name, kind: p.kind, word: words[i] }; } catch { /* not a place */ }
    }
    if (hit && !out.some((x) => x.name === hit.name)) out.push(hit);
  }
  return out;
}

/** sentences -> groups of at least `min` words: a scene shorter than about 2 s is no scene */
export function groups(text, { min = 6, max = 26 } = {}) {
  const out = []; for (const s of splitSentences(text)) { const n = W(s).length, last = out.at(-1); if (last && (last.n < min || n < 3) && last.n + n <= max) { last.text += ` ${s}`; last.n += n; } else out.push({ text: s, n }); }
  if (out.length > 1 && out.at(-1).n < 4) { const l = out.pop(); out.at(-1).text += ` ${l.text}`; } return out.map((g) => g.text);
}
const WIDE = /^(russia|canada|usa|us|united states.*|america|china|brazil|australia|kazakhstan|argentina|india|greenland|antarctica|chile|indonesia)$/i;   // wider than film.flight can show
const has = (t, re) => re.exec(t)?.[0];
const first = (t) => t?.replace(/[^\w']+$/, '').split(/\s+/)[0];
/** something that takes a second must not start on the last word: then two words earlier */
export const early = (t, word) => { const l = t.split(/\s+/).map((x) => x.replace(/[^\w']+/g, '')).filter(Boolean), i = l.lastIndexOf(word); return i === l.length - 1 && i > 1 ? l[i - 2] : word; };
/** what a free clip could show: two or three plain words of the sentence */
export function clipWords(text, topic = '') {
  const w = [...new Set(W(text).map((x) => x.replace(/'s$/, '')))].filter((x) => x.length > 2 && !STOP.has(x) && !/^\d/.test(x)), nice = w.filter((x) => !/(ly|ing|ed)$/.test(x)); const pick = (nice.length ? nice : w).slice(0, 2);
  return [...new Set([...pick, ...(pick.length < 2 && topic ? [topic] : [])])].join(' ');
}

const RULES = [   // [name, test] in this order; a rule returns the scene without "say", or null
  ['lineup', (t) => has(t, /\b(charged|suspects?|convicted|arrested|witness|line-?up|thieves|gang)\b/i) && { use: 'film.lineup', people: Math.min(9, Math.max(1, Object.entries(SMALL).find(([w]) => new RegExp(`\\b${w}\\b[^.]{0,20}\\b(men|people|suspects|thieves)\\b`, 'i').test(t))?.[1] ?? 5)),
    actions: [[/\bwitness\w*/i, 'witness'], [/\bthreaten\w*/i, 'shadow'], [/\bcollaps\w*/i, 'fall'], [/\b(nobody|no one)\b/i, 'leave']].flatMap(([re, d]) => { const w = has(t, re); return w ? [{ do: d, word: first(w), ...(d === 'fall' ? { text: 'CASE' } : {}) }] : []; }) }],
  ['count', (t) => { const n = numberIn(t), w = has(t, /\b(truck ?loads?|trucks|lorries)\b/i); return n && w ? { use: 'film.count', value: n.value, prefix: n.prefix?.replace(/[$€£]/, ''), unit: w } : null; }],
  ['dig', (t) => has(t, /\b(trucks?|excavators?|diggers?|dug|loaded|shovel\w*)\b/i) && { use: 'film.dig', ...(/\b(day|noon|daylight)\b/i.test(t) && !/night/i.test(t) ? { time: 'day' } : {}) }],
  ['building', (t) => has(t, /\b(hotels?|resorts?)\b/i) && !yearIn(t) && { use: 'film.building', ...(has(t, /\b(no beach|without (a|the|its) (beach|sand))\b/i) ? { actions: [{ do: 'vanish', word: first(has(t, /\b(no|without)\b(?= )/i)) }] } : {}) }],
  ['beach', (t) => { const ask = /\?/.test(t), gone = !ask && has(t, /\b(gone|vanish\w*|stol\w*|disappear\w*|missing)\b/i), back = has(t, /\b(back|returned|refill\w*|filled)\b/i); if (!has(t, /\b(beach|sand|shore)\b/i) || !(gone || back || /\bbeach\b/i.test(t))) return null;
    return { use: 'film.beach', ...(back ? { start: 'gone', actions: [{ do: 'return', word: first(back) }] } : gone ? { actions: [{ do: 'vanish', word: early(t, first(gone)) }] } : {}) }; }],
];
/** text -> { title, scenes, ... }. find = resolvePlace. aspect '16:9' leaves the upright film scenes out */
export function planStory(text, { find, title, aspect = '9:16', voice, films = true } = {}) {
  const head = /^#\s*(.+)\n/.exec(text.trim()), body = text.replace(/^#.*$/gm, '').replace(/^\s*(\[[^\]]*\]|\([^)]*\))\s*$/gm, '').trim(), parts = groups(body);
  if (!parts.length) throw new Error('The script has no sentences.');
  const count = {}; for (const w of W(body)) if (w.length > 3 && !STOP.has(w)) count[w] = (count[w] ?? 0) + 1; const topic = Object.entries(count).sort((a, b) => b[1] - a[1])[0]?.[0] ?? '';
  const scenes = [], seen = new Set(); let before = null;
  for (const say of parts) {
    const pl = placesIn(say, find), move = has(say, /\b(ships?|sail\w*|boats?|cargo|fl(?:y|ew|ies|ights?)|planes?|trains?|railway|drove|drive|road|truck|walk\w*|travel\w*|trade\w*)\b/i), year = yearIn(say), n = numberIn(say); let s = null, kind = '';
    if (pl.length > 1 && move && pl[0].kind !== 'country') { s = { use: 'map.route', from: pl[0].name, to: pl[1].name, vehicle: /ship|sail|boat|cargo|trade/i.test(move) ? 'ship' : /train|rail/i.test(move) ? 'train' : /drove|drive|road|truck/i.test(move) ? 'car' : /walk/i.test(move) ? 'walk' : 'plane' }; kind = 'route'; }
    else if (pl.length === 2 && /\bborders?\b/i.test(say) && pl.every((p) => p.kind === 'country')) { s = { use: 'map.border', a: pl[0].name, b: pl[1].name }; kind = 'border'; }
    else if (pl.length > 1) { if (pl.every((p) => p.kind === 'country')) s = { use: 'map.flight', keys: pl.slice(0, 4).map((p) => ({ fit: [p.name], word: p.word })) }; else s = { use: 'map.country', place: pl[0].name }; kind = 'places'; }
    else if (pl.length && !seen.has(pl[0].name)) { const p = pl[0]; kind = 'place'; s = p.kind === 'country' && WIDE.test(p.name) ? { use: 'map.country', place: p.name } : p.kind === 'country' ? { use: 'film.flight', keys: [{ at: p.name, km: 3800 }, { at: p.name, word: p.word }], flag: p.name } : { use: 'map.place', place: p.name, close: p.kind === 'city' ? 'city' : undefined }; }
    pl.forEach((p) => seen.add(p.name));
    if (!s && films && aspect === '9:16') for (const [k, f] of RULES) { const r = f(say); if (r && !(k === 'beach' && !r.actions && scenes.some((x) => x.use === 'film.beach'))) { s = r; kind = k; break; } }
    if (!s && n) { s = { use: 'chart.counter', value: n.value, prefix: n.prefix, unit: n.unit?.length <= 12 ? n.unit : undefined, label: clipWords(say.replace(NUM, ' ')) || undefined }; kind = 'number'; }
    const words = clipWords(say, topic);
    if (!s && before && (kind === '' && clipWords(say).split(' ').filter(Boolean).length < 1) && W(before.say).length + W(say).length <= 24) { before.say += ` ${say}`; continue; }   // nothing to show: the picture before stays
    if (!s) { s = { use: 'clip', find: words || topic || 'world' }; kind = 'clip'; const same = scenes.filter((x) => x.find === s.find).length; if (same) s.pick = same + 1; }
    if (year) s.overlays = [{ type: 'year', text: year, t: { word: year }, dur: 1.4, y: 20 }];
    if (before && kind === before.kind && ['dig', 'building', 'lineup'].includes(kind) && W(before.say).length + W(say).length <= 30) { before.say += ` ${say}`; if (s.actions?.length) before.s.actions = [...(before.s.actions ?? []), ...s.actions]; before.s.say = before.say; continue; }
    scenes.push(s); before = { kind, s, say }; Object.defineProperty(before, 'say', { get: () => s.say, set: (v) => { s.say = v; } }); s.say = say;
  }
  for (const s of scenes) { if (s.actions && !s.actions.length) delete s.actions; for (const k of Object.keys(s)) if (s[k] === undefined) delete s[k]; }
  const old = /\b(empire|kingdom|century|medieval|ancient|dynasty|emperor|king|treaty|colon\w+)\b/gi, history = (body.match(old) ?? []).length >= 3;
  if (history) for (const s of scenes) if (s.use === 'film.flight') { const p = s.flag; for (const k of Object.keys(s)) if (!['say', 'overlays'].includes(k)) delete s[k]; Object.assign(s, { use: 'map.country', place: p }); }
  const mood = history ? 'epic' : /\b(stole\w*|steal\w*|mystery|vanish\w*|nobody knows|secret|strange\w*|disappear\w*|crime|police)\b/i.test(body) ? 'mystery' : /\b(war|volcano|storm|disaster|danger\w*|record|biggest|deepest)\b/i.test(body) ? 'cinematic' : 'adventure';
  return { title: title ?? head?.[1]?.trim() ?? parts[0].replace(/[.!?]+$/, '').slice(0, 60), ...(aspect !== '9:16' ? { aspect } : {}), ...(history ? { theme: 'knowledgia' } : {}), voice, music: { mood }, scenes };
}
/** a new story shows its cities and points with different satellite moves (map.move), so no two look the same */
const TURNS = ['spiral', 'orbit', 'tilt', 'low'];
export function namedMoves(scenes) { let n = 0; for (const s of scenes) if (s.use === 'map.place' && !s.theme) { const { use, close, place, ...rest } = s; for (const k of Object.keys(s)) delete s[k]; Object.assign(s, { use: 'map.move', move: TURNS[n++ % TURNS.length], place, label: place, ...rest }); } return scenes; }
