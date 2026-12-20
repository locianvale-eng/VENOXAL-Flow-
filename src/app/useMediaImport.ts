import React, { useCallback, useRef } from 'react';
import type { DriveFileRecord, MediaAsset, TimelineClip, TrackType } from '../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from '../engine/timelineEngine';
import { extractVideoThumbnails } from '../engine/canvasCompositor';
import { extractAudioWaveform } from '../engine/audioSynth';
import { getDriveFileBlob } from '../engine/projectStorage';
import type { StudioState } from './useStudioState';

/** Importing files (from the file picker or the Cloud Drive) onto the timeline. */
export function useMediaImport(st: StudioState) {
  const {
    setActiveView,
    commitProject,
    setAssets,
    setActiveScreen,
    setWorkspaceTab,
    setSelectedClipId,
    currentTime,
    showToast,
    audioEngineRef,
  } = st;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadModeRef = useRef<'auto' | 'overlay' | 'audio'>('auto');

  const triggerImport = (mode: 'auto' | 'overlay' | 'audio' = 'auto') => {
    pendingUploadModeRef.current = mode;
    fileInputRef.current?.click();
  };

  const ingestFilesIntoTimeline = useCallback(
    async (files: File[], mode: 'auto' | 'overlay' | 'audio' = 'auto') => {
      for (let i = 0; i < files.length; i++) {
        const file = files[i];
        const objectUrl = URL.createObjectURL(file);
        const assetId = `asset_${Date.now()}_${i}`;
        const mime = file.type;
        const offsetTime = Number((currentTime + i * 0.5).toFixed(2));

        if (mime.startsWith('audio/') || mode === 'audio') {
          const { waveform, duration } = await extractAudioWaveform(file, 96);
          const newAsset: MediaAsset = {
            id: assetId,
            name: file.name,
            kind: 'audio',
            objectUrl,
            duration,
            waveform,
          };
          audioEngineRef.current?.registerUploadedAudio(assetId, objectUrl);
          setAssets((prev) => ({ ...prev, [assetId]: newAsset }));

          const newClipId = `clip_aud_${Date.now()}_${i}`;
          commitProject((prev) => {
            const audioTrack =
              prev.tracks.find((t) => t.type === 'audio') ||
              createTrack('audio', prev.tracks.length + 1);
            const newClip: TimelineClip = {
              id: newClipId,
              trackId: audioTrack.id,
              assetId,
              name: file.name,
              kind: 'audio',
              startTime: offsetTime,
              duration: Math.min(30, duration),
              mediaOffset: 0,
              sourceDuration: duration,
              speed: 1,
              speedCurvePreset: 'Linear',
              speedCurve: [...SPEED_CURVE_PRESETS.Linear],
              opacity: 1,
              blendMode: 'source-over',
              volume: 0.9,
              muted: false,
              fadeIn: 0.3,
              fadeOut: 0.5,
              transitionIn: 'none',
              transitionOut: 'none',
              transitionDuration: 0,
              keyframes: [],
              waveform,
            };
            const exists = prev.tracks.some((t) => t.id === audioTrack.id);
            const tracks = exists
              ? prev.tracks.map((t) =>
                  t.id === audioTrack.id
                    ? { ...t, subtitle: file.name, clips: [...t.clips, newClip] }
                    : t
                )
              : [...prev.tracks, { ...audioTrack, clips: [newClip] }];
            return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
          });
          setSelectedClipId(newClipId);
          showToast(`Imported audio "${file.name}"`);
          continue;
        }

        if (mime.startsWith('video/')) {
          const duration = await new Promise<number>((resolve) => {
            const v = document.createElement('video');
            v.preload = 'metadata';
            v.onloadedmetadata = () => resolve(Math.max(1, v.duration || 8));
            v.onerror = () => resolve(8);
            v.src = objectUrl;
          });
          const thumbnails = await extractVideoThumbnails(objectUrl, 6);
          const newAsset: MediaAsset = {
            id: assetId,
            name: file.name,
            kind: 'video',
            objectUrl,
            duration,
            thumbnails,
          };
          setAssets((prev) => ({ ...prev, [assetId]: newAsset }));

          const targetType: TrackType = mode === 'overlay' ? 'overlay' : 'video';
          const newClipId = `clip_vid_${Date.now()}_${i}`;
          commitProject((prev) => {
            const track =
              prev.tracks.find((t) => t.type === targetType) ||
              createTrack(targetType, prev.tracks.length + 1);
            const newClip: TimelineClip = {
              id: newClipId,
              trackId: track.id,
              assetId,
              name: file.name,
              kind: targetType === 'overlay' ? 'overlay' : 'video',
              startTime: targetType === 'overlay' ? offsetTime : 0,
              duration: Math.min(30, duration),
              mediaOffset: 0,
              sourceDuration: duration,
              speed: 1,
              speedCurvePreset: 'Linear',
              speedCurve: [...SPEED_CURVE_PRESETS.Linear],
              opacity: 1,
              blendMode: 'source-over',
              maskShape: 'none',
              pipX: 50,
              pipY: 50,
              pipScale: targetType === 'overlay' ? 0.65 : 1,
              pipRotation: 0,
              volume: 1,
              muted: false,
              fadeIn: 0,
              fadeOut: 0,
              transitionIn: 'cross-dissolve',
              transitionOut: 'none',
              transitionDuration: 0.4,
              keyframes: [],
            };
            const exists = prev.tracks.some((t) => t.id === track.id);
            const tracks = exists
              ? prev.tracks.map((t) =>
                  t.id === track.id
                    ? {
                        ...t,
                        subtitle: file.name,
                        clips: targetType === 'video' && i === 0 ? [newClip] : [...t.clips, newClip],
                      }
                    : t
                )
              : [...prev.tracks, { ...track, clips: [newClip] }];
            return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
          });
          setSelectedClipId(newClipId);
          showToast(`Imported video "${file.name}"`);
          continue;
        }

        // Default image import (PNG/JPG/WebP)
        const newAsset: MediaAsset = {
          id: assetId,
          name: file.name,
          kind: 'image',
          objectUrl,
          duration: 8,
        };
        setAssets((prev) => ({ ...prev, [assetId]: newAsset }));
        const targetType: TrackType = mode === 'overlay' ? 'overlay' : 'video';
        const newClipId = `clip_img_${Date.now()}_${i}`;
        commitProject((prev) => {
          const track =
            prev.tracks.find((t) => t.type === targetType) ||
            createTrack(targetType, prev.tracks.length + 1);
          const newClip: TimelineClip = {
            id: newClipId,
            trackId: track.id,
            assetId,
            name: file.name,
            kind: targetType === 'overlay' ? 'overlay' : 'video',
            startTime: offsetTime,
            duration: 6,
            mediaOffset: 0,
            sourceDuration: 30,
            speed: 1,
            speedCurvePreset: 'Linear',
            speedCurve: [...SPEED_CURVE_PRESETS.Linear],
            opacity: targetType === 'overlay' ? 0.92 : 1,
            blendMode: 'source-over',
            maskShape: 'none',
            pipX: 50,
            pipY: 50,
            pipScale: targetType === 'overlay' ? 0.65 : 1,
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
                t.id === track.id ? { ...t, subtitle: file.name, clips: [...t.clips, newClip] } : t
              )
            : [...prev.tracks, { ...track, clips: [newClip] }];
          return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
        });
        setSelectedClipId(newClipId);
        showToast(`Imported image "${file.name}"`);
      }
    },
    [currentTime, commitProject, showToast]
  );

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (files.length === 0) return;
    await ingestFilesIntoTimeline(files, pendingUploadModeRef.current);
  };

  const handleAddDriveMediaToVideo = useCallback(
    async (file: DriveFileRecord) => {
      const blob = await getDriveFileBlob(file.id);
      if (!blob) {
        showToast('Could not read file from Drive vault');
        return;
      }
      const reconstructed = new File([blob], file.name, { type: file.mimeType });
      await ingestFilesIntoTimeline(
        [reconstructed],
        file.category === 'audio' ? 'audio' : file.category === 'photo' ? 'overlay' : 'auto'
      );
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveView('video-editor');
    },
    [ingestFilesIntoTimeline, showToast]
  );

  return {
    fileInputRef,
    triggerImport,
    ingestFilesIntoTimeline,
    handleFileChange,
    handleAddDriveMediaToVideo,
  };
}
