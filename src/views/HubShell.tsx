import React from 'react';
import { Box, Film, HardDrive, Home, Map as MapIcon, Palette, Puzzle, Sparkles, Wrench } from 'lucide-react';
import type { AppView } from '../types/studio';
import { savePlugins } from '../engine/projectStorage';
import { HomeDashboard } from '../components/HomeDashboard';
import { ToolsHubView } from '../components/ToolsHubView';
import { LibraryView } from '../components/LibraryView';
import { ScenesScreen } from './ScenesScreen';
import { PluginsHubView } from '../components/PluginsHubView';
import type { Studio } from '../app/useStudio';
import { Toast } from '../app/Toast';
import { addSceneToProject } from '../engine/scenes/sceneClips';
import { geographyMapSceneOrder, type GeographyClaim } from '../engine/geographyAuditClient';

/** Hub shell: desktop sidebar, mobile bottom navigation, and the Home, Scenes, Library, Tools and Connections views. */
export function HubShell({ studio }: { studio: Studio }) {
  const {
    projects,
    activeView,
    setActiveView,
    toolsSubTab,
    setPhotoEditorImageUrl,
    setPhotoEditorTab,
    homeTheme,
    handleToggleHomeTheme,
    handleOpenPhotoTool,
    project,
    plugins,
    setPlugins,
    setActiveScreen,
    setWorkspaceTab,
    setFiltersSubTab,
    setActiveTool,
    setSelectedClipId,
    setCurrentTime,
    notice,
    showToast,
    handleNavigate,
    handleOpenProject,
    handleCreateProject,
    handleDuplicateProject,
    handleShareProject,
    handleOpenProjectFile,
    handleDeleteProject,
    handleBackupProjectToGoogleDrive,
    handlePreviewRestoreFromGoogleDrive,
    handleRestoreProjectFromGoogleDrive,
    googleDriveAutoConfig,
    googleDriveLastAutoBackupAt,
    driveFiles,
    handleImportFiles,
    handleAddLibraryItem,
    currentTime,
    commitProject,
    handleSavePhotoDataUrlToDrive,
    handleSaveAudioBlobToDrive,
    handleSpawnDrive3DAsset,
    handleOpenDrivePhotoInEditor,
    handleDownloadDriveFile,
    handleDeleteDriveFile,
    handleAddGeneratedAudioToTimeline,
    handleAddSfxToTimeline,
    handleCaptureImageToTimeline,
    handleAddDriveMediaToVideo,
    handleRunAIDirectorAction,
  } = studio;

  const sidebarItems: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'video-editor', label: 'Video Editor', icon: Film },
    { id: 'scenes', label: 'Scenes & Maps', icon: MapIcon },
    { id: 'cloud-drive', label: 'Library', icon: HardDrive },
    { id: 'photo-editor', label: 'Photo Studio', icon: Palette },
    { id: 'blender-3d', label: 'Blender 3D', icon: Box },
    { id: 'tools-hub', label: 'Tools & AI', icon: Wrench },
    { id: 'plugins-hub', label: 'Connections', icon: Puzzle },
  ];

  const mobileNavItems: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'scenes', label: 'Scenes', icon: MapIcon },
    { id: 'cloud-drive', label: 'Library', icon: HardDrive },
    { id: 'blender-3d', label: '3D Studio', icon: Box },
    { id: 'tools-hub', label: 'Tools', icon: Wrench },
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
            onShareProject={handleShareProject}
            onOpenProjectFile={handleOpenProjectFile}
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
            onAddGeographyMapFix={(claim: GeographyClaim) => {
              try {
                const order = geographyMapSceneOrder(claim);
                const start = claim.startSec;
                const duration = claim.endSec - claim.startSec;
                const seed = `geo_fix_${Date.now()}`;
                commitProject((prev) => addSceneToProject(prev, order, start, duration, seed).project);
                showToast(`Added ${order.use} at ${start.toFixed(1)}s. Existing clips were kept; undo is available.`);
              } catch (error) {
                showToast(error instanceof Error ? error.message : String(error));
              }
            }}
          />
        )}

        {activeView === 'scenes' && (
          <ScenesScreen project={project} currentTime={currentTime} commitProject={commitProject} onNotify={showToast} onOpenEditor={(at) => { if (at !== undefined) setCurrentTime(at); handleNavigate('video-editor'); }} />
        )}

        {activeView === 'cloud-drive' && (
          <LibraryView
            files={driveFiles}
            onImport={handleImportFiles}
            onAddLibraryItem={handleAddLibraryItem}
            onAddSfx={handleAddSfxToTimeline}
            onNotify={showToast}
            onSpawn3DAsset={handleSpawnDrive3DAsset}
            onOpenPhotoInEditor={handleOpenDrivePhotoInEditor}
            onAddMediaToVideo={handleAddDriveMediaToVideo}
            onDownloadFile={handleDownloadDriveFile}
            onDeleteFile={handleDeleteDriveFile}
            onBackupProjectToGoogleDrive={handleBackupProjectToGoogleDrive}
            onPreviewRestoreFromGoogleDrive={handlePreviewRestoreFromGoogleDrive}
            onRestoreProjectFromGoogleDrive={handleRestoreProjectFromGoogleDrive}
            googleDriveAutoConfig={googleDriveAutoConfig}
            googleDriveLastAutoBackupAt={googleDriveLastAutoBackupAt}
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

      <Toast notice={notice} />
    </div>
  );
}
