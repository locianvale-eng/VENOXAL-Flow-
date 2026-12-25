import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { Library } from './lib/library.mjs';
import { checkMusic, marksOf, moodPool, planMusic } from './lib/music.mjs';

const lib = () => {
  const l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-')));
  const add = (id, mood, d, quiet) => { const file = `media/music/${id}.wav`; fs.mkdirSync(path.join(l.root, 'media/music'), { recursive: true }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=220:duration=${d}`, '-ar', '8000', '-af', `volume='if(lt(t,${quiet}),0.05,0.8)':eval=frame`, path.join(l.root, file)]); l.add({ id, type: 'audio', title: id, file, license: 'by', source: 't', source_url: 'https://x/y', creator: 'K', attribution: id, tags: ['music', mood], duration: d }); };
  add('slow', 'tension_dark', 60, 0); add('rise', 'dramatic_orchestral', 50, 20); add('flat', 'dramatic_orchestral', 30, 0); return l;
};
const plan = (l, parts, o = {}) => planMusic({ lib: l, parts, total: 40, timeOf: (v) => (typeof v === 'object' ? v.t : [0, 8, 16, 25, 33][v - 1]), ...o });

test('marks: the drop is where the track gets loud and stays loud', () => {
  const R = 8000, b = Buffer.alloc(R * 40 * 2); for (let i = 0; i < R * 40; i++) b.writeInt16LE(Math.round(Math.sin(i * 0.2) * (i < R * 15 ? 1500 : 20000)), i * 2);
  const m = marksOf(b, R); expect(Math.abs(m.drop - 15)).toBeLessThan(0.6); expect(m.lift).toBeGreaterThan(10); expect(m.build).toBeLessThan(m.drop);
});
test('plain mood words find the folders of a music pack', () => { const l = lib(); expect(moodPool(l, 'tense').map((i) => i.id)).toEqual(['slow']); expect(moodPool(l, 'epic').map((i) => i.id).sort()).toEqual(['flat', 'rise']); expect(moodPool(l, 'dramatic_orchestral').length).toBe(2); });
test('"auto" is a mood that always works, a wrong mood is named before anything is rendered', () => { const l = lib(); expect(checkMusic(l, 'auto')).toBe(''); expect(checkMusic(l, 'polka')).toMatch(/Moods in the library: .*tension-dark/); expect(checkMusic(l, { library: 'gone' })).toMatch(/not found/); });
test('two tracks: cross-faded, and the drop of the second falls on the reveal', () => {
  const l = lib(), [a, b] = plan(l, [{ mood: 'tense' }, { mood: 'epic', at: 4, drop: 5 }]);
  expect(a).toMatchObject({ id: 'slow', start: 0 }); expect(b.id).toBe('rise'); expect(a.start + a.duration).toBeGreaterThan(b.start);
  expect(Math.abs(b.start + (20 - (b.offset ?? 0)) - 33)).toBeLessThan(0.6);
});
test('clear words when a mood or a beginning is missing; automatic music stays quiet instead', () => {
  const l = lib(); expect(() => plan(l, [{ mood: 'happy' }])).toThrow(/tension-dark/); expect(plan(l, [{ mood: 'happy', auto: true }])).toEqual([]); expect(() => plan(l, [{ mood: 'tense' }, { mood: 'epic' }])).toThrow(/"at"/);
});
test('fix A3: by mood, the track a phone can play and that builds up wins; "from" chooses where it begins', () => {
  const l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-'))), add = (id, src, vol) => { const file = `media/music/${id}.wav`; fs.mkdirSync(path.join(l.root, 'media/music'), { recursive: true }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', src, '-ar', '8000', '-af', `volume='${vol}':eval=frame`, path.join(l.root, file)]); l.add({ id, type: 'audio', title: id, file, license: 'cc0', source: 't', tags: ['music', 'epic'], duration: 60 }); };
  add('bass', 'sine=60:duration=60', '0.8'); add('mid', 'sine=900:duration=60', '0.2+0.6*t/60'); add('flat', 'sine=180:duration=60', '0.5');
  for (const seed of [0, 1, 2]) expect(plan(l, [{ mood: 'epic' }], { seed })[0].id).toBe('mid');
  expect(plan(l, [{ library: 'bass', from: 12 }])[0]).toMatchObject({ id: 'bass', offset: 12, start: 0 }); expect(() => plan(l, [{ library: 'bass', from: 99 }])).toThrow(/60 s long/);
});
