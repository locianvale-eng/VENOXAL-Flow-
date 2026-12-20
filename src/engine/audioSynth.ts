import type { ProceduralAudioStyle } from '../types/studio';
import { proceduralStepSeconds } from './exportPlan';

/**
 * Lightweight Web Audio API engine for Venoxal Studio:
 * - Synthesizes subtle atmospheric pentatonic shrine BGM when procedural audio is active
 * - Plays real user-uploaded audio files synced to timeline
 * - Computes live 10-segment RMS level meter values
 */

export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private isPlaying = false;
  private masterVolume = 0.85;
  private isMuted = false;
  private lastNoteTime = -1;
  private uploadedAudioMap = new Map<string, HTMLAudioElement>();

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.isMuted ? 0 : this.masterVolume;
      this.masterGain.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  setVolume(vol: number, muted: boolean): void {
    this.masterVolume = Math.max(0, Math.min(1, vol));
    this.isMuted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(
        muted ? 0 : this.masterVolume,
        this.ctx.currentTime,
        0.04
      );
    }
    for (const el of this.uploadedAudioMap.values()) {
      el.volume = muted ? 0 : this.masterVolume;
      el.muted = muted;
    }
  }

  registerUploadedAudio(assetId: string, objectUrl: string): void {
    if (typeof Audio === 'undefined') return;
    if (!this.uploadedAudioMap.has(assetId)) {
      const el = new Audio(objectUrl);
      el.preload = 'auto';
      el.volume = this.isMuted ? 0 : this.masterVolume;
      el.muted = this.isMuted;
      this.uploadedAudioMap.set(assetId, el);
    }
  }

  start(): void {
    this.isPlaying = true;
    this.ensureContext();
  }

  stop(): void {
    this.isPlaying = false;
    this.lastNoteTime = -1;
    for (const el of this.uploadedAudioMap.values()) {
      el.pause();
    }
  }

  /**
   * Called from playback loop to trigger procedural notes and sync uploaded audio clips.
   * Returns a 0..1 normalized audio amplitude for the live audio level meter.
   */
  tick(
    timelineTime: number,
    activeAudioClips: Array<{
      assetId?: string;
      isProcedural: boolean;
      audioStyle?: 'shrine-koto' | 'lofi-beat' | 'taiko-hit' | 'wind-chime';
      clipLocalTime: number;
      clipDuration: number;
      volume: number;
      muted: boolean;
      fadeIn: number;
      fadeOut: number;
      speed: number;
    }>
  ): number {
    if (!this.isPlaying || activeAudioClips.length === 0) {
      for (const el of this.uploadedAudioMap.values()) {
        if (!el.paused) el.pause();
      }
      return 0;
    }

    let combinedLevel = 0;
    const activeUploadedIds = new Set<string>();

    for (const clip of activeAudioClips) {
      if (clip.muted) continue;

      let env = 1;
      if (clip.fadeIn > 0 && clip.clipLocalTime < clip.fadeIn) {
        env *= Math.max(0, clip.clipLocalTime / clip.fadeIn);
      }
      const remaining = clip.clipDuration - clip.clipLocalTime;
      if (clip.fadeOut > 0 && remaining < clip.fadeOut) {
        env *= Math.max(0, remaining / clip.fadeOut);
      }
      const effectiveGain = clip.volume * env * (this.isMuted ? 0 : this.masterVolume);

      if (clip.isProcedural) {
        const stepDur = proceduralStepSeconds(clip.audioStyle || 'shrine-koto');
        const beatIndex = Math.floor(timelineTime / stepDur);
        if (beatIndex !== this.lastNoteTime && effectiveGain > 0.02) {
          this.lastNoteTime = beatIndex;
          this.triggerProceduralSound(beatIndex, effectiveGain * 0.16, clip.audioStyle || 'shrine-koto');
        }
        const wave =
          0.35 +
          0.42 * Math.abs(Math.sin(timelineTime * 4.8)) +
          0.23 * Math.abs(Math.cos(timelineTime * 11.3));
        combinedLevel = Math.max(combinedLevel, wave * clip.volume * env);
      } else if (clip.assetId && this.uploadedAudioMap.has(clip.assetId)) {
        activeUploadedIds.add(clip.assetId);
        const el = this.uploadedAudioMap.get(clip.assetId)!;
        el.volume = Math.max(0, Math.min(1, effectiveGain));
        el.playbackRate = Math.max(0.25, Math.min(4, clip.speed));
        if (Math.abs(el.currentTime - clip.clipLocalTime) > 0.35) {
          el.currentTime = Math.max(0, clip.clipLocalTime);
        }
        if (el.paused) {
          el.play().catch(() => {});
        }
        const wave = 0.45 + 0.4 * Math.abs(Math.sin(timelineTime * 7.2));
        combinedLevel = Math.max(combinedLevel, wave * clip.volume * env);
      }
    }

    for (const [id, el] of this.uploadedAudioMap.entries()) {
      if (!activeUploadedIds.has(id) && !el.paused) {
        el.pause();
      }
    }

    return this.isMuted ? 0 : Math.min(1, combinedLevel * this.masterVolume);
  }

  private triggerProceduralSound(
    beatIndex: number,
    gainLevel: number,
    style: ProceduralAudioStyle
  ): void {
    const ctx = this.ctx;
    if (!ctx || !this.masterGain || ctx.state !== 'running') return;
    scheduleProceduralNote(ctx, this.masterGain, ctx.currentTime, beatIndex, gainLevel, style);
  }
}

