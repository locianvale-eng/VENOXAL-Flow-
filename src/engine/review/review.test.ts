import test from 'node:test';
import assert from 'node:assert/strict';
import { createInitialProject } from '../initialProject';
import { applyDirectorSuggestions, parseDirectorSuggestions } from '../aiDirector';
import type { StudioProject, TimelineClip } from '../../types/studio';
import {
  applyAutoCaptions,
  buildCaptionCues,
  chunksToWords,
  cuesToSrt,
  defaultCueOptions,
  isAutoCaption,
  wrapLines,
  type TranscriptWord,
} from './captionCues';
import { analyzeAudio, downmixAndResample, summarizeCurve } from './audioAnalysis';
import { computeFrameStats, findFrameIssues, type FrameStats } from './frameAnalysis';
import {
  audioIssues,
  captionBox,
  checkTimeline,
  estimateTextWidth,
  findPictureGaps,
  frameIssues,
  summarizeIssues,
} from './timelineChecks';

const words = (text: string, start: number, perWord = 0.3, gapAfter: Record<number, number> = {}): TranscriptWord[] => {
  let t = start;
  return text.split(' ').map((w, i) => {
    const word = { text: w, start: t, end: t + perWord };
    t += perWord + (gapAfter[i] ?? 0.02);
    return word;
  });
};

function allClips(p: StudioProject): TimelineClip[] {
  return p.tracks.flatMap((t) => t.clips);
}

test('wrapLines wraps greedily and keeps long words whole', () => {
  assert.deepEqual(wrapLines(['one', 'two', 'three', 'four'], 9), ['one two', 'three', 'four']);
  assert.deepEqual(wrapLines(['supercalifragilistic', 'a'], 8), ['supercalifragilistic', 'a']);
});

test('chunksToWords spreads segment time by length and fills a missing end', () => {
  const w = chunksToWords(
    [
      { text: ' Hello big world', timestamp: [1, 4] },
      { text: ' Bye', timestamp: [5, null] },
    ],
    8
  );
  assert.deepEqual(
    w.map((x) => x.text),
    ['Hello', 'big', 'world', 'Bye']
  );
  assert.equal(w[0].start, 1);
  assert.ok(Math.abs(w[2].end - 4) < 1e-9);
  assert.ok(w[1].end - w[1].start < w[0].end - w[0].start);
  assert.equal(w[3].end, 8);
});

test('buildCaptionCues respects line limits, pauses and minimum duration without overlaps', () => {
  const opts = { maxCharsPerLine: 20, maxLines: 2, maxDuration: 5, minDuration: 0.8, pauseGap: 0.7 };
  const input = [
    ...words('this is a fairly long sentence that should be split into readable captions', 0),
    ...words('after pause', 10),
    { text: 'ok', start: 12, end: 12.1 },
    { text: 'next', start: 12.3, end: 12.6 },
  ];
  const cues = buildCaptionCues(input, opts);
  assert.ok(cues.length >= 3);
  for (const c of cues) {
    const lines = c.text.split('\n');
    assert.ok(lines.length <= 2, c.text);
    for (const l of lines) assert.ok(l.length <= 20 || !l.includes(' '), l);
    assert.ok(c.end > c.start);
  }
  for (let i = 1; i < cues.length; i++) assert.ok(cues[i].start >= cues[i - 1].end - 1e-9);
  // the pause at 10 s starts a new cue
  assert.ok(cues.some((c) => c.start === 10 && c.text.startsWith('after')));
  assert.match(cuesToSrt(cues.slice(0, 1)), /^1\n00:00:00,000 --> 00:00:0\d,\d{3}\n/);
});

test('applyAutoCaptions adds a caption track and replaces earlier auto captions', () => {
  const project = createInitialProject();
  const cues = [
    { start: 0.5, end: 2, text: 'Hello there' },
    { start: 2.2, end: 4, text: 'General\nKenobi' },
  ];
  const once = applyAutoCaptions(project, cues);
  const auto = allClips(once).filter(isAutoCaption);
  assert.equal(auto.length, 2);
  assert.equal(auto[1].textStyle?.content, 'General\nKenobi');
  assert.ok(once.tracks.some((t) => t.label === 'Auto captions'));
  const twice = applyAutoCaptions(once, cues.slice(0, 1));
  assert.equal(allClips(twice).filter(isAutoCaption).length, 1);
  const kept = applyAutoCaptions(once, cues.slice(0, 1), { replace: false });
  assert.equal(allClips(kept).filter(isAutoCaption).length, 3);
  // original untouched
  assert.equal(allClips(project).filter(isAutoCaption).length, 0);
  // vertical video sits higher
  const vertical = { ...project, exportSettings: { ...project.exportSettings, aspectRatio: '9:16' as const } };
  const v = allClips(applyAutoCaptions(vertical, cues)).filter(isAutoCaption)[0];
  assert.ok((v.textStyle?.y ?? 100) < 80);
  assert.equal(defaultCueOptions('9:16').maxCharsPerLine < defaultCueOptions('16:9').maxCharsPerLine, true);
});

