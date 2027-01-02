import { test, expect } from 'bun:test';
import fs from 'node:fs'; import os from 'node:os'; import path from 'node:path';
import { sketch } from './lib/citysketch.mjs';
import { choose, comesFrom, credit, describe, findAll, moving } from './lib/find.mjs';
import { Library } from './lib/library.mjs';
import { bpmOf, listen, measure } from './lib/listen.mjs';
import { buildSampleCityGeoJSON } from './lib/osm3d.mjs';

const tmp = () => new Library(fs.mkdtempSync(path.join(os.tmpdir(), 'search-')));
const M = (key, title, more = {}) => ({ key, kind: 'model', title, tags: [], text: '', look: 0, license: 'cc0', creator: 'Ann', source: 'test', url: `https://raw.githubusercontent.com/x/${key}.glb`, ...more });
const ask = (q, all, o = {}) => findAll(q, { lib: tmp(), lists: async (n) => (n === 'mint' ? all : []), ...o });
/** a track of clicks at this speed: soft for the first half, loud after it */
function clicks(bpm, sec = 60, R = 8000) { const b = Buffer.alloc(sec * R * 2); for (let i = 0; i < sec * R; i++) { const t = i / R, p = t % (60 / bpm); b.writeInt16LE(Math.round(26000 * (t < sec / 2 ? 0.2 : 0.9) * Math.exp(-p * 25) * Math.sin(600 * p)), i * 2); } return b; }

test('"new york skyline": the city first, then the New York buildings, nothing from elsewhere', async () => {
  const all = [M('a', 'New York City Block'), M('b', 'New York City Building'), M('c', 'Control Tower'), M('d', 'New Chair')], r = await ask('new york skyline', all);
  expect(r.found.map((e) => e.title)).toEqual(['New York', 'New York City Block', 'New York City Building']); expect(r.found[0]).toMatchObject({ kind: 'city', key: 'city:new-york' }); expect(r.loose).toContain('new york');
  expect(describe(r.found[0])).toContain('ODbL'); expect(credit(r.found[0], true)).toBe('© OpenStreetMap contributors');
});
test('a city only when a city is meant; the name of a thing stays a thing', async () => {
  expect((await ask('delhi', [M('a', 'Jama Masjid Delhi')])).found.map((e) => e.kind)).toEqual(['city', 'model']);
  expect((await ask('orange', ['Blood', 'Navel', 'Whole'].map((w, i) => M(`o${i}`, `${w} Orange`)))).found.every((e) => e.kind === 'model')).toBe(true);
  expect((await ask('delhi', [M('a', 'Jama Masjid Delhi')], { kind: 'model' })).found.map((e) => e.kind)).toEqual(['model']);
});
test('fewer and similar words only when nothing fits all of them; the thing counts more than its colour', async () => {
  const all = [M('a', 'Red Barn'), M('b', 'Cargo Ship'), M('c', 'Red Cargo Truck'), M('d', 'Gateway of India'), M('e', 'House Gate')];
  const exact = await ask('cargo ship', all); expect(exact.found.map((e) => e.key)).toEqual(['b']); expect(exact.loose).toBe(undefined);
  expect((await ask('red lorry ship zebra', all)).found.length).toBeGreaterThan(0); expect((await ask('red vessel', all)).found[0].key).toBe('b'); expect((await ask('india gate', all)).found[0].key).toBe('d'); expect((await ask('zebra', all)).found).toEqual([]);
});
test('people: "can move" or "statue", things have no mark; the asked move is named', async () => {
  expect(moving(M('a', 'Man Jogging', { group: 'characters' }))).toBe(false); expect(moving(M('a', 'Roman Soldier'))).toBe(false); expect(moving(M('a', 'Casual', { moves: true }))).toBe(true); expect(moving(M('a', 'Cargo Ship'))).toBe(undefined); expect(moving({ kind: 'person' })).toBe(true);
  expect(describe(M('a', 'Man Jogging', { group: 'characters' }))).toContain('statue'); expect(describe({ ...M('p', 'man'), kind: 'person', does: 'run' })).toContain('can move (run)'); expect(describe(M('a', 'Cargo Ship'))).not.toMatch(/statue|move/);
});
test('music: speed, energy and the second of the strongest part come from the file', async () => {
  for (const bpm of [90, 120, 150]) { const m = measure(clicks(bpm)); expect(Math.abs(m.bpm - bpm)).toBeLessThan(2); expect(Math.abs(m.strongest - 30)).toBeLessThan(1); expect(['low', 'medium', 'high']).toContain(m.energy); expect(m.curve.length).toBe(60); }
  expect(bpmOf(new Float32Array(3000))).toBe(null); expect(measure(Buffer.alloc(0))).toBe(null); expect(measure(clicks(120, 5)).bpm).toBe(undefined);      // a short sound has a curve only
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hear-')), wav = path.join(dir, 'a.wav'), pcm = clicks(120, 30), h = Buffer.alloc(44); h.write('RIFF'); h.writeUInt32LE(36 + pcm.length, 4); h.write('WAVEfmt ', 8); h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(8000, 24); h.writeUInt32LE(16000, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(pcm.length, 40); fs.writeFileSync(wav, Buffer.concat([h, pcm]));
  let asked = 0; const e = { key: 'music:a', url: 'https://x/a.wav' }, f = async () => { asked++; return new Response(fs.readFileSync(wav)); }, a = await listen(e, dir, { f }), b = await listen(e, dir, { f }); expect(a).toEqual(b); expect(asked).toBe(1); expect(a.bytes).toBe(pcm.length + 44); expect(await listen({ key: 'music:b', url: 'https://x/b' }, dir, { f: async () => new Response('', { status: 404 }) })).toBe(null);
  expect(describe({ ...M('m', 'Song', { kind: 'music', moods: ['tense'], seconds: 90 }), heard: { bpm: 120, energy: 'high', strongest: 65 } })).toBe('CC0, 1:30 min, tense, 120 BPM, high energy, strongest from 1:05');
});
test('the credit line stands there when it is needed, and only then', () => { const e = M('a', 'Sea', { license: 'by', attribution: '"Sea" by Cy (CC BY 3.0) https://x/s' }); expect(credit(e, true)).toBe('"Sea" by Cy (CC BY 3.0)'); expect(credit(e)).toContain('https://x/s'); expect(credit(M('b', 'Sky'), true)).toBe(''); });
test('files of other sites are named; a list can be left out', async () => {
  expect(comesFrom(M('a', 'A'))).toBe('github'); expect(comesFrom(M('a', 'A', { url: 'https://cdn.mint.gg/a.glb' }))).toBe('mint.gg'); expect(comesFrom(M('a', 'A', { url: 'https://github.com.evil.org/a' }))).not.toBe('github'); expect(comesFrom({ local: '/a', here: true })).toBe('github');
  const asked = []; await findAll('lion', { lib: tmp(), without: ['polyhaven'], lists: async (n) => { asked.push(n); return []; } }); expect(asked).toContain('mint'); expect(asked).not.toContain('polyhaven');
});
test('the small picture of a city', async () => { const s = sketch(buildSampleCityGeoJSON(), [-118.2518, 34.0489]); expect(s.houses).toBe(36); expect(s.svg).toMatch(/^<svg .*<\/svg>$/s); expect(s.svg).not.toContain('NaN'); const [c] = await choose((await ask('tokyo', [])).found); expect(c.kind).toBe('city'); });
