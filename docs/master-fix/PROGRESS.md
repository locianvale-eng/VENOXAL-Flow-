# Master fix: progress

Branch `claude/master-fix`, one PR to `main`. A new chat can go on from this file alone. Tick an item only after it was run.
Rules: English code and docs, Hindi (Devanagari) chat, small commits, a failing test first, look at every rendered picture,
no NC or unknown licences, no keys in git, never overwrite other chats' branches, everything free. India's official borders stay.
Tests: `npx tsc --noEmit`, `npm test`, `npm run test:jobs`. Another thread owns videos over 1 minute, the video analyzer and general speed.

## Phase A: broken things
- [ ] A1 3D import in the editor: off-centre models, reload, real errors, animated + rigged models, Draco/Meshopt/KTX2, GLTF zip/FBX/OBJ, 3D clip in the timeline and MP4
- [ ] A2 Full-length voice and music, all formats, voice/music/sfx guess, voice track + ducking
- [x] A3 Music stays after the voice ends, 22 dB under the voice, rises in pauses, loop videos without fades (`scripts/audio.test.mjs`); `inspect.mjs --job` measures music under speech and silence > 1 s
- [x] A4 `scripts/requirements.txt` (av<16), `setup-whisper.mjs`, errors shown, `doctor` transcribes 2 s, script spelling on real word times + list of differing words (`scripts/whisper.test.mjs`). Not testable in the cloud sandbox: the model download (huggingface.co is blocked there)
- [x] A5 `make.mjs` finishes every step, one summary, `--verbose`, `--json`, logs in `out/logs/`
- [x] A6 Licence names (Sketchfab, CC links), FBX/OBJ -> GLB, folder import with separate licence lists and LICENSES.md, ambience, Sketchfab, Poly Haven HDRIs and textures (`scripts/library.test.mjs`). Real Sketchfab/Poly Haven downloads not run (no key, host blocked in the sandbox)
- [x] A7 Blender camera follows static objects; geo and blender specs are checked with "did you mean" (`scripts/speccheck.test.mjs`)
- [x] A8 One imagery licence table `scripts/lib/imagery.mjs`; EOX 2018+ NC, MapTiler, Google, Esri refused (`scripts/imagery.test.mjs`)
- [ ] A9 `.github/workflows/check.yml` (tick when green on GitHub)

## Phase B: map and 3D quality
- [ ] B1 old satellite engine colours = ready-made maps, no jump between them
- [ ] B2 less haze, real sky at high pitch
- [ ] B3 terrain relief, exaggeration, also ready-made maps
- [ ] B4 camera default: move every 1.5-3 s, fast start, soft settle, drift
- [ ] B5 two map scenes = one continuous flight
- [ ] B6 labels never cover things, short and timed to the words
- [ ] B7 `map.route` with real 3D vehicles
- [ ] B8 front/up/size/ground offset per model, 4-view check picture
- [ ] B9 date line (Fiji)
- [ ] B10 sharp imagery `s2`, polar, USGS, `imagery.mjs check`
- [ ] B11 OpenFreeMap buildings and roads
- [ ] B12 Blender look: no false sea, trees, grass, HDRI, shadows
- [ ] B13 4 s 3D scene under 8 min on 2 cores
- [ ] B14 sprite size preview = render, `inserts` fadeZoom, fx title strokeWidth

## Phase C: ready-made parts
- [ ] C1 themes `ggt` / `knowledgia`, `seed`, `scenes.mjs sheet`
- [ ] C2 border, island, skydive, river, orbit, truesize, zoomout, loop
- [ ] C3 on-map elements
- [ ] C4 `shot.*`
- [ ] C5 `cut.*`
- [ ] C6 8 hooks, 5 endings
- [ ] C7 7 recipes, own voice file
- [ ] C8 sound sets, music by mood
- [ ] C9 shared animation set, lip movement

## Phase D: easy for Claude and the phone
- [ ] D1 quiet output (`make.mjs` done), CLAUDE.md under 4 KB
- [ ] D2 `status.mjs`
- [ ] D3 `packs.mjs`
- [ ] D4 resume everywhere
- [ ] D5 look QA
- [ ] D6 phone screens, one import button, MCP tools, no fake items
- [ ] D7 upload pack

## Final acceptance test
- [ ] 1 fresh clone  - [ ] 2 phone import/export  - [ ] 3 40-60 s Short  - [ ] 4 contact sheet + before/after  - [ ] 5 Hindi summary
