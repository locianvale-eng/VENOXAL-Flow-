/**
 * Finds the best moments of a long video for Shorts / Reels from its
 * transcript (word timings) and loudness, so Claude can turn one long video
 * into 5-10 vertical clips.
 *
 * Pure and browser/server safe, so it is unit tested. Speech recognition
 * runs in the browser (speechToText.ts); this only scores what it heard.
 */
import type { TranscriptWord } from '../review/captionCues';

export interface EnergyPoint {
  time: number;
  /** RMS level in dBFS. */
  rmsDb: number;
}

export interface Sentence {
  start: number;
  end: number;
  text: string;
  words: number;
}

export interface MomentOptions {
  /** How many moments to return. */
  count: number;
  minSeconds: number;
  maxSeconds: number;
  /** Length that scores best. */
  targetSeconds: number;
  /** Seconds kept free between two picked moments. */
  minGap: number;
}

export interface ShortMoment {
  rank: number;
  start: number;
  end: number;
  duration: number;
  /** 0-100. */
  score: number;
  reasons: string[];
  /** The first sentence: what a viewer hears first. */
  opening: string;
  /** A short on-screen hook made from the strongest sentence (Claude should usually write a better one). */
  suggestedHook: string;
  text: string;
}

export const DEFAULT_MOMENT_OPTIONS: MomentOptions = { count: 6, minSeconds: 15, maxSeconds: 60, targetSeconds: 35, minGap: 2 };

