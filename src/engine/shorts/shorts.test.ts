import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import { isAutoCaption, type TranscriptWord } from '../review/captionCues';
import { findShortMoments, hookStrength, suggestHook, wordsToSentences } from './shortMoments';
import { buildShortProject, cutClip, wordsInRange } from './shortProject';

/** Words spoken one after another, 0.35 s each, with optional pause before a word index. */
function speak(text: string, start: number, pauseBefore: Record<number, number> = {}): TranscriptWord[] {
  let t = start;
  return text.split(' ').map((w, i) => {
    t += pauseBefore[i] ?? 0;
    const word = { text: w, start: t, end: t + 0.32 };
    t += 0.35;
    return word;
  });
}

test('wordsToSentences breaks on end punctuation and long pauses', () => {
  const words = [...speak('Hello there friends. This is great', 0), ...speak('after a pause', 5)];
  const s = wordsToSentences(words);
  assert.deepEqual(
    s.map((x) => x.text),
    ['Hello there friends.', 'This is great', 'after a pause']
  );
  assert.equal(s[0].start, 0);
});

test('hookStrength likes questions, numbers and strong words, dislikes mid-thought starts', () => {
  assert.ok(hookStrength('Why do 90% of people fail at this?').value > 0.6);
  assert.ok(hookStrength('and then we went home.').value < 0.1);
  assert.match(hookStrength('and then we went home.').why.join(), /mid-thought/);
});

test('suggestHook trims a weak first word and keeps it short', () => {
  const hook = suggestHook([{ start: 0, end: 3, words: 12, text: 'So the biggest mistake beginners make with money is waiting too long.' }]);
  assert.equal(hook, 'The biggest mistake beginners make with money…');
});

/** A 3-minute talk: filler stretches and two strong stretches. */
function talk(): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  let t = 0;
  const say = (text: string, gap = 0.3) => {
    const w = speak(text, t);
    out.push(...w);
    t = w[w.length - 1].end + gap;
  };
  for (let i = 0; i < 6; i++) say('um so yeah basically we were like talking about stuff and things okay.', 1.5);
  const strongStart = t;
  say('Why do most people never save money?');
  for (let i = 0; i < 4; i++) say('The secret is simple: you pay yourself first, every single month, before rent and fun.');
  say('That one rule changed my life.', 2);
  for (let i = 0; i < 6; i++) say('and then um we had lunch and it was okay I guess.', 1.5);
  say('Here are 3 mistakes you must stop making today.');
  for (let i = 0; i < 4; i++) say('First, never buy things you do not need just to impress people you do not like.');
  say('Start today and you will win.');
  return Object.assign(out, { strongStart });
}

test('findShortMoments picks the strong stretches, on sentence edges, without overlap', () => {
  const words = talk();
  const moments = findShortMoments(words, [], { count: 3, minSeconds: 15, maxSeconds: 45 });
  assert.ok(moments.length >= 2);
  const top2 = moments.slice(0, 2).map((m) => m.opening);
  assert.ok(top2.some((o) => o.startsWith('Why do most people never save money?')), top2.join(' | '));
  assert.ok(top2.some((o) => o.startsWith('Here are 3 mistakes')), top2.join(' | '));
  for (const m of moments) {
    assert.ok(m.duration >= 15 && m.duration <= 46, `duration ${m.duration}`);
    assert.ok(m.score >= 0 && m.score <= 100);
  }
  const sorted = [...moments].sort((a, b) => a.start - b.start);
  for (let i = 1; i < sorted.length; i++) assert.ok(sorted[i].start >= sorted[i - 1].end, 'moments overlap');
  assert.deepEqual(
    moments.map((m) => m.rank),
    moments.map((_, i) => i + 1)
  );
});

test('findShortMoments uses loudness as a tie breaker and handles empty input', () => {
  assert.deepEqual(findShortMoments([]), []);
  // Same words twice; the louder copy should win.
  const line = 'This is a calm sentence about the weather today.';
  const a = Array.from({ length: 5 }, (_, i) => speak(line, i * 4)).flat();
  const b = Array.from({ length: 5 }, (_, i) => speak(line, 40 + i * 4)).flat();
  const energy = Array.from({ length: 70 }, (_, t) => ({ time: t, rmsDb: t >= 40 ? -12 : -30 }));
  const [best] = findShortMoments([...a, ...b], energy, { count: 1, minSeconds: 15, maxSeconds: 25 });
  assert.ok(best.start >= 39, `start ${best.start}`);
  assert.ok(best.reasons.some((r) => r.includes('energetic')));
});

