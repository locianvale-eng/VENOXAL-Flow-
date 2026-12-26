import { test, expect } from 'bun:test';
import { unwarped } from './lib/guide.mjs';
import { readingProblems } from './lib/look.mjs';

const T = (text, o = {}) => ({ text, x: 0.3, y: 0.3, w: 0.3, h: 0.03, size: 0.035, a: 1, caption: false, ...o }), F = (from, to, texts, n = 30) => Array.from({ length: n }, (_, i) => ({ t: +(i * 0.2).toFixed(1), texts: i * 0.2 >= from && i * 0.2 < to ? structuredClone(texts) : [], models: [] }));
test('texts that are gone too early are found with the number of words that fit', () => {
  const r = readingProblems(F(1, 1.8, [T('six words are far too many')]), { step: 0.2, level: 'bad' }); expect(r.length).toBe(1); expect(r[0].text).toContain('at most 1 word'); expect(r[0].level).toBe('bad');
  expect(readingProblems(F(1, 3.2, [T('six words are far too many')]), { step: 0.2 })).toEqual([]); expect(readingProblems(F(1, 1.4, [T('a caption here', { caption: true })]), { step: 0.2 })).toEqual([]);
});
test('a running number is one text', () => { const fr = Array.from({ length: 12 }, (_, i) => ({ t: i * 0.2, texts: i < 9 ? [T(`${i * 100} people`)] : [], models: [] })); expect(readingProblems(fr, { step: 0.2 })).toEqual([]); });
test('sounds go with the calmed camera', () => { const w = [[0, 0], [2, 1], [4, 4]]; expect(unwarped(w, 1)).toBe(2); expect(unwarped(w, 2.5)).toBe(3); expect(unwarped(undefined, 2)).toBe(2); expect(unwarped(w, 5)).toBe(5); });
