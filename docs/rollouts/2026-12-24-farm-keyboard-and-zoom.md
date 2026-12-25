# Using the Map With One Finger or a Keyboard

The first two Tab stops take you to the map or the selected farm details tab.  Reading order follows the layout when the window changes size.  Closing the ruler restores focus to its button, and Undo keeps focus while there are more points.

In a compact view, open Map Layers and Zoom.  Zoom In and Zoom Out use the center of the visible map.  The layer shortcuts wrap on short landscape screens.  Devices with a coarse pointer have larger controls even when the screen fits the desktop layout.

## Keeping a Selection Visible

On compact screens, a tap on a tree, cluster or reading can open details over the chosen spot.  The map shifts just enough to uncover the point.  A late message can make room for the point while the camera is still in that position.  A manual pan or zoom takes precedence.  When an image is unavailable, Retry Photo sits beside Photo Only in portrait and inside the details in landscape.  This keeps the selected tree visible and leaves the first three cluster counts in view.  Opening a cluster from the list keeps its outline between the dates and the details.

With the details card focused, use the arrows to pan and + or − to zoom.  Tab moves to the close button and other controls.  Escape returns to the original row and its scroll position, or to the map after a direct tap.

## Checks

From `site`, run the farm Playwright suite with `npx playwright test -c playwright.farm.config.ts`.  Try both map modes at 320 × 568, 390 × 844, 480 × 256 and 667 × 375.  Reach every layer shortcut, zoom in and out, then close the sheet.  Resize across the desktop breakpoint while a tab has focus.  Verify that Enter, Undo and Done leave focus on a visible control.

The automated tests use browser touch emulation and keyboard events.  Screen reader behavior and physical phone use need separate checks.
