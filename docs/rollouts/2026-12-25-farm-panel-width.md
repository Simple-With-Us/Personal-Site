# Farm Details Panel Width

Date: 2026-12-25
Issue: PS-157

## Changed

- On a wide screen the reading panel opens at 330 px, where it was 370 px, with a divider on its right edge.  Drag it, or use Left and Right for 16 px at a time.  Home and End go to the limits.  Enter or a double-click puts it back to 330 px.
- The limits are 280 px and half the window.  The width is kept on the device.  One that no longer fits shows at the limit until the window has room for it again.
- "Wider for reading" stays inside the same limits, so it gives 687 px in a window 1375 px wide, where it gave 760.  A move on the divider starts from the width on screen and leaves that mode.
- With large text the tabs wrap inside the panel instead of running over the map.  One rule does this for the wide panel and for an upright phone, in every window more than 500 px high.
- On Summary, "No trees were checked on the ground" and "More dead pine dots than before means better marking, not more deaths" stay in view.  The rest of that note folds under one closed line, "Dead Pine Dots Since February 2026", and stays as the reader left it across dates.  Every sentence of version 53 is still there, also the one that says one AI reader judged the February color by eye.

The divider is not shown on phones, on a short window or on paper.  No figure, date or count changes.

## Checks

`site/tests/farm-e2e/sidebar.spec.ts` covers the divider with the mouse and the keyboard, its limits, the kept width, Full Screen, the wider reading size, the fold, and reach with the text doubled at 1375 by 900, 390 by 844 and 320 by 568.
