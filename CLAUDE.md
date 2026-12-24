# Venoxal Flow — guide for Claude

Make a video without opening the app: write a **job file**, validate it, render it.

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
  `models[]` `{file|url|library, at|path, t, sizeM, heading, heightM, animSpeed}` GLB with AnimationMixer set per frame + soft contact shadow; `sun:{azimuth,elevation}`;
  `atmosphere:{vignette,grain,sky:{top,strength},haze}` (distance haze is automatic when pitch>20).
- Tiles: failed downloads retry 3x (1 s, 3 s); a still-missing tile is drawn from the nearest coarser ancestor (z-1..z-4). Sea is smoothed only over large water (lakes stay natural), per-tile gain harmonised, shore-distance sea colour.
- Cache: `node scripts/tiles.mjs stats | prune [--max-mb N]` (LRU); renders auto-prune to `VENOXAL_TILE_CAP_MB` (default 2000).
- Alpha overlay clips: asset kind `image-seq` (`"src":"/abs/seq_%04d.png"`, ProRes 4444 `.mov` is converted to PNGs automatically).

## Keys, voice, credits, QA (new)
- Keys: env vars OR files outside the repo: `$VENOXAL_KEYS_DIR/<name>` (default `~/.venoxal/keys/`), names `pixabay pexels freesound gemini sketchfab nasa datagov maptiler`. `npm run doctor` shows which are found and tests each with one request. Never paste keys in chat, never commit them.
- Voice: `node scripts/gen.mjs voice "<script>" [--voice Puck] [--style "calm documentary, warm"]` -> wav + `<name>.words.json` (faster-whisper word times; `--no-words` skips). In story.json `"voice":"gemini"` does this and syncs captions to the real words. Default voice Puck; model via `GEMINI_TTS_MODEL` (falls back through known TTS models on 400/404).
- story.json defaults: 9:16, 1080x1920 @ 30 fps for Shorts.
- `node scripts/credits.mjs job.json [--out credits.txt]`: YouTube description credits (EOX, (c) OpenStreetMap contributors when OSM is used, Freesound/Pixabay/Sketchfab authors + licence + link, Incompetech music line). Exit 1 if any asset is NC/ND/unknown licence.
- `node --import tsx scripts/geo.ts osm "<place>" [--bbox W,S,E,N] [--layers coast,buildings]`: Nominatim bbox + Overpass -> `library/osm/<place>.geojson`, then `"osm":[{"file":"<place>","layer":"coast"}]`. Needs internet to nominatim.openstreetmap.org and overpass-api.de.
- `node scripts/inspect.mjs video.mp4`: also reports scene cuts (scene>0.3), flat/empty patches (missing tiles), EBU R128 loudness + true peak (target -14 LUFS, peak < -1 dBFS), black frames, silence; plus contact sheets to Read. Caption-vs-label overlap: `node scripts/qa.mjs job.json`.
- Auto SFX now also covers areas, sprites, callouts (typing ticks), inserts and models. Full demo: `examples/story-full.json`.


