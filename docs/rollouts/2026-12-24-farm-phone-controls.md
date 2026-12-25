# Farm Map Controls on Phones

The map key starts closed on a phone.  Open it in either orientation, in the page or in full screen.  Escape closes the key first.  The whole-farm view checks the key, scale, date note and zoom controls when placing tract names.  A long details card scrolls inside the map and keeps its close button in reach.

The ruler gets its own space for Undo and Done, including when a location message and an area appear together.  Choosing an overlay date or enabling a layer while in Photo Only restores the previous layers before applying the selection.  Changing the background photo alone keeps Photo Only in effect.

## Repeat the Checks

Run `npx playwright test -c playwright.farm.config.ts` from `site` with the project dependencies and Chromium available.  The phone tests use touch at 320 × 568, 390 × 844 and 667 × 375.  They check both map modes, the center of each tract, the ruler with a simulated location message, the April canopy selection over February and a long details card after scrolling.

The automated fixture uses synthetic height images.  Verify real imagery, geolocation behavior and label placement separately on the staged edition.  This change leaves tree counts, photo dates and tract geometry alone.
