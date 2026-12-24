/**
 * Browser side of Claude's media tools: import files the server hands over,
 * find the beats of the music on the timeline, beat-sync the cuts and apply
 * ready-made templates. Each change is committed as one undo step.
 */
import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';
import { guessAudioRole } from './audioRole';
import { extractAudioWaveform } from './audioSynth';
import { extractVideoThumbnails } from './canvasCompositor';
import { detectBeats, mixdownForAnalysis, proceduralBeatTimes, sourceBeatsToTimeline, type BeatAnalysis } from './beatDetection';
import { beatSyncProject, type BeatSyncOptions } from './beatSync';
import { mediaKindFromName, placeImportedMedia, type ImportKind, type ImportPlacement } from './mediaImport';
import { applyTemplate, type ApplyTemplateOptions } from './videoTemplates';
import { placeVoiceover, type PlaceVoiceoverOptions } from './voiceover';
import { buildScriptVideo, SCENE_BACKGROUNDS, type BuildScriptVideoOptions, type ScriptSceneInput } from './scriptVideo';
import { getCanvasDimensions } from './exportEstimator';
import { modelFormatOf } from './modelLoader';
import { storeModelFile } from './modelFiles';
import { modelClipSpec } from './scene3dRenderer';
import { prepareProjectScenes } from './scenes/sceneClips';

export interface MediaCommandDeps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  addAsset?: (asset: MediaAsset) => void;
  notify: (message: string) => void;
}

export const MEDIA_COMMANDS = ['import_media', 'detect_beats', 'beat_sync', 'apply_template', 'place_voiceover', 'build_script_video'] as const;

export function isMediaCommand(command: string): boolean {
  return (MEDIA_COMMANDS as readonly string[]).includes(command);
}

interface IncomingFile {
  url: string;
  name: string;
  mimeType?: string;
  /** known kind of sound, else it is guessed */
  audioRole?: MediaAsset['audioRole'];
}

function loadVideoMeta(url: string): Promise<{ duration: number; width?: number; height?: number }> {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    v.onloadedmetadata = () => resolve({ duration: Math.max(0.5, v.duration || 8), width: v.videoWidth, height: v.videoHeight });
    v.onerror = () => resolve({ duration: 8 });
    v.src = url;
  });
}

function loadImageMeta(url: string): Promise<{ width?: number; height?: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
    img.onerror = () => resolve({});
    img.src = url;
  });
}

type ImportedItem = Parameters<typeof placeImportedMedia>[1][number];

async function readAsset(file: IncomingFile, index: number, seed: string, overlay = false): Promise<ImportedItem> {
  const model = modelFormatOf(file.name), kind = mediaKindFromName(file.name, file.mimeType);
  if (!kind && !model) throw new Error(`"${file.name}" is not a video, photo or audio file.`);
  const res = await fetch(file.url);
  if (!res.ok) throw new Error(`Could not load "${file.name}" from the app server (${res.status}).`);
  const blob = await res.blob();
  const typed = new File([blob], file.name, { type: file.mimeType || blob.type });
  const id = `asset_imp_${seed}_${index}`;
  if (model) {
    const m = await storeModelFile(typed);
    return { kind: 'model', asset: { id, name: m.name, kind: 'procedural-3d', duration: 3600 }, scene3d: modelClipSpec({ driveFileId: m.driveFileId, name: file.name, format: m.format, transparent: overlay }) };
  }
  const objectUrl = URL.createObjectURL(typed);

  if (kind === 'audio') {
    const { waveform, duration, shape } = await extractAudioWaveform(typed, 96);
    return { kind, asset: { id, name: file.name, kind: 'audio', objectUrl, duration, waveform, audioRole: file.audioRole ?? guessAudioRole(file.name, shape) } };
  }
  if (kind === 'video') {
    const meta = await loadVideoMeta(objectUrl);
    const thumbnails = await extractVideoThumbnails(objectUrl, 6).catch(() => []);
    return { kind, asset: { id, name: file.name, kind: 'video', objectUrl, ...meta, thumbnails } };
  }
  const meta = await loadImageMeta(objectUrl);
  return { kind: 'image', asset: { id, name: file.name, kind: 'image', objectUrl, duration: 3600, ...meta } };
}

