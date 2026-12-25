# After Effects style features (round 3): progress

Branch `claude/ae-features`. Not to be merged before the owner says yes. One line per item, ticked only after it was run and looked at.

- [x] 1 Camera rhythm "kick and settle": `src/engine/kick.ts`, option `cameraRhythm`, measured by `scripts/rhythm.mjs`. Tests: `kick.test.ts`. Sheet: `1-rhythm.jpg`
- [x] 2 One camera for the whole video: `map.flight` with `word`, `fit`, `follow`, `style`, element `object`, transition `dive` into and out of 3D scenes and cut-aways. Also fixed: blurred satellite tiles where two Sentinel-2 orbits meet. Tests: `flightPath.test.ts`, `presets.test.ts`. Sheet: `2-one-flight.jpg`
