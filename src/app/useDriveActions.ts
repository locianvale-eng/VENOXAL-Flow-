import { useCallback, useEffect, useState } from 'react';
import type { DriveCategory, DriveFileRecord, MediaAsset, Prop3DItem, TimelineClip } from '../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from '../engine/timelineEngine';
import { deleteDriveFile, getDriveFileBlob, listDriveFiles, saveDriveFile } from '../engine/projectStorage';
import { mediaKindFromName } from '../engine/mediaImport';
import { isModelSet, loadModel, modelFormatOf, packModelFiles } from '../engine/modelLoader';
import { storeModelFile } from '../engine/modelFiles';
import { extractAudioWaveform } from '../engine/audioSynth';
import { guessAudioRole } from '../engine/audioRole';
import { createSfxWavBlob, SFX_CATALOG } from '../engine/sfxLibrary';
import { dataUrlToBlob } from './utils';
import type { StudioState } from './useStudioState';
import { packProject } from '../engine/projectBundle';
import {
  getGoogleDriveAutoConfig,
  getGoogleDriveRetentionCount,
  googleDriveStatus,
  cleanupGoogleDriveBackups,
  uploadGoogleDriveBackup,
  type GoogleDriveAutoConfig,
  type GoogleDriveAutoInterval,
} from '../engine/googleDrive';

