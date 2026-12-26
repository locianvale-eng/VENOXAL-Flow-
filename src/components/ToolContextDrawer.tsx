import React, { useState } from 'react';
import {
  X,
  Plus,
  Trash2,
  Upload,
  Copy,
  Scissors,
  Volume2,
  VolumeX,
  Music,
  Play,
  Search,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  Crosshair,
} from 'lucide-react';
import type {
  BlendMode,
  BottomToolId,
  KeyframeTransform,
  MaskShape,
  ProceduralAudioStyle,
  TextAnimation,
  TextStyle,
  TimelineClip,
} from '../types/studio';
import { CURVES, CURVE_STRENGTH, curvePath, readCurve, type CurveName } from '../engine/curves';
import { AUDIO_ROLES } from '../engine/audioRole';
import { Clip3DPanel } from './Clip3DPanel';
import { SPEED_CURVE_PRESETS } from '../engine/timelineEngine';
import { findFont, HINDI_FONTS } from '../engine/hindiFonts';
import { TEXT_ANIMATIONS } from '../engine/textAnimation';
import { presetTextStyle, TITLE_STYLES } from '../engine/titleStyles';
import {
  SFX_CATALOG,
  SFX_CATEGORIES,
  previewSfxInBrowser,
  type SfxCategory,
} from '../engine/sfxLibrary';

interface ToolContextDrawerProps {
  tool: BottomToolId;
  clip: TimelineClip | null;
  currentTime: number;
  onClose: () => void;
  onUpdateClip: (clipId: string, updater: (c: TimelineClip) => TimelineClip, commit?: boolean) => void;
  onDuplicateClip: (clipId: string) => void;
  onTrimClipToPlayhead: (clipId: string, edge: 'start' | 'end') => void;
  onSeek: (time: number) => void;
  onAddTextClip: (preset?: Partial<TextStyle>, name?: string) => void;
  onAddBuiltInAudio: (style: ProceduralAudioStyle, label: string, duration: number) => void;
  onAddSfxToTimeline?: (sfxId: string) => void;
  onImportOverlay: () => void;
  onImportAudio: () => void;
  onDeleteClip: (clipId: string) => void;
}

const SPEED_QUICK_VALUES = [0.25, 0.5, 1, 1.5, 2, 4];

const MASK_OPTIONS: Array<{ id: MaskShape; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'circle', label: 'Circle' },
  { id: 'cinema', label: 'Cinema' },
];

const TEXT_FONTS = [
  { value: 'Plus Jakarta Sans', label: 'Modern Sans' },
  { value: 'Georgia', label: 'Cinema Serif' },
  { value: 'JetBrains Mono', label: 'Tech Mono' },
  { value: 'Impact', label: 'Bold Impact' },
  ...HINDI_FONTS.map((f) => ({ value: f.family, label: f.label })),
];

/** Weight to use when switching to a font: the bundled title weight, else bold. */
const weightForFont = (family: string) => findFont(family)?.titleWeight ?? 700;

const BASIC_TEXT_PRESETS: Array<{ label: string; style: Partial<TextStyle> }> = [
  {
    label: 'Cinematic',
    style: {
      fontWeight: 700,
      fontFamily: 'Georgia',
      fontSize: 44,
      color: '#F8FAFC',
      backgroundColor: 'rgba(15, 17, 21, 0.45)',
      y: 80,
      animation: 'fade',
    },
  },
  {
    label: 'Bold Title',
    style: {
      fontWeight: 700,
      fontFamily: 'Impact',
      fontSize: 58,
      color: '#FF4D33',
      backgroundColor: 'rgba(0, 0, 0, 0)',
      y: 50,
      animation: 'scale-pop',
    },
  },
  {
    label: 'Lower Third',
    style: {
      fontWeight: 700,
      fontFamily: 'Plus Jakarta Sans',
      fontSize: 32,
      color: '#FFFFFF',
      backgroundColor: 'rgba(15, 17, 21, 0.78)',
      x: 28,
      y: 84,
      animation: 'slide-up',
    },
  },
  {
    label: 'Typewriter',
    style: {
      fontWeight: 700,
      fontFamily: 'JetBrains Mono',
      fontSize: 34,
      color: '#38BDF8',
      backgroundColor: 'rgba(15, 17, 21, 0.65)',
      x: 50,
      y: 22,
      animation: 'typewriter',
    },
  },
];

const TEXT_PRESETS: Array<{ label: string; style: Partial<TextStyle> }> = [
  ...BASIC_TEXT_PRESETS,
  // Hindi (Devanagari) title designs with the bundled free fonts.
  ...TITLE_STYLES.map((t) => ({ label: t.name, style: { ...presetTextStyle(t), y: t.y } })),
];

const AUDIO_LIBRARY: Array<{
  style: ProceduralAudioStyle;
  label: string;
  tag: string;
  duration: number;
}> = [
  { style: 'shrine-koto', label: 'Shrine Koto', tag: 'BGM', duration: 16 },
  { style: 'lofi-beat', label: 'Lo-Fi Beat', tag: 'BGM', duration: 14 },
  { style: 'taiko-hit', label: 'Taiko Hit', tag: 'SFX', duration: 4 },
  { style: 'wind-chime', label: 'Wind Chimes', tag: 'SFX', duration: 6 },
];