const r2 = (n: number) => Math.round(n * 100) / 100;
const endsSentence = (w: string) => /[.!?।…]["')\]]?$/.test(w);

/** Words a strong opening often has: a question, a promise, a number, a surprise. */
const HOOK_WORDS = [
  'why', 'how', 'what', 'secret', 'mistake', 'mistakes', 'never', 'always', 'best', 'worst', 'stop', 'nobody',
  'everyone', 'truth', 'actually', 'biggest', 'only', 'first', 'last', 'crazy', 'insane', 'shocking', 'wrong',
  'free', 'money', 'easy', 'fast', 'hack', 'trick', 'tip', 'tips', 'learn', 'changed', 'imagine', 'listen',
  'important', 'problem', 'reason', 'reasons', 'rule', 'rules', 'step', 'steps', 'you', "you're", 'your',
  'love', 'hate', 'fear', 'win', 'lost', 'fail', 'failed', 'success', 'story', 'happened', 'realized',
];
const FILLERS = new Set(['um', 'uh', 'erm', 'hmm', 'like', 'basically', 'so', 'okay', 'ok', 'yeah', 'right']);
const WEAK_STARTS = new Set(['and', 'but', 'so', 'or', 'because', 'then', 'also', 'which', 'that']);

const norm = (w: string) => w.toLowerCase().replace(/[^a-z0-9'\u0900-\u097F]/g, '');

/** Joins words into sentences, breaking on end punctuation or a pause. */
export function wordsToSentences(words: TranscriptWord[], pauseGap = 0.9, maxSentenceSec = 14): Sentence[] {
  const out: Sentence[] = [];
  let cur: TranscriptWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    out.push({
      start: cur[0].start,
      end: cur[cur.length - 1].end,
      text: cur.map((w) => w.text.trim()).filter(Boolean).join(' '),
      words: cur.length,
    });
    cur = [];
  };
  for (const w of words) {
    if (!w.text.trim()) continue;
    const prev = cur[cur.length - 1];
    if (prev && (w.start - prev.end > pauseGap || w.end - cur[0].start > maxSentenceSec)) flush();
    cur.push(w);
    if (endsSentence(w.text.trim())) flush();
  }
  flush();
  return out;
}

/** 0-1: how strongly a sentence grabs attention as an opening line. */
export function hookStrength(sentence: string): { value: number; why: string[] } {
  const why: string[] = [];
  const words = sentence.split(/\s+/).map(norm).filter(Boolean);
  if (!words.length) return { value: 0, why };
  let v = 0;
  if (/\?\s*$/.test(sentence.trim()) || ['why', 'how', 'what'].includes(words[0])) {
    v += 0.35;
    why.push('opens with a question');
  }
  if (/\d/.test(sentence)) {
    v += 0.2;
    why.push('has a number');
  }
  const hits = words.filter((w) => HOOK_WORDS.includes(w));
  if (hits.length) {
    v += Math.min(0.35, hits.length * 0.12);
    why.push(`strong words: ${[...new Set(hits)].slice(0, 4).join(', ')}`);
  }
  if (words.length >= 4 && words.length <= 16) v += 0.15;
  if (WEAK_STARTS.has(words[0])) {
    v -= 0.3;
    why.push(`starts mid-thought ("${words[0]}")`);
  }
  return { value: Math.max(0, Math.min(1, v)), why };
}

function meanEnergy(energy: EnergyPoint[], start: number, end: number): number | null {
  const pts = energy.filter((e) => e.time >= start && e.time <= end && e.rmsDb > -90);
  if (!pts.length) return null;
  return pts.reduce((a, e) => a + e.rmsDb, 0) / pts.length;
}

/** Short hook text (max ~6 words) from the punchiest sentence of a moment. */
export function suggestHook(sentences: Sentence[]): string {
  const best = [...sentences].sort((a, b) => hookStrength(b.text).value - hookStrength(a.text).value)[0];
  if (!best) return '';
  const words = best.text.replace(/["“”]/g, '').split(/\s+/).filter(Boolean);
  const startIdx = WEAK_STARTS.has(norm(words[0] ?? '')) ? 1 : 0;
  const cut = words.slice(startIdx, startIdx + 7).join(' ');
  const clean = cut.replace(/[,;:\-–]+$/, '').trim();
  return (words.length - startIdx > 7 ? `${clean}…` : clean).replace(/^\w/, (c) => c.toUpperCase());
}

interface Candidate {
  start: number;
  end: number;
  sentences: Sentence[];
  score: number;
  reasons: string[];
}

function scoreWindow(sents: Sentence[], energy: EnergyPoint[], avgDb: number | null, opts: MomentOptions): Candidate {
  const start = sents[0].start;
  const end = sents[sents.length - 1].end;
  const dur = end - start;
  const reasons: string[] = [];
  const hook = hookStrength(sents[0].text);
  let score = hook.value * 35;
  if (hook.value >= 0.4) reasons.push(`strong opening (${hook.why.join('; ')})`);
  else if (hook.why.some((w) => w.startsWith('starts mid-thought'))) reasons.push(hook.why.find((w) => w.startsWith('starts'))!);

  const allWords = sents.flatMap((s) => s.text.split(/\s+/).map(norm).filter(Boolean));
  const wps = allWords.length / Math.max(1, dur);
  // 2.2-3.6 words a second is lively talk; much slower has long pauses.
  const pace = wps >= 2.2 && wps <= 3.8 ? 1 : wps < 2.2 ? Math.max(0, (wps - 1) / 1.2) : Math.max(0, 1 - (wps - 3.8) / 2);
  score += pace * 15;
  if (pace > 0.8) reasons.push('lively pace');

  // Gaps between sentences = dead air inside the clip.
  let gaps = 0;
  for (let i = 1; i < sents.length; i++) gaps += Math.max(0, sents[i].start - sents[i - 1].end - 0.3);
  const deadShare = gaps / Math.max(1, dur);
  score += (1 - Math.min(1, deadShare * 4)) * 10;
  if (deadShare > 0.15) reasons.push('has long pauses');

  const fillers = allWords.filter((w) => FILLERS.has(w)).length / Math.max(1, allWords.length);
  score += (1 - Math.min(1, fillers * 8)) * 8;
  if (fillers > 0.08) reasons.push('many filler words');

  const lastText = sents[sents.length - 1].text.trim();
  if (/[.!?।…]["')\]]?$/.test(lastText)) {
    score += 10;
    reasons.push('ends on a complete sentence');
  }

  // Strongest line anywhere in the clip (a payoff).
  const peak = Math.max(...sents.map((s) => hookStrength(s.text).value));
  score += peak * 8;

  const e = avgDb !== null ? meanEnergy(energy, start, end) : null;
  if (e !== null && avgDb !== null) {
    const lift = Math.max(-1, Math.min(1, (e - avgDb) / 6));
    score += (lift + 1) * 5; // 0-10
    if (lift > 0.3) reasons.push('louder, more energetic than the rest');
  } else score += 5;

  // Prefer lengths near the target.
  const off = Math.abs(dur - opts.targetSeconds) / Math.max(1, opts.maxSeconds - opts.minSeconds);
  score += (1 - Math.min(1, off * 1.5)) * 6;

  return { start, end, sentences: sents, score, reasons };
}

/**
 * Picks the best non-overlapping moments. Each moment starts at a sentence
 * start and ends at a sentence end, between minSeconds and maxSeconds long.
 */
export function findShortMoments(
  words: TranscriptWord[],
  energy: EnergyPoint[] = [],
  options: Partial<MomentOptions> = {}
): ShortMoment[] {
  const opts = { ...DEFAULT_MOMENT_OPTIONS, ...options };
  opts.maxSeconds = Math.max(opts.minSeconds + 1, opts.maxSeconds);
  opts.targetSeconds = Math.max(opts.minSeconds, Math.min(opts.maxSeconds, opts.targetSeconds));
  const sentences = wordsToSentences(words);
  if (!sentences.length) return [];
  const voiced = energy.filter((e) => e.rmsDb > -60);
  const avgDb = voiced.length ? voiced.reduce((a, e) => a + e.rmsDb, 0) / voiced.length : null;

  const candidates: Candidate[] = [];
  for (let i = 0; i < sentences.length; i++) {
    for (let j = i; j < sentences.length; j++) {
      const dur = sentences[j].end - sentences[i].start;
      if (dur > opts.maxSeconds) break;
      if (dur < opts.minSeconds) continue;
      candidates.push(scoreWindow(sentences.slice(i, j + 1), energy, avgDb, opts));
    }
  }
  // A talk shorter than minSeconds still gives one clip: the whole thing.
  if (!candidates.length) candidates.push(scoreWindow(sentences, energy, avgDb, opts));

  candidates.sort((a, b) => b.score - a.score || a.start - b.start);
  const picked: Candidate[] = [];
  for (const c of candidates) {
    if (picked.length >= opts.count) break;
    if (picked.some((p) => c.start < p.end + opts.minGap && c.end > p.start - opts.minGap)) continue;
    picked.push(c);
  }
  return picked.map((c, i) => ({
    rank: i + 1,
    start: r2(Math.max(0, c.start - 0.15)),
    end: r2(c.end + 0.35),
    duration: r2(c.end + 0.35 - Math.max(0, c.start - 0.15)),
    score: Math.round(Math.max(0, Math.min(100, c.score))),
    reasons: c.reasons,
    opening: c.sentences[0].text,
    suggestedHook: suggestHook(c.sentences),
    text: c.sentences.map((s) => s.text).join(' '),
  }));
}
