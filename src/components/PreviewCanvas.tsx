import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SkipBack,
  Play,
  Pause,
  SkipForward,
  Repeat,
  Volume2,
  VolumeX,
  StepForward,
  Move,
  RotateCw,
  Maximize2,
  X,
  Copy,
} from 'lucide-react';
import type { MediaAsset, StudioProject, TimelineClip } from '../types/studio';
import { getAspectRatioNumber, getCanvasDimensions } from '../engine/exportEstimator';
import {
  clampAndSnapTextPosition,
  formatShortTime,
  formatTimecode,
} from '../engine/timelineEngine';
import {
  MediaElementCache,
  renderCompositeFrame,
} from '../engine/canvasCompositor';
import { buildCanvasFilterString } from '../engine/colorGrading';

interface PreviewCanvasProps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  mediaCache: MediaElementCache;
  currentTime: number;
  isPlaying: boolean;
  isLooping: boolean;
  isMuted: boolean;
  masterVolume: number;
  audioLevel: number; // 0..1
  compact?: boolean;
  selectedClipId?: string | null;
  onSelectClip?: (clipId: string) => void;
  onOpenTextTool?: () => void;
  onUpdateClip?: (
    clipId: string,
    updater: (clip: TimelineClip) => TimelineClip,
    commit?: boolean
  ) => void;
  onDeleteClip?: (clipId: string) => void;
  onDuplicateClip?: (clipId: string) => void;
  onTogglePlay: () => void;
  onSkipToStart: () => void;
  onNextFrame: () => void;
  onStepForward: () => void;
  onToggleLoop: () => void;
  onToggleMute: () => void;
  onVolumeChange: (vol: number) => void;
  onSeek: (time: number) => void;
}

const ZOOM_PRESETS = [
  { label: 'Fit 54%', scale: 1 },
  { label: 'Fit 75%', scale: 1.15 },
  { label: '100%', scale: 1.35 },
  { label: 'Fit 42%', scale: 0.92 },
];

type DragMode = 'move' | 'resize' | 'rotate';

interface ActiveTextDrag {
  clipId: string;
  mode: DragMode;
  startPointerX: number;
  startPointerY: number;
  startX: number;
  startY: number;
  startFontSize: number;
  startRotation: number;
  centerClientX: number;
  centerClientY: number;
  startAngleRad: number;
  startDistPx: number;
}

