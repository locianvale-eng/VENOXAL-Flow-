# Venoxal Flow

A browser-based creative studio for editing video, built with React 19, Vite, Tailwind CSS and three.js. Projects are saved in the browser (`localStorage` and IndexedDB). A small Express server serves the app and exposes an MCP endpoint so Claude can edit the open project.

## What's in it

- **Video Editor**: multi-track timeline, live canvas preview, trimming and splitting, keyframes, speed curves, color grading, text, audio and sound effects, undo/redo.
- **Photo Studio**: filters and adjustments, with send-to-timeline.
- **3D Studio**: a three.js viewport with procedural meshes that can be captured into a video.
- **Claude over MCP**: `/mcp` lets Claude import your video, photos and music, cut on the beat, apply templates (Reel, YouTube Short, Teaser, ...), read the timeline, apply edits, capture frames and export, add captions from speech (free in-browser Whisper) and review its own video frame by frame and by ear before exporting, add a voiceover with a free local voice (Piper; English by default, Hindi too), build a whole narrated video from a script in one step, turn wide video into a 9:16 Reel by following faces (free offline MediaPipe), and make YouTube and vertical thumbnails with a bold title. See [docs/claude-mcp.md](docs/claude-mcp.md).
- **Free stock media, music and title styles**: Claude finds free stock clips and photos (Pexels, Pixabay), copyright-safe music by mood (Openverse) with every license kept in `media/CREDITS.txt`, and adds animated titles with twelve bundled free fonts (English by default, Hindi supported). Stock media needs one free key in `.env`; see [docs/claude-mcp.md](docs/claude-mcp.md#free-stock-media-music-and-title-styles).
- **Headless rendering**: if no tab is open, the server runs the editor in a hidden browser, so Claude can edit and export without you opening one. `npm run render` does the same from the command line.
- **Phone link**: `npm run share` gives a free `https://….trycloudflare.com` link and a QR code to open the app and the exported videos on your phone.
- **Cloud Drive** and **Plugins Hub**: local libraries kept in IndexedDB/`localStorage` (no real sync).
- **Export**: renders every frame with WebCodecs (via Mediabunny) into real MP4/MOV (H.264, or H.265 where available) with mixed AAC/Opus audio, or an animated GIF.

## Getting started

Needs Node.js 22 or newer.

```bash
npm install      # or: bun install
npm run dev      # app on http://localhost:3000, MCP endpoint at /mcp
```

## Render a video without opening a browser

```bash
npm run render                                  # render the hidden editor's current project
npm run render -- projects/teaser.json          # render a project saved with Claude's save_project tool
npm run render -- teaser --out ~/Videos/teaser.mp4 --preview   # 5 s preview, copied where you want it
```

The video is saved in `exports/`. Rendering uses a browser that is already on
your computer, in the background: Google Chrome or Microsoft Edge. If you have
neither, run `npx playwright install chromium` once, or point
`VENOXAL_CHROME_PATH` at any Chrome/Chromium. Everything is free.

When Claude is connected over MCP (`npm run dev` running) and you have no tab
open, Claude's tools use the same hidden browser automatically. If you open the
app in a normal tab, Claude works in your tab instead, so you can watch.

## Open it on your phone (free)

1. On your computer, run `npm run share`.
2. Wait for the line `Open this link on your phone` and a QR code (the first
   run downloads Cloudflare's free `cloudflared` tool, no account or key).
3. Scan the QR code with your phone camera, or type the `https://….trycloudflare.com` link.
4. Your finished videos are at the same link plus `/exports`, to watch or download.
5. Press `Ctrl+C` on the computer to stop sharing. The link stops working, and
   you get a new one next time.

Things to know:

- Keep the computer on and the command running while you use the phone.
- Anyone who has the link can open the app while it runs, so share it only with people you trust.
- Claude's MCP endpoint is not reachable through the link; it only answers your
  computer (set `VENOXAL_ALLOW_REMOTE=1` to change that).
- Projects are saved in each browser, so the phone has its own projects. Videos
  Claude exports show up on the `/exports` page on both.

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app server (Vite in middleware mode + MCP) on port 3000 |
| `npm run dev:client` | Vite only, without the server or MCP |
| `npm run render` | Render a project to a video file in a hidden browser |
| `npm run share` | Free Cloudflare link + QR code to open the app on your phone |
| `npm run build` | Build the client into `dist/` and bundle the server into `server.js` |
| `npm start` | Run the production server |
| `npm run preview` | Serve the client build with Vite |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm test` | Run the unit tests (`src/**/*.test.ts`, `server/**/*.test.ts`) with Node's test runner via `tsx` |
| `npm run smoke` | Open the app in headless Chromium, visit every view, split and undo (keyboard and MCP); add `-- --shots <dir>` to save screenshots |

## Project layout

```
server.ts          Express entry: serves the app, mounts /mcp and the browser bridge
server/            MCP server, the SSE bridge to the open tab, the hidden browser, /exports page
scripts/           render (headless export), share (phone link), smoke (browser smoke test)
src/
  App.tsx          picks the screen for the current view
  app/             state and action hooks; useStudio() combines them into one object
  views/           the four screens: HubShell, VideoEditorScreen, PhotoStudioScreen, Blender3DScreen
  components/      UI panels used by the screens
  engine/          pure logic: timeline, color grading, compositing, audio, storage, export
  types/studio.ts  shared types
```

The engine modules have no React dependencies, so they are the place to add unit tests. Name test files `*.test.ts` and `npm test` picks them up.

## Known limitations

- Export needs a browser with WebCodecs (a current Chrome, Edge, Safari or Firefox). GIF is capped at 15 fps and 960 px.
- Media you import in your own browser tab is not inside saved project files, so a hidden-browser render shows those clips empty (`open_project` lists them as `missingMedia`).
- Playwright's bundled Chromium has no AAC encoder, so its exports use Opus audio; Chrome and Edge use AAC where the system has it.
- The best voiceover voices need Piper (`pip install piper-tts`) and a one-time voice download; without it the computer's own voice is used.
- The in-app "AI Director" is rule-based; Claude drives edits through MCP instead. `@google/genai` is installed but not used.
- Cloud Drive and Plugins are local to the browser.
