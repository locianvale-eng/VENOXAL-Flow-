# Master fix: progress

Branch `claude/master-fix`, one PR to `main`. A new chat can go on from this file alone. Tick an item only after it was run.
Rules: English code and docs, Hindi (Devanagari) chat, small commits, a failing test first, look at every rendered picture,
no NC or unknown licences, no keys in git, never overwrite other chats' branches, everything free. India's official borders stay.
Tests: `npx tsc --noEmit`, `npm test`, `npm run test:jobs`. Another thread owns videos over 1 minute, the video analyzer and general speed.

## Phase A: broken things
- [x] A1 One model loader `src/engine/modelLoader.ts` (GLB, GLTF + files or zip, FBX, OBJ, Draco, Meshopt, KTX2), animation picker, models kept after reload, live 3D clips on the timeline and in the MP4, whole project as one `.venoxal.zip` (`modelLoader.test.ts`, `npm run smoke:media` in a phone-size browser)
- [x] A2 Full-length sound, all formats also without a type, Voice/Music/SFX guess with own tracks, music ducks under the voice, media kept after reload (`audioImport.test.ts`, `npm run smoke:media`: 65 s m4a, 90 s opus)
- [x] A3 Music stays after the voice ends, 22 dB under the voice, rises in pauses, loop videos without fades (`scripts/audio.test.mjs`); `inspect.mjs --job` measures music under speech and silence > 1 s
- [x] A4 `scripts/requirements.txt` (av<16), `setup-whisper.mjs`, errors shown, `doctor` transcribes 2 s, script spelling on real word times + list of differing words (`scripts/whisper.test.mjs`). Not testable in the cloud sandbox: the model download (huggingface.co is blocked there)
- [x] A5 `make.mjs` finishes every step, one summary, `--verbose`, `--json`, logs in `out/logs/`
- [x] A6 Licence names (Sketchfab, CC links), FBX/OBJ -> GLB, folder import with separate licence lists and LICENSES.md, ambience, Sketchfab, Poly Haven HDRIs and textures (`scripts/library.test.mjs`). Real Sketchfab/Poly Haven downloads not run (no key, host blocked in the sandbox)
- [x] A7 Blender camera follows static objects; geo and blender specs are checked with "did you mean" (`scripts/speccheck.test.mjs`)
- [x] A8 One imagery licence table `scripts/lib/imagery.mjs`; EOX 2018+ NC, MapTiler, Google, Esri refused (`scripts/imagery.test.mjs`)
- [x] A9 `.github/workflows/check.yml`: green on GitHub for PR 19

## Phase B: map and 3D quality
- [x] B1 old satellite engine colours = ready-made maps, no jump between them. Done: looked at (before-after.jpg)
- [x] B2 less haze, real sky at high pitch. Done: looked at
- [x] B3 terrain relief, exaggeration, also ready-made maps. Done: looked at; heights from public tiles
- [x] B4 camera default: move every 1.5-3 s, fast start, soft settle, drift. Done: default camera of every map scene
- [x] B5 two map scenes = one continuous flight. Done: looked at: India -> route -> Dubai -> close-up without a jump
- [x] B6 labels never cover things, short and timed to the words. Done: `labelAnchor.ts`, look.mjs finds covered words
- [x] B7 `map.route` with real 3D vehicles. Done: plane, ship, train, truck, car, helicopter ... looked at
- [x] B8 front/up/size/ground offset per model, 4-view check picture. Done: `model-check.mjs`; files that were never checked are measured on the fly (`modelMeasure.ts`), also `models` on job-file maps
- [x] B9 date line (Fiji). Done: Fiji looked at
- [x] B10 sharp imagery `s2`, polar, USGS, `imagery.mjs check`. Done: s2, landsat, gibs, usgs; editor too (`server/tileRoutes.ts`)
- [x] B11 OpenFreeMap buildings and roads. Done: live check in the open network, central Delhi: 1600 buildings and 2802 roads in 0.7 s; 5 m = unknown height is estimated, result cropped to the box
- [x] B12 Blender look: no false sea, trees, grass, HDRI, shadows. Done: Kyiv looked at
- [x] B13 4 s 3D scene under 8 min on 2 cores. Done: 4 min 40 s for 4 s on 2 cores (before 6 min 52 s, first version about 20 min)
- [x] B14 sprite size preview = render, `inserts` fadeZoom, fx title strokeWidth. Done: done

