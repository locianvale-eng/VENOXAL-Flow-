import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Lock,
  Unlock,
  Eye,
  EyeOff,
  ZoomIn,
  ZoomOut,
  Plus,
  Volume2,
  VolumeX,
  Upload,
  Box,
  Film,
  Layers,
  Type as TypeIcon,
  Music,
  Camera,
  Magnet,
  Trash2,
} from 'lucide-react';
import type {
  MediaAsset,
  StudioProject,
  TimelineClip,
  TimelineTrack,
  TrackType,
} from '../types/studio';
import {
  formatRulerTime,
  formatShortTime,
  snapTimeToTargets,
} from '../engine/timelineEngine';
import { generateShrineThumbnail } from '../engine/shrineRenderer';

interface TimelinePanelProps {
  project: StudioProject;
  assets: Record<string, MediaAsset>;
  currentTime: number;
  selectedClipId: string | null;
  zoom: number; // pixels per second (28 to 140)
  onZoomChange: (z: number) => void;
  onSeek: (time: number) => void;
  onSelectClip: (clipId: string | null) => void;
  onToggleTrackLock: (trackId: string) => void;
  onToggleTrackVisibility: (trackId: string) => void;
  onToggleClipMute: (clipId: string) => void;
  onMoveClip: (clipId: string, newStartTime: number) => void;
  onTrimClip: (clipId: string, newStartTime: number, newDuration: number) => void;
  onUpdateCameraNode: (trackId: string, nodeId: string, time: number, value: number) => void;
  onAddCameraNode: (trackId: string, time: number) => void;
  onDeleteTrack: (trackId: string) => void;
  onDragStart: () => void;
  onDragEnd: () => void;
  onAddTrack: (type: TrackType) => void;
  onImportMediaClick: () => void;
}

const LEFT_COL_WIDTH = 148;
const CORE_TRACK_IDS = new Set([
  'track_video_main',
  'track_overlay_vfx',
  'track_text_sub',
  'track_audio_bgm',
  'track_camera_ai',
]);

