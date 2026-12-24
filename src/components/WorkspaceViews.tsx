import React from 'react';
import {
  Eye,
  EyeOff,
  Lock,
  Unlock,
  Layers,
  Upload,
  ArrowUp,
  ArrowDown,
  Scissors,
  Type,
  Camera,
  Palette,
  Smartphone,
  Monitor,
  Square,
  Film,
  Sparkles,
} from 'lucide-react';
import type {
  AspectRatioOption,
  BlendMode,
  MaskShape,
  Scene3DState,
  StudioProject,
  TimelineClip,
  WorkspaceTab,
} from '../types/studio';
import type { StoredModel } from '../engine/modelFiles';
import type { Scene3DSpec } from '../engine/scene3dRenderer';
import { ThreeSceneStage } from './ThreeSceneStage';

export type AIDirectorAction =
  | 'beat-cut'
  | 'auto-captions'
  | 'camera-pan'
  | 'auto-grade'
  | 'reframe';

interface WorkspaceViewsProps {
  activeTab: WorkspaceTab;
  project: StudioProject;
  selectedClipId: string | null;
  onSelectClip: (clipId: string) => void;
  onToggleTrackVisibility: (trackId: string) => void;
  onToggleTrackLock: (trackId: string) => void;
  onReorderTrack: (trackId: string, direction: 'up' | 'down') => void;
  onUpdateClip: (clipId: string, updater: (c: TimelineClip) => TimelineClip, commit?: boolean) => void;
  onUpdateScene3D: (next: Scene3DState) => void;
  onCapture3DToTimeline: (dataUrl: string, name: string, targetTrack: 'video' | 'overlay') => void;
  onUpload3DModelFile: (files: File[]) => Promise<StoredModel>;
  onAdd3DClip: (spec: Scene3DSpec, name: string, targetTrack: 'video' | 'overlay') => void;
  onRunAIDirectorAction: (action: AIDirectorAction, aspect?: AspectRatioOption) => void;
  onImportMediaClick: () => void;
}

