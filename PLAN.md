# Venoxal Flow — Review & Plan (Claude-driven video studio)

## Review summary
- Stack: React 19 + Vite 8 + Tailwind 4 + three.js. ~18.7k lines. `tsc --noEmit` passes, `vite build` passes, 16/16 unit tests pass.
- No server and no AI calls exist today: `@google/genai` and `express` are installed but unused. "AI Director" is deterministic local logic, not an LLM.
- Export = real-time `canvas.captureStream` + `MediaRecorder` (WebM/MP4 depending on browser), max 30 fps, video only — no mixed audio track, runs in real time, needs a visible browser.
- Project state = `StudioProject` (typed JSON) — good base, but only lives in the browser (localStorage/IndexedDB).
- Library ("Cloud Drive") = IndexedDB blobs with no license/source metadata.
- Risks: `App.tsx` is 2343 lines with 25 `useState`; 1.28 MB single JS chunk; big components (>1000 lines).

## Goal
Claude (via the user's subscription, no API key) writes a project file + script, a command renders it to a finished video, and a reusable asset library supplies free-commercial-licence assets.

## Phases
1. ✅ **Project file contract** — validated `project.json` schema (reuse `StudioProject`), example projects, `npm run validate`.
2. ✅ **Headless render CLI** — `npm run render -- project.json out.mp4`: Playwright/Chromium draws frames deterministically (frame-by-frame, not real time) and ffmpeg encodes + mixes audio. 30/60 fps, any aspect ratio.
3. ✅ **Asset library (file-based)** — `library/{images,video,audio,models3d,maps}/` + `library/index.json`; every item has `source`, `license`, `commercial_ok`, `tags`, `attribution`. CLI: `library add | search | verify`.
4. ✅ **Free-source fetchers** — Pixabay, Pexels, Openverse, Poly Haven, Kenney, Freesound (free keys in `.env`, never committed); auto-record licence into index.
5. **Geography/map mode** — port the user's map + line-draw + zoom-out generator as a scene type in the project schema.
6. **3D characters & scenes** — pre-built CC0 GLB characters in library, loadable by `customModelUrl`; camera paths via keyframes.
7. **Voice & captions** — script → captions (SRT/ASS burned in), free TTS (open-source/browser) for voice-over.
8. **Editor polish** — undo/redo already exists; add autosave, export presets (9:16/16:9/1:1), split `App.tsx`, code-split bundle, mobile perf.
9. ✅ (started) **Claude guide** — `CLAUDE.md` describing the schema, commands and workflow so any Claude session can make a video in one go.

## Out of scope / limits
- Claude does not generate pixels itself; visuals come from code (maps, 3D, text) and free licensed assets.
- No logging into the user's accounts; only official free APIs.
- Large media is not stored in git (Drive/local), only index + small files.