export const TimelinePanel: React.FC<TimelinePanelProps> = ({
  project,
  assets,
  currentTime,
  selectedClipId,
  zoom,
  onZoomChange,
  onSeek,
  onSelectClip,
  onToggleTrackLock,
  onToggleTrackVisibility,
  onToggleClipMute,
  onMoveClip,
  onTrimClip,
  onUpdateCameraNode,
  onAddCameraNode,
  onDeleteTrack,
  onDragStart,
  onDragEnd,
  onAddTrack,
  onImportMediaClick,
}) => {
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const [showAddTrackMenu, setShowAddTrackMenu] = useState(false);
  const [snapEnabled, setSnapEnabled] = useState(true);
  const [shrineThumbs, setShrineThumbs] = useState<string[]>([]);

  // Generate filmstrip thumbnails once on mount for the procedural shrine scene
  useEffect(() => {
    const thumbs = [0, 3, 6, 9, 12, 15].map((t) => generateShrineThumbnail(t, 120, 68));
    setShrineThumbs(thumbs);
  }, []);

  const timelineSeconds = Math.max(project.duration + 4, 22);
  const timelineWidthPx = Math.max(600, Math.round(timelineSeconds * zoom));
  const playheadX = currentTime * zoom;

  const majorStep = zoom < 45 ? 2 : 1;
  const ticks = useMemo(() => {
    const arr: number[] = [];
    for (let s = 0; s <= Math.ceil(timelineSeconds); s += majorStep) {
      arr.push(s);
    }
    return arr;
  }, [timelineSeconds, majorStep]);

  const handleRulerPointer = (clientX: number, target: HTMLElement) => {
    const rect = target.getBoundingClientRect();
    const x = Math.max(0, clientX - rect.left);
    const nextTime = Math.min(project.duration, Math.max(0, x / zoom));
    onSeek(nextTime);
  };

  // Compute magnetic snap targets (playhead + other clip edges)
  const getSnapTargets = (excludeClipId: string): number[] => {
    const targets: number[] = [0, currentTime];
    for (const tr of project.tracks) {
      for (const c of tr.clips) {
        if (c.id === excludeClipId) continue;
        targets.push(c.startTime, c.startTime + c.duration);
      }
    }
    return targets;
  };

  // Dragging clips to move or trim (with magnetic snap + undo/redo gesture hooks)
  const startClipDrag = (
    e: React.PointerEvent,
    clip: TimelineClip,
    track: TimelineTrack,
    mode: 'move' | 'trim-left' | 'trim-right'
  ) => {
    e.stopPropagation();
    onSelectClip(clip.id);
    if (track.locked) return;

    const startX = e.clientX;
    const origStart = clip.startTime;
    const origDur = clip.duration;
    const targets = snapEnabled ? getSnapTargets(clip.id) : [];
    const snapThresholdSec = Math.max(0.14, 10 / zoom);
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      const dt = (ev.clientX - startX) / zoom;
      if (!moved && Math.abs(ev.clientX - startX) > 2) {
        moved = true;
        onDragStart();
      }
      if (!moved) return;

      if (mode === 'move') {
        const rawStart = Math.max(0, origStart + dt);
        const snapped = snapEnabled
          ? snapTimeToTargets(rawStart, targets, snapThresholdSec)
          : rawStart;
        onMoveClip(clip.id, snapped);
      } else if (mode === 'trim-left') {
        const clampedDt = Math.min(origDur - 0.3, Math.max(-origStart, dt));
        const rawStart = origStart + clampedDt;
        const snappedStart = snapEnabled
          ? snapTimeToTargets(rawStart, targets, snapThresholdSec)
          : rawStart;
        const end = origStart + origDur;
        const nextDur = Math.max(0.3, end - snappedStart);
        onTrimClip(clip.id, Math.max(0, end - nextDur), nextDur);
      } else if (mode === 'trim-right') {
        const rawEnd = origStart + Math.max(0.3, origDur + dt);
        const snappedEnd = snapEnabled
          ? snapTimeToTargets(rawEnd, targets, snapThresholdSec)
          : rawEnd;
        onTrimClip(clip.id, origStart, Math.max(0.3, snappedEnd - origStart));
      }
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved) onDragEnd();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  // Dragging camera bezier curve nodes
  const startCameraNodeDrag = (
    e: React.PointerEvent,
    track: TimelineTrack,
    nodeId: string,
    origTime: number,
    origVal: number,
    svgHeight: number
  ) => {
    e.stopPropagation();
    if (track.locked) return;
    const startX = e.clientX;
    const startY = e.clientY;
    let moved = false;

    const onMove = (ev: PointerEvent) => {
      if (!moved && (Math.abs(ev.clientX - startX) > 2 || Math.abs(ev.clientY - startY) > 2)) {
        moved = true;
        onDragStart();
      }
      if (!moved) return;

      const dt = (ev.clientX - startX) / zoom;
      const dy = (startY - ev.clientY) / Math.max(24, svgHeight - 12);
      const nextT = Math.max(0, Math.min(project.duration, origTime + dt));
      const nextV = Math.max(0.08, Math.min(0.92, origVal + dy));
      onUpdateCameraNode(track.id, nodeId, Number(nextT.toFixed(2)), Number(nextV.toFixed(2)));
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      if (moved) onDragEnd();
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  const renderCameraCurve = (track: TimelineTrack) => {
    const nodes = [...(track.cameraNodes || [])].sort((a, b) => a.time - b.time);
    const svgH = 44;

    if (nodes.length === 0) {
      return null;
    }

    const pts = nodes.map((n) => ({
      id: n.id,
      time: n.time,
      value: n.value,
      x: n.time * zoom,
      y: svgH - 6 - n.value * (svgH - 12),
    }));

    let d = `M 0 ${pts[0].y} L ${pts[0].x} ${pts[0].y}`;
    for (let i = 0; i < pts.length - 1; i++) {
      const p0 = pts[i];
      const p1 = pts[i + 1];
      const cx = (p0.x + p1.x) / 2;
      d += ` C ${cx} ${p0.y}, ${cx} ${p1.y}, ${p1.x} ${p1.y}`;
    }
    const last = pts[pts.length - 1];
    d += ` L ${timelineWidthPx} ${last.y}`;

    return (
      <div className="relative h-11 w-full rounded-lg bg-[#161920] border border-[#262A34] overflow-hidden">
        <svg width={timelineWidthPx} height={svgH} className="block overflow-visible">
          <path d={d} fill="none" stroke="#737B8E" strokeWidth={1.8} />
          {pts.map((pt) => (
            <g key={pt.id}>
              <circle
                cx={pt.x}
                cy={pt.y}
                r={6}
                fill="#E2E8F0"
                stroke="#0F1115"
                strokeWidth={2}
                className={
                  track.locked
                    ? 'cursor-not-allowed opacity-60'
                    : 'cursor-grab active:cursor-grabbing touch-none'
                }
                onPointerDown={(e) =>
                  startCameraNodeDrag(e, track, pt.id, pt.time, pt.value, svgH)
                }
              />
            </g>
          ))}
        </svg>
      </div>
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#0F1115] select-none overflow-hidden">
      {/* Ruler + Zoom Controls Header Row */}
      <div className="flex border-b border-[#222631] shrink-0 bg-[#12141A]">
        {/* Left Zoom Slider Cell */}
        <div
          style={{ width: LEFT_COL_WIDTH }}
          className="shrink-0 px-2.5 py-2 border-r border-[#222631] flex flex-col justify-center gap-1"
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onZoomChange(Math.max(28, zoom - 12))}
              aria-label="Zoom out timeline"
              className="text-[#8E95A5] hover:text-white transition-colors"
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <input
              type="range"
              aria-label="Timeline zoom level"
              min={28}
              max={130}
              value={zoom}
              onChange={(e) => onZoomChange(Number(e.target.value))}
              className="w-full zoom-slider"
              style={{
                background: `linear-gradient(to right, #FF4D33 0%, #FF4D33 ${
                  ((zoom - 28) / (130 - 28)) * 100
                }%, #2E3340 ${((zoom - 28) / (130 - 28)) * 100}%, #2E3340 100%)`,
                borderRadius: 9999,
                height: 3,
              }}
            />
            <button
              type="button"
              onClick={() => onZoomChange(Math.min(130, zoom + 12))}
              aria-label="Zoom in timeline"
              className="text-[#8E95A5] hover:text-white transition-colors"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Scrollable Ruler Sync Header */}
        <div className="flex-1 overflow-hidden relative">
          <div
            className="h-10 relative cursor-ew-resize touch-none"
            style={{
              width: timelineWidthPx,
              transform: `translateX(-${scrollContainerRef.current?.scrollLeft ?? 0}px)`,
            }}
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              handleRulerPointer(e.clientX, e.currentTarget);
            }}
            onPointerMove={(e) => {
              if (e.buttons !== 1 && e.pressure === 0) return;
              handleRulerPointer(e.clientX, e.currentTarget);
            }}
          >
            {ticks.map((sec) => (
              <div
                key={sec}
                className="absolute top-0 bottom-0 flex flex-col justify-between pointer-events-none"
                style={{ left: sec * zoom }}
              >
                <span
                  className={`text-[10px] font-mono tabular-nums text-[#8E95A5] pt-1 ${
                    sec === 0 ? 'translate-x-1.5' : '-translate-x-1/2'
                  }`}
                >
                  {formatRulerTime(sec)}
                </span>
                <div className="flex items-end gap-[9px]">
                  <span className="w-px h-2.5 bg-[#3D4354]" />
                </div>
              </div>
            ))}

            {/* Sub-ticks */}
            {Array.from({ length: Math.floor(timelineSeconds * 4) }).map((_, idx) => (
              <span
                key={idx}
                className="absolute bottom-0 w-px h-1.5 bg-[#262A34] pointer-events-none"
                style={{ left: (idx * zoom) / 4 }}
              />
            ))}

            {/* Playhead Red Pill Badge on Ruler */}
            <div
              className="absolute bottom-0.5 -translate-x-1/2 px-2 py-0.5 rounded bg-[#FF4D33] text-white font-mono tabular-nums text-[10px] font-semibold shadow-[0_0_12px_rgba(255,77,51,0.65)] pointer-events-none z-20"
              style={{ left: playheadX }}
            >
              {formatShortTime(currentTime)}
            </div>
          </div>
        </div>
      </div>

      {/* Scrollable Tracks Area */}
      <div
        ref={scrollContainerRef}
        className="flex-1 overflow-y-auto overflow-x-auto studio-scroll relative"
        onScroll={(e) => {
          const ruler = e.currentTarget.previousElementSibling?.querySelector(
            '.cursor-ew-resize'
          ) as HTMLElement | null;
          if (ruler) {
            ruler.style.transform = `translateX(-${e.currentTarget.scrollLeft}px)`;
          }
        }}
      >
        <div
          className="relative min-h-full"
          style={{ width: LEFT_COL_WIDTH + timelineWidthPx }}
        >
          {/* Full-Height Bright Red Vertical Playhead Line */}
          <div
            data-testid="timeline-playhead"
            className="absolute top-0 bottom-0 w-[2px] bg-[#FF4D33] shadow-[0_0_10px_rgba(255,77,51,0.8)] pointer-events-none z-20"
            style={{ left: LEFT_COL_WIDTH + playheadX }}
          />

          {/* Track Rows */}
          {project.tracks.map((track, trackIdx) => {
            const isRemovable = trackIdx >= 5 && !CORE_TRACK_IDS.has(track.id);
            return (
              <div
                key={track.id}
                data-testid={`track-row-${track.type}`}
                className="flex border-b border-[#1E222B] min-h-[58px] items-stretch"
              >
                {/* Sticky Left Track Header */}
                <div
                  style={{ width: LEFT_COL_WIDTH }}
                  className="sticky left-0 z-10 bg-[#12141A] border-r border-[#222631] px-2.5 py-2 flex items-center justify-between gap-1 shrink-0"
                >
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold text-white truncate leading-tight">
                      {track.label}
                    </div>
                    <div className="text-[10px] text-[#7F8799] truncate mt-0.5">
                      {track.clips[0]?.name || track.subtitle}
                    </div>
                  </div>

                  <div className="flex items-center gap-0.5 shrink-0">
                    {track.type === 'camera' && (
                      <button
                        type="button"
                        onClick={() => onAddCameraNode(track.id, currentTime)}
                        aria-label={`Add camera keyframe to ${track.label}`}
                        title="Add Camera Keyframe at Playhead"
                        className="p-1 rounded text-[#FF4D33] hover:bg-[#1E222B] transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleTrackLock(track.id)}
                      aria-label={`${track.locked ? 'Unlock' : 'Lock'} ${track.label}`}
                      title={track.locked ? 'Unlock Track' : 'Lock Track'}
                      className={`p-1 rounded hover:bg-[#1E222B] transition-colors ${
                        track.locked ? 'text-[#FF4D33]' : 'text-[#7F8799] hover:text-white'
                      }`}
                    >
                      {track.locked ? (
                        <Lock className="w-3.5 h-3.5" />
                      ) : (
                        <Unlock className="w-3.5 h-3.5" />
                      )}
                    </button>
                    <button
                      type="button"
                      onClick={() => onToggleTrackVisibility(track.id)}
                      aria-label={`${track.visible ? 'Hide' : 'Show'} ${track.label}`}
                      title={track.visible ? 'Hide Track' : 'Show Track'}
                      className={`p-1 rounded hover:bg-[#1E222B] transition-colors ${
                        !track.visible ? 'text-[#475569]' : 'text-[#94A3B8] hover:text-white'
                      }`}
                    >
                      {track.visible ? (
                        <Eye className="w-3.5 h-3.5" />
                      ) : (
                        <EyeOff className="w-3.5 h-3.5" />
                      )}
                    </button>
                    {isRemovable && (
                      <button
                        type="button"
                        onClick={() => onDeleteTrack(track.id)}
                        aria-label={`Delete ${track.label}`}
                        title="Delete Track"
                        className="p-1 rounded text-[#7F8799] hover:text-[#FF4D33] hover:bg-[#1E222B] transition-colors"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Right Track Lane */}
                <div
                  className={`relative flex-1 py-1.5 px-0 transition-opacity ${
                    !track.visible ? 'opacity-35' : 'opacity-100'
                  }`}
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    const t = Math.max(
                      0,
                      Math.min(project.duration, (e.clientX - rect.left) / zoom)
                    );
                    onSeek(t);
                  }}
                >
                  {track.type === 'camera' ? (
                    renderCameraCurve(track)
                  ) : (
                    <div className="relative h-11 w-full">
                      {track.clips.map((clip) => {
                        const isSelected = clip.id === selectedClipId;
                        const leftPx = clip.startTime * zoom;
                        const widthPx = Math.max(32, clip.duration * zoom);
                        const asset = clip.assetId ? assets[clip.assetId] : undefined;
                        const clipThumbs =
                          asset?.thumbnails && asset.thumbnails.length > 0
                            ? asset.thumbnails
                            : shrineThumbs;

                        return (
                          <div
                            key={clip.id}
                            data-testid={`timeline-clip-${clip.kind}`}
                            data-selected={isSelected ? 'true' : 'false'}
                            onPointerDown={(e) => startClipDrag(e, clip, track, 'move')}
                            style={{ left: leftPx, width: widthPx }}
                            className={`absolute top-0 bottom-0 rounded-lg overflow-hidden cursor-grab active:cursor-grabbing touch-none transition-shadow ${
                              isSelected
                                ? 'ring-2 ring-white shadow-[0_0_14px_rgba(255,255,255,0.22)] z-10'
                                : 'ring-1 ring-[#303645] hover:ring-[#4E566B]'
                            } ${
                              clip.kind === 'video'
                                ? 'bg-[#1D212A]'
                                : clip.kind === 'overlay'
                                  ? 'bg-[#171A22]'
                                  : clip.kind === 'text'
                                    ? 'bg-[#1A1E28]'
                                    : 'bg-[#171A21]'
                            }`}
                          >
                            {/* Video Filmstrip Track Rendering */}
                            {clip.kind === 'video' && (
                              <div className="w-full h-full flex items-stretch overflow-hidden relative">
                                {clip.scene3d || clip.scene || asset?.spec ? (
                                  // drawn live: no film pictures, so say what it is
                                  <span className="flex items-center gap-1.5 px-2.5 text-xs font-medium text-white bg-[#24304A] w-full">
                                    {clip.scene3d ? <Box className="w-4 h-4 shrink-0" /> : <Film className="w-4 h-4 shrink-0" />}
                                    <span className="truncate">{clip.name}</span>
                                  </span>
                                ) : asset?.kind === 'image' && asset.objectUrl ? (
                                  <img
                                    src={asset.objectUrl}
                                    alt={clip.name}
                                    className="w-full h-full object-cover opacity-90"
                                    draggable={false}
                                  />
                                ) : (
                                  Array.from({
                                    length: Math.max(2, Math.ceil(widthPx / 64)),
                                  }).map((_, idx) => (
                                    <div
                                      key={idx}
                                      className="h-full w-16 shrink-0 border-r border-black/35 overflow-hidden bg-[#262B36]"
                                    >
                                      {clipThumbs.length > 0 && (
                                        <img
                                          src={clipThumbs[idx % clipThumbs.length]}
                                          alt=""
                                          className="w-full h-full object-cover"
                                          draggable={false}
                                        />
                                      )}
                                    </div>
                                  ))
                                )}
                                {/* Diamond Keyframe Markers */}
                                {clip.keyframes.map((kf) => (
                                  <span
                                    key={kf.id}
                                    title={`Keyframe at ${kf.time.toFixed(1)}s`}
                                    style={{ left: kf.time * zoom }}
                                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-2.5 rotate-45 bg-white border border-[#0F1115] shadow-md pointer-events-none"
                                  />
                                ))}
                              </div>
                            )}

                            {/* Overlay / VFX Checkerboard Track Rendering */}
                            {clip.kind === 'overlay' && (
                              <div className="w-full h-full flex items-center gap-1.5 px-2 overflow-hidden relative">
                                {Array.from({
                                  length: Math.max(2, Math.min(14, Math.floor(widthPx / 46))),
                                }).map((_, idx) => (
                                  <div
                                    key={idx}
                                    className="h-8 w-9 shrink-0 rounded alpha-checkerboard border border-[#2D3342] flex items-center justify-center overflow-hidden"
                                  >
                                    {asset?.objectUrl && asset.kind === 'image' ? (
                                      <img
                                        src={asset.objectUrl}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        draggable={false}
                                      />
                                    ) : asset?.thumbnails?.[0] ? (
                                      <img
                                        src={asset.thumbnails[idx % asset.thumbnails.length]}
                                        alt=""
                                        className="w-full h-full object-cover"
                                        draggable={false}
                                      />
                                    ) : (
                                      <span
                                        className="w-3.5 h-2.5 rounded-full bg-gradient-to-br from-[#FFE4EC] to-[#EC7B9F] inline-block"
                                        style={{ transform: `rotate(${idx * 28}deg)` }}
                                      />
                                    )}
                                  </div>
                                ))}
                                {clip.keyframes.map((kf) => (
                                  <span
                                    key={kf.id}
                                    style={{ left: Math.max(10, kf.time * zoom) }}
                                    className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-2 rotate-45 bg-white shadow pointer-events-none"
                                  />
                                ))}
                              </div>
                            )}

                            {/* Text / Subtitle Clip Bar */}
                            {clip.kind === 'text' && (
                              <div className="w-full h-full px-2.5 flex items-center gap-2 overflow-hidden">
                                <span className="text-sm font-serif font-bold text-[#CBD5E1] shrink-0">
                                  T
                                </span>
                                <span className="text-xs font-medium text-white truncate">
                                  {clip.textStyle?.content || clip.name}
                                </span>
                              </div>
                            )}

                            {/* Audio Waveform Rendering */}
                            {clip.kind === 'audio' && (
                              <div className="w-full h-full relative flex items-center px-1.5 overflow-hidden">
                                <div className="w-full h-8 flex items-center gap-[2px]">
                                  {(clip.waveform || assets[clip.assetId || '']?.waveform || []).map(
                                    (amp, idx) => (
                                      <span
                                        key={idx}
                                        className={`flex-1 min-w-[2px] rounded-full ${
                                          clip.muted ? 'bg-[#475569]' : 'bg-[#FF4D33]/85'
                                        }`}
                                        style={{
                                          height: `${Math.max(14, Math.round(amp * 100))}%`,
                                        }}
                                      />
                                    )
                                  )}
                                </div>
                                <button
                                  type="button"
                                  onPointerDown={(e) => e.stopPropagation()}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    onToggleClipMute(clip.id);
                                  }}
                                  aria-label={
                                    clip.muted ? `Unmute ${clip.name}` : `Mute ${clip.name}`
                                  }
                                  className="absolute left-1.5 bottom-1 bg-[#0F1115]/85 border border-[#2D323E] rounded px-1 py-0.5 text-[#CBD5E1] hover:text-white"
                                >
                                  {clip.muted ? (
                                    <VolumeX className="w-3 h-3 text-[#FF4D33]" />
                                  ) : (
                                    <Volume2 className="w-3 h-3" />
                                  )}
                                </button>
                              </div>
                            )}

                            {/* Left & Right Trim Drag Handles */}
                            {!track.locked && (
                              <>
                                <div
                                  role="presentation"
                                  title="Drag to trim start"
                                  onPointerDown={(e) =>
                                    startClipDrag(e, clip, track, 'trim-left')
                                  }
                                  className="absolute left-0 top-0 bottom-0 w-3 cursor-ew-resize touch-none hover:bg-[#FF4D33]/70 transition-colors"
                                />
                                <div
                                  role="presentation"
                                  title="Drag to trim end"
                                  onPointerDown={(e) =>
                                    startClipDrag(e, clip, track, 'trim-right')
                                  }
                                  className="absolute right-0 top-0 bottom-0 w-3 cursor-ew-resize touch-none hover:bg-[#FF4D33]/70 transition-colors"
                                />
                              </>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })}

          {/* Bottom "+ Track", Magnetic Snap & "+ Import Media" Row */}
          <div className="flex items-center min-h-[48px] border-b border-[#1E222B]">
            <div
              style={{ width: LEFT_COL_WIDTH }}
              className="sticky left-0 z-10 bg-[#0F1115] border-r border-[#222631] px-2.5 py-2 flex items-center relative"
            >
              <button
                type="button"
                onClick={() => setShowAddTrackMenu((v) => !v)}
                className="flex items-center gap-1.5 text-xs font-medium text-[#94A3B8] hover:text-white py-1 px-1.5 rounded-lg hover:bg-[#181B21] transition-colors whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                <span>Track</span>
              </button>

              {showAddTrackMenu && (
                <div className="absolute left-2 bottom-11 w-44 bg-[#181B21] border border-[#2D323E] rounded-xl shadow-2xl p-1.5 z-40">
                  {(
                    [
                      { type: 'video', label: 'Video Track', icon: Film },
                      { type: 'overlay', label: 'Overlay / VFX', icon: Layers },
                      { type: 'text', label: 'Text / Subtitles', icon: TypeIcon },
                      { type: 'audio', label: 'Audio / Music', icon: Music },
                      { type: 'camera', label: 'Camera Curve', icon: Camera },
                    ] as const
                  ).map((opt) => {
                    const Icon = opt.icon;
                    return (
                      <button
                        key={opt.type}
                        type="button"
                        onClick={() => {
                          onAddTrack(opt.type);
                          setShowAddTrackMenu(false);
                        }}
                        className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-xs text-[#E2E8F0] hover:bg-[#232731] hover:text-white transition-colors"
                      >
                        <Icon className="w-3.5 h-3.5 text-[#FF4D33]" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="px-3 py-2 flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSnapEnabled((s) => !s)}
                aria-pressed={snapEnabled}
                title="Toggle Magnetic Snapping"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap ${
                  snapEnabled
                    ? 'bg-[#FF4D33]/15 border-[#FF4D33]/60 text-white'
                    : 'bg-[#181B21] border-[#262A34] text-[#8E95A5]'
                }`}
              >
                <Magnet className={`w-3.5 h-3.5 ${snapEnabled ? 'text-[#FF4D33]' : ''}`} />
                <span>Snap {snapEnabled ? 'On' : 'Off'}</span>
              </button>

              <button
                type="button"
                onClick={onImportMediaClick}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#181B21] hover:bg-[#232731] border border-[#262A34] text-xs font-medium text-[#CBD5E1] hover:text-white transition-colors whitespace-nowrap"
              >
                <Upload className="w-3.5 h-3.5 text-[#FF4D33]" />
                <span>Import Media (MP4 / WebM / PNG / MP3)</span>
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
