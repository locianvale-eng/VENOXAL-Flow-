# Plan: split `src/App.tsx` without changing behaviour

`App.tsx` is about 2,350 lines (line numbers below are from before the MCP bridge added ~14 lines, so they are approximate). One `App` component holds every piece of top-level state (about 25 `useState`, 6 refs), about 45 handlers, the playback loop, autosave, keyboard shortcuts, and the JSX for four separate screens. This plan moves that code into hooks and view components in small steps. Each step is a pure move: same props, same effects, same order of hooks within each hook, so behaviour does not change.

## Where the lines are today

| Lines | What it is |
| --- | --- |
| 1–123 | Imports, `WORKSPACE_TABS`, `BUILTIN_AUDIO_ASSET_BY_STYLE`, `dataUrlToBlob` |
| 125–208 | View/navigation state, home theme, playback state, toast |
| 210–362 | Drive boot load, undo/redo (`commitProject`, `liveUpdateProject`, gestures), autosave, audio volume, rAF playback loop |
| 370–497 | Project library: open, create, duplicate, delete |
| 498–850 | Cloud Drive bridges: uploads, save photo/audio to drive, spawn 3D asset, add generated audio and SFX to timeline |
| 851–1583 | Video editor actions: split/trim/duplicate/delete, shortcuts, file ingest (~200 lines), bottom tools, text, built-in audio, capture image, AI Director (~135 lines), track reorder |
| 1596–1612 | Photo Studio screen |
| 1616–1682 | Blender 3D screen |
| 1686–2099 | Video Editor screen + export screen (~415 lines of JSX) |
| 2101–2343 | Hub shell: sidebar, mobile nav, Home / Tools / Drive / Plugins |

## Target layout

```
src/
  App.tsx                        ~150 lines: calls hooks, picks a view
  app/
    constants.ts                 WORKSPACE_TABS, BUILTIN_AUDIO_ASSET_BY_STYLE, nav item lists
    utils.ts                     dataUrlToBlob
    useToast.ts                  notice, showToast, auto-dismiss, <Toast/>
    useProjectHistory.ts         history, commitProject, liveUpdateProject, begin/commitGesture, undo/redo
    useAutosave.ts               projects list sync + saveStatus
    usePlayback.ts               currentTime, isPlaying, loop, volume, audioLevel, audio engine, rAF loop
    useProjectLibrary.ts         open/create/duplicate/delete project
    useDriveBridge.ts            drive files + all Cloud Drive handlers
    useTimelineActions.ts        split/trim/duplicate/delete, text, built-in audio, capture, reorder
    useMediaIngest.ts            file input ref, triggerImport, ingestFilesIntoTimeline
    useAIDirector.ts             handleRunAIDirectorAction
    useEditorShortcuts.ts        keyboard shortcuts effect
    (useClaudeBridge already lives in src/engine/ and stays there)
  views/
    PhotoStudioScreen.tsx
    Blender3DScreen.tsx
    VideoEditorScreen.tsx        editor layout + export screen switch
    HubShell.tsx                 sidebar, mobile nav, hub content
```

Handlers that are pure state transforms (for example the body of split-at-playhead or the AI Director rules) can later move into `src/engine/` as plain functions with tests, but that is a follow-up, not part of the split.

## Order of work

Each step is one commit. After each: `npm run lint`, `npm test`, `npm run build`, then a manual smoke check (open a project, play, split a clip, undo, export preview, open each hub tab).

1. **Constants and utils.** Move the top-level constants and `dataUrlToBlob`. No logic changes.
2. **Toast.** `useToast()` returns `{ notice, showToast }`, plus a `<Toast notice={notice} />` component replacing `toastNode`.
3. **Project history.** `useProjectHistory(initial)` owns `history` and `gestureSnapshotRef`. Everything else reads `project` and the four update functions from it. This is the spine the later hooks depend on, so it goes early.
4. **Autosave.** `useAutosave(project)` owns `projects`, `setProjects` and `saveStatus`. Keep the 450 ms debounce.
5. **Playback.** `usePlayback({ project, assets, activeView })` owns playback state, the audio engine ref and the rAF loop. The "stop playback when leaving the editor" effect moves here too.
6. **Screens, simplest first.** Photo Studio, then Blender 3D, then Hub Shell, then Video Editor. Each screen gets exactly the values it uses today as props. Pass handlers through unchanged.
7. **Handler hooks.** Project library, Drive bridge, media ingest, timeline actions, AI Director, shortcuts. These take `commitProject`, `showToast`, `setSelectedClipId` and similar as arguments.
8. **Clean up `App.tsx`.** What remains is navigation state, the hook calls and the view switch.

## Things to be careful about

- **Hook order.** `App` returns early for each screen. Today every hook is called before the first `if (activeView === ...)`, so that is safe. Keep all hook calls in `App` (or in hooks it calls) above the view switch; screen components can have their own hooks.
- **`useCallback` dependency lists.** Copy them exactly when moving. A handler that captured a value from `App` must now take it as an argument or read it from the hook that owns it.
- **Refs shared across concerns.** `mediaCacheRef` is read by both the preview canvas and the export screen; create it once in `App` and pass it to `VideoEditorScreen`. `pendingUploadModeRef` and `fileInputRef` stay together in `useMediaIngest`.
- **`preGradingSnapshotRef`** is set in `handleSelectBottomTool` and read when the grading panel is cancelled; keep both sides together (the bottom-tool handler and the grading panel live in the editor screen), not in history.
- **Non-callback handlers.** `handleFileChange`, `handleSelectBottomTool`, `handleAddTextClip`, `handleAddBuiltInAudio`, `handleReorderTrack` and `triggerImport` are recreated each render. Keep them that way during the move; wrapping them in `useCallback` is a separate change.
- **`data-testid`s** (`video-editor-view`, `blender-3d-view`) must stay on the same elements.

## Safety net

The 16 engine tests cover timeline maths, grading, export estimates and the initial project, not `App`. Before step 3, add a small render test (React Testing Library with jsdom, or a Playwright smoke script against `npm run dev`) that opens the editor, splits a clip, undoes, and switches hub tabs. Run it after every step.
