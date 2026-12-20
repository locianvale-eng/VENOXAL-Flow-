/**
 * Checks Claude can run on a project before (or after) exporting, and the
 * combined review report. Everything here is pure and unit tested; the
 * browser bridge feeds it frame and audio measurements.
 */
import type { AspectRatioOption, MediaAsset, StudioProject, TextStyle, TimelineClip } from '../../types/studio';
import type { AudioReport, TimeRange } from './audioAnalysis';
import type { FrameFindings } from './frameAnalysis';
import { wrapLines } from './captionCues';

export type IssueSeverity = 'error' | 'warning' | 'info';

export interface ReviewEdit {
  type: string;
  [key: string]: unknown;
}

export interface ReviewIssue {
  severity: IssueSeverity;
  type: string;
  start: number;
  end?: number;
  clipId?: string;
  message: string;
  /** What to do about it, in words. */
  fix?: string;
  /** Ready-made edits for apply_edits that fix it, when there is a safe one. */
  fixEdits?: ReviewEdit[];
}

/** Measures one line of text in pixels at a font size. The browser passes canvas measureText; tests pass an estimate. */
export type MeasureText = (line: string, fontPx: number, fontFamily: string) => number;

export const estimateTextWidth: MeasureText = (line, fontPx) => line.length * fontPx * 0.56;

export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** Where a text clip's box lands on a canvas, matching canvasCompositor.renderTextClip at rest (no animation). */
export function captionBox(style: TextStyle, width: number, height: number, measure: MeasureText): Box {
  const fontPx = Math.max(12, Math.round((style.fontSize / 1080) * Math.max(width, height)));
  const lines = style.content.split('\n');
  const lineHeight = fontPx * 1.24;
  const maxLine = Math.max(...lines.map((l) => measure(l || ' ', fontPx, style.fontFamily)));
  const boxW = maxLine + fontPx * 0.52 * 2;
  const boxH = lines.length * lineHeight + fontPx * 0.28 * 1.6;
  const cx = (style.x / 100) * width;
  const cy = (style.y / 100) * height;
  const rot = ((style.rotation || 0) * Math.PI) / 180;
  const hw = (Math.abs(Math.cos(rot)) * boxW + Math.abs(Math.sin(rot)) * boxH) / 2;
  const hh = (Math.abs(Math.sin(rot)) * boxW + Math.abs(Math.cos(rot)) * boxH) / 2;
  return { left: cx - hw, top: cy - hh, right: cx + hw, bottom: cy + hh };
}

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
const r2 = (n: number) => Number(n.toFixed(2));

export interface TimelineCheckOptions {
  width: number;
  height: number;
  measure?: MeasureText;
  /** Characters per second above which a caption is too fast to read. */
  maxReadingCps?: number;
}

function visualClips(project: StudioProject): TimelineClip[] {
  return project.tracks
    .filter((t) => (t.type === 'video' || t.type === 'overlay') && t.visible !== false)
    .flatMap((t) => t.clips)
    .filter((c) => c.kind === 'video' || c.kind === 'overlay');
}

/** Time ranges where no picture clip is on screen (the frame would be empty). */
export function findPictureGaps(project: StudioProject, minGap = 0.1): TimeRange[] {
  const ranges = visualClips(project)
    .map((c) => ({ start: c.startTime, end: c.startTime + c.duration }))
    .sort((a, b) => a.start - b.start);
  const gaps: TimeRange[] = [];
  let cursor = 0;
  for (const r of ranges) {
    if (r.start - cursor > minGap) gaps.push({ start: r2(cursor), end: r2(r.start) });
    cursor = Math.max(cursor, r.end);
  }
  if (project.duration - cursor > minGap) gaps.push({ start: r2(cursor), end: r2(project.duration) });
  return gaps;
}

function safeMargins(aspect: AspectRatioOption, width: number, height: number) {
  // Title-safe 5% all round; vertical video also keeps clear of the platform's bottom UI (captions, buttons).
  return {
    left: width * 0.05,
    right: width * 0.95,
    top: height * (aspect === '9:16' ? 0.08 : 0.05),
    bottom: height * (aspect === '9:16' ? 0.82 : 0.95),
  };
}