export const PreviewCanvas: React.FC<PreviewCanvasProps> = ({
  project,
  assets,
  mediaCache,
  currentTime,
  isPlaying,
  isLooping,
  isMuted,
  masterVolume,
  audioLevel,
  compact = false,
  selectedClipId = null,
  onSelectClip,
  onOpenTextTool,
  onUpdateClip,
  onDeleteClip,
  onDuplicateClip,
  onTogglePlay,
  onSkipToStart,
  onNextFrame,
  onStepForward,
  onToggleLoop,
  onToggleMute,
  onVolumeChange,
  onSeek,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const stageBoxRef = useRef<HTMLDivElement | null>(null);
  const scrubRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<ActiveTextDrag | null>(null);

  const [zoomIdx, setZoomIdx] = useState(0);
  const [showVolPopover, setShowVolPopover] = useState(false);
  const [snapGuides, setSnapGuides] = useState<{ x: boolean; y: boolean }>({ x: false, y: false });
  const [dragHud, setDragHud] = useState<string | null>(null);
  const [viewportSize, setViewportSize] = useState<{ w: number; h: number }>({ w: 640, h: 360 });

  const aspectNum = getAspectRatioNumber(project.exportSettings.aspectRatio);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientWidth > 0 && el.clientHeight > 0) {
        setViewportSize({ w: el.clientWidth, h: el.clientHeight });
      }
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fittedStage = useMemo(() => {
    const { w, h } = viewportSize;
    if (w / Math.max(1, h) > aspectNum) {
      return { width: Math.round(h * aspectNum), height: h };
    }
    return { width: w, height: Math.round(w / Math.max(0.1, aspectNum)) };
  }, [viewportSize, aspectNum]);
  const canvasDims = getCanvasDimensions(
    project.exportSettings.resolution,
    project.exportSettings.aspectRatio,
    0.45 // crisp preview buffer scaled smoothly
  );

  const previewCssFilter = buildCanvasFilterString(
    project.adjustments,
    project.effects,
    project.preferences.smartHdr,
    project.filterIntensity ?? 100
  );

  // Visible text clips at current playhead for direct CapCut/Premiere on-canvas manipulation
  const visibleTextClips = useMemo(() => {
    const list: TimelineClip[] = [];
    for (const track of project.tracks) {
      if (track.type !== 'text' || !track.visible) continue;
      for (const clip of track.clips) {
        if (
          currentTime >= clip.startTime &&
          currentTime <= clip.startTime + clip.duration &&
          clip.textStyle &&
          clip.textStyle.content.trim().length > 0
        ) {
          list.push(clip);
        }
      }
    }
    return list;
  }, [project.tracks, currentTime]);

  // a ready-made scene has loaded its map data or pictures: draw again
  const [sceneTick, setSceneTick] = useState(0);
  useEffect(() => {
    const f = () => setSceneTick((n) => n + 1);
    window.addEventListener('venoxal:scene-ready', f);
    return () => window.removeEventListener('venoxal:scene-ready', f);
  }, []);

  // Render composite frame whenever project, time, or settings change
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    if (canvas.width !== canvasDims.width || canvas.height !== canvasDims.height) {
      canvas.width = canvasDims.width;
      canvas.height = canvasDims.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    renderCompositeFrame(ctx, project, assets, mediaCache, currentTime, undefined, false);
  }, [project, assets, mediaCache, currentTime, canvasDims.width, canvasDims.height, sceneTick]);

  const progressPct =
    project.duration > 0 ? Math.min(100, Math.max(0, (currentTime / project.duration) * 100)) : 0;

  const handleScrubPointer = (clientX: number) => {
    const bar = scrubRef.current;
    if (!bar) return;
    const rect = bar.getBoundingClientRect();
    const ratio = Math.max(0, Math.min(1, (clientX - rect.left) / Math.max(1, rect.width)));
    onSeek(ratio * project.duration);
  };

  const handleScrubDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    handleScrubPointer(e.clientX);
  };

  const handleScrubMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.pressure === 0) return;
    handleScrubPointer(e.clientX);
  };

  // Direct on-canvas text drag / resize / rotate handlers
  const startTextDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    mode: DragMode
  ) => {
    if (!clip.textStyle || !onUpdateClip) return;
    e.stopPropagation();
    e.preventDefault();
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);

    onSelectClip?.(clip.id);
    if (mode === 'move') {
      onOpenTextTool?.();
    }

    const stageRect = stageBoxRef.current?.getBoundingClientRect();
    const centerClientX = stageRect
      ? stageRect.left + (clip.textStyle.x / 100) * stageRect.width
      : e.clientX;
    const centerClientY = stageRect
      ? stageRect.top + (clip.textStyle.y / 100) * stageRect.height
      : e.clientY;

    const dx = e.clientX - centerClientX;
    const dy = e.clientY - centerClientY;

    dragRef.current = {
      clipId: clip.id,
      mode,
      startPointerX: e.clientX,
      startPointerY: e.clientY,
      startX: clip.textStyle.x,
      startY: clip.textStyle.y,
      startFontSize: clip.textStyle.fontSize,
      startRotation: clip.textStyle.rotation || 0,
      centerClientX,
      centerClientY,
      startAngleRad: Math.atan2(dy, dx),
      startDistPx: Math.max(16, Math.hypot(dx, dy)),
    };
  };

  const moveTextDrag = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    const stageRect = stageBoxRef.current?.getBoundingClientRect();
    if (!drag || !stageRect || !onUpdateClip) return;
    e.stopPropagation();

    if (drag.mode === 'move') {
      const dxPct = ((e.clientX - drag.startPointerX) / Math.max(1, stageRect.width)) * 100;
      const dyPct = ((e.clientY - drag.startPointerY) / Math.max(1, stageRect.height)) * 100;
      const snapped = clampAndSnapTextPosition(drag.startX + dxPct, drag.startY + dyPct, 2.2);
      setSnapGuides({ x: snapped.snappedX, y: snapped.snappedY });
      setDragHud(`X ${Math.round(snapped.x)}% · Y ${Math.round(snapped.y)}%`);
      onUpdateClip(
        drag.clipId,
        (c) => ({
          ...c,
          textStyle: c.textStyle ? { ...c.textStyle, x: snapped.x, y: snapped.y } : undefined,
        }),
        false
      );
    } else if (drag.mode === 'resize') {
      const curDist = Math.max(
        10,
        Math.hypot(e.clientX - drag.centerClientX, e.clientY - drag.centerClientY)
      );
      const ratio = curDist / drag.startDistPx;
      const nextSize = Math.round(Math.max(16, Math.min(120, drag.startFontSize * ratio)));
      setDragHud(`Size ${nextSize}px`);
      onUpdateClip(
        drag.clipId,
        (c) => ({
          ...c,
          textStyle: c.textStyle ? { ...c.textStyle, fontSize: nextSize } : undefined,
        }),
        false
      );
    } else if (drag.mode === 'rotate') {
      const curAngle = Math.atan2(
        e.clientY - drag.centerClientY,
        e.clientX - drag.centerClientX
      );
      let deg = drag.startRotation + ((curAngle - drag.startAngleRad) * 180) / Math.PI;
      while (deg > 180) deg -= 360;
      while (deg < -180) deg += 360;
      // Magnetic snap to 0, ±45, ±90
      for (const snapAngle of [0, 45, -45, 90, -90]) {
        if (Math.abs(deg - snapAngle) < 4) {
          deg = snapAngle;
          break;
        }
      }
      const rounded = Math.round(deg);
      setDragHud(`Rotate ${rounded}°`);
      onUpdateClip(
        drag.clipId,
        (c) => ({
          ...c,
          textStyle: c.textStyle ? { ...c.textStyle, rotation: rounded } : undefined,
        }),
        false
      );
    }
  };

  const endTextDrag = (e: React.PointerEvent) => {
    const drag = dragRef.current;
    if (!drag) return;
    e.stopPropagation();
    dragRef.current = null;
    setSnapGuides({ x: false, y: false });
    setDragHud(null);
    // Commit final state to undo/redo history
    if (onUpdateClip) {
      onUpdateClip(drag.clipId, (c) => ({ ...c }), true);
    }
  };

  const activeZoom = ZOOM_PRESETS[zoomIdx];
  const meterBars = 10;
  const activeBars = isMuted ? 0 : Math.round(audioLevel * meterBars);
  const hasSelectedVisibleText = visibleTextClips.some((c) => c.id === selectedClipId);

  return (
    <section
      aria-label="Video Preview Stage"
      className="px-3 sm:px-4 pt-2.5 pb-2 flex flex-col shrink-0"
    >
      <div className="bg-[#181B21] border border-[#262A34] rounded-2xl overflow-hidden shadow-lg">
        {/* Live Canvas Viewport */}
        <div
          ref={viewportRef}
          className={`relative w-full bg-[#090B0E] flex items-center justify-center overflow-hidden ${
            compact ? 'h-[195px] sm:h-[245px] lg:h-[320px]' : 'h-[215px] sm:h-[285px] lg:h-[365px]'
          }`}
        >
          <div
            ref={stageBoxRef}
            className="relative flex items-center justify-center transition-transform duration-150 shrink-0"
            style={{
              width: `${fittedStage.width}px`,
              height: `${fittedStage.height}px`,
              transform: `scale(${activeZoom.scale})`,
            }}
          >
            <canvas
              ref={canvasRef}
              data-testid="studio-preview-canvas"
              data-aspect={project.exportSettings.aspectRatio}
              data-grid={project.preferences.showGridLines ? 'on' : 'off'}
              data-playing={isPlaying ? 'true' : 'false'}
              style={{ filter: previewCssFilter }}
              className="w-full h-full object-contain block"
            />

            {/* CapCut / Premiere Direct On-Canvas Interactive Text Layer */}
            {visibleTextClips.length > 0 && (
              <div className="absolute inset-0 z-10 overflow-hidden pointer-events-none">
                {/* Magnetic Center Snap Guidelines */}
                {snapGuides.x && (
                  <div className="absolute top-0 bottom-0 left-1/2 w-[1.5px] -translate-x-1/2 bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
                )}
                {snapGuides.y && (
                  <div className="absolute left-0 right-0 top-1/2 h-[1.5px] -translate-y-1/2 bg-[#38BDF8] shadow-[0_0_8px_rgba(56,189,248,0.9)]" />
                )}

                {visibleTextClips.map((textClip) => {
                  const style = textClip.textStyle!;
                  const isSelected = textClip.id === selectedClipId;
                  const lines = style.content.split('\n');
                  const longestLine = Math.max(4, ...lines.map((l) => l.length));
                  const estWidthPct = Math.min(
                    86,
                    Math.max(18, longestLine * (style.fontSize / 44) * 2.4 + 8)
                  );
                  const estHeightPct = Math.min(
                    62,
                    Math.max(13, lines.length * (style.fontSize / 44) * 11 + 5)
                  );

                  return (
                    <div
                      key={textClip.id}
                      data-testid={`canvas-text-box-${textClip.id}`}
                      data-selected={isSelected ? 'true' : 'false'}
                      data-pos-x={style.x}
                      data-pos-y={style.y}
                      role="button"
                      tabIndex={0}
                      aria-label={`Drag text "${style.content}" to adjust position`}
                      onPointerDown={(e) => startTextDrag(e, textClip, 'move')}
                      onPointerMove={moveTextDrag}
                      onPointerUp={endTextDrag}
                      onPointerCancel={endTextDrag}
                      className={`pointer-events-auto absolute select-none touch-none rounded-lg transition-colors ${
                        isSelected
                          ? 'border-2 border-[#38BDF8] bg-[#38BDF8]/10 shadow-[0_0_0_1px_rgba(0,0,0,0.6)] cursor-grab active:cursor-grabbing'
                          : 'border border-dashed border-white/35 hover:border-[#38BDF8]/80 hover:bg-white/5 cursor-pointer'
                      }`}
                      style={{
                        left: `${style.x}%`,
                        top: `${style.y}%`,
                        width: `${estWidthPct}%`,
                        height: `${estHeightPct}%`,
                        minWidth: '72px',
                        minHeight: '32px',
                        transform: `translate(-50%, -50%) rotate(${style.rotation || 0}deg)`,
                      }}
                    >
                      {/* Live Drag HUD Badge */}
                      {isSelected && dragHud && (
                        <div className="absolute -top-7 left-1/2 -translate-x-1/2 px-2 py-0.5 rounded-md bg-[#0D1117]/95 border border-[#38BDF8]/60 text-[10px] font-mono text-[#38BDF8] whitespace-nowrap shadow-lg pointer-events-none">
                          {dragHud}
                        </div>
                      )}

                      {/* CapCut 4-Corner Handles when Selected */}
                      {isSelected && (
                        <>
                          {/* Top-Left: Duplicate */}
                          {onDuplicateClip && (
                            <button
                              type="button"
                              aria-label="Duplicate text on canvas"
                              title="Duplicate Text"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDuplicateClip(textClip.id);
                              }}
                              className="absolute -top-3 -left-3 w-6 h-6 rounded-full bg-white text-[#0D1117] border border-[#38BDF8] shadow-md flex items-center justify-center hover:scale-110 transition-transform"
                            >
                              <Copy className="w-3 h-3" />
                            </button>
                          )}

                          {/* Top-Right: Delete */}
                          {onDeleteClip && (
                            <button
                              type="button"
                              aria-label="Delete text on canvas"
                              title="Delete Text"
                              onPointerDown={(e) => e.stopPropagation()}
                              onClick={(e) => {
                                e.stopPropagation();
                                onDeleteClip(textClip.id);
                              }}
                              className="absolute -top-3 -right-3 w-6 h-6 rounded-full bg-[#FF4D33] text-white border border-white/80 shadow-md flex items-center justify-center hover:scale-110 transition-transform"
                            >
                              <X className="w-3 h-3 stroke-[2.5]" />
                            </button>
                          )}

                          {/* Bottom-Left: Drag to Rotate */}
                          <div
                            role="slider"
                            aria-label="Drag to rotate text"
                            aria-valuenow={style.rotation || 0}
                            title="Drag to Rotate"
                            onPointerDown={(e) => startTextDrag(e, textClip, 'rotate')}
                            onPointerMove={moveTextDrag}
                            onPointerUp={endTextDrag}
                            onPointerCancel={endTextDrag}
                            className="absolute -bottom-3 -left-3 w-6 h-6 rounded-full bg-white text-[#0D1117] border border-[#38BDF8] shadow-md flex items-center justify-center cursor-alias touch-none hover:scale-110 transition-transform"
                          >
                            <RotateCw className="w-3 h-3" />
                          </div>

                          {/* Bottom-Right: Drag to Resize Font Size */}
                          <div
                            role="slider"
                            aria-label="Drag to resize text"
                            aria-valuenow={style.fontSize}
                            title="Drag to Resize"
                            onPointerDown={(e) => startTextDrag(e, textClip, 'resize')}
                            onPointerMove={moveTextDrag}
                            onPointerUp={endTextDrag}
                            onPointerCancel={endTextDrag}
                            className="absolute -bottom-3 -right-3 w-6 h-6 rounded-full bg-[#38BDF8] text-[#0D1117] border border-white shadow-md flex items-center justify-center cursor-nwse-resize touch-none hover:scale-110 transition-transform"
                          >
                            <Maximize2 className="w-3 h-3" />
                          </div>
                        </>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Top-Left Resolution & FPS Badge */}
          <div className="absolute top-2.5 left-2.5 px-2.5 py-1 rounded-md bg-black/60 backdrop-blur-sm text-[11px] sm:text-xs font-medium text-white/95 font-mono tabular-nums pointer-events-none select-none z-20">
            {project.exportSettings.resolution} | {project.exportSettings.frameRate} fps
          </div>

          {/* Top-Right Clickable Zoom/Fit Badge */}
          <button
            type="button"
            onClick={() => setZoomIdx((i) => (i + 1) % ZOOM_PRESETS.length)}
            aria-label="Cycle preview zoom"
            className="absolute top-2.5 right-2.5 px-2.5 py-1 rounded-md bg-black/60 hover:bg-black/80 backdrop-blur-sm text-[11px] sm:text-xs font-medium text-white/95 font-mono tabular-nums transition-colors z-20"
          >
            {activeZoom.label}
          </button>

          {/* Bottom-Left Timecode Readout Overlay */}
          <div
            data-testid="canvas-timecode"
            className="absolute bottom-2.5 left-2.5 px-2.5 py-1 rounded-md bg-black/65 backdrop-blur-sm text-[11px] sm:text-xs font-mono tabular-nums pointer-events-none select-none z-20"
          >
            <span className="text-white font-medium">
              {formatTimecode(currentTime, project.exportSettings.frameRate)}
            </span>
            <span className="text-[#94A3B8]">
              {' '}
              / {formatTimecode(project.duration, project.exportSettings.frameRate)}
            </span>
          </div>

          {/* Bottom-Right Subtle Interactive Text Hint when Text is Selected */}
          {hasSelectedVisibleText && (
            <div className="hidden sm:flex items-center gap-1.5 absolute bottom-2.5 right-2.5 px-2.5 py-1 rounded-md bg-black/65 backdrop-blur-sm text-[10px] font-medium text-[#38BDF8] pointer-events-none select-none z-20">
              <Move className="w-3 h-3" />
              <span>Drag text to move · Corners to resize / rotate</span>
            </div>
          )}
        </div>

        {/* Red-Orange Scrubber Progress Bar */}
        <div
          ref={scrubRef}
          role="slider"
          aria-label="Timeline playback position"
          aria-valuemin={0}
          aria-valuemax={Number(project.duration.toFixed(2))}
          aria-valuenow={Number(currentTime.toFixed(2))}
          tabIndex={0}
          onPointerDown={handleScrubDown}
          onPointerMove={handleScrubMove}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight') onNextFrame();
            if (e.key === 'ArrowLeft')
              onSeek(Math.max(0, currentTime - 1 / project.exportSettings.frameRate));
          }}
          className="relative h-3.5 bg-[#181B21] flex items-center cursor-pointer touch-none px-0"
        >
          <div className="w-full h-[3px] bg-[#2D323E] relative">
            <div className="h-full bg-[#FF4D33]" style={{ width: `${progressPct}%` }} />
            <div
              className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-[#FF4D33] shadow-[0_0_10px_rgba(255,77,51,0.8)] border border-[#FF9B8C]"
              style={{ left: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Playback Transport Control Bar */}
        <div className="px-3 sm:px-4 py-2 flex items-center justify-between gap-2 bg-[#181B21]">
          {/* Left Transport Controls */}
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={onSkipToStart}
              aria-label="Skip to start"
              title="Skip to Start"
              className="h-9 w-9 rounded-lg flex items-center justify-center text-[#CBD5E1] hover:text-white hover:bg-[#232731] active:scale-95 transition-all"
            >
              <SkipBack className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
              className="h-9 w-9 rounded-lg flex items-center justify-center text-white hover:bg-[#232731] active:scale-95 transition-all"
            >
              {isPlaying ? (
                <Pause className="w-4.5 h-4.5 fill-current" />
              ) : (
                <Play className="w-4.5 h-4.5 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNextFrame}
              aria-label="Next frame"
              title="Next Frame"
              className="h-9 w-9 rounded-lg flex items-center justify-center text-[#CBD5E1] hover:text-white hover:bg-[#232731] active:scale-95 transition-all"
            >
              <SkipForward className="w-4 h-4 fill-current" />
            </button>

            <button
              type="button"
              onClick={onStepForward}
              aria-label="Jump forward 1 second"
              title="Jump +1s"
              className="h-9 w-9 rounded-lg flex items-center justify-center text-[#CBD5E1] hover:text-white hover:bg-[#232731] active:scale-95 transition-all"
            >
              <StepForward className="w-4 h-4" />
            </button>
          </div>

          {/* Center Timecode */}
          <div className="font-mono tabular-nums text-xs sm:text-sm font-medium text-[#E2E8F0] tracking-tight select-none">
            {formatShortTime(currentTime)}
          </div>

          {/* Right Cluster: Loop + Volume + Live Audio Level Meter */}
          <div className="flex items-center gap-1.5 sm:gap-2.5 relative">
            <button
              type="button"
              onClick={onToggleLoop}
              aria-label="Toggle loop playback"
              aria-pressed={isLooping}
              title="Loop Playback"
              className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${
                isLooping
                  ? 'text-[#FF4D33] bg-[#FF4D33]/15'
                  : 'text-[#94A3B8] hover:text-white hover:bg-[#232731]'
              }`}
            >
              <Repeat className="w-4 h-4" />
            </button>

            <div className="relative">
              <button
                type="button"
                onClick={onToggleMute}
                onContextMenu={(e) => {
                  e.preventDefault();
                  setShowVolPopover((v) => !v);
                }}
                aria-label={isMuted ? 'Unmute audio' : 'Mute audio'}
                title="Mute / Unmute"
                className={`h-8 w-8 rounded-lg flex items-center justify-center transition-colors ${
                  isMuted
                    ? 'text-[#FF4D33]'
                    : 'text-[#CBD5E1] hover:text-white hover:bg-[#232731]'
                }`}
              >
                {isMuted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
              </button>

              {showVolPopover && (
                <div className="absolute right-0 bottom-10 bg-[#1E222B] border border-[#2D323E] rounded-xl p-2.5 shadow-xl z-40 w-36">
                  <div className="flex items-center justify-between text-[11px] text-[#94A3B8] mb-1">
                    <span>Master</span>
                    <span className="font-mono tabular-nums text-white">
                      {Math.round(masterVolume * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    aria-label="Master volume"
                    min={0}
                    max={1}
                    step={0.01}
                    value={masterVolume}
                    onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
                    className="w-full studio-slider"
                  />
                </div>
              )}
            </div>

            {/* Live Audio Level Meter */}
            <button
              type="button"
              onClick={() => setShowVolPopover((v) => !v)}
              aria-label="Audio level meter and volume slider"
              title="Click to adjust master volume"
              className="flex items-center gap-[2.5px] h-5 px-1 rounded hover:bg-[#232731] transition-colors"
            >
              {Array.from({ length: meterBars }).map((_, i) => {
                const isLit = i < activeBars;
                const barColor = !isLit
                  ? 'bg-[#333845]'
                  : i >= 8
                    ? 'bg-[#FF4D33]'
                    : i >= 6
                      ? 'bg-[#F59E0B]'
                      : 'bg-[#CBD5E1]';
                return (
                  <span
                    key={i}
                    className={`w-[2.5px] h-3.5 rounded-full transition-colors duration-75 ${barColor}`}
                  />
                );
              })}
            </button>
          </div>
        </div>
      </div>
    </section>
  );
};
