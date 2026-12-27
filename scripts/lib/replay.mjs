// Three reasons to watch a Short once more:
//   "hidden": { "sticker": "penguin", "at": "Bouvet Island", "fact": "...", "source": "https://..." }   one small true detail nobody mentions; the pinned comment asks for it
//   "bet":    { "question": "How long is it?", "a": "3 km", "b": "300 km", "right": "a" }                 a bet at about 40 %, the last scene shows who was right
//   the last line leads into the first one by meaning (loopCheck, run by holds.mjs)
import { mapClips, planEngine, sizeOfJob } from './guide.mjs';

const text = (x) => typeof x === 'string' && x.trim().length > 0;
export function replayProblem(story) {
  const h = story.hidden, b = story.bet;
  if (h !== undefined && !(h && typeof h === 'object' && (text(h.sticker) || text(h.image)) && (text(h.at) || Array.isArray(h.at)) && text(h.fact) && text(h.source))) return 'hidden needs sticker (or image), at (a place on one of the maps), fact (one true sentence) and source (where the fact stands): {"sticker":"penguin","at":"Bouvet Island","fact":"...","source":"https://..."}';
  if (b !== undefined && !(b && typeof b === 'object' && text(b.question) && text(b.a) && text(b.b) && ['a', 'b'].includes(b.right))) return 'bet needs question, a, b and right ("a" or "b"): {"question":"How long is it?","a":"3 km","b":"300 km","right":"a"}';
  if (b && [b.a, b.b].some((x) => x.length > 22)) return 'bet: an answer has at most 22 characters, so that it can be read in one look'; return '';
}
/** adds the two cards of the bet to the scenes; gives the second of the video at which it is offered */
export function placeBet(bet, scenes, starts, ends, sentences, wordTime) {
  const total = ends.at(-1), LEN = 3, card = { type: 'bet', question: bet.question, a: bet.a, b: bet.b }, spots = [];
  if (bet.word) spots.push(wordTime({ word: bet.word, occ: bet.occ })); else { for (let i = 0; i < scenes.length - 1; i++) for (const t of [starts[i] + 0.4, ...sentences[i].map((s) => s.end - 0.6)]) if (t > total * 0.25 && t < total * 0.6 && t + 1.8 < ends[i]) spots.push(t); }
  const t = spots.sort((a, b) => Math.abs(a - total * 0.4) - Math.abs(b - total * 0.4))[0] ?? total * 0.4, i = Math.max(0, starts.findLastIndex((s) => s <= t)), last = scenes.length - 1, add = (k, o) => (scenes[k].overlay = [...(scenes[k].overlay ?? []), o]);
  if (i === last) throw new Error('bet: it needs at least one more scene after it, where the answer is shown.');
  add(i, { ...card, t: +(t - starts[i]).toFixed(2), dur: +Math.min(LEN, ends[i] - t).toFixed(2) }); add(last, { ...card, right: bet.right, t: 0.35, dur: +Math.min(3.2, ends[last] - starts[last] - 0.4).toFixed(2) }); return t;
}
/** puts the small detail where its place is really in the picture for a moment; { text } = what to tell the person */
export async function placeHidden(job, h) {
  const { planMap } = await planEngine(), [W, H] = sizeOfJob(job), clips = mapClips(job), total = Math.max(...clips.map((c) => c.clip.startTime + c.clip.duration)); let before = null, best = null;
  for (const { n, clip, spec } of clips) {
    if (spec?.scene !== 'map') { before = null; continue; } const el = { type: 'sticker', at: h.at, ...(h.image ? { image: h.image } : { name: h.sticker }), size: h.size ?? 0.36, hidden: true, label: false };
    const p = await planMap({ ...spec, elements: [...(spec.elements ?? []), el] }, W, H, clip.duration, spec.after && before ? { cam: before } : null); before = p.cam(clip.duration); if (h.scene && h.scene !== n) continue; const ll = p.spot(h.at); if (!ll) continue;
    let from = null; for (let t = 0.6; t <= clip.duration + 1e-6; t += 0.1) { const q = p.view(t).at(ll), ok = q && q[0] > W * 0.09 && q[0] < W * 0.87 && q[1] > H * 0.17 && q[1] < H * 0.6 && t < clip.duration - 0.1; if (ok) { from ??= t; continue; } if (from !== null) rate(from, t - 0.1); from = null; } if (from !== null) rate(from, clip.duration);
    function rate(a, b) { if (b - a < 1) return; const s = Math.min(b - a, 3) - Math.abs((clip.startTime + (a + b) / 2) / total - 0.55) * 2; if (!best || s > best.s) best = { s, n, spec, el, start: clip.startTime, a, b }; }
  }
  if (!best) return { text: `hidden: ${Array.isArray(h.at) ? h.at.join(', ') : h.at} is never in the picture for a second. Take a place that one of the maps shows.`, ok: false };
  const len = Math.min(best.b - best.a, 2.6), t = +(best.a + (best.b - best.a - len) * 0.5).toFixed(2); best.spec.elements = [...(best.spec.elements ?? []), { ...best.el, t, ...(t + len < best.b - 0.05 ? { until: +(t + len).toFixed(2) } : {}) }];
  job.hidden = { what: h.sticker ?? 'detail', at: +(best.start + t).toFixed(1), fact: h.fact, source: h.source }; return { ok: true, text: `hidden: the ${job.hidden.what} is there for ${len.toFixed(1)} s at ${job.hidden.at} s (scene ${best.n}); the pinned comment asks for it` };
}

const STOP = new Set('the a an and or but of to in on at is are was were be been it its this that these those with from for by as so then than just only even still not no you your we our they their he she his her there here have has had do does did will would can could what why how who when where which very more most into over out up down about after before because every nobody never one two'.split(' '));
const stems = (s) => new Set(String(s).toLowerCase().replace(/[^\p{L}\p{N} ]/gu, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w)).map((w) => w.replace(/(ies)$/, 'y').replace(/(ing|ed|es|s)$/, '')));
const BYE = /\b(thanks|thank you|subscribe|follow (me|us)|see you|like this video|next (time|video)|goodbye|the end)\b/i, LEAD = /(^|\s)(so|because|and|but|which is why|that is why|that's why|until|unless|and that|back to)\b/i;
/** does the last line lead into the first one? { ok, kind, why } without any AI: same subject, open end, no goodbye */
export function loopCheck(lines) {
  const l = lines.map((s) => String(s ?? '').trim()).filter(Boolean); if (l.length < 2) return { ok: false, kind: 'none', why: 'there are less than two spoken lines' };
  const first = l[0], last = l.at(-1), a = stems(first), same = [...stems(last)].filter((w) => a.has(w)), open = /(\.\.\.|…|,|:|-)$/.test(last) || /^(so|because|and|but|which|until|unless)\b/i.test(last.split(/[.!?]\s+/).at(-1)), kind = /\?$/.test(last) ? 'question' : open ? 'half sentence' : same.length ? 'same subject' : 'statement';
  if (BYE.test(last)) return { ok: false, kind: 'goodbye', why: `"${last}" says goodbye, so the viewer goes. End with the thought that the first line begins with` };
  if (kind === 'half sentence' || same.length >= 2 || (same.length && (LEAD.test(last) || kind === 'question'))) return { ok: true, kind, why: same.length ? `both speak of ${same.slice(0, 3).join(', ')}` : 'the last line stays open and the first one can finish it' };
  return { ok: false, kind, why: `nothing in "${last}" leads back to "${first}". Name the same thing again, or stop in the middle of a sentence that the first line finishes` };
}
