import { resolvePlace } from './places';
import { BACKGROUND_LIST, LOOK_LIST, MAP_STYLE_LIST, OVERLAYS, RECIPES, SCENES } from './presets';

/** the catalogue as short text: names first, details of one thing on request */
export function describeScenes(name?: string): string {
  if (!name) return [
    'SCENES (order: {"use": name, ...fields})', ...Object.entries(SCENES).map(([k, e]) => `${k}: ${e.what}. Needs: ${e.needs.join(', ') || 'nothing'}`),
    '', 'OVERLAYS (any order may have "overlay":[...], or use add_scene with only overlays)', Object.keys(OVERLAYS).join(', '),
    '', 'LOOKS', Object.entries(LOOK_LIST).map(([k, v]) => `${k}: ${v}`).join('; '), `MAP STYLES: ${MAP_STYLE_LIST.join(', ')}`, `BACKGROUNDS: ${BACKGROUND_LIST.join(', ')}`,
    '', 'RECIPES (whole videos, tool make_recipe_video)', ...Object.entries(RECIPES).map(([k, r]) => `${k}: ${r.what}`), '', 'Ask list_scenes with a name for an example and all fields.'].join('\n');
  if (SCENES[name]) { const e = SCENES[name]; return `${name}: ${e.what}\nneeds: ${e.needs.join(', ') || 'nothing'}\nmay have: ${(e.may ?? []).join(', ')}\nexample: ${JSON.stringify({ use: name, ...e.example })}`; }
  if (RECIPES[name]) { const r = RECIPES[name]; return `${name}: ${r.what}\nneeds: ${r.needs.join(', ')}\nmay have: ${r.may.join(', ')}\nexample data: ${JSON.stringify(r.example)}`; }
  if (OVERLAYS[name]) return `overlay ${name}: ${JSON.stringify(OVERLAYS[name])}`; throw new Error(`Nothing called "${name}". Call list_scenes without a name to see all.`);
}

/** the coordinates of a place name, for the command line tools */
export function placeOf(name: string) { return resolvePlace(name, 'point'); }
