#!/usr/bin/env node
// Keeps something good of a video for all next videos. Nothing is pushed without a yes of the owner.
//   npm run keep                                        what can be kept, and what waits for a push
//   npm run keep -- got-mint-attack-helicopter          a model, sound, music, sky -> Venoxal-3d-library (several ids are fine)
//   npm run keep -- my.falling-coins                    a scene made with save-scene.mjs -> Venoxal-3d-library
//   npm run keep -- video/story.json --scene 4 --name falling-coins    one scene of a story, as it is
//   npm run keep -- video/story.json [--name bridge]    a finished story, with its models and sounds -> Venoxal-story-vault
//   npm run keep -- --push                              shows what would go to GitHub; --push --yes only after the owner said yes
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { blueprintOf, keepItem, keepScene, keepStory, keptItems, keptScenes, KEPT_TYPES, libraryDir } from './lib/kept.mjs';
import { Library } from './lib/library.mjs';
import { CODE_DIR, ownScenes, template } from './lib/ownscenes.mjs';
import { repoDir } from './lib/repos.mjs';

const argv = process.argv.slice(2), VALUE = ['--scene', '--name', '--what'], has = (k) => argv.includes(k), val = (k) => { const i = argv.indexOf(k); return i < 0 ? undefined : argv[i + 1]; }, names = argv.filter((a, i) => !a.startsWith('--') && !VALUE.includes(argv[i - 1])), die = (m) => { console.error(m); process.exit(1); };
const lib = new Library(path.resolve(import.meta.dirname, '../library')), dir = libraryDir(), vault = repoDir('vault'), PATHS = [[dir, 'Venoxal-3d-library', ['assets/kept']], [vault, 'Venoxal-story-vault', ['blueprints', 'ideas.json']]].filter(([d]) => d && fs.existsSync(path.join(d, '.git')));
const git = (d, ...a) => { const r = spawnSync('git', ['-C', d, ...a], { encoding: 'utf8' }); if (r.status !== 0) throw new Error(`git ${a[0]}: ${(r.stderr || r.stdout).trim().split('\n').at(-1)}`); return r.stdout.replace(/\n$/, ''); };
/** files that are kept here but not committed, with their size */
const waiting = () => PATHS.map(([d, name, paths]) => ({ d, name, paths: paths.filter((p) => fs.existsSync(path.join(d, p))), files: git(d, 'status', '--porcelain', '-uall', '--', ...paths).split('\n').filter(Boolean).map((l) => l.slice(3).replace(/^"|"$/g, '')) })).filter((r) => r.files.length);
const mb = (d, files) => `${(files.reduce((n, f) => n + (fs.existsSync(path.join(d, f)) ? fs.statSync(path.join(d, f)).size : 0), 0) / 1e6).toFixed(1)} MB`;
const branchOf = (d) => { const b = spawnSync('git', ['-C', d, 'symbolic-ref', '--short', '-q', 'HEAD'], { encoding: 'utf8' }).stdout.trim(); return b && !/^(main|master)$/.test(b) ? b : null; };
const tell = () => { for (const w of waiting()) console.log(`waits for a push: ${w.name}, ${w.files.length} files, ${mb(w.d, w.files)}`); };

