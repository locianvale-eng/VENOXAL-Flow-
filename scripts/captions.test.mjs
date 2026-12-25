import { expect, test } from 'bun:test';
import { breakAt, splitPhrases, wordEm } from './lib/captions.mjs';
const say = (t) => t.split(' ').map((text, i) => ({ text, start: i * 0.35, end: i * 0.35 + 0.34 }));
const TEXT = 'In 2021 a Swiss-Danish expedition found a new island, north of Greenland. It was only thirty by sixty metres. Scientists thought it was the northernmost land in the world, but later a survey showed that it was dirty ice.';

test('fix C1: no phrase is wider than the size all captions share, at most 3 words and 20 letters', () => {
  const words = say(TEXT), p = splitPhrases(words, { fontSize: 78 }); expect(p.flatMap((x) => x.words)).toEqual(words);
  const avail = (1080 * 0.76 * 0.96) / 139, need = p.map((x) => { const em = x.words.map((w) => wordEm(w.text)), line = (a) => a.reduce((s, v) => s + v, 0) + 0.34 * (a.length - 1) + 0.12; return x.br ? Math.max(line(em.slice(0, x.br)), line(em.slice(x.br))) : line(em); });
  const shared = Math.min(1, avail / Math.max(...words.map((w) => wordEm(w.text) + 0.12)));   // only the longest single word sets the size
  for (const n of need) expect(n * shared).toBeLessThanOrEqual(avail + 1e-6);
  for (const x of p) { expect(x.words.length).toBeLessThanOrEqual(3); expect(x.words.length === 1 || x.words.map((w) => w.text).join(' ').length <= 20).toBe(true); }
  expect(p.filter((x) => x.words.length === 1 && x.words[0].text.length < 4)).toEqual([]);   // no lonely "a"
});
test('one line where one line fits, balanced lines else; wide video: one line, four words', () => {
  expect(breakAt([1, 1], 5, 2)).toBe(0); expect(breakAt([2, 1, 3], 4, 2)).toBe(2);
  const p = splitPhrases(say(TEXT), { fontSize: 46, maxWords: 4, maxChars: 32, lines: 1, maxWidth: 90, W: 1920, H: 1080 }); expect(p.every((x) => !x.br)).toBe(true); expect(Math.max(...p.map((x) => x.words.length))).toBe(4);
});
