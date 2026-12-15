import type { AspectRatioOption, StudioProject } from '../types/studio';
import { renderShrineScene } from './shrineRenderer';

export type PhotoGenStyle =
  | 'cyberpunk'
  | 'golden-shrine'
  | 'neon-abstract'
  | 'anime-sunset'
  | 'dark-studio'
  | 'synth-grid';

export type AudioGenStyle =
  | 'shrine-koto'
  | 'lofi-beat'
  | 'taiko-hit'
  | 'synthwave'
  | 'ambient-drone';

export interface VideoAnalysisReport {
  sourceName: string;
  resolution: string;
  fps: number;
  durationSec: number;
  clipCount: number;
  avgShotLengthSec: number;
  pacingLabel: 'Fast / Social' | 'Balanced / Narrative' | 'Slow / Cinematic';
  brightnessScore: number; // 0..100
  dominantPalette: string[];
  detectedBeats: number[];
  recommendations: string[];
}

export function getPhotoDimensions(aspect: AspectRatioOption): { width: number; height: number } {
  switch (aspect) {
    case '9:16':
      return { width: 720, height: 1280 };
    case '1:1':
      return { width: 960, height: 960 };
    case '2.39:1':
      return { width: 1280, height: 536 };
    default:
      return { width: 1280, height: 720 };
  }
}

/**
 * Generates high-resolution stylized studio artwork/posters onto an HTML5 Canvas.
 */
