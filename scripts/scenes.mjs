// node scripts/scenes.mjs            -> the names of all ready-made scenes, elements, overlays and recipes (--all --verbose = with one sentence each)
// node scripts/scenes.mjs map.route  -> fields and an example of one of them
// node scripts/scenes.mjs docs       -> writes the tables of docs/scenes.md anew from the catalogue
// node scripts/scenes.mjs sheet out.png [--only map,chart.bars] [--theme ggt] -> one labelled picture of the scenes, to choose by eye
// node scripts/scenes.mjs realms prussia -> realms of the old maps with the years that are known (a number: everybody in that year)
// node scripts/scenes.mjs stickers [word]  -> names of the stickers
// node scripts/scenes.mjs people [word]  -> kings and famous people with an old painting
//      ... sheet out.png --thumbs                                          -> also the small pictures of the app's Scenes screen (public/scenes)
import './lib/brief.mjs';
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
} else if (process.argv[2] === 'people') {
  const { searchPeople } = await tsImport('../src/engine/scenes/people.ts', import.meta.url); console.log(searchPeople(process.argv.slice(3).join(' ')).map((p) => p.name).join(', ') || 'No painting of that person. Give an own picture: "image": "portrait.jpg".');
} else if (process.argv[2] === 'stickers') {
  const { searchStickers } = await tsImport('../src/engine/scenes/stickers.ts', import.meta.url); console.log(searchStickers(process.argv.slice(3).join('')).join(', ') || 'No sticker with that name.');
} else if (process.argv[2] === 'realms') {
  const { realmsAt, searchRealms, yearText } = await tsImport('../src/engine/scenes/realms.ts', import.meta.url), q = process.argv.slice(3).join(' '), y = /^(\d{1,4})\s*(BC)?$/i.exec(q);
  const l = y ? realmsAt(y[2] ? -y[1] : +y[1]).map((h) => h.name).sort() : searchRealms(q); console.log(l.length ? (y ? `${yearText(y[2] ? -y[1] : +y[1])}: ${l.join(', ')}` : l.slice(0, 60).join('\n')) : `No realm "${q}" on the old maps.`);
} else if (process.argv[2] === 'sheet') {
  const { SCENES } = await tsImport('../src/engine/scenes/presets.ts', import.meta.url), { sceneSheet } = await import('./sceneSheet.mjs'), a = process.argv.slice(3), opt = (n) => { const i = a.indexOf(`--${n}`); return i < 0 ? undefined : a[i + 1]; }, out = a[0] && !a[0].startsWith('--') ? a[0] : 'scenes.png';
  try { const r = await sceneSheet(out, { SCENES, only: opt('only')?.split(',') ?? [], theme: opt('theme'), fresh: a.includes('--fresh'), thumbs: a.includes('--thumbs') ? new URL('../public/scenes', import.meta.url).pathname : undefined }); for (const [k, e] of Object.entries(r.failed)) console.error(`${k}: ${e}`); console.log(`wrote ${out}, ${r.shown} scenes`); if (Object.keys(r.failed).length) process.exitCode = 1; } catch (e) { console.error(e.message); process.exit(1); }
} else if (!process.argv[2] || process.argv[2] === '--short') {   // names only: 15 lines. Everything with explanations: --all
  const P = await tsImport('../src/engine/scenes/presets.ts', import.meta.url), { ELEMENTS } = await tsImport('../src/engine/scenes/elementList.ts', import.meta.url), g = {}; for (const k of Object.keys(P.SCENES)) { const [a, b] = k.split('.'); if (b) (g[a] ??= []).push(b); } const { ownScenes } = await import('./lib/ownscenes.mjs'); for (const k of Object.keys(ownScenes())) (g.my ??= []).push(k.slice(3));
  console.log(['Details of one: node scripts/scenes.mjs map.route     all with one sentence each: --all --verbose     as a picture: sheet x.jpg', 'clip: {"use":"clip","find":"police car night"} = a free film clip; "photo": true = a photo', ...Object.entries(g).map(([k, v]) => `${k}.  ${v.join(' ')}`), `on maps ("elements")  ${Object.keys(ELEMENTS).join(' ')}`, `overlays  ${Object.keys(P.OVERLAYS).join(' ')}`, `recipes  ${Object.keys(P.RECIPES).join(' ')}`, `themes  ${Object.keys(P.THEMES).join(' ')}`].join('\n'));
} else if (process.argv[2].startsWith('my.')) { const o = (await import('./lib/ownscenes.mjs')).ownScenes()[process.argv[2]]; console.log(o ? `${process.argv[2]}: ${o.what}\nexample: ${JSON.stringify({ use: process.argv[2], ...o.fields })}` : `Nothing called "${process.argv[2]}".`);
} else if (process.argv[2] === 'clip') { console.log('clip: a free film clip or photo (own library first, then Pixabay), with licence and author kept\nneeds: find (simple English words) or file\nmay have: photo (true = photo), pick (2 = the second one found), offset (seconds)\nexample: {"use":"clip","find":"police car night","say":"The police came."}');
} else try { console.log(describeScenes(process.argv[2] === '--all' ? undefined : process.argv[2])); } catch (e) { console.error(e.message); process.exit(1); }
