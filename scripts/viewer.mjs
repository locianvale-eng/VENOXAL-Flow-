#!/usr/bin/env node
// A test viewer who has never seen the script looks at the draft on a phone, without sound, once:
//   node scripts/viewer.mjs job.json [--json]      needs a free GEMINI_API_KEY; one request per draft
// "viewer": true in the story lets make.mjs do it before the render. The pictures of the draft are sent to Google for this (free keys: Google may use them), so it is off by default.
// It answers: what is it about after 3 seconds, where on Earth, which question is open, when would you swipe away and why. A wrong or empty answer marks the scene.
import './lib/brief.mjs';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ask } from './lib/gemini.mjs';
import { readJob } from './lib/jobof.mjs';
import { ASK, frameTimes, judgeViewer } from './lib/viewer.mjs';

const root = path.resolve(import.meta.dirname, '..'), file = process.argv.slice(2).find((a) => !a.startsWith('--')); if (!file) { console.error('usage: node scripts/viewer.mjs job.json|story.json [--json]'); process.exit(2); }
if (!process.env.GEMINI_API_KEY) { console.log('viewer: no GEMINI_API_KEY (free: aistudio.google.com/apikey), the draft was not watched'); process.exit(0); }
const job = readJob(file, root), times = frameTimes(job.project.duration), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'viewer-'));
try {
  const jf = path.join(dir, 'job.json'), sheet = path.join(dir, 'sheet.png'), cols = 5; fs.writeFileSync(jf, JSON.stringify(job));
  const r = spawnSync(process.execPath, [path.join(root, 'scripts/preview.mjs'), jf, sheet, '--at', times.join(','), '--scale', '0.25', '--cols', String(cols)], { encoding: 'utf8', cwd: root }); if (r.status) throw new Error(r.stderr.slice(-300));
  const jpg = path.join(dir, 'sheet.jpg'); spawnSync('ffmpeg', ['-v', 'error', '-y', '-i', sheet, '-q:v', '5', jpg]);
  const a = await ask({ text: ASK(times), images: [{ data: fs.readFileSync(jpg), mime: 'image/jpeg' }], json: true }), l = judgeViewer(a, job);
  if (process.argv.includes('--json')) console.log(JSON.stringify({ answer: a, problems: l }));
  else { console.log(`viewer: ${l.length ? `${l.length} scene(s) not understood` : 'understood everything'}`); console.log(`  after 3 s: ${a.about || '-'}\n  where: ${a.where || '-'}\n  open question: ${a.question || '-'}\n  would swipe at: ${a.swipe_second ?? 'never'}${a.swipe_why ? ` (${a.swipe_why})` : ''}`); for (const x of l) console.log(`✖ scene ${x.scene}: ${x.text}`); }
} catch (e) { console.log(`viewer: not watched, ${e.message}`); } finally { fs.rmSync(dir, { recursive: true, force: true }); }
