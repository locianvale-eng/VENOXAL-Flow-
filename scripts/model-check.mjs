#!/usr/bin/env node
// Which way does a 3D model look, how big is it really? Finds out, makes a picture with 4 views and a red arrow at the front,
// and stores the answer with the library item, so planes never fly tail first.
//   node scripts/model-check.mjs <library id | file.glb> [out.png]
//   node scripts/model-check.mjs <id> --front -z [--up +y] [--length 84] [--ground 0.1] [--kind plane]     put it right by hand
//   node scripts/model-check.mjs --all          every model in the library that has no answer yet
//   node scripts/model-check.mjs --built-in     picture of the vehicles the app brings along
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { openPage, root } from './lib/renderer.mjs';
import { checkModels } from './lib/modelcheck.mjs';
import { Library } from './lib/library.mjs';

const argv = process.argv.slice(2), opt = (n) => { const i = argv.indexOf('--' + n); return i >= 0 ? argv[i + 1] : undefined; }, VAL = ['--front', '--up', '--length', '--ground', '--kind'];
const [what, outArg] = argv.filter((a, i) => !(a.startsWith('--')) && !VAL.includes(argv[i - 1]));
const lib = new Library(path.join(root, 'library'));
if (argv.includes('--built-in')) {
  const out = path.resolve(what ?? 'vehicles.png'), dir = fs.mkdtempSync('/tmp/veh-'), kinds = ['plane', 'fighter', 'helicopter', 'ship', 'submarine', 'boat', 'car', 'truck', 'train', 'walk', 'soldier', 'camel', 'rocket'], p = await openPage();
  try { for (const [i, k] of kinds.entries()) { const r = await p.page.evaluate((o) => window.venoxal.modelCheck(o), { vehicle: k, name: k }); fs.writeFileSync(path.join(dir, `f${String(i).padStart(2, '0')}.png`), Buffer.from(r.png.split(',')[1], 'base64')); } } finally { await p.close(); }
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-framerate', '1', '-i', path.join(dir, 'f%02d.png'), '-vf', 'scale=420:-1,tile=5x3:padding=6', '-frames:v', '1', out]); fs.rmSync(dir, { recursive: true }); console.log(`wrote ${out}`); process.exit(0);
}
if (!what && !argv.includes('--all')) { console.error('usage: model-check.mjs <library id | file.glb> [out.png] [--front +z|-z|+x|-x] [--up +y|+z] [--length metres] [--ground 0..1] [--kind plane|ship|car|...]  |  --all  |  --built-in [out.png]'); process.exit(2); }
const item = what ? lib.get(what) : null; if (what && !item && !fs.existsSync(what)) { console.error(`No library item and no file "${what}".`); process.exit(1); }
const by = { front: opt('front'), up: opt('up'), kind: opt('kind'), lengthM: opt('length') && Number(opt('length')), ground: opt('ground') && Number(opt('ground')) }, fix = Object.fromEntries(Object.entries(by).filter(([, v]) => v !== undefined));
const list = what ? [item ?? { file: path.resolve(what), name: path.basename(what) }] : lib.items.filter((i) => i.type === 'model3d' && !i.pose);
for (const r of await checkModels(lib, list, { fix, out: outArg })) console.log(r.error ? `${r.name}: ${r.error}` : `${r.name}: front ${r.pose.front}, up ${r.pose.up}, ${r.pose.lengthM} m, ${r.pose.kind}, sure ${Math.round(r.pose.sure * 100)} %${r.pose.sure < 0.5 ? '  <- please look at the picture' : ''}\n  picture: ${r.picture}`);
