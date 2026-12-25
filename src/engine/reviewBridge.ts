/**
 * Browser side of Claude's "look, listen and check" tools: contact sheets of
 * the whole video, a picture of the soundtrack, speech-to-text, automatic
 * captions and a full review that lists mistakes with ready-made fixes.
 *
 * Called from useClaudeBridge for every command it does not handle itself.
 */
import type { MediaAsset, StudioProject } from '../types/studio';
import { prepareProjectScenes } from './scenes/sceneClips';
import { renderCompositeFrame, type MediaElementCache } from './canvasCompositor';
import { getCanvasDimensions } from './exportEstimator';
import { mixTimelineAudio } from './videoExporter';
import { analyzeAudio, downmixAndResample, summarizeCurve, type AudioReport } from './review/audioAnalysis';
import { computeFrameStats, findFrameIssues, type FrameStats, type LumaThumb } from './review/frameAnalysis';
import {
  applyAutoCaptions,
  buildCaptionCues,
  chunksToWords,
  cuesToSrt,
  defaultCueOptions,
  type AutoCaptionStyle,
} from './review/captionCues';
import { audioIssues, checkTimeline, frameIssues, summarizeIssues, type MeasureText, type ReviewIssue } from './review/timelineChecks';
import { transcribeAudio, WHISPER_MODELS, type WhisperModelSize } from './speechToText';

export interface ReviewDeps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  mediaCache: MediaElementCache;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  notify: (message: string) => void;
}

export interface ImageResult {
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

export const REVIEW_COMMANDS = ['contact_sheet', 'audio_overview', 'transcribe_audio', 'auto_captions', 'review_video', 'shorts_analyze'] as const;

const num = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

/** Waits for seeking videos, and for videos and photos just added (e.g. by script_to_video) that have no frame yet. */
async function waitForVideoSeeks(cache: MediaElementCache, timeoutMs = 1500): Promise<void> {
  const videos = [...cache.videos.values()].filter((v) => v.seeking || (v.readyState < 2 && !v.error));
  const images = [...cache.images.values()].filter((img) => !img.complete);
  if (videos.length === 0 && images.length === 0) return;
  await Promise.race([
    Promise.all([
      ...videos.map(
        (v) =>
          new Promise<void>((r) => {
            v.addEventListener('seeked', () => r(), { once: true });
            v.addEventListener('loadeddata', () => r(), { once: true });
            v.addEventListener('error', () => r(), { once: true });
          })
      ),
      ...images.map(
        (img) =>
          new Promise<void>((r) => {
            img.addEventListener('load', () => r(), { once: true });
            img.addEventListener('error', () => r(), { once: true });
          })
      ),
    ]),
    new Promise((r) => setTimeout(r, timeoutMs)),
  ]);
}

export function makeCanvas(w: number, h: number) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(w));
  canvas.height = Math.max(1, Math.round(h));
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('Could not create a canvas.');
  return { canvas, ctx };
}

/** Renders one finished frame (grading, captions, overlays) at a width. */
export async function renderFrame(d: ReviewDeps, time: number, width: number) {
  const dims = getCanvasDimensions(d.project.exportSettings.resolution, d.project.exportSettings.aspectRatio);
  const scale = Math.min(1, width / dims.width);
  const { canvas, ctx } = makeCanvas(dims.width * scale, dims.height * scale);
  await prepareProjectScenes(d.project, canvas.width, canvas.height, time, 12_000);
  renderCompositeFrame(ctx, d.project, d.assets, d.mediaCache, time, false, true);
  await waitForVideoSeeks(d.mediaCache);
  renderCompositeFrame(ctx, d.project, d.assets, d.mediaCache, time, false, true);
  return { canvas, ctx };
}

export function toImage(canvas: HTMLCanvasElement, quality = 0.82): ImageResult {
  const url = canvas.toDataURL('image/jpeg', quality);
  return { base64: url.split(',')[1], mimeType: 'image/jpeg', width: canvas.width, height: canvas.height };
}

