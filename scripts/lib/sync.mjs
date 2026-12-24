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

export const splitWords = (text) => text.replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
const normWord = (w) => w.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
/** Whisper / faster-whisper JSON -> [{text,start,end}]. Accepts [{word,start,end}], {words:[...]}, {segments:[{words}]}. */
export function wordsFromAsr(json) {
  const arr = Array.isArray(json) ? json : json.words ?? (json.segments ?? []).flatMap((s) => s.words ?? []);
  return arr.map((w) => ({ text: String(w.word ?? w.text).trim(), start: +w.start, end: +w.end })).filter((w) => w.text);
}
/** Words of the script placed on the voice: proportional to letters inside real speech, snapped to pauses. */
export function alignWords(script, segs) {
  const words = splitWords(script);
  return alignSentences(words, segs, { snap: 0.12 });
}
/** find the n-th (occ) occurrence of `word` (punctuation/case ignored). */
export function findWord(words, word, occ = 0) {
  const n = normWord(word); let seen = 0;
  for (const w of words) if (normWord(w.text) === n && seen++ === occ) return w;
  return null;
}

/** One letter swapped, dropped or added still counts as the same word for timing ("Kyiv" / "Kiev"). */
function similar(a, b) {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return 1 - d[a.length][b.length] / Math.max(a.length, b.length);
}
/**
 * The script's own spelling on the real times of the recognised words.
 * asr = [{text,start,end}] -> { words: [{text,start,end}], diffs: [{script, heard, at}] } ("heard" is '' for a word that was not heard,
 * "script" is '' for a spoken word that is not in the script).
 */
export function scriptOnAsr(script, asr) {
  const S = splitWords(script).filter((w) => normWord(w)), A = asr.filter((w) => normWord(w.text));
  if (!A.length || !S.length) return { words: [], diffs: [] };
  const n = S.length, m = A.length, sn = S.map(normWord), an = A.map((w) => normWord(w.text));
  // global alignment: a match is worth 2, a similar word 1, a gap costs 0.6
  const G = -0.6, H = Array.from({ length: n + 1 }, (_, i) => { const r = new Float64Array(m + 1); r[0] = i * G; return r; });
  for (let j = 1; j <= m; j++) H[0][j] = j * G;
  const val = (i, j) => { const q = similar(sn[i], an[j]); return q === 1 ? 2 : q >= 0.5 ? q : -1; };
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) H[i][j] = Math.max(H[i - 1][j - 1] + val(i - 1, j - 1), H[i - 1][j] + G, H[i][j - 1] + G);
  const pair = Array(n).fill(-1), extra = [];
  for (let i = n, j = m; i > 0 || j > 0;) {
    if (i && j && Math.abs(H[i][j] - (H[i - 1][j - 1] + val(i - 1, j - 1))) < 1e-9) { if (val(i - 1, j - 1) > 0) pair[i - 1] = j - 1; else extra.push(j - 1); i--; j--; }
    else if (i && Math.abs(H[i][j] - (H[i - 1][j] + G)) < 1e-9) i--;
    else { extra.push(j - 1); j--; }
  }
  const words = S.map((text, i) => (pair[i] >= 0 ? { text, start: A[pair[i]].start, end: A[pair[i]].end } : { text, start: NaN, end: NaN })), diffs = [];
  extra.reverse(); const usedExtra = new Set();
  for (let i = 0; i < n; i++) {
    if (pair[i] >= 0) { if (sn[i] !== an[pair[i]]) diffs.push({ script: S[i], heard: A[pair[i]].text, at: A[pair[i]].start }); continue; }
    let e = i; while (e < n && pair[e] < 0) e++;                     // run of script words without a partner
    const lo = i ? pair[i - 1] : -1, hi = e < n ? pair[e] : m, un = extra.filter((x) => x > lo && x < hi); un.forEach((x) => usedExtra.add(x));
    const from = un.length ? A[un[0]].start : i ? words[i - 1].end : 0, to = un.length ? A[un.at(-1)].end : e < n ? A[hi].start : A.at(-1).end;
    const W = S.slice(i, e).map(weightOf), tot = W.reduce((a, b) => a + b, 0), span = Math.max(to - from, 0.02 * W.length); let t = from;
    for (let k = i; k < e; k++) { const d = (span * W[k - i]) / tot; words[k].start = +t.toFixed(3); words[k].end = +(t += d).toFixed(3); }
    diffs.push({ script: S.slice(i, e).join(' '), heard: un.map((x) => A[x].text).join(' '), at: +from.toFixed(2) });
    i = e - 1;
  }
  for (const x of extra) if (!usedExtra.has(x)) diffs.push({ script: '', heard: A[x].text, at: A[x].start });
  // spelled-out joins ("New York" / "NewYork", "10" "%" / "10%") are the same words
  return { words, diffs: diffs.filter((d) => normWord(d.script) !== normWord(d.heard)).sort((a, b) => a.at - b.at) };
}
/** Sentence times from word times: words are in script order, so each sentence takes its own words. */
export function sentencesFromWords(sentences, words) {
  let k = 0;
  return sentences.map((text) => { const c = splitWords(text).filter((w) => normWord(w)).length, ws = words.slice(k, k + c); k += c; const at = words[Math.min(k, words.length) - 1]?.end ?? 0; return { text, start: ws[0]?.start ?? at, end: ws.at(-1)?.end ?? at }; });
}