test('analyzeAudio finds clipping, silence and level', () => {
  const sr = 8000;
  const n = sr * 4;
  const left = new Float32Array(n);
  // 0-1 s: sine at -6 dBFS, 1-2.5 s: silence, 2.5-3 s: clipped square, 3-4 s: quiet sine
  for (let i = 0; i < n; i++) {
    const t = i / sr;
    if (t < 1) left[i] = 0.5 * Math.sin(2 * Math.PI * 440 * t);
    else if (t < 2.5) left[i] = 0;
    else if (t < 3) left[i] = Math.sin(2 * Math.PI * 100 * t) > 0 ? 1 : -1;
    else left[i] = 0.05 * Math.sin(2 * Math.PI * 440 * t);
  }
  const report = analyzeAudio([left, left], sr);
  assert.equal(report.peakDb, 0);
  assert.ok(report.clippedSamples > 0);
  assert.equal(report.clippedRanges.length, 1);
  assert.ok(report.clippedRanges[0].start >= 2.4 && report.clippedRanges[0].end <= 3.05);
  assert.equal(report.silentRanges.length, 1);
  assert.ok(Math.abs(report.silentRanges[0].start - 1) < 0.11 && Math.abs(report.silentRanges[0].end - 2.5) < 0.11);
  assert.ok(report.approxLufs < 0 && report.approxLufs > -20);
  assert.equal(summarizeCurve(report.windows, 10).length, 10);

  const project = createInitialProject();
  const issues = audioIssues(project, report);
  assert.ok(issues.some((i) => i.type === 'audio_clipping' && i.severity === 'error'));
  assert.ok(issues.some((i) => i.type === 'silence'));
  assert.equal(audioIssues(project, null)[0].type, 'no_audio');
});

test('downmixAndResample halves the length when going 32k -> 16k', () => {
  const a = new Float32Array(32000).fill(0.5);
  const b = new Float32Array(32000).fill(-0.5);
  const out = downmixAndResample([a, a], 32000, 16000);
  assert.equal(out.length, 16000);
  assert.ok(Math.abs(out[100] - 0.5) < 1e-6);
  assert.ok(Math.abs(downmixAndResample([a, b], 16000)[5]) < 1e-6);
});

function solidFrame(w: number, h: number, value: number, noise = 0, seed = 1) {
  const px = new Uint8ClampedArray(w * h * 4);
  let s = seed;
  for (let i = 0; i < w * h; i++) {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    const v = Math.max(0, Math.min(255, value + (noise ? ((s % 1000) / 1000 - 0.5) * noise : 0)));
    px[i * 4] = px[i * 4 + 1] = px[i * 4 + 2] = v;
    px[i * 4 + 3] = 255;
  }
  return px;
}

test('frame analysis flags black, frozen and flash frames', () => {
  const w = 64;
  const h = 36;
  const step = 0.5;
  const frames: FrameStats[] = [];
  let prev;
  for (let i = 0; i < 20; i++) {
    const t = i * step;
    let px;
    if (i < 3) px = solidFrame(w, h, 0); // black start 0-1.5 s
    else if (i < 10) px = solidFrame(w, h, 120, 120, 7); // frozen noisy picture
    else if (i === 14) px = solidFrame(w, h, 255); // flash
    else px = solidFrame(w, h, 100, 120, i + 100); // moving
    const r = computeFrameStats(px, w, h, t, prev);
    frames.push(r.stats);
    prev = r.thumb;
  }
  const found = findFrameIssues(frames, { step, minFrozenSec: 2 });
  assert.deepEqual(found.blackRanges, [{ start: 0, end: 1.5 }]);
  assert.equal(found.frozenRanges.length, 1);
  assert.ok(found.frozenRanges[0].start <= 1.5 && found.frozenRanges[0].end >= 4.5);
  assert.deepEqual(found.flashTimes, [7]);
  const project = { ...createInitialProject(), duration: 10 };
  const issues = frameIssues(project, found);
  assert.ok(issues.some((i) => i.type === 'black_frames' && i.severity === 'error'));
  assert.ok(issues.some((i) => i.type === 'frozen_picture'));
  assert.ok(issues.some((i) => i.type === 'flash'));
});

