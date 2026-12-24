# Part 5 report: real imagery, 3D islands, 3D props, underwater cut-away, look QA

Branch `claude/festive-turing-zyn80n`. Everything is headless and deterministic (seeded noise, hashed sources, cached tiles). No keys,
tiles or library media are committed. Only the small preview JPGs in `docs/part5/` are committed.
All new options are documented in CLAUDE.md under "Part 5", which also has a "How to make it look like GeoGlobeTales" section.

## Network in this cloud sandbox (`node scripts/imagery.mjs hosts`)
These hosts were reachable and used for real:
- Planetary Computer STAC and its SAS token
- earth-search STAC
- Sentinel-2 COGs on AWS
- NASA GIBS
- Copernicus DEM (AWS)
- ArcticDEM (PGC on AWS)
- EOX
- the PROJ CDN (EGM2008 geoid)
- Sketchfab API search
- your Google Drive (through the connector)

Overpass (OSM) dropped the connection through the proxy, so the OSM island outline was not tested. A Sketchfab **download** needs
your `SKETCHFAB_API_KEY`, which is not in this sandbox, so it was not tested.

## What works (tested with real data unless marked)
| Item | Result |
|---|---|
| **A1** `imagery.mjs build` | Qeqertaq, 83.68 N: Planetary Computer listed 11 Sentinel-2 L2A granules, but **none has pixels north of ~83.4 N** (the S2 swath ends there), so `auto` fell back to Landsat C2 L2. The mosaic uses 6 scenes (best: LC08 2016-07-17 and 2020-07-28), is 100 % filled after small-hole fill, and 30 m native (z10). It is white-balanced on ice, uses a filmic tone curve and is written as `library/tiles/img_qeq` + source.json with the USGS credit. Pan-sharpen to 15 m: **not done** (no Landsat L1 band 8 on Planetary Computer). |
| **A2** source chain | `eox (maxLat 82.8) -> img_qeq -> gibs`. EOX's flat white/navy "no data" fill above 81 N is detected and dropped. Members fade with ≥ 48 px / ≥ 0.6° latitude feathers and ≥ 40 px mosaic-edge feathers. Colours are matched with a Lab mean/std transfer on the real overlap: the first try (stats against EOX's fake fill) turned everything navy, which this fixes. No rectangles at z6/z10 once the mosaic bbox is wide enough. Remaining: faint seams at a few tile edges where a member is only partly valid. |
| **A3** `gibs` source | MODIS Terra true colour for any date. Automatic de-blocking: box-down to the 250 m native pixel, then bicubic up (at 83 N a z9 tile is about 7 tile px per MODIS pixel). |
| **A4** resolution guard | `preview.mjs` / `qa.mjs` print `blurry imagery` time ranges with the magnification, e.g. "5.0-8.0s imagery 30 m/px magnified up to 28x". |
| **A5** cloud fly-through | Camera key `clouds`; hides the imagery-level switch on the 4.6 -> 12 zoom move (see `docs/part5/cloud_flythrough.jpg`). |
| **B1** DEMs | `cop30`, `arcticdem` (32 m, the EGM2008 geoid applied), `demauto`. Your junk Terrarium tile z12/1699/162 (flat ~27 m) is detected and replaced. It is **sea level**: ArcticDEM reads +26.9 m there because it is ellipsoidal, and after the geoid it is 0 m. So the "27 m" in Terrarium was the geoid height over sea. |
| **B2** islands | 2D map: `islands[]` gives a real 3D island: hummocks, 6 cm/px gravel texture, 320 instanced boulders, wet band, foam ring, real sun shadow (`docs/part5/island_closeup.jpg`). The Blender side is covered by the iceberg's debris cap; a separate Blender "island" kind is **not built**. OSM polygon input is supported (`polygon`), but no OSM fetch was possible here. |
| **B3** ice/land detail | World-locked synthesis above 1.5x magnification: floe edges, wandering pressure ridges, rubble, melt ponds, rock grain, moving ripples. It is anti-aliased (no speckle) and fades in continuously (no pop). z14 at 30 m is still soft underneath: it looks textured, not sharp. |
| **C1** models | `spin` (rotor + tail rotor), banking, `land` / `takeoff`, altitude, real shadow on the ice (`docs/part5/helicopter_landing.jpg`). New procedural CC0 helicopter GLB (`scripts/dev/make-heli-glb.py`). |
| **C2** Drive library | I read your Drive "Venoxal Library" manifest v2 (199 parts) and the 3D credits through the connector. The "API Keys" folder was not opened. `library.mjs find helicopter` finds `sh_60b_seahawk_helicopter_558373.glb` in `props3d_sketchfab_CCBY.part05of07.zip`. `import-manifest --ids seahawk` imported it with the CC BY credit line. `library.mjs thumbs` makes a Blender contact sheet. The Seahawk's rotor is merged into one mesh, so `spin` cannot turn it; use the procedural heli for spinning rotors. |
| **C3** Sketchfab | Search works without a key, CC0/CC BY only. Download (key), the 25 s pause and the meshopt/WebP step are coded but **untested** (no key here). |
| **D1** section scene | Blender cut-away (`docs/part5/section_scene.jpg`): depth-gradient water with murk reveal, caustics, god rays, marine snow, seabed + rocks, layered sediment block, sea-ice slabs, a tabular iceberg (60x42 m, 26 m draft, 2.6 m freeboard, strata, translucent ice, blue with depth, debris cap + rocks), LiDAR fan from the helicopter, drill rig, gravimeter, sounding line, depth ruler 0/10/20/26 m. |
| **D2** dive hand-off | One Blender camera move: top view on the same Landsat ice as the 2D map -> down to the helicopter -> waterline -> the world in front of and over the slice fades out (`cut`) -> side cut-away. No hard cut (`docs/part5/dive_handoff.jpg`). The 2D -> Blender step uses the existing matched map key + a 0.4 s dissolve. Going back up = more camera keys (not automatic). |
| **D3** demo | `examples/story-qeqertaq.json`: Greenland -> north coast with clouds -> helicopter landing on the speck -> 30 m x 60 m rulers -> Oodaaq +780 m -> cut-away dive -> red X -> Kaffeklubben (`docs/part5/qeqertaq_demo_sheet.jpg`). Built with `--draft` and checked in preview; **the full 1080p render was not run** (the Blender scene alone is about 10 s/frame x 156 frames). The red X marks only the two islets whose coordinates the brief gives (Qeqertaq, Oodaaq); no other islet positions were invented. |
| **E1** `qa --look` | Per-second sharpness / colourfulness / flat-area vs reference stills, time ranges + worst-frame sheet. Tested with a self-made reference set, because your GeoGlobeTales stills are not here yet. |
| **E2** bugs | All five fixed: preview == render sizes (the 2.9x bug was `max(1, W/1920)`), insert `fadeZoom` default, fx `strokeWidth` px, synth SFX without sha256, `music.fadeOut`/`tail`. |
| **E3** collisions | Decals and sprite labels move to the nearest free spot, or shrink, away from the caption band, pins, callouts and each other. Callouts were ported from the other session. `qa.mjs` reports leftovers. fx cards vs captions are **not** included yet. |
| **E4** looks | `"look":"ggt"` and `"knowledgia"`. |
| **F1/F2** speed | `render.mjs --jobs N`: parallel chunk processes, `-c copy` join, one audio mix. Tiles are planned and downloaded once by the parent; workers read them from disk. |

