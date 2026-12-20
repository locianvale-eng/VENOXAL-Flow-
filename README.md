# Venoxal Flow

A browser-based creative studio for editing video, built with React 19, Vite, Tailwind CSS and three.js. Projects are saved in the browser (`localStorage` and IndexedDB). A small Express server serves the app and exposes an MCP endpoint so Claude can edit the open project.

## What's in it

- **Video Editor**: multi-track timeline, live canvas preview, trimming and splitting, keyframes, speed curves, color grading, text, audio and sound effects, undo/redo.
- **Photo Studio**: filters and adjustments, with send-to-timeline.
- **3D Studio**: a three.js viewport with procedural meshes that can be captured into a video.
- **Claude over MCP**: `/mcp` lets Claude import your video, photos and music, cut on the beat, apply templates (Reel, YouTube Short, Teaser, ...), read the timeline, apply edits, capture frames and export, add captions from speech (free in-browser Whisper) and review its own video frame by frame and by ear before exporting. See [docs/claude-mcp.md](docs/claude-mcp.md).
- **Cloud Drive** and **Plugins Hub**: local libraries kept in IndexedDB/`localStorage` (no real sync).
- **Export**: renders every frame with WebCodecs (via Mediabunny) into real MP4/MOV (H.264, or H.265 where available) with mixed AAC/Opus audio, or an animated GIF.

## Getting started

Needs Node.js 22 or newer.

```bash
npm install      # or: bun install
npm run dev      # app on http://localhost:3000, MCP endpoint at /mcp
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the app server (Vite in middleware mode + MCP) on port 3000 |
| `npm run dev:client` | Vite only, without the server or MCP |
| `npm run build` | Build the client into `dist/` and bundle the server into `server.js` |
| `npm start` | Run the production server |
| `npm run preview` | Serve the client build with Vite |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm test` | Run the engine unit tests (`src/**/*.test.ts`) with Node's test runner via `tsx` |

## Project layout

```
server.ts          Express entry: serves the app, mounts /mcp and the browser bridge
server/            MCP server and the SSE bridge to the open tab
src/
  App.tsx          top-level state, handlers and view routing
  components/      UI panels and full-screen views
  engine/          pure logic: timeline, color grading, compositing, audio, storage, export
  types/studio.ts  shared types
```

The engine modules have no React dependencies, so they are the place to add unit tests. Name test files `*.test.ts` and `npm test` picks them up.

## Known limitations

- Export needs a browser with WebCodecs (a current Chrome, Edge, Safari or Firefox). GIF is capped at 15 fps and 960 px.
- The in-app "AI Director" is rule-based; Claude drives edits through MCP instead. `@google/genai` is installed but not used.
- Cloud Drive and Plugins are local to the browser.
