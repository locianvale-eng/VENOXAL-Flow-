import { encodePcmToWav } from './mediaGenerators';

export type SfxCategory =
  | 'transitions'
  | 'impacts'
  | 'vlog-pop'
  | 'comedy'
  | 'ambience-bgm';

export interface SfxPreset {
  id: string;
  name: string;
  category: SfxCategory;
  durationSec: number;
  description: string;
}

export const SFX_CATEGORIES: Array<{ id: 'all' | SfxCategory; label: string }> = [
  { id: 'all', label: 'All SFX' },
  { id: 'transitions', label: 'Transitions' },
  { id: 'impacts', label: 'Impacts' },
  { id: 'vlog-pop', label: 'Vlog & Pop' },
  { id: 'comedy', label: 'Comedy' },
  { id: 'ambience-bgm', label: 'Ambience & BGM' },
];

export const SFX_CATALOG: SfxPreset[] = [
  // Transitions
  { id: 'whoosh-fast', name: 'Fast Whoosh', category: 'transitions', durationSec: 0.9, description: 'Airy whip transition swoosh' },
  { id: 'cinema-swoop', name: 'Cinematic Swoop', category: 'transitions', durationSec: 1.4, description: 'Deep sweeping riser pass-by' },
  { id: 'whip-pan', name: 'Whip Pan Snap', category: 'transitions', durationSec: 0.6, description: 'Tight snap whoosh for quick cuts' },
  { id: 'glitch-zap', name: 'Digital Glitch Zap', category: 'transitions', durationSec: 0.8, description: 'Cyber stutter & FM static burst' },
  { id: 'tape-rewind', name: 'VHS Tape Rewind', category: 'transitions', durationSec: 1.1, description: 'Pitch-rising retro rewind spin' },

  // Impacts & Action
  { id: 'cinema-boom', name: 'Cinematic Sub Boom', category: 'impacts', durationSec: 2.2, description: 'Trailer sub-bass impact hit' },
  { id: 'epic-taiko', name: 'Epic Taiko Drum', category: 'impacts', durationSec: 1.8, description: 'Resonant Japanese war drum hit' },
  { id: 'punch-hit', name: 'Action Punch Hit', category: 'impacts', durationSec: 0.55, description: 'Crisp melee thud + crack' },
  { id: 'sword-slash', name: 'Katana Steel Slash', category: 'impacts', durationSec: 0.85, description: 'Metallic blade ring & air slice' },
  { id: 'bass-drop', name: '808 Bass Drop', category: 'impacts', durationSec: 1.6, description: 'Heavy downward 808 pitch dive' },

  // Vlog & Pop
  { id: 'camera-shutter', name: 'DSLR Camera Shutter', category: 'vlog-pop', durationSec: 0.45, description: 'Mechanical mirror click-clack' },
  { id: 'bubble-pop', name: 'Cute Bubble Pop', category: 'vlog-pop', durationSec: 0.4, description: 'Bouncy text pop-in sound' },
  { id: 'notif-ding', name: 'Crystal Bell Ding', category: 'vlog-pop', durationSec: 1.1, description: 'Clean chime for callouts & tips' },
  { id: 'mouse-click', name: 'UI Mouse Click', category: 'vlog-pop', durationSec: 0.35, description: 'Sharp tactile button tap' },
  { id: 'typing-burst', name: 'Keyboard Typing', category: 'vlog-pop', durationSec: 1.6, description: 'Rhythmic mechanical keys for captions' },

  // Comedy & Meme
  { id: 'boing-spring', name: 'Cartoon Boing', category: 'comedy', durationSec: 0.9, description: 'Wobbly spring bounce accent' },
  { id: 'record-scratch', name: 'Vinyl Record Scratch', category: 'comedy', durationSec: 0.75, description: 'Classic DJ freeze-frame scratch' },
  { id: 'rimshot', name: 'Comedy Rimshot', category: 'comedy', durationSec: 1.2, description: 'Ba-dum-tss snare & cymbal hit' },
  { id: 'sad-trombone', name: 'Fail Slide Down', category: 'comedy', durationSec: 1.5, description: 'Descending brass meme sting' },
  { id: 'magic-sparkle', name: 'Magic Sparkle Chime', category: 'comedy', durationSec: 1.4, description: 'Shimmering ascending fairy arpeggio' },

  // Ambience & BGM
  { id: 'shrine-bgm', name: 'Shrine Koto Loop', category: 'ambience-bgm', durationSec: 6.0, description: 'Peaceful pentatonic plucked melody' },
  { id: 'lofi-loop', name: 'Lo-Fi Chill Beat', category: 'ambience-bgm', durationSec: 6.0, description: 'Warm vlog chord progression & kick' },
  { id: 'rain-ambience', name: 'Soft Rain Bed', category: 'ambience-bgm', durationSec: 4.5, description: 'Gentle filtered rain atmospheric bed' },
  { id: 'wind-chimes', name: 'Temple Wind Chimes', category: 'ambience-bgm', durationSec: 3.5, description: 'Delicate metallic high harmonic chimes' },
];

