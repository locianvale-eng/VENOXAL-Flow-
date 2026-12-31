// FFmpeg finishing polish: word-highlighted .ass karaoke captions (libass) + optical vignette + mobile safe-zone formatting.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { splitPhrases } from './captions.mjs';

const assTime = (s) => {
  const t = Math.max(0, Number(s) || 0);
  const h = Math.floor(t / 3600);
  const m = Math.floor((t % 3600) / 60);
  const sec = t % 60;
  return `${h}:${String(m).padStart(2, '0')}:${sec.toFixed(2).padStart(5, '0')}`;
};

/** #RRGGBB -> ASS &H00BBGGRR */
export const hexToAssColor = (hex = '#FFFFFF') => {
  const h = String(hex).replace(/^#/, '');
  const full = h.length === 3 ? [...h].map((c) => c + c).join('') : h.padEnd(6, 'F');
  return `&H00${full.slice(4, 6)}${full.slice(2, 4)}${full.slice(0, 2)}`.toUpperCase();
};

/** Extract word timings [{text, start, end}] from a VENOXAL job.json or raw clips */
export function extractWordsFromJob(job) {
  const words = [];
  for (const tr of job?.project?.tracks ?? []) {
    if (tr.type !== 'text' || tr.visible === false) continue;
    for (const c of tr.clips ?? []) {
      const ws = c.textStyle?.words;
      if (Array.isArray(ws) && ws.length) {
        for (const w of ws) {
          if (w?.text) words.push({ text: String(w.text), start: Number(w.start ?? c.startTime), end: Number(w.end ?? (c.startTime + c.duration)) });
        }
      } else if (c.textStyle?.content) {
        const parts = String(c.textStyle.content).trim().split(/\s+/).filter(Boolean);
        const dt = (Number(c.duration) || 1.5) / Math.max(1, parts.length);
        parts.forEach((p, idx) => words.push({ text: p, start: c.startTime + idx * dt, end: c.startTime + (idx + 1) * dt }));
      }
    }
  }
  return words.sort((a, b) => a.start - b.start);
}

/** Generate word-highlighted .ass subtitles with mobile safe-zone placement */
export function buildAssSubtitles(words, { W = 1080, H = 1920, font = 'Montserrat', fontSize = 68, primary = '#FFFFFF', highlight = '#FFD60A', outline = '#0B0E14', maxWords = 3 } = {}) {
  const isVertical = H > W;
  const fsPx = Math.max(28, Math.round((fontSize / 1080) * Math.min(W, H)));
  const marginV = isVertical ? Math.round(H * 0.22) : Math.round(H * 0.08);
  const marginH = Math.round(W * 0.08);
  const phrases = splitPhrases(words, { fontSize, font, maxWords, maxChars: 20, lines: 2, maxWidth: 80, W, H });
  const priAss = hexToAssColor(primary);
  const hiAss = hexToAssColor(highlight);
  const outAss = hexToAssColor(outline);

  const lines = [
    '[Script Info]',
    'ScriptType: v4.00+',
    `PlayResX: ${W}`,
    `PlayResY: ${H}`,
    'WrapStyle: 2',
    'ScaledBorderAndShadow: yes',
    '',
    '[V4+ Styles]',
    'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
    `Style: Venoxal,${font},${fsPx},${hiAss},${priAss},${outAss},&H64000000,-1,0,0,0,100,100,0,0,1,${Math.max(3, Math.round(fsPx * 0.07))},${Math.max(2, Math.round(fsPx * 0.04))},2,${marginH},${marginH},${marginV},1`,
    '',
    '[Events]',
    'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  ];

  for (const ph of phrases) {
    if (!ph.words.length) continue;
    const t0 = ph.words[0].start;
    const t1 = Math.max(t0 + 0.12, ph.words.at(-1).end);
    const body = ph.words.map((w, idx) => {
      const cs = Math.max(8, Math.round(((w.end - w.start) || 0.25) * 100));
      const prefix = ph.br && idx === ph.br ? '\\N' : (idx > 0 ? ' ' : '');
      return `${prefix}{\\kf${cs}}${w.text.replace(/[{}]/g, '')}`;
    }).join('');
    lines.push(`Dialogue: 0,${assTime(t0)},${assTime(t1)},Venoxal,,0,0,0,,${body}`);
  }
  return lines.join('\n') + '\n';
}

/** Run FFmpeg post-polish pass (optical vignette + optional .ass burn-in + optional -14 LUFS loudness normalization) */
export function polishVideo(inMp4, outMp4, { assPath, vignette = true, vignetteAngle = 'PI/5', loudnorm = false, crf = 18, preset = 'fast' } = {}) {
  const vf = [];
  if (vignette) vf.push(`vignette=a=${vignetteAngle}:mode=forward`);
  if (assPath) {
    const escaped = path.resolve(assPath).replace(/\\/g, '/').replace(/:/g, '\\:').replace(/'/g, "\\'");
    vf.push(`ass='${escaped}'`);
  }
  const args = ['-y', '-loglevel', 'error', '-i', inMp4];
  if (vf.length) args.push('-vf', vf.join(','));
  if (loudnorm) args.push('-af', 'loudnorm=I=-14:TP=-1.0:LRA=9');
  args.push('-c:v', vf.length ? 'libx264' : 'copy');
  if (vf.length) args.push('-profile:v', 'high', '-pix_fmt', 'yuv420p', '-preset', preset, '-crf', String(crf));
  args.push('-c:a', loudnorm ? 'aac' : 'copy', ...(loudnorm ? ['-b:a', '192k'] : []), '-movflags', '+faststart', outMp4);
  fs.mkdirSync(path.dirname(path.resolve(outMp4)), { recursive: true });
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  return outMp4;
}
