# Farm Map Fixes for iPhone

Faults seen on the farm map in iPhone Safari.

## What The Page Does

- A tree's card on a phone keeps its name, More and Close in one solid row at the top, and Copy Position and Google Maps in a row at the bottom.  The text scrolls between them.
- A small green arrow shows while there is more to read, and leaves at the end.  It is separate from the "Loading detail…" cue.
- With large text on a small screen, a pinned row could leave less than two lines to read.  Then the name or the buttons scroll with the text, and the arrow leads down to them.
- The card no longer covers the Layers button.  The chosen tree stays in view, also when its canopy height arrives late and the card grows by a line.  A map the visitor has moved is never moved for this.
- If the whole farm was in view before the phone was turned, it is in view afterwards.  Turning back returns the exact view the visitor left.  A closer view keeps its own middle and size, as before.
- Only a change of width together with a change between upright and sideways counts as a turn.  Safari's bars, the keyboard and Full Screen never change a view the visitor chose.  One turn can arrive as several changes of size, so until the visitor moves the map, a height that shrinks again after a turn still gets the whole farm.
- The opacity handles turn off the shadow that WebKit gives every slider handle on iOS.  That shadow follows the 44 pixel square a finger can touch, not the round handle drawn in it.
- When the land around the farm fails to load, the map asks again on its own after 4 seconds, then twice more, 15 seconds apart.  After that it waits until the visitor moves the map or chooses another date.  A move during a wait starts the three tries over, but never asks before the wait is over, because a drag moves the map on every frame.  It asks only while that land is on screen, and choosing another date ends the wait.
- My Location no longer gives up on the browser's first "denied".  iPhone Safari can give that answer while its own question is still on screen.  The search ends when the location request itself is refused, or when permission is turned off later.
- If the browser says "denied" and then nothing more, the page says after 8 seconds that location may be blocked and where to allow it.  It keeps listening, so allowing it later still works.  Full Screen has little room, so it shows the same short line as when location is blocked.
- A card is never wider than the map.  Safari's 200% text lays the page out at half the phone's width, and the card ran off the right edge there.
- A long press on the map no longer selects the words in the boxes over it.  The words in a card can still be selected.

## Checks

`site/tests/farm-e2e/iphone-fixes.spec.ts` covers five screen sizes, four kinds of card, text at 100%, 150% and 200%, turns in one and in two steps, and a height file that arrives late.  `surroundings.spec.ts` holds the page's clock and counts every request for the land around the farm.  `location.spec.ts` covers denied then allowed, denied with an error, denied with silence, and allowed then turned off.  Desktop cards, the More Details sheet and the sliders draw exactly as before in Chromium.

## Tried in Safari

A trial copy was opened in Safari in the iPhone 16 Pro Max simulator on December 25.  The card at 100% and 150% text, turning the phone, the sliders and the ground changes worked.  At 200% the card ran off the right edge.  That is fixed and tested at the same layout sizes in Chromium, but not opened in Safari again.

## Not Checked

No real iPhone was used.  My Location's question could not be tried, because location was already blocked on the simulator.  The four location cases use a stand-in for the browser's answers.

In Safari, a slow drag did not scroll the card's text, but a quick swipe did.  That may be the simulator.  The map buttons and the date box still run off the screen at 200% text, as before.