// Deterministic fast PRNG for clean, repeatable noise synthesis (Node & Browser safe)
function makeRng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return (s / 0xffffffff) * 2 - 1;
  };
}

/**
 * Pure PCM synthesizer for every CapCut SFX & Sound Effect preset.
 * Returns normalized Float32Array samples + 64-bar visual waveform.
 */
export function synthesizeSfxSamples(
  sfxId: string,
  sampleRate = 22050
): { samples: Float32Array; waveform: number[]; durationSec: number; name: string } {
  const preset = SFX_CATALOG.find((s) => s.id === sfxId) || SFX_CATALOG[0];
  const dur = preset.durationSec;
  const totalSamples = Math.max(1024, Math.floor(dur * sampleRate));
  const samples = new Float32Array(totalSamples);
  const rand = makeRng(
    sfxId.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)
  );

  let lp = 0;
  let lp2 = 0;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const u = t / dur; // 0..1 normalized progress
    const white = rand();
    let v = 0;

    switch (preset.id) {
      case 'whoosh-fast': {
        const cutoff = 0.03 + 0.35 * Math.sin(u * Math.PI);
        lp += cutoff * (white - lp);
        const env = Math.sin(u * Math.PI) * Math.pow(1 - Math.abs(u - 0.45), 0.7);
        v = lp * env * 1.45;
        break;
      }
      case 'cinema-swoop': {
        const cutoff = 0.02 + 0.28 * Math.sin(u * Math.PI);
        lp += cutoff * (white - lp);
        const sub = Math.sin(2 * Math.PI * (45 + 90 * Math.sin(u * Math.PI)) * t);
        const env = Math.sin(u * Math.PI);
        v = (lp * 0.9 + sub * 0.45) * env;
        break;
      }
      case 'whip-pan': {
        const env = Math.exp(-Math.pow((u - 0.35) * 4.2, 2));
        lp += 0.25 * (white - lp);
        const pitch = Math.sin(2 * Math.PI * (220 + 680 * u) * t);
        v = (lp * 0.9 + pitch * 0.35) * env;
        break;
      }
      case 'glitch-zap': {
        const gate = Math.floor(t * 28) % 2 === 0 ? 1 : 0.2;
        const fm = Math.sin(2 * Math.PI * (180 + 950 * Math.sin(t * 90)) * t);
        const env = (1 - u) * gate;
        v = (fm * 0.55 + white * 0.35) * env;
        break;
      }
      case 'tape-rewind': {
        const freq = 260 + 1800 * Math.pow(u, 1.8);
        const chirp = Math.sin(2 * Math.PI * freq * t) * Math.sin(2 * Math.PI * 16 * t);
        const env = Math.min(1, u * 8) * Math.min(1, (1 - u) * 6);
        v = (chirp * 0.65 + white * 0.12) * env;
        break;
      }
      case 'cinema-boom': {
        const freq = 38 + 85 * Math.exp(-t * 8);
        const env = Math.exp(-t * 1.8);
        lp += 0.12 * (white - lp);
        const crack = lp * Math.exp(-t * 18) * 1.1;
        v = Math.tanh((Math.sin(2 * Math.PI * freq * t) * 1.15 + crack) * env);
        break;
      }
      case 'epic-taiko': {
        const freq = 58 + 70 * Math.exp(-t * 15);
        const body = Math.sin(2 * Math.PI * freq * t) * Math.exp(-t * 2.8);
        const skin = Math.sin(2 * Math.PI * freq * 1.52 * t) * Math.exp(-t * 6.5) * 0.35;
        v = (body + skin + white * Math.exp(-t * 35) * 0.4) * 0.9;
        break;
      }
      case 'punch-hit': {
        const thud = Math.sin(2 * Math.PI * (65 + 140 * Math.exp(-t * 28)) * t) * Math.exp(-t * 11);
        const snap = white * Math.exp(-t * 28) * 0.7;
        v = Math.tanh((thud + snap) * 1.2);
        break;
      }
      case 'sword-slash': {
        const air = (lp += 0.35 * (white - lp)) * Math.exp(-t * 12) * 0.7;
        const ring =
          (Math.sin(2 * Math.PI * 2240 * t) * 0.4 +
            Math.sin(2 * Math.PI * 3410 * t) * 0.3 +
            Math.sin(2 * Math.PI * 4890 * t) * 0.2) *
          Math.exp(-t * 5.2);
        v = air + ring * 0.85;
        break;
      }
      case 'bass-drop': {
        const freq = 110 * Math.exp(-t * 1.35) + 28;
        const env = Math.min(1, t * 40) * Math.exp(-t * 1.4);
        v = Math.tanh(Math.sin(2 * Math.PI * freq * t) * 1.5) * env;
        break;
      }
      case 'camera-shutter': {
        const click1 = Math.exp(-Math.pow((t - 0.04) * 90, 2)) * (white * 0.8 + Math.sin(2 * Math.PI * 1900 * t) * 0.3);
        const click2 = Math.exp(-Math.pow((t - 0.14) * 70, 2)) * (white * 0.65 + Math.sin(2 * Math.PI * 1400 * t) * 0.25);
        v = (click1 + click2) * 1.1;
        break;
      }
      case 'bubble-pop': {
        const freq = 260 + 620 * Math.pow(u, 0.7);
        const env = Math.sin(u * Math.PI) * Math.exp(-t * 6);
        v = Math.sin(2 * Math.PI * freq * t) * env * 1.1;
        break;
      }
      case 'notif-ding': {
        const f1 = 1046.5;
        const f2 = 1567.98;
        const s1 = Math.sin(2 * Math.PI * f1 * t) * Math.exp(-t * 4.5);
        const s2 = t > 0.11 ? Math.sin(2 * Math.PI * f2 * (t - 0.11)) * Math.exp(-(t - 0.11) * 4.0) : 0;
        v = (s1 * 0.55 + s2 * 0.65);
        break;
      }
      case 'mouse-click': {
        const env = Math.exp(-t * 85);
        v = (white * 0.5 + Math.sin(2 * Math.PI * 2600 * t) * 0.5) * env;
        break;
      }
      case 'typing-burst': {
        const step = Math.floor(t * 11);
        const localT = t - step / 11;
        const env = Math.exp(-localT * 65);
        const pitch = 1400 + (step % 4) * 280;
        v = (white * 0.45 + Math.sin(2 * Math.PI * pitch * localT) * 0.35) * env * 0.85;
        break;
      }
      case 'boing-spring': {
        const freq = 180 + 170 * Math.sin(t * 28) * Math.exp(-t * 2.5) + 120 * u;
        const env = Math.exp(-t * 2.6);
        v = Math.sin(2 * Math.PI * freq * t) * env * 0.85;
        break;
      }
      case 'record-scratch': {
        const sweep = 420 + 900 * Math.sin(u * Math.PI * 3.5);
        const env = Math.sin(u * Math.PI);
        v = (Math.sin(2 * Math.PI * sweep * t) * 0.5 + white * 0.25) * env;
        break;
      }
      case 'rimshot': {
        const hit1 = Math.exp(-Math.pow((t - 0.05) * 35, 2)) * Math.sin(2 * Math.PI * 160 * t);
        const hit2 = Math.exp(-Math.pow((t - 0.26) * 32, 2)) * (Math.sin(2 * Math.PI * 195 * t) * 0.6 + white * 0.5);
        const crash = t > 0.52 ? white * Math.exp(-(t - 0.52) * 3.8) * 0.65 : 0;
        v = (hit1 + hit2 + crash) * 0.9;
        break;
      }
      case 'sad-trombone': {
        const notes = [293.66, 277.18, 261.63, 246.94];
        const idx = Math.min(3, Math.floor(u * 4));
        const baseFreq = idx === 3 ? notes[3] - (u - 0.75) * 80 : notes[idx];
        const saw = 2 * ((t * baseFreq) % 1) - 1;
        lp += 0.16 * (saw - lp);
        const env = Math.min(1, u * 16) * (1 - u * 0.35);
        v = lp * env * 0.85;
        break;
      }
      case 'magic-sparkle': {
        const notes = [880, 1108.73, 1318.51, 1760, 2217.46, 2637.02];
        const step = Math.floor(t / 0.14);
        const localT = t - step * 0.14;
        const f = notes[step % notes.length];
        const env = Math.exp(-localT * 5.5) * Math.min(1, (dur - t) * 4);
        v = (Math.sin(2 * Math.PI * f * t) * 0.55 + Math.sin(2 * Math.PI * f * 2 * t) * 0.25) * env;
        break;
      }
      case 'shrine-bgm': {
        const scale = [293.66, 329.63, 392.0, 440.0, 523.25, 587.33];
        const step = Math.floor(t / 0.32);
        const localT = t - step * 0.32;
        const f = scale[(step * 2 + (step % 3)) % scale.length];
        const pluck = Math.exp(-localT * 6.0);
        const fade = Math.min(1, t * 4) * Math.min(1, (dur - t) * 3);
        v = ((Math.sin(2 * Math.PI * f * t) * 0.5 + Math.sin(2 * Math.PI * f * 2 * t) * 0.2) * pluck + Math.sin(2 * Math.PI * 146.83 * t) * 0.12) * fade;
        break;
      }
      case 'lofi-loop': {
        const beat = Math.floor(t / 0.55);
        const lt = t - beat * 0.55;
        const kick = Math.sin(2 * Math.PI * (52 + 75 * Math.exp(-lt * 25)) * lt) * Math.exp(-lt * 10);
        const chordF = beat % 4 < 2 ? 220 : 196;
        const pad = (Math.sin(2 * Math.PI * chordF * t) + Math.sin(2 * Math.PI * chordF * 1.25 * t) + Math.sin(2 * Math.PI * chordF * 1.5 * t)) * 0.14;
        const fade = Math.min(1, t * 4) * Math.min(1, (dur - t) * 3);
        v = (kick * 0.45 + pad) * fade;
        break;
      }
      case 'rain-ambience': {
        lp += 0.08 * (white - lp);
        lp2 += 0.22 * (white - lp2);
        const droplet = Math.sin(2 * Math.PI * (1200 + 400 * Math.sin(t * 7)) * t) * (rand() > 0.992 ? 0.4 : 0);
        const fade = Math.min(1, t * 2) * Math.min(1, (dur - t) * 2);
        v = ((lp2 - lp) * 0.55 + lp * 0.35 + droplet) * fade;
        break;
      }
      case 'wind-chimes':
      default: {
        const notes = [1046.5, 1174.66, 1318.51, 1567.98, 1760, 2093];
        const step = Math.floor(t / 0.42);
        const lt = t - step * 0.42;
        const f = notes[(step * 3) % notes.length];
        const fade = Math.min(1, (dur - t) * 2.5);
        v = (Math.sin(2 * Math.PI * f * t) * 0.45 + Math.sin(2 * Math.PI * f * 2.01 * t) * 0.18) * Math.exp(-lt * 3.4) * fade;
        break;
      }
    }

    samples[i] = Math.max(-0.96, Math.min(0.96, v));
  }

  // Build 64-bar visual waveform
  const bars = 64;
  const block = Math.max(1, Math.floor(totalSamples / bars));
  const waveform: number[] = [];
  for (let b = 0; b < bars; b++) {
    let peak = 0;
    const s = b * block;
    const e = Math.min(totalSamples, s + block);
    for (let j = s; j < e; j += 6) {
      const a = Math.abs(samples[j]);
      if (a > peak) peak = a;
    }
    waveform.push(Number(Math.min(1, Math.max(0.14, peak * 1.1)).toFixed(2)));
  }

  return { samples, waveform, durationSec: dur, name: preset.name };
}

export function createSfxWavBlob(sfxId: string): {
  blob: Blob;
  objectUrl: string;
  waveform: number[];
  durationSec: number;
  name: string;
} {
  const { samples, waveform, durationSec, name } = synthesizeSfxSamples(sfxId, 22050);
  const wavBuffer = encodePcmToWav(samples, 22050);
  const blob = new Blob([wavBuffer], { type: 'audio/wav' });
  const objectUrl = URL.createObjectURL(blob);
  return { blob, objectUrl, waveform, durationSec, name };
}

let activePreviewAudio: HTMLAudioElement | null = null;
const previewUrlCache = new Map<string, string>();

export function previewSfxInBrowser(sfxId: string): void {
  if (typeof Audio === 'undefined') return;
  if (activePreviewAudio) {
    activePreviewAudio.pause();
    activePreviewAudio.currentTime = 0;
  }
  let url = previewUrlCache.get(sfxId);
  if (!url) {
    url = createSfxWavBlob(sfxId).objectUrl;
    previewUrlCache.set(sfxId, url);
  }
  const el = new Audio(url);
  el.volume = 0.85;
  activePreviewAudio = el;
  el.play().catch(() => {});
}
