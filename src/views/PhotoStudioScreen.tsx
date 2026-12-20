import { PhotoEditorView } from '../components/PhotoEditorView';
import type { Studio } from '../app/useStudio';
import { Toast } from '../app/Toast';

/** Full-screen Photo Studio. */
export function PhotoStudioScreen({ studio }: { studio: Studio }) {
  const {
    setActiveView,
    photoEditorImageUrl,
    photoEditorTab,
    notice,
    handleSavePhotoDataUrlToDrive,
    handleCaptureImageToTimeline,
  } = studio;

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
      <Toast notice={notice} />
    </>
  );
}
