# Round 4: progress

Branch `claude/round-4`. Not to be merged before the owner says yes. One line per item, ticked only after it was run and looked at.

- [x] A1 Cut-outs on small machines: BiRefNet-lite was measured at 7.4 GB of memory. The free memory is read first (`freeMemoryMB`); below 8.4 GB, or when the system stops the program, U2-Net (Apache-2.0, 0.7 GB) is used and named. "no output" became the real reason. Tests: `cutout.test.mjs`
