# After Effects style features (round 3): progress

Branch `claude/ae-features`. Not to be merged before the owner says yes. One line per item, ticked only after it was run and looked at.

- [x] 1 Camera rhythm "kick and settle": `src/engine/kick.ts`, option `cameraRhythm`, measured by `scripts/rhythm.mjs`. Tests: `kick.test.ts`. Sheet: `1-rhythm.jpg`
- [x] 2 One camera for the whole video: `map.flight` with `word`, `fit`, `follow`, `style`, element `object`, transition `dive` into and out of 3D scenes and cut-aways. Also fixed: blurred satellite tiles where two Sentinel-2 orbits meet. Tests: `flightPath.test.ts`, `presets.test.ts`. Sheet: `2-one-flight.jpg`
- [x] 3 Text that belongs to the map: element `name` lies on the ground, follows rivers, coasts and borders, or stands as 3D letters with a shadow (`src/engine/scenes/mapText.ts`). Tests: `mapText.test.ts`. Sheet: `3-map-text.jpg`
- [x] 4 Motion tracking: scene field `track` pins text, arrow, circle or picture to a point or flat surface of a video (OpenCV; `scripts/lib/track.py`, `src/engine/trackFx.ts`). Tests: `track.test.mjs`, `trackFx.test.ts`. Sheet: `4-track.jpg` (NASA footage)
- [x] 5 Clean cut-outs: scene field `cutout`, map element `cutout`, `stand` in 3D shots; things (BiRefNet-lite), people (RVM), green/blue screen; shadow, colours of the place, words behind (`scripts/lib/cutout.py`, `src/engine/cutouts.ts`). Tests: `cutout.test.mjs`, `cutouts.test.ts`. Sheet: `5-cutout.jpg`
- [x] 6 Finish: `"finish"` cinematic, clean, documentary and `"lut"` (.cube): matched scenes, glow, grain, vignette, lens edge, motion blur; texts untouched (`src/engine/finish.ts`, `src/render/entry.ts`). Tests: `finish.test.ts`, `finish.test.mjs`. Sheet: `6-finish.jpg`
- [x] 7 Living objects: `"alive": true` for story, scene or object: sway, bobbing, clouds with shadows, waves, smoke, snow, dust and splash on arrival and exit (`src/engine/scenes/alive.ts`). Tests: `alive.test.ts`. Sheet: `7-alive.jpg`
- [x] 8 Real cities: `shot.city` from OpenStreetMap: heights, lit windows, streets, trees, lamps, cars, camera from the air into a street (`scripts/blender/city.py`, `scripts/lib/cityview.mjs`). No Google data: 3D Tiles terms allow only promotional videos of an own app up to 30 s. Tests: `cityview.test.mjs`. Sheet: `8-city.jpg`
