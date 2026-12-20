// Voice <-> script alignment without speech recognition: find speech/silence in the voice file, then place sentence
// boundaries proportionally to text length inside the speech, snapping to real pauses when one is close.
import { spawnSync } from 'node:child_process';

export function splitSentences(text) {
  return text.replace(/\r/g, '').split(/(?<=[.!?।])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}
export const weightOf = (s) => Math.max(1, s.replace(/[\s.,!?।;:'"()\-–—]/g, '').length);

export function probeDuration(file) {
  return Number(spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' }).stdout);
}

/** Speech segments [{start,end}] from ffmpeg silencedetect. */
export function detectSpeech(file, { noise = '-35dB', minSilence = 0.25 } = {}) {
  const dur = probeDuration(file);
  const err = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', `silencedetect=n=${noise}:d=${minSilence}`, '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
  const sil = [...err.matchAll(/silence_start: (-?[\d.]+)/g)].map((m) => Math.max(0, +m[1]));
  const ends = [...err.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
  const segs = []; let cur = 0;
  sil.forEach((s, i) => { if (s - cur > 0.05) segs.push({ start: cur, end: s }); cur = ends[i] ?? dur; });
  if (dur - cur > 0.05) segs.push({ start: cur, end: dur });
  return { segs: segs.length ? segs : [{ start: 0, end: dur }], duration: dur };
}

/** -> [{text,start,end}] one per sentence, in order. */
export function alignSentences(sentences, segs, { snap = 0.7 } = {}) {
  const lens = segs.map((s) => s.end - s.start), T = lens.reduce((a, b) => a + b, 0);
  const cum = []; lens.reduce((acc, l, i) => (cum[i] = acc + l), 0);       // speech-time at each segment end
  const toReal = (p, atStart) => {
    let acc = 0;
    for (let i = 0; i < segs.length; i++) {
      const l = lens[i];
      if (p < acc + l - 1e-9 || (!atStart && p <= acc + l + 1e-9)) return segs[i].start + Math.min(l, Math.max(0, p - acc));
      acc += l;
    }
    return segs[segs.length - 1].end;
  };
  const W = sentences.map(weightOf), total = W.reduce((a, b) => a + b, 0);
  const bounds = []; W.reduce((acc, w, i) => (bounds[i] = ((acc + w) / total) * T, acc + w), 0);
  const snapped = bounds.map((b, i) => {
    if (i === bounds.length - 1) return T;
    const near = cum.slice(0, -1).reduce((best, c) => (Math.abs(c - b) < Math.abs(best - b) ? c : best), Infinity);
    return Math.abs(near - b) <= snap ? near : b;
  });
  return sentences.map((text, i) => ({ text, start: +toReal(i ? snapped[i - 1] : 0, true).toFixed(3), end: +toReal(snapped[i], false).toFixed(3) }));
}
