import React, { useCallback, useRef } from 'react';
import type { DriveFileRecord, MediaAsset } from '../types/studio';
import { guessAudioRole } from '../engine/audioRole';
import { mediaKindFromName, placeImportedMedia } from '../engine/mediaImport';
import { isModelSet, modelFormatOf, packModelFiles } from '../engine/modelLoader';
import { modelClipSpec } from '../engine/scene3dRenderer';
import { storeModelFile } from '../engine/modelFiles';
import { extractVideoThumbnails } from '../engine/canvasCompositor';
import { extractAudioWaveform } from '../engine/audioSynth';
import { getDriveFileBlob } from '../engine/projectStorage';
import type { StudioState } from './useStudioState';

const videoDuration = (url: string, name: string) =>
  new Promise<number>((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.onloadedmetadata = () => {
      if (Number.isFinite(v.duration)) return resolve(Math.max(0.1, v.duration));
      // recordings without a length in the file: jump to the end to find it
      v.ondurationchange = () => Number.isFinite(v.duration) && resolve(v.duration);
      v.currentTime = 1e7;
    };
    v.onerror = () => reject(new Error(`This browser cannot play the video "${name}". Try it as MP4 (H.264).`));
    v.src = url;
  });
const imageReadable = (url: string, name: string) =>
  new Promise<void>((resolve, reject) => {
    const im = new Image();
    im.onload = () => resolve();
    im.onerror = () => reject(new Error(`This browser cannot open the picture "${name}".`));
    im.src = url;
  });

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
    async (picked: File[], mode: 'auto' | 'overlay' | 'audio' = 'auto') => {
      // the files of one 3D model (.gltf + .bin + textures) are one import
      let files = picked;
      if (picked.length > 1 && isModelSet(picked.map((f) => f.name))) {
        try { files = [await packModelFiles(picked)]; } catch (e) { showToast(e instanceof Error ? e.message : String(e)); return; }
      }
      let start = Number(currentTime.toFixed(2));
      for (let i = 0; i < files.length; i++) {
        const file = files[i], seed = `${Date.now().toString(36)}${i}`, id = `asset_${seed}`;
        try {
          showToast(`Reading "${file.name}"...`);
          const kind = modelFormatOf(file.name) ? 'model' : mediaKindFromName(file.name, file.type);
          if (!kind) throw new Error(`"${file.name}" is not a video, picture, sound or 3D model the app can read.`);
          let asset: MediaAsset, scene3d: unknown;
          if (kind === 'model') {
            const m = await storeModelFile(file);
            asset = { id, name: m.name, kind: 'procedural-3d', duration: 3600 };
            scene3d = modelClipSpec({ driveFileId: m.driveFileId, name: file.name, format: m.format, transparent: mode === 'overlay' });
          } else {
            const objectUrl = URL.createObjectURL(file);
            if (kind === 'audio') {
              const { waveform, duration, shape } = await extractAudioWaveform(file, 96);
              asset = { id, name: file.name, kind: 'audio', objectUrl, duration, waveform, audioRole: guessAudioRole(file.name, shape) };
              audioEngineRef.current?.registerUploadedAudio(id, objectUrl);
            } else if (kind === 'video') {
              const duration = await videoDuration(objectUrl, file.name);
              asset = { id, name: file.name, kind: 'video', objectUrl, duration, thumbnails: await extractVideoThumbnails(objectUrl, 6) };
            } else {
              await imageReadable(objectUrl, file.name);
              asset = { id, name: file.name, kind: 'image', objectUrl, duration: 3600 };
            }
          }
          if (kind !== 'model') setAssets((prev) => ({ ...prev, [id]: asset }));
          const at = start;
          let clipId = `clip_imp_${seed}_0`;
          commitProject((prev) => {
            // the first own video or 3D scene takes the place of the demo clip; after that everything is added, nothing replaced
            const demo = mode === 'auto' && (kind === 'video' || kind === 'model');
            const base = demo ? { ...prev, tracks: prev.tracks.map((t) => (t.type === 'video' && !t.locked ? { ...t, clips: t.clips.filter((c) => c.assetId !== 'asset_shrine_main') } : t)) } : prev;
            const placed = placeImportedMedia(base, [{ asset, kind, scene3d }], {
              track: kind === 'audio' ? 'audio' : mode === 'overlay' ? 'overlay' : 'auto',
              startTime: kind === 'audio' || mode === 'overlay' ? at : undefined,
              imageDuration: 6,
            }, seed);
            clipId = placed.placed[0].clipId;
            return { ...placed.project, duration: Math.max(prev.duration, placed.project.duration) };
          });
          if (kind !== 'audio') start = Number((start + 0.5).toFixed(2));
          setSelectedClipId(clipId);
          showToast(kind === 'audio' ? `Imported "${file.name}" as ${asset.audioRole === 'sfx' ? 'a sound effect' : asset.audioRole} (${Math.round(asset.duration)} s)` : `Imported "${file.name}"`);
        } catch (e) {
          showToast(e instanceof Error ? e.message : String(e));
        }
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