/** Cloud Drive files and the bridges that move media between the Drive, Photo Studio, 3D and the timeline. */
export function useDriveActions(st: StudioState) {
  const {
    setActiveView,
    setPhotoEditorImageUrl,
    commitProject,
    setAssets,
    setActiveScreen,
    setWorkspaceTab,
    setSelectedClipId,
    currentTime,
    showToast,
    audioEngineRef,
    project,
    assets,
  } = st;

  const [driveFiles, setDriveFiles] = useState<DriveFileRecord[]>([]);
  const [autoConfig, setAutoConfig] = useState<GoogleDriveAutoConfig>(() => getGoogleDriveAutoConfig());
  const [lastAutoBackupAt, setLastAutoBackupAt] = useState<number>(() => {
    const raw = Number(localStorage.getItem('venoxal_google_drive_last_backup') || 0);
    return Number.isFinite(raw) ? raw : 0;
  });

  useEffect(() => {
    const onConfig = (event: Event) => {
      const config = (event as CustomEvent<GoogleDriveAutoConfig>).detail;
      if (config) setAutoConfig(config);
    };
    window.addEventListener('venoxal:drive-auto-config', onConfig);
    return () => window.removeEventListener('venoxal:drive-auto-config', onConfig);
  }, []);

  useEffect(() => {
    if (!autoConfig.enabled) return;
    let busy = false;
    let cancelled = false;
    const run = async (reason: 'change' | 'schedule') => {
      if (busy || cancelled) return;
      try {
        busy = true;
        const status = await googleDriveStatus();
        if (!status.connected) return;
        const blob = await packProject(project, assets);
        const name = `${project.title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'project'}.venoxal.zip`;
        await uploadGoogleDriveBackup(name, blob, project.id);
        await cleanupGoogleDriveBackups(getGoogleDriveRetentionCount());
        const now = Date.now();
        localStorage.setItem('venoxal_google_drive_last_backup', String(now));
        setLastAutoBackupAt(now);
        if (reason === 'schedule') showToast(`Automatic Drive backup saved: ${name}`);
      } catch (error) {
        showToast(error instanceof Error ? `Drive auto-backup failed: ${error.message}` : 'Drive auto-backup failed');
      } finally {
        busy = false;
      }
    };

    const interval = window.setInterval(
      () => { void run('schedule'); },
      autoConfig.intervalMinutes * 60_000
    );
    const changeTimer = window.setTimeout(() => { void run('change'); }, 90_000);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      window.clearTimeout(changeTimer);
    };
  }, [autoConfig.enabled, autoConfig.intervalMinutes, project, assets, showToast]);

  // Load persistent Cloud Drive files on boot
  useEffect(() => {
    listDriveFiles().then(setDriveFiles);
  }, []);

  // files saved anywhere in the app (3D models from the timeline too) show up in the Drive list
  useEffect(() => {
    const onFile = (e: Event) => {
      const rec = (e as CustomEvent<DriveFileRecord>).detail;
      setDriveFiles((prev) => [rec, ...prev.filter((f) => f.id !== rec.id)]);
    };
    window.addEventListener('venoxal:drive-file', onFile);
    return () => window.removeEventListener('venoxal:drive-file', onFile);
  }, []);

  /** One 3D model (one file, or a .gltf/.obj with its .bin, .mtl and textures). Throws the real reason if it cannot be shown. */
  const handleUpload3DModelFile = useCallback(async (files: File[]) => storeModelFile(await packModelFiles(files)), []);

  /** Any file: video, photo, sound, or 3D model (one file, or a .gltf/.obj with its parts). Everything is kept on this device. */
  const handleImportFiles = useCallback(
    async (filesArr: File[]) => {
      let saved = 0;
      const oneModel = filesArr.length > 1 && isModelSet(filesArr.map((f) => f.name)) && filesArr.some((f) => !modelFormatOf(f.name));
      if (oneModel) { try { showToast(`Saved "${(await handleUpload3DModelFile(filesArr)).name}" in the Library`); } catch (e) { showToast(e instanceof Error ? e.message : String(e)); } return; }
      for (const file of filesArr) {
        const mime = file.type;
        const kind = mediaKindFromName(file.name, mime);
        if (!kind) {
          if (modelFormatOf(file.name)) await handleUpload3DModelFile([file]).then(() => { saved++; }, (e) => showToast(e instanceof Error ? e.message : String(e)));
          else showToast(`"${file.name}" is not a file the app can use.`);
          continue;
        }
        const category: DriveCategory = kind === 'image' ? 'photo' : kind;
        const formatTag = file.name.split('.').pop()?.toUpperCase() || 'FILE';

        let previewDataUrl: string | undefined;
        if (category === 'photo') {
          previewDataUrl = await new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(file);
          });
        }

        // what kind of sound it is decides the shelf: voice, music or effect
        const sound = category === 'audio' ? await extractAudioWaveform(file, 32).catch(() => null) : null;
        const record: DriveFileRecord = {
          ...(sound ? { durationSec: sound.duration, audioRole: guessAudioRole(file.name, sound.shape) } : {}),
          id: `drv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          category,
          mimeType: mime || 'application/octet-stream',
          sizeBytes: file.size,
          createdAt: Date.now(),
          previewDataUrl,
          formatTag,
        };
        try { await saveDriveFile(record, file); } catch (e) { showToast(e instanceof Error ? e.message : String(e)); continue; }
        saved++;
        setDriveFiles((prev) => [record, ...prev]);
      }
      if (saved) showToast(saved === 1 ? `Saved "${filesArr[0].name}" in the Library` : `Saved ${saved} files in the Library`);
    },
    [handleUpload3DModelFile, showToast]
  );

  const handleSavePhotoDataUrlToDrive = useCallback(
    async (dataUrl: string, filename: string) => {
      if (!dataUrl) return;
      const blob = dataUrlToBlob(dataUrl);
      const record: DriveFileRecord = {
        id: `drv_img_${Date.now()}`,
        name: filename,
        category: 'photo',
        mimeType: 'image/png',
        sizeBytes: blob.size,
        createdAt: Date.now(),
        previewDataUrl: dataUrl,
        formatTag: 'PNG',
      };
      await saveDriveFile(record, blob);
      setDriveFiles((prev) => [record, ...prev]);
      showToast(`Saved "${filename}" in the Library`);
    },
    [showToast]
  );

  const handleSaveAudioBlobToDrive = useCallback(
    async (blob: Blob, filename: string) => {
      const record: DriveFileRecord = {
        id: `drv_aud_${Date.now()}`,
        name: filename,
        category: 'audio',
        mimeType: 'audio/wav',
        sizeBytes: blob.size,
        createdAt: Date.now(),
        formatTag: 'WAV',
      };
      await saveDriveFile(record, blob);
      setDriveFiles((prev) => [record, ...prev]);
      showToast(`Saved "${filename}" in the Library`);
    },
    [showToast]
  );

  const handleSpawnDrive3DAsset = useCallback(
    async (file: DriveFileRecord) => {
      if (file.builtInPropKind) {
        const newProp: Prop3DItem = {
          id: `prop_drv_${Date.now()}`,
          kind: file.builtInPropKind,
          name: file.name.replace(/\.[^.]+$/, ''),
          visible: true,
          x: Number(((Math.random() - 0.5) * 3.6).toFixed(1)),
          y: 0,
          z: Number(((Math.random() - 0.5) * 2.4).toFixed(1)),
          scale: 1,
          rotationY: 0,
          roughness: 0.65,
          metalness: 0.15,
          accentColor: file.builtInPropKind === 'sakura-tree' ? '#F9A8D4' : '#2D6A4F',
        };
        commitProject((p) => ({
          ...p,
          scene3D: { ...p.scene3D, props: [...p.scene3D.props, newProp] },
        }));
        setActiveView('blender-3d');
        showToast(`Spawned "${newProp.name}" in Blender 3D`);
        return;
      }

      const blob = await getDriveFileBlob(file.id);
      if (!blob) {
        showToast('Could not read 3D file from this device');
        return;
      }
      try {
        await loadModel({ driveFileId: file.id, name: file.name });
      } catch (e) {
        showToast(e instanceof Error ? e.message : String(e));
        return;
      }
      const customProp: Prop3DItem = {
        id: `prop_custom_${Date.now()}`,
        kind: 'custom-model',
        name: file.name.replace(/\.[^.]+$/, ''),
        visible: true,
        x: 0,
        y: 0,
        z: 0,
        scale: 1,
        rotationY: 0,
        roughness: 0.5,
        metalness: 0.2,
        accentColor: '#FF4D33',
        customModelFormat: modelFormatOf(file.name) ?? undefined,
        driveFileId: file.id,
      };
      commitProject((p) => ({
        ...p,
        scene3D: { ...p.scene3D, props: [...p.scene3D.props, customProp] },
      }));
      setActiveView('blender-3d');
      showToast(`Loaded "${file.name}" into Blender 3D`);
    },
    [commitProject, showToast]
  );

  const handleOpenDrivePhotoInEditor = useCallback(
    async (file: DriveFileRecord) => {
      if (file.previewDataUrl) {
        setPhotoEditorImageUrl(file.previewDataUrl);
        setActiveView('photo-editor');
        return;
      }
      const blob = await getDriveFileBlob(file.id);
      if (blob) {
        setPhotoEditorImageUrl(URL.createObjectURL(blob));
        setActiveView('photo-editor');
      }
    },
    []
  );

  const handleDownloadDriveFile = useCallback(async (file: DriveFileRecord) => {
    const blob = await getDriveFileBlob(file.id);
    if (!blob) return;
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = file.name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1500);
  }, []);

  const handleDeleteDriveFile = useCallback(
    async (id: string) => {
      await deleteDriveFile(id);
      setDriveFiles((prev) => prev.filter((f) => f.id !== id));
      showToast('File removed from the Library');
    },
    [showToast]
  );

  const handleAddGeneratedAudioToTimeline = useCallback(
    (
      _blob: Blob,
      objectUrl: string,
      name: string,
      duration: number,
      waveform: number[]
    ) => {
      const assetId = `asset_gen_aud_${Date.now()}`;
      const newAsset: MediaAsset = {
        id: assetId,
        name,
        kind: 'audio',
        objectUrl,
        duration,
        waveform,
      };
      audioEngineRef.current?.registerUploadedAudio(assetId, objectUrl);
      setAssets((prev) => ({ ...prev, [assetId]: newAsset }));

      const newClipId = `clip_gen_aud_${Date.now()}`;
      commitProject((prev) => {
        const audioTrack =
          prev.tracks.find((t) => t.type === 'audio') ||
          createTrack('audio', prev.tracks.length + 1);
        const newClip: TimelineClip = {
          id: newClipId,
          trackId: audioTrack.id,
          assetId,
          name,
          kind: 'audio',
          startTime: 0,
          duration,
          mediaOffset: 0,
          sourceDuration: duration,
          speed: 1,
          speedCurvePreset: 'Linear',
          speedCurve: [...SPEED_CURVE_PRESETS.Linear],
          opacity: 1,
          blendMode: 'source-over',
          volume: 0.9,
          muted: false,
          fadeIn: 0.25,
          fadeOut: 0.4,
          transitionIn: 'none',
          transitionOut: 'none',
          transitionDuration: 0,
          keyframes: [],
          waveform,
        };
        const exists = prev.tracks.some((t) => t.id === audioTrack.id);
        const tracks = exists
          ? prev.tracks.map((t) =>
              t.id === audioTrack.id ? { ...t, subtitle: name, clips: [...t.clips, newClip] } : t
            )
          : [...prev.tracks, { ...audioTrack, clips: [newClip] }];
        return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
      });
      setSelectedClipId(newClipId);
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveView('video-editor');
      showToast(`Added "${name}" to Video Timeline`);
    },
    [commitProject, showToast]
  );

  const handleAddSfxToTimeline = useCallback(
    (sfxId: string) => {
      const meta = SFX_CATALOG.find((s) => s.id === sfxId) || SFX_CATALOG[0];
      const wav = createSfxWavBlob(meta.id);
      const assetId = `asset_sfx_${meta.id}_${Date.now()}`;
      const newAsset: MediaAsset = {
        id: assetId,
        name: meta.name,
        kind: 'audio',
        objectUrl: wav.objectUrl,
        duration: wav.durationSec,
        waveform: wav.waveform,
      };
      audioEngineRef.current?.registerUploadedAudio(assetId, wav.objectUrl);
      setAssets((prev) => ({ ...prev, [assetId]: newAsset }));

      const newClipId = `clip_sfx_${Date.now()}`;
      const clipDuration = Math.max(0.8, Number(wav.durationSec.toFixed(2)));
      commitProject((prev) => {
        const audioTrack =
          prev.tracks.find((t) => t.type === 'audio') ||
          createTrack('audio', prev.tracks.length + 1);
        const newClip: TimelineClip = {
          id: newClipId,
          trackId: audioTrack.id,
          assetId,
          name: `SFX · ${meta.name}`,
          kind: 'audio',
          startTime: Number(currentTime.toFixed(2)),
          duration: clipDuration,
          mediaOffset: 0,
          sourceDuration: clipDuration,
          speed: 1,
          speedCurvePreset: 'Linear',
          speedCurve: [...SPEED_CURVE_PRESETS.Linear],
          opacity: 1,
          blendMode: 'source-over',
          volume: 0.95,
          muted: false,
          fadeIn: 0.05,
          fadeOut: 0.1,
          transitionIn: 'none',
          transitionOut: 'none',
          transitionDuration: 0,
          keyframes: [],
          waveform: wav.waveform,
        };
        const exists = prev.tracks.some((t) => t.id === audioTrack.id);
        const tracks = exists
          ? prev.tracks.map((t) =>
              t.id === audioTrack.id ? { ...t, subtitle: meta.name, clips: [...t.clips, newClip] } : t
            )
          : [...prev.tracks, { ...audioTrack, clips: [newClip] }];
        return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
      });
      setSelectedClipId(newClipId);
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveView('video-editor');
      showToast(`Added SFX "${meta.name}" to Audio track`);
    },
    [commitProject, currentTime, showToast]
  );

  return {
    driveFiles,
    googleDriveAutoConfig: autoConfig,
    googleDriveLastAutoBackupAt: lastAutoBackupAt,
    handleUpload3DModelFile,
    handleImportFiles,
    handleSavePhotoDataUrlToDrive,
    handleSaveAudioBlobToDrive,
    handleSpawnDrive3DAsset,
    handleOpenDrivePhotoInEditor,
    handleDownloadDriveFile,
    handleDeleteDriveFile,
    handleAddGeneratedAudioToTimeline,
    handleAddSfxToTimeline,
  };
}
