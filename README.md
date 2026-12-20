# Venoxal Flow

A browser-based creative studio for editing video, built with React 19, Vite, Tailwind CSS and three.js. It runs entirely in the browser: projects are saved to `localStorage` and IndexedDB, and there is no backend.

## What's in it

- **Video Editor**: multi-track timeline, live canvas preview, trimming and splitting, keyframes, speed curves, color grading, text, audio and sound effects, undo/redo.
- **Photo Studio**: filters and adjustments, with send-to-timeline.
- **3D Studio**: a three.js viewport with procedural meshes that can be captured into a video.
- **Cloud Drive** and **Plugins Hub**: local libraries kept in IndexedDB/`localStorage` (no real sync).
- **Export**: renders every frame with WebCodecs (via Mediabunny) into real MP4/MOV (H.264, or H.265 where available) with mixed AAC/Opus audio, or an animated GIF.

## Getting started

Needs Node.js 22 or newer.

```bash
npm install      # or: bun install
npm run dev      # http://localhost:3000
```

## Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Start the Vite dev server on port 3000 |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build |
| `npm run lint` | Type-check with `tsc --noEmit` |
| `npm test` | Run the engine unit tests (`src/**/*.test.ts`) with Node's test runner via `tsx` |

## Project layout

```
src/
  App.tsx          top-level state, handlers and view routing
  components/      UI panels and full-screen views
  engine/          pure logic: timeline, color grading, compositing, audio, storage, export
  types/studio.ts  shared types
```

The engine modules have no React dependencies, so they are the place to add unit tests. Name test files `*.test.ts` and `npm test` picks them up.

## Known limitations

- Export needs a browser with WebCodecs (a current Chrome, Edge, Safari or Firefox). GIF is capped at 15 fps and 960 px.
- The "AI Director" is rule-based; `@google/genai` and `express` are installed but not used yet.
- Cloud Drive and Plugins are local to the browser.
