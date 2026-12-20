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
| `export_video` | Renders in the tab with the project's export settings (MP4/MOV with sound, or GIF) and saves the file to `exports/`. `full: false` gives a quick 5 s preview |
| `contact_sheet` | Many frames of the video in one image, with times, so Claude sees the whole edit at once |
| `audio_overview` | Picture of the mixed soundtrack (loudness, peaks, silence, clipping, caption spans, cuts) plus peak dB, approximate LUFS and issues |
| `transcribe_audio` | What is said in the video, with timings (free Whisper model in the browser) |
| `auto_captions` | Transcribes the speech and adds timed, wrapped captions on an "Auto captions" track as one undo step; returns SRT text too |
| `review_video` | Watches every frame, listens to the mix and checks the timeline; returns a verdict, each issue with its time and ready-made `fixEdits` for `apply_edits`, and an image of the problem frames |

Edit types: `split_clip`, `add_caption`, `set_transition`, `apply_grade`,
`reframe`, `delete_clip`, `move_clip`, `update_text` (change a caption's text,
position or size), `set_volume` (0 to 2; above 1 boosts quiet sound in the
export) and `set_duration` (trim the end of the video).

## Claude checks its own work

`review_video` finds:

- **Picture:** empty gaps on the timeline, black or blank frames, frozen
  picture (2 s or more), sudden white flashes, very dark or washed-out parts.
- **Sound:** clipping (distortion), silent stretches, too quiet or too loud
  compared with the -14 LUFS social apps use.
- **Captions:** off the edge of the frame, outside the title-safe area or under
  phone buttons on 9:16 video, two captions drawn on top of each other, too short
  or too fast to read.

Typical loop: `review_video` → pass the `fixEdits` to `apply_edits` → look at
`contact_sheet` → `review_video` again until the verdict is `looks_good` →
`export_video`.

## Auto captions (free, no key)

`auto_captions` and `transcribe_audio` run OpenAI's Whisper model inside the
browser tab with [Transformers.js](https://huggingface.co/docs/transformers.js)
(WebGPU when the browser has it, otherwise WebAssembly). The first run downloads
the model from huggingface.co (tiny about 40 MB, base about 80 MB, small about
250 MB) and the browser keeps it, so later runs work offline. Pass
`language: "hindi"` (or any Whisper language) for non-English speech; `small`
is the most accurate for Hindi. `translate: true` gives English captions for
speech in any language.

## How it works

Claude → `/mcp` on the app server → Server-Sent Events → the open tab applies the
command through the editor's normal undo history → result goes back to Claude.
The most recently opened tab is the one Claude drives.