export function checkTimeline(project: StudioProject, opts: TimelineCheckOptions): ReviewIssue[] {
  const measure = opts.measure ?? estimateTextWidth;
  const maxCps = opts.maxReadingCps ?? 20;
  const { width, height } = opts;
  const aspect = project.exportSettings.aspectRatio;
  const safe = safeMargins(aspect, width, height);
  const issues: ReviewIssue[] = [];

  for (const gap of findPictureGaps(project)) {
    const atEnd = gap.end >= project.duration - 0.01 && gap.start > 0;
    issues.push({
      severity: 'error',
      type: 'picture_gap',
      start: gap.start,
      end: gap.end,
      message: atEnd
        ? `The video keeps going for ${(gap.end - gap.start).toFixed(1)}s after the last picture clip ends at ${gap.start}s, so it ends on a blank screen.`
        : `Nothing on the picture tracks from ${gap.start}s to ${gap.end}s, so the video is blank there.`,
      fix: atEnd
        ? 'Shorten the video to end with the last clip (set_duration).'
        : 'Move the next clip back to close the gap (move_clip), or put a clip there.',
      fixEdits: atEnd ? [{ type: 'set_duration', duration: gap.start, reason: 'End the video with the last clip' }] : undefined,
    });
  }

  const textTracks = project.tracks.filter((t) => t.type === 'text' && t.visible !== false);
  const texts: { clip: TimelineClip; box: Box; locked: boolean }[] = [];
  for (const track of textTracks) {
    for (const clip of track.clips) {
      const style = clip.textStyle;
      if (!style) continue;
      const content = style.content.trim();
      const end = r2(clip.startTime + clip.duration);
      if (!content) {
        issues.push({
          severity: 'warning',
          type: 'empty_caption',
          start: r2(clip.startTime),
          end,
          clipId: clip.id,
          message: 'Text clip has no text.',
          fixEdits: track.locked ? undefined : [{ type: 'delete_clip', clipId: clip.id, reason: 'Empty text clip' }],
        });
        continue;
      }
      const box = captionBox(style, width, height, measure);
      texts.push({ clip, box, locked: track.locked });
      const chars = content.replace(/\s+/g, ' ').length;
      const cps = chars / Math.max(0.01, clip.duration);
      if (clip.duration < 0.7) {
        issues.push({
          severity: 'warning',
          type: 'caption_too_short',
          start: r2(clip.startTime),
          end,
          clipId: clip.id,
          message: `“${content.slice(0, 40)}” is on screen for only ${clip.duration.toFixed(2)}s.`,
          fix: 'Keep each caption up for at least 0.7 s.',
        });
      } else if (cps > maxCps && chars > 12) {
        issues.push({
          severity: 'warning',
          type: 'caption_too_fast',
          start: r2(clip.startTime),
          end,
          clipId: clip.id,
          message: `“${content.slice(0, 40)}” needs ${cps.toFixed(0)} characters per second to read (aim for ${maxCps} or less).`,
          fix: 'Shorten the text or keep it on screen longer.',
        });
      }

      const offScreen = box.left < 0 || box.right > width || box.top < 0 || box.bottom > height;
      const unsafe = box.left < safe.left || box.right > safe.right || box.top < safe.top || box.bottom > safe.bottom;
      if (offScreen || unsafe) {
        const fixEdits: ReviewEdit[] = [];
        if (!track.locked) {
          const tooWide = box.right - box.left > safe.right - safe.left;
          const lineCount = style.content.split('\n').length;
          const fontPx = Math.max(12, Math.round((style.fontSize / 1080) * Math.max(width, height)));
          const charsPerLine = Math.max(8, Math.floor(((safe.right - safe.left) * 0.9 - fontPx * 1.04) / (fontPx * 0.58)));
          const wrapped = tooWide ? wrapLines(content.split(/\s+/), charsPerLine).join('\n') : undefined;
          const newLines = wrapped ? wrapped.split('\n').length : lineCount;
          const boxH = newLines * fontPx * 1.24 + fontPx * 0.45;
          const minY = ((safe.top + boxH / 2) / height) * 100;
          const maxY = ((safe.bottom - boxH / 2) / height) * 100;
          const y = Math.min(Math.max(style.y, minY), maxY);
          const x = tooWide ? 50 : Math.min(Math.max(style.x, ((safe.left + (box.right - box.left) / 2) / width) * 100), ((safe.right - (box.right - box.left) / 2) / width) * 100);
          const edit: ReviewEdit = { type: 'update_text', clipId: clip.id, reason: 'Keep caption inside the safe area' };
          if (wrapped && wrapped !== style.content) edit.text = wrapped;
          if (Math.abs(y - style.y) > 0.5) edit.y = Number(y.toFixed(1));
          if (Math.abs(x - style.x) > 0.5) edit.x = Number(x.toFixed(1));
          if (Object.keys(edit).length > 3) fixEdits.push(edit);
        }
        issues.push({
          severity: offScreen ? 'error' : 'warning',
          type: offScreen ? 'caption_off_screen' : 'caption_outside_safe_area',
          start: r2(clip.startTime),
          end,
          clipId: clip.id,
          message: offScreen
            ? `“${content.slice(0, 40)}” runs off the edge of the frame.`
            : aspect === '9:16' && box.bottom > safe.bottom
              ? `“${content.slice(0, 40)}” sits where phone apps draw their buttons and captions (bottom 18% of a vertical video).`
              : `“${content.slice(0, 40)}” is outside the title-safe area and may be cut off on some screens.`,
          fix: 'Wrap the text onto two lines and/or move it up or inwards.',
          fixEdits: fixEdits.length ? fixEdits : undefined,
        });
      }
    }
  }

  // Captions on top of each other at the same time.
  texts.sort((a, b) => a.clip.startTime - b.clip.startTime);
  for (let i = 0; i < texts.length; i++) {
    for (let j = i + 1; j < texts.length; j++) {
      const a = texts[i];
      const b = texts[j];
      if (b.clip.startTime >= a.clip.startTime + a.clip.duration) break;
      if (!overlaps(a.box, b.box)) continue;
      const start = r2(b.clip.startTime);
      const end = r2(Math.min(a.clip.startTime + a.clip.duration, b.clip.startTime + b.clip.duration));
      if (end - start < 0.05) continue;
      issues.push({
        severity: 'error',
        type: 'captions_overlap',
        start,
        end,
        clipId: b.clip.id,
        message: `“${(a.clip.textStyle?.content ?? '').slice(0, 30)}” and “${(b.clip.textStyle?.content ?? '').slice(0, 30)}” are drawn on top of each other.`,
        fix: 'Move one of them up (update_text y) or change their times so they do not overlap.',
        fixEdits: b.locked
          ? undefined
          : [
              {
                type: 'update_text',
                clipId: b.clip.id,
                y: Number(Math.max(10, ((a.box.top - (b.box.bottom - b.box.top) / 2 - height * 0.01) / height) * 100).toFixed(1)),
                reason: 'Stack caption above the other one',
              },
            ],
      });
    }
  }
  return issues;
}

