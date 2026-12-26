# Phone Sheet And Map Buttons

On an upright phone the map takes all but 150 px of the screen, and the panel is a sheet that peeks over its foot with its handle, the title row and the tabs.  Both headline numbers, with the tract they cover, lie in a strip over the foot of the map, above the sheet, so they show without opening it.  That strip is a compact copy for the eye only, marked `aria-hidden`.  The Summary text keeps its full copy, with the ranges.

## The Sheet

- The handle is a real button named "Summary Panel".  A tap lifts the sheet over the map, and a second tap folds it back.  `aria-expanded` follows the sheet after a swipe and after Back to Map as well.
- The header keeps one height wherever the sheet stops, so the page never shifts under a finger.
- The tabs wrap inside the header when larger text would push the page sideways.  Each name stays on one line.

## The Map Buttons

- Plus and minus are one joined control of two 44 px halves.  Home, My Location, Measure and Layers form one upright group of four 44 px buttons.  The 44 px place above the group holds the compass while the map is turned.  With north up, that place and the gaps pass a touch to the map.
- The zoom pair hides while the layer sheet, the ruler or a card is up.  The layer sheet has Zoom In and Zoom Out of its own, and the others need the room.
- Wherever the sheet stops, its edge cuts no map control in half.  Key, Full Screen and the scale ride above the edge.  A control that would cross the edge, be left partly above the screen, or meet another hides until it is whole again.
- A card stays at the foot of the map, below the four tools, and scrolls inside the room that is left.  The strip of numbers gives up its own room when there is not enough above it for a foot control or for a card.  The card and the strip slide under the sheet as it rises.
- Both numbers are from December 2026, so an older date has no strip.  There and in Full Screen the foot controls go back to the foot of the map.
- The "Loading detail…" note keeps clear of the strip and of the two groups of buttons.
- The whole-farm view keeps the tract names above the strip and clear of every control.  On the narrowest phone it is the same size as before at load, and smaller when a note sits under the date box, because both numbers with their tracts need three lines there.

## Larger Text

With the text doubled, each date wraps instead of running into the next one and its row grows.  When a photo warning shares the ruler's message, the buttons drop below the readout so its words stay whole.  Every button stays in reach at 390 by 844.  At 320 by 568 the strip of numbers gives up its room and the scale hides beside Key.  While a photo warning shows there, the zoom pair hides too, and zoom is in the layer sheet.

A wide screen and a short window are unchanged.  There the two groups draw no box, and the sheet has no handle and no strip.

## Checks

`site/tests/farm-e2e/phone-sheet.spec.ts` runs at 390 by 844 and at 320 by 568, with the sizes set inside the tests.

1. From 130 to 170 px of the sheet shows.  Both numbers are above the sheet with nothing over them.  The handle, the title row and all five tabs show on load.  The handle lifts the sheet, the tabs and the Statistics button are then in reach, and it folds the sheet back.  A swipe lifts the sheet as before, and Back to Map folds it.
2. The buttons are two joined groups of 44 px with a free place above the tools, and a touch in that place reaches the map.  Nothing on the map covers anything else, and both halves of the zoom control work.
3. At six scroll positions, from a small one to fully lifted, no map control is cut by the sheet's edge and none is left partly above the screen.  After a small scroll Full Screen and Key are whole and in reach.
4. With the text of the whole page doubled: every map button, both date menus, Key, Full Screen, the handle, Retry, Undo, Done, the close button and zoom of the layer sheet, Share and every tab are in reach with nothing over them.  Each date stays inside its own column and row.  The ruler's words stay whole.  Nothing covers anything else, and nothing scrolls sideways.
5. At 150% text each tab name stays on one line.
6. At 1375 by 900 and at 568 by 320 nothing moved.

The page was then broken thirteen ways, from a shorter peek to controls that never hide, and each time a test failed.

Existing tests changed with the layout.  `summary.spec.ts` opens the sheet first on a phone.  `dates.spec.ts` returns to the map before it taps the date box.  `accessibility.spec.ts` looks for one joined zoom control on an upright phone, where it looked for none.  `iphone-fixes.spec.ts` checks a scrolling card at 390 by 600, because at 390 by 664 a card now shows nearly all its text.  In `rotation.spec.ts` a drag and a tap moved to places that no button or strip covers.

No figures, imagery, dates or boundaries change.
