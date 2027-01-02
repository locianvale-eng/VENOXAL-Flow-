#!/usr/bin/env node
/**
 * VENOXAL Video Director Helper. It looks into Venoxal-story-vault first, then at its own presets:
 *   node scripts/director.mjs                             ideas and ready stories of the vault, then the presets
 *   node scripts/director.mjs "bridge to alaska"          what the vault has about it: ready story, or hook and facts
 *   node scripts/director.mjs check <story.json>
 *   node scripts/director.mjs scaffold <ggt-pro|knowledgia-pro|city-zoom|volcano-island> --place "Los Angeles" --out my-story.json [--title "..."]
 *
 * Audits a story for GeoGlobeTales / Knowledgia quality, Blender CPU photorealism,
 * 3D city zoom, dynamic scene diversity, and YouTube Shorts readiness.
 */
import fs from 'node:fs';
import path from 'node:path';
import { repoDir, workspace } from './lib/repos.mjs';
import { openVault, searchVault, vaultStory } from './lib/vault.mjs';

const root = path.resolve(import.meta.dirname, '..');
const argv = process.argv.slice(2);
const cmd = argv[0];
const flag = (n, def) => {
  const i = argv.indexOf('--' + n);
  return i >= 0 && argv[i + 1] ? argv[i + 1] : def;
};

if (cmd === 'check') {
  const file = argv[1];
  if (!file || !fs.existsSync(file)) {
    console.error('usage: node scripts/director.mjs check <story.json>');
    process.exit(2);
  }
  const st = JSON.parse(fs.readFileSync(file, 'utf8'));
  const scenes = st.scenes ?? [];
  const tips = [];
  const ok = [];

  if (st.natural === true) ok.push('natural camera motion enabled');
  else tips.push('Add `"natural": true` and `"robotCheck": true` so maps never look robotic.');

  if (st.upload?.title && st.upload.title.length >= 60) {
    tips.push(`Shorten upload.title (${st.upload.title.length} chars) under 60 characters for mobile YouTube Shorts.`);
  } else if (st.upload?.title) {
    ok.push(`upload.title compact (${st.upload.title.length} chars)`);
  }

  if (!Array.isArray(st.sources) || !st.sources.length) {
    tips.push('Add top-level `"sources": ["..."]` for documentary credibility & clean upload.txt.');
  } else {
    ok.push(`${st.sources.length} source(s) listed`);
  }

  const uses = scenes.map((s) => s.use ?? s.visual?.type ?? 'map');
  const has3d = uses.some((u) => /^(shot\.(?!cutout)|cut\.|film\.)|blender/.test(u));
  if (!has3d) {
    tips.push('All scenes are 2D/WebGL maps: upgrade key moments with `film.flight` (10x faster 3D satellite + DEM), `cut.volcano`, `shot.ship`, or `shot.city` (real 3D OSM buildings).');
  } else {
    ok.push(`includes 3D/film scenes (${uses.filter((u) => /^(shot\.(?!cutout)|cut\.|film\.)|blender/.test(u)).join(', ')})`);
  }

  scenes.forEach((s, i) => {
    const idx = i + 1;
    if (s.visual?.type === 'blender') {
      const res = s.visual.res ?? st.resolution ?? (st.quality === 'fine' ? '576x1024' : '540x960');
      if (String(res).startsWith('540')) {
        tips.push(`Scene ${idx}: Blender res is ${res}; write "quality": "fine" into the story (576x1024, 8 samples, scaled up sharp to 1080x1920).`);
      }
      for (const o of s.visual.spec?.objects ?? []) {
        if (o.kind === 'terrain' && (!o.segments || o.segments < 180)) {
          tips.push(`Scene ${idx}: Terrain has low segments (${o.segments ?? 128}); set segments>=200 and style:"volcano" or realistic cliff bump.`);
        }
      }
    }
    const text = `${s.narration ?? ''} ${s.say ?? ''}`;
    if (/\b(Los Angeles|New York|Tokyo|London|Paris|Dubai|Mumbai|Delhi|Istanbul|Rome|Chicago|Singapore)\b/i.test(text) && !uses.some((u) => u === 'shot.city')) {
      tips.push(`Scene ${idx} mentions a major city: consider adding a \`{"use":"shot.city","place":"...","time":"sunset"}\` 3D OSM building dive!`);
    }
  });

  console.log(`Director audit for ${path.basename(file)} (${scenes.length} scenes):`);
  for (const x of ok) console.log(`  ✓ ${x}`);
  for (const t of tips) console.log(`  → ${t}`);
  if (!tips.length) console.log('  READY: high visual diversity, 3D realism, and YouTube checklist look solid.');
  process.exit(0);
}

const templates = () => {
  console.log('Available low-token presets (npm run director -- scaffold <preset> --out story.json):');
  console.log('  ggt-pro          GeoGlobeTales style: EOX 3D satellite flight + volcano cutaway + dark rival map');
  console.log('  knowledgia-pro   Knowledgia style: historical map highlights + ship route + castle/city dive');
  console.log('  city-zoom        3D Earth -> real OpenStreetMap 3D city buildings (Los Angeles, Tokyo, Paris...)');
  console.log('  ocean-storm      Real 3D Gerstner ocean swells + crest whitecaps + ship + EOX satellite flight');
  console.log('  us-india-bridge  What-If viral story: 13,000 km Ocean Bridge + 3D waves + ship + tectonic science');
};
if (cmd === 'templates') {
  templates();
  process.exit(0);
}

