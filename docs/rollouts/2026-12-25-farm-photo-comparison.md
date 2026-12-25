# Compare Farm Photos

Open **Layers**, then **Compare Photos**.  The current photo opens beside December 2026.  If you started on December 2026, January 2022 opens on the left.  Choose a date on either side or use **Swap Photos**.  Picking the date already on the opposite side swaps them.

Drag the divider to uncover the same place in both photos.  Pan, pinch or zoom to move the two views together.  **Fit Farm** returns to the whole frame.  With a keyboard, use the arrow keys on the divider, or Home and End for a single photo.  Focus the photo to pan with the arrow keys, zoom with + and − or fit with 0.  **Done** and Escape return to the original map with its date, selection and layers intact.

A photo may cover only part of the farm.  Diagonal lines mark gaps on those dates.  Each side has its own loading and retry state.  Differences in light, season, resolution and alignment can make the same tree look different.  Confirm any suspected loss with other records or a field visit.

## Verification

- Open Layers without starting a comparison.  Check that only the chosen map date downloads.
- Move the divider across contrasting test pictures.  Check pixels on both sides after zooming, panning, swapping and changing dates.
- Block a photo.  The missing side shows its own background and Retry.  Release a delayed request after switching dates and check that its message stays gone.
- At narrow portrait, short landscape and desktop sizes, verify that both dates, the slider and the close control remain usable.  Confirm keyboard focus returns to Compare Photos.
- Close the comparison.  Check that the secondary image requests stop, its canvas releases its backing store and the original map keeps its camera, overlay and share link.

## Fixes Before It Went Live

The second review of [pull request 372](https://github.com/Simple-With-Us/Personal-Site/pull/372) finished after the merge and found two small faults, and the review of their fix in [pull request 374](https://github.com/Simple-With-Us/Personal-Site/pull/374) found three more.  All were fixed before version 49 was published.

- **The handle sat off its line.**  The browser keeps the round handle inside the view, but the line and the photos ran to the edges, so they were up to 22 px apart.  The line, the photos and dragging now use the handle's own travel.
- **Escape took two presses with the map key open.**  The key took the first one.  An open window now closes first, which also covers the details and share windows.  A browser too old to open Share that way still folds the key with Escape.
- **Home and End left a strip of the other photo.**  Now one photo fills the view and the line is hidden.  The handle stays in reach.
- **A screen reader heard the slider's number, not the shares on the screen.**  It now hears where the photos meet, and hears it again when the view changes size.
