import React, { useEffect, useRef, useState } from 'react';
import {
  Sun,
  Contrast,
  Droplet,
  Sparkles,
  Moon,
  Thermometer,
  Triangle,
} from 'lucide-react';
import type {
  ChromaKeySettings,
  ColorAdjustments,
  FiltersSubTab,
  SpeedCurvePoint,
  StudioProject,
  TimelineClip,
  TransitionType,
  VFXEffects,
} from '../types/studio';
import { FILTER_PRESETS } from '../engine/colorGrading';
import { SPEED_CURVE_PRESETS } from '../engine/timelineEngine';
import { generateShrineThumbnail } from '../engine/shrineRenderer';

interface FiltersGradingPanelProps {
  project: StudioProject;
  selectedClip: TimelineClip | null;
  activeSubTab: FiltersSubTab;
  onSubTabChange: (tab: FiltersSubTab) => void;
  onSelectPreset: (presetId: string) => void;
  onUpdateFilterIntensity: (intensity: number) => void;
  onUpdateAdjustments: (adj: ColorAdjustments) => void;
  onUpdateEffects: (fx: VFXEffects) => void;
  onUpdateChromaKey: (ck: ChromaKeySettings) => void;
  onUpdateClipTransition: (
    clipId: string,
    transitionIn: TransitionType,
    transitionOut: TransitionType,
    duration: number
  ) => void;
  onUpdateClipSpeedCurve: (
    clipId: string,
    speed: number,
    presetName: string,
    customCurve?: SpeedCurvePoint[]
  ) => void;
  onReset: () => void;
  onApply: () => void;
}

const SUB_TABS: Array<{ id: FiltersSubTab; label: string }> = [
  { id: 'filters', label: 'Filters' },
  { id: 'adjust', label: 'Adjust' },
  { id: 'effects', label: 'Effects' },
  { id: 'transitions', label: 'Transitions' },
  { id: 'speed-curve', label: 'Speed Curve' },
  { id: 'chroma-key', label: 'Chroma Key' },
];

const ADJUSTMENT_SLIDERS: Array<{
  key: keyof ColorAdjustments;
  label: string;
  min: number;
  max: number;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { key: 'exposure', label: 'Exposure', min: -100, max: 100, icon: Sun },
  { key: 'contrast', label: 'Contrast', min: -100, max: 100, icon: Contrast },
  { key: 'saturation', label: 'Saturation', min: -100, max: 100, icon: Droplet },
  { key: 'highlights', label: 'Highlights', min: -100, max: 100, icon: Sparkles },
  { key: 'shadows', label: 'Shadows', min: -100, max: 100, icon: Moon },
  { key: 'temperature', label: 'Temperature', min: -100, max: 100, icon: Thermometer },
  { key: 'sharpen', label: 'Sharpen', min: 0, max: 100, icon: Triangle },
];

const TRANSITIONS: Array<{ id: TransitionType; label: string }> = [
  { id: 'none', label: 'None' },
  { id: 'cross-dissolve', label: 'Cross Dissolve' },
  { id: 'fade-black', label: 'Fade Black' },
  { id: 'whip-pan', label: 'Whip Pan' },
  { id: 'zoom-blur', label: 'Zoom Blur' },
  { id: 'flash-cut', label: 'Flash Cut' },
];

function formatSigned(val: number): string {
  if (val > 0) return `+${val}`;
  return `${val}`;
}

