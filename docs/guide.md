# Venoxal Flow: full guide

Read [QUICK.md](QUICK.md) first; this page has the rest, by subject. Look up one point here, do not read it whole.

Videos are made from **ready-made parts**. Name a scene and fill in words and numbers. Do not draw maps or charts, or write
render code, unless the catalogue has nothing that fits. Videos are in English unless asked otherwise.

## Fastest way: a recipe
```
node scripts/scenes.mjs              # all scenes, overlays, looks and recipes, one line each (read this once)
node scripts/scenes.mjs history      # fields + example of one recipe or scene
node scripts/scenes.mjs sheet x.png  # one labelled picture of all scenes
node scripts/make.mjs story.json out/   # story -> preview sheet -> video -> checks -> credits, upload text, thumbnail
```
Recipes: `top5`, `history`, `country`, `compare`, `news`, `data`, `quiz`; map stories with hook, questions and reveal: `border`, `island`, `formed`, `war`, `vanished`, `wonder`, `disaster`; whole stories with turn and late answer: `feeling`, `reasons`, `journey`, `conquest`, `whycountry` (`seed` = other pictures, same words). A whole video is one small file:
```json
{ "recipe": "country", "data": { "country": "Japan", "intro": "Japan is made of thousands of islands." } }
```
Style of the whole video: `"theme": "ggt"` (satellite, fast) or `"knowledgia"` (relief map, historical). Or pick scenes yourself (`say` = the spoken words, timing and captions follow from it):
```json
{ "title": "Trade", "look": "earth", "voice": "gemini", "scenes": [
  { "use": "map.route", "from": "Mumbai", "to": "Dubai", "vehicle": "ship", "say": "Ships leave Mumbai every day." },
  { "use": "chart.bars", "title": "Exports", "unit": "B", "items": [{ "label": "UAE", "value": 35 }], "say": "..." } ] }
```
- Look at the preview sheet (`--sheet-only` stops there) before the full render: open `sheet-small.jpg`, not `sheet.png` (a third of the usage). Wrong names or fields give one message listing every problem.
- Numbers and dates in a video must come from a source you checked, not from memory.
- Long videos (10 min and more) work the same way; check with `render.mjs job.json out.mp4 --draft` first. Stopped halfway: run it again, it goes on.
- `node scripts/analyze.mjs video.mp4` (MCP `analyze_video`) measures any finished video: read the report, look at `sheet.jpg`. `look.mjs job.json` finds overlaps and cut-off text.
- Finished video: `look.mjs out.mp4 --risky` = the frames most likely to be wrong on one picture. `style.mjs mine.mp4 reference.mp4` compares rhythm and sound.
- Only the sound changed: `make.mjs story.json out/ --audio-only`. Only captions: `render.mjs job.json out.mp4 --captions-only` (seconds instead of minutes).
- Camera rhythm of the maps: `"cameraRhythm": "kick"` (on in `ggt`) = a new fast move on a spoken word every 1.5 to 3 s; `node scripts/rhythm.mjs job.json sheet.jpg` measures it.
- `"natural": true` (story or scene) = zoom time from zoom size, speed limit, things come slightly apart. `make.mjs` names robotic scenes before the render (`node scripts/robot.mjs story.json`): fix those first. Then `node scripts/empty.mjs story.json` (runs by itself too): where only map and caption are to be seen, with an element to add.
- Map tools: `enter: "trace2"`, `fill: "lines"`, `group`, `mapCard`, `morphFrom`, `glow`, `sweep`, `curve`, elements `zone`, `ring`, `card`, `area` (own GeoJSON/KML/GPX), `repeat`, transition `ink`: "New map tools" in docs/scenes.md, sources in [docs/tools-geo.md](tools-geo.md).
- Whole Short in one camera flight: one `map.flight` scene, points with `word`, `fit`, `follow` (ship, line tip), `style`; into and out of 3D without a cut.
- Space to ground in one flight: `map.flight`, then `shot.ground` (3D). Flags in the country shape: `"countries": ["Denmark"]`.
- Own 3D scene from things and actions on spoken words: `shot.build` (land, cut open, drill, scan, top view). Rulers, labels, arrows on 3D things: scene field `labels`.
- Zoom from the map into a whole 3D city: `map.city` (real houses of OpenStreetMap, Google and Microsoft through Overture Maps; made-up ones only where streets have none). `shot.city` with `"houses": "all"` = the same city without the zoom.
- Real city: `shot.city` (OpenStreetMap buildings, windows lit at `"time": "night"`), from the air down into a street.
- Text on the map ground, along rivers, coasts, borders, or as 3D letters: element `name`. Text, arrow, circle or picture pinned to real footage: scene field `track` (grid: `track.mjs clip.mp4 grid.jpg`).
- Photo or video without its background: scene field `cutout` (words can pass `behind` it), map element `cutout`, `stand` in 3D shots.
- One look over everything: `"finish": "cinematic" | "clean" | "documentary"`, colour table `"lut": "x.cube"`. Texts stay sharp and uncoloured.
- Living map: `"alive": true` (story, scene or object) = sway, clouds with shadows, waves, dust, splash; `snow` and element `smoke` on request.
- Quick render is the default; `--best` = map grounds with every dot and a slow encoder (final version, if wanted).
- Old borders of any year: `map.realms` or `"fit": "Prussia 1800"` (`scenes.mjs realms <name|year>`). Stickers that react to words: element or overlay `sticker` (`scenes.mjs stickers <word>`). Realistic, kept off names and sized by the app; famous people = old paintings by name (`scenes.mjs people`). Old look: `"table": true`, elements `banner`, `scroll`.
- Ground from real data (one element each): `drain`, `flood` (sea, river, dam, tsunami), `sun`, `flows` (wind, currents), `towers` (people), `block` (land rises out of the map), `photos` (years); `character` = country with a face; `"source": "sharpest"`; `"year": 1812` = old borders on every map.
- A video that holds: `"guide": true`, `hush`, `motif`, `soundPlace`, `air`, `bet`, `hidden`, `opens`/`closes`, `openings`, recipe `feeling`; `node scripts/holds.mjs story.json`. All in docs/scenes.md, "Ground from real data".
- Phone copy: `make.mjs ... --drive` also makes `video-drive.mp4` (under 7 MB); `video.mp4` stays the one for YouTube. Before the render, covered words (`fixsound.mjs`) and captions lying on something (`fixlook.mjs`) are repaired by itself.
- Status: `node scripts/status.mjs` (keys, tools, disk, hosts, library, running videos with percent; `--runs` = only the last). Long video: `make.mjs ... --background`.
- Real sounds are there by themselves (`library/starter`), music is fetched by `make.mjs`. More of them, 3D models: `node scripts/packs.mjs need story.json` names the exact files of the owner's Drive library to fetch, then `packs.mjs import <folder>`.
- Music: `"music": {"mood": "cinematic" | "adventure" | "mystery" | "epic"}` (real instruments); fetch pieces with `node scripts/library.mjs incompetech "<title>"` or `--mood cinematic --count 5`. Never generate music in code.
- Full reference: [docs/scenes.md](scenes.md). Example: `examples/story-ready-made.json`.

