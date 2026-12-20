# Let Claude drive Venoxal Flow (MCP)

The app server exposes an MCP endpoint at `/mcp`. Claude uses it to edit the
project that is open in your browser tab. No API key and no paid hosting are
needed: it runs on your computer and works with a normal Claude subscription.

## Start

```bash
npm install
npm run dev            # http://localhost:3000, MCP at http://localhost:3000/mcp
```

Open http://localhost:3000 in a browser and open a project. Claude edits that tab.

You don't have to open one: if no tab is open, the server starts a hidden
browser (your Chrome or Edge, or Playwright's Chromium) with the app, and Claude
edits and exports there. It keeps its own projects in `.venoxal-headless/` and
closes after 10 minutes without calls (`VENOXAL_HEADLESS_IDLE_MIN`). Set
`VENOXAL_HEADLESS=0` to turn it off. A normal tab you open always wins.

## Connect Claude Code (included with Claude Pro/Max)

```bash
claude mcp add --transport http venoxal http://localhost:3000/mcp
```

Then ask Claude, for example: "Use venoxal to make this a punchy 15 s teaser
with captions, show me a frame, then export."

## Connect Claude Desktop

Add to `claude_desktop_config.json` (needs Node.js):

```json
{ "mcpServers": { "venoxal": { "command": "npx", "args": ["-y", "mcp-remote", "http://localhost:3000/mcp"] } } }
```

## Tools

| Tool | What it does |
| --- | --- |
| `get_timeline` | Project, clips (ids, times, text), grades and transitions |
| `apply_edits` | Applies a list of edits as one undo step; reports rejected ones |
| `capture_frame` | Renders a frame at a time and returns the image |
| `undo` / `redo` | Same as the editor buttons |
| `export_video` | Renders in the tab with the project's export settings (MP4/MOV with sound, or GIF) and saves the file to `exports/` (listed at `/exports`). `full: false` gives a quick 5 s preview |
| `save_project` | Saves the open project as JSON in `projects/` (or a path you give) |
| `open_project` | Opens a saved project JSON in the editor (one undo step) and lists clips whose media isn't loaded |

A saved project renders from the command line with `npm run render -- projects/<name>.json`.

Edit types: `split_clip`, `add_caption`, `set_transition`, `apply_grade`,
`reframe`, `delete_clip`, `move_clip`.

## How it works

Claude → `/mcp` on the app server → Server-Sent Events → the open tab applies the
command through the editor's normal undo history → result goes back to Claude.
The most recently opened tab is the one Claude drives, then the hidden tab.
`/mcp` and the bridge only answer this computer (not the phone link or other
devices) unless `VENOXAL_ALLOW_REMOTE=1`.