export function generateStudioPhoto(
  prompt: string,
  style: PhotoGenStyle,
  aspect: AspectRatioOption,
  seed: number = 1
): { dataUrl: string; width: number; height: number } {
  const { width, height } = getPhotoDimensions(aspect);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;

  const hash = (n: number) => {
    const s = Math.sin(n * 127.1 + seed * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };

  if (style === 'golden-shrine') {
    renderShrineScene(ctx, width, height, (seed % 10) * 1.4, 0.52);
  } else if (style === 'cyberpunk') {
    const bg = ctx.createLinearGradient(0, 0, 0, height);
    bg.addColorStop(0, '#09071A');
    bg.addColorStop(0.55, '#1D0F38');
    bg.addColorStop(1, '#2D114A');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);

    // Neon sun / hologram moon
    const cx = width * 0.5;
    const cy = height * 0.42;
    const r = Math.min(width, height) * 0.22;
    const sun = ctx.createLinearGradient(cx, cy - r, cx, cy + r);
    sun.addColorStop(0, '#FF4D33');
    sun.addColorStop(0.6, '#FF2E93');
    sun.addColorStop(1, '#6C2BD9');
    ctx.fillStyle = sun;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.fill();

    // Skyline silhouettes with glowing windows
    const buildingCount = 16;
    for (let i = 0; i < buildingCount; i++) {
      const bw = width / buildingCount + 6;
      const bx = i * (width / buildingCount) - 3;
      const bh = height * (0.18 + hash(i + 2) * 0.36);
      ctx.fillStyle = '#0D0E18';
      ctx.fillRect(bx, height - bh, bw, bh);
      ctx.fillStyle = i % 2 === 0 ? 'rgba(0, 240, 255, 0.55)' : 'rgba(255, 77, 51, 0.55)';
      for (let wy = height - bh + 12; wy < height - 20; wy += 18) {
        if (hash(i * 19 + wy) > 0.45) {
          ctx.fillRect(bx + 8, wy, bw - 16, 4);
        }
      }
    }
  } else if (style === 'neon-abstract') {
    ctx.fillStyle = '#090B11';
    ctx.fillRect(0, 0, width, height);
    const colors = ['#FF4D33', '#38BDF8', '#A855F7', '#F59E0B'];
    for (let i = 0; i < 6; i++) {
      const gx = width * (0.15 + hash(i * 3) * 0.7);
      const gy = height * (0.15 + hash(i * 5 + 1) * 0.7);
      const rad = Math.min(width, height) * (0.22 + hash(i * 7) * 0.25);
      const g = ctx.createRadialGradient(gx, gy, 4, gx, gy, rad);
      g.addColorStop(0, colors[i % colors.length] + 'BB');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.lineWidth = 2;
    for (let i = 0; i < 8; i++) {
      ctx.beginPath();
      ctx.ellipse(
        width * 0.5,
        height * 0.5,
        width * (0.18 + i * 0.06),
        height * (0.1 + i * 0.05),
        (seed * 0.3 + i * 0.22) % Math.PI,
        0,
        Math.PI * 2
      );
      ctx.stroke();
    }
  } else if (style === 'anime-sunset') {
    const sky = ctx.createLinearGradient(0, 0, 0, height);
    sky.addColorStop(0, '#2B2D6E');
    sky.addColorStop(0.45, '#B44B6E');
    sky.addColorStop(0.75, '#FF8B5E');
    sky.addColorStop(1, '#FFD59E');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, height);

    // Stylized clouds
    for (let i = 0; i < 12; i++) {
      const cx = hash(i + 1) * width;
      const cy = height * (0.18 + hash(i + 11) * 0.35);
      const rw = 80 + hash(i + 21) * 140;
      ctx.fillStyle = 'rgba(255, 224, 210, 0.38)';
      ctx.beginPath();
      ctx.ellipse(cx, cy, rw, rw * 0.28, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    // Water reflection horizon
    const waterY = height * 0.68;
    const sea = ctx.createLinearGradient(0, waterY, 0, height);
    sea.addColorStop(0, '#3D274C');
    sea.addColorStop(1, '#120E1D');
    ctx.fillStyle = sea;
    ctx.fillRect(0, waterY, width, height - waterY);
  } else if (style === 'synth-grid') {
    ctx.fillStyle = '#070910';
    ctx.fillRect(0, 0, width, height);
    const horizon = height * 0.54;
    const glow = ctx.createLinearGradient(0, horizon - 120, 0, horizon + 60);
    glow.addColorStop(0, 'rgba(255, 77, 51, 0)');
    glow.addColorStop(0.5, 'rgba(255, 77, 51, 0.35)');
    glow.addColorStop(1, 'rgba(56, 189, 248, 0.08)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, width, height);

    ctx.strokeStyle = 'rgba(255, 77, 51, 0.55)';
    ctx.lineWidth = 1.5;
    for (let i = -10; i <= 10; i++) {
      ctx.beginPath();
      ctx.moveTo(width * 0.5 + i * 28, horizon);
      ctx.lineTo(width * 0.5 + i * 165, height);
      ctx.stroke();
    }
    for (let j = 0; j < 10; j++) {
      const y = horizon + Math.pow(j / 9, 1.7) * (height - horizon);
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
  } else {
    // dark-studio backdrop
    const bg = ctx.createRadialGradient(
      width * 0.5,
      height * 0.35,
      20,
      width * 0.5,
      height * 0.5,
      Math.max(width, height) * 0.72
    );
    bg.addColorStop(0, '#262B38');
    bg.addColorStop(0.55, '#13161D');
    bg.addColorStop(1, '#07080B');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, width, height);
  }

  // Optional clean studio typography overlay from user prompt
  const cleanPrompt = prompt.trim();
  if (cleanPrompt) {
    ctx.save();
    const fontSize = Math.round(Math.min(width, height) * 0.068);
    ctx.font = `700 ${fontSize}px "Plus Jakarta Sans", sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const label = cleanPrompt.length > 36 ? `${cleanPrompt.slice(0, 36)}…` : cleanPrompt;
    const tw = ctx.measureText(label).width;
    const padX = 28;
    const padY = 14;
    ctx.fillStyle = 'rgba(9, 10, 14, 0.62)';
    ctx.beginPath();
    ctx.roundRect(width / 2 - tw / 2 - padX, height * 0.82 - fontSize / 2 - padY, tw + padX * 2, fontSize + padY * 2, 14);
    ctx.fill();
    ctx.fillStyle = '#FFFFFF';
    ctx.fillText(label, width / 2, height * 0.82);
    ctx.restore();
  }

  return { dataUrl: canvas.toDataURL('image/png'), width, height };
}

/**
 * Pure PCM Float32Array -> 16-bit mono WAV ArrayBuffer encoder (zero dependencies, Node-testable).
 */
export function encodePcmToWav(samples: Float32Array, sampleRate = 22050): ArrayBuffer {
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const dataSize = samples.length * 2;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) {
      view.setUint8(offset + i, s.charCodeAt(i));
    }
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, bitsPerSample, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < samples.length; i++) {
    const clamped = Math.max(-1, Math.min(1, samples[i]));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += 2;
  }
  return buffer;
}

/**
 * Pure procedural PCM synthesizer for Studio Audio Generator -> returns real WAV ArrayBuffer + waveform.
 */
export function synthesizeAudioSamples(
  style: AudioGenStyle,
  durationSec: number = 6,
  bpm: number = 110,
  sampleRate: number = 22050
): { samples: Float32Array; waveform: number[] } {
  const safeDur = Math.max(2, Math.min(20, durationSec));
  const totalSamples = Math.floor(safeDur * sampleRate);
  const samples = new Float32Array(totalSamples);
  const beatDur = 60 / Math.max(60, Math.min(180, bpm));

  const kotoScale = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
  const synthNotes = [130.81, 164.81, 196.0, 246.94, 261.63];

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const fadeEnv =
      Math.min(1, t / 0.15) * Math.min(1, (safeDur - t) / 0.25);

    let val = 0;
    if (style === 'shrine-koto') {
      const step = Math.floor(t / (beatDur * 0.5));
      const localT = t - step * (beatDur * 0.5);
      const freq = kotoScale[(step * 2 + (step % 3)) % kotoScale.length];
      const pluck = Math.exp(-localT * 6.5);
      val =
        (Math.sin(2 * Math.PI * freq * t) * 0.55 +
          Math.sin(2 * Math.PI * freq * 2 * t) * 0.22) *
          pluck +
        Math.sin(2 * Math.PI * 146.83 * t) * 0.14;
    } else if (style === 'lofi-beat') {
      const beatIdx = Math.floor(t / beatDur);
      const localT = t - beatIdx * beatDur;
      const kick = Math.sin(2 * Math.PI * (55 + 75 * Math.exp(-localT * 26)) * localT) * Math.exp(-localT * 11);
      const chordFreq = beatIdx % 4 < 2 ? 220 : 196;
      const pad =
        (Math.sin(2 * Math.PI * chordFreq * t) +
          Math.sin(2 * Math.PI * chordFreq * 1.25 * t) +
          Math.sin(2 * Math.PI * chordFreq * 1.5 * t)) *
        0.13;
      val = kick * 0.45 + pad;
    } else if (style === 'taiko-hit') {
      const hitIdx = Math.floor(t / beatDur);
      const localT = t - hitIdx * beatDur;
      const env = Math.exp(-localT * 5.2);
      const pitch = 68 + 62 * Math.exp(-localT * 18);
      val = (Math.sin(2 * Math.PI * pitch * localT) * 0.78 + Math.sin(2 * Math.PI * pitch * 1.5 * localT) * 0.2) * env;
    } else if (style === 'synthwave') {
      const step = Math.floor(t / (beatDur * 0.25));
      const freq = synthNotes[step % synthNotes.length];
      const saw = 2 * ((t * freq) % 1) - 1;
      const pulse = Math.sin(2 * Math.PI * freq * 2 * t) > 0 ? 0.15 : -0.15;
      val = saw * 0.24 + pulse;
    } else {
      // ambient-drone
      val =
        Math.sin(2 * Math.PI * 110 * t) * 0.28 +
        Math.sin(2 * Math.PI * 165 * t + Math.sin(t * 0.7)) * 0.2 +
        Math.sin(2 * Math.PI * 220.5 * t) * 0.14;
    }

    samples[i] = val * fadeEnv * 0.85;
  }

  // Downsample into 72 visual waveform bars
  const bars = 72;
  const blockSize = Math.max(1, Math.floor(totalSamples / bars));
  const waveform: number[] = [];
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    const start = b * blockSize;
    const end = Math.min(totalSamples, start + blockSize);
    for (let j = start; j < end; j += 8) {
      const a = Math.abs(samples[j]);
      if (a > peak) peak = a;
    }
    waveform.push(Number(Math.min(1, Math.max(0.14, peak * 1.15)).toFixed(2)));
  }

  return { samples, waveform };
}

export function generateProceduralWavBlob(
  style: AudioGenStyle,
  durationSec: number = 6,
  bpm: number = 110
): { blob: Blob; objectUrl: string; waveform: number[] } {
  const { samples, waveform } = synthesizeAudioSamples(style, durationSec, bpm, 22050);
  const wavBuffer = encodePcmToWav(samples, 22050);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  const objectUrl = URL.createObjectURL(blob);
  return { blob, objectUrl, waveform };
}

/**
 * Pure project timeline analyzer for Video Analyzer tool (unit-testable).
 */
export function analyzeProjectTimeline(project: StudioProject): VideoAnalysisReport {
  const videoClips = project.tracks
    .filter((t) => t.type === 'video')
    .flatMap((t) => t.clips);
  const textClips = project.tracks
    .filter((t) => t.type === 'text')
    .flatMap((t) => t.clips);
  const audioClips = project.tracks
    .filter((t) => t.type === 'audio')
    .flatMap((t) => t.clips);

  const clipCount = Math.max(1, videoClips.length);
  const avgShotLengthSec = Number((project.duration / clipCount).toFixed(1));
  const pacingLabel =
    avgShotLengthSec <= 3.5
      ? 'Fast / Social'
      : avgShotLengthSec <= 7.5
        ? 'Balanced / Narrative'
        : 'Slow / Cinematic';

  const detectedBeats: number[] = [];
  for (let t = 3; t < project.duration; t += 3) {
    detectedBeats.push(Number(t.toFixed(1)));
  }

  const recommendations: string[] = [];
  if (avgShotLengthSec > 8) {
    recommendations.push('Use Auto Beat-Cut in AI Director to create tighter rhythmic cuts for higher viewer retention.');
  }
  if (textClips.length < 2) {
    recommendations.push('Add timed subtitles or lower-thirds to improve mobile watch-time on mute.');
  }
  if (audioClips.length === 0) {
    recommendations.push('Add a background track or Taiko SFX from Audio Generator to anchor scene transitions.');
  }
  if (project.exportSettings.aspectRatio === '16:9') {
    recommendations.push('Use Smart Aspect Reframe (9:16) to instantly repurpose this cut for Reels & Shorts.');
  }
  if (recommendations.length === 0) {
    recommendations.push('Timeline pacing, subtitles, and audio balance look broadcast-ready for export.');
  }

  const brightnessScore = Math.max(
    18,
    Math.min(95, Math.round(58 + project.adjustments.exposure * 0.35 + project.adjustments.highlights * 0.12))
  );

  const paletteByPreset: Record<string, string[]> = {
    cyberpunk: ['#0E0B24', '#FF2E93', '#00F0FF', '#6C2BD9', '#F8FAFC'],
    noir: ['#0D0E12', '#2E323C', '#6B7280', '#CBD5E1', '#FFFFFF'],
    'golden-dusk': ['#2B1E2E', '#C84B31', '#FF8B5E', '#FFD59E', '#3D4836'],
    vintage: ['#26211E', '#8C6D52', '#C7A984', '#E5D5BE', '#4A433C'],
  };

  return {
    sourceName: project.title,
    resolution: `${project.exportSettings.resolution} (${project.exportSettings.aspectRatio})`,
    fps: project.exportSettings.frameRate,
    durationSec: Number(project.duration.toFixed(1)),
    clipCount: videoClips.length,
    avgShotLengthSec,
    pacingLabel,
    brightnessScore,
    dominantPalette: paletteByPreset[project.activeFilterPreset] || [
      '#1C1926',
      '#FF4D33',
      '#F9A8D4',
      '#F59E0B',
      '#E2E8F0',
    ],
    detectedBeats,
    recommendations,
  };
}

/**
 * Analyzes an uploaded local video file by sampling frame luminance and dominant colors on canvas.
 */
export async function analyzeUploadedVideoFile(file: File): Promise<VideoAnalysisReport> {
  const objectUrl = URL.createObjectURL(file);
  try {
    return await new Promise<VideoAnalysisReport>((resolve) => {
      const vid = document.createElement('video');
      vid.src = objectUrl;
      vid.muted = true;
      vid.playsInline = true;
      vid.preload = 'metadata';

      vid.onloadedmetadata = async () => {
        const dur = Math.max(1, vid.duration || 8);
        const w = vid.videoWidth || 1280;
        const h = vid.videoHeight || 720;
        let brightness = 56;
        const palette = ['#181B21', '#FF4D33', '#38BDF8', '#CBD5E1', '#F59E0B'];

        try {
          await new Promise<void>((res) => {
            vid.onseeked = () => res();
            vid.currentTime = Math.min(dur * 0.25, 1.5);
            setTimeout(res, 800);
          });
          const c = document.createElement('canvas');
          c.width = 64;
          c.height = 36;
          const ctx = c.getContext('2d');
          if (ctx) {
            ctx.drawImage(vid, 0, 0, 64, 36);
            const data = ctx.getImageData(0, 0, 64, 36).data;
            let lumSum = 0;
            let rSum = 0;
            let gSum = 0;
            let bSum = 0;
            const pxCount = data.length / 4;
            for (let i = 0; i < data.length; i += 4) {
              rSum += data[i];
              gSum += data[i + 1];
              bSum += data[i + 2];
              lumSum += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
            }
            brightness = Math.round((lumSum / pxCount / 255) * 100);
            const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
            const avgHex = `#${toHex(rSum / pxCount)}${toHex(gSum / pxCount)}${toHex(bSum / pxCount)}`;
            palette[0] = avgHex;
          }
        } catch {
          // ignore frame read failure
        }

        const beats: number[] = [];
        const step = Math.max(2, Number((dur / 5).toFixed(1)));
        for (let t = step; t < dur; t += step) beats.push(Number(t.toFixed(1)));

        resolve({
          sourceName: file.name,
          resolution: `${w}×${h}`,
          fps: 30,
          durationSec: Number(dur.toFixed(1)),
          clipCount: 1,
          avgShotLengthSec: Number(dur.toFixed(1)),
          pacingLabel: dur <= 10 ? 'Fast / Social' : 'Balanced / Narrative',
          brightnessScore: brightness,
          dominantPalette: palette,
          detectedBeats: beats,
          recommendations: [
            brightness < 38
              ? 'Exposure looks dark — try boosting Exposure (+14) and Shadows (+18) in Color Grading.'
              : 'Exposure level looks clean and well-balanced for HDR playback.',
            w < h
              ? 'Vertical mobile clip detected — pair with 9:16 Reels export profile.'
              : 'Widescreen footage detected — great for 16:9 YouTube or 2.39:1 Cinema crop.',
          ],
        });
      };

      vid.onerror = () => {
        resolve({
          sourceName: file.name,
          resolution: '1920×1080',
          fps: 30,
          durationSec: 10,
          clipCount: 1,
          avgShotLengthSec: 10,
          pacingLabel: 'Balanced / Narrative',
          brightnessScore: 55,
          dominantPalette: ['#181B21', '#FF4D33', '#38BDF8', '#CBD5E1'],
          detectedBeats: [2.5, 5.0, 7.5],
          recommendations: ['Import directly into the Video Editor timeline to trim and grade.'],
        });
      };
    });
  } finally {
    setTimeout(() => URL.revokeObjectURL(objectUrl), 1500);
  }
}
