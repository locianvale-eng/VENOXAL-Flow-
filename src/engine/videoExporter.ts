import { clipSourceTime } from './clipFx';
import { frameMiddle, loopsOver, trackFrameTimes, type FrameTimes } from './frameTimes';
import { ensureProjectFonts } from './fontLoader';
import { addPower, applyDucking, duckingPlan, envelopeFor } from './ducking';
import { prepareProjectScenes } from './scenes/sceneClips';
import {
  ALL_FORMATS,
  AudioBufferSink,
  AudioBufferSource,
  BlobSource,
  BufferTarget,
  CanvasSink,
  CanvasSource,
  getFirstEncodableAudioCodec,
  getFirstEncodableVideoCodec,
  Input,
  InputVideoTrack,
  MovOutputFormat,
  Mp4OutputFormat,
  Output,
  StreamTarget,
  type StreamTargetChunk,
  type AudioCodec,
  type VideoCodec,
  type WrappedCanvas,
} from 'mediabunny';
import { applyPalette, GIFEncoder, quantize } from 'gifenc';
import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';
import { scheduleProceduralNote } from './audioSynth';
import {
  computeClipSourceTime,
  ensureMediaLoaded,
  type ExternalVideoFrame,
  type MediaElementCache,
  renderCompositeFrame,
} from './canvasCompositor';
import {
  collectAudioEvents,
  EXPORT_AUDIO_CHANNELS,
  EXPORT_AUDIO_SAMPLE_RATE,
  type ExportPlan,
  exportFileName,
  frameTime,
  isClipActiveAt,
  planExport,
  type SampleAudioEvent,
} from './exportPlan';

export interface ExportResult {
  blobUrl: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  width: number;
  height: number;
  fps: number;
  durationSec: number;
  videoCodec: string;
  /** null when the export has no sound (GIF, or nothing audible on the timeline). */
  audioCodec: string | null;
  /** Frees the finished file (blobUrl stops working). */
  dispose: () => void;
}

export interface ExportOptions {
  /** Render only the first N seconds as a quick preview. Omit for the full timeline. */
  previewSeconds?: number;
  signal?: AbortSignal;
}

type ProgressFn = (percent: number, stage: string) => void;

const CODEC_LABELS: Record<string, string> = {
  avc: 'H.264',
  hevc: 'H.265',
  vp9: 'VP9',
  av1: 'AV1',
  aac: 'AAC',
  opus: 'Opus',
  gif: 'GIF',
};

export function codecLabel(codec: string | null): string {
  if (!codec) return 'none';
  return CODEC_LABELS[codec] || codec.toUpperCase();
}