/** Audible clips (not muted) that play during a time range, for volume fixes. */
export function audibleClipsDuring(
  project: StudioProject,
  range: TimeRange,
  assets?: Record<string, MediaAsset>
): TimelineClip[] {
  const hasSound = (c: TimelineClip) => {
    if (!assets || !c.assetId) return c.kind === 'audio' || !assets;
    const kind = assets[c.assetId]?.kind;
    return kind === 'audio' || kind === 'video' || kind === 'procedural-audio';
  };
  return project.tracks
    .filter((t) => !t.muted && !t.locked && (t.type === 'audio' || t.type === 'video'))
    .flatMap((t) => t.clips)
    .filter((c) => !c.muted && c.volume > 0 && c.startTime < range.end && c.startTime + c.duration > range.start && hasSound(c));
}

/** Volume changes that move overall loudness toward -14 LUFS (boost capped at 2x). */
function loudnessEdits(project: StudioProject, dur: number, lufs: number, assets?: Record<string, MediaAsset>): ReviewEdit[] | undefined {
  const factor = Math.pow(10, (-14 - lufs) / 20);
  const edits = audibleClipsDuring(project, { start: 0, end: dur }, assets)
    .map((c) => ({ c, v: Number(Math.max(0.05, Math.min(2, c.volume * factor)).toFixed(2)) }))
    .filter(({ c, v }) => Math.abs(v - c.volume) >= 0.05)
    .map(({ c, v }) => ({ type: 'set_volume', clipId: c.id, volume: v, reason: 'Bring loudness toward -14 LUFS' }));
  return edits.length ? edits : undefined;
}

