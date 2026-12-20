import test from 'node:test';
import assert from 'node:assert/strict';
import { countWords, firstWords, splitGraphemes, textAnimationState } from './textAnimation';

test('splitGraphemes keeps Hindi conjuncts and vowel signs whole', () => {
  assert.deepEqual(splitGraphemes('नमस्ते'), ['न', 'म', 'स्ते']);
  assert.deepEqual(splitGraphemes('क्षमा'), ['क्षमा'.slice(0, 3), 'मा']);
  assert.equal(splitGraphemes('दोस्तों').join(''), 'दोस्तों');
  assert.deepEqual(splitGraphemes('Hi'), ['H', 'i']);
});

test('typewriter never shows half a Hindi letter', () => {
  const text = 'नमस्ते दोस्तों';
  const graphemes = splitGraphemes(text);
  for (let t = 0; t <= 2; t += 0.05) {
    const s = textAnimationState('typewriter', text, t, 3);
    const n = splitGraphemes(s.visibleText).length;
    assert.equal(s.visibleText, graphemes.slice(0, n).join(''));
  }
  assert.equal(textAnimationState('typewriter', text, 2.5, 3).visibleText, text);
});

test('word-by-word reveals whole words and keeps line breaks', () => {
  const text = 'आज का\nदिन खास है';
  assert.equal(countWords(text), 5);
  assert.equal(firstWords(text, 1), 'आज');
  assert.equal(firstWords(text, 3), 'आज का\nदिन');
  assert.equal(textAnimationState('word-by-word', text, 0, 4).visibleText, 'आज');
  assert.equal(textAnimationState('word-by-word', text, 3, 4).visibleText, text);
});

test('bounce overshoots then settles, wipe reveals, glow pulses', () => {
  const peak = Math.max(...[0.2, 0.3, 0.35, 0.4, 0.45].map((t) => textAnimationState('bounce', 'x', t, 3).scale));
  assert.ok(peak > 1, 'bounce should overshoot');
  assert.equal(Number(textAnimationState('bounce', 'x', 1, 3).scale.toFixed(3)), 1);
  assert.ok(textAnimationState('wipe', 'x', 0.1, 3).reveal < 0.5);
  assert.equal(textAnimationState('wipe', 'x', 1, 3).reveal, 1);
  assert.ok(textAnimationState('glow', 'x', 1, 3).glow > 0);
  assert.equal(textAnimationState('none', 'x', 1, 3).glow, 0);
});

test('fade and pops fade out at the end of the clip', () => {
  for (const a of ['fade', 'slide-up', 'scale-pop', 'bounce', 'glow', 'wipe', 'word-by-word'] as const) {
    assert.ok(textAnimationState(a, 'x', 2.99, 3).alpha < 0.2, a);
    assert.ok(textAnimationState(a, 'x', 1.5, 3).alpha > 0.9, a);
  }
});
