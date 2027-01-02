# Venoxal Flow: guide for Claude

**To make a video read only [docs/QUICK.md](docs/QUICK.md)** (one page: commands, 22 scenes, 10 rules). Nothing else, no source code.
One scene in detail: `node scripts/scenes.mjs <name>`. A rare subject: search [docs/guide.md](docs/guide.md), do not read it whole.

Videos are made from ready-made parts, in English unless asked otherwise. New chat: `npm run ready`.
The main repository for making videos is `blender` (folder ../blender): the same `npm run` commands work there and call this app.

## Only for work on the app itself
- Tests: `npx tsc --noEmit`, `npm test`, `npm run test:jobs`, `npm run smoke`. App: `npm run dev`. MCP tools of the editor: [docs/claude-mcp.md](docs/claude-mcp.md).
- Commands print at most 15 lines, the rest is in `~/.venoxal/logs/<command>.log` (`--verbose` shows all).
- YouTube upload only after the person's yes. Keys go to `~/.venoxal/keys/`, never into chat or git.
