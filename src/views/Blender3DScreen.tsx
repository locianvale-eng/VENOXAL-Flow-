import { ArrowLeft, Box, Film, HardDrive } from 'lucide-react';
import type { Scene3DState } from '../types/studio';
import { ThreeSceneStage } from '../components/ThreeSceneStage';
import type { Studio } from '../app/useStudio';
import { Toast } from '../app/Toast';

/** Full-viewport Blender 3D studio. */
export function Blender3DScreen({ studio }: { studio: Studio }) {
  const {
    setActiveView,
    project,
    liveUpdateProject,
    setActiveScreen,
    setWorkspaceTab,
    notice,
    handleUpload3DModelFile,
    handleAdd3DClip,
    handleCaptureImageToTimeline,
  } = studio;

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
          onAdd3DClip={handleAdd3DClip}
        />
      </div>
      <Toast notice={notice} />
    </div>
  );
}
