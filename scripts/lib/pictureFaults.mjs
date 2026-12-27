// Faults of the satellite pictures themselves, found in the finished video (called by look.mjs): blurred while the camera is close, and sea that is brown, grey or cloudy.
import { gather } from './look.mjs';

/** where the camera is close enough that the picture has to be sharp */
export const CLOSE = 8.6;
/** share of the sea dots that are not blue: rgb = one small frame (w x h), sea = [[x, y], ...] as shares of the picture, busy = boxes of texts and other things */
export function dirtySea(rgb, w, h, sea, busy = []) {
  let n = 0, bad = 0; for (const [x, y] of sea) {
    if (busy.some((b) => x > b.x - 0.02 && x < b.x + b.w + 0.02 && y > b.y - 0.02 && y < b.y + b.h + 0.02)) continue;
    const i = (Math.min(h - 1, Math.floor(y * h)) * w + Math.min(w - 1, Math.floor(x * w))) * 3, r = rgb[i], g = rgb[i + 1], b = rgb[i + 2], l = r * 0.299 + g * 0.587 + b * 0.114; n++;
    if ((l > 34 && r > b * 0.94) || (l > 62 && b - r < 22 && g - r < 18)) bad++;   // brown or grey; clean sea is blue, shallows are turquoise
  }
  return { n, share: n ? bad / n : 0 };
}
/** notes: [{ t, share, n }] of the frames looked at -> findings */
export const seaProblems = (notes, step) => gather(notes.filter((x) => x.n >= 40 && x.share > 0.03).map((x) => ({ key: 'sea', kind: 'dirty sea', t: x.t, level: 'bad', text: `the sea shows brown or grey patches (${Math.round(x.share * 100)} % of it): read the satellite pictures again (delete library/tiles/s2), or go less close` })), step, step * 1.5);
