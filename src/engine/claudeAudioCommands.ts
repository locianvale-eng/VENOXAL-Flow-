/**
 * Browser side of clean_audio (free RNNoise noise removal) and the viral hook
 * tools (add_hook, remove_hooks). Each change is one undo step.
 */
import type { MediaAsset, StudioProject } from '../types/studio';
import { blobToBase64 } from './claudeBridgeClient';
import { encodePcmToWav } from './mediaGenerators';
import { createSfxWavBlob } from './sfxLibrary';
import { ensureFontsLoaded } from './fontLoader';
import { findTitleStyle } from './titleStyles';
import { cleanMono48k, describeCleanup, resampleLinear, RNNOISE_RATE, snrGainDb, type CleanAudioOptions } from './audioCleanup/cleanAudio';
import { applyCleanedSound, pickCleanTargets, type CleanedSound } from './audioCleanup/cleanProject';
import { applyHook, findHookStyle, hookSfxPlan, removeHooks, type AddHookOptions, type SfxAssetRef } from './hooks/viralHooks';

export interface AudioCommandDeps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  commitProject: (updater: (prev: StudioProject) => StudioProject) => void;
  addAsset?: (asset: MediaAsset) => void;
  notify: (message: string) => void;
}

export const AUDIO_COMMANDS = ['clean_audio', 'add_hook', 'remove_hooks'] as const;

export function isAudioCommand(command: string): boolean {
  return (AUDIO_COMMANDS as readonly string[]).includes(command);
}

// ---------------------------------------------------------------- clean_audio

type RnnoiseLib = Awaited<ReturnType<typeof import('@shiguredo/rnnoise-wasm')['Rnnoise']['load']>>;
let rnnoise: Promise<RnnoiseLib> | null = null;
function loadRnnoise(): Promise<RnnoiseLib> {
  rnnoise ??= import('@shiguredo/rnnoise-wasm').then((m) => m.Rnnoise.load()).catch((err) => {
    rnnoise = null;
    throw new Error(`Could not start the noise remover (RNNoise): ${err instanceof Error ? err.message : String(err)}`);
  });
  return rnnoise;
}

/** Cleaned asset id -> the original file it came from, so cleaning twice starts from the original. */
const cleanedFrom = new Map<string, string>();

async function decodeMono48k(asset: MediaAsset): Promise<Float32Array> {
  if (!asset.objectUrl) throw new Error(`"${asset.name}" is not loaded.`);
  const data = await fetch(asset.objectUrl).then((r) => r.arrayBuffer());
  const Ctx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext }).webkitOfflineAudioContext;
  const ctx = new Ctx(1, 1, RNNOISE_RATE);
  let buffer: AudioBuffer;
  try {
    buffer = await ctx.decodeAudioData(data);
  } catch {
    throw new Error(`"${asset.name}" has no sound this browser can read.`);
  }
  const mono = new Float32Array(buffer.length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < ch.length; i++) mono[i] += ch[i] / buffer.numberOfChannels;
  }
  return resampleLinear(mono, buffer.sampleRate, RNNOISE_RATE);
}

function waveformOf(samples: Float32Array, bars = 96): number[] {
  const step = Math.max(1, Math.floor(samples.length / bars));
  const out: number[] = [];
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    for (let i = b * step; i < Math.min(samples.length, (b + 1) * step); i++) peak = Math.max(peak, Math.abs(samples[i]));
    out.push(Number(Math.min(1, peak).toFixed(3)));
  }
  return out;
}

async function cleanAudio(args: Record<string, unknown>, d: AudioCommandDeps): Promise<unknown> {
  if (!d.addAsset) throw new Error('This version of the editor cannot add media from Claude.');
  const clipIds = Array.isArray(args.clipIds) ? (args.clipIds as unknown[]).map(String) : undefined;
  const opts: CleanAudioOptions = {
    strength: typeof args.strength === 'number' ? args.strength : undefined,
    highPassHz: typeof args.highPassHz === 'number' ? args.highPassHz : undefined,
    normalize: typeof args.normalize === 'boolean' ? args.normalize : undefined,
    targetDb: typeof args.targetDb === 'number' ? args.targetDb : undefined,
  };
  const { targets, skipped } = pickCleanTargets(d.project, d.assets, clipIds, (id) => cleanedFrom.get(id) ?? id);
  if (targets.length === 0) {
    return { cleaned: [], skipped, note: 'Nothing to clean. Pass clipIds of video or audio clips from get_timeline.' };
  }

  const lib = await loadRnnoise();
  const seed = Date.now().toString(36);
  const bySource = new Map<string, typeof targets>();
  for (const t of targets) bySource.set(t.sourceAssetId, [...(bySource.get(t.sourceAssetId) ?? []), t]);

  const cleaned: CleanedSound[] = [];
  const report: Record<string, unknown>[] = [];
  const files: { name: string; base64: string }[] = [];
  let k = 0;
  for (const [sourceId, group] of bySource) {
    const source = d.assets[sourceId] ?? d.assets[group[0].clip.assetId!];
    let input: Float32Array;
    try {
      input = await decodeMono48k(source);
    } catch (err) {
      for (const t of group) skipped.push({ clipId: t.clip.id, why: err instanceof Error ? err.message : String(err) });
      continue;
    }
    const state = lib.createDenoiseState();
    let result: ReturnType<typeof cleanMono48k>;
    try {
      result = cleanMono48k(input, (f) => state.processFrame(f), opts);
    } finally {
      state.destroy();
    }
    const base = source.name.replace(/\.[^.]+$/, '');
    const fileName = `clean_${base.replace(/[^\w-]+/g, '_').slice(0, 40) || 'audio'}.wav`;
    const blob = new Blob([encodePcmToWav(result.samples, RNNOISE_RATE)], { type: 'audio/wav' });
    const asset: MediaAsset = {
      id: `asset_clean_${seed}_${k++}`,
      name: `Clean · ${base}.wav`,
      kind: 'audio',
      objectUrl: URL.createObjectURL(blob),
      duration: result.samples.length / RNNOISE_RATE,
      waveform: waveformOf(result.samples),
    };
    cleanedFrom.set(asset.id, sourceId);
    d.addAsset(asset);
    files.push({ name: fileName, base64: await blobToBase64(blob) });
    for (const t of group) cleaned.push({ clipId: t.clip.id, assetId: asset.id, durationSec: asset.duration });
    report.push({
      clipIds: group.map((t) => t.clip.id),
      file: source.name,
      ...result.stats,
      backgroundQuieterByDb: snrGainDb(result.stats),
      verdict: describeCleanup(result.stats),
    });
  }

  if (cleaned.length > 0) {
    d.commitProject((prev) => applyCleanedSound(prev, cleaned, seed));
    d.notify(`Claude cleaned the sound of ${cleaned.length} clip${cleaned.length === 1 ? '' : 's'}`);
  }
  return { cleaned: report, skipped: skipped.length ? skipped : undefined, files };
}

