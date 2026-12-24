# How the app shell is organized

`src/App.tsx` used to be one 2,365-line component. It is now split into state hooks, action hooks and four screen components. The split moved code without changing it: every handler and every piece of JSX is the same text as before, only in a new file.

## Layout

```
src/
  App.tsx                    calls useStudio() and picks a screen for activeView
  app/
    useStudio.ts             combines the hooks below into one `studio` object (type `Studio`)
    useStudioState.ts        all top-level state: views, editor UI state, assets, selection, plugins, Claude bridge
      useToast / Toast.tsx   status message and its auto-dismiss timer
      useProjectHistory.ts   open project + undo/redo, commit vs live updates, drag gestures
      usePlayback.ts         playhead, transport, audio engine, requestAnimationFrame loop
      useAutosave.ts         project library list + debounced save
    useProjectLibrary.ts     navigate, open / create / duplicate / delete projects
    useDriveActions.ts       Library files of this device and their way to Photo / 3D / timeline, SFX and generated audio
    useTimelineActions.ts    split, trim, duplicate, delete, bottom toolbar, text and audio clips, keyboard shortcuts
    useMediaImport.ts        file picker and Drive imports onto the timeline
    useAIDirectorActions.ts  rule-based AI Director quick actions
    constants.ts, utils.ts
  views/
    HubShell.tsx             sidebar, mobile nav, Home / Scenes / Library / Tools / Connections
    VideoEditorScreen.tsx    editor layout and the export settings screen
    PhotoStudioScreen.tsx
    Blender3DScreen.tsx
```

Each action hook takes the `StudioState` object and returns its handlers. Screens take the whole `studio` object and read what they need from it.

## Adding something

- New state shared across screens: add it to `useStudioState` (or a hook it calls) and to its return object.
- New action: put it in the action hook for its area, return it, and use it from a screen through `studio`.
- New screen: add a component in `views/` and a branch in `App.tsx`.

## Checking a change

```bash
npm run lint && npm test && npm run build && npm run smoke
```

`npm run smoke -- --shots <dir>` saves a screenshot of every step. Comparing two runs' screenshots (before and after a change) is how the split was checked: only a few hundred antialiased text pixels differed per screen, no layout changes.

## Possible next steps

- Many handlers build a full `TimelineClip` and append it to a track the same way. A shared `appendClip()` helper in `src/engine/` with tests would remove most of that repetition.
- `VideoEditorScreen` still has many inline callbacks passed to `TimelinePanel` and `FiltersGradingPanel`; they could move into `useTimelineActions` and a grading hook.
