#!/usr/bin/env node
// Fast 3D/Blender render & video QA (low-token output <=15 lines).
// Usage: node scripts/blender-qa.mjs <frames_dir|image.png|video.mp4> [--fps 24] [--static] [--json]
import { inspectBlenderOutput } from './lib/blenderqa.mjs';

const argv = process.argv.slice(2);
const pos = [];
let fps;
let expectMotion = true;
let asJson = false;

for (let i = 0; i < argv.length; i++) {
  const a = argv[i];
  if (a === '--json') asJson = true;
  else if (a === '--static') expectMotion = false;
  else if (a === '--fps' && argv[i + 1]) fps = Number(argv[++i]);
  else if (!a.startsWith('--')) pos.push(a);
}

const target = pos[0];
if (!target) {
  console.error('usage: node scripts/blender-qa.mjs <frames_dir|image.png|video.mp4> [--fps 24] [--static] [--json]');
  process.exit(2);
}

try {
  const res = await inspectBlenderOutput(target, { ...(fps ? { fps } : {}), expectMotion });
  if (asJson) {
    console.log(JSON.stringify(res, null, 2));
  } else if (!res.problems.length) {
    console.log(`BLENDER QA OK (${res.summary.frames} frame(s), 0 issues)`);
  } else {
    for (const p of res.problems.slice(0, 12)) {
      console.log(`${p.level === 'bad' ? 'FAIL' : 'WARN'} [${p.kind}] ${p.text}`);
    }
    if (res.problems.length > 12) console.log(`... +${res.problems.length - 12} more issues`);
    console.log(`BLENDER QA ${res.ok ? 'PASS' : 'FAIL'}: ${res.summary.bad} error(s), ${res.summary.notes} note(s) across ${res.summary.frames} frame(s)`);
  }
  process.exit(res.ok ? 0 : 1);
} catch (e) {
  console.error(`BLENDER QA ERROR: ${e.message}`);
  process.exit(1);
}