// ---------------------------------------------------------------- hooks

function hookOptions(args: Record<string, unknown>): AddHookOptions {
  const num = (v: unknown) => (typeof v === 'number' ? v : undefined);
  return {
    styleId: String(args.style ?? args.styleId ?? ''),
    text: typeof args.text === 'string' ? args.text : undefined,
    startTime: num(args.startTime),
    duration: num(args.duration),
    intensity: num(args.intensity),
    punchTimes: Array.isArray(args.punchTimes) ? (args.punchTimes as unknown[]).filter((t): t is number => typeof t === 'number') : undefined,
    sfx: typeof args.sfx === 'boolean' ? args.sfx : undefined,
    sfxVolume: num(args.sfxVolume),
    zoom: typeof args.zoom === 'boolean' ? args.zoom : undefined,
    textStyleId: typeof args.textStyleId === 'string' ? args.textStyleId : undefined,
    textY: num(args.textY),
    clipIds: Array.isArray(args.clipIds) ? (args.clipIds as unknown[]).map(String) : undefined,
  };
}

async function addHook(args: Record<string, unknown>, d: AudioCommandDeps): Promise<unknown> {
  const opts = { ...hookOptions(args), idSeed: `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 5)}` };
  const style = findHookStyle(opts.styleId);
  if (!style) throw new Error(`Unknown hook style "${opts.styleId}".`);
  const sfxAssets: Record<string, SfxAssetRef> = {};
  const made: MediaAsset[] = [];
  for (const { sfxId } of hookSfxPlan(opts)) {
    if (sfxAssets[sfxId] || !d.addAsset) continue;
    const wav = createSfxWavBlob(sfxId);
    const asset: MediaAsset = {
      id: `asset_hooksfx_${sfxId}_${opts.idSeed}`,
      name: `SFX · ${wav.name}`,
      kind: 'audio',
      objectUrl: wav.objectUrl,
      duration: wav.durationSec,
      waveform: wav.waveform,
    };
    made.push(asset);
    sfxAssets[sfxId] = { assetId: asset.id, durationSec: wav.durationSec };
  }
  const preview = applyHook(d.project, opts, sfxAssets);
  made.forEach((a) => d.addAsset!(a));
  d.commitProject((prev) => applyHook(prev, opts, sfxAssets).project);
  const title = preview.textClipId ? preview.project.tracks.flatMap((t) => t.clips).find((c) => c.id === preview.textClipId) : undefined;
  if (title?.textStyle) await ensureFontsLoaded([{ family: title.textStyle.fontFamily, weight: title.textStyle.fontWeight ?? 700 }]);
  d.notify(`Claude added a ${style.name} hook`);
  const start = opts.startTime ?? 0;
  const peak = preview.envelope.reduce((best, p) => (p.zoom > best.zoom ? p : best), preview.envelope[0]);
  return {
    style: style.id,
    zoomedClipIds: preview.zoomedClipIds,
    textClipId: preview.textClipId,
    titleStyle: title?.textStyle ? findTitleStyle(opts.textStyleId ?? style.text?.styleId ?? '')?.id : undefined,
    sfxClipIds: preview.sfxClipIds,
    sounds: hookSfxPlan(opts).map((s) => ({ sound: s.sfxId, at: Number((start + s.at).toFixed(2)) })),
    peakZoom: peak.zoom,
    notes: preview.notes.length ? preview.notes : undefined,
    tip: `Check it with capture_frame at ${(start + Math.max(0.2, peak.t)).toFixed(2)} s (peak zoom) and ${(start + 1.2).toFixed(2)} s (title).`,
  };
}

export async function runAudioCommand(command: string, args: Record<string, unknown>, d: AudioCommandDeps): Promise<unknown> {
  switch (command) {
    case 'clean_audio':
      return cleanAudio(args, d);
    case 'add_hook':
      return addHook(args, d);
    case 'remove_hooks': {
      const res = removeHooks(d.project);
      if (res.removed > 0) {
        d.commitProject((prev) => removeHooks(prev).project);
        d.notify('Claude removed the hook');
      }
      return { removed: res.removed };
    }
    default:
      throw new Error(`Unknown audio command ${command}`);
  }
}
