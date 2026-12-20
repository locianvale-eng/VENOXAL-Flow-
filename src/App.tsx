import { useStudio } from './app/useStudio';
import { PhotoStudioScreen } from './views/PhotoStudioScreen';
import { Blender3DScreen } from './views/Blender3DScreen';
import { VideoEditorScreen } from './views/VideoEditorScreen';
import { HubShell } from './views/HubShell';

export default function App() {
  const studio = useStudio();

  if (studio.activeView === 'photo-editor') return <PhotoStudioScreen studio={studio} />;
  if (studio.activeView === 'blender-3d') return <Blender3DScreen studio={studio} />;
  if (studio.activeView === 'video-editor') return <VideoEditorScreen studio={studio} />;
  return <HubShell studio={studio} />;
}
