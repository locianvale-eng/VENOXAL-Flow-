import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path'; import { spawnSync } from 'node:child_process';
import { Library } from './lib/library.mjs';
import { FILM, checkMusic, lowShare, marksOf, moodPool, pieceMoods, planMusic } from './lib/music.mjs';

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

const song = (l, id, tags, o = {}) => { const file = `media/music/${id}.wav`; fs.mkdirSync(path.join(l.root, 'media/music'), { recursive: true }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=${o.hz ?? 700}:duration=45`, '-ar', '8000', path.join(l.root, file)]); return l.add({ id, type: 'audio', title: id, file, license: 'cc0', source: 't', tags: ['music', ...tags], duration: 45, ...o.item }); };
test('film moods: real instruments first, five to choose from, never a synth, electronic or horror track', () => {
  const l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-'))); song(l, 'plain', ['epic']); song(l, 'synths', ['epic', 'synths', 'strings']); song(l, 'scary', ['mystery', 'horror', 'piano']); song(l, 'edm', ['cinematic', 'electronic']); song(l, 'harp', ['epic', 'harp', 'French Horns']); song(l, 'wood', ['mysterious', 'flutes', 'oboe']);
  song(l, 'Five Armies', [], { item: { creator: 'Kevin MacLeod' } });   // no tags at all: the Incompetech list knows its feel and instruments
  expect(moodPool(l, 'epic').map((i) => i.id)).toEqual(['harp', 'Five Armies', 'plain']); expect(moodPool(l, 'mystery').map((i) => i.id)).toEqual(['wood']); expect(moodPool(l, 'cinematic').map((i) => i.id)).not.toContain('edm'); for (const m of FILM) expect(moodPool(l, m).map((i) => i.id)).not.toContain('scary');
  for (const seed of [0, 1, 2, 3]) expect(plan(l, [{ mood: 'epic' }], { seed })[0].id).not.toBe('synths');
  expect(moodPool(l, 'electronic').map((i) => i.id)).toEqual(['edm']); expect(moodPool(l, 'horror').map((i) => i.id)).toEqual(['scary']); expect(plan(l, [{ library: 'synths' }])[0].id).toBe('synths');
  for (let i = 0; i < 5; i++) song(l, `more${i}`, ['epic', 'strings']); expect(moodPool(l, 'epic').length).toBeGreaterThanOrEqual(5);
  const only = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-'))); song(only, 'edm', ['epic', 'electronic']); expect(() => plan(only, [{ mood: 'epic' }])).toThrow(/library\.mjs incompetech --mood epic/);
});
test('the Incompetech list has far more than five orchestral pieces for every film mood', () => {
  const all = Object.values(JSON.parse(fs.readFileSync('library/incompetech.json', 'utf8')).pieces).flatMap(([, feel, instruments, kind]) => pieceMoods({ feel, instruments, kind })); for (const m of FILM) expect(all.filter((x) => x === m).length).toBeGreaterThan(30);
});
test('mostly below 150 Hz: said in words, because a phone cannot play it', () => {
  const tone = (hz) => { const b = Buffer.alloc(8000 * 4 * 2); for (let i = 0; i < 8000 * 4; i++) b.writeInt16LE(Math.round(9000 * Math.sin((2 * Math.PI * hz * i) / 8000)), i * 2); return b; }; expect(lowShare(tone(60), 8000)).toBeGreaterThan(0.9); expect(lowShare(tone(500), 8000)).toBeLessThan(0.05);
  const l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-'))), said = []; song(l, 'deep', ['epic'], { hz: 60 }); plan(l, [{ mood: 'epic' }], { log: (m) => said.push(m) }); expect(said.join('\n')).toMatch(/WARNING .*deep.*below 150 Hz/); song(l, 'mid', ['epic']); said.length = 0; plan(l, [{ mood: 'epic' }], { log: (m) => said.push(m) }); expect(said.join('\n')).not.toMatch(/WARNING/);
});
test('one named Incompetech piece: author, licence, credit line and tags are recorded; anything else is refused', async () => {
  const { addPiece, findPiece, piecesFor } = await import('./lib/incompetech.mjs'), l = new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'mus-'))), wav = path.join(l.root, 'x.mp3'); fs.mkdirSync(l.root, { recursive: true }); spawnSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=500:duration=61', '-c:a', 'libmp3lame', '-b:a', '32k', wav]);
  const by = 'https://creativecommons.org/licenses/by/4.0/', one = { title: 'Test Piece', filename: 'Test Piece.mp3', length: '00:01:01', instruments: 'Strings, Harp', feel: 'Epic, Uplifting', genre: '22', license: by }, list = [one, { ...one, title: 'Fear', genre: '10' }, { ...one, title: 'Beep', instruments: 'Synths, Strings' }, { ...one, title: 'Long', length: '00:09:00' }], asked = [];
  const f = async (u) => { asked.push(u); return new Response(fs.readFileSync(wav)); }; expect(piecesFor(list, 'epic').map((p) => p.title)).toEqual(['Test Piece']); expect(() => findPiece(list, 'Test Pice')).toThrow(/Near: "Test Piece"/);
  const r = await addPiece(l, findPiece(list, 'test piece'), f); expect(asked).toEqual(['https://incompetech.com/music/royalty-free/mp3-royaltyfree/Test%20Piece.mp3']); expect(r).toMatchObject({ id: 'music-test-piece', creator: 'Kevin MacLeod', license: 'CC BY 4.0', risk: 'attribution', attribution_required: true }); expect(r.attribution).toMatch(/"Test Piece" by Kevin MacLeod.*Attribution 4\.0/); expect(r.tags).toEqual(expect.arrayContaining(['music', 'epic', 'adventure', 'cinematic', 'strings', 'harp']));
  expect(l.verify()).toEqual([]); expect(piecesFor(list, 'epic', l)).toEqual([]); expect(addPiece(l, { ...one, license: 'https://creativecommons.org/licenses/by-nc/4.0/' }, f)).rejects.toThrow(/CC BY 4\.0/); expect(addPiece(l, { ...one, title: 'Other', length: '00:03:00' }, f)).rejects.toThrow(/not the piece/);
});
