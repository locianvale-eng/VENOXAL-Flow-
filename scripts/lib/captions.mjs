// Karaoke captions: spoken words -> phrases that all fit at ONE letter size. Split by measured width, not only by word count.
const table = (o) => Object.fromEntries(Object.entries(o).flatMap(([w, chars]) => [...chars].map((c) => [c, w / 100])));
/** advance widths in em of the two caption fonts (ExtraBold), measured in Chromium */
const WIDTHS = {
  Montserrat: table({ 24: "'", 28: '.,’:', 30: '!', 31: 'il', 32: 'j', 34: 'I', 39: '-', 40: '1', 41: 'f', 44: 'r', 45: 't', 55: 's', 56: 'zJ', 60: 'c23?', 61: 'L5', 62: 'vxy', 63: 'aT7', 64: 'eF', 65: 'S69', 67: 'oE8', 68: 'kZ0', 69: 'bpquY', 70: 'dghn4', 73: 'C', 74: 'PRX', 75: 'K', 77: 'BGV', 79: 'AU', 81: 'HN', 83: 'D', 85: 'OQ', 90: '%', 95: 'M', 96: 'w', 104: 'm', 118: 'W' }),
  Martel: table({ 32: 'j', 34: 'i', 35: 'l,', 36: 'J.!:', 38: "'", 39: 'I', 40: '’', 43: 'ft', 46: 'r', 47: '1', 50: '?', 52: 'cs', 53: '3', 54: 'z5', 57: 'ae', 58: 'y', 59: 'x', 60: 'gv27', 61: 'LS', 62: 'oqF48-', 63: 'b69', 64: 'dkuP', 65: 'pT', 66: 'E0', 67: 'Z', 68: 'Y', 69: 'hn', 70: 'BC', 71: 'KRV', 72: 'X', 75: 'A', 76: 'G', 77: 'OQ', 78: 'DU', 82: 'N', 85: 'wH', 93: '%', 98: 'M', 103: 'm', 106: 'W' }),
};
const GAP = 0.34;   // the constant space between words, see canvasCompositor.ts
export const wordEm = (text, font = 'Montserrat') => { const t = WIDTHS[font] ?? WIDTHS.Montserrat; return [...String(text)].reduce((a, c) => a + (t[c] ?? 0.7), 0); };
const lineEm = (ws) => ws.reduce((a, b) => a + b, 0) + GAP * (ws.length - 1) + 0.12;
/** where the second line starts (0 = one line) so that the wider line is as narrow as possible */
export function breakAt(em, avail, lines) {
  if (lines < 2 || em.length < 2 || lineEm(em) <= avail) return 0;
  let best = 0, w = Infinity; for (let i = 1; i < em.length; i++) { const m = Math.max(lineEm(em.slice(0, i)), lineEm(em.slice(i))); if (m < w - 1e-6) { w = m; best = i; } } return best;
}
const widest = (em, b) => (b ? Math.max(lineEm(em.slice(0, b)), lineEm(em.slice(b))) : lineEm(em));
const SMALL = /^(a|an|the|of|in|on|to|at|by|is|and|or|for|from|with|its|this|that|was|were|are)$/i;
/** the smallest share of `fontSize` one very long word may force on the whole video; a longer one shrinks alone */
export const FLOOR = 0.6;

/**
 * words [{text,start,end}] -> phrases [{words, br}]: at most `maxWords` words and `maxChars` letters, no wider than the frame at the size
 * all of them share. `br` = index of the first word of line two (0 = one line).
 */
export function splitPhrases(words, { fontSize, font = 'Montserrat', maxWords = 3, maxChars = 20, lines = 2, maxWidth = 76, W = 1080, H = 1920, pause = 0.35 }) {
  const fs = Math.max(12, Math.round((fontSize / 1080) * Math.max(W, H))), full = (W * Math.min(0.9, maxWidth / 100) * 0.96) / fs, em = words.map((w) => wordEm(w.text, font));
  const scale = Math.max(FLOOR, Math.min(1, ...em.map((e) => full / (e + 0.12)))), avail = full / scale, out = [];
  let from = 0;
  const cut = (a, b) => {   // the best way to divide words a..b-1, which are spoken in one breath
    const cost = [0], prev = [0];
    for (let j = 1; j <= b - a; j++) { cost[j] = Infinity; for (let i = Math.max(0, j - maxWords); i < j; i++) {
      const ws = words.slice(a + i, a + j), e = em.slice(a + i, a + j), chars = ws.map((w) => w.text).join(' ').length; if (ws.length > 1 && (chars > maxChars || widest(e, breakAt(e, avail, lines)) > avail + 1e-6)) continue;
      const c = cost[i] + 1 + 0.6 * (1 - Math.min(1, chars / maxChars)) ** 2 + (chars <= 3 ? 1 : 0) + (ws.at(-1).end - ws[0].start < 0.3 ? 0.8 : 0) + (a + j < b && SMALL.test(ws.at(-1).text) ? 0.35 : 0);
      if (c < cost[j]) { cost[j] = c; prev[j] = i; }
    } }
    const cuts = []; for (let j = b - a; j > 0; j = prev[j]) cuts.unshift([a + prev[j], a + j]);
    for (const [i, j] of cuts) out.push({ words: words.slice(i, j), br: breakAt(em.slice(i, j), avail, lines) });
  };
  words.forEach((w, i) => { const n = words[i + 1]; if (!n || /[.!?,;:।]["”’']?$/.test(w.text) || n.start - w.end > pause) { cut(from, i + 1); from = i + 1; } });
  return out;
}