test('captionBox matches the compositor size rules', () => {
  const box = captionBox(
    { content: 'Hi', fontFamily: 'x', fontSize: 54, color: '#fff', backgroundColor: '', x: 50, y: 50, animation: 'none' },
    1920,
    1080,
    () => 100
  );
  // font = 54/1080*1920 = 96 px; width = 100 + 2*0.52*96
  assert.ok(Math.abs(box.right - box.left - (100 + 2 * 0.52 * 96)) < 1e-6);
  assert.ok(Math.abs((box.left + box.right) / 2 - 960) < 1e-6);
});

test('checkTimeline finds gaps and caption problems, and its fixEdits fix them', () => {
  const base = createInitialProject();
  // A 16:9 project with a caption that is far too long for one line and sits on the bottom edge.
  const longText = 'This caption is much too long to fit on one single line of a landscape video frame';
  const parsed = parseDirectorSuggestions(
    [
      { type: 'add_caption', startTime: 1, duration: 3, text: longText },
      { type: 'add_caption', startTime: 2, duration: 0.4, text: 'Blink' },
    ],
    base
  );
  let project = applyDirectorSuggestions(base, parsed);
  project = {
    ...project,
    exportSettings: { ...project.exportSettings, aspectRatio: '16:9' },
    tracks: project.tracks.map((t) => ({
      ...t,
      clips: t.clips.map((c) => (c.textStyle?.content === longText ? { ...c, textStyle: { ...c.textStyle, y: 97 } } : c)),
    })),
  };
  const issues = checkTimeline(project, { width: 1920, height: 1080, measure: estimateTextWidth });
  const off = issues.find((i) => i.type === 'caption_off_screen');
  assert.ok(off, JSON.stringify(issues.map((i) => i.type)));
  assert.ok(off.fixEdits && off.fixEdits.length === 1);
  assert.ok(issues.some((i) => i.type === 'caption_too_short'));
  assert.ok(issues.some((i) => i.type === 'captions_overlap'));

  const fixed = applyDirectorSuggestions(project, parseDirectorSuggestions(off.fixEdits, project));
  const after = checkTimeline(fixed, { width: 1920, height: 1080, measure: estimateTextWidth });
  assert.ok(!after.some((i) => i.clipId === off.clipId && (i.type === 'caption_off_screen' || i.type === 'caption_outside_safe_area')));
  const clip = fixed.tracks.flatMap((t) => t.clips).find((c) => c.id === off.clipId)!;
  assert.ok(clip.textStyle!.content.includes('\n'));

  // Picture gaps: delete every picture clip -> whole video is a gap.
  const empty = { ...project, tracks: project.tracks.map((t) => (t.type === 'video' || t.type === 'overlay' ? { ...t, clips: [] } : t)) };
  assert.deepEqual(findPictureGaps(empty), [{ start: 0, end: Number(project.duration.toFixed(2)) }]);
  const summary = summarizeIssues(checkTimeline(empty, { width: 1920, height: 1080 }));
  assert.equal(summary.verdict, 'needs_fixes');
  assert.equal(summary.issues[0].severity, 'error');
});

test('update_text and set_volume edits are validated and applied', () => {
  const project = createInitialProject();
  const audio = project.tracks.flatMap((t) => t.clips).find((c) => c.kind === 'audio' || c.kind === 'video')!;
  const withCaption = applyDirectorSuggestions(project, parseDirectorSuggestions([{ type: 'add_caption', startTime: 1, text: 'Hi' }], project));
  const cap = withCaption.tracks.flatMap((t) => t.clips).find((c) => c.textStyle?.content === 'Hi')!;
  const parsed = parseDirectorSuggestions(
    [
      { type: 'update_text', clipId: cap.id, text: 'Hello\nworld', y: 140 },
      { type: 'update_text', clipId: cap.id },
      { type: 'update_text', clipId: audio.id, text: 'not text' },
      { type: 'set_volume', clipId: audio.id, volume: 0.4 },
      { type: 'set_volume', clipId: 'nope', volume: 0.4 },
    ],
    withCaption
  );
  assert.deepEqual(
    parsed.map((p) => p.type),
    ['update_text', 'set_volume']
  );
  const next = applyDirectorSuggestions(withCaption, parsed);
  const clips = next.tracks.flatMap((t) => t.clips);
  const nextCap = clips.find((c) => c.id === cap.id)!;
  assert.equal(nextCap.textStyle!.content, 'Hello\nworld');
  assert.equal(nextCap.textStyle!.y, 100);
  assert.equal(clips.find((c) => c.id === audio.id)!.volume, 0.4);
});
