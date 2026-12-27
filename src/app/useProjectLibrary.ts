import { useCallback } from 'react';
import type { AppView, AspectRatioOption, FrameRateOption, ProjectCategory, StudioProject } from '../types/studio';
import { createInitialProject } from '../engine/initialProject';
import { createHistory } from '../engine/timelineEngine';
import { inspectProjectBundle, packProject, unpackProject, type ProjectBundleSummary } from '../engine/projectBundle';
import { hydrateProject, saveProjectsListSync } from '../engine/projectStorage';
import { downloadGoogleDriveBackup, uploadGoogleDriveBackup } from '../engine/googleDrive';
import type { ToolsSubTab } from '../components/ToolsHubView';
import type { StudioState } from './useStudioState';

/** Navigation between views and the project library: open, create, duplicate, delete. */
export function useProjectLibrary(st: StudioState) {
  const {
    projects,
    setProjects,
    setActiveView,
    setToolsSubTab,
    setPhotoEditorImageUrl,
    setHistory,
    project,
    setActiveScreen,
    setWorkspaceTab,
    setActiveTool,
    setSelectedClipId,
    setCurrentTime,
    showToast,
    assets,
    addAsset,
  } = st;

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

  /** A project as one file with all its media and 3D models, to keep or to send to someone. */
  const handleShareProject = useCallback(
    async (projectId: string) => {
      const p = project.id === projectId ? project : projects.find((x) => x.id === projectId);
      if (!p) return;
      try {
        showToast(`Packing "${p.title}"...`);
        const name = `${p.title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'project'}.venoxal.zip`;
        const file = new File([await packProject(p, assets)], name, { type: 'application/zip' });
        const url = URL.createObjectURL(file);
        const a = document.createElement('a');
        a.href = url;
        a.download = name;
        a.click();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        showToast(`Saved ${name} (${(file.size / 1e6).toFixed(1)} MB) with all media and 3D models`);
      } catch (e) {
        showToast(e instanceof Error ? e.message : String(e));
      }
    },
    [projects, project, assets, showToast]
  );

  const handleOpenProjectFile = useCallback(
    async (file: File) => {
      try {
        const opened = await unpackProject(file);
        opened.assets.forEach(addAsset);
        const p: StudioProject = { ...opened.project, id: `proj_${Date.now()}`, updatedAt: Date.now() };
        const next = [p, ...projects];
        setProjects(next);
        saveProjectsListSync(next);
        setHistory(createHistory(p));
        setSelectedClipId(null);
        setCurrentTime(0);
        setActiveScreen('editor');
        setWorkspaceTab('timeline');
        setActiveView('video-editor');
        showToast(`Opened "${p.title}"`);
      } catch (e) {
        showToast(e instanceof Error ? e.message : String(e));
      }
    },
    [projects, addAsset, showToast]
  );

  const handleBackupProjectToGoogleDrive = useCallback(
    async (projectId?: string) => {
      const p = projectId
        ? (project.id === projectId ? project : projects.find((item) => item.id === projectId))
        : project;
      if (!p) return;
      try {
        showToast(`Packing "${p.title}" for Google Drive...`);
        const name = `${p.title.replace(/[^\p{L}\p{N}_-]+/gu, '_') || 'project'}.venoxal.zip`;
        const blob = await packProject(p, assets);
        const file = await uploadGoogleDriveBackup(name, blob);
        showToast(`Backed up "${file.name}" to Google Drive`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : String(error));
      }
    },
    [assets, project, projects, showToast]
  );

  const handlePreviewRestoreFromGoogleDrive = useCallback(
    async (backupId: string, backupName: string): Promise<{ blob: Blob; summary: ProjectBundleSummary }> => {
      showToast(`Downloading "${backupName}" for preview...`);
      const blob = await downloadGoogleDriveBackup(backupId);
      const summary = await inspectProjectBundle(blob);
      return { blob, summary };
    },
    [showToast]
  );

  const handleRestoreProjectFromGoogleDrive = useCallback(
    async (blob: Blob, backupName: string) => {
      try {
        const opened = await unpackProject(new File([blob], backupName, { type: 'application/zip' }));
        opened.assets.forEach(addAsset);
        const restored: StudioProject = {
          ...opened.project,
          id: `proj_${Date.now()}`,
          updatedAt: Date.now(),
        };
        const next = [restored, ...projects];
        setProjects(next);
        saveProjectsListSync(next);
        setHistory(createHistory(restored));
        setSelectedClipId(null);
        setCurrentTime(0);
        setActiveScreen('editor');
        setWorkspaceTab('timeline');
        setActiveView('video-editor');
        showToast(`Restored "${restored.title}"`);
      } catch (error) {
        showToast(error instanceof Error ? error.message : String(error));
      }
    },
    [addAsset, projects, setActiveScreen, setActiveView, setCurrentTime, setHistory, setProjects, setSelectedClipId, setWorkspaceTab, showToast]
  );

  return {
    handleShareProject,
    handleOpenProjectFile,
    handleNavigate,
    handleOpenProject,
    handleCreateProject,
    handleDuplicateProject,
    handleDeleteProject,
    handleBackupProjectToGoogleDrive,
    handlePreviewRestoreFromGoogleDrive,
    handleRestoreProjectFromGoogleDrive,
  };
}
