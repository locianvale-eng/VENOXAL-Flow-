import { useCallback, useEffect, useState } from 'react';
import type { DriveCategory, DriveFileRecord, MediaAsset, Prop3DItem, TimelineClip } from '../types/studio';
import { computeProjectDuration, createTrack, SPEED_CURVE_PRESETS } from '../engine/timelineEngine';
import { deleteDriveFile, getDriveFileBlob, listDriveFiles, saveDriveFile } from '../engine/projectStorage';
import { createSfxWavBlob, SFX_CATALOG } from '../engine/sfxLibrary';
import { dataUrlToBlob } from './utils';
import type { StudioState } from './useStudioState';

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
  } = st;

  const [driveFiles, setDriveFiles] = useState<DriveFileRecord[]>([]);

  // Load persistent Cloud Drive files on boot
  useEffect(() => {
    listDriveFiles().then(setDriveFiles);
  }, []);

  const handleUpload3DModelFile = useCallback(
    async (file: File) => {
      const lower = file.name.toLowerCase();
      const format: 'glb' | 'gltf' | 'obj' = lower.endsWith('.obj')
        ? 'obj'
        : lower.endsWith('.gltf')
          ? 'gltf'
          : 'glb';

      const record: DriveFileRecord = {
        id: `drv_3d_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        name: file.name,
        category: '3d-model',
        mimeType: file.type || 'model/gltf-binary',
        sizeBytes: file.size,
        createdAt: Date.now(),
        formatTag: format.toUpperCase(),
      };
      await saveDriveFile(record, file);
      setDriveFiles((prev) => [record, ...prev]);
      showToast(`Saved "${file.name}" to Cloud Drive & spawned in 3D`);
      return {
        url: URL.createObjectURL(file),
        format,
        driveFileId: record.id,
      };
    },
    [showToast]
  );

  const handleUploadDriveMediaFiles = useCallback(
    async (fileList: FileList) => {
      const filesArr = Array.from(fileList);
      for (const file of filesArr) {
        const mime = file.type;
        let category: DriveCategory = 'photo';
        let formatTag = file.name.split('.').pop()?.toUpperCase() || 'FILE';
        if (mime.startsWith('video/')) category = 'video';
        else if (mime.startsWith('audio/')) category = 'audio';
        else if (mime.startsWith('image/')) category = 'photo';

        let previewDataUrl: string | undefined;
        if (category === 'photo') {
          previewDataUrl = await new Promise<string | undefined>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : undefined);
            reader.onerror = () => resolve(undefined);
            reader.readAsDataURL(file);
          });
        }

        const record: DriveFileRecord = {
          id: `drv_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: file.name,
          category,
          mimeType: mime || 'application/octet-stream',
          sizeBytes: file.size,
          createdAt: Date.now(),
          previewDataUrl,
          formatTag,
        };
        await saveDriveFile(record, file);
        setDriveFiles((prev) => [record, ...prev]);
      }
      showToast(`Uploaded ${filesArr.length} file${filesArr.length > 1 ? 's' : ''} to Cloud Drive`);
    },
    [showToast]
  );

  const handleUploadDrive3DFiles = useCallback(
    async (fileList: FileList) => {
      const filesArr = Array.from(fileList);
      for (const file of filesArr) {
        await handleUpload3DModelFile(file);
      }
    },
    [handleUpload3DModelFile]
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
      showToast(`Saved "${filename}" to Cloud Drive`);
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
      showToast(`Saved "${filename}" to Cloud Drive`);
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
        showToast('Could not read 3D file from local Drive vault');
        return;
      }
      const lower = file.name.toLowerCase();
      const format: 'glb' | 'gltf' | 'obj' = lower.endsWith('.obj')
        ? 'obj'
        : lower.endsWith('.gltf')
          ? 'gltf'
          : 'glb';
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
        customModelUrl: URL.createObjectURL(blob),
        customModelFormat: format,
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
      showToast('File removed from Cloud Drive');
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
    handleUpload3DModelFile,
    handleUploadDriveMediaFiles,
    handleUploadDrive3DFiles,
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
