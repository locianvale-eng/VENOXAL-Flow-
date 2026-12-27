import { useState } from 'react';
import { Sparkles } from 'lucide-react';
import { IMPORT_ACCEPT } from '../engine/mediaImport';
import type {
  ChromaKeySettings,
  ColorAdjustments,
  ExportSettings,
  ProjectPreferences,
  Scene3DState,
  SpeedCurvePoint,
  VFXEffects,
} from '../types/studio';
import { createInitialProject } from '../engine/initialProject';
import { createTrack, moveClip, SPEED_CURVE_PRESETS, trimClip, updateClipInProject } from '../engine/timelineEngine';
import { DEFAULT_ADJUSTMENTS, DEFAULT_CHROMA_KEY, DEFAULT_EFFECTS, FILTER_PRESETS } from '../engine/colorGrading';
import { TopHeader } from '../components/TopHeader';
import { PreviewCanvas } from '../components/PreviewCanvas';
import { TimelinePanel } from '../components/TimelinePanel';
import { BottomToolbar } from '../components/BottomToolbar';
import { FiltersGradingPanel } from '../components/FiltersGradingPanel';
import { ToolContextDrawer } from '../components/ToolContextDrawer';
import { ClaudeWorkflowPanel } from '../components/ClaudeWorkflowPanel';
import { ExportSettingsScreen } from '../components/ExportSettingsScreen';
import { WorkspaceViews } from '../components/WorkspaceViews';
import { WORKSPACE_TABS } from '../app/constants';
import type { Studio } from '../app/useStudio';
import { Toast } from '../app/Toast';

/** Multi-track video editor, plus its export settings screen. */
export function VideoEditorScreen({ studio }: { studio: Studio }) {
  const [workflowPanelOpen, setWorkflowPanelOpen] = useState(false);
  const {
    setActiveView,
    history,
    setHistory,
    project,
    commitProject,
    liveUpdateProject,
    beginGesture,
    commitGesture,
    handleUndo,
    handleRedo,
    assets,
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
    preGradingSnapshotRef,
    selectedClip,
    handleUpload3DModelFile,
    handleAdd3DClip,
    handleAddSfxToTimeline,
    handleDuplicateClip,
    handleTrimClipToPlayhead,
    handleDeleteClip,
    handleSelectBottomTool,
    handleAddTextClip,
    handleAddBuiltInAudio,
    handleCaptureImageToTimeline,
    handleReorderTrack,
    fileInputRef,
    triggerImport,
    handleFileChange,
    handleRunAIDirectorAction,
  } = studio;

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
        <Toast notice={notice} />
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
        accept={IMPORT_ACCEPT}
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
          className={`flex min-w-0 flex-col min-h-0 overflow-hidden ${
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
            <div className="shrink-0 flex items-center justify-between gap-2 border-y border-[#222631] bg-[#12141A] px-2 sm:px-4">
              <div
                role="tablist"
                aria-label="Studio workspace tabs"
                className="flex min-w-0 items-center gap-1 overflow-x-auto no-scrollbar sm:gap-2"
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
                      className={`relative px-2.5 sm:px-3 py-2.5 text-xs sm:text-[13px] font-medium whitespace-nowrap shrink-0 transition-colors ${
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
              <button
                type="button"
                aria-expanded={workflowPanelOpen}
                aria-controls={workflowPanelOpen ? 'claude-workflow-panel' : undefined}
                onClick={() => setWorkflowPanelOpen((open) => !open)}
                className={`inline-flex min-h-8 shrink-0 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-semibold transition-colors sm:px-3 ${
                  workflowPanelOpen
                    ? 'border-[#31516A] bg-[#112634] text-[#8BE0F6]'
                    : 'border-[#303848] text-[#B7C1D0] hover:border-[#486078] hover:text-white'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Claude workflow</span>
                <span className="sm:hidden">Claude</span>
              </button>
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
                onAdd3DClip={handleAdd3DClip}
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
        {activeScreen === 'editor' && workflowPanelOpen && (
          <ClaudeWorkflowPanel
            projectTitle={project.title}
            onClose={() => setWorkflowPanelOpen(false)}
          />
        )}
      </div>

      <BottomToolbar
        activeScreen={activeScreen}
        activeTool={activeTool}
        onSelectTool={handleSelectBottomTool}
      />
      <Toast notice={notice} />
    </div>
  );
}
