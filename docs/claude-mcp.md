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

## Connect Claude automatically

The setup files (`setup.bat` on Windows, `Setup-Mac.command` on a Mac, see the
README) register Venoxal Flow with Claude Code (user scope) and Claude Desktop.
Both start `scripts/mcp-stdio.ts`, a small stdio bridge that passes every tool
through to `http://127.0.0.1:3000/mcp` and starts the app server itself when
it isn't running. To do it by hand with that bridge:

```bash
claude mcp add --scope user venoxal -- node /path/to/app/node_modules/tsx/dist/cli.mjs /path/to/app/scripts/mcp-stdio.ts
```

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
| `list_scenes` | Ready-made maps, charts, explainer scenes, overlays and recipes; with a name: its fields and an example ([scenes.md](scenes.md)) |
| `audit_geo_claims` | Checks geography claims for sources, evidence and data years; optionally checks map scenes declared in the open editor project against narration timings |
| `search_library`, `add_library_item` | The own library (3D models, music, sounds, voices, pictures): search by words and kind; put one on the timeline, its credit goes to `get_credits` |
| `make_story_video`, `story_video_status` | A whole finished video from one story (`story.json` format), in the background: first `previewOnly: true`, then for real; percent, time left, files. Shows on `/exports` |
| `add_scene` | Puts one ready-made scene or overlay on the timeline |
| `make_recipe_video` | A whole narrated video from a recipe (top5, history, country, compare, news, data, quiz): Claude gives only words and numbers |
| `undo` / `redo` | Same as the editor buttons |
| `export_video` | Renders in the tab with the project's export settings (MP4/MOV with sound, or GIF) and saves the file to `exports/` (listed at `/exports`). `full: false` gives a quick 5 s preview. Any length: the video is written to disk while it renders and sent in pieces |
| `contact_sheet` | Many frames of the video in one image, with times, so Claude sees the whole edit at once |
| `audio_overview` | Picture of the mixed soundtrack (loudness, peaks, silence, clipping, caption spans, cuts) plus peak dB, approximate LUFS and issues |
| `transcribe_audio` | What is said in the video, with timings (free Whisper model in the browser) |
| `auto_captions` | Transcribes the speech and adds timed, wrapped captions on an "Auto captions" track as one undo step; returns SRT text too |
| `analyze_video` | Measures a finished video file on this computer: shots, cuts, pace, hook, captions, colours, loudness, beat, silences, with what to fix, plus one picture (first 3 s and a frame per shot). `compareWith` sets a second video beside it, `withPlan` returns a scene list with the same rhythm |
| `review_video` | Watches every frame, listens to the mix and checks the timeline; returns a verdict, each issue with its time and ready-made `fixEdits` for `apply_edits`, and an image of the problem frames |
| `list_media_files` | Lists the video, photo and audio files in a folder on your computer |
| `import_media` | Imports files from your computer into the timeline (videos and photos in order on the video track, music on an audio track). `replace: true` starts from a clean timeline |
| `detect_beats` | Finds the tempo (BPM) and every beat of the music on the timeline, in timeline seconds |
| `beat_sync` | Makes the video cut on the beat: `montage` lays your clips out shot by shot on the beats, `cut` splits the existing clips on the beats |
| `list_templates` | Shows the ready-made formats |
| `apply_template` | Turns the imported media into a finished edit in one step: shape, cuts on the beat, transitions, grade, title, captions, end card |
| `search_stock_media` | Searches free stock videos or photos on Pexels and Pixabay (needs a free key in `.env`, see below) |
| `add_stock_media` | Downloads the chosen stock clips/photos into `media/stock/` and puts them on the timeline, keeping their license |
| `search_music` | Finds copyright-safe music by mood (happy, sad, epic, lofi, indian, devotional, ...) on Openverse; no key needed |
| `add_music` | Downloads a track into `media/music/`, keeps its license and puts it on an audio track (optional volume) |
| `get_credits` | Every stock item and song used, with its license, plus credit text ready to paste in the video description |
| `list_title_styles` | Animated title designs and the free bundled fonts (English and Hindi letters) |
| `add_title` | Adds a title in a style (Bollywood Gold, Desi Pop, Breaking News, Devotional, Festival, Shayari, Reel Caption, ...) |
| `style_text` | Gives existing captions or titles a style; `"all"` restyles every text clip |
| `list_voices` | Shows the free voices: Piper (English by default, Hindi too; downloaded once) and the computer's own voices, and which engines are installed |
| `add_voiceover` | Speaks a script with a free local voice onto a "Voiceover" track (one clip per sentence), adds captions of the exact words and lowers the music under the voice; one undo step |
| `script_to_video` | From scenes Claude writes (narration, optional photos/clips, headline): records the voice, times every scene to its words, adds title, captions, music and end card, then runs `review_video`; one undo step |
| `auto_reframe` | Turns a wide video into 9:16 or 1:1 by following faces (free offline MediaPipe) or movement with a smooth virtual camera; sets the aspect ratio, writes the camera as keyframes (one undo step) and checks that the subject stayed in frame |
| `thumbnail_candidates` | Scores frames across the video as thumbnails (clear face, sharpness, exposure, colour; not mid-transition) and shows the best few in one image |
| `make_thumbnail` | Makes YouTube (1280x720), vertical (1080x1920) and square thumbnails as PNG from a frame, with a big bold title in a title style placed away from the face; saved in the exports folder |
| `set_brand_kit` | Saves the brand once: logo, watermark (text such as `@channel`, or an image), colours and fonts (bundled, or your own font file); files are copied into `brand/` |
| `get_brand_kit` | Shows the saved brand kit and the logo |
| `apply_brand_kit` | Puts the brand on the open video (one undo step): logo in its corner, watermark, captions and titles in brand fonts and colours; `remove: true` takes logo and watermark off |
| `list_caption_languages` | Languages captions can be translated into (30+) and the free model each uses |
| `translate_captions` | Translates English captions with a free local model; burns one language in (`replace` or `dual`) and saves an SRT per language in the exports folder |
| `restore_original_captions` | Puts the English captions back (one undo step) |
| `find_shorts` | For a long video (podcast, talk, vlog): transcribes it (free in-browser Whisper), scores every 15-60 s stretch that starts and ends on a full sentence, and returns the best non-overlapping moments with text, reasons, a suggested hook and a picture of each |
| `make_shorts` | Turns chosen moments (or the top `find_shorts` picks) into finished 9:16 Shorts: cut, face-follow reframe, captions, hook title, export and a vertical cover thumbnail per Short, each saved as a project too; the long video is put back in the editor afterwards |
| `save_series` | Saves a reusable series look in `series/`: shape, grade, title and caption style, music mood, voice, template, intro and outro cards, episode title format |
| `list_series` | Lists saved series, their next episode number and the episodes made |
| `make_episode` | Makes the next episode in the series look, from scenes (narrated, like `script_to_video`) or from the open video; adds intro/outro, music, numbering, review, export and thumbnail, and records the episode |
| `clean_audio` | Removes background noise (fan, hum, traffic, hiss) from speech with free offline RNNoise, cuts rumble and evens the voice level; video clips get their cleaned sound on a "Clean audio" track (one undo step); cleaned WAVs saved in `cleaned-audio/` |
| `list_hook_styles` / `add_hook` / `remove_hooks` | Viral first seconds: punch-in zooms or camera shake on the video, a big popping hook title and free sound effects on a "Hook SFX" track; styles `punch-zoom`, `text-pop`, `impact`, `glitch`, `story` |
| `youtube_status` / `youtube_connect` / `youtube_disconnect` | Set up and check uploading to your own channel with your own Google sign-in (see [youtube.md](youtube.md)) |
| `prepare_youtube_upload` / `upload_to_youtube` | Claude writes title, description and tags; step 1 shows exactly what will be posted and gives a code, step 2 uploads only with that code after you say yes |
| `save_project` | Saves the open project as JSON in `projects/` (or a path you give) |
| `open_project` | Opens a saved project JSON in the editor (one undo step) and lists clips whose media isn't loaded |

