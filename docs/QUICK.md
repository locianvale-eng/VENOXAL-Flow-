# Quick guide: a video from one small story file

```
npm run ready [-- folder]              # new chat: installs all, names the files to fetch from Drive
npm run video -- <folder>              # voice + script.txt -> story.json + one sheet picture
node scripts/patch.mjs <folder>/story.json "scene 4 slower" "scene 2 say \"New words.\""
npm run video -- <folder> --make       # out/video.mp4, upload text, thumbnail, credits
npm run get -- "helicopter"            # FIRST for every model, person, city, sound, music, story: all repos at once, one sheet, at most 8 lines (licence, size, "can move" or "statue", BPM, credit); never search the repos by hand
npm run get -- "helicopter" --pick 2   # loads number 2: licence checked, turned, real size, under 5 MB, credit saved
npm run keep -- <id | my.scene | story.json>   # saves it for all next videos; push only after the owner's yes
npm run repos                          # fetch + test the nine connected repositories
npm run model -- "cargo ship"           # only 3D models: library, free-3d-models, all catalogs at once; also: sdf boulder | cad ocean_bridge | help "water light"
npm run director -- "bridge alaska"    # a new idea? the story vault first: ready story, or hook and facts
node scripts/scenes.mjs <name>         # fields + example of one scene; without a name: all names
```
A scene: `{ "use": "map.route", "from": "Mumbai", "to": "Dubai", "vehicle": "ship", "say": "Spoken words." }`
Or name it in the story: `"model": "find:civilian helicopter"`, `{"sound": "find:siren"}`. A new story.json starts with `"vehicles": "real"` (realistic truck, helicopter, plane, car), `"trees": "flat"` (Blender: trees over 45 m away are flat pictures of themselves) and `"quality": "fine"` (Blender: 576x1024, 8 samples, scaled up sharp to 1080x1920) and `"living": true` (the map turns all the time, zooms with a turn, blur on fast moves, small captions) and `"earth": "fine"` (sharper Earth, the Milky Way and thousands of stars behind it, on maps and in `shot.earth`) and `"cities": "3d"` (`map.place` with `close`, for a town: its real houses stand up; about 10 to 25 min each; `"flat"` = only the picture); old files without them keep their look.

## The 22 most used scenes
| use | shows | fields |
|---|---|---|
| film.flight | satellite flight | keys `[{at, km, pitch, word}]`, pins, flag |
| film.beach | beach, sand goes and returns | actions vanish, plan, waves, return |
| film.dig | diggers and trucks at night | trucks, diggers |
| film.count | field of things, number counts | value, unit |
| film.building | hotels by the sea | actions vanish |
| film.lineup | suspects, witness | people, actions |
| map.country | globe to one country | place, value |
| map.place | city or point | place, close |
| map.city | one zoom from the map into a real city in 3D, every town | place, word, time, end `"street"` |
| map.route | plane, ship, car on its way | from, to, vehicle |
| map.border | flight along a border | a, b |
| map.flight | one long camera flight | keys |
| map.move | satellite move by name: spiral, orbit, slide, low, reveal, tilt (place), hop (places), chase (from, to or along) | move, place, width, word |
| shot.ground | real ground in 3D | place |
| shot.city | real buildings in 3D | place, time, landmarks `["Red Fort"]` (Qutub Minar, Jama Masjid, Humayun's Tomb), street `"india"` (auto-rickshaws) |
| shot.wall | person in front of a real mountain | place, side, action |
| shot.build | own 3D scene from parts | place, objects |
| cut.mountain | mountain cut open | |
| chart.counter | one huge number | value, label |
| chart.bars | bars | items `[{label, value}]` |
| text.title | big words | text |
| end.question | question at the end | text |
| clip | free film or photo | find, photo, pick |

**People**: `"model"`: man or farmer, woman, boy, girl, old man, old woman, worker, scientist, pilot, diver, soldier, astronaut, young man, young woman, young indian man, young indian woman, businessman, tourist, police officer, fisherman. They need the 3D library (`npm run repos -- library`). An own file: `"model": "videos/x/ravi.glb"`; with a skeleton it moves like them, a statue only stands (`shot.person`).
`{"use":"shot.walk","model":"farmer","action":"run","say":"..."}` (walk, run, swim, dive, climb; `"road": false` = open ground, `"trail": "#ffc814"` = glowing line behind the person, `"ground": "ice"`); `shot.fall` place hole, sky, tunnel; out again: up, daylight, edge.
`shot.earth`: the globe cut open, a straight tunnel between two places, real speed and depth: `"closed": true` (globe opens), `"run": [0, 20]` (minutes of the fall).
`shot.person`, `shot.talk`: idle, talk, point, wave, shocked, sit, salute, jump, look, scared, happy; on a word: `"actions":[{"do":"wave","word":"hello"}]`, in `shot.talk` also `"who":2`.
**Quick people** (no Blender, 30 to 40 times faster; `model`: man, woman, boy, girl, old man, old woman, worker, scientist, pilot, diver, soldier, astronaut; moves: walk, run, idle, talk, point, wave, shocked, fall): `{"use":"shot.cutout","from":"Cairo","to":"Baghdad"}` on a map, `"place":"India","view":"globe"`, or `"ground":"desert","go":"right"`. `"first": true` = the person is there from the very first picture. Nobody's pictures ready yet: a line says who is shown instead. Take it first when the person is not close up.
Constant compass direction: `{"use":"map.bearing","from":"Delhi","bearing":60}` (spiral into the pole on the globe; `"view":"flat"` = straight line).
**Photo beside the map**: `"overlay":[{"type":"split","image":"lae.jpg","label":"Lae, 1937","word":"airport"}]` on any scene: a slanting white edge, the map makes room.
On maps: `map.route` with `"model":"farmer"` (walks there); standing: `"elements":[{"type":"object","at":"Paris","model":"woman","action":"wave","acts":[{"do":"scared","word":"noise"}]}]`.

## The 10 rules
1. No own render code. If it cannot be avoided: `save-scene.mjs` afterwards, so it is there next time.
2. Read only this page. Details: `scenes.mjs <name>`; rare subjects: search docs/guide.md.
3. Look at two pictures only: `sheet-small.jpg` before the render, `risky.jpg` after it.
4. Change with `patch.mjs`, not by writing the file again. Only changed scenes are drawn again. The sheet and `--make` say the expected time first; over 90 min they name what is quicker.
5. Things happen on spoken words: `"word": "gone"`, `"offset": -0.3`. No seconds.
6. An error names the scene and the line. Change that line, run the same command again. "STUCK" says why a render stood still; it goes on by itself from the finished pictures.
7. Numbers, dates and names come from a checked source.
8. Videos in English, 9:16, first 2 seconds show the point.
9. No key in chat or git. No paid services. No NC or ND licences. No commit without the owner's yes.
10. `make` says DONE: finished. "to fix": only these points. "empty picture": let something come on one of the named words. Real sounds and music come by themselves.

**Music:** leave `music` out, or one mood word: `"music": "epic"` (cinematic, adventure, mystery, epic, calm). No `volume`, no `level`, no own ffmpeg mix: the app takes gentle tracks with real instruments, softens shrill ones and keeps them steady under the voice. Too sharp or too loud in a finished video: `npm run video -- videos/<name> --make --audio-only`.
