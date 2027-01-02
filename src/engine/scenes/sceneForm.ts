/**
 * Ready-made scenes as a small form (the Scenes screen in the app): every field is one line or a few lines of plain text.
 *   list of values   one per line, "India = 35"        steps, events   "1857 = First uprising"
 *   lines over time  "India: 357, 1451"                places          "Kerala, Goa"
 *   a point          "28.61, 77.21" (latitude, longitude, as map apps show it)
 */
import { flagCode } from './charts';
import { checkOrder, isCut, isFilm, isShot, MAP_STYLE_LIST, OVERLAYS, SCENES, type Order } from './presets';

export type FieldKind = 'place' | 'places' | 'text' | 'long' | 'number' | 'choice' | 'rows' | 'pairs' | 'series' | 'list' | 'image' | 'side' | 'when';
export interface FormField { key: string; label: string; kind: FieldKind; needed: boolean; hint?: string; options?: string[] }
export interface SceneChoice { use: string; name: string; what: string; group: SceneGroup; /** drawn by Blender on a computer, not in the app */ computer: boolean }
export type SceneGroup = 'Maps' | 'Charts' | 'Words' | 'Start' | 'End' | 'Overlays' | '3D';
export const SCENE_GROUPS: SceneGroup[] = ['Maps', 'Charts', 'Words', 'Start', 'End', 'Overlays', '3D'];

const GROUPS: Record<string, SceneGroup> = { map: 'Maps', chart: 'Charts', text: 'Words', hook: 'Start', end: 'End', overlay: 'Overlays', cut: '3D', shot: '3D', film: '3D', background: 'Words' };
const PLACE = ['place', 'from', 'to', 'over', 'a', 'b', 'country', 'state', 'at'];
const LABELS: Record<string, string> = { a: 'First place', b: 'Second place', at: 'Place', over: 'Laid over', as: 'False claim', sub: 'Small line', from: 'From', to: 'To', data: 'Values', unit: 'Unit', prefix: 'Sign before the number', by: 'Who said it', mark: 'Words to mark', answer: 'Right answer (1 = first)', of: 'Out of', at_: 'When' };
const HINTS: Partial<Record<FieldKind, string>> = { rows: 'One per line: name = number', pairs: 'One per line: first = second', series: 'One per line: name: value, value, value', list: 'One per line', places: 'Separate with commas', side: 'A country or a name', when: 'Year: place, place' };
/** optional fields worth asking for on a phone, when the scene has them */
const EXTRA = ['title', 'text', 'label', 'value', 'sub', 'vehicle', 'unit', 'source'];
/** scenes that only work as part of a whole video */
const SKIP = ['map.loop', 'end.loop'];

const words = (k: string) => { const s = k.replace(/([A-Z])/g, ' $1').toLowerCase(); return s[0].toUpperCase() + s.slice(1); };
const overlayType = (use: string) => (use.startsWith('overlay.') ? use.slice(8) : '');
const exampleOf = (use: string): Record<string, any> => { const o = overlayType(use); if (!o) return SCENES[use].example; const { type: _t, t: _a, dur: _d, ...rest } = OVERLAYS[o]; return rest; };

export const SCENE_CHOICES: SceneChoice[] = [
  ...Object.entries(SCENES).filter(([k]) => !SKIP.includes(k)).map(([use, s]) => ({ use, name: words(use.split('.')[1] ?? use), what: s.what.replace(/(\. Blender|; close:).*$/, ''), group: GROUPS[use.split('.')[0]] ?? 'Words', computer: isCut(use) || isShot(use) || isFilm(use) || use === 'shot.cutout' })),
  ...Object.keys(OVERLAYS).map((k) => ({ use: `overlay.${k}`, name: words(k), what: 'Lies on top of the picture that is already there', group: 'Overlays' as const, computer: false })),
];

