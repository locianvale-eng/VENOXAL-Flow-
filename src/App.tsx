import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Film,
  HardDrive,
  Home,
  Palette,
  Puzzle,
  Sparkles,
  Wrench,
} from 'lucide-react';
import type {
  ActiveScreen,
  AppView,
  AspectRatioOption,
  BottomToolId,
  ChromaKeySettings,
  ColorAdjustments,
  DriveCategory,
  DriveFileRecord,
  ExportSettings,
  FiltersSubTab,
  FrameRateOption,
  MediaAsset,
  PluginItem,
  ProceduralAudioStyle,
  ProjectCategory,
  ProjectPreferences,
  Prop3DItem,
  SaveStatus,
  Scene3DState,
  SpeedCurvePoint,
  StudioProject,
  TextStyle,
  TimelineClip,
  TrackType,
  VFXEffects,
  WorkspaceTab,
} from './types/studio';
import { createInitialAssets, createInitialProject } from './engine/initialProject';
import {
  computeProjectDuration,
  createHistory,
  createTrack,
  duplicateClip,
  findClipById,
  moveClip,
  pushHistory,
  redoHistory,
  SPEED_CURVE_PRESETS,
  splitClipAtTime,
  splitClipOnBeats,
  trimClip,
  trimClipEdgeToPlayhead,
  undoHistory,
  updateClipInProject,
} from './engine/timelineEngine';
import {
  DEFAULT_ADJUSTMENTS,
  DEFAULT_CHROMA_KEY,
  DEFAULT_EFFECTS,
  FILTER_PRESETS,
} from './engine/colorGrading';
import {
  createMediaElementCache,
  extractVideoThumbnails,
} from './engine/canvasCompositor';
import { extractAudioWaveform, StudioAudioEngine } from './engine/audioSynth';
import {
  deleteDriveFile,
  getDriveFileBlob,
  hydrateProject,
  listDriveFiles,
  loadAllProjects,
  loadPlugins,
  saveDriveFile,
  savePlugins,
  saveProjectLocally,
  saveProjectsListSync,
} from './engine/projectStorage';
import { TopHeader } from './components/TopHeader';
import { PreviewCanvas } from './components/PreviewCanvas';
import { TimelinePanel } from './components/TimelinePanel';
import { BottomToolbar } from './components/BottomToolbar';
import { FiltersGradingPanel } from './components/FiltersGradingPanel';
import { ToolContextDrawer } from './components/ToolContextDrawer';
import { ExportSettingsScreen } from './components/ExportSettingsScreen';
import { AIDirectorAction, WorkspaceViews } from './components/WorkspaceViews';
import { useClaudeBridge } from './engine/useClaudeBridge';
import { ThreeSceneStage } from './components/ThreeSceneStage';
import { HomeDashboard } from './components/HomeDashboard';
import { PhotoEditorView, PhotoEditorTab } from './components/PhotoEditorView';
import { ToolsHubView, ToolsSubTab } from './components/ToolsHubView';
import { CloudDriveView } from './components/CloudDriveView';
import { PluginsHubView } from './components/PluginsHubView';
import { createSfxWavBlob, SFX_CATALOG } from './engine/sfxLibrary';

const WORKSPACE_TABS: Array<{ id: WorkspaceTab; label: string }> = [
  { id: 'scene', label: 'Scene' },
  { id: 'composite', label: 'Composite' },
  { id: 'timeline', label: 'Timeline' },
  { id: 'ai-director', label: 'AI Director' },
  { id: '3d-assets', label: '3D Assets' },
];

const BUILTIN_AUDIO_ASSET_BY_STYLE: Record<ProceduralAudioStyle, string> = {
  'shrine-koto': 'asset_audio_bgm',
  'lofi-beat': 'asset_audio_lofi',
  'taiko-hit': 'asset_sfx_taiko',
  'wind-chime': 'asset_sfx_chime',
};

function dataUrlToBlob(dataUrl: string): Blob {
  const parts = dataUrl.split(',');
  const mime = parts[0].match(/:(.*?);/)?.[1] || 'image/png';
  const binary = atob(parts[1] || '');
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
}

