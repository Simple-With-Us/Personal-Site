# January Close-Ups Across Date Changes

January 2022 shows a sharper photo over its first one.  The pieces of that sharper photo are asked for only at a close view, and on a weak connection they can arrive late or fail.  A browser test now holds each case against the page and reads the canvas to say which photo is on the map.

## What The Test Checks

`site/tests/farm-e2e/january-switch.spec.ts` gives each date one flat color:  December green, February brown, the first January photo blue and its sharper pieces red.  It reads the canvas and measures the share of each color.

- A sharper January piece is held back while the first January photo fills the map.  December is picked, and only then is the piece let through.  No January pixel shows over December.
- Back on January the piece is asked for again and drawn over its own date, through three rounds of switching with the overlay turned off and on.  The map does not move.
- A sharper piece that is cut off leaves the first January photo readable under the warning.  December and February carry no word of it, and January comes back with its piece.

Both cases run at 1375 by 900 and at 390 by 844, in the desktop browser with the size set inside the test.

## Result

Four tests pass on main `07fee183`, inside the whole farm suite of the version 50 branch: 416 passed, 79 skipped, none failed.  No page fault was found in these cases.
