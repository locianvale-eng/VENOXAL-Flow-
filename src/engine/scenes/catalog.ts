import { resolvePlace } from './places';
import { STORY_FIELDS } from './storyFields';
import { BACKGROUND_LIST, ELEMENTS, LOOK_LIST, MAP_STYLE_LIST, OVERLAYS, RECIPES, SCENES } from './presets';

/** the catalogue as short text: names first, details of one thing on request */
export function describeScenes(name?: string): string {
  if (!name) return [
    'SCENES (order: {"use": name, ...fields})', ...Object.entries(SCENES).map(([k, e]) => `${k}: ${e.what}. Needs: ${e.needs.join(', ') || 'nothing'}`),
    '', 'ON ANY MAP ("elements":[{"type": ...}])', Object.entries(ELEMENTS).map(([k, e]) => `${k}: ${e.what}`).join('; '), '', 'OVERLAYS (any order may have "overlay":[...], or use add_scene with only overlays)', Object.keys(OVERLAYS).join(', '),
    '', 'LOOKS', Object.entries(LOOK_LIST).map(([k, v]) => `${k}: ${v}`).join('; '), `MAP STYLES: ${MAP_STYLE_LIST.join(', ')}`, `BACKGROUNDS: ${BACKGROUND_LIST.join(', ')}`,
    '', 'WHOLE STORY (fields of story.json; most work on one scene too)', ...Object.entries(STORY_FIELDS).map(([k, f]) => `${k}: ${f.what}`),
    '', 'RECIPES (whole videos, tool make_recipe_video)', ...Object.entries(RECIPES).map(([k, r]) => `${k}: ${r.what}`), '', 'Ask list_scenes with a name for an example and all fields.'].join('\n');
  if (SCENES[name]) { const e = SCENES[name]; return `${name}: ${e.what}\nneeds: ${e.needs.join(', ') || 'nothing'}\nmay have: ${(e.may ?? []).join(', ')}\nexample: ${JSON.stringify({ use: name, ...e.example })}`; }
  if (ELEMENTS[name]) { const e = ELEMENTS[name]; return `map element ${name}: ${e.what}\nneeds: ${e.needs.join(', ') || 'see example'}\nmay have: ${[...e.may, 't', 'until', 'dur', 'color', 'size'].join(', ')}\nexample: ${JSON.stringify({ use: 'map.country', place: 'India', elements: [{ type: name, ...e.example }] })}`; }
  if (RECIPES[name]) { const r = RECIPES[name]; return `${name}: ${r.what}\nneeds: ${r.needs.join(', ')}\nmay have: ${r.may.join(', ')}\nexample data: ${JSON.stringify(r.example)}`; }
  if (STORY_FIELDS[name]) { const f = STORY_FIELDS[name]; return `story field ${name}: ${f.what}\nexample: ${JSON.stringify(f.example)}${f.file ? `\nwhole file: ${f.file}` : ''}`; }
  if (OVERLAYS[name]) return `overlay ${name}: ${JSON.stringify(OVERLAYS[name])}`; throw new Error(`Nothing called "${name}". Call list_scenes without a name to see all.`);
}

/** the coordinates of a place name, for the command line tools */
export function placeOf(name: string) { return resolvePlace(name, 'point'); }
