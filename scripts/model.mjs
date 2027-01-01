#!/usr/bin/env node
// 3D models for Blender scenes out of the connected repositories (npm run repos fetches them). Each one lands in the library with its licence.
//   npm run model -- find "cargo ship" [--pick 1] [--limit 5]      a ready CC0 model (free-3d-models)
//   npm run model -- sdf boulder [--seed 3] [--id my-rock] [--color "#5b5348"]         round and organic shapes (sdf): boulder, caisson, twisted_torus, ...
//   npm run model -- cad ocean_bridge [--id my-bridge]             exact parts (build123d, blender): ocean_bridge, deep_pier, arch_bridge, column, ...
//   npm run model -- help "water light"                            Blender know-how and tools (blender-skills, awesome-blender)
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { toGlb } from './lib/convert.mjs';
import { Library } from './lib/library.mjs';
import { blenderHelp, colourGlb, makeShape, ROOT } from './lib/repos.mjs';

const args = process.argv.slice(2), flags = {}, pos = [];
for (let i = 0; i < args.length; i++) args[i].startsWith('--') ? flags[args[i].slice(2)] = args[i + 1]?.startsWith('--') ?? true ? true : args[++i] : pos.push(args[i]);
const [cmd, ...rest] = pos, words = rest.join(' '), die = (m) => { console.error(m); process.exit(1); };
const SHAPES = { sdf: ['boulder', 'caisson', 'chamfer_cube', 'hollow_frame', 'twisted_torus', 'arch_gateway'], cad: ['deep_pier', 'ocean_bridge', 'arch_bridge', 'column', 'pedestal', 'dome_pavilion'] };

if (cmd === 'find' && words) {
  const more = Object.entries(flags).filter(([k]) => ['pick', 'limit'].includes(k)).flatMap(([k, v]) => [`--${k}`, String(v)]);
  process.exit(spawnSync(process.execPath, [path.join(ROOT, 'scripts/library.mjs'), 'fetch', 'mint3d', words, ...more], { stdio: 'inherit' }).status ?? 1);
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
} else die(`usage: npm run model -- find "<words>" [--pick 1] | sdf <${SHAPES.sdf.join('|')}> [--seed 2] | cad <${SHAPES.cad.join('|')}> | help "<words>"`);
