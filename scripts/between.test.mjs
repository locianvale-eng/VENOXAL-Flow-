// D2: frames between are made up only where that looks right; where the picture moves fast they are asked for
import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { smearing } from './lib/between.mjs';
import { blenderProgress } from './lib/runs.mjs';
test('calm stretch: nothing is rendered twice; the fast stretch is', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-btw-')), noise = path.join(d, 'n.png');
  spawnSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', "nullsrc=s=1600x960,geq=lum='128+60*sin(X/9+3*sin(Y/31))*cos(Y/13)+50*sin(X/37)*sin(Y/41)':cb=128:cr=128", '-frames:v', '1', noise]);
  // 40 frames: one pixel a frame, then from frame 21 on 34 pixels a frame
  spawnSync('ffmpeg', ['-y', '-v', 'error', '-loop', '1', '-framerate', '30', '-i', noise, '-vf', "crop=270:480:'if(lt(n,20),n,20+(n-20)*34)':'if(lt(n,20),0,(n-20)*11)'", '-frames:v', '40', path.join(d, 'f%04d.png')]);
  const picked = Array.from({ length: 20 }, (_, i) => 1 + i * 2); for (let n = 2; n <= 40; n += 2) fs.rmSync(path.join(d, `f${String(n).padStart(4, '0')}.png`));
  const more = smearing(d, picked); expect(more.filter((n) => n < 18)).toEqual([]); expect(more.filter((n) => n > 23).length).toBeGreaterThan(6);
}, 30000);
test('the watcher says how far Blender is, and counts frames that were there already', () => {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'vf-watch-')), mp4 = path.join(d, 'a.mp4'), fr = mp4 + '.frames', py = path.join(d, 'x.py'); fs.mkdirSync(fr); for (let i = 1; i <= 6; i++) fs.writeFileSync(path.join(fr, `f000${i}.png`), 'x');
  fs.writeFileSync(py, "print('TOTAL 4 10')\nfor i in range(3): print(f'FRAME {i}/4 2.0s', flush=True)\n");
  const r = spawnSync(process.execPath, [path.join(import.meta.dir, 'lib/blenderwatch.mjs'), '4', path.join(fr, 'plan.json'), 'python3', py], { encoding: 'utf8' });
  expect(r.stderr).toMatch(/Blender 75% \(3 of 4 frames\), .*left/); expect(blenderProgress(mp4).total).toBe(10); expect(blenderProgress(mp4).percent).toBe(60);
});