export default function App() {
  // Multi-project library & top-level creative suite view
  const [projects, setProjects] = useState<StudioProject[]>(() => loadAllProjects());
  const [activeView, setActiveView] = useState<AppView>('home');
  const [toolsSubTab, setToolsSubTab] = useState<ToolsSubTab>('all');
  const [photoEditorImageUrl, setPhotoEditorImageUrl] = useState<string | null>(null);
  const [photoEditorTab, setPhotoEditorTab] = useState<PhotoEditorTab>('filters');
  const [homeTheme, setHomeTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('venoxal_home_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const handleToggleHomeTheme = useCallback(() => {
    setHomeTheme((prev) => {
      const next = prev === 'light' ? 'dark' : 'light';
      try {
        localStorage.setItem('venoxal_home_theme', next);
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  }, []);

  const handleOpenPhotoTool = useCallback((tab: PhotoEditorTab) => {
    setPhotoEditorTab(tab);
    setActiveView('photo-editor');
  }, []);

  const [history, setHistory] = useState(() => {
    const initialList = loadAllProjects();
    return createHistory<StudioProject>(initialList[0] || createInitialProject());
  });
  const project = history.present;

  const [driveFiles, setDriveFiles] = useState<DriveFileRecord[]>([]);
  const [plugins, setPlugins] = useState<PluginItem[]>(() => loadPlugins());

  const [assets, setAssets] = useState<Record<string, MediaAsset>>(() => createInitialAssets());
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('editor');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('timeline');
  const [filtersSubTab, setFiltersSubTab] = useState<FiltersSubTab>('adjust');
  const [activeTool, setActiveTool] = useState<BottomToolId | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>('clip_main_shrine');

  // Playback state
  const [currentTime, setCurrentTime] = useState<number>(3.5);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [isLooping, setIsLooping] = useState<boolean>(true);
  const [isMuted, setIsMuted] = useState<boolean>(false);
  const [masterVolume, setMasterVolume] = useState<number>(0.85);
  const [audioLevel, setAudioLevel] = useState<number>(0.55);
  const [zoom, setZoom] = useState<number>(56);

  // Toast / status feedback
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({
    state: 'saved',
    label: 'Saved to Cloud',
    lastSavedAt: Date.now(),
  });
  const [notice, setNotice] = useState<string | null>(null);

  const mediaCacheRef = useRef(createMediaElementCache());
  const audioEngineRef = useRef<StudioAudioEngine | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingUploadModeRef = useRef<'auto' | 'overlay' | 'audio'>('auto');
  const preGradingSnapshotRef = useRef<StudioProject | null>(null);
  const gestureSnapshotRef = useRef<StudioProject | null>(null);

  if (!audioEngineRef.current) {
    audioEngineRef.current = new StudioAudioEngine();
  }

  const showToast = useCallback((msg: string) => {
    setNotice(msg);
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 2600);
    return () => clearTimeout(t);
  }, [notice]);

  // Load persistent Cloud Drive files on boot
  useEffect(() => {
    listDriveFiles().then(setDriveFiles);
  }, []);

  // Stop playback when leaving Video Editor
  useEffect(() => {
    if (activeView !== 'video-editor' && isPlaying) {
      setIsPlaying(false);
    }
  }, [activeView, isPlaying]);

  // Commit state change onto Undo/Redo stack
  const commitProject = useCallback((updater: (prev: StudioProject) => StudioProject) => {
    setHistory((prev) => {
      const next = updater(prev.present);
      return pushHistory(prev, { ...next, updatedAt: Date.now() });
    });
  }, []);

  // Silent live update (for continuous slider/drag moves without spamming undo history)
  const liveUpdateProject = useCallback((updater: (prev: StudioProject) => StudioProject) => {
    setHistory((prev) => ({
      ...prev,
      present: { ...updater(prev.present), updatedAt: Date.now() },
    }));
  }, []);

  const beginGesture = useCallback(() => {
    setHistory((prev) => {
      gestureSnapshotRef.current = prev.present;
      return prev;
    });
  }, []);

  const commitGesture = useCallback(() => {
    const snap = gestureSnapshotRef.current;
    if (!snap) return;
    gestureSnapshotRef.current = null;
    setHistory((prev) => ({
      past: [...prev.past, snap].slice(-50),
      present: prev.present,
      future: [],
    }));
  }, []);

  const handleUndo = useCallback(() => {
    setHistory((h) => undoHistory(h));
  }, []);

  const handleRedo = useCallback(() => {
    setHistory((h) => redoHistory(h));
  }, []);

  const addAssetFromClaude = useCallback((asset: MediaAsset) => {
    if (asset.kind === 'audio' && asset.objectUrl) {
      audioEngineRef.current?.registerUploadedAudio(asset.id, asset.objectUrl);
    }
    setAssets((prev) => ({ ...prev, [asset.id]: asset }));
  }, []);

  // Claude can drive this tab through the app server's MCP endpoint (/mcp).
  useClaudeBridge({
    project,
    assets,
    mediaCache: mediaCacheRef.current,
    canUndo: history.past.length > 0,
    canRedo: history.future.length > 0,
    commitProject,
    undo: handleUndo,
    redo: handleRedo,
    notify: showToast,
    addAsset: addAssetFromClaude,
  });

  // Sync active project into projects list and auto-save to localStorage & IndexedDB
  useEffect(() => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === project.id);
      return exists
        ? prev.map((p) => (p.id === project.id ? project : p))
        : [project, ...prev];
    });

    if (!project.preferences.autoSave) {
      setSaveStatus({ state: 'unsaved', label: 'Auto-Save Off', lastSavedAt: Date.now() });
      return;
    }
    setSaveStatus((prev) => ({ ...prev, state: 'saving', label: 'Saving...' }));
    const timer = setTimeout(() => {
      saveProjectLocally(project).then(() => {
        setSaveStatus({ state: 'saved', label: 'Saved to Cloud', lastSavedAt: Date.now() });
      });
    }, 450);
    return () => clearTimeout(timer);
  }, [project]);

  // Keep AudioEngine volume synced
  useEffect(() => {
    audioEngineRef.current?.setVolume(masterVolume, isMuted);
  }, [masterVolume, isMuted]);

  // Main requestAnimationFrame playback loop (Video Editor)
  useEffect(() => {
    if (!isPlaying || activeView !== 'video-editor') {
      audioEngineRef.current?.stop();
      setAudioLevel(isMuted ? 0 : 0.45);
      return;
    }

    audioEngineRef.current?.start();
    let rafId = 0;
    let lastTs = performance.now();

    const step = (now: number) => {
      const dt = Math.min(0.1, (now - lastTs) / 1000);
      lastTs = now;

      setCurrentTime((prev) => {
        let next = prev + dt;
        if (next >= project.duration) {
          if (isLooping) {
            next = 0;
          } else {
            setIsPlaying(false);
            return project.duration;
          }
        }

        const activeAudio: Array<{
          assetId?: string;
          isProcedural: boolean;
          audioStyle?: ProceduralAudioStyle;
          clipLocalTime: number;
          clipDuration: number;
          volume: number;
          muted: boolean;
          fadeIn: number;
          fadeOut: number;
          speed: number;
        }> = [];
        for (const tr of project.tracks) {
          if (tr.type !== 'audio' || !tr.visible) continue;
          for (const c of tr.clips) {
            if (next >= c.startTime && next <= c.startTime + c.duration) {
              const asset = c.assetId ? assets[c.assetId] : undefined;
              activeAudio.push({
                assetId: c.assetId,
                isProcedural: !asset || asset.kind === 'procedural-audio',
                audioStyle: asset?.audioStyle || 'shrine-koto',
                clipLocalTime: (next - c.startTime) * c.speed + c.mediaOffset,
                clipDuration: c.duration,
                volume: c.volume,
                muted: c.muted || Boolean(tr.muted),
                fadeIn: c.fadeIn,
                fadeOut: c.fadeOut,
                speed: c.speed,
              });
            }
          }
        }
        const level = audioEngineRef.current?.tick(next, activeAudio) ?? 0;
        setAudioLevel(level);
        return next;
      });

      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => {
      cancelAnimationFrame(rafId);
    };
  }, [isPlaying, activeView, isLooping, project.duration, project.tracks, assets, isMuted]);

  const selectedClip = useMemo(() => {
    const direct = findClipById(project, selectedClipId);
    if (direct) return direct;
    return project.tracks.find((t) => t.clips.length > 0)?.clips[0] ?? null;
  }, [project, selectedClipId]);

  // ============================================================================
  // MULTI-PROJECT & NAVIGATION HANDLERS
  // ============================================================================

  const handleNavigate = useCallback((view: AppView, tab?: ToolsSubTab) => {
    if (tab) setToolsSubTab(tab);
    setActiveScreen('editor');
    setActiveTool(null);
    setActiveView(view);
  }, []);

  const handleOpenProject = useCallback(
    (projectId: string, preferredView?: AppView) => {
      const target = projects.find((p) => p.id === projectId);
      if (!target) return;
      setHistory(createHistory(hydrateProject(target)));
      const firstClip = target.tracks.find((t) => t.clips.length > 0)?.clips[0] || null;
      setSelectedClipId(firstClip?.id || null);
      setCurrentTime(Math.min(3.5, target.duration * 0.25));
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveTool(null);
      setActiveView(preferredView || (target.category === '3d' ? 'blender-3d' : 'video-editor'));
    },
    [projects]
  );

  const handleCreateProject = useCallback(
    (opts: {
      title: string;
      category: ProjectCategory;
      aspectRatio: AspectRatioOption;
      frameRate: FrameRateOption;
    }) => {
      if (opts.category === 'photo') {
        setPhotoEditorImageUrl(null);
        setActiveView('photo-editor');
        showToast(`Opened Photo Studio: ${opts.title}`);
        return;
      }

      const base = hydrateProject(createInitialProject());
      const newProj: StudioProject = {
        ...base,
        id: `proj_${Date.now()}`,
        title: opts.title,
        category: opts.category,
        exportSettings: {
          ...base.exportSettings,
          aspectRatio: opts.aspectRatio,
          frameRate: opts.frameRate,
        },
        scene3D:
          opts.category === '3d'
            ? {
                ...base.scene3D,
                lightingMood: 'misty-dawn',
                showGrid: true,
                showAxes: true,
                props: [
                  ...base.scene3D.props,
                  {
                    id: `prop_tree_${Date.now()}`,
                    kind: 'sakura-tree',
                    name: 'Sakura Tree',
                    visible: true,
                    x: -2.8,
                    y: 0,
                    z: -1.4,
                    scale: 1.1,
                    rotationY: 15,
                    roughness: 0.72,
                    metalness: 0.05,
                    accentColor: '#F9A8D4',
                  },
                ],
              }
            : base.scene3D,
        updatedAt: Date.now(),
      };

      const nextList = [newProj, ...projects];
      setProjects(nextList);
      saveProjectsListSync(nextList);
      setHistory(createHistory(newProj));
      setSelectedClipId(newProj.tracks[0]?.clips[0]?.id || null);
      setCurrentTime(2.0);
      setActiveScreen('editor');
      setWorkspaceTab('timeline');
      setActiveTool(null);
      setActiveView(opts.category === '3d' ? 'blender-3d' : 'video-editor');
      showToast(`Created "${newProj.title}"`);
    },
    [projects, showToast]
  );

  const handleDuplicateProject = useCallback(
    (projectId: string) => {
      const orig = projects.find((p) => p.id === projectId);
      if (!orig) return;
      const copy: StudioProject = {
        ...hydrateProject(orig),
        id: `proj_${Date.now()}`,
        title: `${orig.title}_Copy`,
        updatedAt: Date.now(),
      };
      const next = [copy, ...projects];
      setProjects(next);
      saveProjectsListSync(next);
      showToast(`Duplicated "${orig.title}"`);
    },
    [projects, showToast]
  );

  const handleDeleteProject = useCallback(
    (projectId: string) => {
      if (projects.length <= 1) return;
      const next = projects.filter((p) => p.id !== projectId);
      setProjects(next);
      saveProjectsListSync(next);
      if (project.id === projectId && next[0]) {
        setHistory(createHistory(next[0]));
      }
      showToast('Project deleted');
    },
    [projects, project.id, showToast]
  );

  // ============================================================================
  // CLOUD DRIVE & CROSS-APP MEDIA BRIDGES
  // ============================================================================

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

  // ============================================================================
  // VIDEO EDITOR TIMELINE & TOOL HANDLERS
  // ============================================================================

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

  const handleRunAIDirectorAction = useCallback(
    (action: AIDirectorAction, aspect?: AspectRatioOption) => {
      if (action === 'beat-cut') {
        commitProject((prev) => {
          const videoTrack = prev.tracks.find((t) => t.type === 'video' && !t.locked);
          if (!videoTrack || videoTrack.clips.length === 0) return prev;
          const primary = videoTrack.clips[0];
          const sliced = splitClipOnBeats(primary, 3.0);
          const tracks = prev.tracks.map((tr) =>
            tr.id === videoTrack.id
              ? { ...tr, clips: [...sliced, ...videoTrack.clips.slice(1)] }
              : tr
          );
          return { ...prev, tracks };
        });
        setActiveView('video-editor');
        setWorkspaceTab('timeline');
        showToast('Auto Beat-Cut applied every 3.0s');
        return;
      }

      if (action === 'auto-captions') {
        const captions = [
          { start: 0.5, dur: 3.8, text: 'At dusk, the shrine awakens.' },
          { start: 4.6, dur: 3.8, text: 'Blossoms drift on the mountain wind.' },
          { start: 8.8, dur: 4.0, text: 'Steel meets silence beneath the gate.' },
          { start: 13.2, dur: 4.2, text: 'Venoxal Studio · Director Cut' },
        ];
        commitProject((prev) => {
          const textTrack =
            prev.tracks.find((t) => t.type === 'text') ||
            createTrack('text', prev.tracks.length + 1);
          const newClips: TimelineClip[] = captions.map((cap, idx) => ({
            id: `clip_autocap_${Date.now()}_${idx}`,
            trackId: textTrack.id,
            name: cap.text.slice(0, 18),
            kind: 'text',
            startTime: cap.start,
            duration: cap.dur,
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
              content: cap.text,
              fontFamily: 'Plus Jakarta Sans',
              fontSize: 36,
              color: '#FFFFFF',
              backgroundColor: 'rgba(15, 17, 21, 0.65)',
              x: 50,
              y: 84,
              animation: 'slide-up',
            },
          }));
          const exists = prev.tracks.some((t) => t.id === textTrack.id);
          const tracks = exists
            ? prev.tracks.map((t) => (t.id === textTrack.id ? { ...t, clips: newClips } : t))
            : [...prev.tracks, { ...textTrack, clips: newClips }];
          return { ...prev, tracks, duration: computeProjectDuration(tracks, prev.duration) };
        });
        setWorkspaceTab('timeline');
        showToast('Generated 4 timed cinematic captions');
        return;
      }

      if (action === 'camera-pan') {
        commitProject((prev) => {
          const tracks = prev.tracks.map((tr) => {
            if (tr.type === 'camera') {
              return {
                ...tr,
                cameraNodes: [
                  { id: `cn_ai_0_${Date.now()}`, time: 0, value: 0.25 },
                  { id: `cn_ai_1_${Date.now()}`, time: 4.5, value: 0.78 },
                  { id: `cn_ai_2_${Date.now()}`, time: 9.0, value: 0.42 },
                  { id: `cn_ai_3_${Date.now()}`, time: 13.5, value: 0.85 },
                  { id: `cn_ai_4_${Date.now()}`, time: 18.0, value: 0.5 },
                ],
              };
            }
            if (tr.type === 'video' && tr.clips[0]) {
              const first = tr.clips[0];
              const updated: TimelineClip = {
                ...first,
                keyframes: [
                  { id: `kf_ai_0`, time: 0, x: -3, y: 0, scale: 1.0, rotation: 0, opacity: 1 },
                  { id: `kf_ai_1`, time: first.duration * 0.5, x: 2, y: -1, scale: 1.12, rotation: 0.8, opacity: 1 },
                  { id: `kf_ai_2`, time: first.duration, x: 0, y: 0, scale: 1.04, rotation: 0, opacity: 1 },
                ],
              };
              return { ...tr, clips: [updated, ...tr.clips.slice(1)] };
            }
            return tr;
          });
          return { ...prev, tracks };
        });
        setWorkspaceTab('timeline');
        showToast('Applied dynamic camera pan & zoom curve');
        return;
      }

      if (action === 'auto-grade') {
        const golden = FILTER_PRESETS.find((f) => f.id === 'golden-dusk') || FILTER_PRESETS[1];
        commitProject((prev) => ({
          ...prev,
          activeFilterPreset: golden.id,
          filterIntensity: 90,
          adjustments: { ...golden.adjustments },
          effects: { ...prev.effects, glow: 18, vignette: 24 },
        }));
        showToast('Applied Auto Cinematic Golden Dusk grade');
        return;
      }

      if (action === 'reframe' && aspect) {
        commitProject((prev) => ({
          ...prev,
          exportSettings: { ...prev.exportSettings, aspectRatio: aspect },
        }));
        showToast(`Reframed canvas to ${aspect}`);
      }
    },
    [commitProject, showToast]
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

  // Global toast overlay shared across every view
  const toastNode = notice ? (
    <div
      role="status"
      aria-live="polite"
      className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] px-4 py-2 rounded-xl bg-[#1C202B] border border-[#FF4D33]/60 text-xs font-semibold text-white shadow-2xl pointer-events-none"
    >
      {notice}
    </div>
  ) : null;

  // ============================================================================
  // DEDICATED VIEW: PHOTO EDITING STUDIO
  // ============================================================================
  if (activeView === 'photo-editor') {
    return (
      <>
        <PhotoEditorView
          initialImageUrl={photoEditorImageUrl}
          initialTab={photoEditorTab}
          onBack={() => setActiveView('home')}
          onSaveToDrive={handleSavePhotoDataUrlToDrive}
          onSendToVideo={(dataUrl, name) =>
            handleCaptureImageToTimeline(dataUrl, `${name}_Photo`, 'overlay')
          }
        />
        {toastNode}
      </>
    );
  }

  // ============================================================================
  // DEDICATED VIEW: BLENDER 3D STUDIO (Full Viewport)
  // ============================================================================
  if (activeView === 'blender-3d') {
    return (
      <div
        data-testid="blender-3d-view"
        className="h-[100dvh] w-full flex flex-col bg-[#090A0E] text-white overflow-hidden"
      >
        <header className="shrink-0 bg-[#111319] border-b border-[#222631] px-3 sm:px-5 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={() => setActiveView('home')}
              aria-label="Back to Home"
              className="h-9 w-9 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] flex items-center justify-center text-white shrink-0"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-sm sm:text-base font-bold text-white flex items-center gap-1.5 truncate">
                <Box className="w-4 h-4 text-[#FF4D33] shrink-0" />
                <span className="truncate">Blender 3D Studio · {project.title}</span>
              </div>
              <p className="text-[11px] text-[#8E95A5] truncate">
                Wireframe / Solid / Rendered · 3D Trees · .GLB/.GLTF/.OBJ Import
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveView('cloud-drive')}
              className="h-9 px-3 rounded-xl bg-[#181B23] hover:bg-[#232834] border border-[#262A34] text-xs font-semibold text-white hidden sm:flex items-center gap-1.5"
            >
              <HardDrive className="w-3.5 h-3.5 text-[#38BDF8]" />
              <span>3D Drive Vault</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setActiveScreen('editor');
                setWorkspaceTab('timeline');
                setActiveView('video-editor');
              }}
              className="h-9 px-3.5 rounded-xl bg-[#FF4D33] hover:bg-[#FF624A] text-xs font-bold text-white flex items-center gap-1.5"
            >
              <Film className="w-3.5 h-3.5" />
              <span>Video Timeline</span>
            </button>
          </div>
        </header>

        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <ThreeSceneStage
            mode="blender"
            scene3D={project.scene3D}
            onUpdateScene3D={(scene3D: Scene3DState) =>
              liveUpdateProject((p) => ({ ...p, scene3D }))
            }
            onCaptureToTimeline={handleCaptureImageToTimeline}
            onUpload3DModelFile={handleUpload3DModelFile}
          />
        </div>
        {toastNode}
      </div>
    );
  }

  // ============================================================================
  // DEDICATED VIEW: VIDEO EDITOR (CapCut + Premiere Pro Multi-Track Studio)
  // ============================================================================
  if (activeView === 'video-editor') {
    if (activeScreen === 'export') {
      return (
        <>
          <ExportSettingsScreen
            project={project}
            assets={assets}
            mediaCache={mediaCacheRef.current}
            onBack={() => setActiveScreen('editor')}
            onUpdateExportSettings={(exportSettings: ExportSettings) =>
              commitProject((p) => ({ ...p, exportSettings }))
            }
            onUpdatePreferences={(preferences: ProjectPreferences) =>
              commitProject((p) => ({ ...p, preferences }))
            }
            onResetDefaults={() => {
              const fresh = createInitialProject();
              commitProject((p) => ({
                ...p,
                exportSettings: fresh.exportSettings,
                preferences: fresh.preferences,
              }));
              showToast('Export settings reset to defaults');
            }}
          />
          {toastNode}
        </>
      );
    }

    return (
      <div
        data-testid="video-editor-view"
        className="h-[100dvh] w-full flex flex-col bg-[#0F1115] text-white overflow-hidden relative"
      >
        <input
          ref={fileInputRef}
          type="file"
          multiple
          accept="video/mp4,video/webm,video/quicktime,image/png,image/jpeg,image/webp,audio/mpeg,audio/wav,audio/ogg,audio/mp4"
          onChange={handleFileChange}
          className="hidden"
          aria-hidden="true"
        />

        <TopHeader
          title={project.title}
          onTitleChange={(title) => commitProject((p) => ({ ...p, title }))}
          canUndo={history.past.length > 0}
          canRedo={history.future.length > 0}
          onUndo={handleUndo}
          onRedo={handleRedo}
          saveStatus={saveStatus}
          activeScreen={activeScreen}
          onBack={() => {
            if (activeScreen === 'filters') {
              setActiveScreen('editor');
              setActiveTool(null);
            } else {
              setIsPlaying(false);
              setActiveView('home');
            }
          }}
          onOpenSettings={() => setActiveScreen('export')}
          onOpenExport={() => setActiveScreen('export')}
        />

        <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
          <div
            className={`flex flex-col min-h-0 overflow-hidden ${
              activeScreen === 'filters'
                ? 'shrink-0 lg:flex-1 lg:border-r lg:border-[#222631]'
                : 'flex-1'
            }`}
          >
            <PreviewCanvas
              project={project}
              assets={assets}
              mediaCache={mediaCacheRef.current}
              currentTime={currentTime}
              isPlaying={isPlaying}
              isLooping={isLooping}
              isMuted={isMuted}
              masterVolume={masterVolume}
              audioLevel={audioLevel}
              compact={activeScreen === 'filters'}
              selectedClipId={selectedClipId}
              onSelectClip={(id) => setSelectedClipId(id)}
              onOpenTextTool={() => {
                setActiveScreen('editor');
                setWorkspaceTab('timeline');
                setActiveTool('text');
              }}
              onUpdateClip={(clipId, updater, commit) => {
                if (commit) {
                  commitProject((p) => updateClipInProject(p, clipId, updater));
                } else {
                  liveUpdateProject((p) => updateClipInProject(p, clipId, updater));
                }
              }}
              onDeleteClip={handleDeleteClip}
              onDuplicateClip={handleDuplicateClip}
              onTogglePlay={() => setIsPlaying((p) => !p)}
              onSkipToStart={() => setCurrentTime(0)}
              onNextFrame={() =>
                setCurrentTime((t) =>
                  Math.min(project.duration, t + 1 / project.exportSettings.frameRate)
                )
              }
              onStepForward={() => setCurrentTime((t) => Math.min(project.duration, t + 1))}
              onToggleLoop={() => setIsLooping((l) => !l)}
              onToggleMute={() => setIsMuted((m) => !m)}
              onVolumeChange={(v) => {
                setMasterVolume(v);
                if (v > 0 && isMuted) setIsMuted(false);
              }}
              onSeek={(t) => setCurrentTime(Math.max(0, Math.min(project.duration, t)))}
            />

            <div
              className={`flex-1 min-h-0 flex-col overflow-hidden ${
                activeScreen === 'filters' ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <div
                role="tablist"
                aria-label="Studio workspace tabs"
                className="shrink-0 flex items-center justify-between lg:justify-start lg:gap-4 px-2 sm:px-5 border-y border-[#222631] bg-[#12141A] overflow-x-auto no-scrollbar"
              >
                {WORKSPACE_TABS.map((tab) => {
                  const active = workspaceTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      role="tab"
                      type="button"
                      aria-selected={active}
                      onClick={() => setWorkspaceTab(tab.id)}
                      className={`relative px-2.5 sm:px-3.5 py-2.5 text-xs sm:text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors ${
                        active ? 'text-white' : 'text-[#8E95A5] hover:text-[#CBD5E1]'
                      }`}
                    >
                      {tab.label}
                      {active && (
                        <>
                          <span className="absolute left-1 right-1 bottom-0 h-[2px] bg-[#FF4D33] rounded-full" />
                          <span className="absolute left-1/2 -translate-x-1/2 bottom-[2px] w-1.5 h-1.5 rounded-full bg-[#FF4D33]" />
                        </>
                      )}
                    </button>
                  );
                })}
              </div>

              {workspaceTab === 'timeline' ? (
                <TimelinePanel
                  project={project}
                  assets={assets}
                  currentTime={currentTime}
                  selectedClipId={selectedClipId}
                  zoom={zoom}
                  onZoomChange={setZoom}
                  onSeek={(t) => setCurrentTime(t)}
                  onSelectClip={setSelectedClipId}
                  onToggleTrackLock={(trackId) =>
                    commitProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id === trackId ? { ...tr, locked: !tr.locked } : tr
                      ),
                    }))
                  }
                  onToggleTrackVisibility={(trackId) =>
                    commitProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id === trackId ? { ...tr, visible: !tr.visible } : tr
                      ),
                    }))
                  }
                  onToggleClipMute={(clipId) =>
                    commitProject((p) =>
                      updateClipInProject(p, clipId, (c) => ({ ...c, muted: !c.muted }))
                    )
                  }
                  onMoveClip={(clipId, newStart) =>
                    liveUpdateProject((p) =>
                      updateClipInProject(p, clipId, (c) => moveClip(c, newStart))
                    )
                  }
                  onTrimClip={(clipId, newStart, newDur) =>
                    liveUpdateProject((p) =>
                      updateClipInProject(p, clipId, (c) => trimClip(c, newStart, newDur))
                    )
                  }
                  onUpdateCameraNode={(trackId, nodeId, time, value) =>
                    liveUpdateProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id === trackId
                          ? {
                              ...tr,
                              cameraNodes: (tr.cameraNodes || []).map((n) =>
                                n.id === nodeId ? { ...n, time, value } : n
                              ),
                            }
                          : tr
                      ),
                    }))
                  }
                  onAddCameraNode={(trackId, time) => {
                    commitProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id === trackId
                          ? {
                              ...tr,
                              cameraNodes: [
                                ...(tr.cameraNodes || []),
                                {
                                  id: `cn_${Date.now()}`,
                                  time: Number(time.toFixed(2)),
                                  value: 0.65,
                                },
                              ].sort((a, b) => a.time - b.time),
                            }
                          : tr
                      ),
                    }));
                    showToast(`Added camera keyframe at ${time.toFixed(1)}s`);
                  }}
                  onDeleteTrack={(trackId) => {
                    commitProject((p) => ({
                      ...p,
                      tracks: p.tracks.filter((tr) => tr.id !== trackId),
                    }));
                    showToast('Track removed');
                  }}
                  onDragStart={beginGesture}
                  onDragEnd={commitGesture}
                  onAddTrack={(type) => {
                    commitProject((p) => ({
                      ...p,
                      tracks: [...p.tracks, createTrack(type, p.tracks.length + 1)],
                    }));
                    showToast(`Added ${type} track`);
                  }}
                  onImportMediaClick={() => triggerImport('auto')}
                />
              ) : (
                <WorkspaceViews
                  activeTab={workspaceTab}
                  project={project}
                  selectedClipId={selectedClipId}
                  onSelectClip={setSelectedClipId}
                  onToggleTrackVisibility={(trackId) =>
                    commitProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id === trackId ? { ...tr, visible: !tr.visible } : tr
                      ),
                    }))
                  }
                  onToggleTrackLock={(trackId) =>
                    commitProject((p) => ({
                      ...p,
                      tracks: p.tracks.map((tr) =>
                        tr.id === trackId ? { ...tr, locked: !tr.locked } : tr
                      ),
                    }))
                  }
                  onReorderTrack={handleReorderTrack}
                  onUpdateClip={(clipId, updater, commit) => {
                    if (commit) {
                      commitProject((p) => updateClipInProject(p, clipId, updater));
                    } else {
                      liveUpdateProject((p) => updateClipInProject(p, clipId, updater));
                    }
                  }}
                  onUpdateScene3D={(scene3D: Scene3DState) =>
                    liveUpdateProject((p) => ({ ...p, scene3D }))
                  }
                  onCapture3DToTimeline={handleCaptureImageToTimeline}
                  onUpload3DModelFile={handleUpload3DModelFile}
                  onRunAIDirectorAction={handleRunAIDirectorAction}
                  onImportMediaClick={() => triggerImport('auto')}
                />
              )}

              {activeTool && activeScreen === 'editor' && (
                <ToolContextDrawer
                  tool={activeTool}
                  clip={selectedClip}
                  currentTime={currentTime}
                  onClose={() => setActiveTool(null)}
                  onUpdateClip={(clipId, updater, commit) => {
                    if (commit) {
                      commitProject((p) => updateClipInProject(p, clipId, updater));
                    } else {
                      liveUpdateProject((p) => updateClipInProject(p, clipId, updater));
                    }
                  }}
                  onDuplicateClip={handleDuplicateClip}
                  onTrimClipToPlayhead={handleTrimClipToPlayhead}
                  onSeek={(t) => setCurrentTime(Math.max(0, Math.min(project.duration, t)))}
                  onAddTextClip={handleAddTextClip}
                  onAddBuiltInAudio={handleAddBuiltInAudio}
                  onAddSfxToTimeline={handleAddSfxToTimeline}
                  onImportOverlay={() => triggerImport('overlay')}
                  onImportAudio={() => triggerImport('audio')}
                  onDeleteClip={(clipId) => {
                    handleDeleteClip(clipId);
                    setActiveTool(null);
                  }}
                />
              )}
            </div>
          </div>

          {activeScreen === 'filters' && (
            <aside className="flex-1 lg:flex-none lg:w-[440px] xl:w-[480px] min-h-0 flex flex-col bg-[#0F1115] overflow-hidden">
              <FiltersGradingPanel
                project={project}
                selectedClip={selectedClip}
                activeSubTab={filtersSubTab}
                onSubTabChange={setFiltersSubTab}
                onSelectPreset={(presetId) => {
                  const preset = FILTER_PRESETS.find((f) => f.id === presetId);
                  if (!preset) return;
                  liveUpdateProject((p) => ({
                    ...p,
                    activeFilterPreset: preset.id,
                    adjustments: { ...preset.adjustments },
                  }));
                }}
                onUpdateFilterIntensity={(filterIntensity) =>
                  liveUpdateProject((p) => ({ ...p, filterIntensity }))
                }
                onUpdateAdjustments={(adjustments: ColorAdjustments) =>
                  liveUpdateProject((p) => ({ ...p, adjustments }))
                }
                onUpdateEffects={(effects: VFXEffects) =>
                  liveUpdateProject((p) => ({ ...p, effects }))
                }
                onUpdateChromaKey={(chromaKey: ChromaKeySettings) =>
                  liveUpdateProject((p) => ({ ...p, chromaKey }))
                }
                onUpdateClipTransition={(clipId, transitionIn, transitionOut, transitionDuration) =>
                  liveUpdateProject((p) =>
                    updateClipInProject(p, clipId, (c) => ({
                      ...c,
                      transitionIn,
                      transitionOut,
                      transitionDuration,
                    }))
                  )
                }
                onUpdateClipSpeedCurve={(
                  clipId,
                  speed,
                  presetName,
                  customCurve?: SpeedCurvePoint[]
                ) =>
                  liveUpdateProject((p) =>
                    updateClipInProject(p, clipId, (c) => ({
                      ...c,
                      speed,
                      speedCurvePreset: presetName,
                      speedCurve: customCurve
                        ? [...customCurve]
                        : [...(SPEED_CURVE_PRESETS[presetName] || SPEED_CURVE_PRESETS.Linear)],
                    }))
                  )
                }
                onReset={() => {
                  liveUpdateProject((p) => ({
                    ...p,
                    activeFilterPreset: 'original',
                    filterIntensity: 100,
                    adjustments: { ...DEFAULT_ADJUSTMENTS },
                    effects: { ...DEFAULT_EFFECTS },
                    chromaKey: { ...DEFAULT_CHROMA_KEY },
                  }));
                  showToast('Grading & effects reset');
                }}
                onApply={() => {
                  if (preGradingSnapshotRef.current) {
                    const snap = preGradingSnapshotRef.current;
                    setHistory((h) => ({
                      past: [...h.past, snap].slice(-50),
                      present: h.present,
                      future: [],
                    }));
                    preGradingSnapshotRef.current = null;
                  }
                  setActiveScreen('editor');
                  setActiveTool(null);
                  showToast('Color grade applied');
                }}
              />
            </aside>
          )}
        </div>

        <BottomToolbar
          activeScreen={activeScreen}
          activeTool={activeTool}
          onSelectTool={handleSelectBottomTool}
        />
        {toastNode}
      </div>
    );
  }

  // ============================================================================
  // HUB SHELL (Home, Tools Hub, Cloud Drive, Plugins Hub)
  // Desktop Left Sidebar + Mobile CapCut Bottom Navigation
  // ============================================================================
  const sidebarItems: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'video-editor', label: 'Video Editor', icon: Film },
    { id: 'photo-editor', label: 'Photo Studio', icon: Palette },
    { id: 'blender-3d', label: 'Blender 3D', icon: Box },
    { id: 'tools-hub', label: 'Tools & AI', icon: Wrench },
    { id: 'cloud-drive', label: 'Cloud Drive', icon: HardDrive },
    { id: 'plugins-hub', label: 'Plugins Hub', icon: Puzzle },
  ];

  const mobileNavItems: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'tools-hub', label: 'Tools', icon: Wrench },
    { id: 'blender-3d', label: '3D Studio', icon: Box },
    { id: 'cloud-drive', label: 'Drive', icon: HardDrive },
    { id: 'plugins-hub', label: 'Plugins', icon: Puzzle },
  ];

  const isLightHome = activeView === 'home' && homeTheme === 'light';

  return (
    <div
      className={`h-[100dvh] w-full flex flex-col lg:flex-row overflow-hidden ${
        isLightHome ? 'bg-white text-[#111318]' : 'bg-[#090A0E] text-white'
      }`}
    >
      {/* Desktop Left Navigation Rail */}
      <aside
        className={`hidden lg:flex lg:w-56 shrink-0 flex-col justify-between border-r p-4 transition-colors ${
          isLightHome
            ? 'bg-[#F8FAFC] border-[#E6EAF0] text-[#111318]'
            : 'bg-[#0D0F15] border-[#1F2330] text-white'
        }`}
      >
        <div className="space-y-6">
          <div className="flex items-center gap-2.5 px-2">
            <div className="w-8 h-8 rounded-xl bg-gradient-to-br from-[#8FE4F9] to-[#38BDF8] flex items-center justify-center shrink-0 shadow-sm">
              <Sparkles className="w-4 h-4 text-[#0D1117]" />
            </div>
            <div className="min-w-0">
              <div className="text-sm font-extrabold tracking-tight truncate">
                Venoxal Flow
              </div>
              <div className={`text-[10px] ${isLightHome ? 'text-[#64748B]' : 'text-[#8E95A5]'}`}>
                Free Pro Studio
              </div>
            </div>
          </div>

          <nav className="space-y-1" aria-label="Primary studio navigation">
            {sidebarItems.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => handleNavigate(item.id)}
                  className={`w-full px-3 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2.5 transition-colors ${
                    active
                      ? isLightHome
                        ? 'bg-[#111318] text-white shadow-sm'
                        : 'bg-[#FF4D33] text-white shadow-[0_0_16px_rgba(255,77,51,0.28)]'
                      : isLightHome
                        ? 'text-[#475569] hover:text-[#111318] hover:bg-[#EDF1F6]'
                        : 'text-[#94A3B8] hover:text-white hover:bg-[#171B25]'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>
        </div>

        {/* Resume Active Project Card */}
        <button
          type="button"
          onClick={() => setActiveView('video-editor')}
          className={`p-3 rounded-2xl border text-left transition-colors ${
            isLightHome
              ? 'bg-white hover:bg-[#F1F5F9] border-[#E2E8F0]'
              : 'bg-[#141822] hover:bg-[#1A202E] border-[#242A3A]'
          }`}
        >
          <div className="text-[10px] font-bold uppercase tracking-wider text-[#FF4D33]">
            Active Project
          </div>
          <div className="text-xs font-bold truncate mt-0.5">{project.title}</div>
          <div className={`text-[10px] mt-0.5 ${isLightHome ? 'text-[#64748B]' : 'text-[#8E95A5]'}`}>
            {project.exportSettings.resolution} · {project.exportSettings.frameRate}fps
          </div>
        </button>
      </aside>

      {/* Main Active Hub Content */}
      <main className="flex-1 min-h-0 flex flex-col overflow-hidden">
        {activeView === 'home' && (
          <HomeDashboard
            homeTheme={homeTheme}
            onToggleHomeTheme={handleToggleHomeTheme}
            projects={projects}
            driveFiles={driveFiles}
            plugins={plugins}
            onOpenProject={handleOpenProject}
            onCreateProject={handleCreateProject}
            onDuplicateProject={handleDuplicateProject}
            onDeleteProject={handleDeleteProject}
            onNavigate={handleNavigate}
            onOpenPhotoTool={handleOpenPhotoTool}
            onRunAutoCut={() => {
              handleRunAIDirectorAction('beat-cut');
              handleRunAIDirectorAction('auto-grade');
              setActiveView('video-editor');
            }}
            onRunAutoCaptions={() => {
              handleRunAIDirectorAction('auto-captions');
              setActiveView('video-editor');
            }}
            onAddSfxToTimeline={handleAddSfxToTimeline}
            onSpawnDrive3DAsset={handleSpawnDrive3DAsset}
            onOpenPremiereWorkspace={(ws) => {
              if (ws === 'blender') {
                setActiveView('blender-3d');
                return;
              }
              setActiveView('video-editor');
              if (ws === 'color') {
                setFiltersSubTab('adjust');
                setActiveScreen('filters');
              } else if (ws === 'audio') {
                setActiveScreen('editor');
                setWorkspaceTab('timeline');
                setActiveTool('audio');
              } else if (ws === 'graphics') {
                setActiveScreen('editor');
                setWorkspaceTab('timeline');
                setActiveTool('text');
                const txt = project.tracks.filter((t) => t.type === 'text').flatMap((t) => t.clips)[0];
                if (txt) {
                  setSelectedClipId(txt.id);
                  setCurrentTime(Math.min(project.duration, txt.startTime + 0.35));
                }
              } else {
                setActiveScreen('editor');
                setWorkspaceTab('timeline');
                setActiveTool(null);
              }
            }}
          />
        )}

        {activeView === 'tools-hub' && (
          <ToolsHubView
            key={toolsSubTab}
            initialTab={toolsSubTab}
            activeProject={project}
            onNavigate={handleNavigate}
            onOpenPhotoInEditor={(dataUrl) => {
              setPhotoEditorImageUrl(dataUrl);
              setPhotoEditorTab('filters');
              setActiveView('photo-editor');
            }}
            onAddPhotoToVideo={(dataUrl, name) =>
              handleCaptureImageToTimeline(dataUrl, name, 'overlay')
            }
            onSavePhotoToDrive={handleSavePhotoDataUrlToDrive}
            onAddGeneratedAudioToTimeline={handleAddGeneratedAudioToTimeline}
            onAddSfxToTimeline={handleAddSfxToTimeline}
            onSaveAudioToDrive={handleSaveAudioBlobToDrive}
            onApplyBeatCutInEditor={() => handleRunAIDirectorAction('beat-cut')}
          />
        )}

        {activeView === 'cloud-drive' && (
          <CloudDriveView
            files={driveFiles}
            onUploadMediaFiles={handleUploadDriveMediaFiles}
            onUpload3DModelFiles={handleUploadDrive3DFiles}
            onSpawn3DAsset={handleSpawnDrive3DAsset}
            onOpenPhotoInEditor={handleOpenDrivePhotoInEditor}
            onAddMediaToVideo={handleAddDriveMediaToVideo}
            onDownloadFile={handleDownloadDriveFile}
            onDeleteFile={handleDeleteDriveFile}
          />
        )}

        {activeView === 'plugins-hub' && (
          <PluginsHubView
            plugins={plugins}
            onUpdatePlugins={(next) => {
              setPlugins(next);
              savePlugins(next);
            }}
            onLaunchView={(view) => handleNavigate(view)}
            onNotify={showToast}
          />
        )}
      </main>

      {/* Mobile CapCut-Style Bottom Navigation Bar */}
      <nav
        aria-label="Mobile studio navigation"
        className={`lg:hidden shrink-0 border-t px-2 py-1.5 grid grid-cols-5 gap-1 transition-colors ${
          isLightHome
            ? 'bg-white border-[#ECEFF4] text-[#64748B]'
            : 'bg-[#0D0F15] border-[#1F2330] text-[#8E95A5]'
        }`}
      >
        {mobileNavItems.map((item) => {
          const Icon = item.icon;
          const active = activeView === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleNavigate(item.id)}
              className={`py-1.5 rounded-xl flex flex-col items-center justify-center gap-0.5 text-[10px] font-semibold transition-colors ${
                active
                  ? isLightHome
                    ? 'text-[#0D1117] bg-[#F1F5F9]'
                    : 'text-[#FF4D33] bg-[#FF4D33]/10'
                  : isLightHome
                    ? 'text-[#64748B]'
                    : 'text-[#8E95A5]'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>

      {toastNode}
    </div>
  );
}
