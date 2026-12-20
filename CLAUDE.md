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
- Fetchers need network access to each source's host (blocked in the cloud sandbox; run on a machine with internet).

## Asset library (library/)
Index `library/index.json` (committed), files in `library/media/` (gitignored — big files stay out of git).
```
node scripts/library.mjs fetch pixabay "mount everest" --type video --limit 5     # list candidates
node scripts/library.mjs fetch pixabay "mount everest" --type video --pick 1,2    # download + record licence
node scripts/library.mjs search everest          # find what we already have
node scripts/library.mjs add my.png --type image --title "..." --license cc0 --source "self-made"
node scripts/library.mjs verify                  # must pass before publishing a video
node scripts/library.mjs credits job.json        # attribution lines for the YouTube description
```
Sources: pixabay, pexels, freesound (free keys), openverse, polyhaven (no key; Poly Haven = CC0 3D models).
Use in a job: `"assets": { "bg": { "id": "bg", "library": "pixabay-i123" } }` (kind/src filled in automatically).
Rules: NC / ND / unknown licences are refused; share-alike is hidden unless `--all` / `--allow-sa`; CC-BY items need the credit line.

## Free API keys (put in `.env`, never commit)
`PIXABAY_API_KEY` (pixabay.com/api/docs), `PEXELS_API_KEY` (pexels.com/api), `FREESOUND_API_KEY` (freesound.org/apiv2/apply).

Do not commit API keys; `.env*` is gitignored.