## Part 2 features (scene cache, safe zones, camera, transitions, fx, brand, loop, thumb, 2 languages, pack, review)
Demo: `sh scripts/dev/make-demo-assets.sh` once, then `node scripts/story.mjs examples/story-full-v2.json job.json` (imported clip + safe captions + camera + transitions + card + spotlight + brand + loop).
- **Scene cache**: `render.mjs job.json out.mp4 --cache` renders per scene (`project.segments`, else 4 s) into `<out>.cache/<hash>_<a>-<b>.mp4`, joins with `-c copy`, mixes audio once. Only scenes whose clips/assets/globals changed are re-rendered (60 s video, 1 caption word changed: ~12% of full time). Limit: without a voice file, a caption word with a different length shifts later scenes (text-timed), so they re-render too.
- **Caption placement** (scene fields): `"caption":"top"|"middle"|"bottom"|<y%>`, `"avoid":[{"x":..,"y":..,"w":..,"h":..}]` (% boxes caption must not cover). Default stays inside the Shorts safe area (`scripts/lib/safezone.mjs`: top bar <10%, right rail x>86% y 40-85%, bottom >82%). 9:16 captions use x=45, `maxWidth` 76 (TextStyle `maxWidth`, %). `preview.mjs ... --safe-guide` draws the zones.
- **Camera on imported video/images** (scene fields): `"cam":[{"t":0,"zoom":1},{"t":2,"zoom":1.1,"x":-4,"y":0,"rot":0,"ease":"linear|in|out|inOut|kick"}]` (zoom log-space, x/y in %); `"speedRamp":[{"at":0,"speed":1},{"at":1.5,"speed":0.5}]`, `"freeze":[{"at":2.2,"dur":1}]`, `"reverse":true`; `render.mjs --blur [N]` blurs fast moves.
- **Transitions**: scene `"transition":"whip|zoom|flash|dip|glitch|luma|punch|dissolve"` or `{"type":"whip","dur":0.45,"dir":"left"}`; story-level `"transition"` is the default. Auto SFX per type. Previous clip is extended by the transition length (video gets a hold remap).
- **fx overlays** (scene `fx:[...]`, scene-local seconds, % positions; `src/engine/fxRenderer.ts`): `card` `{src, at:[x,y], w, t, dur, tilt, border, shadow, caption, pop|slide, pointTo:[x,y]}` (video src is turned into a 12 fps PNG sequence <=640 px), `arrow|circle|underline|box` (draw-on), `spotlight` `{keys:[{t,at,r}], polygon, feather, dim, desat, pulse, ring}` (dims everything drawn before it in the fx list), `logo`, `banner`, `title` `{text, stroke, glow}`.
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
node scripts/library.mjs verify                  # must pass before publishing a video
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
Demo: `node scripts/story.mjs examples/story-blender-v2.json job.json && node scripts/render.mjs job.json out.mp4` (satellite flight into Halifax harbour -> dissolve into the Blender shot of the same place -> walker on the waterfront + boat on the harbour). Needs a rigged GLB with a `Walk` action at `library/media/models/walker.glb` (e.g. a Mixamo character exported as GLB) and `python3 scripts/dev/make-boat-glb.py` once. Offline: replace `"eox"` with `"dem"`.
- **place** object `{"kind":"place", "center":[lon,lat], "sizeM":4000, "aspect":1.6 | "bbox":[w,s,e,n], "segments":360, "drape":{"source":"eox"|"dem"}, "osm":..., "exaggerate":1, "bathymetry":false, "detail":0.35}`: height mesh from AWS Terrarium, satellite drape on the SAME Web Mercator pixels as the 2D map, sea level clips to the picture's water, water shader (2D-matched deep/mid/shallow sea grade by shore distance, foam, animated waves, reflections). Tiles are fetched by node into `library/tiles/` before Blender starts. `detail` = metre-scale colour variation so the low-res drape is not flat green at street level (invisible from above).
- **map camera key** `{"t":0,"map":{"center":[lon,lat],"zoom":14,"pitch":0,"bearing":0}}`: same projection as the 2D geo camera (vfov 36.87°, altitude from zoom; `zoomForRes` makes framing resolution-independent in both). End the 2D geo scene on the same key and put `"transition":{"type":"dissolve","dur":0.4}` on the Blender scene: the hand-off frame matches (checked side by side). Then tilt with more `map` keys and switch to `orbit` keys. Drape/sea emission fades from 1 (top-down, = map colours) to 0.5 at >=30° pitch and further near the ground, so close shots get real shading.
- **orbit follow**: `"orbit":{"target":{"follow":"<object name>","offset":[0,0,1]},"radius":9,"azimuth":250,"elevation":14}`; metre/lon-lat targets snap to the ground. Put a wide orbit key (radius ~45 m) between the tilted map key and the close orbit so the camera does not dip.
- **characters**: `{"kind":"glb","name":"walker","file":"library/media/models/walker.glb"|"library":"id","anim":"Walk"|{"file":"other.glb","action":"Walk"},"heightM":1.75,"path":[[lon,lat],...],"t":0,"speed":<m/s, default = natural stride speed>,"strideM":<optional>,"idle":"Idle"|false,"turnRate":...}`; path entries may be stop events `{"anim":"Idle","dur":2}`. Feet are planted (playback rate = speed / stride, per-frame ground snap via BVH, foot offset from the skinned mesh), smooth turning, contact shadow. Stray unskinned meshes inside a rigged GLB are hidden. Checked: a Mixamo Soldier walks 22 m over 9 m-amplitude terrain, planted foot moves <=3 mm across 12 frames. `VENOXAL_DEBUG_CHAR=1` prints foot/root positions.
- **props / boats**: `{"kind":"glb","sizeM":14,"heading":deg,"at":[lon,lat]}` snaps to the ground; `"onWater":true` + `path` + `speed` = floating mover with bob/roll (`bob`,`roll`) and a V wake (`wake:false` to drop); warns "boat on land" if the path leaves the water. Any named mover can be a `follow` target.
- **look**: physical sky (`dust` 1.0) or `hdri` (file or library id; Poly Haven CC0 via library.mjs, untested here: polyhaven blocked), `sun:{azimuth,elevation,glint}`, soft shadows, view `Khronos PBR Neutral` for place scenes (keeps satellite colours) else AgX, distance haze relative to camera distance, off below 15° pitch.
- **speed (B6)**: Cycles CPU, adaptive sampling + OIDN, persistent data, simplify, max 3 bounces, default 8 spp. Measured on 2 cores: 1080x1920 @12 spp = 77-131 s/frame (target <=20 s NOT reachable on 2 cores); 540x960 @8 spp = 16-24 s, @4 spp = 11-16 s with nearly identical look. So render Blender scenes at 540x960 (story.mjs default for 9:16) and let the 1080x1920 render upscale. EEVEE headless works (needs libEGL; software GL) but was slower: 83-248 s/frame at 540x960. Resumable: `--frames a-b` or `--frames 1,50,120`, `--resume`, `--keep-frames`; one `FRAME n/N s` line per frame + mean/max at the end.
- **library import-zip (B7)**: `node scripts/library.mjs import-zip pack.zip --licenses licenses.json [--allow-sa]` imports GLB/OGG/Opus/WebP/... with licence + credit per file (keyed by file name or path); NC/ND/unlisted files are skipped. `credits.mjs` lists GLBs/HDRIs used inside Blender scenes plus the EOX/OSM lines for drapes.
- Limits: EOX drape is ~z15 (blurry at street level; `detail` hides it a little); no real building meshes unless `osm` is given; HDRI and EOX drape untested in the cloud sandbox (hosts blocked; `dem` drape used for checks).