## Measured speed (this sandbox: 4 cores; arctic chain map, 1080x1920, 120 frames, setup included)
| `--jobs` | time | s/frame |
|---|---|---|
| 1 | 114 s | 0.95 |
| 2 | 74 s | 0.62 |
| 4 | 55 s | 0.46 |

Parallel and single-process output differ only by H.264 GOP boundaries (frame PSNR about 39 dB). Your 2-core machine should gain roughly 1.5x
with `--jobs 2`.

Blender section scene: about 10–15 s/frame at 540x960, 8 spp, and 2–3 s/frame at 270x480, 4 spp (draft).

## Screenshots (`docs/part5/`)
- `arctic_z6_z10_z14.jpg`: chain map at z6.5 (EOX -> MODIS blend, no seam), z10 (Landsat mosaic: leads, pressure ridges, Cape Morris Jesup coast) and z14 (30 m + B3 detail: soft but textured).
- `island_closeup.jpg`: the 30 x 60 m debris island at z18.
- `helicopter_landing.jpg`: helicopter path, banking, landing next to the island, shadow on the ice.
- `cloud_flythrough.jpg`: the cloud transition.
- `section_scene.jpg`: Blender cut-away.
- `dive_handoff.jpg`: one continuous Blender dive from the map view into the section.
- `qeqertaq_demo_sheet.jpg`: 16-frame preview of the whole demo Short.

## Not done / limits
- Sentinel-2 cannot help north of ~83.4 N, and Landsat (30 m) is the sharpest free source there. Close-ups (z13+) rely on B3 synthesis, the 3D island and the Blender scene. A truly sharp z16 photo of the speck does not exist in free data.
- A1 pan-sharpening; a Blender "island" kind (beyond the iceberg debris cap); OSM-fetched island outlines (Overpass blocked).
- Sketchfab download untested (key); the Seahawk rotor cannot spin (merged mesh).
- Section: god rays are emissive sheets (not volumetric); the helicopter's rotors do not spin inside Blender; LiDAR is a glowing fan.
- The demo was not fully rendered at 1080p; voice is text-timed (no Gemini key here).
- E3: fx cards are not in the collision pass.
