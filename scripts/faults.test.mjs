import { expect, test } from 'bun:test';
import { ask, FALLBACK_TEXT_MODELS } from './lib/gemini.mjs';
import { dirtySea, seaProblems } from './lib/pictureFaults.mjs';
import { placeProblems, spokenPlaces, stickerHits } from './lib/placeCheck.mjs';
import { noYears } from './lib/renderer.mjs';
import { yearTrouble } from './lib/tiles.mjs';

const PERU = { name: 'Peru', lonLat: [-75, -9], area: true, points: [[-81, -4], [-69, -4], [-69, -18], [-81, -18]] }, LIMA = { name: 'Lima', lonLat: [-77, -12], area: false, points: [[-77, -12]] }, known = (n) => ({ Peru: PERU, Lima: LIMA })[n] ?? null;
/** a flat map: k pixels per degree, the middle comes to Peru at second `at` */
const scene = (at, k = 20, more = {}) => ({ n: 2, start: 10, dur: 6, joined: true, W: 1080, H: 1920, spec: { camera: [{ fit: 'Peru' }, { at: 'Lima' }] }, view: (t) => { const [x, y] = t < at ? [40, 45] : [-75, -9]; return { at: ([a, b]) => [540 + (a - x) * k, 960 - (b - y) * k] }; }, ...more });
test('a spoken place has to be in the picture within half a second, and large enough', () => {
  const w = (text, t) => ({ text, t }), run = (s, ...words) => placeProblems([s], words, known).map((p) => p.says);
  expect(run(scene(3), w('In', 12), w('Peru', 12.5))).toEqual([]); expect(run(scene(4.1), w('Peru', 12.5))[0]).toMatch(/spoken 1\.\d s before/);
  expect(run(scene(2.5), w('Peru', 10.1))).toEqual([]); expect(run(scene(4), w('Peru', 10.1))[0]).toMatch(/spoken 3\.9 s/);   // the first word of a joined scene: the flight needs its time
  expect(run(scene(99), w('Peru,', 12))[0]).toMatch(/never shows it/); expect(run(scene(0, 2), w('Peru', 12))[0]).toMatch(/only \d % of the picture/); expect(run(scene(99, 20, { spec: { camera: [{ fit: 'Italy' }] } }), w('Peru', 12))).toEqual([]);   // only named in passing
  expect(spokenPlaces([w('the', 0), w('Peru', 1), w('Lima.', 2)], known).map((x) => x.name)).toEqual(['Peru', 'Lima']);
});
test('stickers on each other and under the captions', () => {
  const s = (name, x, y) => ({ name, x, y, w: 0.2, h: 0.1, a: 1 }), kinds = (l, caps = []) => stickerHits(l, caps).map((x) => x.kind);
  expect(kinds([s('ship', 0.1, 0.3), s('fish', 0.15, 0.32)])).toEqual(['stickers overlap']); expect(kinds([s('ship', 0.1, 0.3), s('fish', 0.29, 0.3)])).toEqual([]); expect(kinds([s('ship', 0.4, 0.7)], [{ x: 0.2, y: 0.72, w: 0.6, h: 0.06 }])).toEqual(['sticker under captions']); expect(kinds(undefined)).toEqual([]);
});
test('brown and grey sea is found, blue sea and shallows are not', () => {
  const pic = (f) => { const a = new Uint8Array(90 * 160 * 3); for (let y = 0; y < 160; y++) for (let x = 0; x < 90; x++) a.set(f(x, y), (y * 90 + x) * 3); return a; }, sea = []; for (let y = 0.02; y < 1; y += 0.04) for (let x = 0.02; x < 1; x += 0.05) sea.push([x, y]);
  const blue = [13, 41, 69], patch = (c) => pic((x, y) => (x < 30 && y < 60 ? c : blue)), share = (c) => dirtySea(patch(c), 90, 160, sea).share;
  expect(share(blue)).toBe(0); expect(share([60, 170, 180])).toBe(0); expect(share([75, 68, 55])).toBeGreaterThan(0.08); expect(share([90, 92, 98])).toBeGreaterThan(0.08); expect(dirtySea(patch([75, 68, 55]), 90, 160, sea, [{ x: 0, y: 0, w: 0.34, h: 0.4 }]).share).toBe(0);
  expect(seaProblems([0, 0.2, 0.4].map((t) => ({ t, n: 200, share: 0.1 })), 0.2).length).toBe(1); expect(seaProblems([{ t: 0, n: 200, share: 0.01 }], 0.2)).toEqual([]);
});
test('Gemini: a model without quota is skipped, a wrong key is said at once', async () => {
  const asked = [], f = (bad) => async (url) => { const m = /models\/(.*):/.exec(url)[1]; asked.push(m); const code = bad(m); return code ? { ok: false, status: code, json: async () => ({ error: { message: 'x' } }) } : { ok: true, json: async () => ({ candidates: [{ content: { parts: [{ text: '{"a":1}' }] } }] }) }; }, env = { GEMINI_API_KEY: 'k' };
  expect(await ask({ text: 'x', json: true }, { env, f: f((m) => (m === FALLBACK_TEXT_MODELS[1] ? 0 : 429)) })).toEqual({ a: 1 }); expect(asked.length).toBe(3);
  await expect(ask({ text: 'x' }, { env, f: f(() => 429) })).rejects.toThrow(/no quota left today/); asked.length = 0; await expect(ask({ text: 'x' }, { env, f: f(() => 403) })).rejects.toThrow(/403/); expect(asked.length).toBe(1);
  await expect(ask({ text: 'x', model: 'mine' }, { env, f: f(() => 429) })).rejects.toThrow(/mine: HTTP 429/);
});
test('photos: the real reason is named', () => {
  const t = (o) => yearTrouble(1990, [{ program: 'landsat_years.py', first: '1990/9/1/2', signal: null, code: 0, text: '', ...o }]).kind;
  expect(t({ signal: 'SIGKILL' })).toBe('memory'); expect(t({ text: 'landsat: search: <urlopen error timed out>' })).toBe('network'); expect(t({ text: 'landsat: no picture of 1990 here' })).toBe('none'); expect(t({ code: 1, text: 'ValueError: x' })).toBe('broken');
  expect(noYears(['1990', '2000'], (y) => ({ kind: y === '1990' ? 'memory' : 'none' }))).toMatch(/ran out of memory.*1990[\s\S]*no clear picture.*2000/);
});