## Part 4 (final round): water mask, hand-off, street level, music, one-command make
- **Open-sea water (A1)**: `openSeaMask()` (tileRenderer.ts) / `open_sea()` (render3d.py) keep only water connected to the open sea (frame edge or >=1.2 % of the picture, specks removed); the shallow-turquoise tint is a soft low-saturation band along that coast, never on lakes, land or dark/grey urban pixels. Same classification in the 2D map and the Blender drape/water, so the hand-off matches. Dark deep sea counts as water (`dark` term in `waterW`).
- **Hand-off (A2)**: `mapFootprint()` (scripts/lib/place.mjs) computes the ground the first `map` camera key sees (+15 % margin); `preparePlaces` downloads DEM+drape tiles for it (`o.surroundSpec`) so Blender frame 1 has no rectangle/navy border. Missing Terrarium tiles/nodata = sea level, missing drape tiles come from a coarser ancestor. Check by looking at the last 2D frame and Blender frame 1 side by side.
- **Street level (A3)**: every `place` with a walker/character gets a `waterfront` overlay (option `"waterfront": false | {sizeM:300, texRes:1536, quayWidthM:4, promenadeM:7, roadWidthM:7, road:true, groundWidthM:22, quayHeightM:0.9, props:true, buildings:true, buildingCount:22, buildingMinDistM:40, seed}`): smooth raised quay along the shore (signed distance from the water mask), brick-pattern promenade, asphalt street with centre line + pavement, lawn verge, footpath along the character path, bollards/lamps/benches, facade buildings (windows + roofs, `facade_material()`). It is added to the ground used for foot/prop snapping. `VENOXAL_DEBUG_SHORE=1` prints lon/lat points on the promenade — use them for walker paths (`examples/story-blender-v2.json`). With OSM (`place.osm`) `build_osm` adds extruded buildings with the same facade material, roads by highway class (`ROAD_W`, `hw` property, `width`), footways/paths, parks/landuse grass. `scripts/osm.mjs fetch ... --layers streets,landuse,quay,buildings,coast` (new layers). OSM could not be fetched in the cloud sandbox: tested with a hand-made GeoJSON only.
- **Boat / animations (A4, A5)**: `python3 scripts/dev/make-boat-glb.py` writes `library/media/models/boat.glb` from any cwd; a boat may be `{"library":"<id>"}`. Character `anim` falls back: exact -> case-insensitive -> substring -> the only action -> error listing the action names; `{"file","action"}` borrows an action from another GLB.
- **Library (A6)**: `library verify` checks self-made items (`source: self-made...`) by header/size instead of sha256; `node scripts/sfx.mjs make --force` rebuilds the synth pack.
- **3d vs blender (A7)**: the in-app `"type":"3d"` scene is a DRAFT (no PBR/real water). story.mjs warns; `"render3d":"blender"` in story.json (or `--blender3d`) renders every 3d scene with Blender from the same spec.
- **fx card video (A8)**: `fps` on a card (24 default, 30 max).
- **Fast Blender (C1)**: `node scripts/story.mjs story.json job.json --draft [--bg]` uses a 3-key-frame placeholder for Blender scenes (seconds), `--bg` starts the real render detached (`library/media/blender/<hash>.log`); `render.mjs` waits for / resumes it and swaps the final mp4 in. `node scripts/blender.mjs spec.json sheet.png --keys 5 [--seconds S --res 270x480]` renders N key frames into one contact sheet (~15 s).
- **Music by mood (C2)**: story `"music":{"mood":"mysterious","library":"<id>"?,"start","volume"}`: picks a library audio item tagged `music` + the mood (prefers tracks long enough; deterministic by title), fade in 0.5 s / out 1.5 s, loops only if shorter than the video, ducks under the voice; credit line via `credits.mjs`/`pack.mjs` (Incompetech line automatic). No match = warning, video continues without music.
- **Packs (C3)**: `library.mjs import-zip pack.zip --licenses credits.json [--prefix p]` tags audio by folder (`whoosh/` -> `sfx,whoosh`; `mysterious/` -> `music,mysterious`), accepts the music credits format `{"mood/file.opus": {title, mood, artist, license, credit}}`, stores `duration`; OGG/Opus play in the mixer (auto-SFX prefers real items tagged `sfx`+word).
- **make (C4)**: `node scripts/make.mjs story.json out/ [--best] [--draft] [--no-cache] [--keep-going] [--blur N] [--thumb-at S]` = story -> preview sheet -> render (scene cache) -> inspect -> qa -> credits -> pack -> thumbnail; stops at the first real problem (non-zero exit or an inspect warning) and prints the paths of the mp4, contact sheet, upload.txt, thumbnail.
- **Encoding (C5)**: final mp4 = H.264 High, yuv420p, CRF 18, `veryfast` (`--best` = slow), AAC 192k 48 kHz stereo, +faststart, -14 LUFS / true peak < -1 dBFS; `inspect.mjs` prints a "delivery format" line (use `--expect 1080x1920@30`).
- **doctor (C6)**: warns when free disk < 3 GB, shows tile-cache and library size.