## In the open editor (MCP)
`list_scenes`, `add_scene`, `make_recipe_video`, `script_to_video` (a scene may have `"scene": {"use": ...}` instead of media),
then `capture_frame` / `review_video` / `export_video`. Noisy sound: `clean_audio`. Hook for the first 3 s: `add_hook`.
YouTube upload: `prepare_youtube_upload`, show the person, `upload_to_youtube` only after their yes. All tools: [docs/claude-mcp.md](claude-mcp.md).

## Setup and checks
- `npm run doctor` shows what is missing. Fresh checkout: `bun install`, then `npm run setup:jobs`. ffmpeg must be on PATH.
- Tests: `npx tsc --noEmit`, `npm test`, `npm run test:jobs`, `npm run smoke`.
- App: `npm run dev`. Job files: `render:job`, `preview:job`.

## Only when the ready-made parts are not enough
Search [docs/job-files.md](job-files.md) (long, do not read it whole): hand-written job files, street-level satellite maps, Blender 3D,
photos and clips with camera moves, transitions, fx overlays, brand kit, loops, two languages, asset library, scene cache.

## Free API keys
Put in `.env`, `~/.venoxal/keys/<name>`, or one file `~/.venoxal/keys/venoxal_keys.txt` (`name=key` lines), never in chat or git: `PIXABAY_API_KEY` (pixabay.com/api/docs), `PEXELS_API_KEY`
(pexels.com/api), `FREESOUND_API_KEY` (freesound.org/apiv2/apply), `GEMINI_API_KEY` (aistudio.google.com/apikey).
Library rules: NC, ND and unknown licences are refused; run `node scripts/credits.mjs job.json` before publishing.
