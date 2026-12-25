# Farm Map Fixes for iPhone

Faults seen on the farm map in iPhone Safari.

## What The Page Does

- A tree's card on a phone keeps its name, More and Close in one solid row at the top, and Copy Position and Google Maps in a row at the bottom.  The text scrolls between them.
- A small green arrow shows while there is more to read, and leaves at the end.  It is separate from the "Loading detail…" cue.
- With large text on a small screen, a pinned row could leave less than two lines to read.  Then the name or the buttons scroll with the text, and the arrow leads down to them.
- The card no longer covers the Layers button.  The chosen tree stays in view, also when its canopy height arrives late and the card grows by a line.  A map the visitor has moved is never moved for this.
- If the whole farm was in view before the phone was turned, it is in view afterwards.  Turning back returns the exact view the visitor left.  A closer view keeps its own middle and size, as before.
- Only a change of width together with a change between upright and sideways counts as a turn.  Safari's bars, the keyboard and Full Screen never fit the farm again.
- The opacity handles turn off the shadow that WebKit gives every slider handle on iOS.  That shadow follows the 44 pixel square a finger can touch, not the round handle drawn in it.
- When the land around the farm fails to load, the map asks again on its own after 4 seconds, then twice more, 15 seconds apart.  After that it waits until the visitor moves the map or chooses another date.  It asks only while that land is on screen, and choosing another date ends the wait.
- My Location no longer gives up on the browser's first "denied".  iPhone Safari can give that answer while its own question is still on screen.  The search ends when the location request itself is refused, or when permission is turned off later.
- If the browser says "denied" and then nothing more, the page says after 8 seconds that location may be blocked and where to allow it.  It keeps listening, so allowing it later still works.  Full Screen has little room, so it shows the same short line as when location is blocked.

## Checks

`site/tests/farm-e2e/iphone-fixes.spec.ts` covers five screen sizes, four kinds of card, text at 100%, 150% and 200%, turns in one and in two steps, and a height file that arrives late.  `surroundings.spec.ts` holds the page's clock and counts every request for the land around the farm.  `location.spec.ts` covers denied then allowed, denied with an error, denied with silence, and allowed then turned off.  Desktop cards, the More Details sheet and the sliders draw exactly as before in Chromium.

## Not Checked

The slider's cause comes from WebKit's own style sheet, and the test puts that rule under the page's styles in Chromium.  The fix was checked in the iPhone simulator's Safari on a test page, not on a real iPhone.

The other changes were not opened in Safari.  The four location cases use a stand-in for the browser's answers, so Safari's real question still needs a try on a phone.