export const FiltersGradingPanel: React.FC<FiltersGradingPanelProps> = ({
  project,
  selectedClip,
  activeSubTab,
  onSubTabChange,
  onSelectPreset,
  onUpdateFilterIntensity,
  onUpdateAdjustments,
  onUpdateEffects,
  onUpdateChromaKey,
  onUpdateClipTransition,
  onUpdateClipSpeedCurve,
  onReset,
  onApply,
}) => {
  const [thumbDataUrl, setThumbDataUrl] = useState<string>('');
  const curveSvgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setThumbDataUrl(generateShrineThumbnail(3.5, 168, 102));
  }, []);

  const targetClip =
    selectedClip ||
    project.tracks.find((t) => t.type === 'video')?.clips[0] ||
    null;

  const filterIntensity = project.filterIntensity ?? 100;

  const renderSliderTrackBg = (val: number, min: number, max: number) => {
    const pct = ((val - min) / (max - min)) * 100;
    if (min < 0) {
      const zeroPct = ((0 - min) / (max - min)) * 100;
      const start = Math.min(zeroPct, pct);
      const end = Math.max(zeroPct, pct);
      return `linear-gradient(to right, #2A2F3A 0%, #2A2F3A ${start}%, #FF4D33 ${start}%, #FF4D33 ${end}%, #2A2F3A ${end}%, #2A2F3A 100%)`;
    }
    return `linear-gradient(to right, #FF4D33 0%, #FF4D33 ${pct}%, #2A2F3A ${pct}%, #2A2F3A 100%)`;
  };

  // Drag handler for interactive Speed Curve nodes (mouse & touch)
  const startSpeedNodeDrag = (e: React.PointerEvent, index: number) => {
    if (!targetClip || !curveSvgRef.current) return;
    e.stopPropagation();
    const svg = curveSvgRef.current;
    const basePoints = [...(targetClip.speedCurve || SPEED_CURVE_PRESETS.Linear)];

    const onMove = (ev: PointerEvent) => {
      const rect = svg.getBoundingClientRect();
      const normY = Math.max(0, Math.min(1, (ev.clientY - rect.top) / Math.max(1, rect.height)));
      const speedVal = Number(Math.max(0.25, Math.min(3.0, (1 - normY) * 3.0)).toFixed(2));
      const next = basePoints.map((pt, idx) =>
        idx === index ? { ...pt, speed: speedVal } : pt
      );
      onUpdateClipSpeedCurve(targetClip.id, targetClip.speed, 'Custom', next);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderFilterPresetsRow = () => (
    <div className="mb-4">
      <div className="text-xs font-semibold text-[#E2E8F0] mb-2.5">Filter Presets</div>
      <div className="flex items-center gap-2.5 overflow-x-auto pb-1.5 studio-scroll">
        {FILTER_PRESETS.map((preset) => {
          const isActive = project.activeFilterPreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => onSelectPreset(preset.id)}
              aria-pressed={isActive}
              className="flex flex-col items-center gap-1.5 shrink-0 group"
            >
              <div
                className={`w-[88px] h-[54px] rounded-xl overflow-hidden border-2 transition-all bg-[#181B21] ${
                  isActive
                    ? 'border-[#FF4D33] shadow-[0_0_16px_rgba(255,77,51,0.45)]'
                    : 'border-[#262A34] group-hover:border-[#4B5563]'
                }`}
              >
                {thumbDataUrl ? (
                  <img
                    src={thumbDataUrl}
                    alt={`${preset.name} filter preview`}
                    style={{ filter: preset.cssPreviewFilter }}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full bg-[#242834]" />
                )}
              </div>
              <span
                className={`text-[11px] font-medium whitespace-nowrap ${
                  isActive ? 'text-[#FF4D33]' : 'text-[#94A3B8] group-hover:text-white'
                }`}
              >
                {preset.name}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <section
      aria-label="Filters, Color Grading, and Effects Panel"
      className="flex-1 min-h-0 flex flex-col bg-[#0F1115] overflow-hidden"
    >
      {/* Sub-tabs Row */}
      <div
        role="tablist"
        aria-label="Color grading and effects tabs"
        className="flex items-center justify-between lg:justify-start gap-0.5 overflow-x-auto border-b border-[#222631] px-2.5 sm:px-3.5 shrink-0 bg-[#12141A] no-scrollbar"
      >
        {SUB_TABS.map((tab) => {
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => onSubTabChange(tab.id)}
              className={`relative px-2 sm:px-2.5 py-2.5 text-[11.5px] sm:text-xs font-medium whitespace-nowrap shrink-0 transition-colors ${
                active ? 'text-[#FF4D33]' : 'text-[#94A3B8] hover:text-white'
              }`}
            >
              {tab.label}
              {active && (
                <>
                  <span className="absolute left-1.5 right-1.5 bottom-0 h-[2px] bg-[#FF4D33] rounded-full" />
                  <span className="absolute left-1/2 -translate-x-1/2 bottom-[2px] w-1.5 h-1.5 rounded-full bg-[#FF4D33]" />
                </>
              )}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll px-3.5 sm:px-5 py-3.5">
        {/* FILTERS SUB-TAB (Visual Preset Gallery + Filter Intensity Slider) */}
        {activeSubTab === 'filters' && (
          <div className="space-y-4">
            <div className="bg-[#181B21] border border-[#262A34] rounded-xl p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <label htmlFor="filter-intensity" className="font-semibold text-white">
                  Filter Intensity
                </label>
                <span
                  data-testid="filter-intensity-value"
                  className="font-mono tabular-nums text-[#FF4D33] font-semibold"
                >
                  {filterIntensity}%
                </span>
              </div>
              <input
                id="filter-intensity"
                type="range"
                min={0}
                max={100}
                value={filterIntensity}
                onChange={(e) => onUpdateFilterIntensity(Number(e.target.value))}
                className="w-full studio-slider"
                style={{
                  background: renderSliderTrackBg(filterIntensity, 0, 100),
                  borderRadius: 9999,
                  height: 4,
                }}
              />
            </div>

            <div>
              <div className="text-xs font-semibold text-[#E2E8F0] mb-2.5">
                Cinematic LUT &amp; Look Library
              </div>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {FILTER_PRESETS.map((preset) => {
                  const isActive = project.activeFilterPreset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onSelectPreset(preset.id)}
                      aria-pressed={isActive}
                      className={`rounded-xl overflow-hidden border-2 transition-all bg-[#181B21] text-left group ${
                        isActive
                          ? 'border-[#FF4D33] shadow-[0_0_16px_rgba(255,77,51,0.35)]'
                          : 'border-[#262A34] hover:border-[#4B5563]'
                      }`}
                    >
                      <div className="h-[68px] w-full overflow-hidden bg-[#242834]">
                        {thumbDataUrl && (
                          <img
                            src={thumbDataUrl}
                            alt={`${preset.name} filter preview`}
                            style={{ filter: preset.cssPreviewFilter }}
                            className="w-full h-full object-cover"
                          />
                        )}
                      </div>
                      <div className="px-2.5 py-1.5 flex items-center justify-between">
                        <span
                          className={`text-xs font-medium truncate ${
                            isActive ? 'text-[#FF4D33]' : 'text-white'
                          }`}
                        >
                          {preset.name}
                        </span>
                        {isActive && (
                          <span className="w-1.5 h-1.5 rounded-full bg-[#FF4D33] shrink-0" />
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* ADJUST SUB-TAB (Quick Preset Strip + 7 Precision Sliders) */}
        {activeSubTab === 'adjust' && (
          <div>
            {renderFilterPresetsRow()}

            <div className="text-xs font-semibold text-[#E2E8F0] mb-2">Adjustments</div>
            <div className="space-y-2.5">
              {ADJUSTMENT_SLIDERS.map((slider) => {
                const Icon = slider.icon;
                const val = project.adjustments[slider.key];
                return (
                  <div
                    key={slider.key}
                    className="grid grid-cols-[118px_1fr_44px] items-center gap-2.5"
                  >
                    <label
                      htmlFor={`adj-${slider.key}`}
                      className="flex items-center gap-2 text-xs font-medium text-[#CBD5E1] whitespace-nowrap"
                    >
                      <Icon className="w-3.5 h-3.5 text-[#8E95A5] shrink-0" />
                      <span>{slider.label}</span>
                    </label>
                    <input
                      id={`adj-${slider.key}`}
                      type="range"
                      min={slider.min}
                      max={slider.max}
                      value={val}
                      onChange={(e) =>
                        onUpdateAdjustments({
                          ...project.adjustments,
                          [slider.key]: Number(e.target.value),
                        })
                      }
                      className="w-full studio-slider"
                      style={{
                        background: renderSliderTrackBg(val, slider.min, slider.max),
                        borderRadius: 9999,
                        height: 4,
                      }}
                    />
                    <span
                      data-testid={`adj-value-${slider.key}`}
                      className="text-right font-mono tabular-nums text-xs text-[#CBD5E1]"
                    >
                      {formatSigned(val)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* EFFECTS SUB-TAB */}
        {activeSubTab === 'effects' && (
          <div className="space-y-3.5">
            <div className="text-xs font-semibold text-[#E2E8F0]">Real-Time Canvas VFX</div>
            {(
              [
                { key: 'blur', label: 'Gaussian Blur' },
                { key: 'glow', label: 'Bloom / Glow' },
                { key: 'glitch', label: 'RGB Glitch' },
                { key: 'vignette', label: 'Vignette' },
                { key: 'grain', label: 'Film Grain' },
              ] as const
            ).map((item) => {
              const val = project.effects[item.key];
              return (
                <div
                  key={item.key}
                  className="grid grid-cols-[118px_1fr_44px] items-center gap-2.5"
                >
                  <label
                    htmlFor={`vfx-${item.key}`}
                    className="text-xs font-medium text-[#CBD5E1] whitespace-nowrap"
                  >
                    {item.label}
                  </label>
                  <input
                    id={`vfx-${item.key}`}
                    type="range"
                    min={0}
                    max={100}
                    value={val}
                    onChange={(e) =>
                      onUpdateEffects({
                        ...project.effects,
                        [item.key]: Number(e.target.value),
                      })
                    }
                    className="w-full studio-slider"
                    style={{
                      background: renderSliderTrackBg(val, 0, 100),
                      borderRadius: 9999,
                      height: 4,
                    }}
                  />
                  <span className="text-right font-mono tabular-nums text-xs text-[#CBD5E1]">
                    {val}%
                  </span>
                </div>
              );
            })}
          </div>
        )}

        {/* TRANSITIONS SUB-TAB (Both In & Out Transitions) */}
        {activeSubTab === 'transitions' && targetClip && (
          <div className="space-y-4">
            <div>
              <div className="text-xs font-semibold text-[#E2E8F0] mb-2">
                Transition In ({targetClip.name})
              </div>
              <div className="grid grid-cols-3 gap-2">
                {TRANSITIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      onUpdateClipTransition(
                        targetClip.id,
                        t.id,
                        targetClip.transitionOut,
                        targetClip.transitionDuration
                      )
                    }
                    className={`px-2.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                      targetClip.transitionIn === t.id
                        ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                        : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4554]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-[#E2E8F0] mb-2">Transition Out</div>
              <div className="grid grid-cols-3 gap-2">
                {TRANSITIONS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() =>
                      onUpdateClipTransition(
                        targetClip.id,
                        targetClip.transitionIn,
                        t.id,
                        targetClip.transitionDuration
                      )
                    }
                    className={`px-2.5 py-2 rounded-xl text-xs font-medium border transition-colors ${
                      targetClip.transitionOut === t.id
                        ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                        : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4554]'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-[120px_1fr_48px] items-center gap-2.5">
              <label htmlFor="trans-dur" className="text-xs font-medium text-[#CBD5E1]">
                Duration
              </label>
              <input
                id="trans-dur"
                type="range"
                min={0.1}
                max={2.0}
                step={0.1}
                value={targetClip.transitionDuration}
                onChange={(e) =>
                  onUpdateClipTransition(
                    targetClip.id,
                    targetClip.transitionIn,
                    targetClip.transitionOut,
                    parseFloat(e.target.value)
                  )
                }
                className="w-full studio-slider"
                style={{
                  background: renderSliderTrackBg(targetClip.transitionDuration, 0.1, 2.0),
                  borderRadius: 9999,
                  height: 4,
                }}
              />
              <span className="text-right font-mono tabular-nums text-xs text-[#CBD5E1]">
                {targetClip.transitionDuration.toFixed(1)}s
              </span>
            </div>
          </div>
        )}

        {/* SPEED CURVE SUB-TAB (Interactive Draggable SVG Ramp Graph) */}
        {activeSubTab === 'speed-curve' && targetClip && (
          <div className="space-y-4">
            <div className="grid grid-cols-[110px_1fr_48px] items-center gap-2.5">
              <label htmlFor="speed-mult" className="text-xs font-medium text-[#CBD5E1]">
                Base Speed
              </label>
              <input
                id="speed-mult"
                type="range"
                min={0.25}
                max={4.0}
                step={0.05}
                value={targetClip.speed}
                onChange={(e) =>
                  onUpdateClipSpeedCurve(
                    targetClip.id,
                    parseFloat(e.target.value),
                    targetClip.speedCurvePreset,
                    targetClip.speedCurve
                  )
                }
                className="w-full studio-slider"
                style={{
                  background: renderSliderTrackBg(targetClip.speed, 0.25, 4.0),
                  borderRadius: 9999,
                  height: 4,
                }}
              />
              <span className="text-right font-mono tabular-nums text-xs text-white font-semibold">
                {targetClip.speed.toFixed(2)}x
              </span>
            </div>

            <div>
              <div className="text-xs font-semibold text-[#E2E8F0] mb-2">Speed Ramp Presets</div>
              <div className="flex flex-wrap gap-2">
                {Object.keys(SPEED_CURVE_PRESETS).map((presetName) => {
                  const active = targetClip.speedCurvePreset === presetName;
                  return (
                    <button
                      key={presetName}
                      type="button"
                      onClick={() =>
                        onUpdateClipSpeedCurve(targetClip.id, targetClip.speed, presetName)
                      }
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium border transition-colors ${
                        active
                          ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                          : 'bg-[#181B21] border-[#262A34] text-[#CBD5E1] hover:border-[#3E4554]'
                      }`}
                    >
                      {presetName}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Interactive Draggable Speed Curve Graph */}
            <div className="bg-[#181B21] border border-[#262A34] rounded-xl p-3">
              <div className="flex items-center justify-between text-[10px] text-[#8E95A5] mb-1.5">
                <span>Drag nodes up/down to sculpt ramp</span>
                <span className="font-mono text-[#FF4D33]">{targetClip.speedCurvePreset}</span>
              </div>
              <svg
                ref={curveSvgRef}
                viewBox="0 0 300 76"
                className="w-full h-20 overflow-visible touch-none"
              >
                <line x1="0" y1="54" x2="300" y2="54" stroke="#262A34" strokeDasharray="4 4" />
                <polyline
                  fill="none"
                  stroke="#FF4D33"
                  strokeWidth="2.5"
                  points={(targetClip.speedCurve || SPEED_CURVE_PRESETS.Linear)
                    .map((pt) => `${pt.t * 300},${70 - (pt.speed / 3.2) * 62}`)
                    .join(' ')}
                />
                {(targetClip.speedCurve || SPEED_CURVE_PRESETS.Linear).map((pt, i) => (
                  <g key={i}>
                    <circle
                      cx={pt.t * 300}
                      cy={70 - (pt.speed / 3.2) * 62}
                      r="6"
                      fill="#FFFFFF"
                      stroke="#FF4D33"
                      strokeWidth="2.5"
                      className="cursor-ns-resize touch-none"
                      onPointerDown={(e) => startSpeedNodeDrag(e, i)}
                    />
                  </g>
                ))}
              </svg>
            </div>
          </div>
        )}

        {/* CHROMA KEY SUB-TAB */}
        {activeSubTab === 'chroma-key' && (
          <div className="space-y-4">
            <div className="flex items-center justify-between bg-[#181B21] border border-[#262A34] rounded-xl px-3.5 py-2.5">
              <div>
                <div className="text-xs font-semibold text-white">Enable Chroma Key</div>
                <div className="text-[11px] text-[#8E95A5]">
                  Remove green/blue screen backgrounds on overlay layers
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={project.chromaKey.enabled}
                aria-label="Toggle Chroma Key"
                onClick={() =>
                  onUpdateChromaKey({
                    ...project.chromaKey,
                    enabled: !project.chromaKey.enabled,
                  })
                }
                className={`w-11 h-6 rounded-full transition-colors relative ${
                  project.chromaKey.enabled ? 'bg-[#FF4D33]' : 'bg-[#2E3442]'
                }`}
              >
                <span
                  className={`absolute top-0.5 w-5 h-5 rounded-full bg-white transition-transform ${
                    project.chromaKey.enabled ? 'left-[22px]' : 'left-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#CBD5E1]">Key Color</span>
              <div className="flex items-center gap-2">
                {['#00D26A', '#0066FF', '#FF00FF'].map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    aria-label={`Select chroma color ${hex}`}
                    onClick={() => onUpdateChromaKey({ ...project.chromaKey, keyColor: hex })}
                    className={`w-6 h-6 rounded-full border-2 ${
                      project.chromaKey.keyColor.toLowerCase() === hex.toLowerCase()
                        ? 'border-white scale-110'
                        : 'border-[#262A34]'
                    }`}
                    style={{ backgroundColor: hex }}
                  />
                ))}
                <input
                  type="color"
                  aria-label="Custom chroma key color"
                  value={project.chromaKey.keyColor}
                  onChange={(e) =>
                    onUpdateChromaKey({ ...project.chromaKey, keyColor: e.target.value })
                  }
                  className="w-7 h-7 rounded bg-transparent border border-[#262A34] cursor-pointer"
                />
              </div>
            </div>

            <div className="grid grid-cols-[110px_1fr_44px] items-center gap-2.5">
              <label htmlFor="ck-sim" className="text-xs font-medium text-[#CBD5E1]">
                Similarity
              </label>
              <input
                id="ck-sim"
                type="range"
                min={5}
                max={100}
                value={project.chromaKey.similarity}
                onChange={(e) =>
                  onUpdateChromaKey({
                    ...project.chromaKey,
                    similarity: Number(e.target.value),
                  })
                }
                className="w-full studio-slider"
                style={{
                  background: renderSliderTrackBg(project.chromaKey.similarity, 5, 100),
                  borderRadius: 9999,
                  height: 4,
                }}
              />
              <span className="text-right font-mono tabular-nums text-xs text-[#CBD5E1]">
                {project.chromaKey.similarity}%
              </span>
            </div>

            <div className="grid grid-cols-[110px_1fr_44px] items-center gap-2.5">
              <label htmlFor="ck-smooth" className="text-xs font-medium text-[#CBD5E1]">
                Smoothness
              </label>
              <input
                id="ck-smooth"
                type="range"
                min={0}
                max={100}
                value={project.chromaKey.smoothness}
                onChange={(e) =>
                  onUpdateChromaKey({
                    ...project.chromaKey,
                    smoothness: Number(e.target.value),
                  })
                }
                className="w-full studio-slider"
                style={{
                  background: renderSliderTrackBg(project.chromaKey.smoothness, 0, 100),
                  borderRadius: 9999,
                  height: 4,
                }}
              />
              <span className="text-right font-mono tabular-nums text-xs text-[#CBD5E1]">
                {project.chromaKey.smoothness}%
              </span>
            </div>
          </div>
        )}
      </div>

      {/* Bottom Reset & Apply Action Row */}
      <div className="shrink-0 px-3.5 sm:px-5 py-2.5 border-t border-[#222631] bg-[#0F1115] grid grid-cols-2 gap-3">
        <button
          type="button"
          onClick={onReset}
          className="h-11 rounded-xl bg-[#181B21] hover:bg-[#222631] border border-[#2D323E] text-sm font-semibold text-white transition-colors"
        >
          Reset
        </button>
        <button
          type="button"
          onClick={onApply}
          className="h-11 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-sm font-semibold text-white shadow-[0_0_18px_rgba(255,77,51,0.35)] transition-all active:scale-[0.99]"
        >
          Apply
        </button>
      </div>
    </section>
  );
};
