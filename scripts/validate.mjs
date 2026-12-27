#!/usr/bin/env node
// Validates a Venoxal job file: { project, assets?, audio? }.  Usage: node scripts/validate.mjs job.json
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { imageryProblems } from './lib/imagery.mjs';
import { geoSpecProblems } from './lib/speccheck.mjs';
import { Library, resolveJobAssets } from './lib/library.mjs';
export function validateJob(job) {
  const errs = [];
  const p = job?.project;
  if (!p || typeof p !== 'object') return ['missing "project" object'];
  if (!(p.duration > 0)) errs.push('project.duration must be > 0 (seconds)');
  if (!Array.isArray(p.tracks)) errs.push('project.tracks must be an array');
  const assets = job.assets ?? {};
  const types = ['video', 'overlay', 'text', 'audio', 'camera'];
  const kinds = ['video', 'overlay', 'text', 'audio'];
  const NO_FILE = ['procedural-shrine', 'procedural-petals', 'procedural-geo', 'procedural-infographic', 'procedural-3d', 'procedural-fx', 'procedural-scene', 'procedural-audio'];
  for (const [i, t] of (p.tracks ?? []).entries()) {
    if (!types.includes(t.type)) errs.push(`tracks[${i}].type "${t.type}" invalid (${types.join('|')})`);
    for (const [j, c] of (t.clips ?? []).entries()) {
      const w = `tracks[${i}].clips[${j}]`;
      if (!kinds.includes(c.kind)) errs.push(`${w}.kind "${c.kind}" invalid`);
      for (const k of ['startTime', 'duration']) if (typeof c[k] !== 'number' || c[k] < 0) errs.push(`${w}.${k} must be number >= 0`);
      if (c.assetId && !assets[c.assetId] && !['asset_shrine_main','asset_petals_vfx'].includes(c.assetId)) errs.push(`${w}.assetId "${c.assetId}" not in assets`);
      if (c.kind === 'text' && !c.textStyle?.content) errs.push(`${w} text clip needs textStyle.content`);
      if (c.startTime + c.duration > p.duration + 0.01) errs.push(`${w} ends after project.duration`);
    }
  }
  for (const [id, a] of Object.entries(assets)) {
    if (a.kind === 'procedural-geo' && a.spec) errs.push(...geoSpecProblems(a.spec, `assets.${id}.spec`));
    if ((a.kind === 'procedural-geo' || a.kind === 'procedural-infographic' || a.kind === 'procedural-3d' || a.kind === 'procedural-fx' || a.kind === 'procedural-scene') && (!a.spec || typeof a.spec !== 'object')) errs.push(`assets.${id} (scene) needs a "spec" object`);
    if ((a.kind === 'video' || a.kind === 'image' || a.kind === 'image-seq') && !a.src && !a.objectUrl && !a.spec?.urls) errs.push(`assets.${id} needs "src" (file path or URL)`);
    if (a.src && /%0?\d*d/.test(a.src)) { if (!fs.existsSync(a.src.replace(/%0?(\d*)d/, (m, n) => String(a.startFrame ?? 0).padStart(Number(n || 0), '0')))) errs.push(`assets.${id}.src: first frame of the sequence not found: ${a.src}`); }
    else if (a.src && !/^https?:|^data:/.test(a.src) && !fs.existsSync(a.src)) errs.push(`assets.${id}.src file not found: ${a.src}`);
  }
  errs.push(...imageryProblems(job));
  for (const [i, a] of (job.audio ?? []).entries()) if (!a.file || !fs.existsSync(a.file)) errs.push(`audio[${i}].file not found: ${a.file}`);
  return errs;
}
if (process.argv[1] === new URL(import.meta.url).pathname) {
  const f = process.argv[2];
  if (!f) { console.error('usage: node scripts/validate.mjs job.json'); process.exit(2); }
  const job = JSON.parse(fs.readFileSync(f, 'utf8'));
  try { resolveJobAssets(job, new Library(path.resolve(path.dirname(new URL(import.meta.url).pathname), '..', 'library'))); } catch (e) { console.error('INVALID:\n- ' + e.message); process.exit(1); }
  const errs = validateJob(job);
  if (errs.length) { console.error('INVALID:\n- ' + errs.join('\n- ')); process.exit(1); }
  console.log('OK');
}
