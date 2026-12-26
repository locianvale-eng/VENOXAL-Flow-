// A copy of a picture that is cheap for Claude to look at. A picture costs one token for every 28 x 28 dots (at most 4784),
// so 1700 tokens are about 1.3 megapixels: enough to judge 16 frames. The big file stays for people and for a closer look.
import { spawnSync } from 'node:child_process';

export const TOKENS = 1700;
export const tokensOf = (w, h) => Math.ceil(w / 28) * Math.ceil(h / 28);
/** the largest size with the same shape that costs at most `max` tokens; never larger than the picture */
export function smallSize(w, h, max = TOKENS) {
  let k = Math.min(1, Math.sqrt((max * 784) / (w * h))); const at = () => [Math.max(2, Math.floor((w * k) / 2) * 2), Math.max(2, Math.floor((h * k) / 2) * 2)];
  while (tokensOf(...at()) > max) k *= 0.99; return at();
}
export function smallCopy(from, to, max = TOKENS) {
  const [w, h] = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', from], { encoding: 'utf8' }).stdout.trim().split(',').map(Number);
  const [W, H] = smallSize(w, h, max), r = spawnSync('ffmpeg', ['-y', '-v', 'error', '-i', from, '-vf', `scale=${W}:${H}:flags=lanczos`, '-frames:v', '1', '-q:v', '3', to], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`small copy: ${r.stderr}`); return { width: W, height: H, tokens: tokensOf(W, H) };
}
