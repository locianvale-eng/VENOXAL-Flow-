#!/usr/bin/env node
// Own code of a video becomes a ready-made scene, so it is never written again:
//   node scripts/save-scene.mjs falling-coins --from story.json --scene 4 --field place=Jamaica --field value=500 --what "Coins fall on a country"
//   node scripts/save-scene.mjs falling-coins --code coins.py --field value=500 --what "Coins fall and are counted"
// Python: a class Scene with __init__(self, o, W, H, dur) and frame(self, t) -> picture (H, W, 3, blue green red). o = the fields. See scripts/film/common.py for text, sprites, easing.
// Afterwards: {"use": "my.falling-coins", "place": "Cuba", "value": 80, "say": "..."}
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { CODE_DIR, fillOwnScenes, OWN_DIR, template } from './lib/ownscenes.mjs';
import { visionPython } from './lib/vision.mjs';

const argv = process.argv.slice(2), name = argv[0], val = (k) => { const i = argv.indexOf(`--${k}`); return i < 0 ? undefined : argv[i + 1]; }, die = (m) => { console.error(m); process.exit(1); };
if (!name || !/^[a-z0-9][a-z0-9-]{1,40}$/.test(name) || (!val('code') && !val('from'))) die('usage: save-scene.mjs <name-in-small-letters> (--from story.json --scene N | --code file.py) [--field name=value ...] [--what "one sentence"] [--replace]');
const file = path.join(OWN_DIR, `${name}.json`); if (fs.existsSync(file) && !argv.includes('--replace')) die(`"my.${name}" is there already. Another name, or --replace.`);
const plain = (s) => { try { return JSON.parse(s); } catch { return s; } }, fields = Object.fromEntries(argv.flatMap((a, i) => (argv[i - 1] === '--field' ? [[a.split('=')[0], plain(a.slice(a.indexOf('=') + 1))]] : [])));
let scene;
if (val('code')) {
  const src = path.resolve(val('code')); if (!fs.existsSync(src)) die(`${val('code')} is not there.`); const text = fs.readFileSync(src, 'utf8'); if (!/^class Scene\b/m.test(text) || !/def frame\(self, t\)/.test(text)) die('The Python file needs "class Scene" with "def __init__(self, o, W, H, dur)" and "def frame(self, t)".');
  const check = spawnSync(visionPython(), ['-c', 'import ast,sys; ast.parse(open(sys.argv[1]).read())', src], { encoding: 'utf8' }); if (check.status !== 0) die(`The Python file has a mistake: ${check.stderr.trim().split('\n').at(-1)}`);
  fs.mkdirSync(CODE_DIR, { recursive: true }); const to = path.join(CODE_DIR, `${name.replace(/-/g, '_')}.py`); if (src !== to) fs.copyFileSync(src, to);
  scene = { visual: { type: 'blender', res: '1080x1920', samples: 1, spec: { engine: 'film', film: 'own', script: name.replace(/-/g, '_'), ...Object.fromEntries(Object.keys(fields).map((k) => [k, `{${k}}`])) } } };
} else {
  const story = JSON.parse(fs.readFileSync(val('from'), 'utf8')), s = story.scenes?.[Number(val('scene')) - 1]; if (!s) die(`${val('from')} has no scene ${val('scene')} (it has ${story.scenes?.length ?? 0}).`);
  scene = template(s, fields); const lost = Object.keys(fields).filter((k) => !JSON.stringify(scene).includes(`{${k}}`)); if (lost.length) die(`The value of ${lost.join(', ')} is not in scene ${val('scene')}. Write it exactly as in the story.`);
}
const own = { what: val('what') ?? name.replace(/-/g, ' '), fields, scene }, probe = { scenes: [{ use: `my.${name}` }] }, bad = fillOwnScenes(probe, { [`my.${name}`]: own }); if (bad.length) die(bad.join('\n'));
fs.mkdirSync(OWN_DIR, { recursive: true }); fs.writeFileSync(file, `${JSON.stringify(own, null, 1)}\n`);
console.log(`saved: ${JSON.stringify({ use: `my.${name}`, ...fields, say: '...' })}\nIt is in the list of node scripts/scenes.mjs from now on.`);
