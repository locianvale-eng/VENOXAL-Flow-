#!/usr/bin/env node
// Captions on a text, a model or a spoken place? They are moved before the render, one height per scene. What cannot be repaired is listed now, not after the render.
//   node scripts/fixlook.mjs job.json [--work dir] [--check]     --check = only look, change nothing
// Changes the height of the captions in the job file. make.mjs runs it before the render. Off for a story: "lookCheck": false
// The notes stay in <work>/lookfix.json: the same pictures need no second look, and look.mjs --frames uses them after the render.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { captionClips, fixLook, pictureKey } from './lib/lookfix.mjs';
import { openJob, root } from './lib/renderer.mjs';

const args = process.argv.slice(2), at = args.indexOf('--work'), file = args.find((a, i) => !a.startsWith('--') && (at < 0 || i !== at + 1)), check = args.includes('--check');
if (!file) { console.error('usage: fixlook.mjs job.json [--work dir] [--check]'); process.exit(2); }
const job = JSON.parse(fs.readFileSync(file, 'utf8')), notes = path.join(at >= 0 ? args[at + 1] : path.dirname(path.resolve(file)), 'lookfix.json');
const heights = () => captionClips(job).map((c) => c.textStyle.y), say = (r) => {
  console.log(`captions: ${r.found} thing(s) on each other at first, ${r.left.length} now${r.moved.length ? `, moved in scene ${r.moved.map((m) => m.scene).join(', ')}` : ''}`);
  for (const p of r.left.slice(0, 12)) console.log(`✖ ${p.t.toFixed(1)} s  ${p.text}`);
};
const write = () => fs.writeFileSync(file, JSON.stringify(job, null, 2));
try {
  const J = await openJob(job, { scale: 0.25 });   // builds the app when needed, so the key below knows the build
  try {
    const key = pictureKey(job, root); let old = null; try { old = JSON.parse(fs.readFileSync(notes, 'utf8')); } catch { /* first time */ }
    if (!check && old && (old.from === key || old.key === key)) { if (old.from === key && old.heights) { captionClips(job).forEach((c, i) => { c.textStyle.y = old.heights[i]; }); if (old.moved.length) write(); } say(old); }
    else {
      // the captions are given to the page anew before each look: their height may have changed
      const look = async (times) => { const y = heights(), out = []; await J.page.evaluate((h) => window.venoxal.captionHeights(h), y); for (let k = 0; k < times.length; k += 20) out.push(...(await J.page.evaluate((t) => window.venoxal.look(t), times.slice(k, k + 20)))); return out; };
      const r = await fixLook(job, look, { portrait: J.info.height > J.info.width });
      if (check) say(r); else { if (r.moved.length) write();
        fs.mkdirSync(path.dirname(notes), { recursive: true }); fs.writeFileSync(notes, JSON.stringify({ from: key, key: pictureKey(job, root), heights: heights(), width: J.info.width, height: J.info.height, ...r })); say(r); }
    }
  } finally { await J.close(); }
} catch (e) { console.log(`captions: not checked (${e.message.split('\n')[0]})`); }