## Geography claim and map audit

Before building a geography video, call `audit_geo_claims` with the claims and
source details Claude has actually researched, plus narration times and the
places each map scene is expected to show. For example:

```json
{
  "claims": [{
    "id": "india-population",
    "text": "The population estimate for India was X in 2024.",
    "kind": "statistic",
    "startSec": 8,
    "endSec": 13,
    "dataAsOfYear": 2024,
    "mapPlaces": ["India"],
    "sources": [{
      "title": "Population estimate",
      "publisher": "Example statistics agency",
      "url": "https://example.org/population",
      "evidence": "The source passage or table entry supporting the claim.",
      "publishedYear": 2025
    }]
  }],
  "checkCurrentProject": true,
  "scenes": [{
    "startSec": 7,
    "endSec": 14,
    "visiblePlaces": ["India"]
  }]
}
```

`checkCurrentProject: true` adds declared map scenes and clip timings from the
open editor project to the audit. The report flags missing citations or
supporting excerpts, statistics without a data year, and expected places not
listed in a scene overlapping the narration. It returns citation details for a
source list. Scene checking reads declared place names and the scene's overall
clip range; it does not inspect rendered pixels or each camera move. The tool
also does not fetch URLs or independently verify claims. Claude must inspect
the cited sources and correct the outline when needed.