function kindOf(use: string, key: string, example: any): FieldKind {
  if (key === 'image') return 'image'; if (key === 'vehicle') return 'choice';
  if (use.startsWith('text.compare') && (key === 'left' || key === 'right')) return 'side';
  if (key === 'before' || key === 'after') return 'when';
  if (key === 'places') return 'places'; if (key === 'data') return 'rows';
  if (/^(map|hook|end)\./.test(use) && PLACE.includes(key) && typeof example !== 'number') return 'place';
  if (key === 'series') return 'series';
  if (Array.isArray(example)) { const f = example[0]; return typeof f === 'string' ? (key === 'labels' || key === 'frames' ? 'places' : 'list') : typeof f?.value === 'number' ? 'rows' : 'pairs'; }
  if (typeof example === 'number') return 'number';
  return key === 'text' || key === 'body' ? 'long' : 'text';
}
export function fieldsOf(use: string): FormField[] {
  const ex = exampleOf(use), s = overlayType(use) ? { needs: Object.keys(ex), may: [] as string[] } : SCENES[use];
  const keys = [...new Set([...s.needs, ...Object.keys(ex), ...EXTRA.filter((k) => s.may?.includes(k))])].filter((k) => k !== 'background');
  return keys.map((key) => { const kind = kindOf(use, key, ex[key]); return { key, kind, label: LABELS[key] ?? words(key), needed: s.needs.includes(key), hint: kind === 'places' && key !== 'places' ? 'Separate with commas' : HINTS[kind], ...(key === 'vehicle' ? { options: ['', 'plane', 'ship', 'car', 'train'] } : {}) }; });
}

const second = (i: any) => Object.entries(i ?? {}).filter(([k]) => k !== 'flag' && k !== 'winner').map(([, v]) => String(v));
/** the example of a scene as the text of its fields */
export function exampleValues(use: string): Record<string, string> {
  const ex = exampleOf(use), out: Record<string, string> = {};
  for (const f of fieldsOf(use)) {
    const v = ex[f.key]; if (v === undefined || f.kind === 'image') { out[f.key] = ''; continue; }
    if (f.kind === 'places') out[f.key] = (v as string[]).join(', ');
    else if (f.kind === 'rows') out[f.key] = (Array.isArray(v) ? v.map((i: any) => [i.label, i.value]) : Object.entries(v)).map(([a, b]: any) => `${a} = ${b}`).join('\n');
    else if (f.kind === 'pairs') out[f.key] = v.map((i: any) => second(i).join(' = ')).join('\n');
    else if (f.kind === 'series') out[f.key] = v.map((i: any) => `${i.name}: ${i.values.join(', ')}`).join('\n');
    else if (f.kind === 'list') out[f.key] = v.join('\n');
    else if (f.kind === 'side') out[f.key] = v.title;
    else if (f.kind === 'when') out[f.key] = `${v.year}: ${v.places.join(', ')}`;
    else out[f.key] = f.key === 'answer' ? String(v + 1) : String(v);
  }
  return out;
}

const lines = (s: string) => s.split('\n').map((x) => x.trim()).filter(Boolean), commas = (s: string) => s.split(/[,\n]/).map((x) => x.trim()).filter(Boolean);
/** "a = b = c"; a colon works too */
const split = (s: string) => (s.includes('=') ? s.split('=') : s.split(/:\s+/)).map((x) => x.trim());
const num = (s: string, what: string) => { const n = Number(s.replace(/[,\s%]/g, '')); if (!s.trim() || !Number.isFinite(n)) throw new Error(`${what}: "${s}" is not a number.`); return n; };
/** place name, or "latitude, longitude" */
const placeOf = (s: string): any => { const m = s.match(/^(-?\d+(?:\.\d+)?)\s*[,\s]\s*(-?\d+(?:\.\d+)?)$/); if (!m) return s; if (Math.abs(+m[1]) > 90 || Math.abs(+m[2]) > 180) throw new Error(`"${s}": write latitude first, then longitude, e.g. 28.61, 77.21.`); return [+m[2], +m[1]]; };
const flagged = <T extends object>(list: T[], name: (x: T) => string) => (list.every((x) => flagCode(name(x))) ? list.map((x) => ({ ...x, flag: name(x) })) : list);
/** field names of the two or three parts of a line in this scene ("rows" of a comparison, steps, events, facts) */
const partsOf = (use: string, key: string) => Object.keys(exampleOf(use)[key]?.[0] ?? { label: 1, value: 1 }).filter((k) => k !== 'flag' && k !== 'winner');