try {
  if (has('--push')) {
    const all = waiting(); if (!all.length) { console.log('Nothing waits for a push.'); process.exit(0); }
    for (const w of all) {
      const on = branchOf(w.d) ?? `keep-${new Date().toISOString().slice(0, 10)}`; console.log(`${w.name}, branch ${on} (never main), ${mb(w.d, w.files)}:\n${w.files.slice(0, 8).map((f) => `  ${f}`).join('\n')}${w.files.length > 8 ? `\n  and ${w.files.length - 8} more` : ''}`); if (!has('--yes')) continue;
      if (!branchOf(w.d)) git(w.d, 'switch', '-q', ...(spawnSync('git', ['-C', w.d, 'rev-parse', '-q', '--verify', on]).status === 0 ? [on] : ['-c', on]));
      git(w.d, 'add', '--', ...w.paths); git(w.d, 'commit', '-q', '-m', `Keep ${w.files.length} files of a video for the next ones`, '--', ...w.paths); git(w.d, 'push', '-q', '-u', 'origin', on); console.log(`pushed. Other computers and new chats have it once this branch is merged.`);
    }
    if (!has('--yes')) console.log('NOT pushed. Ask the owner first. After the yes: npm run keep -- --push --yes'); process.exit(0);
  }
  if (!names.length) {
    const had = new Set([...keptItems(dir).map((i) => i.id), ...(dir ? JSON.parse(fs.readFileSync(path.join(dir, 'assets/index.json'), 'utf8')).items.map((i) => i.id) : [])]), can = [...lib.items.filter((i) => !i.starter && KEPT_TYPES.includes(i.type) && i.byName && !had.has(i.id)).map((i) => i.id), ...Object.keys(ownScenes()).filter((n) => !keptScenes(dir)[n])];
    console.log(can.length ? `can be kept (npm run keep -- <id>):\n${can.slice(-10).join('\n')}${can.length > 10 ? `\nand ${can.length - 10} older ones` : ''}` : 'Nothing new to keep. A story: npm run keep -- <folder>/story.json'); tell(); process.exit(0);
  }
  const out = (id, state) => console.log(state === 'same' ? `${id}: is kept already` : `kept: ${id}`), withAll = (ids, scenes) => { for (const id of ids) try { out(id, keepItem(lib, id, dir)); } catch (e) { console.log(`not kept: ${e.message}`); } for (const s of scenes) scene(s); };
  function scene(use) { const o = ownScenes()[use]; if (!o) throw new Error(`there is no scene "${use}". There are: ${Object.keys(ownScenes()).join(', ') || 'none'}`); const n = use.slice(3), code = o.code ?? (o.scene?.visual?.spec?.film === 'own' ? path.join(CODE_DIR, `${o.scene.visual.spec.script}.py`) : null), bp = blueprintOf(o.scene, lib); withAll(bp.needs, bp.scenes); if (bp.lost.length) throw new Error(`${use} needs files of this computer: ${bp.lost.join(', ')}. Bring them into the library first`); keepScene(n, { ...o, scene: bp.story }, code, dir); out(use, 'kept'); }
  for (const n of names) {
    const file = fs.existsSync(n) && fs.statSync(n).isDirectory() ? path.join(n, 'story.json') : n;
    if (n.startsWith('my.')) scene(n);
    else if (/\.json$/.test(file) && fs.existsSync(file)) {
      const story = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (val('--scene')) {
        const s = story.scenes?.[Number(val('--scene')) - 1], name = val('--name'); if (!s) throw new Error(`${file} has no scene ${val('--scene')} (it has ${story.scenes?.length ?? 0})`); if (!/^[a-z0-9][a-z0-9-]{1,40}$/.test(name ?? '')) throw new Error('give the scene a name: --name falling-coins'); if (ownScenes()[`my.${name}`] && !has('--replace')) throw new Error(`"my.${name}" is there already. Another name, or --replace`);
        const bp = blueprintOf(template(s, {}), lib); if (bp.lost.length) throw new Error(`scene ${val('--scene')} needs files of this computer: ${bp.lost.join(', ')}. Bring them into the library first`); withAll(bp.needs, bp.scenes); keepScene(name, { what: val('--what') ?? name.replace(/-/g, ' '), fields: {}, scene: bp.story }, null, dir); out(`my.${name}`, 'kept');
      } else {
        if (!vault) throw new Error('Venoxal-story-vault is not on this computer: npm run repos -- vault'); if (!Array.isArray(story.scenes) || !story.scenes.length) throw new Error(`${file} is no story: it has no scenes`);
        const bp = blueprintOf(story, lib), r = keepStory(bp.story, vault, { ...(val('--name') ? { id: val('--name') } : {}), replace: has('--replace') }); withAll(bp.needs, bp.scenes); out(`story ${r.id}`, r.state); if (bp.lost.length) console.log(`these files stay on this computer, the next video needs its own: ${bp.lost.join(', ')}`); console.log(`next time: npm run director -- scaffold ${r.id} --out <folder>/story.json`);
      }
    } else out(n, keepItem(lib, n, dir));
  }
  tell(); console.log('Nothing was pushed. Ask the owner, then: npm run keep -- --push');
} catch (e) { die(e.message); }