/** A soft two-colour gradient picture for a scene without footage. */
async function backgroundAsset(aspect: StudioProject['exportSettings']['aspectRatio'], index: number, seed: string): Promise<MediaAsset> {
  const dims = getCanvasDimensions('720p', aspect);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(dims.width);
  canvas.height = Math.round(dims.height);
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw scene backgrounds.');
  const [top, bottom] = SCENE_BACKGROUNDS[index % SCENE_BACKGROUNDS.length];
  const g = ctx.createLinearGradient(0, 0, canvas.width * 0.4, canvas.height);
  g.addColorStop(0, top);
  g.addColorStop(1, bottom);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const glow = ctx.createRadialGradient(canvas.width * 0.7, canvas.height * 0.3, 0, canvas.width * 0.7, canvas.height * 0.3, Math.max(canvas.width, canvas.height) * 0.6);
  glow.addColorStop(0, 'rgba(255,255,255,0.18)');
  glow.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not draw a background.'))), 'image/png'));
  return {
    id: `asset_bg_${seed}_${index}`,
    name: `Background ${index + 1}`,
    kind: 'image',
    objectUrl: URL.createObjectURL(blob),
    duration: 3600,
    width: canvas.width,
    height: canvas.height,
  };
}

interface IncomingVoiceLine extends IncomingFile {
  text: string;
  duration: number;
  start?: number;
}

// ---------------------------------------------------------------- beats

const beatCache = new Map<string, BeatAnalysis>();

async function analyzeAsset(asset: MediaAsset): Promise<BeatAnalysis> {
  const cached = beatCache.get(asset.id);
  if (cached) return cached;
  if (!asset.objectUrl) throw new Error(`"${asset.name}" has no audio data to analyse.`);
  const data = await fetch(asset.objectUrl).then((r) => r.arrayBuffer());
  const Ctx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const ctx = new Ctx(1, 1, 44100);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(data);
  } catch {
    throw new Error(`Could not decode the sound of "${asset.name}" in this browser.`);
  }
  const channels = Array.from({ length: buffer.numberOfChannels }, (_, i) => buffer.getChannelData(i));
  const { samples, sampleRate } = mixdownForAnalysis(channels, buffer.sampleRate);
  const result = detectBeats(samples, sampleRate);
  beatCache.set(asset.id, result);
  return result;
}

function findClipAnywhere(project: StudioProject, clipId: string): TimelineClip | null {
  for (const t of project.tracks) {
    const c = t.clips.find((x) => x.id === clipId);
    if (c) return c;
  }
  return null;
}

/**
 * The music clip to follow: the one asked for, else the longest unmuted clip on an
 * audio track, preferring the user's own music over the built-in demo music.
 */
export function pickMusicClip(project: StudioProject, assets: Record<string, MediaAsset>, clipId?: string): TimelineClip | null {
  if (clipId) return findClipAnywhere(project, clipId);
  const isFile = (c: TimelineClip) => (c.assetId ? assets[c.assetId]?.kind === 'audio' : false);
  let best: TimelineClip | null = null;
  for (const t of project.tracks) {
    if (t.type !== 'audio' || t.muted) continue;
    for (const c of t.clips) {
      if (c.muted) continue;
      if (!best || (isFile(c) && !isFile(best)) || (isFile(c) === isFile(best) && c.duration > best.duration)) best = c;
    }
  }
  return best;
}

export async function timelineBeats(
  project: StudioProject,
  assets: Record<string, MediaAsset>,
  clipId?: string
): Promise<{ clip: TimelineClip; bpm: number; confidence: number; beats: number[]; source: string } | null> {
  const clip = pickMusicClip(project, assets, clipId);
  if (!clip) {
    if (clipId) throw new Error(`No clip with id "${clipId}".`);
    return null;
  }
  const asset = clip.assetId ? assets[clip.assetId] : undefined;
  if (!asset || asset.kind === 'procedural-audio') {
    const style = asset?.audioStyle ?? 'shrine-koto';
    const beats = proceduralBeatTimes(clip, style);
    const step = beats.length > 1 ? beats[1] - beats[0] : 0.75;
    return { clip, bpm: Number((60 / step).toFixed(1)), confidence: 1, beats, source: `built-in music (${style})` };
  }
  if (asset.kind !== 'audio' && asset.kind !== 'video') throw new Error(`"${asset.name}" has no sound to find beats in.`);
  const analysis = await analyzeAsset(asset);
  return {
    clip,
    bpm: analysis.bpm,
    confidence: analysis.confidence,
    beats: sourceBeatsToTimeline(analysis.beats, clip),
    source: asset.name,
  };
}