In the Tools & AI view, the Geography Claim Audit panel can copy the citations
or download them as a numbered Markdown source sheet. The exported list
includes each claim, source URL, supplied evidence excerpt and publication year
when available.

A saved project renders from the command line with `npm run render -- projects/<name>.json`.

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
250 MB) and the browser keeps it, so later runs work offline. Captions are
English by default; pass `language: "hindi"` (or any Whisper language) for other
speech, or `"auto"` to detect it. `small` is the most accurate for accents and
non-English speech. `translate: true` gives English captions for
speech in any language.

Templates:

| Id | Shape | Length | Style |
| --- | --- | --- | --- |
| `reel` | 9:16 | ~15 s | fast cuts every 2 beats, flash cuts, vivid grade, bold centered captions |
| `youtube-short` | 9:16 | ~30 s | hook title at the top, cuts every 4 beats, whip pans, cinematic grade |
| `teaser` | 2.39:1 | ~20 s | fade to black every 4 beats, strong cinematic grade, title cards, "Coming soon" |
| `youtube-video` | 16:9 | ~60 s | relaxed cross-dissolves every 8 beats, warm grade, lower thirds |
| `square-post` | 1:1 | ~12 s | cross-dissolves every 4 beats, golden grade |

A template uses the music's beats when there is music on an audio track (your own
music is preferred over the built-in demo music) and is shortened to the music if the
music is shorter. Without music it cuts at the template's own rhythm.

## Build a video from your own files

Ask Claude, for example: "Use venoxal: take the clips in ~/Videos/goa and the song
~/Music/song.mp3, make a Reel titled 'Goa trip' with three captions, check a few
frames, then export." Claude will call:

1. `list_media_files` on the folder,
2. `import_media` with the clips (`replace: true`), then again with the song,
3. `apply_template` with `templateId: "reel"`, the title and captions,
4. `capture_frame` at a few times to check the result,
5. `export_video`.

Files are read from the computer that runs `npm run dev`. To limit Claude to one
folder, start the server with `VENOXAL_MEDIA_ROOT=~/Videos npm run dev`.
Beat detection runs in the browser tab on the decoded sound; it works best on music
with a clear beat (it reports a low `confidence` when the beat is unclear).

## Voiceover and script to video (free, no key)

Claude writes the words; the voice is made on your computer, so nothing is paid for.

- **Best voice: Piper.** Install it once with `pip install piper-tts` (needs Python),
  then restart `npm run dev`. The first time a voice is used it downloads by itself
  (about 60 MB, from the free rhasspy/piper-voices library) into `.venoxal-voices/`
  (change with `VENOXAL_VOICES_DIR`). The default is English: `en_US-lessac-medium`
  (female), `en_US-ryan-medium` (male), and `en_US-amy-medium`, `en_GB-alan-medium`,
  `en_GB-cori-medium`. Hindi works too when asked for: `hi_IN-priyamvada-medium`,
  `hi_IN-pratham-medium`, `hi_IN-rohan-medium`. Any other Piper voice name works,
  or a path to your own `.onnx` voice file.