/** what was typed -> a scene order. Throws one plain sentence when a line cannot be read. */
export function toOrder(use: string, values: Record<string, string>, style: { look?: string; mapStyle?: string } = {}): Order {
  const o: Record<string, any> = {};
  for (const f of fieldsOf(use)) {
    const raw = (values[f.key] ?? '').trim(); if (!raw) continue;
    if (f.kind === 'place') o[f.key] = placeOf(raw);
    else if (f.kind === 'places') o[f.key] = commas(raw);
    else if (f.kind === 'number') o[f.key] = f.key === 'answer' ? num(raw, f.label) - 1 : num(raw, f.label);
    else if (f.kind === 'list') o[f.key] = lines(raw);
    else if (f.kind === 'rows') {
      const rows = lines(raw).map((l) => { const [label, v] = split(l); if (v === undefined) throw new Error(`${f.label}: write "${label} = number".`); return { label, value: num(v, label) }; });
      o[f.key] = f.key === 'data' ? Object.fromEntries(rows.map((r) => [r.label, r.value])) : flagged(rows, (r) => r.label);
    } else if (f.kind === 'pairs') { const p = partsOf(use, f.key); o[f.key] = lines(raw).map((l) => { const s = split(l); return Object.fromEntries(p.map((k, i) => [k, s[i]]).filter(([, v]) => v)); }); }
    else if (f.kind === 'series') o[f.key] = flagged(lines(raw).map((l) => { const i = l.indexOf(':'); if (i < 1) throw new Error(`${f.label}: write "name: 1, 2, 3".`); const name = l.slice(0, i).trim(); return { name, values: commas(l.slice(i + 1)).map((v) => num(v, name)) }; }), (s) => s.name);
    else if (f.kind === 'side') o[f.key] = flagCode(raw) ? { title: raw, flag: raw } : { title: raw };
    else if (f.kind === 'when') { const i = raw.indexOf(':'); if (i < 1) throw new Error(`${f.label}: write "1914: Austria, Hungary".`); o[f.key] = { year: num(raw.slice(0, i), f.label), places: commas(raw.slice(i + 1)) }; }
    else o[f.key] = raw;
  }
  const look = style.look ? { look: style.look } : {}, type = overlayType(use);
  if (type) { const gone = fieldsOf(use).find((f) => o[f.key] === undefined && f.key === 'text'); if (gone) throw new Error('Write the text first.'); const { t, dur } = OVERLAYS[type]; return { use: 'overlay', ...look, overlay: [{ type, ...(t !== undefined ? { t } : {}), ...(dur !== undefined ? { dur } : {}), ...o }] } as Order; }
  if (use === 'background') o.background = 'waves';
  const missing = fieldsOf(use).filter((f) => f.needed && o[f.key] === undefined); if (missing.length) throw new Error(`Still needed: ${missing.map((f) => f.label.toLowerCase()).join(', ')}.`);
  const order = { use, ...look, ...(style.mapStyle && MAP_STYLE_LIST.includes(style.mapStyle) && isMap(use) ? { style: style.mapStyle } : {}), ...o } as Order;
  const bad = checkOrder(order); if (bad) throw new Error(bad); return order;
}
export const isMap = (use: string) => /^(map|hook|end)\./.test(use);
/** the field a searched place goes into (null: this scene is not about one place) */
export const placeField = (use: string) => fieldsOf(use).find((f) => f.kind === 'place')?.key ?? null;
