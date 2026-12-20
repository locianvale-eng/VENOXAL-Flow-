import { useCallback, useRef, useState } from 'react';
import type { StudioProject } from '../types/studio';
import { createInitialProject } from '../engine/initialProject';
import { createHistory, pushHistory, redoHistory, undoHistory } from '../engine/timelineEngine';
import { loadAllProjects } from '../engine/projectStorage';

/** The open project and its undo/redo history. */
export function useProjectHistory() {
  const [history, setHistory] = useState(() => {
    const initialList = loadAllProjects();
    return createHistory<StudioProject>(initialList[0] || createInitialProject());
  });
  const project = history.present;
  const gestureSnapshotRef = useRef<StudioProject | null>(null);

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

  return {
    history,
    setHistory,
    project,
    commitProject,
    liveUpdateProject,
    beginGesture,
    commitGesture,
    handleUndo,
    handleRedo,
  };
}