- **Without Piper** the computer's own English voice is used: Windows (System.Speech),
  macOS (`say`) or espeak-ng on Linux (`sudo apt install espeak-ng`, robotic but offline).
- Scripts, voice, titles and captions are English unless you ask for another language.
  For Hindi, ask for it: Claude writes the script in Devanagari (हिंदी) and uses a Hindi
  voice (on Windows add the Hindi speech pack; on macOS the Lekha / Kiyara voices).
- Recordings are kept as WAV files in `voiceovers/` (change with `VENOXAL_VOICEOVER_DIR`).

Ask Claude, for example: "Use venoxal: make a 30 second Reel about why Goa is worth
visiting, use the photos in ~/Pictures/goa and ~/Music/song.mp3." Claude writes the
scenes and calls `script_to_video`, then fixes anything `review_video` lists, looks at a
`contact_sheet` and runs `export_video`. To narrate an edit you already made, it uses
`add_voiceover` instead.

## Free stock media, music and title styles

Ask Claude, for example: "Use venoxal: make a 20 s reel about the Mumbai
monsoon with free stock clips and happy music, title it 'Monsoon Magic', then
export." Claude will call `search_stock_media` (orientation `portrait`),
`add_stock_media` with the clips it picked (`replace: true`), `search_music`
with a mood and `add_music`, then `apply_template` and `add_title` /
`style_text` for the text, and `get_credits` for the description.

**Stock clips and photos (Pexels, Pixabay).** Free to use in any video, with no
credit required. Each needs a free account and key, set up once by the owner:

1. Pexels: sign up at https://www.pexels.com/api/ and click "Your API key".
   Pixabay: sign up at https://pixabay.com/ and open https://pixabay.com/api/docs/;
   your key is shown under "Parameters" when logged in. One of the two is enough.
2. Make a file named `.env` next to `package.json` (copy `.env.example`) and add
   `PEXELS_API_KEY=...` and/or `PIXABAY_API_KEY=...`.
3. Restart `npm run dev`.

Keys stay on your computer. Never paste a key into a chat.