## Phase C: ready-made parts
- [x] C1 themes `ggt` / `knowledgia`, `seed`, `scenes.mjs sheet`
- [x] C2 border, island, skydive, river, orbit, truesize, zoomout, loop
- [x] C3 on-map elements (`elementList.ts`, 19 types)
- [x] C4 `shot.*` 13 scenes (`shots.ts`, `scripts/blender/shots.py`), models by word: library, else built in (`public/assets/vehicles`)
- [x] C5 `cut.*` ten scenes (`cuts.ts`, `scripts/blender/cutaway.py`)
- [x] C6 8 hooks, 5 endings (`hooks.ts`); no automatic subscribe scene
- [x] C7 7 recipes (`storyRecipes.ts`), own voice file
- [x] C8 sounds by meaning (`scripts/lib/sounds.mjs`), music by mood with drop, several tracks (`scripts/lib/music.mjs`)
- [x] C9 idle, walk, run, march, talk, point, wave, shocked, sit, salute for every skeleton, lips from the voice (`scripts/blender/poses.py`)

## Phase D: easy for Claude and the phone
- [x] D1 quiet output (`make.mjs` done), CLAUDE.md under 4 KB Done: every script prints a short summary; make.mjs keeps full logs in out/logs, `--json`; CLAUDE.md under 4 KB.
- [x] D2 `status.mjs` Done: `scripts/status.mjs` (`--runs`, `--json`), tested in runs.test.mjs.
- [x] D3 `packs.mjs` Done: `scripts/packs.mjs` need / import / export / update, list in library/packs.json, tested in packs.test.mjs.
- [x] D4 resume everywhere Done: make.mjs `--background`, percent, refuses a second run in the same folder, stop + run again reuses finished parts (tried: 1 of 2 parts reused).
- [x] D5 look QA: `scripts/look.mjs`, also a step of make.mjs
- [x] D6 phone screens: Scenes & Maps (`src/views/ScenesScreen.tsx`, form logic `scenes/sceneForm.ts`, small pictures `public/scenes` from `scenes.mjs sheet x.png --thumbs`), Library (`src/components/LibraryView.tsx`, server `server/libraryTools.ts`), one Import button, MCP tools search_library / add_library_item / make_story_video / story_video_status; fake plugins and file sizes gone
- [x] D7 upload pack: `scripts/lib/pack.mjs` (tests in `scripts/pack.test.mjs`): 3 titles, description with story `sources` and credits, tags, pinned question about the topic; thumbnail from the best map or 3D moment with 2-3 big words, scene titles hidden (looked at)

## Final acceptance test
- [x] 1 fresh clone: setup:jobs, dev, build, npm test, test:jobs, smoke, smoke:media all exit 0
- [x] 2 phone-size browser (390x780): GLB with an off-centre pivot, animated GLB, FBX, 65 s m4a, 90 s opus; all visible, full length, still there after a reload; MP4 of 93.5 s with all five exported in 143 s (software graphics). Found and fixed on the way: a change made just before closing the page was lost (`useAutosave.ts`, checked in smoke); the first voice and music now start at 0 (`soundStart`).
- [x] 3 Short of 51 s from a 13-line story (10 ready-made scenes, satellite dive, Blender ship, 3D ship on a route, voice file, music, SFX): 1080x1920, 30 fps, -14.3 LUFS, true peak -1.8 dBFS. The voice was made with espeak-ng (no person's recording here). Found and fixed on the way: canals and rivers were see-through close up, desert burnt out (`tileRenderer.ts`), a caravel was picked as the default ship (`library.mjs`), route labels sat too close to the captions.
- [x] 4 contact sheet + before/after pictures  - [x] 5 Hindi summary

## Not possible or not proven
- Overpass (overpass-api.de) refused the connection even with open network; OpenFreeMap is used for buildings and roads.
- No Whisper model could be downloaded in the sandbox (huggingface.co is blocked), so caption times came from pauses in the voice, not from recognised words.
- The export time shown on the export screen is a rough guess for a fast device.
