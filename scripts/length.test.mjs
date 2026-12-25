import { expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
const root = path.resolve(import.meta.dirname, '..'), dir = fs.mkdtempSync(path.join(os.tmpdir(), 'len-'));
let n = 0;
const job = (story) => { const f = path.join(dir, `${n++}.json`); fs.writeFileSync(f, JSON.stringify({ title: 't', aspect: '9:16', captions: false, sfx: false, ...story })); const r = spawnSync('node', ['scripts/story.mjs', f, `${f}.job.json`], { cwd: root, encoding: 'utf8' }); if (r.status) throw new Error(r.stderr); const j = JSON.parse(fs.readFileSync(`${f}.job.json`, 'utf8')); return { total: j.project.duration, starts: j.scenes.map((s) => s.start), out: r.stdout }; };
const bg = (duration, narration) => ({ duration, ...(narration ? { narration } : {}), visual: { type: 'title', text: 'x' } });
const wav = (sec) => { const f = path.join(dir, `v${sec}.wav`); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=300:duration=${sec}`, f]); return f; };

test('fix C4: fixed durations: the video is exactly their sum', () => {
  expect(job({ scenes: [bg(3)] }).total).toBe(3);
  expect(job({ scenes: [bg(1.5), bg(2, 'Short words.'), bg(2.5, 'This text would take much longer than two and a half seconds to say, but the scene is fixed.')] })).toMatchObject({ total: 6, starts: [0, 1.5, 3.5] });
  expect(job({ voice: wav(46.7), scenes: [bg(47.43)] }).total).toBe(47.43);
}, 30000);
test('a tail only when asked for or when the text sets the length; the voice is never cut off', () => {
  expect(job({ tail: 1, scenes: [bg(3)] }).total).toBe(4); expect(job({ scenes: [{ narration: 'Some words here.', visual: { type: 'title', text: 'x' } }] }).total).toBeCloseTo(1.7, 1);
  const r = job({ voice: wav(4), scenes: [bg(3)] }); expect(r.total).toBeCloseTo(4.1, 1); expect(r.out).toContain('longer "duration"');
}, 30000);
test('loop: no held end either', () => { expect(job({ loop: true, scenes: [{ narration: 'Some words here.', visual: { type: 'title', text: 'x' } }] }).total).toBeCloseTo(1.2, 1); });
