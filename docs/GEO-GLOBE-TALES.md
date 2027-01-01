# Geo Globe Tales Style Blueprint (VENOXAL-Flow- + Blender)

Replicate the clean, high-retention animated geopolitics / map-documentary style of **Geo Globe Tales** without heavy token usage or paid AE plugins.

## 0. Ready 15-Line Templates (Saves ~80% Claude Tokens)
Clone and swap places/narration instead of writing scene JSON from scratch:
- 16:9 Documentary: `examples/story-ggt-chokepoint.json` (`node scripts/make.mjs examples/story-ggt-chokepoint.json out/ --sheet-only`)
- 9:16 Shorts: `examples/story-ggt-shorts.json` (`node scripts/make.mjs examples/story-ggt-shorts.json out/ --sheet-only`)

## 1. Visual & Camera Formula
- **Look preset**: Set `"look": "ggt"` on map scenes in `VENOXAL-Flow-` (deep slate ocean, glowing two-end borders `"enter": "trace2"`, `"glow": 0.6`, crisp lifted labels `"lift": 1`).
- **Motion discipline** (`"natural": true`):
  - Never leave a frame static (`drift` 1.5–3%/sec between camera moves).
  - Trigger a new visual event every **3–4 seconds** (Shorts) or **4–6 seconds** (16:9): border trace, `ring`, arrow/route, stat `card`, or 3D unit.
  - Use `"mapCard"` + `"sweep": true` for key historical documents, treaties, or news clippings.
  - Keep camera zoom peak <= 4.2 doublings/sec so map tiles stay sharp (`node scripts/robot.mjs job.json` checks this before rendering).

## 2. Sound Design & Documentary Music (Synced in `library/`)
Every camera shift, border highlight, and stat popup needs subtle audio layering (no harsh synth):
- **Camera zoom out/in**: `vsfx-whoosh-long-soft`, `vsfx-whoosh-long-strong`
- **Route / arrow draw**: `vsfx-swoosh-fast`
- **Map pin / UI counter / treaty card**: `vsfx-pop-bubble`, `vsfx-data-tick`, `vsfx-paper-slide`, `vsfx-typewriter-ding`
- **Geopolitical turn / conflict / border strike**: `vsfx-impact-deep`, `vsfx-boom-deep`
- **Music moods** (real-instrument CC0/PDM tracks included):
  - Investigative opening: `mystery` / `tense` (`vmus-holizna-mystery-piano`, `vmus-grieg-mountain-king`)
  - Rise / resolution: `cinematic` / `epic` (`vmus-centennial-prelude-cinematic`, `vmus-breaking-barriers-epic`)
  - Calm context / history: `calm` / `medieval` (`vmus-neolein-karst-calm`, `vmus-marchant-scots-lute`)

## 3. Ready 3D Props & Blender B-Roll
Avoid generating 3D meshes in Python. Reuse verified `.glb` models synced from `Venoxal-3d-library`:
- Aviation routes & airspace scenes: `v3d-a320-nologo`, `v3d-b737-nologo`, `v3d-evtol-nologo`, `v3d-drone-nologo`, `v3d-airship-01`
- Trade / maritime chokepoints: `v3d-ship-cargo-a`, `v3d-ship-cargo-b`, `v3d-cargo-container-a`
- Land logistics & infrastructure: `v3d-train-locomotive-a`, `v3d-truck-green-cargo`, `v3d-city-skyscrapers`

Sync the full starter 3D/SFX/music pack or search 30,000+ additional keyless CC0 assets anytime:
```bash
# a story that names a library id (v3d-...) gets just that file; library:sync copies all 100 (44 MB), rarely needed
node scripts/library.mjs fetch kenney "tanker ship" --limit 5
node scripts/library.mjs fetch freesfx "map paper" --limit 5
node scripts/library.mjs fetch cc0music "orchestral tension" --limit 5
```

## 4. Automated Mistake-Proofing (Run Before Final Export)
```bash
node scripts/robot.mjs job.json          # Catch stiff camera, empty gaps, pacing drops
node scripts/blender-qa.mjs out.mp4      # Catch black/blank/overexposed/frozen 3D frames
node scripts/qa.mjs job.json out.mp4     # Full caption, sync, license, and loudness QA
```

## 5. Low-Token Claude MCP Integration
Connect both **VENOXAL-Flow-** (`search_free_catalog`, `qa_3d_render`, `make_story_video`, etc.) and standalone **Blender MCP** (`blender-mcp`):
```bash
claude mcp add --transport http venoxal http://localhost:3000/mcp
claude mcp add --scope user venoxal-blender -- blender-mcp
```

