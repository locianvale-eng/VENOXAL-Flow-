/**
 * Which frame of an imported video belongs to a moment of the timeline.
 *
 * Asking a decoder for time n/30 is a coin toss: the frame's own timestamp is rounded (66.667 ms, not 66.6666...), so
 * about every third request landed a hair before the frame and gave the previous one again. So the frame is chosen here,
 * from the file's real timestamps, and the decoder is asked for the MIDDLE of that frame.
 */
import { ALL_FORMATS, BlobSource, CanvasSink, EncodedPacketSink, Input, type CanvasSinkOptions, type InputVideoTrack, type WrappedCanvas } from 'mediabunny';

/** start of every frame, seconds, first frame = 0; `end` = end of the last one; `first` = its time in the file */
export interface FrameTimes { ts: number[]; end: number; first: number }

/**
 * A moment belongs to the next frame once this much of the current one is over. Half would show 29.97 in 30 fps best, but
 * half (and every other round number) is exactly where trimmed clips land, and there rounding decides again.
 */
const TURN = 0.5863;

export function pickFrame(f: FrameTimes, src: number, loop: boolean): number {
  const n = f.ts.length; if (n < 2) return 0;
  let s = loop ? ((src % f.end) + f.end) % f.end : Math.max(0, src);
  if (s >= f.end) s = f.end - 1e-6;
  let lo = 0, hi = n - 1; while (lo < hi) { const m = (lo + hi + 1) >> 1; if (f.ts[m] <= s) lo = m; else hi = m - 1; }
  const next = lo + 1 < n ? f.ts[lo + 1] : f.end;
  if (s - f.ts[lo] > TURN * (next - f.ts[lo])) lo = lo + 1 < n ? lo + 1 : loop ? 0 : lo;
  return lo;
}
/** a clip made as long as its scene is up to a frame short of it (1.84 s = 55.2 frames): it holds its last frame there, it does not flash its first one before the cut */
export const loopsOver = (f: FrameTimes, clip: { mediaOffset?: number; duration: number; speed?: number; remap?: unknown[] }): boolean => !clip.remap?.length && (clip.mediaOffset ?? 0) + clip.duration * (clip.speed ?? 1) > f.end + 0.04;
/** time to ask a decoder for (first frame = 0): the middle of the frame that belongs to `src` */
export function frameMiddle(f: FrameTimes, src: number, loop: boolean): number {
  const i = pickFrame(f, src, loop); return (f.ts[i] + (i + 1 < f.ts.length ? f.ts[i + 1] : f.end)) / 2;
}

export async function trackFrameTimes(track: InputVideoTrack): Promise<FrameTimes | null> {
  const ts: number[] = []; let end = 0;
  for await (const p of new EncodedPacketSink(track).packets(undefined, undefined, { metadataOnly: true })) { ts.push(p.timestamp); end = Math.max(end, p.timestamp + p.duration); }
  if (!ts.length) return null;
  ts.sort((a, b) => a - b); const first = ts[0];   // packets come in decoding order
  const rel = ts.map((t) => t - first), step = rel.length > 1 ? rel[rel.length - 1] / (rel.length - 1) : 1 / 30;
  return { ts: rel, end: Math.max(end - first, rel[rel.length - 1] + step * 0.5), first };
}
/** null when the file cannot be read this way (the caller then uses plain times) */
export async function readFrameTimes(url: string): Promise<FrameTimes | null> {
  let input: Input | null = null;
  try {
    input = new Input({ source: new BlobSource(await (await fetch(url)).blob()), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack(); return track ? await trackFrameTimes(track) : null;
  } catch { return null; } finally { input?.dispose(); }
}

/** Reads single frames of one clip with WebCodecs, forwards without seeking. null when this browser cannot decode the file. */
export class ClipFrames {
  private forward: CanvasSink; private back: CanvasSink | null = null; private it: AsyncGenerator<WrappedCanvas, void, unknown> | null = null;
  private at = -1; private kept = new Map<number, WrappedCanvas['canvas']>(); private room = 3;
  private constructor(private input: Input, track: InputVideoTrack, readonly times: FrameTimes, private size: CanvasSinkOptions) { this.track = track; this.forward = new CanvasSink(track, { ...size, poolSize: 5 }); }
  private track: InputVideoTrack;

  static async open(url: string, width: number, height: number): Promise<ClipFrames | null> {
    let input: Input | null = null;
    try {
      input = new Input({ source: new BlobSource(await (await fetch(url)).blob()), formats: ALL_FORMATS });
      const track = await input.getPrimaryVideoTrack(), times = track && (await track.canDecode()) ? await trackFrameTimes(track) : null;
      if (!track || !times) { input.dispose(); return null; }
      const k = Math.min(1, Math.max(width / track.displayWidth, height / track.displayHeight));   // no bigger than it can be shown
      return new ClipFrames(input, track, times, { width: Math.max(2, Math.round(track.displayWidth * k)), height: Math.max(2, Math.round(track.displayHeight * k)), fit: 'fill', alpha: await track.canBeTransparent().catch(() => false) });
    } catch { input?.dispose(); return null; }
  }
  private indexOf(ts: number) { return pickFrame(this.times, ts - this.times.first, false); }
  private keep(i: number, c: WrappedCanvas['canvas']) { this.kept.delete(i); this.kept.set(i, c); while (this.kept.size > this.room) this.kept.delete(this.kept.keys().next().value!); }

  /** the frame for source time `src` */
  async get(src: number, loop: boolean): Promise<WrappedCanvas['canvas'] | null> {
    const i = pickFrame(this.times, src, loop), have = this.kept.get(i); if (have) return have;
    const t = (k: number) => this.times.first + this.times.ts[k] + 1e-5;
    if (i < this.at && this.at - i < 30) {   // backwards (reverse): a run of frames at once, not a new start for each
      await this.stop(); this.kept.clear(); this.room = 16; this.back ??= new CanvasSink(this.track, { ...this.size, poolSize: 18 });
      const from = Math.max(0, i - 14), wanted = Array.from({ length: i - from + 1 }, (_, k) => t(from + k)); let k = from;
      for await (const f of this.back.canvasesAtTimestamps(wanted)) { if (f) this.keep(k, f.canvas); k++; }
      this.at = i; return this.kept.get(i) ?? null;
    }
    if (!this.it || i < this.at || i - this.at > 60) { await this.stop(); this.kept.clear(); this.room = 3; this.it = this.forward.canvases(t(i)); this.at = -1; }
    for (;;) {
      const r = await this.it!.next(); if (r.done || !r.value) return [...this.kept.values()].at(-1) ?? null;
      this.at = this.indexOf(r.value.timestamp + 1e-5); this.keep(this.at, r.value.canvas); if (this.at >= i) return r.value.canvas;
    }
  }
  private async stop() { const it = this.it; this.it = null; await it?.return(undefined); }
  close() { this.kept.clear(); void this.stop().finally(() => this.input.dispose()); }
}