const fmt = (t: number) => {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(1).padStart(4, '0')}`;
};

/** A grid of frames with their times, so Claude sees the whole video in one image. */
export async function contactSheetAt(d: ReviewDeps, times: number[], columns: number, labels?: string[]): Promise<ImageResult> {
  const dims = getCanvasDimensions(d.project.exportSettings.resolution, d.project.exportSettings.aspectRatio);
  const cols = Math.max(1, Math.min(columns, times.length));
  const rows = Math.ceil(times.length / cols);
  // Keep the sheet within ~1600 px wide and readable.
  const cellW = Math.round(Math.min(400, 1600 / cols));
  const cellH = Math.round((cellW * dims.height) / dims.width);
  const pad = 6;
  const labelH = 18;
  const { canvas, ctx } = makeCanvas(cols * (cellW + pad) + pad, rows * (cellH + labelH + pad) + pad);
  ctx.fillStyle = '#111318';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  for (let i = 0; i < times.length; i++) {
    const { canvas: frame } = await renderFrame(d, times[i], cellW);
    const x = pad + (i % cols) * (cellW + pad);
    const y = pad + Math.floor(i / cols) * (cellH + labelH + pad);
    ctx.drawImage(frame, x, y + labelH, cellW, cellH);
    ctx.fillStyle = '#E8EAF0';
    ctx.font = '600 12px system-ui, sans-serif';
    ctx.textBaseline = 'top';
    const label = labels?.[i] ? `${fmt(times[i])}  ${labels[i]}` : `#${i + 1}  ${fmt(times[i])}`;
    ctx.fillText(label.slice(0, Math.floor(cellW / 6.5)), x + 2, y + 3);
  }
  return toImage(canvas);
}

async function mixedAudio(d: ReviewDeps): Promise<AudioBuffer | null> {
  return mixTimelineAudio(d.project, d.assets, d.project.duration);
}

function channels(buffer: AudioBuffer): Float32Array[] {
  return Array.from({ length: buffer.numberOfChannels }, (_, c) => buffer.getChannelData(c));
}

/** Draws the loudness curve with silence, clipping and caption spans marked. */
function drawAudioPicture(d: ReviewDeps, report: AudioReport | null): ImageResult {
  const W = 1200;
  const H = 300;
  const { canvas, ctx } = makeCanvas(W, H);
  const dur = Math.max(0.1, d.project.duration);
  const x = (t: number) => (t / dur) * W;
  const top = 10;
  const bottom = 220;
  const yDb = (db: number) => top + ((0 - Math.max(-60, Math.min(0, db))) / 60) * (bottom - top);
  ctx.fillStyle = '#0F1115';
  ctx.fillRect(0, 0, W, H);
  // dB grid
  ctx.font = '11px system-ui, sans-serif';
  for (const db of [0, -6, -14, -24, -40, -60]) {
    ctx.strokeStyle = db === -14 ? 'rgba(80,200,120,0.5)' : 'rgba(255,255,255,0.12)';
    ctx.beginPath();
    ctx.moveTo(0, yDb(db));
    ctx.lineTo(W, yDb(db));
    ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillText(`${db} dB`, 4, yDb(db) - 2);
  }
  if (report) {
    ctx.fillStyle = 'rgba(120,120,255,0.18)';
    for (const r of report.silentRanges) ctx.fillRect(x(r.start), top, Math.max(1, x(r.end) - x(r.start)), bottom - top);
    // peaks
    ctx.strokeStyle = 'rgba(255,200,80,0.55)';
    ctx.beginPath();
    report.windows.forEach((w, i) => (i ? ctx.lineTo(x(w.time), yDb(w.peakDb)) : ctx.moveTo(x(w.time), yDb(w.peakDb))));
    ctx.stroke();
    // rms fill
    ctx.fillStyle = 'rgba(80,170,255,0.75)';
    ctx.beginPath();
    ctx.moveTo(0, bottom);
    report.windows.forEach((w) => ctx.lineTo(x(w.time), yDb(w.rmsDb)));
    ctx.lineTo(x(report.durationSec), bottom);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(255,60,60,0.9)';
    for (const r of report.clippedRanges) ctx.fillRect(x(r.start), top, Math.max(2, x(r.end) - x(r.start)), 8);
  } else {
    ctx.fillStyle = '#E8EAF0';
    ctx.font = '600 16px system-ui, sans-serif';
    ctx.fillText('No sound on the timeline', W / 2 - 100, (top + bottom) / 2);
  }
  // Caption spans
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText('captions', 4, 238);
  ctx.fillStyle = 'rgba(250,210,90,0.85)';
  for (const t of d.project.tracks.filter((tr) => tr.type === 'text')) {
    for (const c of t.clips) ctx.fillRect(x(c.startTime), 244, Math.max(2, x(c.duration)), 10);
  }
  // Clip boundaries of picture tracks
  ctx.fillStyle = 'rgba(255,255,255,0.6)';
  ctx.fillText('cuts', 4, 268);
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  for (const t of d.project.tracks.filter((tr) => tr.type === 'video' || tr.type === 'overlay')) {
    for (const c of t.clips) {
      ctx.beginPath();
      ctx.moveTo(x(c.startTime), 262);
      ctx.lineTo(x(c.startTime), 278);
      ctx.stroke();
    }
  }
  // time ruler
  ctx.fillStyle = 'rgba(255,255,255,0.7)';
  const step = dur > 120 ? 15 : dur > 40 ? 5 : dur > 15 ? 2 : 1;
  for (let t = 0; t <= dur; t += step) ctx.fillText(`${t}s`, Math.min(W - 24, x(t) + 2), 294);
  return toImage(canvas, 0.9);
}

