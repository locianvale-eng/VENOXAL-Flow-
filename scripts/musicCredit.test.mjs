import { expect, test } from 'bun:test';
import { creditOfFile, musicFileCredits, pieceNamed } from './lib/musicCredit.mjs';
import { jobCredits } from './lib/credits.mjs';
const lib = { items: [], get: () => null, filePath: () => '' }, job = (m) => ({ project: {}, assets: {}, audio: [{ role: 'music', ...m }] });
test('the title is found however the file is written', () => {
  for (const n of ['The_Descent', 'the descent', 'Kevin MacLeod - The Descent', 'The-Descent (1)', '03 The Descent', 'The Descent by Kevin MacLeod']) expect(pieceNamed(n)?.title).toBe('The Descent');
  expect(pieceNamed('Ancient_Mystery_Waltz_(Presto)')?.title).toBe('Ancient Mystery Waltz (Presto)'); expect(pieceNamed('my own song')).toBe(null);
});
test('a piece of Incompetech given as a file gets its credit line', () => {
  const c = jobCredits(job({ file: '/nowhere/The_Descent.mp3' }), lib); expect(c.lines[0]).toMatch(/"The Descent" by Kevin MacLeod.*Attribution 4\.0/); expect(c.warnings).toEqual([]);
});
test('unknown music is a clear warning, a credit in the story clears it', () => {
  expect(jobCredits(job({ file: '/nowhere/track7b.mp3' }), lib).warnings[0]).toMatch(/track7b\.mp3.*licence is not known.*"credit"/);
  const c = musicFileCredits(job({ file: '/nowhere/track7b.mp3', credit: 'Blue Sky by A. Person, CC BY 4.0' }), lib); expect(c).toEqual({ lines: ['Music: Blue Sky by A. Person, CC BY 4.0'], warnings: [] });
});
test('the same title by somebody else is not credited to Kevin MacLeod', () => {
  expect(creditOfFile('/x/The_Descent.mp3', { seconds: 192.4 }).line).toBeTruthy(); expect(creditOfFile('/x/The_Descent.mp3', { seconds: 260 }).warning).toMatch(/192 s.*260 s/); expect(creditOfFile('/x/The_Descent.mp3', { seconds: 192, artist: 'Other Band' }).warning).toContain('Other Band'); expect(creditOfFile('/x/The_Descent.mp3', { seconds: 60, artist: 'Kevin MacLeod' }).line).toBeTruthy();
});
