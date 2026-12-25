# Round 4: progress

Branch `claude/round-4`. Not to be merged before the owner says yes. One line per item, ticked only after it was run and looked at.

- [x] A1 Cut-outs on small machines: BiRefNet-lite was measured at 7.4 GB of memory. The free memory is read first (`freeMemoryMB`); below 8.4 GB, or when the system stops the program, U2-Net (Apache-2.0, 0.7 GB) is used and named. "no output" became the real reason. Tests: `cutout.test.mjs`
- [x] A3 Credit of music given as a file: `scripts/lib/musicCredit.mjs` finds the title in the Incompetech list (file name or tags; length and maker must fit too). Unknown files: a warning in `credits`, `qa`, `pack` and `make`, cleared by `"credit"` in the story. Tests: `musicCredit.test.mjs`
- [x] A2 Far north at middle height: a flight to 83.665 N with 60 km showed the coarse map all the way (repeated). Landsat now comes in between 440 and 250 km across; the tiles are also laid on the globe that a dive shows near the pole. The first run reads the pictures once (several minutes), later runs use them from disk. Test: `flightPath.test.ts`
- [x] A4 `follow` in a flight: a next point with a fixed `t` before the end of the followed line sent the camera to it and back to the wide view (repeated with the old code). Now the camera leaves the line in time and says so, or stops with a message when there is no room. Test: `flightPath.test.ts`
- [x] A5 Flags and names clear of the captions: while a place is spoken about the camera is moved softly so that it stands above the caption strip; names and flags that cross the strip fade there. `qa` and `inspect` report "under captions". Tests: `captionBand.test.ts`, `look.test.mjs`
