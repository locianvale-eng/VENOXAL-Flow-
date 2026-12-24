import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  ActiveScreen,
  AppView,
  BottomToolId,
  FiltersSubTab,
  MediaAsset,
  PluginItem,
  StudioProject,
  WorkspaceTab,
} from '../types/studio';
import { createInitialAssets } from '../engine/initialProject';
import { findClipById } from '../engine/timelineEngine';
import { createMediaElementCache } from '../engine/canvasCompositor';
import { keepAsset, restoreAssets } from '../engine/assetStore';
import { loadPlugins } from '../engine/projectStorage';
import { useClaudeBridge } from '../engine/useClaudeBridge';
import type { PhotoEditorTab } from '../components/PhotoEditorView';
import type { ToolsSubTab } from '../components/ToolsHubView';
import { useToast } from './Toast';
import { useProjectHistory } from './useProjectHistory';
import { usePlayback } from './usePlayback';
import { useAutosave } from './useAutosave';

/** All top-level app state. The action hooks read from this. */
export function useStudioState() {
  const { notice, showToast } = useToast();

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

  const {
    history,
    setHistory,
    project,
    commitProject,
    liveUpdateProject,
    beginGesture,
    commitGesture,
    handleUndo,
    handleRedo,
  } = useProjectHistory();

  const [plugins, setPlugins] = useState<PluginItem[]>(() => loadPlugins());

  const [assets, setAssets] = useState<Record<string, MediaAsset>>(() => createInitialAssets());
  const [activeScreen, setActiveScreen] = useState<ActiveScreen>('editor');
  const [workspaceTab, setWorkspaceTab] = useState<WorkspaceTab>('timeline');
  const [filtersSubTab, setFiltersSubTab] = useState<FiltersSubTab>('adjust');
  const [activeTool, setActiveTool] = useState<BottomToolId | null>(null);
  const [selectedClipId, setSelectedClipId] = useState<string | null>('clip_main_shrine');
  const [zoom, setZoom] = useState<number>(56);

  const mediaCacheRef = useRef(createMediaElementCache());
  const preGradingSnapshotRef = useRef<StudioProject | null>(null);

  const {
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    isLooping,
    setIsLooping,
    isMuted,
    setIsMuted,
    masterVolume,
    setMasterVolume,
    audioLevel,
    audioEngineRef,
  } = usePlayback({ activeView, project, assets });

  // Imported media is kept on this device: back again after a reload, saved as soon as it is added.
  useEffect(() => {
    void restoreAssets().then((list) => {
      if (!list.length) return;
      for (const a of list) if (a.kind === 'audio' && a.objectUrl) audioEngineRef.current?.registerUploadedAudio(a.id, a.objectUrl);
      setAssets((prev) => ({ ...Object.fromEntries(list.map((a) => [a.id, a])), ...prev }));
    });
  }, []);
  useEffect(() => {
    for (const a of Object.values(assets)) {
      if (a.objectUrl) keepAsset(a).catch((e) => showToast(`"${a.name}" is not saved for next time: ${e instanceof Error ? e.message : e}`));
    }
  }, [assets]);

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

  const { projects, setProjects, saveStatus } = useAutosave(project);

  const selectedClip = useMemo(() => {
    const direct = findClipById(project, selectedClipId);
    if (direct) return direct;
    return project.tracks.find((t) => t.clips.length > 0)?.clips[0] ?? null;
  }, [project, selectedClipId]);

  return {
    addAsset: addAssetFromClaude,
    projects,
    setProjects,
    activeView,
    setActiveView,
    toolsSubTab,
    setToolsSubTab,
    photoEditorImageUrl,
    setPhotoEditorImageUrl,
    photoEditorTab,
    setPhotoEditorTab,
    homeTheme,
    handleToggleHomeTheme,
    handleOpenPhotoTool,
    history,
    setHistory,
    project,
    commitProject,
    liveUpdateProject,
    beginGesture,
    commitGesture,
    handleUndo,
    handleRedo,
    plugins,
    setPlugins,
    assets,
    setAssets,
    activeScreen,
    setActiveScreen,
    workspaceTab,
    setWorkspaceTab,
    filtersSubTab,
    setFiltersSubTab,
    activeTool,
    setActiveTool,
    selectedClipId,
    setSelectedClipId,
    currentTime,
    setCurrentTime,
    isPlaying,
    setIsPlaying,
    isLooping,
    setIsLooping,
    isMuted,
    setIsMuted,
    masterVolume,
    setMasterVolume,
    audioLevel,
    zoom,
    setZoom,
    saveStatus,
    notice,
    showToast,
    mediaCacheRef,
    audioEngineRef,
    preGradingSnapshotRef,
    selectedClip,
  };
}

export type StudioState = ReturnType<typeof useStudioState>;
