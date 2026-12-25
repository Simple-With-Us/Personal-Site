# Loading Detail Cue

On a slow line the sharper pieces of a close view can wait half a minute while the page says nothing.  A 300 kbps run of the live map on December 25, 2026 saw the first close piece arrive 33 seconds after the zoom.  The map now says so with one small line, "Loading detail…", after three seconds of such a wait.

## What The Page Does

- `sharpen()` in `farm/farm.js` counts the close pieces in view that are loading or still in the queue.  After three seconds with at least one of them waiting, the cue shows.  It leaves when the last one arrives or fails.
- A failed piece is not a wait.  It keeps its own warning and Retry Photo, and no line of that path changed.
- The cue takes no tap.  It uses the place of a message box and waits below a message that is up.  If that place is taken it tries the space under the date box, then the foot of the map.  With no clear place it stays hidden instead of covering a control.
- The cue goes out while the ruler or a drawer has the map.  A card that opens moves it, choosing another date clears it at once, and a paper copy never shows it.

## What The Test Checks

`site/tests/farm-e2e/detail-cue.spec.ts` holds every sharper piece of a close January view and reads the page.

- The test holds the page's clock.  Nothing shows at 2.9 seconds, and the cue is up at 3.1.  It covers no control, a tap on it reaches the map, and no part of the page moves.
- The cue stays clear of a message that comes up, and it goes when the last piece arrives.
- Another date shows no cue, and a return to January starts the wait again.
- A piece that is cut off leaves the warning and Retry Photo as before, with no cue.

The three cases run at 1375 by 900, at 390 by 844 and at 568 by 320, in the desktop browser with the size set inside the test.

## Result

ZCode wrote the cue and its tests.  Claude took out a second placement that ran on every painted frame while the cue was up, because messages, drawers and resizing already place it again.  Claude also put the tests on a held clock, so a busy computer can't change their result.