## Part 5: real imagery anywhere, 3D on the map, cut-away scenes, look QA
- **Imagery mosaics (A1)**: `node scripts/imagery.mjs build <name> --bbox W,S,E,N [--dates 2016-06-01/2023-08-31] [--zooms 6-14] [--source auto|sentinel2|landsat] [--max-cloud 15] [--max-scenes 12] [--force]`
  -> `library/tiles/img_<name>/` + `source.json` (nativeRes, fetchMaxZoom = native zoom, maxZoom, bounds, credit). STAC: Microsoft Planetary Computer (anonymous SAS token), earth-search fallback.
  Sentinel-2 L2A (10 m, SCL mask) first, Landsat C2 L2 (30 m, QA_PIXEL mask) when S2 has no pixels (S2 swaths stop ~83.4 N even where granules are listed). Best-pixel (clearest scene first), small holes filled, white balance on the brightest clear pixels, filmic tone curve. `imagery.mjs list`, `imagery.mjs hosts` (reachability). Needs rasterio: `python3 -m venv ~/.venoxal/geoenv && ~/.venoxal/geoenv/bin/pip install rasterio numpy pillow` (or `IMAGERY_PYTHON`). Credit lines come from source.json (Copernicus / USGS).
- **Source chain (A2)**: `"basemap":{"chain":[{"source":"eox","maxLat":82.8},{"source":"img_qeq"},{"source":"gibs","date":"2021-07-12"}],"chainHarmonise":1}`: built into `library/tiles/chain_<hash>/` by `scripts/lib/derive_tiles.py` (plain python3+numpy+PIL): feathered coverage per member (lat band >= 48 px and >= 0.6 deg, mosaic bounds >= 40 px, EOX flat no-data fill above 81 N detected, black no-data), colour of every lower member matched to the member above it with a Lab mean/std transfer measured on their real overlap (no LUTs). Stats cached in `chain_<hash>/stats.json`. Member options: `maxLat`, `minLat`, `bbox`, `feather`.
- **GIBS (A3)**: `{"source":"gibs","layer":"MODIS_Terra_CorrectedReflectance_TrueColor","date":"2021-07-12","level":9}` (public domain). De-blocked automatically: wherever a tile is magnified > 1.5x over the 250 m native pixel it is box-downsampled to native and bicubic-upsampled; z > level are derived the same way.
- **Resolution guard (A4)**: every source has a native m/px (`src/engine/sources.js`, mosaics from source.json). `preview.mjs` prints `WARNING blurry imagery` time ranges (`--res-step 0.5`), `qa.mjs` warns too (`--no-res` skips the low-res render pass).
- **Detail synthesis (B3)**: above 1.5x magnification (full at 6x) the tile pass adds world-locked detail: floe edges, wandering pressure ridges, rubble, melt ponds (ice), rock/gravel grain (land), moving ripples (water). `basemap.detail:false | {strength, melt}`.
- **Cloud fly-through (A5)**: camera key `"clouds":{"density":0.7,"dur":0.8,"at":<s before the key>,"seed"}` (or `true`): parallax cloud layers expand with the zoom and hide the switch between imagery levels.
- **DEMs (B1)**: tile sources `cop30` (Copernicus GLO-30), `arcticdem` (ArcticDEM v4.1 32 m, EGM2008 geoid applied: it is ellipsoidal), `demauto` (terrarium unless the tile is junk = flat/constant, then ArcticDEM > 60 N else Copernicus). All in Terrarium encoding (`scripts/lib/dem_build.py`, rasterio). Blender place `"dem":"auto"` (default) | `terrarium` | `cop30` | `arcticdem`; place `"seaIce":true` keeps the satellite ice as the surface (only dark leads are water).
- **3D on the 2D map (B2, C1)**: geo `islands:[{polygon|at, sizeM:[w,l], heading, heightM, style:"arctic-gravel|debris|rocky|sand|tropical", snow, foam, seed, t, dur}]` = procedural 3D island (hummocks, 6 cm/px gravel texture, instanced boulders, wet band, foam ring); real sun shadows for islands and models (shadow catcher, `models[].shadow:"blob"` = old blob).
  `models[]` new: `spin:{node:"rotor",rpm:300,axis:"y"}` (array allowed; node name or part of it), `bank` (deg per deg/s, default 0.35 when flying), `land:{t, at?, dur:4}`, `takeoff:{t, dur:3}`, `heightM` = altitude. Rulers/glow lines/decals are drawn over the 3D layer. Procedural CC0 helicopter: `python3 scripts/dev/make-heli-glb.py` (bpy) -> library item `helicopter` (nodes `rotor`, `tailrotor`).
