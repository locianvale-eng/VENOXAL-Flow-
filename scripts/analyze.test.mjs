import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { analyze, compare, report, sheet } from './analyze.mjs';
import { rhythmPlan, wordFacts } from './lib/videoAnalysis.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-antest-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));

const make = (name, args) => { const f = path.join(dir, name); execFileSync('ffmpeg', ['-v', 'error', '-y', ...args, '-pix_fmt', 'yuv420p', '-preset', 'ultrafast', f]); return f; };

test('finds a hard cut, a dissolve, a still picture and silence', { timeout: 60_000 }, async () => {
  // 0-2 s moving pattern, cut, 2-5 s colour bars standing still, 0.5 s dissolve at 4.5, moving fractal until 7.5 s; tone only in the first 3 s
  const f = make('a.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=270x480:r=30:d=2', '-f', 'lavfi', '-i', 'smptebars=s=270x480:r=30:d=3', '-f', 'lavfi', '-i', 'mandelbrot=s=270x480:r=30:end_scale=0.1', '-f', 'lavfi', '-i', 'sine=440:d=3',
    '-filter_complex', '[2:v]trim=duration=3,setpts=PTS-STARTPTS,settb=1/30,format=yuv420p[m];[1:v]settb=1/30,format=yuv420p[b];[b][m]xfade=duration=0.5:offset=2.5[bm];[0:v]format=yuv420p,settb=1/30[t];[t][bm]concat=n=2:v=1[v];[3:a]apad=whole_dur=7.5[s]', '-map', '[v]', '-map', '[s]']);
  const a = await analyze(f);
  assert.equal(a.cuts.length, 2, `cuts: ${a.cuts}`);
  assert.ok(Math.abs(a.cuts[0] - 2) < 0.12); assert.ok(Math.abs(a.cuts[1] - 4.75) < 0.25, `dissolve at ${a.cuts[1]}`);
  assert.equal(a.frozen.length, 1); assert.ok(Math.abs(a.frozen[0][0] - 2) < 0.2);
  assert.ok(a.sound.silent.some(([x, y]) => Math.abs(x - 3) < 0.2 && y > 7)); assert.equal(a.vertical, true);
  assert.match(report(a), /Shots: 3/); assert.match(compare(a, a), /typical shot/);
  sheet(f, a, path.join(dir, 's.jpg')); assert.ok(fs.statSync(path.join(dir, 's.jpg')).size > 5000);
});

test('one steady camera move is not a cut, and a video without sound works', { timeout: 60_000 }, async () => {
  const a = await analyze(make('b.mp4', ['-f', 'lavfi', '-i', 'testsrc2=s=960x480:r=30:d=4', '-vf', "crop=270:480:x='150*t':y=0"]));
  assert.deepEqual(a.cuts, []); assert.equal(a.sound, null); assert.ok(a.remarks.some((x) => /no sound/.test(x.text)));
});

test('the rhythm plan keeps the length and joins very short shots', () => {
  const p = rhythmPlan({ duration: 10, shots: { lengths: [0.5, 0.5, 3, 5.5, 0.5] } });
  assert.equal(p.length, 2); assert.equal(+p.reduce((n, x) => n + x.seconds, 0).toFixed(2), 10);
  assert.equal(wordFacts([{ word: 'Why', start: 0, end: 0.3 }, { word: 'now?', start: 0.4, end: 0.8 }], 2).questions, 1);
});
