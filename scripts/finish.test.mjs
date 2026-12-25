import { test, expect } from 'bun:test';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { openJob, root } from './lib/renderer.mjs';
import { segmentHash } from './lib/segcache.mjs';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'finish-')), cube = path.join(dir, 'grey.cube');
const make = (extra, name) => { const f = path.join(dir, `${name}.json`), o = path.join(dir, `${name}.job.json`); fs.writeFileSync(f, JSON.stringify({ title: 't', aspect: '9:16', music: false, captions: false, scenes: [{ use: 'chart.bars', title: 'Exports', items: [{ label: 'UAE', value: 35 }, { label: 'Oman', value: 12 }], duration: 3 }], ...extra })); const r = spawnSync('node', [path.join(root, 'scripts/story.mjs'), f, o], { encoding: 'utf8' }); return r.status ? r.stdout + r.stderr : JSON.parse(fs.readFileSync(o)); };
const pixels = (png) => { const f = path.join(dir, 'x.png'); fs.writeFileSync(f, png); return spawnSync('ffmpeg', ['-v', 'error', '-i', f, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: 1 << 28 }).stdout; };

test('finish: same frame twice, texts as before, colours by the table', async () => {
  const rows = []; for (let i = 0; i < 8; i++) { const g = (0.3 * (i & 1) + 0.59 * ((i >> 1) & 1) + 0.11 * (i >> 2)).toFixed(4); rows.push(`${g} ${g} ${g}`); } fs.writeFileSync(cube, `LUT_3D_SIZE 2\n${rows.join('\n')}\n`);
  const shot = async (job, ...t) => { const J = await openJob(job, { scale: 0.5 }), out = []; for (const x of t) out.push(pixels(await J.frame(x))); await J.close(); return out; };
  const plain = (await shot(make({}, 'a'), 2.4))[0], [one, , again] = await shot(make({ finish: 'cinematic' }, 'b'), 2.4, 1, 2.4), grey = (await shot(make({ lut: cube }, 'c'), 2.4))[0];
  expect(Buffer.compare(one, again)).toBe(0); expect(Buffer.compare(one, plain)).not.toBe(0);
  let white = 0, kept = 0, colour = 0, was = 0; for (let i = 0; i < plain.length; i += 3) { if (Math.min(plain[i], plain[i + 1], plain[i + 2]) > 225) { white++; if ([0, 1, 2].every((k) => Math.abs(one[i + k] - plain[i + k]) < 4)) kept++; } const s = (p) => Math.max(p[i], p[i + 1], p[i + 2]) - Math.min(p[i], p[i + 1], p[i + 2]) > 60; if (s(plain)) was++; if (s(grey)) colour++; }
  expect(white).toBeGreaterThan(200); expect(kept / white).toBeGreaterThan(0.97); expect(was).toBeGreaterThan(2000); expect(colour).toBeLessThan(was * 0.2);
}, 120000);
test('finish: a wrong name or a missing table stops with a message; a changed table renders again', () => {
  expect(make({ finish: 'sepia' }, 'd')).toContain('cinematic, clean, documentary'); expect(make({ lut: 'nowhere.cube' }, 'e')).toContain('nowhere.cube');
  const j = make({ lut: cube }, 'f'), a = segmentHash(j, 0, 3); fs.appendFileSync(cube, '# changed\n'); expect(segmentHash(j, 0, 3)).not.toBe(a);
}, 60000);
