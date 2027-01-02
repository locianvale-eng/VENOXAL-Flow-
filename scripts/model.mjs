#!/usr/bin/env node
// 3D models out of the connected repositories (npm run repos fetches them). Each one lands in the library with its licence.
//   npm run model -- "cargo ship" [--pick 1]                      searches our library, free-3d-models and all catalogs at once (the search of npm run get)
//   npm run model -- sdf boulder [--seed 3] [--id my-rock] [--color "#5b5348"]         round and organic shapes (sdf): boulder, caisson, twisted_torus, ...
//   npm run model -- cad ocean_bridge [--id my-bridge]             exact parts (build123d, blender): ocean_bridge, deep_pier, arch_bridge, column, ...
//   npm run model -- help "water light"                            Blender know-how and tools (blender-skills, awesome-blender)
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { toGlb } from './lib/convert.mjs';
import { wordsIn } from './lib/find.mjs';
import { Library } from './lib/library.mjs';
import { blenderHelp, colourGlb, makeShape, ROOT } from './lib/repos.mjs';

const args = process.argv.slice(2), flags = {}, pos = [];
for (let i = 0; i < args.length; i++) args[i].startsWith('--') ? flags[args[i].slice(2)] = args[i + 1]?.startsWith('--') ?? true ? true : args[++i] : pos.push(args[i]);
const [cmd, ...rest] = pos, words = rest.join(' '), die = (m) => { console.error(m); process.exit(1); };
const SHAPES = { sdf: ['boulder', 'caisson', 'chamfer_cube', 'hollow_frame', 'twisted_torus', 'arch_gateway'], cad: ['deep_pier', 'ocean_bridge', 'arch_bridge', 'column', 'pedestal', 'dome_pavilion'] };

const asked = cmd === 'find' ? words : cmd && !SHAPES[cmd] && cmd !== 'help' ? pos.join(' ') : '';
if (asked) {
  const more = Object.entries(flags).filter(([k]) => ['pick', 'length', 'front', 'whole', 'out'].includes(k)).flatMap(([k, v]) => (v === true ? [`--${k}`] : [`--${k}`, String(v)])), w = wordsIn(asked), made = flags.pick ? [] : Object.entries(SHAPES).flatMap(([k, l]) => l.filter((n) => w.some((x) => wordsIn(n).includes(x))).map((n) => `npm run model -- ${k} ${n}`));
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/get.mjs'), asked, '--type', 'model', ...more], { stdio: 'inherit' }); if (made.length) console.log(`or made here: ${made.slice(0, 3).join(' | ')}`);
  process.exit(r.status ?? 1);
} else if (SHAPES[cmd] && rest.length === 1) {
  const [name] = rest;
  if (!SHAPES[cmd].includes(name)) die(`no ${cmd} shape "${name}": ${SHAPES[cmd].join(', ')}`);
  const lib = new Library(path.join(ROOT, 'library')), seed = Number(flags.seed ?? 1), id = typeof flags.id === 'string' ? flags.id : `${cmd}-${name.replaceAll('_', '-')}${flags.seed ? `-${seed}` : ''}`;
  if (!/^[a-z0-9-]+$/.test(id)) die('--id takes small letters, digits and "-"');
  const colour = typeof flags.color === 'string' ? flags.color : name === 'boulder' ? '#5b5348' : '#b8b2a6';
  if (!/^#[0-9a-f]{6}$/i.test(colour)) die('--color is written like "#b8b2a6"');
  const raw = path.join(os.tmpdir(), `${id}-${process.pid}.${cmd === 'cad' ? 'glb' : 'stl'}`), file = `media/model3d/${id}.glb`, to = path.join(lib.root, file);
  try {
    await makeShape(cmd, name, raw, { seed });
    fs.mkdirSync(path.dirname(to), { recursive: true });
    if (cmd === 'cad') fs.copyFileSync(raw, to); else await toGlb(raw, to);
    fs.writeFileSync(to, colourGlb(fs.readFileSync(to), colour));
    lib.add({ id, type: 'model3d', title: name.replaceAll('_', ' '), file, license: 'cc0', source: cmd === 'cad' ? 'self-made with build123d' : 'self-made with sdf', creator: 'Venoxal Flow', tags: ['model3d', 'made', ...name.split('_')] });
  } catch (e) { die(e.message); } finally { fs.rmSync(raw, { force: true }); }
  console.log(`made library/${file} (${Math.round(fs.statSync(to).size / 1024)} KB). In a Blender scene: {"kind":"glb","file":"library/${file}","sizeM":40}`);
} else if (cmd === 'help' && words) {
  const r = blenderHelp(words);
  for (const s of r.skills) console.log(`skill  ${s.name}: ${s.description.slice(0, 110)}\n       ${s.file}`);
  for (const t of r.tools) console.log(`tool   ${t.title}${t.paid === 'true' ? ' [paid]' : ''}: ${(t.description ?? '').slice(0, 110)} ${t.url}`);
  if (!r.skills.length && !r.tools.length) die(`nothing about "${words}" (or the repositories are not here: npm run repos)`);
} else die(`usage: npm run model -- "<words>" [--pick 1] | sdf <${SHAPES.sdf.join('|')}> [--seed 2] | cad <${SHAPES.cad.join('|')}> | help "<words>"`);