// ---------------------------------------------------------------- dispatcher

const r2 = (n: number) => Number(n.toFixed(2));

export async function runMediaCommand(command: string, args: Record<string, unknown>, d: MediaCommandDeps): Promise<unknown> {
  switch (command) {
    case 'import_media': {
      const files = Array.isArray(args.files) ? (args.files as IncomingFile[]) : [];
      if (files.length === 0) throw new Error('No files to import.');
      if (!d.addAsset) throw new Error('This version of the editor cannot add media from Claude.');
      const seed = Date.now().toString(36);
      const items: ImportedItem[] = [], placement = (args.placement ?? {}) as ImportPlacement;
      for (let i = 0; i < files.length; i++) items.push(await readAsset(files[i], i, seed, placement.track === 'overlay'));
      // Dry run on the current state for the report; the commit re-runs it on the latest state.
      const preview = placeImportedMedia(d.project, items, placement, seed);
      items.forEach(({ asset, kind }) => kind !== 'model' && d.addAsset!(asset));
      d.commitProject((prev) => placeImportedMedia(prev, items, placement, seed).project);
      d.notify(items.length === 1 ? `Claude imported "${items[0].asset.name}"` : `Claude imported ${items.length} files`);
      return {
        imported: preview.placed.map((p, i) => ({
          ...p,
          sourceDurationSec: r2(items[i].asset.duration === 3600 ? 0 : items[i].asset.duration),
          width: items[i].asset.width,
          height: items[i].asset.height,
        })),
        projectDurationSec: preview.project.duration,
      };
    }

    case 'detect_beats': {
      const found = await timelineBeats(d.project, d.assets, typeof args.clipId === 'string' ? args.clipId : undefined);
      if (!found) throw new Error('There is no music on the timeline. Import an audio file first (import_media).');
      return {
        musicClipId: found.clip.id,
        source: found.source,
        bpm: found.bpm,
        confidence: found.confidence,
        beatCount: found.beats.length,
        beats: found.beats,
        note: found.confidence < 0.15 ? 'The beat is not very clear in this music; cuts may feel loose.' : undefined,
      };
    }

    case 'beat_sync': {
      const found = await timelineBeats(d.project, d.assets, typeof args.musicClipId === 'string' ? args.musicClipId : undefined);
      if (!found) throw new Error('There is no music on the timeline. Import an audio file first (import_media).');
      const opts = args as BeatSyncOptions;
      const result = beatSyncProject(d.project, d.assets, found.beats, opts);
      const changed = (opts.mode ?? 'montage') === 'cut' ? result.cuts > 0 : result.segments > 0;
      if (changed) {
        d.commitProject((prev) => beatSyncProject(prev, d.assets, found.beats, opts).project);
        d.notify(`Claude: ${result.message}`);
      }
      return { bpm: found.bpm, musicClipId: found.clip.id, cuts: result.cuts, shots: result.segments, message: result.message };
    }

    case 'apply_template': {
      const templateId = String(args.templateId ?? '');
      const opts: ApplyTemplateOptions = {
        title: typeof args.title === 'string' ? args.title : undefined,
        captions: Array.isArray(args.captions) ? (args.captions as ApplyTemplateOptions['captions']) : undefined,
        endText: typeof args.endText === 'string' ? args.endText : undefined,
        durationSec: typeof args.durationSec === 'number' ? args.durationSec : undefined,
      };
      let beatInfo: { bpm: number; musicClipId: string } | null = null;
      if (args.beatSync !== false) {
        const found = await timelineBeats(d.project, d.assets, typeof args.musicClipId === 'string' ? args.musicClipId : undefined).catch(() => null);
        if (found && found.beats.length >= 4) {
          opts.beats = found.beats;
          beatInfo = { bpm: found.bpm, musicClipId: found.clip.id };
        }
      }
      const result = applyTemplate(d.project, d.assets, templateId, opts);
      d.commitProject((prev) => applyTemplate(prev, d.assets, templateId, opts).project);
      d.notify(`Claude applied the ${templateId} template`);
      return {
        template: templateId,
        durationSec: result.durationSec,
        shots: result.shots,
        textClips: result.textClips,
        cutsOnBeat: result.usedBeats,
        ...(beatInfo ?? {}),
        notes: result.notes,
      };
    }

    case 'place_voiceover': {
      if (!d.addAsset) throw new Error('This version of the editor cannot add media from Claude.');
      const lines = Array.isArray(args.lines) ? (args.lines as IncomingVoiceLine[]) : [];
      if (lines.length === 0) throw new Error('No recorded lines to place.');
      const seed = Date.now().toString(36);
      const items: { asset: MediaAsset; line: { text: string; start: number; duration: number } }[] = [];
      for (let i = 0; i < lines.length; i++) {
        const { asset } = await readAsset(lines[i], i, `vo${seed}`);
        items.push({ asset, line: { text: lines[i].text, start: lines[i].start ?? 0, duration: lines[i].duration || asset.duration } });
      }
      const opts = (args.options ?? {}) as PlaceVoiceoverOptions;
      const preview = placeVoiceover(d.project, items, opts, seed);
      items.forEach(({ asset }) => d.addAsset!(asset));
      d.commitProject((prev) => placeVoiceover(prev, items, opts, seed).project);
      d.notify(`Claude added a voiceover (${items.length} line${items.length === 1 ? '' : 's'})`);
      return {
        voiceClipIds: preview.clipIds,
        voiceEndSec: preview.voiceEnd,
        captions: preview.captions.length,
        projectDurationSec: preview.project.duration,
        notes: preview.notes,
      };
    }

    case 'build_script_video': {
      if (!d.addAsset) throw new Error('This version of the editor cannot add media from Claude.');
      const rawScenes = Array.isArray(args.scenes)
        ? (args.scenes as { voice: IncomingVoiceLine[]; media: IncomingFile[]; scene?: ScriptSceneInput['scene']; onScreenText?: string; holdAfter?: number }[])
        : [];
      if (rawScenes.length === 0) throw new Error('No scenes to build.');
      const opts = (args.options ?? {}) as BuildScriptVideoOptions;
      const aspect = opts.aspectRatio ?? d.project.exportSettings.aspectRatio;
      const seed = Date.now().toString(36);
      const added: MediaAsset[] = [];
      const scenes: ScriptSceneInput[] = [];
      let k = 0;
      for (let si = 0; si < rawScenes.length; si++) {
        const raw = rawScenes[si];
        const voice = [];
        for (const line of raw.voice ?? []) {
          const { asset } = await readAsset(line, k++, `sv${seed}`);
          added.push(asset);
          voice.push({ asset, text: line.text, duration: line.duration || asset.duration });
        }
        const media: MediaAsset[] = [];
        for (const file of raw.media ?? []) {
          const { asset, kind } = await readAsset(file, k++, `sv${seed}`);
          if (kind === 'audio') throw new Error(`"${file.name}" is a sound file; scenes need videos or photos.`);
          added.push(asset);
          media.push(asset);
        }
        if (media.length === 0 && !raw.scene) {
          const bg = await backgroundAsset(aspect, si, seed);
          added.push(bg);
          media.push(bg);
        }
        scenes.push({ voice, media, scene: raw.scene, onScreenText: raw.onScreenText, holdAfter: raw.holdAfter });
      }
      const musicFile = args.music as IncomingFile | undefined;
      if (musicFile) {
        const { asset, kind } = await readAsset(musicFile, k++, `sv${seed}`);
        if (kind !== 'audio') throw new Error(`"${musicFile.name}" is not a music file.`);
        added.push(asset);
        opts.music = asset;
      }
      const result = buildScriptVideo(d.project, scenes, opts, seed);
      const size = getCanvasDimensions('720p', result.project.exportSettings.aspectRatio);
      await prepareProjectScenes(result.project, Math.round(size.width), Math.round(size.height)); // unknown places fail before anything changes
      added.forEach((a) => d.addAsset!(a));
      d.commitProject((prev) => buildScriptVideo(prev, scenes, opts, seed).project);
      d.notify(`Claude built "${result.project.title}" from the script`);
      return {
        title: result.project.title,
        durationSec: result.durationSec,
        aspectRatio: result.project.exportSettings.aspectRatio,
        scenes: result.scenes.map((s) => ({
          scene: s.index + 1,
          startSec: s.start,
          durationSec: s.duration,
          shots: s.shots,
          lines: s.lines.map((l) => ({ text: l.text, startSec: l.start, durationSec: l.duration })),
        })),
        captions: result.captionCount,
        notes: result.notes,
      };
    }

    default:
      throw new Error(`Unknown command "${command}".`);
  }
}