**Music.** `search_music` uses [Openverse](https://openverse.org), a free
library of openly licensed music (Jamendo, Free Music Archive, ccMixter,
Wikimedia and more). No account or key. It only returns CC0, public domain and
CC BY tracks, which are allowed in any video, including monetised ones. CC BY
tracks need the artist credited: `get_credits` gives the lines to paste in the
video description. `noAttribution: true` returns only tracks that need no credit.
Content ID systems can still flag openly licensed songs now and then; the
credit line and license link are what you use to dispute such a claim.

**Credits.** Every download is saved once in `media/` (`VENOXAL_ASSET_DIR` to
change it) and recorded with its creator, page and license in
`media/credits.json` and `media/CREDITS.txt`.

**Title styles.** Twelve free fonts are bundled (Noto Sans Devanagari, Mukta,
Hind, Baloo 2, Khand, Teko, Martel, Tiro Devanagari Hindi, Rozha One, Yatra One,
Kalam, Amita; all SIL Open Font License), each with English and Hindi letters, so
they work offline and in exports. `add_title` adds a title in one of fourteen
designs (English by default: `clean-title`, `reel-caption`, `bold-impact`,
`quote-card`...; Hindi-flavoured ones like `bollywood-gold` and `festival` too), and
new animations work on any text: `word-by-word`, `bounce`, `glow` and `wipe`.
The typewriter animation splits Hindi by letter clusters, so conjuncts and
vowel signs are never cut in half. The fonts and designs are also in the
editor's Text tool.

## Auto reframe and thumbnails (free, offline)

**Auto reframe.** `auto_reframe` makes a Reel/Short from a wide video. It looks at
4 frames a second of every video clip, finds faces with Google's MediaPipe face
detector (full-range BlazeFace; the WebAssembly runtime comes from the npm package
and the models are in `public/models`, so nothing is downloaded and no key is
needed), and follows movement when there is no face. A dead zone keeps the camera
still while a talking head moves a little, a two-way smoother removes jitter
without lag, and the crop never shows the edge of the picture. The camera is
written as ordinary keyframes on each clip (steady, linear motion between them),
so preview, `capture_frame` and export all show it, splitting a clip keeps the
camera continuous, and undo removes it. The result reports, per clip, how often
the subject was found and stayed in the middle of the new frame, and a contact
sheet. `zoom` above 1 crops tighter and lets the camera tilt; `follow: "center"`
is a plain centre crop. Captions are not moved, so run `review_video` afterwards.

**Thumbnails.** `thumbnail_candidates` scores frames (without captions) and shows
the best ones. `make_thumbnail` takes a frame time (or picks the best) and a short
title, crops the frame around the face for each size, boosts it a little, and draws
the title as big as it fits (up to 3 lines) on the side away from the face, with a
thick outline and a dark fade behind it, in the font and colours of a title style
(`desi-pop` by default; `bold-impact` and the others work too). `highlightWords`
colours chosen words. PNGs are saved next to exported videos and listed on
`/exports`; checks flag a title over the face, text too small for a phone, or a
face cut off.

## Brand kit

Tell Claude your logo file, colours, fonts and handle once; `set_brand_kit` saves
them in `brand/brand-kit.json` (change the folder with `VENOXAL_BRAND_DIR`) and
copies the files there. `apply_brand_kit` puts the logo in its corner for the whole
video (14% of the frame's shorter side by default), the watermark (quiet, 45%
opacity), captions in the body font and caption colours, and titles in the heading
font and primary colour. Captions are auto captions, translated lines and
`add_caption` clips; every other text clip counts as a title. Running it again
replaces the earlier logo, so run it after changing the aspect ratio or length.
On 9:16 video, bottom corners stay above the phone app's buttons.

With `autoApply` on (the default), `export_video` puts the brand on every video
before rendering (`brand: false` skips it), and `make_thumbnail` uses the heading
font, brand colours and the logo (in a corner away from the title). Fonts can be
any bundled font (see `list_title_styles`) or your own `.ttf/.otf/.woff/.woff2`
file. `brand/` is not committed to git.

## Caption translation (free, local)

`translate_captions` translates the English captions into Hindi, Spanish and 30+
other languages (`list_caption_languages`). The model runs on this computer with
Transformers.js in Node (ONNX Runtime on the CPU), no API key:

| Engine | Model | Size | Licence |
| --- | --- | --- | --- |
| `opus` (auto when available) | Helsinki-NLP Opus-MT, one per language (`Xenova/opus-mt-en-hi`, `-es`, `-fr`, `-de`, `-zh`, ...) | ~75-300 MB | CC BY 4.0, commercial use OK |
| `m2m100` (auto otherwise) | `Xenova/m2m100_418M`, 100 languages | ~500 MB | MIT |
| `nllb` (only when asked, or Telugu) | `Xenova/nllb-200-distilled-600M`, 200 languages | ~600 MB | CC BY-NC 4.0, **non-commercial** |

Each model downloads once from huggingface.co into `~/.venoxal/models`
(`VENOXAL_MODEL_DIR`), then works offline. With `engine: "auto"`, a model that
cannot load falls back to M2M100.

Burn-in: `replace` shows the translation in place of English (same position,
font, brand style; the English is kept in the clip, so translating again never
translates a translation and `restore_original_captions` brings it back);
`dual` keeps English and adds the translation just above it, a little smaller.
Every run also saves `<time>_captions_<title>_<lang>.srt` (and `_en.srt`) in the
exports folder, listed on `/exports`, for YouTube's subtitle upload.

Machine translation can be clumsy. Claude reads the returned lines and can pass
its own wording for any caption in `lines` (used as is), or fix words everywhere
with `glossary` (e.g. keep a brand name). Lines faster than ~20 characters a
second are flagged. Hindi uses the bundled Devanagari fonts; other scripts use the
computer's fonts.

## Long video to many Shorts

1. Import the long video (`import_media`, `replace: true`).
2. `find_shorts` listens to the whole video once (about as long as the video
   with the `base` model; use `tiny` for very long videos) and returns the best
   moments. Each one starts and ends on a whole sentence. The score likes a
   strong first line (a question, a number, a bold claim), lively talk, few
   pauses and filler words, a complete ending, and more energy than the rest.
3. Claude reads the moment texts, drops weak ones and writes a short hook
   (3-7 words) for each, then calls `make_shorts` with `[{ start, end, hook }]`.
4. For each Short, `make_shorts` cuts the range out of the long project, makes it
   9:16, follows the speaker (`auto_reframe`), adds captions from the transcript
   (no second listen) and the hook at the top for the first 3 s, exports
   `exports/shorts_<time>_<nn>_<hook>.mp4`, makes a vertical cover with the hook,
   and saves the Short in `projects/shorts_<time>/` so it can be reopened and fixed.
   The long video is restored in the editor at the end (a backup JSON is saved first).

Each Short takes a few minutes, mostly the export; for 8-10 Shorts call it 2-3
at a time. Without speech (music or action videos) pick the moments by eye with
`contact_sheet` and pass them to `make_shorts`; they get no captions.

## Series mode

`save_series` keeps one look for a channel series in `series/<name>.json`: shape,
colour grade, title style, caption look, music mood (free, Openverse), voice,
optional template for the person's own footage, an intro card and an outro card,
and the title format (`{series} #{n}: {title}` by default). With nothing else
given it starts from the open video's look.

`make_episode` makes the next episode in that look. With `scenes` it builds a
narrated episode like `script_to_video` in the series voice and music; without
them it styles the video already open (applying the series template if any).
The intro and outro cards sit on the first and last seconds of the video (no
blank lead-in), sized and wrapped to fit the frame; `{series}`, `{n}` and
`{title}` are filled in. Then it runs `review_video`, saves the project in
`projects/series/<name>/`, exports `series_<name>_ep<nnn>.mp4` and a thumbnail,
and records the episode so the next one gets the next number. A saved brand kit
with autoApply goes on every Short and episode too (logo, watermark, thumbnail
font). Running it again
on the same video replaces the cards instead of stacking them.

## Clean sound, viral hooks and YouTube upload (free)

**Clean sound.** `clean_audio` runs RNNoise (a small neural noise remover, as
WebAssembly, no key and no internet) on the sound of video clips, or on the audio
clips you name. It also cuts rumble below 80 Hz and brings the voice to about
-20 dBFS. The video clip is muted and its cleaned sound goes on a "Clean audio"
track with the same cut, so undo or deleting that clip brings the original back.
It reports how much quieter the background got. RNNoise keeps only voices, so do
not run it on music. `strength` 0.8 keeps a little room sound.

**Hooks.** `add_hook` makes the first ~3 seconds stop the scroll: zoom keyframes
(composed on top of an auto-reframe path, so the face stays centred), a hook title
of 3-6 words that pops in near the top (clear of captions), and synthesized sound
effects at a level that does not clip over a voice. `punchTimes` punches in on
chosen words. Running it again replaces the old hook; `remove_hooks` takes it all
out and restores the clip's own keyframes.

**YouTube.** See [youtube.md](youtube.md) for the one-time setup. Claude writes
the details, calls `prepare_youtube_upload`, shows you the preview and waits for
your yes before `upload_to_youtube`. New Google Cloud projects can only upload
private videos until Google's free audit.

## How it works

Claude → `/mcp` on the app server → Server-Sent Events → the open tab applies the
command through the editor's normal undo history → result goes back to Claude.
The most recently opened tab is the one Claude drives, then the hidden tab.
`/mcp` and the bridge only answer this computer (not the phone link or other
devices) unless `VENOXAL_ALLOW_REMOTE=1`.