export function audioIssues(
  project: StudioProject,
  audio: AudioReport | null,
  assets?: Record<string, MediaAsset>
): ReviewIssue[] {
  if (!audio) {
    return [
      {
        severity: 'info',
        type: 'no_audio',
        start: 0,
        end: r2(project.duration),
        message: 'The video has no sound at all.',
        fix: 'Add music or a voice-over if this is meant for social media.',
      },
    ];
  }
  const issues: ReviewIssue[] = [];
  for (const r of audio.clippedRanges) {
    const clips = audibleClipsDuring(project, r, assets);
    issues.push({
      severity: 'error',
      type: 'audio_clipping',
      start: r.start,
      end: r.end,
      message: `Sound distorts (clips at full scale) from ${r.start}s to ${r.end}s.`,
      fix: 'Turn down the loudest clips playing there.',
      fixEdits: clips.map((c) => ({
        type: 'set_volume',
        clipId: c.id,
        volume: Number((c.volume * 0.7).toFixed(2)),
        reason: 'Stop the sound from clipping',
      })),
    });
  }
  const dur = audio.durationSec;
  for (const r of audio.silentRanges) {
    const atEdge = r.start <= 0.05 || r.end >= dur - 0.05;
    issues.push({
      severity: atEdge && r.end - r.start < 2 ? 'info' : 'warning',
      type: 'silence',
      start: r.start,
      end: r.end,
      message: `No sound from ${r.start}s to ${r.end}s.`,
      fix: 'Fine if intended; otherwise extend the music or close the gap.',
    });
  }
  if (audio.approxLufs > -100 && audio.approxLufs < -24) {
    issues.push({
      severity: 'warning',
      type: 'audio_too_quiet',
      start: 0,
      end: r2(dur),
      message: `Overall loudness is about ${audio.approxLufs} LUFS; social apps play around -14 LUFS, so this will sound quiet.`,
      fix: 'Raise clip volumes (set_volume, up to 2).',
      fixEdits: loudnessEdits(project, dur, audio.approxLufs, assets),
    });
  } else if (audio.approxLufs > -8) {
    issues.push({
      severity: 'warning',
      type: 'audio_too_loud',
      start: 0,
      end: r2(dur),
      message: `Overall loudness is about ${audio.approxLufs} LUFS, much louder than the -14 LUFS apps aim for; it will be turned down and may sound squashed.`,
      fix: 'Lower clip volumes (set_volume).',
      fixEdits: loudnessEdits(project, dur, audio.approxLufs, assets),
    });
  }
  return issues;
}

export function frameIssues(project: StudioProject, f: FrameFindings): ReviewIssue[] {
  const issues: ReviewIssue[] = [];
  const dur = project.duration;
  for (const r of f.blackRanges) {
    const isFade = (r.start <= 0.05 || r.end >= dur - 0.05) && r.end - r.start <= 0.75;
    issues.push({
      severity: isFade ? 'info' : 'error',
      type: 'black_frames',
      start: r.start,
      end: r.end,
      message: isFade ? `Black at ${r.start}-${r.end}s (looks like a fade).` : `Black picture from ${r.start}s to ${r.end}s.`,
      fix: isFade ? undefined : 'Check for a gap, a clip with missing media, or a fade that lasts too long.',
    });
  }
  for (const r of f.flatRanges) {
    issues.push({
      severity: 'warning',
      type: 'blank_frames',
      start: r.start,
      end: r.end,
      message: `The picture is one flat colour from ${r.start}s to ${r.end}s (missing media or a solid card).`,
    });
  }
  for (const r of f.frozenRanges) {
    issues.push({
      severity: 'warning',
      type: 'frozen_picture',
      start: r.start,
      end: r.end,
      message: `The picture hardly changes from ${r.start}s to ${r.end}s (${(r.end - r.start).toFixed(1)}s). Viewers may scroll away.`,
      fix: 'Cut it shorter, add movement (keyframes), or put a caption or B-roll over it.',
    });
  }
  for (const t of f.flashTimes) {
    issues.push({
      severity: 'warning',
      type: 'flash',
      start: t,
      message: `Sudden bright flash at ${t}s.`,
      fix: 'If it is not an intended flash-cut, check the transition there.',
    });
  }
  for (const r of f.darkRanges) {
    issues.push({ severity: 'info', type: 'very_dark', start: r.start, end: r.end, message: `Very dark from ${r.start}s to ${r.end}s.`, fix: 'Consider a brighter grade.' });
  }
  for (const r of f.washedOutRanges) {
    issues.push({ severity: 'info', type: 'washed_out', start: r.start, end: r.end, message: `Washed out / overexposed from ${r.start}s to ${r.end}s.` });
  }
  return issues;
}

const severityRank: Record<IssueSeverity, number> = { error: 0, warning: 1, info: 2 };

export interface ReviewSummary {
  verdict: 'looks_good' | 'has_warnings' | 'needs_fixes';
  errors: number;
  warnings: number;
  infos: number;
  issues: ReviewIssue[];
}

export function summarizeIssues(issues: ReviewIssue[]): ReviewSummary {
  const sorted = [...issues].sort((a, b) => severityRank[a.severity] - severityRank[b.severity] || a.start - b.start);
  const errors = sorted.filter((i) => i.severity === 'error').length;
  const warnings = sorted.filter((i) => i.severity === 'warning').length;
  return {
    verdict: errors > 0 ? 'needs_fixes' : warnings > 0 ? 'has_warnings' : 'looks_good',
    errors,
    warnings,
    infos: sorted.length - errors - warnings,
    issues: sorted,
  };
}
