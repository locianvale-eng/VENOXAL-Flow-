// node scripts/scenes.mjs            -> every ready-made scene, overlay, look and recipe, one line each
// node scripts/scenes.mjs map.route  -> fields and an example of one of them
// node scripts/scenes.mjs docs       -> writes the tables of docs/scenes.md anew from the catalogue
import fs from 'node:fs';
import { tsImport } from 'tsx/esm/api';
const { describeScenes } = await tsImport('../src/engine/scenes/catalog.ts', import.meta.url);
if (process.argv[2] === 'docs') {
  const { SCENES, RECIPES } = await tsImport('../src/engine/scenes/presets.ts', import.meta.url), { ELEMENTS } = await tsImport('../src/engine/scenes/elementList.ts', import.meta.url), { KIND } = await import('./lib/sounds.mjs');
  const file = new URL('../docs/scenes.md', import.meta.url), cell = (x) => String(x).replace(/\|/g, '\\|'), code = (x) => `\`${cell(JSON.stringify(x))}\``;
  const tables = {
    recipes: ['| Name | What it makes | Needs | Example data |', '| --- | --- | --- | --- |', ...Object.entries(RECIPES).map(([k, r]) => `| \`${k}\` | ${cell(r.what)} | ${r.needs.join(', ')} | ${code(r.example)} |`)],
    scenes: ['| Name | What it shows | Example |', '| --- | --- | --- |', ...Object.entries(SCENES).map(([k, s]) => `| \`${k}\` | ${cell(s.what)} | ${code({ use: k, ...s.example })} |`)],
    elements: ['| Type | What it is | Example |', '| --- | --- | --- |', ...Object.entries(ELEMENTS).map(([k, e]) => `| \`${k}\` | ${cell(e.what)} | ${code({ type: k, ...e.example })} |`)],
    sounds: [Object.keys(KIND).map((k) => `\`${k}\``).join(', ')],
  };
  let s = fs.readFileSync(file, 'utf8');
  for (const [k, rows] of Object.entries(tables)) { const a = `<!-- ${k} -->`, z = `<!-- /${k} -->`, i = s.indexOf(a), j = s.indexOf(z); if (i < 0 || j < 0) throw new Error(`docs/scenes.md has no ${a} ... ${z}`); s = `${s.slice(0, i + a.length)}\n${rows.join('\n')}\n${s.slice(j)}`; }
  fs.writeFileSync(file, s); console.log('docs/scenes.md written');
} else try { console.log(describeScenes(process.argv[2])); } catch (e) { console.error(e.message); process.exit(1); }