- **Drive library (C2)**: put `venoxal_library_manifest_v2.json` (+ `credits_3d_CCBY_v2.txt`) and the needed ZIP parts in `library/incoming/` (Drive connector `download_file_content`; gitignored). `node scripts/library.mjs find helicopter --type model` (local index + manifest, says which part holds it), `library.mjs import-manifest library/incoming/venoxal_library_manifest_v2.json --ids seahawk [--type model]` (licence from the part's licenses.json, `_CC0` parts, or the CC BY credits by Sketchfab uid prefix), `library.mjs thumbs [--out sheet.png]` (Blender contact sheet of GLBs). Never open the Drive "API Keys" folder.
- **Sketchfab (C3)**: `library.mjs fetch sketchfab "<query>" [--license cc0,by] [--pick N]`: search needs no key; download needs `SKETCHFAB_API_KEY` (env or `~/.venoxal/keys/sketchfab`); 25 s pause between downloads; meshopt decoded + 1024 WebP textures via `npx @gltf-transform/cli`.
- **Cut-away section (D1)**: Blender objects (scripts/blender/section.py): `{"kind":"section","widthM":150,"lengthM":50,"depthM":26,"water":{top,bottom,scatter,absorb,density},"murk":{from,to,t0,t1},"caustics":true,"rays":6,"particles":500,"seabed":{color,rocks,layer},"groundM":60,"ice":{thicknessM,coverage,gap:[x0,x1],seed},"ruler":{x,stepM,label,textM,color},"cut":{t,dur}}`,
  `{"kind":"iceberg","at":[x,y],"widthM":60,"lengthM":42,"draftM":26,"freeboardM":2.6,"debrisCap":1.2,"seed"}`, `{"kind":"lidar","from":[x,y,z],"toX":[a,b],"z","t","dur","beams"}`, `{"kind":"drill","at","z"}`, `{"kind":"gravimeter","at","z"}`, `{"kind":"sounding","at","depthM","t","dur"}`. Local metres; the slice face is y = -lengthM/2 (camera at south). `pos`/`look` keys use the old order `[x, up, south]`.
- **Dive hand-off (D2)**: story visual `{"type":"section","spec":{...}}` = a Blender scene; with no camera or a first key `{"map":"auto"}` it starts on the previous geo scene's last camera key (put a `place` object with the same drape, e.g. `img_<name>`, `"seaIce":true`, and `"water":false` in the spec). `section.cut:{t,dur}`: at t the world in front of / over the slice fades out (place, surround, sea), the section's own surface fades in -> top view -> waterline -> cut-away with no hard cut. Demo: `examples/story-qeqertaq.json` (D3).
- **Look QA (E1)**: `qa.mjs job.json video.mp4 --look <reference_dir>` (stills or videos of the target look, e.g. GeoGlobeTales frames): sharpness (Laplacian variance), colourfulness, flat-area ratio per second vs the reference 25th/75th percentiles; time ranges + `<video>.look_worst.png`. Without a dir: built-in defaults.
- **Collisions (E3)**: decals and sprite labels move to the nearest free spot (or shrink to 0.85/0.7) away from the caption band, pins/labels, callouts and each other (`src/engine/layout.ts`); `qa.mjs` reports what still overlaps (map texts vs each other and vs captions on screen at that time).
- **Looks (E4)**: story `"look":"ggt"` (vibrant-natural grade, crisp highlights, thin white outlines + soft glow, light grain, vignette) | `"knowledgia"` (calmer, warmer, dark outlines, more vignette). Only fills unset values (basemap sat/contrast, country stroke/glow/alpha, atmosphere, project adjustments).
- **Parallel render (F1)**: `render.mjs job.json out.mp4 --jobs N`: frame chunks in N processes (own browser each), joined with `-c copy`, one audio mix. Tiles/models are on disk already (renderer plans + downloads once).
- **Fixed (E2)**: preview sprites/labels/glow were up to 2.9x too big at preview scale (`uiScale = max(W,H)/1920`, final export unchanged); inserts without `fadeZoom` are always visible (was [14,16]); fx `title.strokeWidth` <= 1 = fraction of font size, > 1 = px at 1080 wide; synth SFX carry no sha256 (verified by WAV header); `music.fadeOut` (default: fades only after the last on-screen text, 0.3-3 s) and `music.tail` (seconds of music-only outro).

### How to make it look like GeoGlobeTales
1. Never show blurry imagery: run `preview.mjs` and fix every `WARNING blurry imagery` range: build a mosaic (`imagery.mjs build`) for close-ups, put it in a `chain`, or zoom out. Above native resolution B3 detail keeps ice/land textured, but a sharper source is always better.
2. Hide big zoom jumps with `"clouds"` on the camera key that changes imagery level; use `ease:"kick"` for fast-start/long-settle moves.
3. Real 3D things on the map: `models[]` (GLB, shadows, spinning rotors, landing) and `islands[]`, not flat icons. Rulers and labels go on top.
4. Explain what is under the surface with a `section` scene that starts on the map's last view (dive hand-off) instead of a 2D drawing.
5. `"look":"ggt"`, thin bright outlines, captions inside the safe zone, then `qa.mjs job.json video.mp4 --look <GGT stills>` and fix the flagged seconds.