export const ToolContextDrawer: React.FC<ToolContextDrawerProps> = ({
  tool,
  clip,
  currentTime,
  onClose,
  onUpdateClip,
  onDuplicateClip,
  onTrimClipToPlayhead,
  onSeek,
  onAddTextClip,
  onAddBuiltInAudio,
  onAddSfxToTimeline,
  onImportOverlay,
  onImportAudio,
  onDeleteClip,
}) => {
  const [sfxCategory, setSfxCategory] = useState<'all' | SfxCategory>('all');
  const [sfxQuery, setSfxQuery] = useState('');
  const [playingSfxId, setPlayingSfxId] = useState<string | null>(null);

  if (tool === 'split' || tool === 'filters' || tool === 'effects') return null;

  const filteredSfx = SFX_CATALOG.filter((item) => {
    const matchCat = sfxCategory === 'all' || item.category === sfxCategory;
    const q = sfxQuery.trim().toLowerCase();
    const matchQ =
      !q ||
      item.name.toLowerCase().includes(q) ||
      item.category.toLowerCase().includes(q) ||
      item.description.toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  const handlePreviewSfx = (sfxId: string) => {
    setPlayingSfxId(sfxId);
    previewSfxInBrowser(sfxId);
    setTimeout(() => {
      setPlayingSfxId((prev) => (prev === sfxId ? null : prev));
    }, 900);
  };

  const relTime = clip ? Math.max(0, Number((currentTime - clip.startTime).toFixed(2))) : 0;

  const existingKfIndex = clip
    ? clip.keyframes.findIndex((k) => Math.abs(k.time - relTime) < 0.2)
    : -1;

  const handleToggleKeyframeAtPlayhead = () => {
    if (!clip) return;
    if (existingKfIndex >= 0) {
      onUpdateClip(
        clip.id,
        (c) => ({
          ...c,
          keyframes: c.keyframes.filter((_, idx) => idx !== existingKfIndex),
        }),
        true
      );
      return;
    }
    const base = activeKf;
    const newKf: KeyframeTransform = {
      id: `kf_${Date.now()}`,
      time: relTime,
      x: base.x,
      y: base.y,
      scale: base.scale,
      rotation: base.rotation,
      opacity: base.opacity,
    };
    onUpdateClip(
      clip.id,
      (c) => ({
        ...c,
        keyframes: [...c.keyframes, newKf].sort((a, b) => a.time - b.time),
      }),
      true
    );
  };

  const handleUpdateKeyframeProp = (patch: Partial<KeyframeTransform>) => {
    if (!clip) return;
    onUpdateClip(clip.id, (c) => {
      const idx = c.keyframes.findIndex((k) => Math.abs(k.time - relTime) < 0.2);
      if (idx >= 0) {
        const next = [...c.keyframes];
        next[idx] = { ...next[idx], ...patch };
        return { ...c, keyframes: next };
      }
      const newKf: KeyframeTransform = {
        id: `kf_${Date.now()}`,
        time: relTime,
        x: 0,
        y: 0,
        scale: 1,
        rotation: 0,
        opacity: 1,
        ...patch,
      };
      return {
        ...c,
        keyframes: [...c.keyframes, newKf].sort((a, b) => a.time - b.time),
      };
    });
  };

  const activeKf =
    clip?.keyframes.find((k) => Math.abs(k.time - relTime) < 0.25) ||
    clip?.keyframes[clip.keyframes.length - 1] || {
      id: 'default',
      time: relTime,
      x: 0,
      y: 0,
      scale: 1,
      rotation: 0,
      opacity: 1,
    };
  const activeCurve = readCurve(activeKf.ease);

  return (
    <div
      data-testid={`tool-drawer-${tool}`}
      className="shrink-0 bg-[#151820] border-t border-[#262A34] px-3.5 sm:px-5 py-3 z-20 max-h-[260px] overflow-y-auto studio-scroll"
    >
      <div className="flex items-center justify-between mb-2.5 gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-xs font-semibold text-white capitalize">{tool} Inspector</span>
          {clip && (
            <span className="text-[11px] text-[#8E95A5] font-mono truncate max-w-[160px]">
              · {clip.name}
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {clip && (
            <>
              <button
                type="button"
                onClick={() => onDuplicateClip(clip.id)}
                aria-label="Duplicate selected clip"
                title="Duplicate Clip"
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1F2430] transition-colors"
              >
                <Copy className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => onDeleteClip(clip.id)}
                aria-label="Delete selected clip"
                title="Delete Clip"
                className="p-1.5 rounded-lg text-[#94A3B8] hover:text-[#FF4D33] hover:bg-[#1F2430] transition-colors"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={onClose}
            aria-label="Close tool panel"
            className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#1F2430] transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Empty clip fallback for clip-dependent tools */}
      {!clip && (tool === 'trim' || tool === 'speed' || tool === 'keyframe') && (
        <div className="text-xs text-[#94A3B8] py-2">
          Tap any clip on the timeline to edit its {tool} settings.
        </div>
      )}

      {/* TRIM TOOL (CapCut & Premiere Pro trim-to-playhead + precision sliders + duplicate) */}
      {tool === 'trim' && clip && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onTrimClipToPlayhead(clip.id, 'start')}
              className="px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-[#272D3A] border border-[#2D323E] text-[11px] font-medium text-white flex items-center gap-1.5"
            >
              <Scissors className="w-3 h-3 text-[#FF4D33]" />
              <span>Trim Start to Playhead</span>
            </button>
            <button
              type="button"
              onClick={() => onTrimClipToPlayhead(clip.id, 'end')}
              className="px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-[#272D3A] border border-[#2D323E] text-[11px] font-medium text-white flex items-center gap-1.5"
            >
              <Scissors className="w-3 h-3 text-[#FF4D33]" />
              <span>Trim End to Playhead</span>
            </button>
            <button
              type="button"
              onClick={() => onDuplicateClip(clip.id)}
              className="px-2.5 py-1.5 rounded-lg bg-[#1E222B] hover:bg-[#272D3A] border border-[#2D323E] text-[11px] font-medium text-[#CBD5E1] hover:text-white flex items-center gap-1.5"
            >
              <Copy className="w-3 h-3" />
              <span>Duplicate</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="flex items-center gap-2.5">
              <label htmlFor="trim-in" className="text-xs text-[#CBD5E1] w-16 shrink-0">
                In Point
              </label>
              <input
                id="trim-in"
                type="range"
                min={0}
                max={Math.max(0.5, clip.startTime + clip.duration - 0.3)}
                step={0.1}
                value={clip.startTime}
                onChange={(e) => {
                  const nextStart = parseFloat(e.target.value);
                  const end = clip.startTime + clip.duration;
                  onUpdateClip(clip.id, (c) => ({
                    ...c,
                    startTime: nextStart,
                    duration: Math.max(0.3, Number((end - nextStart).toFixed(2))),
                  }));
                }}
                className="flex-1 studio-slider"
              />
              <span className="font-mono tabular-nums text-xs text-white w-12 text-right">
                {clip.startTime.toFixed(1)}s
              </span>
            </div>
            <div className="flex items-center gap-2.5">
              <label htmlFor="trim-dur" className="text-xs text-[#CBD5E1] w-16 shrink-0">
                Duration
              </label>
              <input
                id="trim-dur"
                type="range"
                min={0.3}
                max={30}
                step={0.1}
                value={clip.duration}
                onChange={(e) =>
                  onUpdateClip(clip.id, (c) => ({
                    ...c,
                    duration: parseFloat(e.target.value),
                  }))
                }
                className="flex-1 studio-slider"
              />
              <span className="font-mono tabular-nums text-xs text-white w-12 text-right">
                {clip.duration.toFixed(1)}s
              </span>
            </div>
          </div>
        </div>
      )}

      {/* SPEED TOOL */}
      {tool === 'speed' && clip && (
        <div className="space-y-2.5">
          <div className="flex items-center gap-3">
            <label htmlFor="tool-speed" className="text-xs text-[#CBD5E1] w-14 shrink-0">
              Speed
            </label>
            <input
              id="tool-speed"
              type="range"
              min={0.25}
              max={4}
              step={0.05}
              value={clip.speed}
              onChange={(e) =>
                onUpdateClip(clip.id, (c) => ({ ...c, speed: parseFloat(e.target.value) }))
              }
              className="flex-1 studio-slider"
            />
            <span className="font-mono tabular-nums text-xs font-semibold text-[#FF4D33] w-12 text-right">
              {clip.speed.toFixed(2)}x
            </span>
          </div>

          <div className="flex items-center gap-1.5 flex-wrap">
            {SPEED_QUICK_VALUES.map((val) => (
              <button
                key={val}
                type="button"
                onClick={() => onUpdateClip(clip.id, (c) => ({ ...c, speed: val }), true)}
                className={`px-2 py-1 rounded-md text-[11px] font-mono border ${
                  Math.abs(clip.speed - val) < 0.03
                    ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                    : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1] hover:text-white'
                }`}
              >
                {val}x
              </button>
            ))}
            <span className="mx-1 text-[#2E3442]">|</span>
            {Object.keys(SPEED_CURVE_PRESETS).map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() =>
                  onUpdateClip(
                    clip.id,
                    (c) => ({
                      ...c,
                      speedCurvePreset: preset,
                      speedCurve: [...SPEED_CURVE_PRESETS[preset]],
                    }),
                    true
                  )
                }
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border whitespace-nowrap ${
                  clip.speedCurvePreset === preset
                    ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-white'
                    : 'bg-[#181B21] border-[#262A34] text-[#94A3B8] hover:text-white'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>
        </div>
      )}

      {/* KEYFRAME TOOL */}
      {tool === 'keyframe' && clip && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-[11px] text-[#94A3B8] font-mono tabular-nums">
                {relTime.toFixed(2)}s · {clip.keyframes.length} KFs
              </span>
              {clip.keyframes.map((kf, i) => (
                <button
                  key={kf.id}
                  type="button"
                  onClick={() => onSeek(clip.startTime + kf.time)}
                  className={`px-1.5 py-0.5 rounded text-[10px] font-mono border ${
                    Math.abs(kf.time - relTime) < 0.2
                      ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                      : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1] hover:text-white'
                  }`}
                >
                  ◆ {i + 1} ({kf.time.toFixed(1)}s)
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={handleToggleKeyframeAtPlayhead}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold flex items-center gap-1 ${
                existingKfIndex >= 0
                  ? 'bg-[#262B38] border border-[#FF4D33] text-[#FF6B57]'
                  : 'bg-[#FF4D33] text-white'
              }`}
            >
              <Plus className="w-3 h-3" />
              <span>{existingKfIndex >= 0 ? 'Remove Keyframe' : 'Add Keyframe'}</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {(
              [
                { key: 'x', label: 'Pos X', min: -50, max: 50, step: 1, fmt: (v: number) => `${v}%` },
                { key: 'y', label: 'Pos Y', min: -50, max: 50, step: 1, fmt: (v: number) => `${v}%` },
                {
                  key: 'scale',
                  label: 'Scale',
                  min: 0.4,
                  max: 2.2,
                  step: 0.05,
                  fmt: (v: number) => `${v.toFixed(2)}x`,
                },
                {
                  key: 'rotation',
                  label: 'Rotate',
                  min: -90,
                  max: 90,
                  step: 1,
                  fmt: (v: number) => `${v}°`,
                },
                {
                  key: 'opacity',
                  label: 'Opacity',
                  min: 0,
                  max: 1,
                  step: 0.05,
                  fmt: (v: number) => `${Math.round(v * 100)}%`,
                },
              ] as const
            ).map((prop) => (
              <div
                key={prop.key}
                className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5"
              >
                <div className="flex justify-between text-[10px] text-[#94A3B8] mb-0.5">
                  <span>{prop.label}</span>
                  <span className="font-mono text-white">{prop.fmt(activeKf[prop.key])}</span>
                </div>
                <input
                  type="range"
                  aria-label={`Keyframe ${prop.label}`}
                  min={prop.min}
                  max={prop.max}
                  step={prop.step}
                  value={activeKf[prop.key]}
                  onChange={(e) =>
                    handleUpdateKeyframeProp({ [prop.key]: parseFloat(e.target.value) })
                  }
                  className="w-full studio-slider"
                />
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 overflow-x-auto pb-1" role="group" aria-label="Curve to the next keyframe">
            {(Object.keys(CURVES) as CurveName[]).map((name) => (
              <button
                key={name}
                type="button"
                title={CURVES[name]}
                aria-pressed={activeCurve?.name === name}
                onClick={() => handleUpdateKeyframeProp({ ease: `${name}@${activeCurve?.strength ?? CURVE_STRENGTH}` })}
                className={`shrink-0 rounded-lg border px-2 py-1 text-[10px] ${
                  activeCurve?.name === name
                    ? 'bg-[#262B38] border-[#FF4D33] text-white'
                    : 'bg-[#181B21] border-[#262A34] text-[#94A3B8] hover:text-white'
                }`}
              >
                <svg width="48" height="32" viewBox="0 0 48 32" aria-hidden="true" className="mx-auto">
                  <path
                    d={curvePath(`${name}@${activeCurve?.name === name ? activeCurve.strength : CURVE_STRENGTH}`, 48, 32)}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
                <span>{name}</span>
              </button>
            ))}
            {activeCurve && activeCurve.name !== 'steady' && (
              <label className="shrink-0 w-32 bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5 text-[10px] text-[#94A3B8]">
                <span className="flex justify-between">
                  Strength <span className="font-mono text-white">{Math.round(activeCurve.strength * 100)}%</span>
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={activeCurve.strength}
                  onChange={(e) => handleUpdateKeyframeProp({ ease: `${activeCurve.name}@${parseFloat(e.target.value)}` })}
                  className="w-full studio-slider"
                />
              </label>
            )}
          </div>
        </div>
      )}

      {/* OVERLAY / PIP TOOL */}
      {tool === 'overlay' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <button
              type="button"
              onClick={onImportOverlay}
              className="px-3.5 py-1.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-white text-xs font-semibold flex items-center gap-2"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Add PIP Image / Video</span>
            </button>

            {clip && (
              <div className="flex flex-wrap items-center gap-2">
                <div className="flex items-center gap-1">
                  {MASK_OPTIONS.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        onUpdateClip(clip.id, (c) => ({ ...c, maskShape: m.id }), true)
                      }
                      className={`px-2 py-1 rounded-md text-[11px] font-medium border ${
                        (clip.maskShape || 'none') === m.id
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1]'
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>

                <select
                  aria-label="Blend mode"
                  value={clip.blendMode}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      (c) => ({ ...c, blendMode: e.target.value as BlendMode }),
                      true
                    )
                  }
                  className="bg-[#181B21] border border-[#262A34] rounded-lg px-2 py-1 text-xs text-white"
                >
                  <option value="source-over">Normal</option>
                  <option value="screen">Screen</option>
                  <option value="multiply">Multiply</option>
                  <option value="overlay">Overlay</option>
                  <option value="lighten">Lighten</option>
                </select>
              </div>
            )}
          </div>

          {clip && (
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                <div className="flex justify-between text-[10px] text-[#94A3B8]">
                  <span>Opacity</span>
                  <span className="font-mono text-white">{Math.round(clip.opacity * 100)}%</span>
                </div>
                <input
                  type="range"
                  aria-label="Layer opacity"
                  min={0}
                  max={1}
                  step={0.05}
                  value={clip.opacity}
                  onChange={(e) =>
                    onUpdateClip(clip.id, (c) => ({ ...c, opacity: parseFloat(e.target.value) }))
                  }
                  className="w-full studio-slider"
                />
              </div>
              <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                <div className="flex justify-between text-[10px] text-[#94A3B8]">
                  <span>PIP Size</span>
                  <span className="font-mono text-white">
                    {Math.round((clip.pipScale ?? 1) * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  aria-label="PIP scale"
                  min={0.25}
                  max={1.5}
                  step={0.05}
                  value={clip.pipScale ?? 1}
                  onChange={(e) =>
                    onUpdateClip(clip.id, (c) => ({ ...c, pipScale: parseFloat(e.target.value) }))
                  }
                  className="w-full studio-slider"
                />
              </div>
              <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                <div className="flex justify-between text-[10px] text-[#94A3B8]">
                  <span>PIP X</span>
                  <span className="font-mono text-white">{clip.pipX ?? 50}%</span>
                </div>
                <input
                  type="range"
                  aria-label="PIP X position"
                  min={10}
                  max={90}
                  step={1}
                  value={clip.pipX ?? 50}
                  onChange={(e) =>
                    onUpdateClip(clip.id, (c) => ({ ...c, pipX: Number(e.target.value) }))
                  }
                  className="w-full studio-slider"
                />
              </div>
              <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                <div className="flex justify-between text-[10px] text-[#94A3B8]">
                  <span>PIP Y</span>
                  <span className="font-mono text-white">{clip.pipY ?? 50}%</span>
                </div>
                <input
                  type="range"
                  aria-label="PIP Y position"
                  min={10}
                  max={90}
                  step={1}
                  value={clip.pipY ?? 50}
                  onChange={(e) =>
                    onUpdateClip(clip.id, (c) => ({ ...c, pipY: Number(e.target.value) }))
                  }
                  className="w-full studio-slider"
                />
              </div>
            </div>
          )}
        </div>
      )}

      {/* TEXT / SUBTITLES TOOL */}
      {tool === 'text' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2">
            {clip?.kind === 'text' && clip.textStyle ? (
              <>
                <input
                  type="text"
                  aria-label="Subtitle text content"
                  value={clip.textStyle.content}
                  onChange={(e) => {
                    const val = e.target.value;
                    onUpdateClip(clip.id, (c) => ({
                      ...c,
                      name: val || 'Title',
                      textStyle: c.textStyle ? { ...c.textStyle, content: val } : undefined,
                    }));
                  }}
                  className="flex-1 min-w-[140px] bg-[#181B21] border border-[#2D323E] rounded-lg px-3 py-1.5 text-xs text-white outline-none focus:border-[#FF4D33]"
                  placeholder="Enter title or subtitle..."
                />
                <select
                  aria-label="Font family"
                  value={clip.textStyle.fontFamily}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      (c) => ({
                        ...c,
                        textStyle: c.textStyle
                          ? { ...c.textStyle, fontFamily: e.target.value, fontWeight: weightForFont(e.target.value) }
                          : undefined,
                      }),
                      true
                    )
                  }
                  className="bg-[#181B21] border border-[#262A34] rounded-lg px-2 py-1.5 text-xs text-white"
                >
                  {TEXT_FONTS.map((f) => (
                    <option key={f.value} value={f.value}>
                      {f.label}
                    </option>
                  ))}
                </select>
                <input
                  type="color"
                  aria-label="Text color"
                  value={clip.textStyle.color}
                  onChange={(e) =>
                    onUpdateClip(clip.id, (c) => ({
                      ...c,
                      textStyle: c.textStyle
                        ? { ...c.textStyle, color: e.target.value }
                        : undefined,
                    }))
                  }
                  className="w-8 h-8 rounded bg-transparent border border-[#262A34] cursor-pointer"
                />
                <select
                  aria-label="Text animation"
                  value={clip.textStyle.animation}
                  onChange={(e) =>
                    onUpdateClip(
                      clip.id,
                      (c) => ({
                        ...c,
                        textStyle: c.textStyle
                          ? ({
                              ...c.textStyle,
                              animation: e.target.value as TextAnimation,
                            } as TextStyle)
                          : undefined,
                      }),
                      true
                    )
                  }
                  className="bg-[#181B21] border border-[#262A34] rounded-lg px-2 py-1.5 text-xs text-white"
                >
                  {TEXT_ANIMATIONS.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.label}
                    </option>
                  ))}
                </select>
              </>
            ) : (
              <span className="text-xs text-[#94A3B8] flex-1">
                Select a text clip or add a new styled subtitle at the playhead.
              </span>
            )}
            <button
              type="button"
              onClick={() => onAddTextClip()}
              className="px-3 py-1.5 rounded-lg bg-[#FF4D33] text-white text-xs font-semibold flex items-center gap-1 shrink-0"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Text</span>
            </button>
          </div>

          {clip?.kind === 'text' && clip.textStyle && (
            <div className="space-y-2">
              {/* Quick Position Presets + Up/Down/Left/Right Nudge Pad + Style Toggles */}
              <div className="flex flex-wrap items-center justify-between gap-2 bg-[#14171F] border border-[#262A34] rounded-xl px-2.5 py-2">
                <div className="flex items-center gap-1 flex-wrap">
                  <span className="text-[10px] text-[#94A3B8] mr-0.5 font-semibold">Move:</span>
                  <button
                    type="button"
                    aria-label="Move text up"
                    title="Move Text Up"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? { ...c.textStyle, y: Math.max(5, Math.round(c.textStyle.y - 5)) }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className="h-7 px-2 rounded-lg bg-[#1C202B] hover:bg-[#262C3B] border border-[#2D3342] text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <ArrowUp className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Up</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Move text down"
                    title="Move Text Down"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? { ...c.textStyle, y: Math.min(95, Math.round(c.textStyle.y + 5)) }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className="h-7 px-2 rounded-lg bg-[#1C202B] hover:bg-[#262C3B] border border-[#2D3342] text-white text-[11px] font-semibold flex items-center gap-1"
                  >
                    <ArrowDown className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Down</span>
                  </button>
                  <button
                    type="button"
                    aria-label="Move text left"
                    title="Move Text Left"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? { ...c.textStyle, x: Math.max(5, Math.round(c.textStyle.x - 5)) }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className="h-7 w-7 rounded-lg bg-[#1C202B] hover:bg-[#262C3B] border border-[#2D3342] text-white flex items-center justify-center"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Move text right"
                    title="Move Text Right"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? { ...c.textStyle, x: Math.min(95, Math.round(c.textStyle.x + 5)) }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className="h-7 w-7 rounded-lg bg-[#1C202B] hover:bg-[#262C3B] border border-[#2D3342] text-white flex items-center justify-center"
                  >
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    aria-label="Center text"
                    title="Center on Screen"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? { ...c.textStyle, x: 50, y: 50, rotation: 0 }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className="h-7 px-2 rounded-lg bg-[#1C202B] hover:bg-[#262C3B] border border-[#2D3342] text-[#CBD5E1] hover:text-white text-[10px] font-semibold flex items-center gap-1"
                  >
                    <Crosshair className="w-3 h-3 text-[#FF4D33]" />
                    <span>Center</span>
                  </button>
                </div>

                {/* Quick Vertical Placement Presets + Outline / BG Box Toggles */}
                <div className="flex items-center gap-1 flex-wrap">
                  {(
                    [
                      { label: 'Top', y: 16 },
                      { label: 'Mid', y: 50 },
                      { label: 'Lower 3rd', y: 78 },
                      { label: 'Bottom', y: 89 },
                    ] as const
                  ).map((pos) => (
                    <button
                      key={pos.label}
                      type="button"
                      onClick={() =>
                        onUpdateClip(
                          clip.id,
                          (c) => ({
                            ...c,
                            textStyle: c.textStyle ? { ...c.textStyle, y: pos.y } : undefined,
                          }),
                          true
                        )
                      }
                      className={`px-2 py-1 rounded-md text-[10px] font-semibold border transition-colors ${
                        Math.abs((clip.textStyle?.y ?? 50) - pos.y) <= 3
                          ? 'bg-[#38BDF8]/20 border-[#38BDF8] text-[#38BDF8]'
                          : 'bg-[#181B21] border-[#262A34] text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {pos.label}
                    </button>
                  ))}

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? {
                                ...c.textStyle,
                                backgroundColor:
                                  c.textStyle.backgroundColor === 'transparent'
                                    ? 'rgba(15, 17, 21, 0.58)'
                                    : 'transparent',
                              }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold border ${
                      clip.textStyle.backgroundColor !== 'transparent'
                        ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-[#FF4D33]'
                        : 'bg-[#181B21] border-[#262A34] text-[#94A3B8]'
                    }`}
                  >
                    BG Box
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateClip(
                        clip.id,
                        (c) => ({
                          ...c,
                          textStyle: c.textStyle
                            ? {
                                ...c.textStyle,
                                strokeWidth: (c.textStyle.strokeWidth || 0) > 0 ? 0 : 3,
                                strokeColor: c.textStyle.strokeColor || '#090A0E',
                              }
                            : undefined,
                        }),
                        true
                      )
                    }
                    className={`px-2 py-1 rounded-md text-[10px] font-semibold border ${
                      (clip.textStyle.strokeWidth || 0) > 0
                        ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-[#FF4D33]'
                        : 'bg-[#181B21] border-[#262A34] text-[#94A3B8]'
                    }`}
                  >
                    Outline
                  </button>
                </div>
              </div>

              {/* Precision Sliders: Font Size, Pos X, Pos Y (Up/Down), Rotate */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                  <div className="flex justify-between text-[10px] text-[#94A3B8]">
                    <span>Font Size</span>
                    <span className="font-mono text-white">{clip.textStyle.fontSize}px</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Text font size"
                    min={16}
                    max={120}
                    value={clip.textStyle.fontSize}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        textStyle: c.textStyle
                          ? { ...c.textStyle, fontSize: Number(e.target.value) }
                          : undefined,
                      }))
                    }
                    className="w-full studio-slider"
                  />
                </div>
                <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                  <div className="flex justify-between text-[10px] text-[#94A3B8]">
                    <span>Pos X (L/R)</span>
                    <span className="font-mono text-white">{Math.round(clip.textStyle.x)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Text X position"
                    min={5}
                    max={95}
                    value={clip.textStyle.x}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        textStyle: c.textStyle
                          ? { ...c.textStyle, x: Number(e.target.value) }
                          : undefined,
                      }))
                    }
                    className="w-full studio-slider"
                  />
                </div>
                <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                  <div className="flex justify-between text-[10px] text-[#94A3B8]">
                    <span>Pos Y (Up/Down)</span>
                    <span className="font-mono text-white">{Math.round(clip.textStyle.y)}%</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Text Y position"
                    min={5}
                    max={95}
                    value={clip.textStyle.y}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        textStyle: c.textStyle
                          ? { ...c.textStyle, y: Number(e.target.value) }
                          : undefined,
                      }))
                    }
                    className="w-full studio-slider"
                  />
                </div>
                <div className="bg-[#181B21] border border-[#262A34] rounded-lg px-2.5 py-1.5">
                  <div className="flex justify-between text-[10px] text-[#94A3B8]">
                    <span>Rotate</span>
                    <span className="font-mono text-white">{Math.round(clip.textStyle.rotation || 0)}°</span>
                  </div>
                  <input
                    type="range"
                    aria-label="Text rotation"
                    min={-180}
                    max={180}
                    value={clip.textStyle.rotation || 0}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        textStyle: c.textStyle
                          ? { ...c.textStyle, rotation: Number(e.target.value) }
                          : undefined,
                      }))
                    }
                    className="w-full studio-slider"
                  />
                </div>
              </div>
            </div>
          )}

          {/* Quick Style Presets */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="text-[11px] text-[#8E95A5]">Style Presets:</span>
            {TEXT_PRESETS.map((preset) => (
              <button
                key={preset.label}
                type="button"
                onClick={() => {
                  if (clip?.kind === 'text' && clip.textStyle) {
                    onUpdateClip(
                      clip.id,
                      (c) => ({
                        ...c,
                        textStyle: c.textStyle ? { ...c.textStyle, ...preset.style } : undefined,
                      }),
                      true
                    );
                  } else {
                    onAddTextClip(preset.style, preset.label);
                  }
                }}
                className="px-2.5 py-1 rounded-lg bg-[#181B21] hover:bg-[#232834] border border-[#262A34] text-[11px] text-[#CBD5E1] hover:text-white"
              >
                {preset.label}
              </button>
            ))}
          </div>
        </div>
      )}

      {clip?.scene3d ? <Clip3DPanel clip={clip} onUpdate={(u) => onUpdateClip(clip.id, u, true)} /> : null}

      {/* AUDIO TOOL (Import + Volume + Mute + Fade In/Out + Built-In BGM/SFX Library) */}
      {tool === 'audio' && (
        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={onImportAudio}
              className="px-3 py-1.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-white text-xs font-semibold flex items-center gap-1.5"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>Import sound</span>
            </button>

            {clip && (
              <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[220px]">
                <button
                  type="button"
                  onClick={() => onUpdateClip(clip.id, (c) => ({ ...c, muted: !c.muted }), true)}
                  aria-label={clip.muted ? 'Unmute clip' : 'Mute clip'}
                  className={`p-1.5 rounded-lg border ${
                    clip.muted
                      ? 'bg-[#FF4D33]/20 border-[#FF4D33] text-[#FF4D33]'
                      : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1]'
                  }`}
                >
                  {clip.muted ? <VolumeX className="w-3.5 h-3.5" /> : <Volume2 className="w-3.5 h-3.5" />}
                </button>
                {clip.kind === 'audio' && (
                  <div className="inline-flex p-0.5 rounded-lg bg-[#0E1015] border border-[#262A34]" role="group" aria-label="What this sound is">
                    {AUDIO_ROLES.map((r) => (
                      <button
                        key={r.id}
                        type="button"
                        aria-pressed={clip.audioRole === r.id}
                        onClick={() => onUpdateClip(clip.id, (c) => ({ ...c, audioRole: r.id }), true)}
                        className={`px-2 py-1 rounded-md text-xs ${clip.audioRole === r.id ? 'bg-[#FF4D33] text-white' : 'text-[#94A3B8]'}`}
                      >
                        {r.label}
                      </button>
                    ))}
                  </div>
                )}
                <div className="flex items-center gap-2 flex-1 min-w-[110px]">
                  <span className="text-xs text-[#94A3B8]">Vol</span>
                  <input
                    type="range"
                    aria-label="Clip audio volume"
                    min={0}
                    max={1}
                    step={0.05}
                    value={clip.volume}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({ ...c, volume: parseFloat(e.target.value) }))
                    }
                    className="flex-1 studio-slider"
                  />
                  <span className="font-mono text-xs text-white w-9 text-right">
                    {Math.round(clip.volume * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-[#94A3B8]">Fade In</span>
                  <input
                    type="number"
                    aria-label="Fade in seconds"
                    min={0}
                    max={5}
                    step={0.2}
                    value={clip.fadeIn}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        fadeIn: Math.max(0, parseFloat(e.target.value) || 0),
                      }))
                    }
                    className="w-16 bg-[#181B21] border border-[#262A34] rounded px-1.5 py-1 text-xs font-mono text-white"
                  />
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-[#94A3B8]">Fade Out</span>
                  <input
                    type="number"
                    aria-label="Fade out seconds"
                    min={0}
                    max={5}
                    step={0.2}
                    value={clip.fadeOut}
                    onChange={(e) =>
                      onUpdateClip(clip.id, (c) => ({
                        ...c,
                        fadeOut: Math.max(0, parseFloat(e.target.value) || 0),
                      }))
                    }
                    className="w-16 bg-[#181B21] border border-[#262A34] rounded px-1.5 py-1 text-xs font-mono text-white"
                  />
                </div>
              </div>
            )}
          </div>

          {/* CapCut-Style Free SFX & Sound Effects Library */}
          <div className="pt-2 border-t border-[#232732] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
                <span className="text-[11px] font-semibold text-white flex items-center gap-1 shrink-0 mr-1">
                  <Music className="w-3.5 h-3.5 text-[#FF4D33]" />
                  Free SFX ({filteredSfx.length})
                </span>
                {SFX_CATEGORIES.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSfxCategory(cat.id)}
                    className={`px-2 py-0.5 rounded-md text-[10.5px] font-semibold shrink-0 border ${
                      sfxCategory === cat.id
                        ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                        : 'bg-[#181B21] border-[#262A34] text-[#94A3B8] hover:text-white'
                    }`}
                  >
                    {cat.label}
                  </button>
                ))}
              </div>
              <div className="relative min-w-[140px]">
                <Search className="w-3 h-3 text-[#8E95A5] absolute left-2 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  aria-label="Search sound effects"
                  value={sfxQuery}
                  onChange={(e) => setSfxQuery(e.target.value)}
                  placeholder="Search whoosh, pop..."
                  className="w-full bg-[#181B21] border border-[#262A34] focus:border-[#FF4D33] rounded-lg pl-6 pr-2 py-1 text-[11px] text-white outline-none"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-1.5 max-h-[126px] overflow-y-auto studio-scroll pr-0.5">
              {filteredSfx.map((item) => {
                const isPlaying = playingSfxId === item.id;
                return (
                  <div
                    key={item.id}
                    className="px-2 py-1.5 rounded-lg bg-[#181B21] border border-[#262A34] hover:border-[#3A4152] flex items-center justify-between gap-2"
                  >
                    <button
                      type="button"
                      onClick={() => handlePreviewSfx(item.id)}
                      aria-label={`Preview ${item.name}`}
                      className={`w-6 h-6 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                        isPlaying
                          ? 'bg-[#FF4D33] text-white'
                          : 'bg-[#232834] text-[#CBD5E1] hover:text-white'
                      }`}
                    >
                      <Play className="w-3 h-3 fill-current" />
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="text-[11px] font-semibold text-white truncate">
                        {item.name}
                      </div>
                      <div className="text-[9.5px] text-[#8E95A5] font-mono truncate">
                        {item.category} · {item.durationSec}s
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        if (onAddSfxToTimeline) {
                          onAddSfxToTimeline(item.id);
                        } else {
                          onAddBuiltInAudio('taiko-hit', item.name, Math.max(1.5, item.durationSec));
                        }
                      }}
                      className="px-2 py-1 rounded-md bg-[#FF4D33]/20 hover:bg-[#FF4D33] border border-[#FF4D33]/40 text-[#FF7B66] hover:text-white text-[10px] font-bold flex items-center gap-0.5 shrink-0 transition-colors"
                    >
                      <Plus className="w-3 h-3" />
                      <span>Add</span>
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
