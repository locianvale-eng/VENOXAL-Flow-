# Job files: the full guide

Everything about job files, maps drawn by hand, Blender, credits and checks. Start with [CLAUDE.md](../CLAUDE.md) and
[scenes.md](scenes.md): most videos need nothing from this page. Search it for the word you need instead of reading it all.


```
npm run doctor                      # checks ffmpeg, Chrome, keys, library — run this first
node scripts/validate.mjs job.json
node scripts/render.mjs job.json out.mp4 [--fps 30] [--max-seconds 5]   # Chrome is auto-detected
```
(`npm run validate -- job.json`, `npm run render:job -- job.json out.mp4`.) First render runs `vite build`.
Chrome is found automatically (override with `CHROMIUM_PATH`); ffmpeg must be on PATH. Fresh checkout: `npm run setup:jobs` (`npm run setup` is the app's one-click setup).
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

## Make a whole video from a story (fastest path)
```
node scripts/story.mjs story.json out.job.json   # scenes -> clips, captions, timings (synced to voice.wav if given)
node scripts/preview.mjs out.job.json sheet.png --grid 8 --cols 4 --scale 0.5   # then Read the PNG: you can SEE the frames
node scripts/render.mjs out.job.json out.mp4 && node scripts/inspect.mjs out.mp4   # audio/black/cut report + frame sheets
node scripts/sync.mjs script.txt voice.wav       # per-sentence timings only
```
Example: `examples/story-india.json` (title, geo map, route, infographic; Hindi captions). Scene visuals: `geo` (src/engine/geoRenderer.ts GeoSpec:
countries/routes/pins/flags/camera, `node --import tsx scripts/geo.ts find|frame`), `infographic` (counter/bars/timeline/compare/bullets),
`title`, `image`, `video`, library items. Always preview and look at the sheet before rendering. Audio: top-level `audio` entries take
`role: voice|music|sfx`; music auto-ducks under voice, output is loudness-matched to -14 LUFS (two-pass gain + true-peak limiter). Text animations added: word-by-word, slide-left, bounce.

## Photo-real basemap (like satellite-style explainers)
`node scripts/basemap.mjs` (once; needs internet for ~320 MB, public-domain Natural Earth relief) builds `library/media/basemap-ne1-12k.jpg`.
Then add `"basemap": {"dim":0.15,"highlightAlpha":0.6}` to a geo spec: the raster is drawn (mercator) under the country highlights/routes/pins.
Good to ~zoom 8 (country level). City-level satellite and 3D tilt are NOT implemented.

## Satellite tile map with tilted camera (GeoGlobeTales look) — NEW
Real Sentinel-2 cloudless imagery (EOX, CC BY 4.0, needs `tiles.maps.eox.at`), perspective camera, WebGL, headless-deterministic.
```
node scripts/preview.mjs examples/geo-halifax-tiles.job.json sheet.png --at 0.2,1.8,3,4.2,5,5.9 --cols 6 --scale 0.5
node scripts/render.mjs examples/geo-halifax-tiles.job.json out.mp4
```
Geo spec: `"basemap": {"source":"eox","maxZoom":13,"sat":1.15,"contrast":1.1}` and camera keys
`{t, center:[lon,lat]|"Place", zoom:<real mercator zoom 0-13>, pitch:0-55, bearing, ease:"kick"|"inOut"|"linear"|"out", dur:<kick seconds>, drift:{zoom,lon,lat,bearing,pitch}}`.
`kick` = move happens in [t-dur, t] (fast start, long settle); zoom changes glide in scale-space so the target stays put.
Tiles needed by the camera path are pre-downloaded automatically into `library/tiles/` (gitignored; curl, 8 parallel).
Country polygons (Natural Earth 50m) fade out above zoom ~10.5 because they no longer match the satellite coast.
Credit line for the description: `Sentinel-2 cloudless - https://s2maps.eu by EOX IT Services GmbH (Contains modified Copernicus Sentinel data 2016)`.
Test source without internet: `python3 scripts/dev/make-ne-tiles.py 5` then `"source":"ne","maxZoom":5`.
Sea smoothing + tile colour harmonising are on by default (`basemap.harmonise` 0..1, `water:false` disables the sea grade).
NOT done: hi-res city imagery (EOX is ~z13-14, blurry at city zoom), OSM live fetch untested in the cloud sandbox, polygon boolean ops.

## Auto SFX, overlays, QA, 3D (NEW)
- `node scripts/sfx.mjs make` builds an original cc0 synth SFX pack (whoosh s/m/l, pop, click, tick, thud, boom, ding, riser, splash). `story.mjs` places them automatically
  (cuts, camera kicks sized by move, pins/labels/props/glow lines/year pills); real Freesound items tagged `sfx` + the tag (whoosh, pop...) win over synth. `"sfx": false` or `{volume}` in story.json.
- Voice: `"voice": "gemini"` (or `{gemini:true,name:"Kore"}`) in story.json synthesises the narration (needs GEMINI_API_KEY), cached in library/media/audio.
- Scene `overlays`: `{type:"year"|"typed"|"count"|"text", text, t:{word}|sec, dur, y}` (year pill, typewriter with key clicks, counting number with ticks).
- Geo spec extras (src/engine/mapOverlays.ts): `glowLines` (draw-on, tip glow, `morph` elastic reshape, `widthM` metres), `decals` (text lying on ground), `tints` (terrain-preserving
  multiply/overlay, `dimOutside`), `props` (ship|plane|tree|star|burst|house|pin, pop-in bounce), `clouds`, `paper` (crossfade to paper map), `osm` layers. Demo: examples/story-overlays.json.
- OSM: `node scripts/osm.mjs fetch halifax --bbox W,S,E,N --layers coast,buildings,roads` -> library/osm/halifax.geojson; spec `"osm":[{"file":"halifax","layer":"buildings","rise":true}]`. Credit auto-added (ODbL).
- 3D: asset kind `procedural-3d` / story visual `{"type":"3d","spec":{...}}` (src/engine/scene3dRenderer.ts): terrain, water, tree/house/walker, GLB (`library`/`url`), camera keys incl. `map` key
  that matches the satellite camera (hand-off), `snap` to terrain. Demo: examples/story-3d.json.
- `node scripts/qa.mjs job.json [video.mp4]`: text overlap/off-screen/Shorts safe zone, files, licences, loudness (-14 LUFS), cuts, black, loop PSNR, credits list.
- Render: `--blur [N]` motion blur on fast camera moves; `--segment-seconds S` resumable pieces joined by ffmpeg. Credits: `node scripts/library.mjs credits job.json`.

## Word-level sync + karaoke captions — NEW
`story.json` captions are now karaoke phrases (<=4 words, spoken word turns yellow & pops, Montserrat ExtraBold, auto-fit width).
Word times: real ASR if `"words": "/abs/whisper.json"` (faster-whisper `word_timestamps=True` output, or `[{word,start,end}]`),
else the script words are placed on the voice file (silence detection), else estimated from text length.
Cue anything to a spoken word: scene `"cue": {"word":"Halifax","occ":0,"offset":0.05}` (scene starts there) and any `t` inside a geo/infographic
spec may be `{"word":"Canada"}` (becomes scene-local seconds). Example: `examples/story-halifax.json`
(`node scripts/story.mjs examples/story-halifax.json job.json`). `captions:{mode:"fade"}` keeps sentence captions; `{maxWords,y,fontSize,highlight}` tune style.

## Map layers added in this round (all headless + deterministic)
Spec keys on a `geo` visual (types in `src/engine/{geoRenderer,mapSprites,mapModels,mapOverlays}.ts`):
- `countries[]`: `alpha` (default 0.4), `glow`, `stroke`, `wipe` (left|right|up|down|none), `clipToLand` (fill clipped to the real coast via the tile land mask), `fadeZoom`. Labels sit at the pole of inaccessibility of the *visible* part and hide below ~12% visibility; `captionBand` (default `[0.6,0.74]` portrait) keeps pills out of the caption area.
- `sprites[]` `{src|library, at|path:[{t,at}], t, size|sizeM, heading:true|deg, pop, label, bob}` upright billboards; `callouts[]` `{at,title,value,t,typeCps}` typed cards;
  `areas[]` `{polygon, style:hatch|split|cross|solid, colors, alpha, t, clipToLand, edge}`; `inserts[]` `{bbox:[w,s,e,n], src|urls("seq_%04d.png"), fadeZoom:[z0,z1], matchWater}` georeferenced close-ups above the tiles (no rectangle edge);
  `models[]` `{file|url|library, at|path, t, sizeM, heading, heightM, animSpeed}` GLB with AnimationMixer set per frame + soft contact shadow; people: `model:"farmer"` instead of a file (walks along `path`, stands before and after; standing: `clip:"wave"`); `sun:{azimuth,elevation}`;
  `atmosphere:{vignette,grain,sky:{top,strength},haze}` (distance haze is automatic when pitch>20).
- Tiles: failed downloads retry 3x (1 s, 3 s); a still-missing tile is drawn from the nearest coarser ancestor (z-1..z-4). Sea is smoothed only over large water (lakes stay natural), per-tile gain harmonised, shore-distance sea colour.
- Cache: `node scripts/tiles.mjs stats | prune [--max-mb N]` (LRU); renders auto-prune to `VENOXAL_TILE_CAP_MB` (default 2000).
- Alpha overlay clips: asset kind `image-seq` (`"src":"/abs/seq_%04d.png"`, ProRes 4444 `.mov` is converted to PNGs automatically).

## Keys, voice, credits, QA (new)
- Keys: env vars OR files outside the repo: `$VENOXAL_KEYS_DIR/<name>` (default `~/.venoxal/keys/`), names `pixabay pexels freesound gemini sketchfab nasa datagov maptiler`. Or all in one file there, `venoxal_keys.txt`, one `name=key` per line. `npm run doctor` shows which are found and tests each with one request. Never paste keys in chat, never commit them.
- Voice: `node scripts/gen.mjs voice "<script>" [--voice Puck] [--style "calm documentary, warm"]` -> wav + `<name>.words.json` (faster-whisper word times; `--no-words` skips). In story.json `"voice":"gemini"` does this and syncs captions to the real words. Default voice Puck; model via `GEMINI_TTS_MODEL` (falls back through known TTS models on 400/404).
- story.json defaults: 9:16, 1080x1920 @ 30 fps for Shorts.
- `node scripts/credits.mjs job.json [--out credits.txt]`: YouTube description credits (EOX, (c) OpenStreetMap contributors when OSM is used, Freesound/Pixabay/Sketchfab authors + licence + link, Incompetech music line). Exit 1 if any asset is NC/ND/unknown licence.
- `node --import tsx scripts/geo.ts osm "<place>" [--bbox W,S,E,N] [--layers coast,buildings]`: Nominatim bbox + Overpass -> `library/osm/<place>.geojson`, then `"osm":[{"file":"<place>","layer":"coast"}]`. Needs internet to nominatim.openstreetmap.org and overpass-api.de.
- `node scripts/inspect.mjs video.mp4`: also reports scene cuts (scene>0.3), flat/empty patches (missing tiles), EBU R128 loudness + true peak (target -14 LUFS, peak < -1 dBFS), black frames, silence; plus contact sheets to Read. Caption-vs-label overlap: `node scripts/qa.mjs job.json`.
- Auto SFX now also covers areas, sprites, callouts (typing ticks), inserts and models. Full demo: `examples/story-full.json`.


## Part 2 features (scene cache, safe zones, camera, transitions, fx, brand, loop, thumb, 2 languages, pack, review)
Demo: `sh scripts/dev/make-demo-assets.sh` once, then `node scripts/story.mjs examples/story-full-v2.json job.json` (imported clip + safe captions + camera + transitions + card + spotlight + brand + loop).
- **Fast and long renders**: `render.mjs` splits the video into parts of about 5 s and renders several at once (one browser per CPU core as memory allows, `--workers N` to choose); a short video is shared out among them too. Length is not limited: parts go to disk and old scenes leave memory. Stopped halfway (Ctrl+C, power cut)? Run the same command again: finished parts in `<out>.parts/` are kept (`--no-resume` starts over). It prints percent and time left. `--draft` = half size at 15 fps, to check a whole video quickly. A real graphics card is used on Windows and Mac (`VENOXAL_GPU=0` turns it off, `1` forces it).
- **Video analyzer**: `node scripts/analyze.mjs video.mp4 [outdir] [--compare other.mp4] [--speech en]` measures any video file: shots, cuts (also dissolves), pace, hook, movement, caption position, colours, loudness, beat, silences, with what to fix. Read `report.txt`, look at `sheet.jpg` (first 3 s, then one frame per shot). `plan.json` is a story with the same rhythm to fill with your own words. Numbers are measured, remarks are rules of thumb.
- **Style against a reference**: `node scripts/style.mjs mine.mp4 reference.mp4 [--json]`: cuts a minute, sound effects a second (heard, an estimate), camera moves, caption height, music level, side by side. It only measures; nothing of the reference is copied.
- **Risky moments**: `node scripts/look.mjs out.mp4 --risky [sheet.jpg]` puts the frames most likely to be wrong on one picture: fast moves, both sides of a cut, the first frame of each label, labels near the edge. With `job.json` beside the video it knows the labels.
- **New sound or captions without a new picture**: `render.mjs job.json out.mp4 --audio-only` copies the finished picture and mixes the sound again (seconds). `--captions-only` draws the texts over the kept pictures (needs a video that was rendered with `--cache`). Both stop when the scenes themselves changed (`--force` for the sound). `make.mjs story.json out/ --audio-only` does story and sound.
- **Fixed lengths**: when every scene has a `duration` (or `"loop": true`) the video is exactly their sum; `"tail": 0.8` adds seconds at the end.
- **Finished videos as scenes**: `"credits": ["line"]` and `"creditIds": ["library id"]` on a scene or the story are printed and checked with the rest. `src` works like `file`. Wrong fields are reported with scene number and the right name.
- **Checks**: `inspect.mjs out.mp4 dir --job job.json` and `qa.mjs` also report repeated frames in moving scenes, music that a phone cannot play, effects a second, unknown licences, flags or labels that overlap or are cut off.
- **Blender speed**: every second frame is rendered, the others are made from the movement. Where that would smear (measured on the rendered pictures themselves) they are rendered too. Measured (5 s, small size): ship 97 s to 67 s, plane 113 s to 103 s; helicopter, scan and cut-aways render every frame, because made-up frames do not pay there. Progress and time left are printed; `status.mjs` shows them for background runs.
- **Scene cache**: `render.mjs job.json out.mp4 --cache` renders per scene (`project.segments`, else 4 s) into `<out>.cache/<hash>_<a>-<b>.mp4`, joins with `-c copy`, mixes audio once. Only scenes whose clips/assets/globals changed are re-rendered (60 s video, 1 caption word changed: ~12% of full time). Limit: without a voice file, a caption word with a different length shifts later scenes (text-timed), so they re-render too.
- **Caption placement** (scene fields): `"caption":"top"|"middle"|"bottom"|<y%>`, `"avoid":[{"x":..,"y":..,"w":..,"h":..}]` (% boxes caption must not cover). Default stays inside the Shorts safe area (`scripts/lib/safezone.mjs`: top bar <10%, right rail x>86% y 40-85%, bottom >82%). 9:16 captions use x=45, `maxWidth` 76 (TextStyle `maxWidth`, %). `preview.mjs ... --safe-guide` draws the zones.
- **Camera on imported video/images** (scene fields): `"cam":[{"t":0,"zoom":1},{"t":2,"zoom":1.1,"x":-4,"y":0,"rot":0,"ease":"linear|in|out|inOut|kick"}]` (zoom log-space, x/y in %); `"speedRamp":[{"at":0,"speed":1},{"at":1.5,"speed":0.5}]`, `"freeze":[{"at":2.2,"dur":1}]`, `"reverse":true`; `render.mjs --blur [N]` blurs fast moves.
- **Transitions**: scene `"transition":"whip|zoom|flash|dip|glitch|luma|punch|dissolve|dive"` (`dive` = through the ground into a 3D scene, `"dir":"out"` = back up) or `{"type":"whip","dur":0.45,"dir":"left"}`; story-level `"transition"` is the default. Auto SFX per type. Previous clip is extended by the transition length (video gets a hold remap).
- **fx overlays** (scene `fx:[...]`, scene-local seconds, % positions; `src/engine/fxRenderer.ts`): `card` `{src, at:[x,y], w, t, dur, tilt, border, shadow, caption, pop|slide, pointTo:[x,y]}` (video src is turned into a PNG sequence <=640 px wide at `"fps": 24` (default) or 30), `arrow|circle|underline|box` (draw-on), `spotlight` `{keys:[{t,at,r}], polygon, feather, dim, desat, pulse, ring}` (dims everything drawn before it in the fx list), `logo`, `banner`, `title` `{text, stroke, glow}`.
- **Brand kit**: `brands/<name>.json` (+ `brands/<name>/logo.png`); story `"brand":"venoxal-geo"`, `"brandOverrides":{...}`; applies caption style, logo watermark (below the Shorts top bar), intro banner, end card. Disable with `"endcard":false`, `"intro":false`, `"logo":false`.
- **Seamless loop**: story/project `"loop": true | seconds | {"xfade":0.4}` or `render.mjs --loop`: last L s blend into the first L s (video and audio), output is D-L long. `inspect.mjs` prints a "loop seam score" (<=2.5 ok).
- **Thumbnail**: `node scripts/thumb.mjs job.json --at 12.4 out.png [--title "..."] [--arrow x,y] [--circle x,y] [--size 1280x720]`.
- **Two languages**: story fields may be `{"en":"..","hi":".."}`; `node scripts/multi.mjs story.json outdir --langs en,hi` -> `out_en.mp4` + `out_hi.mp4` (per-language voice/words files, Noto Sans Devanagari captions, `geo spec.lang` for map labels).
- **Upload pack**: `node scripts/pack.mjs job.json [--video out.mp4] [--out upload.txt]` -> title (<100, template `story.upload.title` with `{title}` `{places}`), description + credits, tags, pinned comment, checklist (licences, safe-zone captions, -14 LUFS, black frames). Exit 1 if a licence is bad. story `"upload":{title,intro,tags,pinned,hashtags}`.
- **Phone review**: `node scripts/review.mjs job.json review.html [--seconds 4 --fps 6 --width 360]` -> ONE self-contained HTML (looping preview per scene, narration, OK/needs-change, comment, "Export feedback" JSON). Open it on the phone, export, paste the JSON back to Claude. Comments are kept in localStorage.
- Tests: `npm run test:jobs` = `bun test scripts` (segcache, safe-zone placement, sync). Known limits: card video is a low-fps PNG sequence; spotlight only dims items drawn before it in the same `fx`; intro banner may sit under captions.


## Real Blender renders (bpy) + map line fixes
- `node scripts/blender.mjs spec.json out.mp4 [--seconds 6 --fps 30 --res 540x960 --samples 8 --alpha]` renders the SAME spec as the in-app `"type":"3d"` scene (terrain, water, tree/house/walker/primitives, GLB, camera `orbit`/`pos+look`/`fov`, `sun:{azimuth,elevation}`, `sky`) with real Blender (Cycles, soft shadows, AgX). In story.json use `"visual":{"type":"blender","res":"540x960","samples":8,"spec":{...}}`: it is rendered once, cached in `library/media/blender/<hash>.mp4`, and used like an imported video (captions, transitions, fx, brand all apply). Example: `examples/story-blender.json`.
- Setup (once): `python3 -m venv ~/.venoxal/bpyenv && ~/.venoxal/bpyenv/bin/pip install bpy` (or `BLENDER_PYTHON=/path/python`). `doctor` checks it (A7). `fog` is ignored in Blender (use `haze`). Real places, map hand-off and walking characters: see "Blender B-round" below.
- `glowLines.widthM` is now clamped to 3..14 px (`maxWidth` overrides) and the halo to 2.2x the width, so road-width lines no longer turn into fat ribbons at low zoom. Country fill default alpha on photo maps is 0.3. Karaoke caption clips no longer overlap.

## Known limits (v1)
- Colour grade is applied to the whole frame (text included), not per video clip.
- Project audio clips are mixed only if their asset `src` is an audio file path; top-level `audio` array is the reliable route.
- Phone timeline / in-app panels / undo-redo are NOT built; everything is driven from job files.
- Fetchers need network access to each source's host (blocked in the cloud sandbox; run on a machine with internet).

## Asset library (library/)
Index `library/index.json` (committed), files in `library/media/` (gitignored — big files stay out of git).
```
node scripts/library.mjs fetch pixabay "mount everest" --type video --limit 5     # list candidates
node scripts/library.mjs fetch pixabay "mount everest" --type video --pick 1,2    # download + record licence
node scripts/library.mjs search everest          # find what we already have
node scripts/library.mjs add my.png --type image --title "..." --license cc0 --source "self-made"
node scripts/library.mjs verify                  # must pass before publishing a video; "not loaded yet" is fine (--list names them), "really broken" is not
node scripts/library.mjs credits job.json        # attribution lines for the YouTube description
```
Sources: pixabay, pexels, freesound (free keys), openverse, polyhaven (no key; Poly Haven = CC0 3D models).
Use in a job: `"assets": { "bg": { "id": "bg", "library": "pixabay-i123" } }` (kind/src filled in automatically).
Rules: NC / ND / unknown licences are refused; share-alike is hidden unless `--all` / `--allow-sa`; CC-BY items need the credit line.

## AI generation (Gemini, needs GEMINI_API_KEY)
```
node scripts/gen.mjs image "a red torii gate at dusk, anime style" --aspect 16:9   # -> library item gen-image-xxxx
node scripts/gen.mjs voice "Namaste dosto, aaj hum..." --voice Kore               # -> library item gen-voice-xxxx (wav)
```
Outputs are stored as `ai-generated` library items; put the voice file in the job's top-level `audio` array. Model names can be
overridden with `--model` / `GEMINI_IMAGE_MODEL` / `GEMINI_TTS_MODEL` (Gemini model names change; free-tier limits apply).

## Free API keys (put in `.env`, never commit)
`PIXABAY_API_KEY` (pixabay.com/api/docs), `PEXELS_API_KEY` (pexels.com/api), `FREESOUND_API_KEY` (freesound.org/apiv2/apply), `GEMINI_API_KEY` (aistudio.google.com/apikey).

Do not commit API keys; `.env*` is gitignored.

## Part 3: map/caption fixes + real-place Blender (this round)
- Offline test map: basemap `"source":"dem"` builds satellite-like tiles (hillshade, depth-shaded sea, REAL coastline) from public AWS Terrarium elevation tiles (`terrarium` source, also used by Blender `place`). Use it when tiles.maps.eox.at is blocked; final renders still use `eox`.
- Country outline (A1): with `clipToLand` (default on tile maps) fill AND stroke/glow come from the polygon clipped to the land mask; the stroke is the edge of that clipped shape, so it sits on the real coast. The 50m polygon is first grown by `coastSlackM` (default 2500 m) so land it misses is still covered. Land mask: large water + straits/bays > ~20 px count as sea, ponds stay land.
- Areas (A2): default `clipToLand:true`, hatch `spacing` 18 / `width` 3 (px at 1080 wide), `alpha` 0.35, `edge` is a thin line (`edgeWidth` 2) along the CLIPPED shape, `reveal: grow|wipe-left|wipe-right|wipe-up|wipe-down|fade|none` (default grow, `dur` 0.8).
- Labels (A3): country labels avoid keep-out boxes: every glow line (full extent incl. morph target, so the label never jumps when the line starts), route, pin (+ its label) and the caption band. If the pole of inaccessibility is blocked, the label moves to the nearest free spot inside the visible country (least overlap if none is free). `src/engine/labelAnchor.ts` `freeLabelSpot`.
- Captions (A4): karaoke captions share `fitGroup:"captions"`: ONE font size per video (the size at which ~80 % of phrases fit), a phrase shrinks only if it cannot fit at that size. Captions pop per phrase (opaque from frame 1, 92->100 % scale, no fade) and are drawn AFTER transitions, colour grade and motion blur (`renderTextLayer`), so they never ghost or get graded. The end card starts >= 0.3 s after the last spoken word and captions are cut at the end card. Portrait intro banner is centred at x 45.5 % and <= 74 % wide (clear of the right button rail).
- QA (A5): `qa.mjs` and `pack.mjs` use the same `textBoxPx` / `textZoneProblems` (scripts/lib/safezone.mjs), which mirrors the compositor (font px = fontSize/1080 x max(W,H), width capped at maxWidth). Off-screen = error, Shorts UI zone = warning in qa / unchecked box in pack. Intentional transition overlaps between video clips are not reported.
- Sea + haze (A6): distance haze was upside down (strongest at the bottom = near the camera); now it grows toward the horizon (top) and is off below 15 deg pitch (0.55 at 45 deg+, `basemap.haze` overrides). Sea colour = shallow turquoise near shore -> mid -> dark deep water far from land, plus the picture's own local texture (only tile seams are smoothed).
- doctor (A7): NASA key is tested on `https://api.nasa.gov/EPIC/api/natural`; any 5xx answer is reported as "service down, key not tested" (not "key wrong"). New row: Blender (bpy) version + which python.

## Two ways to render (after merging main)
- Job files (this guide): `npm run render:job -- job.json out.mp4`, `npm run preview:job`, `npm run test:jobs`, `npm run setup:jobs`.
- The editor app from main: `npm run dev` (Express + MCP), `npm run render -- projects/x.json` (hidden editor), `npm run setup` (one-click), `npm test` (tsx tests).

## Blender B-round: real places, map hand-off, characters, boats (scripts/blender/render3d.py)
Demo: `node scripts/story.mjs examples/story-blender-v2.json job.json && node scripts/render.mjs job.json out.mp4` (satellite flight into Halifax harbour -> dissolve into the Blender shot of the same place -> walker on the waterfront + boat on the harbour). Needs a rigged GLB with a `Walk` action at `library/media/models/walker.glb` (e.g. a Mixamo character exported as GLB) and `python3 scripts/dev/make-boat-glb.py` once (writes `<repo>/library/media/models/boat.glb` from any folder, re-runs itself with the bpy python). Or use your own boat from the library: `node scripts/library.mjs add boat.glb --type model3d --license cc0 ...` then `"library":"<id>"` instead of `"file"`. GLB `file` paths may be repo-relative. Offline: replace `"eox"` with `"dem"`.
- **place** object `{"kind":"place", "center":[lon,lat], "sizeM":4000, "aspect":1.6 | "bbox":[w,s,e,n], "segments":360, "drape":{"source":"eox"|"dem"}, "osm":..., "exaggerate":1, "bathymetry":false, "detail":0.35}`: height mesh from AWS Terrarium, satellite drape on the SAME Web Mercator pixels as the 2D map, sea level clips to the picture's water, water shader (2D-matched deep/mid/shallow sea grade by shore distance, foam, animated waves, reflections). Tiles are fetched by node into `library/tiles/` before Blender starts. `detail` = metre-scale colour variation so the low-res drape is not flat green at street level (invisible from above).
- **map camera key** `{"t":0,"map":{"center":[lon,lat],"zoom":14,"pitch":0,"bearing":0}}`: same projection as the 2D geo camera (vfov 36.87°, altitude from zoom; `zoomForRes` makes framing resolution-independent in both). End the 2D geo scene on the same key and put `"transition":{"type":"dissolve","dur":0.4}` on the Blender scene: the hand-off frame matches (checked side by side). Then tilt with more `map` keys and switch to `orbit` keys. Drape/sea emission fades from 1 (top-down, = map colours) to 0.5 at >=30° pitch and further near the ground, so close shots get real shading.
- **orbit follow**: `"orbit":{"target":{"follow":"<object name>","offset":[0,0,1]},"radius":9,"azimuth":250,"elevation":14}`; metre/lon-lat targets snap to the ground. Put a wide orbit key (radius ~45 m) between the tilted map key and the close orbit so the camera does not dip.
- **characters**: `{"kind":"glb","name":"walker","file":"library/media/models/walker.glb"|"library":"id","anim":"Walk"|{"file":"other.glb","action":"Walk"},"heightM":1.75,"path":[[lon,lat],...],"t":0,"speed":<m/s, default = natural stride speed>,"strideM":<optional>,"idle":"Idle"|false,"turnRate":...}`; path entries may be stop events `{"anim":"Idle","dur":2}`. Feet are planted (playback rate = speed / stride, per-frame ground snap via BVH, foot offset from the skinned mesh), smooth turning, contact shadow. Stray unskinned meshes inside a rigged GLB are hidden. Checked: a Mixamo Soldier walks 22 m over 9 m-amplitude terrain, planted foot moves <=3 mm across 12 frames. `VENOXAL_DEBUG_CHAR=1` prints foot/root positions.
- **props / boats**: `{"kind":"glb","sizeM":14,"heading":deg,"at":[lon,lat]}` snaps to the ground; `"onWater":true` + `path` + `speed` = floating mover with bob/roll (`bob`,`roll`) and a V wake (`wake:false` to drop); warns "boat on land" if the path leaves the water. Any named mover can be a `follow` target.
- **look**: physical sky (`dust` 1.0) or `hdri` (file or library id; Poly Haven CC0 via library.mjs, untested here: polyhaven blocked), `sun:{azimuth,elevation,glint}`, soft shadows, view `Khronos PBR Neutral` for place scenes (keeps satellite colours) else AgX, distance haze relative to camera distance, off below 15° pitch.
- **speed (B6)**: Cycles CPU, adaptive sampling + OIDN, persistent data, simplify, max 3 bounces, default 8 spp. Measured on 2 cores: 1080x1920 @12 spp = 77-131 s/frame (target <=20 s NOT reachable on 2 cores); 540x960 @8 spp = 16-24 s, @4 spp = 11-16 s with nearly identical look. So render Blender scenes at 540x960 (story.mjs default for 9:16) and let the 1080x1920 render upscale. EEVEE headless works (needs libEGL; software GL) but was slower: 83-248 s/frame at 540x960. Resumable: `--frames a-b` or `--frames 1,50,120`, `--resume`, `--keep-frames`; one `FRAME n/N s` line per frame + mean/max at the end.
- **library import-zip (B7)**: `node scripts/library.mjs import-zip pack.zip --licenses licenses.json [--allow-sa]` imports GLB/OGG/Opus/WebP/... with licence + credit per file (keyed by file name or path); NC/ND/unlisted files are skipped (a licence is never guessed; a list lying beside the zips is read too; `{"*": {...}}` in `--licenses` covers all the rest when you know it). Entries that an older import gave a wrong author: `node scripts/library.mjs repair-licenses [--dry] [--lists folder]`; what cannot be proven becomes `unknown` and `qa`/`pack` refuse a video that uses it. `credits.mjs` lists GLBs/HDRIs used inside Blender scenes plus the EOX/OSM lines for drapes.
- Limits: EOX drape is ~z15 (blurry at street level; `detail` hides it a little); no real building meshes unless `osm` is given; HDRI and EOX drape untested in the cloud sandbox (hosts blocked; `dem` drape used for checks).

## Part 4 (final round before real videos)
- **Sea mask (A1)**: the shallow-water tint, foam and sea grade only go on water CONNECTED to the open sea (flood fill from the frame edge, or water covering >3 % of the view; `src/engine/seaMask.ts`, same rule in Blender `sea_mask`). Shallow tint is a soft low-saturation band `basemap.seaBand` px wide (default 24 at 1080 px); grey/dark urban pixels (blue - red < 0.05) never get it. `basemap.sea:false` disables the grade. Offline test source `"source":"eoxsim"` (dem tiles + painted grey roofs and ponds, `python3 scripts/dev/make-eoxsim.py`) reproduces the old turquoise-on-land bug. Before/after: `docs/part4/a1-sea-mask-2d-before-after.jpg`.
- **Hand-off (A2)**: `blender.mjs` downloads the place AND a surround sized from 3x the place plus every `map` camera key's footprint (+25 %); missing Terrarium tiles fall back to a parent zoom, Terrarium nodata (< -11000 m) = 0 m; the surround water uses the same 2D sea grade. Side-by-side check: `docs/part4/a2-handoff-2d-left-blender-right.jpg` (2D left, Blender frame 1 right).
- **Street level (A3)**: every `place` gets a fine "near" patch (default 0.75 m cells) around the actors' paths: quay edge (land >= water level + `quayM`), paving promenade along the water, a footpath under each walker path, procedural PBR ground picked from the drape colour (grass with worn patches / paving / dirt / sand, bump), and props (lamps, benches, bollards, trees, bushes). It fades in when the camera is < ~150 m above ground; from above you still see the drape (hand-off unchanged). Place key `"near": {center, sizeM, stepM 0.75, quayM 1.6, promenadeM 7, pathM 2.6, featherM 30, props:true, trees 40, bushes 220, treeSpacingM 13, lampSpacingM 18, benchSpacingM 28, bollardSpacingM 7, seed}` or `"near": false`.
  With `"osm"` on the place (geojson from `geo.ts osm` / `osm.mjs`): `highway` lines become asphalt roads (width by type or `width` tag) or raised paving strips (footway/path/pedestrian/cycleway/steps), parks/gardens/grass polygons become grass, buildings are extruded from `height` / `building:levels` with a window facade and grey roof (`buildingColor`). Frames: `docs/part4/a3-near-ground-f230-265-300-and-osm.jpg`.
- **Animation names (A5)**: `"anim"` is matched exact -> case-insensitive -> substring (`"walk"` finds `Walking`) -> the only action in the file (Mixamo exports name it `mixamo.com`; the log says which was used). No match = error listing the available names. `"anim":{"file":"walk.glb","action":"mixamo.com"}` borrows an action from another GLB when the bone names match (>= 60 %, else an error shows both bone lists). `"idle"` is optional (`"Idle"` if present, a name, `{file,action}`, or `false`).
- **Synth SFX (A6)**: the self-made synth pack is checked by format + duration (not sha256, the bytes differ between ffmpeg builds), so a fresh clone + `npm install` + `npm run doctor` regenerates it and reports 0 problems. `node scripts/sfx.mjs make --force` regenerates every synth sound.
- **In-app "3d" (A7)**: `"type":"3d"` is a DRAFT renderer only (simple shading, no satellite `place`, no near ground). `story.mjs` prints a warning when a non-draft build uses it. Final videos: `"type":"blender"` with the same spec.
- **Fast Blender previews (C1)**: `node scripts/story.mjs story.json job.json --draft` renders each uncached Blender scene as 3 key frames at 270x480 (~20 s, held as a stand-in `library/media/blender/<hash>.draft.mp4`) and starts the full render in the background (detached, resumable, `<hash>.mp4.log` / `.lock`). Preview the job right away; `render.mjs` swaps in `<hash>.mp4`, waiting for the background render if it is still running (or rendering it, resuming finished frames). `node scripts/blender.mjs spec.json sheet.png --seconds 10 --keys 5` = 5 evenly spaced frames at 270x480 as one PNG (~20 s). `blender.mjs ... --background` starts a detached full render of one spec.
- **Music by mood (C2)**: story `"music": {"mood":"mysterious", "volume":0.3, "start":0}` (or `"music":"mysterious"`, or `{"library":"<id>"}` / `{"file"}`) picks a library track tagged `music` + the mood (or stored under a `<mood>/` folder): a track at least as long as the video is trimmed, else the longest is looped; 0.5 s fade in, 1.5 s fade out at the end (`fadeIn`/`fadeOut`/`loop` override), ducked by the mixer: 15 dB under the voice (`volume` moves it inside 10 to 22, `level` is exact), 5 dB higher in pauses. `"from": 36` begins at second 36 of the track. By mood, tracks that a phone speaker can play (300-4000 Hz) and that build up come first; `qa` warns when the music is more than 20 dB under the voice on a phone. The credit line (Incompetech format for Kevin MacLeod) comes from the library item, so `credits.mjs` / `pack.mjs` list it automatically. An unknown mood prints the moods you have. Several tracks, drops and plain mood words: [scenes.md](scenes.md).
- **import-zip by folder (C3)**: `node scripts/library.mjs import-zip pack.zip [--licenses f.json] [--prefix name]`. Without `--licenses`, `licenses.json` / `credits.json` inside the zip are used; the music-pack format `{"mood/file.opus": {"title","mood","license","credit"}}` works (keys may be a path tail). Folder names become tags: sound-effect words (`whoosh(es)`, `pop`, `click`, `hit`, `impact`, `riser`, `ding`, `splash`, `boom`, `thud`, `transition`, `glitch`, ...) -> `sfx` + word, other audio folders -> `music` + folder (mood); an audio file <= 6 s outside known folders counts as sfx. Durations are recorded. Imported whooshes/pops/etc. replace the synth pack in auto SFX; OGG/Opus play in the mixer.
- **Encoding (C5)**: `render.mjs` writes H.264 High, yuv420p, CRF 18, `veryfast` preset (`--best` = `slow`, smaller file, ~3x slower encode), GOP 2 s, AAC 192k 48 kHz, `+faststart`. Loudness: two-pass gain to -14 LUFS, then a 4x-oversampled limiter at -2 dBFS so the true peak stays below -1 dBFS after AAC encoding. `inspect.mjs video.mp4 [dir] [--expect 1080x1920] [--strict]` checks all of that (plus black frames) and ends with `ERRORS: n`; `--strict` exits 1 on any.
- **doctor (C6)**: warns when less than 3 GB is free on the repo's disk, and shows the tile cache size and the library media size (Blender cache included).
- **One command (C4)**: `node scripts/make.mjs story.json out/ [--best] [--no-cache] [--thumb-at S] [--thumb-title T] [--sheet-only]` runs story `--draft` -> preview sheet (16 frames; Read `out/sheet-small.jpg`, `out/sheet.png` is the large one) -> captions repaired (`fixlook.mjs`) -> `render --cache` -> `inspect --strict` -> `qa` -> `credits` -> `pack` -> `thumb` (at `story.thumb.at` or 40 % of the length, title from `story.title`). Stops at the first failing step and prints every output path plus the time per step. Blender progress is in `library/media/blender/<hash>.mp4.log` while render waits.
- **Scene timing**: a scene with a fixed `"duration"` keeps it when timings come from the text (no voice file); before, the next scene/end card absorbed the extra time.
- **Map callouts** avoid pin labels and other placed labels (tries alternative offsets).
- **D acceptance run (sandbox, offline copy with `dem` instead of `eox`, no voice)**: 18.1 s 1080x1920 30 fps, inspect ERRORS 0, -14.1 LUFS, true peak -1.9 dBFS, qa 0 warnings. Blender scene 300 frames @540x960 6 spp = 10.7 s/frame on 2 cores (~54 min); compositor scenes 258 s. Remaining limits: Gemini voice + EOX/OSM/Poly Haven untested in the sandbox (hosts blocked / no key).
