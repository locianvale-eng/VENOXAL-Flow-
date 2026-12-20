# Venoxal Flow — guide for Claude

Make a video without opening the app: write a **job file**, validate it, render it.

```
node scripts/validate.mjs job.json
CHROMIUM_PATH=<chrome path> node scripts/render.mjs job.json out.mp4 [--fps 30] [--max-seconds 5]
```
(`npm run validate -- job.json`, `npm run render -- job.json out.mp4`.) First render runs `vite build`.
In the cloud sandbox Chromium is at `/opt/pw-browsers/chromium-*/chrome-linux64/chrome`; ffmpeg is on PATH.
Speed: ~6 s of render per second of 1080p video (frame-by-frame, deterministic, audio mixed by ffmpeg).

## Job file
```jsonc
{
  "project": { /* StudioProject, see src/types/studio.ts; missing fields get defaults */ },
  "assets":  { "id": { "id":"id", "kind":"video|image|audio|procedural-shrine|procedural-petals",
                       "duration": 3, "src": "/abs/path/or/https-url" } },
  "audio":   [ { "file": "/abs/music.wav", "start": 0.5, "volume": 0.4 } ]   // mixed by ffmpeg
}
```
- `project.tracks[]`: `video`, `overlay`, `text`, `audio`, `camera`; each has `clips[]` (startTime, duration, assetId, mediaOffset, speed, keyframes, textStyle, transitions…).
- Start from `examples/shrine.job.json` (regenerate: `bun scripts/make-example.ts`); copy an existing clip object and edit it rather than writing one from scratch.
- `exportSettings`: resolution (720p/1080p/2K/4K), aspectRatio (16:9, 9:16, 1:1, 2.39:1), frameRate.

## Known limits (v1)
- Colour grade is applied to the whole frame (text included), not per video clip.
- `audio` clips inside the project are not mixed yet — pass audio via the top-level `audio` array.
- 3D scene (three.js) is not rendered headlessly yet; the 2D shrine scene is.
- No library / asset fetchers yet (see PLAN.md phases 3-4).

Do not commit API keys; `.env*` is gitignored.
