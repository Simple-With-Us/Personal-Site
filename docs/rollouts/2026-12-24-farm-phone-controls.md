# Farm Map Controls on Phones

The map key starts closed on a phone.  Open it in either orientation, in the page or in full screen.  Escape closes the key first.  The whole-farm view checks the key, scale, date note and zoom controls when placing tract names.  A long details card scrolls inside the map and keeps its close button in reach.  The full height range and nearby percentage wrap inside the card at phone and desktop widths.  A tap that opens a card cannot also activate a button or link that appears under the finger.

The ruler gets its own space for Undo and Done, including when a location message and an area appear together.  Choosing an overlay date or enabling a layer while in Photo Only restores the previous layers before applying the selection.  Changing the background photo alone keeps Photo Only in effect.

## Reading and Printing

The December summary places the two estimates and their ranges beside their coverage.  The live figure covers all six tracts.  The standing dead figure covers Tracts 2 to 4.  A separate list shows the three map symbols and dot counts, including the possible marks hidden at first.  “Why the Counts Differ” explains missed and doubled crowns and the limits of the sample.

When space is tight the date label moves above the selected value.  The ruler takes that corner while measuring.  Returning to the map from the reading panel respects the device’s reduced motion setting.  Whole-farm views protect labels from the map key and date note.  When a height note arrives after zooming, the same ground stays under your finger even if the note makes the map taller.

Use the arrow keys to change tabs or pan the focused map, Enter to inspect the center, and Escape to dismiss details.  The focused row or map regains focus after closing a card.  A printout keeps the north arrow and distance bar in the same picture as the map, with the photo date and key beside it.  The estimates carry the December 2026 date even when another photo is shown.  The printed December key covers all six tracts.  A printout omits the current location marker.

## Repeat the Checks

Run `npx playwright test -c playwright.farm.config.ts` from `site` with the project dependencies and Chromium available.  The phone tests use touch at 320 × 568, 390 × 844, 568 × 320 and 667 × 375.  They check both map modes, the center of each tract, the ruler with a simulated location message, the April canopy selection over February and a long details card after scrolling.

The field-use tests cover the estimate labels, keyboard navigation, sheet dismissal and print layout.  The automated fixture uses synthetic height images.  Verify real imagery, geolocation behavior and label placement separately on the staged edition.  This change leaves tree counts, photo dates and tract geometry alone.
