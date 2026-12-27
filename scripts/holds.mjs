#!/usr/bin/env node
// Will a viewer stay, and watch again? Said before the render:
//   node scripts/holds.mjs job.json [--note]      (story.json works too)
// - tension: the questions marked with "opens" / "closes" (tension.mjs)   - loop: does the last line lead into the first one (replay.mjs)
// - repeats: opening, camera, colours, music, transitions, stickers, last line of the last five videos (used.mjs)
// make.mjs runs it by itself; --note writes the finished video into library/used.json. "holdCheck": false in the story switches it off.
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { readJob } from './lib/jobof.mjs';
import { loopCheck } from './lib/replay.mjs';
import { drawTension, judgeTension } from './lib/tension.mjs';
import { LAST, marksOf, noteUsed, others, readUsed, repeats, usedFile } from './lib/used.mjs';

const root = path.resolve(import.meta.dirname, '..');
export function holds(job, history) {
  const total = job.project?.duration ?? 0, lines = (job.scenes ?? []).map((s) => s.narration), out = []; if (job.questions) for (const t of judgeTension(job.questions, total)) out.push({ part: 'tension', text: t });
  const spoken = lines.filter((l) => String(l ?? '').trim()); if (spoken.length > 1) { const l = loopCheck(spoken); if (!l.ok) out.push({ part: 'loop', text: l.why }); }
  for (const r of repeats(marksOf(job), history)) out.push({ part: 'repeats', text: r.text }); return out;
}
if (process.argv[1]?.endsWith('holds.mjs')) {
  const file = process.argv.slice(2).find((a) => !a.startsWith('--')); if (!file) { console.error('usage: node scripts/holds.mjs job.json|story.json [--note]'); process.exit(2); }
  const job = readJob(file, root), used = usedFile(root), title = job.project?.title ?? path.basename(file);
  if (process.argv.includes('--note')) { noteUsed(used, title, marksOf(job)); console.log(`noted for the next videos: ${path.relative(root, used)}`); process.exit(0); }
  const history = others(readUsed(used), title), l = holds(job, history); console.log(`hold check: ${l.length ? `${l.length} to think about` : 'fine'}${job.questions ? '' : ' (no "opens"/"closes" in the story, so the tension was not checked)'}${history.length ? `, compared with ${Math.min(LAST, history.length)} earlier videos` : ''}`);
  if (job.questions) console.log(drawTension(job.questions, job.project.duration).join('\n')); for (const x of l) console.log(`✖ ${x.part}: ${x.text}`);
}
