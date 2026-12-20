import { useStudioState } from './useStudioState';
import { useProjectLibrary } from './useProjectLibrary';
import { useDriveActions } from './useDriveActions';
import { useTimelineActions } from './useTimelineActions';
import { useMediaImport } from './useMediaImport';
import { useAIDirectorActions } from './useAIDirectorActions';

/** Everything the screens need: app state plus every action, as one object. */
export function useStudio() {
  const st = useStudioState();
  const library = useProjectLibrary(st);
  const drive = useDriveActions(st);
  const timeline = useTimelineActions(st);
  const media = useMediaImport(st);
  const director = useAIDirectorActions(st);
  return { ...st, ...library, ...drive, ...timeline, ...media, ...director };
}

export type Studio = ReturnType<typeof useStudio>;