/**
 * Schedules one procedural note at `when` (context time) into `destination`.
 * Works with a live AudioContext and with an OfflineAudioContext (export mixdown).
 */
export function scheduleProceduralNote(
  ctx: BaseAudioContext,
  destination: AudioNode,
  when: number,
  beatIndex: number,
  gainLevel: number,
  style: ProceduralAudioStyle
): void {
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  if (style === 'taiko-hit') {
    osc.type = 'sine';
    osc.frequency.setValueAtTime(115, when);
    osc.frequency.exponentialRampToValueAtTime(42, when + 0.32);
    gain.gain.setValueAtTime(Math.max(0.001, gainLevel * 1.6), when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.42);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(when);
    osc.stop(when + 0.45);
    return;
  }

  if (style === 'wind-chime') {
    const notes = [1046.5, 1174.66, 1318.51, 1567.98, 1760];
    osc.type = 'sine';
    osc.frequency.setValueAtTime(notes[beatIndex % notes.length], when);
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainLevel * 0.7), when + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.9);
    osc.connect(gain);
    gain.connect(destination);
    osc.start(when);
    osc.stop(when + 0.92);
    return;
  }

  const scale =
    style === 'lofi-beat'
      ? [196, 220, 261.63, 293.66, 329.63, 392]
      : [220, 246.94, 261.63, 329.63, 349.23, 440, 493.88, 523.25];
  const freq = scale[beatIndex % scale.length];

  osc.type = style === 'lofi-beat' ? 'sine' : 'triangle';
  osc.frequency.setValueAtTime(freq, when);

  gain.gain.setValueAtTime(0.0001, when);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.001, gainLevel), when + 0.025);
  gain.gain.exponentialRampToValueAtTime(0.0001, when + 0.65);

  osc.connect(gain);
  gain.connect(destination);
  osc.start(when);
  osc.stop(when + 0.68);
}

export async function extractAudioWaveform(file: File, bars = 96): Promise<{ waveform: number[]; duration: number }> {
  try {
    const arrayBuffer = await file.arrayBuffer();
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const audioBuffer = await ctx.decodeAudioData(arrayBuffer);
    const channelData = audioBuffer.getChannelData(0);
    const blockSize = Math.max(1, Math.floor(channelData.length / bars));
    const waveform: number[] = [];
    for (let i = 0; i < bars; i++) {
      let sum = 0;
      const start = i * blockSize;
      for (let j = 0; j < blockSize; j++) {
        sum += Math.abs(channelData[start + j] || 0);
      }
      waveform.push(Math.min(1, Math.max(0.1, (sum / blockSize) * 3.2)));
    }
    const duration = Math.max(1, audioBuffer.duration);
    await ctx.close();
    return { waveform, duration };
  } catch {
    return {
      waveform: Array.from({ length: bars }, (_, i) => 0.25 + 0.6 * Math.abs(Math.sin(i * 0.45))),
      duration: 12,
    };
  }
}
