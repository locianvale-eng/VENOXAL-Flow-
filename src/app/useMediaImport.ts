import React, { useCallback, useRef } from 'react';
import type { DriveFileRecord, MediaAsset } from '../types/studio';
import { withoutDemo } from '../engine/scenes/sceneClips';
import { guessAudioRole } from '../engine/audioRole';
import type { LibraryItem } from '../engine/libraryItems';
import { mediaKindFromName, placeImportedMedia, soundStart } from '../engine/mediaImport';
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
    assets,
    setAssets,
    setActiveScreen,
    setWorkspaceTab,
    setSelectedClipId,
    currentTime,
    setCurrentTime,
    showToast,
    audioEngineRef,
  } = st;

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /** where the app itself put the playhead (at the start, or on what was just added): then nobody chose a place for a sound */
  const ownJump = useRef(currentTime);
  const pendingUploadModeRef = useRef<'auto' | 'overlay' | 'audio'>('auto');

  const triggerImport = (mode: 'auto' | 'overlay' | 'audio' = 'auto') => {
    pendingUploadModeRef.current = mode;
    fileInputRef.current?.click();
  };

  const ingestFilesIntoTimeline = useCallback(
    async (picked: File[], mode: 'auto' | 'overlay' | 'audio' = 'auto', role?: MediaAsset['audioRole']) => {
      // the files of one 3D model (.gltf + .bin + textures) are one import
      let files = picked;
      if (picked.length > 1 && isModelSet(picked.map((f) => f.name))) {
        try { files = [await packModelFiles(picked)]; } catch (e) { showToast(e instanceof Error ? e.message : String(e)); return; }
      }
      let start = Number(currentTime.toFixed(2));
      const untouched = Math.abs(ownJump.current - currentTime) < 0.05;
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
              asset = { id, name: file.name, kind: 'audio', objectUrl, duration, waveform, audioRole: role ?? guessAudioRole(file.name, shape) };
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
          const at = start, long = asset.audioRole !== 'sfx';
          let clipId = `clip_imp_${seed}_0`, clipStart = -1;
          commitProject((prev) => {
            // the first own video or 3D scene takes the place of the whole demo (its clips, title and music); after that everything is added, nothing replaced
            const demo = mode === 'auto' && (kind === 'video' || kind === 'model');
            const base = demo ? withoutDemo(prev) : prev;
            const placed = placeImportedMedia(base, [{ asset, kind, scene3d }], {
              track: kind === 'audio' ? 'audio' : mode === 'overlay' ? 'overlay' : 'auto',
              startTime: kind === 'audio' ? soundStart(base, at, untouched && long, asset.audioRole, assets) : mode === 'overlay' ? at : undefined,
              imageDuration: 6,
            }, seed);
            clipId = placed.placed[0].clipId;
            clipStart = placed.placed[0].startTime;
            return { ...placed.project, duration: Math.max(base.duration, placed.project.duration) };
          });
          if (kind !== 'audio') start = Number((start + 0.5).toFixed(2));
          setSelectedClipId(clipId);
          // show what was just added
          if (kind !== 'audio') setTimeout(() => { if (clipStart >= 0) { ownJump.current = clipStart + 0.5; setCurrentTime(clipStart + 0.5); } }, 0);
          showToast(kind === 'audio' ? `Imported "${file.name}" as ${asset.audioRole === 'sfx' ? 'a sound effect' : asset.audioRole} (${Math.round(asset.duration)} s)` : `Imported "${file.name}"`);
        } catch (e) {
          showToast(e instanceof Error ? e.message : String(e));
        }
      }
    },
    [currentTime, assets, commitProject, showToast]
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
        showToast('This file is not on this device any more');
        return;
      }
      const reconstructed = new File([blob], file.name, { type: file.mimeType });
      await ingestFilesIntoTimeline(
        [reconstructed],
        file.category === 'audio' ? 'audio' : file.category === 'photo' ? 'overlay' : 'auto',
        file.audioRole
      );
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveView('video-editor');
    },
    [ingestFilesIntoTimeline, showToast]
  );

  /** a file of the shared library: on the timeline, and its credit in the credits list */
  const handleAddLibraryItem = useCallback(
    async (item: LibraryItem, file: File, onTop: boolean) => {
      const sound = item.kind === 'music' || item.kind === 'sfx' || item.kind === 'voice';
      await ingestFilesIntoTimeline([file], sound ? 'audio' : onTop ? 'overlay' : 'auto', sound ? (item.kind as 'music' | 'sfx' | 'voice') : undefined);
      void fetch(`/api/library/used/${encodeURIComponent(item.id)}`, { method: 'POST' }).catch(() => {});
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveView('video-editor');
    },
    [ingestFilesIntoTimeline]
  );

  return {
    handleAddLibraryItem,
    fileInputRef,
    triggerImport,
    ingestFilesIntoTimeline,
    handleFileChange,
    handleAddDriveMediaToVideo,
  };
}
