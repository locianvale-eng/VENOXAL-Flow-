import { test, expect } from 'bun:test';
import { splitSentences, alignSentences } from './lib/sync.mjs';
import { buildAudio } from './lib/audio.mjs';
test('splits Hindi and English sentences', () => {
  expect(splitSentences('नमस्ते दोस्तो। आज क्या है? Good! ok')).toEqual(['नमस्ते दोस्तो।', 'आज क्या है?', 'Good!', 'ok']);
});
test('aligns sentences monotonically inside speech', () => {
  const al = alignSentences(['aaaa', 'bbbbbbbb'], [{ start: 1, end: 2 }, { start: 3, end: 5 }]);
  expect(al[0].start).toBe(1);
  expect(al[1].end).toBe(5);
  expect(al[0].end).toBeLessThanOrEqual(al[1].start + 1e-6);
});
test('ducking graph only when voice+music', () => {
  expect(buildAudio([{ file: 'a', role: 'music' }], 5).filter).not.toContain('sidechaincompress');
  expect(buildAudio([{ file: 'a', role: 'music' }, { file: 'b', role: 'voice' }], 5).filter).toContain('sidechaincompress');
  expect(buildAudio([], 5)).toBeNull();
});