function canvasMeasure(): MeasureText {
  const { ctx } = makeCanvas(4, 4);
  return (line, fontPx, family) => {
    ctx.font = `700 ${fontPx}px "${family}", "Plus Jakarta Sans", sans-serif`;
    return ctx.measureText(line).width;
  };
}

async function transcribeProject(d: ReviewDeps, args: Record<string, unknown>) {
  const buffer = await mixedAudio(d);
  if (!buffer) throw new Error('There is no sound on the timeline to transcribe.');
  const samples = downmixAndResample(channels(buffer), buffer.sampleRate, 16_000);
  const model = (typeof args.model === 'string' && args.model in WHISPER_MODELS ? args.model : 'base') as WhisperModelSize;
  const result = await transcribeAudio(samples, {
    model,
    language: typeof args.language === 'string' && args.language.toLowerCase() !== 'auto' ? args.language : undefined,
    task: args.translate === true ? 'translate' : 'transcribe',
    onProgress: (m) => d.notify(`Claude: ${m}`),
  });
  const words = chunksToWords(result.chunks, d.project.duration);
  return { result, words };
}

export async function handleReviewCommand(command: string, args: Record<string, unknown>, d: ReviewDeps): Promise<unknown> {
  switch (command) {
    case 'contact_sheet': {
      const start = Math.max(0, num(args.start, 0));
      const end = Math.min(d.project.duration, num(args.end, d.project.duration));
      if (end <= start) throw new Error('end must be after start.');
      const count = Math.round(Math.max(1, Math.min(48, num(args.count, 12))));
      const columns = Math.round(Math.max(1, Math.min(8, num(args.columns, 4))));
      const times = Array.isArray(args.times)
        ? (args.times as unknown[]).filter((t): t is number => typeof t === 'number').slice(0, 48).map((t) => Math.max(0, Math.min(t, d.project.duration)))
        : Array.from({ length: count }, (_, i) => Number((start + ((end - start) * (i + 0.5)) / count).toFixed(2)));
      return { image: await contactSheetAt(d, times, columns), times };
    }

    case 'audio_overview': {
      const buffer = await mixedAudio(d);
      const report = buffer ? analyzeAudio(channels(buffer), buffer.sampleRate) : null;
      const image = drawAudioPicture(d, report);
      const summary = report
        ? {
            durationSec: report.durationSec,
            peakDb: report.peakDb,
            approxLufs: report.approxLufs,
            averageRmsDb: report.averageRmsDb,
            clippedSamples: report.clippedSamples,
            clippedRanges: report.clippedRanges,
            silentRanges: report.silentRanges,
            // "time:rmsDb" every ~1/30 of the video, compact
            loudnessCurve: summarizeCurve(report.windows, 30)
              .map((w) => `${w.time}s:${w.rmsDb}dB`)
              .join(' '),
          }
        : { hasAudio: false };
      return { image, summary, issues: audioIssues(d.project, report, d.assets) };
    }

    case 'transcribe_audio': {
      const { result, words } = await transcribeProject(d, args);
      const cues = buildCaptionCues(words, defaultCueOptions(d.project.exportSettings.aspectRatio));
      return {
        text: result.text,
        segments: result.chunks.length > 0 && words.length > 0 ? cues.map((c) => ({ start: c.start, end: c.end, text: c.text.replace(/\n/g, ' ') })) : [],
        wordCount: words.length,
        model: result.model,
        device: result.device,
        seconds: result.seconds,
      };
    }

    case 'shorts_analyze': {
      // Everything make_shorts needs from a long video: word timings and the loudness curve.
      const { result, words } = await transcribeProject(d, { ...args, model: args.model ?? 'base' });
      const buffer = await mixedAudio(d);
      const report = buffer ? analyzeAudio(channels(buffer), buffer.sampleRate, { windowSec: 1 }) : null;
      return {
        projectId: d.project.id,
        durationSec: d.project.duration,
        // [start, end, text] keeps long transcripts small.
        words: words.map((w) => [Number(w.start.toFixed(2)), Number(w.end.toFixed(2)), w.text]),
        energy: report ? report.windows.map((w) => [Number(w.time.toFixed(1)), Number(w.rmsDb.toFixed(1))]) : [],
        model: result.model,
        device: result.device,
        seconds: result.seconds,
      };
    }

    case 'auto_captions': {
      const { result, words } = await transcribeProject(d, args);
      if (words.length === 0) return { applied: 0, message: 'No speech was found in the audio.', model: result.model };
      const opts = defaultCueOptions(d.project.exportSettings.aspectRatio);
      if (typeof args.maxCharsPerLine === 'number') opts.maxCharsPerLine = Math.max(8, Math.min(60, Math.round(args.maxCharsPerLine)));
      if (typeof args.maxLines === 'number') opts.maxLines = args.maxLines >= 2 ? 2 : 1;
      const cues = buildCaptionCues(words, opts);
      const style: AutoCaptionStyle = {
        fontSize: typeof args.fontSize === 'number' ? args.fontSize : undefined,
        y: typeof args.y === 'number' ? Math.max(5, Math.min(95, args.y)) : undefined,
      };
      const replace = args.replace !== false;
      d.commitProject((prev) => applyAutoCaptions(prev, cues, { replace, style }));
      d.notify(`Claude added ${cues.length} captions from speech`);
      return {
        applied: cues.length,
        cues: cues.map((c) => ({ start: c.start, end: c.end, text: c.text })),
        srt: cuesToSrt(cues),
        transcript: result.text,
        model: result.model,
        device: result.device,
        seconds: result.seconds,
      };
    }

    case 'review_video': {
      const project = d.project;
      const dims = getCanvasDimensions(project.exportSettings.resolution, project.exportSettings.aspectRatio);
      const issues: ReviewIssue[] = checkTimeline(project, { width: dims.width, height: dims.height, measure: canvasMeasure() });
      const sampleFps = Math.max(0.5, Math.min(8, num(args.sampleFps, 2)));
      const step = 1 / sampleFps;
      const frames: FrameStats[] = [];
      if (args.frames !== false) {
        let prev: LumaThumb | undefined;
        const maxSamples = 600;
        const total = Math.min(maxSamples, Math.ceil(project.duration / step));
        const realStep = project.duration / Math.max(1, total);
        d.notify(`Claude is watching the video (${total} frames)…`);
        for (let i = 0; i < total; i++) {
          const t = i * realStep;
          const { canvas, ctx } = await renderFrame(d, t, 192);
          const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const { stats, thumb } = computeFrameStats(img.data, canvas.width, canvas.height, t, prev);
          frames.push(stats);
          prev = thumb;
        }
        issues.push(...frameIssues(project, findFrameIssues(frames, { step: realStep })));
      }
      let audio: AudioReport | null = null;
      if (args.audio !== false) {
        d.notify('Claude is listening to the sound…');
        const buffer = await mixedAudio(d);
        audio = buffer ? analyzeAudio(channels(buffer), buffer.sampleRate) : null;
        issues.push(...audioIssues(project, audio, d.assets));
      }
      const summary = summarizeIssues(issues);
      // Picture of the problem moments (errors and warnings first).
      const flagged = summary.issues
        .filter((i) => i.severity !== 'info' && !(i.end !== undefined && i.end - i.start >= project.duration * 0.9))
        .slice(0, 12);
      const image =
        args.sheet === false || flagged.length === 0
          ? undefined
          : await contactSheetAt(
              d,
              flagged.map((i) => Math.min(project.duration, i.end !== undefined ? (i.start + i.end) / 2 : i.start)),
              4,
              flagged.map((i) => i.type)
            );
      d.notify(`Claude review: ${summary.errors} errors, ${summary.warnings} warnings`);
      return {
        ...summary,
        checked: {
          durationSec: project.duration,
          framesSampled: frames.length,
          audio: audio
            ? { peakDb: audio.peakDb, approxLufs: audio.approxLufs, clippedSamples: audio.clippedSamples }
            : args.audio === false
              ? 'skipped'
              : 'no sound',
        },
        image,
      };
    }

    default:
      throw new Error(`Unknown command "${command}".`);
  }
}