test('a talk shorter than minSeconds still gives one moment', () => {
  const m = findShortMoments(speak('Short and sweet.', 1), [], { minSeconds: 15 });
  assert.equal(m.length, 1);
});

test('cutClip keeps the overlapping part and moves media offset and keyframes', () => {
  const p = createInitialProject();
  const main = p.tracks[0].clips[0];
  const cut = cutClip({ ...main, keyframes: [{ id: 'k1', time: 2, x: 0, y: 0, scale: 1, rotation: 0, opacity: 1 }, { id: 'k2', time: 6, x: 10, y: 0, scale: 1, rotation: 0, opacity: 1 }] }, { start: 5, end: 12 })!;
  assert.equal(cut.startTime, 0);
  assert.equal(cut.duration, 7);
  assert.equal(cut.mediaOffset, 5 * main.speed);
  assert.deepEqual(cut.keyframes.map((k) => k.time), [1]);
  assert.equal(cut.transitionIn, 'none');
  assert.equal(cutClip(main, { start: 30, end: 40 }), null);
});

test('wordsInRange shifts words to the start of the Short', () => {
  const w = wordsInRange(speak('one two three four five six', 10), { start: 10.6, end: 11.3 });
  assert.deepEqual(w.map((x) => x.text), ['two', 'three', 'four']);
  assert.ok(Math.abs(w[0].start - 0) < 0.2);
});

test('buildShortProject makes a vertical cut with captions and a hook on separate tracks', () => {
  const source = createInitialProject();
  const words = speak('Why do most people never save money? The secret is simple you pay yourself first.', 4);
  const short = buildShortProject(source, { start: 4, end: 14 }, {
    id: 'short_1',
    title: 'Save money',
    words,
    hook: 'Pay yourself first',
  });
  assert.equal(short.id, 'short_1');
  assert.equal(short.duration, 10);
  assert.equal(short.exportSettings.aspectRatio, '9:16');
  assert.equal(source.exportSettings.aspectRatio, '16:9', 'source untouched');
  const clips = short.tracks.flatMap((t) => t.clips);
  for (const c of clips) assert.ok(c.startTime >= 0 && c.startTime + c.duration <= 10.001, `${c.id} ${c.startTime}+${c.duration}`);
  const caps = clips.filter(isAutoCaption);
  assert.ok(caps.length >= 2);
  assert.ok(caps[0].startTime < 0.5);
  const hook = clips.find((c) => c.id.includes('hook'));
  assert.ok(hook);
  assert.equal(hook!.textStyle?.content, 'Pay yourself\nfirst');
  assert.ok(hook!.textStyle!.fontSize <= 58);
  assert.equal(hook!.startTime, 0);
  assert.notEqual(hook!.trackId, caps[0].trackId);
  // Main video starts with a fade.
  const main = short.tracks[0].clips[0];
  assert.equal(main.mediaOffset, 4);
  assert.ok(main.fadeIn > 0);
});

test('buildShortProject rejects a range outside the video', () => {
  assert.throws(() => buildShortProject(createInitialProject(), { start: 50, end: 60 }, { id: 'x', title: 'x' }), /outside/);
});

test('building a Short from a project with old auto captions replaces them', () => {
  const source = createInitialProject();
  const first = buildShortProject(source, { start: 0, end: 18 }, { id: 'a', title: 'a', words: speak('one two three four five', 1), aspectRatio: '16:9' });
  const again = buildShortProject(first, { start: 0, end: 10 }, { id: 'b', title: 'b', words: speak('six seven eight', 2), hook: 'Hi' });
  const caps = again.tracks.flatMap((t) => t.clips).filter(isAutoCaption);
  assert.ok(caps.every((c) => /six|seven|eight/.test(c.textStyle!.content)));
  assert.equal(again.tracks.filter((t) => t.label === 'Auto captions').length, 1);
});