const NO_VAULT = 'Venoxal-story-vault is not on this computer (npm run repos -- vault fetches it).';
if (cmd === 'vault' || !cmd) {
  const v = openVault();
  if (!v && !cmd) { console.log(NO_VAULT); templates(); process.exit(0); }
  if (!v) {
    console.error('Venoxal-story-vault is not on this computer: npm run repos -- vault');
    process.exit(1);
  }
  console.log(`Venoxal Story Vault (${v.ideas.length} high-retention What-If concepts):`);
  for (const it of v.ideas) {
    console.log(`  - ${it.id}: ${it.title}${it.blueprint ? ` [READY: scaffold ${it.id}]` : ''}`);
  }
  if (!cmd) templates();
  process.exit(0);
}

if (cmd === 'workspace') {
  console.log('Venoxal repositories (npm run repos fetches and tests them):');
  for (const [k, info] of Object.entries(workspace())) console.log(`  [${repoDir(k) ? 'OK' : 'MISSING'}] ${k}: ${info.repo} -> ${info.role}`);
  process.exit(0);
}

if (cmd === 'scaffold') {
  const words = []; for (const a of argv.slice(1)) { if (a.startsWith('--')) break; words.push(a); }
  const preset = words.join(' ') || 'ggt-pro';
  const map = {
    'ggt-pro': 'examples/story-ggt-pro.json',
    'knowledgia-pro': 'examples/story-knowledgia-pro.json',
    'city-zoom': 'examples/story-earth-city-zoom.json',
    'volcano-island': 'examples/story-ggt-pro.json',
    'ocean-storm': 'examples/story-ocean-storm.json',
    'us-india-bridge': 'examples/story-us-india-bridge.json',
  };
  const vault = openVault(), same = vault?.ideas.find((i) => i.id === preset), ready = map[preset] && !same ? null : vaultStory(preset, vault);   // the vault comes first; the name of a preset means the preset, unless the vault has a story of that very name
  const srcRel = ready?.file ?? map[preset];
  if (!srcRel) {
    const near = searchVault(preset, vault)[0]; if (!vault) console.error(NO_VAULT);
    console.error(near ? `The vault has the idea "${near.title}", but no ready story yet: npm run director -- "${near.id}" shows hook and facts.` : `No story "${preset}" in the vault.`); console.error(`Presets: ${Object.keys(map).join(', ')}`);
    process.exit(2);
  }
  const tpl = JSON.parse(fs.readFileSync(path.resolve(root, srcRel), 'utf8'));
  const place = flag('place', null);
  const title = flag('title', null);
  const out = flag('out', null);
  if (title) {
    tpl.title = title;
    tpl.upload = { ...(tpl.upload ?? {}), title: `${title} #shorts`.slice(0, 59) };
  }
  if (place) {
    for (const s of tpl.scenes ?? []) {
      if (s.place) s.place = place;
      if (s.places) s.places = [place];
      if (s.use === 'map.flight' && Array.isArray(s.keys)) {
        s.keys = s.keys.map((k, kIdx) => (kIdx > 0 && k.place ? { ...k, place } : k));
      }
      if (s.use === 'end.pullback') s.place = place;
    }
  }
  if (Array.isArray(tpl.scenes) && !tpl.vehicles) { const { title: t, ...rest } = tpl; for (const k of Object.keys(tpl)) delete tpl[k]; Object.assign(tpl, { title: t, vehicles: 'real', trees: 'flat', quality: 'fine', earth: 'fine', cities: '3d', ...rest }); }   // a new story gets the realistic vehicles
  const json = JSON.stringify(tpl, null, 2) + '\n';
  if (out) {
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, json);
    console.log(`wrote ${out} (${ready ? `from the vault: ${ready.idea.title}` : `preset: ${preset}`}${place ? `, place: ${place}` : ''})`);
  } else {
    process.stdout.write(json);
  }
  process.exit(0);
}

if (!cmd.startsWith('-')) {   // plain words: what does the vault know about it?
  const text = argv.filter((a) => !a.startsWith('--')).join(' '), v = openVault(), list = searchVault(text, v).slice(0, 3);
  if (!v) console.log(NO_VAULT);
  for (const i of list) {
    console.log(`${i.title}\n  hook: ${i.hook}`);
    for (const f of (i.science ?? []).slice(0, 3)) console.log(`  fact: ${f}`);
    console.log(i.blueprint ? `  READY: npm run director -- scaffold ${i.id} --out <folder>/story.json` : `  no story yet. Needed: ${(i.assets_needed ?? []).join(', ') || '-'}   (check the facts, write script.txt, then npm run video)`);
  }
  if (!list.length) { console.log(`The vault has nothing about "${text}". Presets to start from:`); templates(); }
  process.exit(0);
}
console.error('usage:\n  node scripts/director.mjs "<words>"\n  node scripts/director.mjs templates\n  node scripts/director.mjs vault\n  node scripts/director.mjs workspace\n  node scripts/director.mjs check <story.json>\n  node scripts/director.mjs scaffold <ggt-pro|knowledgia-pro|city-zoom|ocean-storm|us-india-bridge> [--place "Los Angeles"] [--title "..."] [--out file.json]');
process.exit(2);
