import { placeImportedMedia } from '../engine/mediaImport';
import type { Scene3DSpec } from '../engine/scene3dRenderer';
import { useCallback, useEffect } from 'react';
import type { BottomToolId, MediaAsset, ProceduralAudioStyle, TextStyle, TimelineClip } from '../types/studio';
import {
  computeProjectDuration,
  createTrack,
  duplicateClip,
  findClipById,
  SPEED_CURVE_PRESETS,
  splitClipAtTime,
  trimClipEdgeToPlayhead,
  updateClipInProject,
} from '../engine/timelineEngine';
import { BUILTIN_AUDIO_ASSET_BY_STYLE } from './constants';
import type { StudioState } from './useStudioState';

/** Video editor clip actions, bottom toolbar tools and keyboard shortcuts. */
export function useTimelineActions(st: StudioState) {
  const {
    activeView,
    setActiveView,
    project,
    commitProject,
    handleUndo,
    handleRedo,
    assets,
    setAssets,
    activeScreen,
    setActiveScreen,
    setWorkspaceTab,
    setFiltersSubTab,
    setActiveTool,
    selectedClipId,
    setSelectedClipId,
    currentTime,
    setCurrentTime,
    setIsPlaying,
    showToast,
    preGradingSnapshotRef,
  } = st;

  const handleSplitAtPlayhead = useCallback(() => {
    let target = findClipById(project, selectedClipId);
    if (
      !target ||
      currentTime <= target.startTime + 0.25 ||
      currentTime >= target.startTime + target.duration - 0.25
    ) {
      for (const tr of project.tracks) {
        if (tr.locked) continue;
        const found = tr.clips.find(
          (c) => currentTime > c.startTime + 0.25 && currentTime < c.startTime + c.duration - 0.25
        );
        if (found) {
          target = found;
          break;
        }
      }
    }

    if (!target) {
      showToast('Move playhead inside a clip to split');
      return;
    }

    const parentTrack = project.tracks.find((t) => t.id === target!.trackId);
    if (parentTrack?.locked) {
      showToast('Unlock track before splitting');
      return;
    }

    const pair = splitClipAtTime(target, currentTime);
    if (!pair) {
      showToast('Playhead is too close to clip edge');
      return;
    }

    const [leftClip, rightClip] = pair;
    commitProject((prev) => ({
      ...prev,
      tracks: prev.tracks.map((tr) => {
        if (tr.id !== target!.trackId) return tr;
        const idx = tr.clips.findIndex((c) => c.id === target!.id);
        if (idx < 0) return tr;
        const nextClips = [...tr.clips];
        nextClips.splice(idx, 1, leftClip, rightClip);
        return { ...tr, clips: nextClips };
      }),
    }));
    setSelectedClipId(rightClip.id);
    showToast(`Split "${target.name}" at ${currentTime.toFixed(1)}s`);
  }, [project, selectedClipId, currentTime, commitProject, showToast]);

  const handleDuplicateClip = useCallback(
    (clipId: string) => {
      const orig = findClipById(project, clipId);
      if (!orig) return;
      const copy = duplicateClip(orig);
      commitProject((prev) => {
        const tracks = prev.tracks.map((tr) =>
          tr.id === orig.trackId ? { ...tr, clips: [...tr.clips, copy] } : tr
        );
        return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
      });
      setSelectedClipId(copy.id);
      showToast(`Duplicated "${orig.name}"`);
    },
    [project, commitProject, showToast]
  );

  const handleTrimClipToPlayhead = useCallback(
    (clipId: string, edge: 'start' | 'end') => {
      const target = findClipById(project, clipId);
      if (!target) return;
      const trimmed = trimClipEdgeToPlayhead(target, currentTime, edge);
      if (!trimmed) {
        showToast('Move playhead inside the clip to trim to playhead');
        return;
      }
      commitProject((prev) => updateClipInProject(prev, clipId, () => trimmed));
      showToast(edge === 'start' ? 'Trimmed clip start to playhead' : 'Trimmed clip end to playhead');
    },
    [project, currentTime, commitProject, showToast]
  );

  const handleDeleteClip = useCallback(
    (clipId: string) => {
      commitProject((p) => ({
        ...p,
        tracks: p.tracks.map((tr) => ({
          ...tr,
          clips: tr.clips.filter((c) => c.id !== clipId),
        })),
      }));
      setSelectedClipId(null);
      showToast('Clip removed');
    },
    [commitProject, showToast]
  );

  // Keyboard shortcuts (only active inside Video Editor)
  useEffect(() => {
    if (activeView !== 'video-editor') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (e.code === 'Space') {
        e.preventDefault();
        setIsPlaying((p) => !p);
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleSplitAtPlayhead();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedClipId) {
        e.preventDefault();
        handleDeleteClip(selectedClipId);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [activeView, handleUndo, handleRedo, handleSplitAtPlayhead, handleDeleteClip, selectedClipId]);

  const handleSelectBottomTool = (tool: BottomToolId) => {
    if (tool === 'split') {
      handleSplitAtPlayhead();
      return;
    }
    if (tool === 'filters') {
      if (activeScreen !== 'filters') {
        preGradingSnapshotRef.current = project;
      }
      setActiveTool('filters');
      setFiltersSubTab('adjust');
      setActiveScreen('filters');
      return;
    }
    if (tool === 'effects') {
      if (activeScreen !== 'filters') {
        preGradingSnapshotRef.current = project;
      }
      setActiveTool('effects');
      setFiltersSubTab('effects');
      setActiveScreen('filters');
      return;
    }

    setActiveScreen('editor');
    setWorkspaceTab('timeline');
    setActiveTool((curr) => (curr === tool ? null : tool));

    if (tool === 'text') {
      const textClips = project.tracks.filter((t) => t.type === 'text').flatMap((t) => t.clips);
      const visibleText = textClips.find(
        (c) => currentTime >= c.startTime && currentTime <= c.startTime + c.duration
      );
      const targetText = visibleText || textClips[0];
      if (targetText) {
        setSelectedClipId(targetText.id);
        if (!visibleText) {
          setCurrentTime(Math.min(project.duration, targetText.startTime + 0.35));
        }
      }
    } else if (tool === 'audio') {
      const audioClip = project.tracks.find((t) => t.type === 'audio')?.clips[0];
      if (audioClip) setSelectedClipId(audioClip.id);
    } else if (tool === 'overlay') {
      const overlayClip = project.tracks.find((t) => t.type === 'overlay')?.clips[0];
      if (overlayClip) setSelectedClipId(overlayClip.id);
    } else if (!findClipById(project, selectedClipId)) {
      const firstClip = project.tracks.find((t) => t.clips.length > 0)?.clips[0];
      if (firstClip) setSelectedClipId(firstClip.id);
    }
  };

  const handleAddTextClip = (presetStyle?: Partial<TextStyle>, presetName?: string) => {
    const newId = `clip_txt_${Date.now()}`;
    commitProject((prev) => {
      const textTrack =
        prev.tracks.find((t) => t.type === 'text') ||
        createTrack('text', prev.tracks.length + 1);
      const newClip: TimelineClip = {
        id: newId,
        trackId: textTrack.id,
        name: presetName || 'Venoxal Studio',
        kind: 'text',
        startTime: currentTime,
        duration: 4.5,
        mediaOffset: 0,
        sourceDuration: 30,
        speed: 1,
        speedCurvePreset: 'Linear',
        speedCurve: [...SPEED_CURVE_PRESETS.Linear],
        opacity: 1,
        blendMode: 'source-over',
        volume: 0,
        muted: true,
        fadeIn: 0.3,
        fadeOut: 0.3,
        transitionIn: 'none',
        transitionOut: 'none',
        transitionDuration: 0,
        keyframes: [],
        textStyle: {
          content: presetName ? `${presetName} Title` : 'Venoxal Studio',
          fontFamily: 'Plus Jakarta Sans',
          fontSize: 42,
          color: '#FFFFFF',
          backgroundColor: 'rgba(15, 17, 21, 0.5)',
          x: 50,
          y: 50,
          rotation: 0,
          strokeColor: '#090A0E',
          strokeWidth: 0,
          animation: 'none',
          ...presetStyle,
        },
      };
      const exists = prev.tracks.some((t) => t.id === textTrack.id);
      const tracks = exists
        ? prev.tracks.map((t) =>
            t.id === textTrack.id ? { ...t, clips: [...t.clips, newClip] } : t
          )
        : [...prev.tracks, { ...textTrack, clips: [newClip] }];
      return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
    });
    setSelectedClipId(newId);
    showToast('Added text clip at playhead');
  };

  const handleAddBuiltInAudio = (
    style: ProceduralAudioStyle,
    label: string,
    duration: number
  ) => {
    const assetId = BUILTIN_AUDIO_ASSET_BY_STYLE[style];
    const asset = assets[assetId];
    const newId = `clip_snd_${Date.now()}`;
    commitProject((prev) => {
      const audioTrack =
        prev.tracks.find((t) => t.type === 'audio') ||
        createTrack('audio', prev.tracks.length + 1);
      const newClip: TimelineClip = {
        id: newId,
        trackId: audioTrack.id,
        assetId,
        name: label,
        kind: 'audio',
        startTime: currentTime,
        duration,
        mediaOffset: 0,
        sourceDuration: duration,
        speed: 1,
        speedCurvePreset: 'Linear',
        speedCurve: [...SPEED_CURVE_PRESETS.Linear],
        opacity: 1,
        blendMode: 'source-over',
        volume: 0.85,
        muted: false,
        fadeIn: style === 'taiko-hit' ? 0 : 0.4,
        fadeOut: 0.5,
        transitionIn: 'none',
        transitionOut: 'none',
        transitionDuration: 0,
        keyframes: [],
        waveform: asset?.waveform,
      };
      const exists = prev.tracks.some((t) => t.id === audioTrack.id);
      const tracks = exists
        ? prev.tracks.map((t) =>
            t.id === audioTrack.id ? { ...t, clips: [...t.clips, newClip] } : t
          )
        : [...prev.tracks, { ...audioTrack, clips: [newClip] }];
      return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
    });
    setSelectedClipId(newId);
    showToast(`Added "${label}" to Audio track`);
  };

  const handleAdd3DClip = useCallback(
    (scene3d: Scene3DSpec, name: string, targetTrack: 'video' | 'overlay') => {
      const seed = Date.now().toString(36);
      commitProject((prev) => {
        const placed = placeImportedMedia(prev, [{ asset: { id: `s3d_${seed}`, name, kind: 'procedural-3d', duration: 3600 }, kind: 'model', scene3d }], {
          track: targetTrack === 'overlay' ? 'overlay' : 'auto',
          startTime: targetTrack === 'overlay' ? currentTime : undefined,
        }, seed).project;
        return { ...placed, duration: Math.max(prev.duration, placed.duration) };
      });
      setSelectedClipId(`clip_imp_${seed}_0`);
      showToast(`Added "${name}" to the timeline as a live 3D clip`);
    },
    [commitProject, currentTime, showToast]
  );

  const handleCaptureImageToTimeline = useCallback(
    (dataUrl: string, name: string, targetTrack: 'video' | 'overlay' = 'overlay') => {
      if (!dataUrl) return;
      const assetId = `asset_cap_${Date.now()}`;
      const newAsset: MediaAsset = {
        id: assetId,
        name,
        kind: 'image',
        objectUrl: dataUrl,
        duration: 8,
      };
      setAssets((prev) => ({ ...prev, [assetId]: newAsset }));

      const newClipId = `clip_cap_${Date.now()}`;
      commitProject((prev) => {
        const track =
          prev.tracks.find((t) => t.type === targetTrack) ||
          createTrack(targetTrack, prev.tracks.length + 1);
        const newClip: TimelineClip = {
          id: newClipId,
          trackId: track.id,
          assetId,
          name,
          kind: targetTrack === 'overlay' ? 'overlay' : 'video',
          startTime: currentTime,
          duration: 5.5,
          mediaOffset: 0,
          sourceDuration: 30,
          speed: 1,
          speedCurvePreset: 'Linear',
          speedCurve: [...SPEED_CURVE_PRESETS.Linear],
          opacity: 1,
          blendMode: 'source-over',
          maskShape: 'none',
          pipX: 50,
          pipY: 50,
          pipScale: targetTrack === 'overlay' ? 0.75 : 1,
          pipRotation: 0,
          volume: 0,
          muted: true,
          fadeIn: 0.2,
          fadeOut: 0.2,
          transitionIn: 'cross-dissolve',
          transitionOut: 'none',
          transitionDuration: 0.4,
          keyframes: [],
        };
        const exists = prev.tracks.some((t) => t.id === track.id);
        const tracks = exists
          ? prev.tracks.map((t) =>
              t.id === track.id ? { ...t, subtitle: name, clips: [...t.clips, newClip] } : t
            )
          : [...prev.tracks, { ...track, clips: [newClip] }];
        return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
      });
      setSelectedClipId(newClipId);
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveView('video-editor');
      showToast(`Added "${name}" to ${targetTrack === 'overlay' ? 'Overlay' : 'Video'} track`);
    },
    [currentTime, commitProject, showToast]
  );

  const handleReorderTrack = (trackId: string, direction: 'up' | 'down') => {
    commitProject((prev) => {
      const visualIndices = prev.tracks
        .map((t, idx) => (t.type === 'video' || t.type === 'overlay' || t.type === 'text' ? idx : -1))
        .filter((idx) => idx >= 0);
      const pos = visualIndices.findIndex((i) => prev.tracks[i].id === trackId);
      if (pos < 0) return prev;
      const swapPos = direction === 'up' ? pos - 1 : pos + 1;
      if (swapPos < 0 || swapPos >= visualIndices.length) return prev;
      const nextTracks = [...prev.tracks];
      const idxA = visualIndices[pos];
      const idxB = visualIndices[swapPos];
      [nextTracks[idxA], nextTracks[idxB]] = [nextTracks[idxB], nextTracks[idxA]];
      return { ...prev, tracks: nextTracks };
    });
  };

  return {
    handleSplitAtPlayhead,
    handleDuplicateClip,
    handleTrimClipToPlayhead,
    handleDeleteClip,
    handleSelectBottomTool,
    handleAddTextClip,
    handleAddBuiltInAudio,
    handleCaptureImageToTimeline,
    handleAdd3DClip,
    handleReorderTrack,
  };
}
