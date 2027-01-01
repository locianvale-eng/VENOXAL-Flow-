#!/usr/bin/env node
// Post-render video polish: optical vignette + word-highlighted .ass captions + optional -14 LUFS loudness.
//   node scripts/polish.mjs video.mp4 out.mp4 [--job job.json] [--ass out.ass] [--no-vignette] [--loudnorm]
import './lib/brief.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { buildAssSubtitles, extractWordsFromJob, polishVideo } from './lib/polish.mjs';

const argv = process.argv.slice(2);
const flag = (k) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : undefined; };
const has = (k) => argv.includes('--' + k);
const pos = argv.filter((a, i) => !a.startsWith('--') && !['job', 'ass', 'highlight', 'crf'].includes((argv[i - 1] ?? '').replace(/^--/, '')));
const [inMp4, outMp4] = pos;
if (!inMp4 || !outMp4) {
  console.error('usage: polish.mjs <in.mp4> <out.mp4> [--job job.json] [--ass subs.ass] [--highlight #FFD60A] [--no-vignette] [--loudnorm]');
  process.exit(2);
}

let assPath = flag('ass');
const jobFile = flag('job');
if (jobFile) {
  const job = JSON.parse(fs.readFileSync(jobFile, 'utf8'));
  const words = extractWordsFromJob(job);
  if (words.length) {
    const ar = job.project?.exportSettings?.aspectRatio ?? '9:16';
    const [W, H] = ar === '16:9' ? [1920, 1080] : ar === '1:1' ? [1080, 1080] : [1080, 1920];
    assPath ??= `${outMp4}.ass`;
    fs.writeFileSync(assPath, buildAssSubtitles(words, { W, H, highlight: flag('highlight') ?? '#FFD60A' }));
    console.log(`generated ${words.length} word-highlighted ASS cues -> ${path.basename(assPath)}`);
  }
}

polishVideo(inMp4, outMp4, { assPath, vignette: !has('no-vignette'), loudnorm: has('loudnorm'), crf: Number(flag('crf') ?? 18) });
console.log(`polished -> ${outMp4}`);