export const WorkspaceViews: React.FC<WorkspaceViewsProps> = ({
  activeTab,
  project,
  selectedClipId,
  onSelectClip,
  onToggleTrackVisibility,
  onToggleTrackLock,
  onReorderTrack,
  onUpdateClip,
  onUpdateScene3D,
  onCapture3DToTimeline,
  onUpload3DModelFile,
  onAdd3DClip,
  onRunAIDirectorAction,
  onImportMediaClick,
}) => {
  // Real Interactive Three.js 3D Scene Stage
  if (activeTab === 'scene') {
    return (
      <ThreeSceneStage
        mode="scene"
        scene3D={project.scene3D}
        onUpdateScene3D={onUpdateScene3D}
        onCaptureToTimeline={onCapture3DToTimeline}
        onUpload3DModelFile={onUpload3DModelFile}
        onAdd3DClip={onAdd3DClip}
      />
    );
  }

  // Real Interactive Three.js 3D Asset Library & Spawner
  if (activeTab === '3d-assets') {
    return (
      <ThreeSceneStage
        mode="assets"
        scene3D={project.scene3D}
        onUpdateScene3D={onUpdateScene3D}
        onCaptureToTimeline={onCapture3DToTimeline}
        onUpload3DModelFile={onUpload3DModelFile}
        onAdd3DClip={onAdd3DClip}
      />
    );
  }

  // Real Composite Layer Stack (with reorder, mask, blend mode, opacity, PIP scale)
  if (activeTab === 'composite') {
    const visualTracks = project.tracks.filter(
      (t) => t.type === 'video' || t.type === 'overlay' || t.type === 'text'
    );
    return (
      <div className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3.5 sm:p-5 bg-[#0F1115]">
        <div className="flex items-center justify-between mb-3 gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white">Composite Layer Stack</h3>
            <p className="text-xs text-[#8E95A5]">
              Reorder layers, adjust blend modes, masks, PIP scale, and opacity live
            </p>
          </div>
          <button
            type="button"
            onClick={onImportMediaClick}
            className="px-3 py-1.5 rounded-lg bg-[#181B21] hover:bg-[#232834] border border-[#262A34] text-xs font-medium text-white flex items-center gap-1.5 shrink-0"
          >
            <Upload className="w-3.5 h-3.5 text-[#FF4D33]" />
            <span>Add Layer</span>
          </button>
        </div>

        <div className="space-y-2">
          {visualTracks.map((track, idx) => {
            const clip = track.clips[0];
            return (
              <div
                key={track.id}
                className={`p-3 rounded-xl bg-[#181B21] border transition-colors ${
                  clip && clip.id === selectedClipId
                    ? 'border-[#FF4D33]'
                    : 'border-[#262A34]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => clip && onSelectClip(clip.id)}
                    className="flex items-center gap-2 text-left min-w-0"
                  >
                    <Layers className="w-4 h-4 text-[#FF4D33] shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {track.label}
                      </div>
                      <div className="text-[11px] text-[#8E95A5] truncate">
                        {clip ? clip.name : 'No clips on track'}
                      </div>
                    </div>
                  </button>

                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => onReorderTrack(track.id, 'up')}
                      aria-label={`Move ${track.label} up`}
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#232834] disabled:opacity-30"
                    >
                      <ArrowUp className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      disabled={idx === visualTracks.length - 1}
                      onClick={() => onReorderTrack(track.id, 'down')}
                      aria-label={`Move ${track.label} down`}
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#232834] disabled:opacity-30"
                    >
                      <ArrowDown className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTrackLock(track.id)}
                      aria-label={`Lock ${track.label}`}
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#232834]"
                    >
                      {track.locked ? (
                        <Lock className="w-3.5 h-3.5 text-[#FF4D33]" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility(track.id)}
                      aria-label={`Toggle visibility ${track.label}`}
                      className="p-1.5 rounded-lg text-[#94A3B8] hover:text-white hover:bg-[#232834]"
                    >
                      {track.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5 text-[#475569]" />
                      )}
                    </button>
                  </div>
                </div>

                {clip && (
                  <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-[#232732]">
                    <div className="flex items-center gap-2 flex-1 min-w-[130px]">
                      <span className="text-[11px] text-[#8E95A5]">Opacity</span>
                      <input
                        type="range"
                        aria-label={`${track.label} opacity`}
                        min={0}
                        max={1}
                        step={0.05}
                        value={clip.opacity}
                        onChange={(e) =>
                          onUpdateClip(clip.id, (c) => ({
                            ...c,
                            opacity: parseFloat(e.target.value),
                          }))
                        }
                        className="flex-1 studio-slider"
                      />
                      <span className="font-mono tabular-nums text-[11px] text-white w-8 text-right">
                        {Math.round(clip.opacity * 100)}%
                      </span>
                    </div>

                    <select
                      aria-label={`${track.label} blend mode`}
                      value={clip.blendMode}
                      onChange={(e) =>
                        onUpdateClip(
                          clip.id,
                          (c) => ({
                            ...c,
                            blendMode: e.target.value as BlendMode,
                          }),
                          true
                        )
                      }
                      className="bg-[#12151B] border border-[#262A34] rounded-lg px-2 py-1 text-xs text-white"
                    >
                      <option value="source-over">Normal</option>
                      <option value="screen">Screen</option>
                      <option value="multiply">Multiply</option>
                      <option value="overlay">Overlay</option>
                      <option value="lighten">Lighten</option>
                    </select>

                    {clip.kind !== 'text' && (
                      <select
                        aria-label={`${track.label} mask shape`}
                        value={clip.maskShape || 'none'}
                        onChange={(e) =>
                          onUpdateClip(
                            clip.id,
                            (c) => ({
                              ...c,
                              maskShape: e.target.value as MaskShape,
                            }),
                            true
                          )
                        }
                        className="bg-[#12151B] border border-[#262A34] rounded-lg px-2 py-1 text-xs text-white"
                      >
                        <option value="none">No Mask</option>
                        <option value="rounded">Rounded</option>
                        <option value="circle">Circle</option>
                        <option value="cinema">Cinema 2.39</option>
                      </select>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </div>
    );
  }

  // Real Working AI Director Auto-Edit Suite (deterministic instant timeline actions, undoable)
  return (
    <div
      data-testid="ai-director-panel"
      className="flex-1 min-h-0 overflow-y-auto studio-scroll p-3.5 sm:p-5 bg-[#0F1115]"
    >
      <div className="max-w-4xl mx-auto space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-white flex items-center gap-1.5">
              <Sparkles className="w-4 h-4 text-[#FF4D33]" />
              <span>Auto-Edit Director Suite</span>
            </h3>
            <p className="text-xs text-[#8E95A5]">
              One-tap Premiere &amp; CapCut automation directly on your timeline (fully undoable)
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => onRunAIDirectorAction('beat-cut')}
            className="p-3.5 rounded-2xl bg-[#181B21] hover:bg-[#1E222B] border border-[#262A34] hover:border-[#FF4D33] text-left transition-all flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-[#FF4D33]/15 text-[#FF4D33] flex items-center justify-center shrink-0">
              <Scissors className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Auto Beat-Cut</div>
              <div className="text-[11px] text-[#8E95A5] mt-0.5">
                Slices main video track on rhythmic 3.0s beats with dynamic flash &amp; dissolve cuts
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onRunAIDirectorAction('auto-captions')}
            className="p-3.5 rounded-2xl bg-[#181B21] hover:bg-[#1E222B] border border-[#262A34] hover:border-[#FF4D33] text-left transition-all flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-[#FF4D33]/15 text-[#FF4D33] flex items-center justify-center shrink-0">
              <Type className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Auto Generate Captions</div>
              <div className="text-[11px] text-[#8E95A5] mt-0.5">
                Populates timed cinematic subtitle clips across the Text track with slide animations
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onRunAIDirectorAction('camera-pan')}
            className="p-3.5 rounded-2xl bg-[#181B21] hover:bg-[#1E222B] border border-[#262A34] hover:border-[#FF4D33] text-left transition-all flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-[#FF4D33]/15 text-[#FF4D33] flex items-center justify-center shrink-0">
              <Camera className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Dynamic Camera Pan &amp; Zoom</div>
              <div className="text-[11px] text-[#8E95A5] mt-0.5">
                Generates smooth bezier camera motion curves and subtle Ken Burns zoom keyframes
              </div>
            </div>
          </button>

          <button
            type="button"
            onClick={() => onRunAIDirectorAction('auto-grade')}
            className="p-3.5 rounded-2xl bg-[#181B21] hover:bg-[#1E222B] border border-[#262A34] hover:border-[#FF4D33] text-left transition-all flex items-start gap-3"
          >
            <div className="w-9 h-9 rounded-xl bg-[#FF4D33]/15 text-[#FF4D33] flex items-center justify-center shrink-0">
              <Palette className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-semibold text-white">Auto Cinematic Color Grade</div>
              <div className="text-[11px] text-[#8E95A5] mt-0.5">
                Applies Golden Dusk cinema LUT, balanced contrast, subtle bloom glow, and vignette
              </div>
            </div>
          </button>
        </div>

        {/* Smart Aspect Ratio Reframe Card */}
        <div className="p-3.5 rounded-2xl bg-[#181B21] border border-[#262A34]">
          <div className="text-xs font-semibold text-white mb-2">
            Smart Aspect Reframe (Reels / Shorts / YouTube / Cinema)
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            {(
              [
                { id: '9:16', label: '9:16 Reels/Shorts', icon: Smartphone },
                { id: '16:9', label: '16:9 YouTube', icon: Monitor },
                { id: '1:1', label: '1:1 Square', icon: Square },
                { id: '2.39:1', label: '2.39:1 Cinema', icon: Film },
              ] as const
            ).map((opt) => {
              const Icon = opt.icon;
              const active = project.exportSettings.aspectRatio === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => onRunAIDirectorAction('reframe', opt.id)}
                  className={`px-3 py-2 rounded-xl text-xs font-semibold border flex items-center justify-center gap-1.5 transition-colors ${
                    active
                      ? 'bg-[#FF4D33] border-[#FF4D33] text-white'
                      : 'bg-[#12151B] border-[#262A34] text-[#CBD5E1] hover:border-[#464E62]'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
