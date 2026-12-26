# Map tools: where each effect comes from

Every effect below is our own code. No plugin file, preset or template was copied.

**How sure is this?** The times come from an AI that watched the tutorials for the owner; we did not watch them again.
*Seen* = the step is shown in that tutorial. *Guess* = we chose the number or the look ourselves. That the channel GeoGlobeTales uses GEOlayers 3
for After Effects is very likely, but nobody has confirmed it.

| Field in our app | What it does on the screen | Seconds | Where it was seen | Seen or guess |
| --- | --- | --- | --- | --- |
| `"enter": "trace2"` | The border is drawn from two ends at once, a tip of light on each; the glow follows, then the colour fades in. Islands start 80 ms apart | 2 (`dur`), eased | [jkAOSag3QFg 6:35 to 8:33](https://youtu.be/jkAOSag3QFg?t=395) | Two ends, 2 s and easing seen. Island gap and the moment of the colour: guess |
| `"mapCard"` | The map is a cut-out sheet with a white edge and a shadow, on a blueprint, paper or navy ground with a double grid that moves slower | whole scene | [jkAOSag3QFg 1:11 to 5:15](https://youtu.be/jkAOSag3QFg?t=71) | Grid 100 px, second grid shifted by 50 px and weaker: seen. Colours, a third of the speed, `"cut": "land"`: guess |
| `"fill": "lines"`, `"dots"`, `"grid"` | A pattern inside the country that moves slowly and sticks to the ground | whole life | [TjBKV6cKj9w 20:31 to 22:30](https://youtu.be/TjBKV6cKj9w?t=1231) | Seen. Speed and thickness: guess |
| element `zone` | An area grows out of a point, some sides run ahead, the edge stays alive | 2.6 (`dur`) | [TjBKV6cKj9w 1:33 to 1:36](https://youtu.be/TjBKV6cKj9w?t=93) | Look seen, how it is made: guess |
| `{"group": [...]}` | Several countries get one outline without the borders between them | as `enter` | [TjBKV6cKj9w 23:15](https://youtu.be/TjBKV6cKj9w?t=1395) | Seen |
| element `area`, `line` with `file` | Areas and routes out of own GeoJSON, KML or GPX files | as `enter` | time zones in [-bfMu_obOhM](https://youtu.be/-bfMu_obOhM) | That own shapes are used: seen. File formats: ours |
| `"morphFrom"` | One country's shape turns into another | 1.2 (`dur`) | [-bfMu_obOhM 31:46](https://youtu.be/-bfMu_obOhM?t=1906) | Seen. Length: guess |
| element `ring`, pin `"ring": true` | A ring opens on the ground, fast at first, while its line gets thinner until it is gone | 2 | [jyd6uSKcmB8 3:01](https://youtu.be/jyd6uSKcmB8?t=181) | 0 to 100 %, line 100 to 0, 2 s: seen |
| `"glow": 0.6` | Glow made of three blurs (small, middle, wide), added like light; breathes by 6 % every 2.4 s | whole life | Deep Glow is named in the tools list of the study, no time given | Three blurs: guess. Breathing: measured on Shorts |
| `"sweep": true` | A band of light runs once over a country, word or photo card | 0.9 | [-bfMu_obOhM 42:47](https://youtu.be/-bfMu_obOhM?t=2567) | Seen. Length: guess |
| `"repeat"` | Rows, circles and lines of copies by one rule, each a little later | `delay` 0.08 per copy | Repeater in the tools list (24 lines, 7 circles, 30 ships) | Seen. Delay: guess |
| element `card` | A photo card with a white edge, tied to its place by a line; the line comes first, the card grows from its end | 0.7 | [TjBKV6cKj9w 1:22 to 1:26](https://youtu.be/TjBKV6cKj9w?t=82) | Look seen. Times: guess |
| `"size": "map"` | A pin, name or ring grows with the map instead of staying the same size | whole life | GEOlayers setting, no time given | Guess |
| transition `ink` | The next picture spreads as an ink spot | 1 | [ULyQw7gbs6s 34:08](https://youtu.be/ULyQw7gbs6s?t=2048) | Seen. Length: guess |
| name `"lift": 1` | Flat words are pulled up off the map, with sides and a shadow | 0.6 | [jkAOSag3QFg 9:50](https://youtu.be/jkAOSag3QFg?t=590) | Seen. Length: guess |
| `"curve": "snap"` | How a camera move starts and lands: one of six names and one strength | the move | Ours, instead of the graph editor | Guess |

## Natural motion (`"natural": true`)
Measured on 88 map Shorts by the owner's study (MOTION_SPEC), not by us:

| Rule | Number |
| --- | --- |
| Length of a zoom | 0.5 s + 0.35 s for every doubling |
| Fastest zoom | 4.2 doublings a second, reached at 35 % of the way |
| Drift between the moves | 1.5 to 3 % a second, never a full stop |
| Rest between two zooms | 0.75 to 3.5 s |
| New things on the screen | 15 to 18 a minute, at least 120 ms apart |
| Things that belong together | 90 to 220 ms apart, unevenly |
| Life of a thing | 1.6 to 3.5 s, leaves in 150 to 250 ms |
| Same entrance in a row | at most twice |
| Border drawn | 0.5 to 1.2 s; name 250 ms after the colour |

The tutorial's border takes 2 s, the measured Shorts 0.5 to 1.2 s. The default is the tutorial's; `"dur": 1` is closer to the Shorts.

## Robot check
`node scripts/robot.mjs job.json` (also a step of `make.mjs`, before the render, about a second) reads the same numbers and names every map scene that will look mechanical:
zooms that are too fast, a camera that stands still, things that come at the same instant or in exactly equal steps, the same entrance three times, too much or nothing new.

## Not used
GEOlayers 3, Deep Glow, Animation Composer and other paid plugins; TextureLabs files (licence not checked); Google Earth Studio and Esri pictures.
Satellite pictures stay Sentinel-2/EOX and NASA with their credit line.
