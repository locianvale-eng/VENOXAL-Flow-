import { useEffect, useRef, useState } from 'react';
import type { SaveStatus, StudioProject } from '../types/studio';
import { loadAllProjects, saveProjectLocally } from '../engine/projectStorage';

/** The project library list, kept in sync with the open project and auto-saved. */
export function useAutosave(project: StudioProject) {
  const [projects, setProjects] = useState<StudioProject[]>(() => loadAllProjects());
  // Toast / status feedback
  const [saveStatus, setSaveStatus] = useState<SaveStatus>({
    state: 'saved',
    label: 'Saved on this device',
    lastSavedAt: Date.now(),
  });

  // a phone closes or reloads a page without warning: the last change must not wait for the timer
  const waiting = useRef<StudioProject | null>(null);
  useEffect(() => {
    const flush = () => { if (waiting.current) { void saveProjectLocally(waiting.current); waiting.current = null; } };
    const hidden = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush); document.addEventListener('visibilitychange', hidden);
    return () => { window.removeEventListener('pagehide', flush); document.removeEventListener('visibilitychange', hidden); };
  }, []);

  // Sync active project into projects list and auto-save to localStorage & IndexedDB
  useEffect(() => {
    setProjects((prev) => {
      const exists = prev.some((p) => p.id === project.id);
      return exists
        ? prev.map((p) => (p.id === project.id ? project : p))
        : [project, ...prev];
    });

    if (!project.preferences.autoSave) {
      waiting.current = null;
      setSaveStatus({ state: 'unsaved', label: 'Auto-Save Off', lastSavedAt: Date.now() });
      return;
    }
    setSaveStatus((prev) => ({ ...prev, state: 'saving', label: 'Saving...' }));
    waiting.current = project;
    const timer = setTimeout(() => {
      if (waiting.current === project) waiting.current = null;
      saveProjectLocally(project).then(() => {
        setSaveStatus({ state: 'saved', label: 'Saved on this device', lastSavedAt: Date.now() });
      });
    }, 450);
    return () => clearTimeout(timer);
  }, [project]);

  return { projects, setProjects, saveStatus };
}