function checkAborted(signal?: AbortSignal) {
  if (signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
}

/**
 * Renders the whole timeline to a real video file: every frame at the chosen resolution and frame
 * rate, encoded with WebCodecs and muxed into MP4 or MOV with the mixed-down audio of every track.
 * GIF exports are rendered frame by frame and encoded in JavaScript (GIF has no sound).
 */
export async function exportTimelineVideo(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  onProgress: ProgressFn,
  options: ExportOptions = {}
): Promise<ExportResult> {
  const plan = planExport(project, { previewSeconds: options.previewSeconds });
  const preview = Boolean(options.previewSeconds);

  onProgress(1, 'Loading media...');
  await preloadImages(project, assets, cache);
  await ensureProjectFonts(project);
  await prepareProjectScenes(project, plan.width, plan.height, undefined, 15 * 60_000);
  checkAborted(options.signal);

  const frames = await openVideoFrameSources(project, assets, cache, plan);
  try {
    if (plan.container === 'gif') {
      return await encodeGif(project, assets, cache, plan, frames, onProgress, options.signal, preview);
    }
    return await encodeVideo(project, assets, cache, plan, frames, onProgress, options.signal, preview);
  } finally {
    frames.dispose();
  }
}

/* -------------------------------------------------------------------------------------------------
 * Images
 * -----------------------------------------------------------------------------------------------*/

async function preloadImages(project: StudioProject, assets: Record<string, MediaAsset>, cache: MediaElementCache) {
  const waits: Promise<unknown>[] = [];
  for (const track of project.tracks) {
    for (const clip of track.clips) {
      const asset = clip.assetId ? assets[clip.assetId] : undefined;
      if (asset?.kind !== 'image') continue;
      const el = ensureMediaLoaded(asset, cache);
      if (el instanceof HTMLImageElement && !(el.complete && el.naturalWidth > 0)) {
        waits.push(el.decode().catch(() => undefined));
      }
    }
  }
  await Promise.all(waits);
}

/* -------------------------------------------------------------------------------------------------
 * Video frames: decode the exact frame each clip needs at each output frame
 * -----------------------------------------------------------------------------------------------*/

interface VideoFrameSources {
  /** Frames for every visible video clip at output frame `index`. Must be called with increasing index. */
  framesAt(index: number): Promise<Map<string, ExternalVideoFrame>>;
  dispose(): void;
}

interface ClipFrameReader {
  clip: TimelineClip;
  next(sourceTime: number): Promise<ExternalVideoFrame | null>;
  close(): void;
}

/** source time of a clip, with its speed ramp, freeze or reverse (the compositor uses the same) */
const sourceTimeOf = (clip: TimelineClip, t: number) => clipSourceTime(clip, Math.max(0, t - clip.startTime), () => computeClipSourceTime(clip, t));

interface OpenedVideoInput {
  frames: FrameTimes | null;
  input: Input | null;
  track: InputVideoTrack | null;
  firstTimestamp: number;
  duration: number;
}

async function openVideoFrameSources(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  plan: ExportPlan
): Promise<VideoFrameSources> {
  const visualTracks = project.tracks.filter((t) => (t.type === 'video' || t.type === 'overlay') && t.visible);
  const videoClips: TimelineClip[] = [];
  for (const track of visualTracks) {
    for (const clip of track.clips) {
      const asset = clip.assetId ? assets[clip.assetId] : undefined;
      if (asset?.kind === 'video' && asset.objectUrl) videoClips.push(clip);
    }
  }

  const inputs = new Map<string, OpenedVideoInput>();
  const readers = new Map<string, ClipFrameReader>();

  for (const clip of videoClips) {
    const asset = assets[clip.assetId!];
    let opened = inputs.get(asset.id);
    if (!opened) {
      opened = await openVideoInput(asset);
      inputs.set(asset.id, opened);
    }

    // Source timestamps this clip needs, in output-frame order (matches the compositor's looping).
    const loopDuration = Math.max(0.1, opened.duration || clip.sourceDuration), frames = opened.frames, loops = !!frames && loopsOver(frames, clip);
    const times: number[] = [];
    for (let i = 0; i < plan.totalFrames; i++) {
      const t = frameTime(i, plan.fps);
      if (isClipActiveAt(clip, t)) { const src = sourceTimeOf(clip, t); times.push(frames ? frameMiddle(frames, src, loops) : src % loopDuration); }
    }
    if (times.length === 0) continue;

    readers.set(
      clip.id,
      opened.track
        ? createSinkReader(clip, opened.track, opened.firstTimestamp, times, plan)
        : createElementReader(clip, asset, cache)
    );
  }

  return {
    async framesAt(index: number) {
      const t = frameTime(index, plan.fps);
      const out = new Map<string, ExternalVideoFrame>();
      for (const [id, reader] of readers) {
        if (t > reader.clip.startTime + reader.clip.duration) {
          reader.close(); // a long video has many clips: free the decoder as soon as a clip is over
          readers.delete(id);
          continue;
        }
        if (!isClipActiveAt(reader.clip, t)) continue;
        const frame = await reader.next(sourceTimeOf(reader.clip, t));
        if (frame) out.set(reader.clip.id, frame);
      }
      return out;
    },
    dispose() {
      for (const reader of readers.values()) reader.close();
      for (const opened of inputs.values()) opened.input?.dispose();
    },
  };
}

async function openVideoInput(asset: MediaAsset): Promise<OpenedVideoInput> {
  try {
    const blob = await (await fetch(asset.objectUrl!)).blob();
    const input = new Input({ source: new BlobSource(blob), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    if (!track || !(await track.canDecode())) {
      input.dispose();
      return { input: null, track: null, frames: null, firstTimestamp: 0, duration: asset.duration };
    }
    const [firstTimestamp, end, frames] = await Promise.all([track.getFirstTimestamp(), track.computeDuration(), trackFrameTimes(track).catch(() => null)]);
    return { input, track, frames, firstTimestamp, duration: Math.max(0.1, end - firstTimestamp) };
  } catch {
    return { input: null, track: null, frames: null, firstTimestamp: 0, duration: asset.duration };
  }
}

function createSinkReader(
  clip: TimelineClip,
  track: InputVideoTrack,
  firstTimestamp: number,
  times: number[],
  plan: ExportPlan
): ClipFrameReader {
  // Decode at no more than the output size, keeping the source aspect ratio.
  const scale = Math.min(1, Math.max(plan.width / track.displayWidth, plan.height / track.displayHeight));
  const sink = new CanvasSink(track, {
    width: Math.max(2, Math.round(track.displayWidth * scale)),
    height: Math.max(2, Math.round(track.displayHeight * scale)),
    fit: 'fill',
    poolSize: 2, // use the same canvases again: a new one per frame piles up gigabytes in a long video
  });
  const iterator = sink.canvasesAtTimestamps(times.map((t) => t + firstTimestamp));
  let last: ExternalVideoFrame | null = null;
  return {
    clip,
    async next() {
      const result = await iterator.next();
      const wrapped = result.done ? null : (result.value as WrappedCanvas | null);
      if (wrapped) {
        last = { image: wrapped.canvas, width: wrapped.canvas.width, height: wrapped.canvas.height };
      }
      return last;
    },
    close() {
      last = null;
      void iterator.return(undefined);
    },
  };
}

/** Fallback for files WebCodecs can't decode: seek the <video> element and wait for the frame. */
function createElementReader(clip: TimelineClip, asset: MediaAsset, cache: MediaElementCache): ClipFrameReader {
  return {
    clip,
    async next(sourceTime: number) {
      const el = ensureMediaLoaded(asset, cache);
      if (!(el instanceof HTMLVideoElement)) return null;
      if (el.readyState < 1) {
        await new Promise<void>((resolve) => {
          el.addEventListener('loadedmetadata', () => resolve(), { once: true });
          setTimeout(resolve, 3000);
        });
      }
      const target = sourceTime % Math.max(0.1, el.duration || clip.sourceDuration);
      if (Math.abs(el.currentTime - target) > 0.001 || el.readyState < 2) {
        await new Promise<void>((resolve) => {
          el.addEventListener('seeked', () => resolve(), { once: true });
          el.currentTime = target;
          setTimeout(resolve, 2000);
        });
      }
      if (el.readyState < 2) return null;
      return { image: el, width: el.videoWidth, height: el.videoHeight };
    },
    close() {},
  };
}

/* -------------------------------------------------------------------------------------------------
 * Audio mixdown
 * -----------------------------------------------------------------------------------------------*/

async function decodeSampleSource(
  event: SampleAudioEvent,
  asset: MediaAsset,
  ctx: BaseAudioContext
): Promise<AudioBuffer | null> {
  const bytes = await (await fetch(asset.objectUrl!)).arrayBuffer();
  try {
    return await ctx.decodeAudioData(bytes.slice(0));
  } catch {
    if (event.source !== 'video-file') return null;
  }
  // Some containers aren't understood by decodeAudioData; decode the soundtrack with WebCodecs.
  const input = new Input({ source: new BlobSource(new Blob([bytes])), formats: ALL_FORMATS });
  try {
    const track = await input.getPrimaryAudioTrack();
    if (!track || !(await track.canDecode())) return null;
    const sink = new AudioBufferSink(track);
    const parts: AudioBuffer[] = [];
    let total = 0;
    for await (const { buffer } of sink.buffers()) {
      parts.push(buffer);
      total += buffer.length;
    }
    if (total === 0) return null;
    const channels = parts[0].numberOfChannels;
    const out = new AudioBuffer({ length: total, numberOfChannels: channels, sampleRate: parts[0].sampleRate });
    let offset = 0;
    for (const part of parts) {
      for (let c = 0; c < channels; c++) {
        out.copyToChannel(part.getChannelData(Math.min(c, part.numberOfChannels - 1)), c, offset);
      }
      offset += part.length;
    }
    return out;
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}

/** Renders every audible clip of the timeline into one stereo buffer. Returns null when silent. */
export async function mixTimelineAudio(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  duration: number,
  onProgress?: ProgressFn
): Promise<AudioBuffer | null> {
  const events = collectAudioEvents(project, assets, duration);
  if (events.length === 0) return null;

  const length = Math.max(1, Math.ceil(duration * EXPORT_AUDIO_SAMPLE_RATE));
  const ctx = new OfflineAudioContext(EXPORT_AUDIO_CHANNELS, length, EXPORT_AUDIO_SAMPLE_RATE);
  const master = ctx.createGain();
  master.gain.value = 1;
  // Gentle limiter so stacked tracks don't clip.
  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -2;
  limiter.knee.value = 2;
  limiter.ratio.value = 12;
  limiter.attack.value = 0.003;
  limiter.release.value = 0.12;
  master.connect(limiter);
  limiter.connect(ctx.destination);

  const musicBus = ctx.createGain();
  musicBus.connect(master);
  const voiceEnv = envelopeFor(duration), musicEnv = envelopeFor(duration);

  const decoded = new Map<string, AudioBuffer | null>();
  let scheduled = 0;

  for (const event of events) {
    if (event.type === 'note') {
      scheduleProceduralNote(ctx, master, event.time, event.beatIndex, event.gain, event.style);
      scheduled++;
      continue;
    }

    const asset = assets[event.assetId];
    if (!decoded.has(event.assetId)) {
      onProgress?.(3, `Decoding audio: ${asset.name}`);
      decoded.set(event.assetId, await decodeSampleSource(event, asset, ctx).catch(() => null));
    }
    const buffer = decoded.get(event.assetId);
    if (!buffer) continue;

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = event.speed;
    if (event.loop && buffer.duration > 0) {
      src.loop = true;
      src.loopStart = 0;
      src.loopEnd = buffer.duration;
    }

    const gain = ctx.createGain();
    const start = event.startTime;
    const end = event.startTime + event.duration;
    const fadeIn = Math.min(event.fadeIn, event.clipDuration / 2);
    const fadeOut = Math.min(event.fadeOut, event.clipDuration / 2);
    const fadeOutStart = event.startTime + event.clipDuration - fadeOut;
    gain.gain.setValueAtTime(fadeIn > 0 ? 0 : event.volume, start);
    if (fadeIn > 0) gain.gain.linearRampToValueAtTime(event.volume, start + fadeIn);
    if (fadeOut > 0 && fadeOutStart < end) {
      gain.gain.setValueAtTime(event.volume, fadeOutStart);
      gain.gain.linearRampToValueAtTime(0, event.startTime + event.clipDuration);
    }

    src.connect(gain);
    gain.connect(event.role === 'music' ? musicBus : master);
    if (event.role === 'voice' || event.role === 'music') {
      addPower(event.role === 'voice' ? voiceEnv : musicEnv, buffer.getChannelData(0), buffer.sampleRate, { ...event, start: event.startTime });
    }
    const offset = event.loop ? event.offset % Math.max(0.01, buffer.duration) : event.offset;
    if (!event.loop && offset >= buffer.duration) continue;
    src.start(start, offset);
    src.stop(end);
    scheduled++;
  }

  if (scheduled === 0) return null;
  applyDucking(musicBus.gain, duckingPlan(voiceEnv, musicEnv));
  onProgress?.(4, 'Mixing audio tracks...');
  return ctx.startRendering();
}

function sliceAudioBuffer(buffer: AudioBuffer, from: number, to: number): AudioBuffer {
  const length = Math.max(1, to - from);
  const out = new AudioBuffer({ length, numberOfChannels: buffer.numberOfChannels, sampleRate: buffer.sampleRate });
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    out.copyToChannel(buffer.getChannelData(c).subarray(from, to), c);
  }
  return out;
}

/* -------------------------------------------------------------------------------------------------
 * MP4 / MOV
 * -----------------------------------------------------------------------------------------------*/

function createFrameCanvas(plan: ExportPlan): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const ctx = canvas.getContext('2d', { willReadFrequently: plan.container === 'gif' });
  if (!ctx) throw new Error('Could not initialize the export canvas.');
  return { canvas, ctx };
}

interface DiskFile {
  writable: WritableStream<StreamTargetChunk>;
  file(): Promise<File>;
  remove(): Promise<void>;
}

const DISK_PREFIX = 'export-';

/** A private file of this app on disk (OPFS), or null where the browser has none (then the video is built in memory). */
async function openDiskFile(ext: string): Promise<DiskFile | null> {
  try {
    const root = await navigator.storage.getDirectory();
    // files left behind by closed tabs
    for await (const name of (root as unknown as { keys(): AsyncIterable<string> }).keys()) {
      if (name.startsWith(DISK_PREFIX) && Date.now() - Number(name.split('-')[1]) > 24 * 3_600_000) await root.removeEntry(name).catch(() => undefined);
    }
    const name = `${DISK_PREFIX}${Date.now()}-${Math.random().toString(36).slice(2)}.${ext}`;
    const handle = await root.getFileHandle(name, { create: true });
    const writable = (await handle.createWritable()) as unknown as WritableStream<StreamTargetChunk>;
    return { writable, file: () => handle.getFile(), remove: () => root.removeEntry(name).catch(() => undefined) };
  } catch {
    return null;
  }
}

async function encodeVideo(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  plan: ExportPlan,
  frames: VideoFrameSources,
  onProgress: ProgressFn,
  signal: AbortSignal | undefined,
  preview: boolean
): Promise<ExportResult> {
  if (typeof VideoEncoder === 'undefined') {
    throw new Error(
      'This browser cannot encode video (WebCodecs is missing). Use a current Chrome, Edge, Safari or Firefox.'
    );
  }

  // The finished video goes to a file on disk while it is made, so its length is not limited by memory.
  const disk = await openDiskFile(plan.container);
  const formatOptions = { fastStart: disk ? 'reserve' : 'in-memory' } as const;
  const format = plan.container === 'mov' ? new MovOutputFormat(formatOptions) : new Mp4OutputFormat(formatOptions);
  const supportedVideo = format.getSupportedVideoCodecs();
  const videoCodec = await getFirstEncodableVideoCodec(
    plan.videoCodecs.filter((c) => supportedVideo.includes(c as VideoCodec)) as VideoCodec[],
    { width: plan.width, height: plan.height, bitrate: plan.videoBitrate }
  );
  if (!videoCodec) {
    throw new Error(
      `This browser can't encode ${plan.width}×${plan.height} video in ${plan.container.toUpperCase()}. Try a lower resolution.`
    );
  }

  const mixed = plan.includeAudio ? await mixTimelineAudio(project, assets, plan.duration, onProgress) : null;
  checkAborted(signal);

  let audioCodec: AudioCodec | null = null;
  if (mixed) {
    const supportedAudio = format.getSupportedAudioCodecs();
    audioCodec = await getFirstEncodableAudioCodec(
      (['aac', 'opus'] as AudioCodec[]).filter((c) => supportedAudio.includes(c)),
      { numberOfChannels: EXPORT_AUDIO_CHANNELS, sampleRate: EXPORT_AUDIO_SAMPLE_RATE, bitrate: 192_000 }
    );
    if (!audioCodec) {
      throw new Error('This browser cannot encode audio (no AAC or Opus encoder available).');
    }
  }

  const { canvas, ctx } = createFrameCanvas(plan);
  const output = new Output({ format, target: disk ? new StreamTarget(disk.writable, { chunked: true, chunkSize: 4 * 1024 * 1024 }) : new BufferTarget() });
  const videoSource = new CanvasSource(canvas, {
    codec: videoCodec,
    bitrate: plan.videoBitrate,
    keyFrameInterval: 2,
  });
  output.addVideoTrack(videoSource, { frameRate: plan.fps, maximumPacketCount: plan.totalFrames + 8 });

  let audioSource: AudioBufferSource | null = null;
  if (mixed && audioCodec) {
    audioSource = new AudioBufferSource({ codec: audioCodec, bitrate: 192_000 });
    // AAC packets hold 1024 samples, Opus 960 (or fewer: leave room)
    output.addAudioTrack(audioSource, { maximumPacketCount: Math.ceil((mixed.length / 480) * 1.02) + 64 });
  }

  await output.start();

  try {
    let audioWritten = 0;
    const audioChunk = EXPORT_AUDIO_SAMPLE_RATE; // one second at a time, interleaved with video
    const frameDuration = 1 / plan.fps;
    const resLabel = `${plan.width}×${plan.height}`;

    for (let i = 0; i < plan.totalFrames; i++) {
      checkAborted(signal);
      const t = frameTime(i, plan.fps);
      const videoFrames = await frames.framesAt(i);
      renderCompositeFrame(ctx, project, assets, cache, t, false, true, videoFrames);
      await videoSource.add(t, frameDuration);

      if (audioSource && mixed) {
        const wanted = Math.min(mixed.length, Math.ceil((t + 1) * EXPORT_AUDIO_SAMPLE_RATE));
        while (audioWritten < wanted) {
          const to = Math.min(mixed.length, audioWritten + audioChunk);
          await audioSource.add(sliceAudioBuffer(mixed, audioWritten, to));
          audioWritten = to;
        }
      }

      const pct = 5 + Math.round(((i + 1) / plan.totalFrames) * 90);
      onProgress(pct, `Encoding frame ${i + 1} / ${plan.totalFrames} (${resLabel}, ${plan.fps}fps)`);
    }

    if (audioSource && mixed) {
      while (audioWritten < mixed.length) {
        const to = Math.min(mixed.length, audioWritten + audioChunk);
        await audioSource.add(sliceAudioBuffer(mixed, audioWritten, to));
        audioWritten = to;
      }
    }

    onProgress(97, 'Finalizing file...');
    await output.finalize();
  } catch (err) {
    if (output.state !== 'finalized' && output.state !== 'canceled') await output.cancel().catch(() => undefined);
    await disk?.remove();
    throw err;
  }

  const type = plan.container === 'mov' ? 'video/quicktime' : 'video/mp4';
  const mimeType = await output.getMimeType();
  let blob: Blob;
  if (disk) {
    const file = await disk.file();
    blob = file.slice(0, file.size, type);
  } else {
    const buffer = (output.target as BufferTarget).buffer;
    if (!buffer) throw new Error('Encoder produced no data.');
    blob = new Blob([buffer], { type });
  }

  onProgress(100, 'Export complete');
  const blobUrl = URL.createObjectURL(blob);
  return {
    blobUrl,
    fileName: exportFileName(project, plan, preview),
    mimeType,
    sizeBytes: blob.size,
    width: plan.width,
    height: plan.height,
    fps: plan.fps,
    durationSec: plan.duration,
    videoCodec,
    audioCodec: audioSource ? audioCodec : null,
    dispose: () => {
      URL.revokeObjectURL(blobUrl);
      void disk?.remove();
    },
  };
}

/* -------------------------------------------------------------------------------------------------
 * GIF
 * -----------------------------------------------------------------------------------------------*/

async function encodeGif(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  cache: MediaElementCache,
  plan: ExportPlan,
  frames: VideoFrameSources,
  onProgress: ProgressFn,
  signal: AbortSignal | undefined,
  preview: boolean
): Promise<ExportResult> {
  const { ctx } = createFrameCanvas(plan);
  const gif = GIFEncoder();
  const delayMs = Math.round(1000 / plan.fps);

  for (let i = 0; i < plan.totalFrames; i++) {
    checkAborted(signal);
    const t = frameTime(i, plan.fps);
    const videoFrames = await frames.framesAt(i);
    renderCompositeFrame(ctx, project, assets, cache, t, false, true, videoFrames);
    const { data } = ctx.getImageData(0, 0, plan.width, plan.height);
    const palette = quantize(data, 256);
    const index = applyPalette(data, palette);
    gif.writeFrame(index, plan.width, plan.height, { palette, delay: delayMs, repeat: 0 });

    onProgress(5 + Math.round(((i + 1) / plan.totalFrames) * 92), `Encoding GIF frame ${i + 1} / ${plan.totalFrames}`);
    // Let the UI breathe between frames.
    if (i % 4 === 3) await new Promise((r) => setTimeout(r, 0));
  }

  gif.finish();
  const bytes = gif.bytes();
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'image/gif' });
  onProgress(100, 'Export complete');
  const blobUrl = URL.createObjectURL(blob);
  return {
    blobUrl,
    fileName: exportFileName(project, plan, preview),
    mimeType: 'image/gif',
    sizeBytes: blob.size,
    width: plan.width,
    height: plan.height,
    fps: plan.fps,
    durationSec: plan.duration,
    videoCodec: 'gif',
    audioCodec: null,
    dispose: () => URL.revokeObjectURL(blobUrl),
  };
}
