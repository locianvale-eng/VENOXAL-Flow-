// Brand kit: brands/<name>.json (+ files next to it). story.json: "brand": "venoxal-geo", "brandOverrides": {...}
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
export const merge = (a, b) => { if (b === undefined) return a; if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) { const o = { ...a }; for (const k of Object.keys(b)) o[k] = merge(a[k], b[k]); return o; } return b; };
export function loadBrand(ref, overrides) {
  const file = ref.endsWith('.json') ? path.resolve(ref) : path.join(root, 'brands', `${ref}.json`);
  if (!fs.existsSync(file)) throw new Error(`brand "${ref}" not found (${file})`);
  const b = merge(JSON.parse(fs.readFileSync(file, 'utf8')), overrides);
  if (b.logo?.file && !path.isAbsolute(b.logo.file)) b.logo.file = path.join(path.dirname(file), b.logo.file);
  return b;
}
