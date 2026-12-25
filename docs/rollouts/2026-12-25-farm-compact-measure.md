# Compact Measurement and Location Notices

Small windows should keep the map usable while a ruler, location warning or photo retry is open.

- Put the ruler readings beside Undo and Done when the window is both short and narrow.  Preserve a 44-pixel touch target and show the permission guidance with the controls.
- Keep the camera steady when a measurement ends on any screen.  In a compact numbered view, keep it steady when a location notice appears too.  Keep all visible tract numbers and skip painting a number through a control that actually overlaps it.  Reuse the notice positions while panning and refresh the map behind markers when the visible numbers change.  With tract labels off, notices no longer trigger a redraw for hidden numbers.
- In portrait, share the second row of the date bar between Photo Only and Retry Photo when an image fails.  Keep Retry Photo inside that bar with or without a tree card, and keep the view steady on Done.  In very short windows, a simultaneous location notice and Retry Photo can share a row.  The ordinary status panel and screen-reader announcement keep the full denial explanation.

## Checks

1. At 360 × 240, fit the farm and measure three points.  Check that all six numbers remain in view, the area is qualified as closed, and the camera and focus survive a denial, Undo and Done.
2. Keep the February photo with December readings in full screen at 320 × 256.  Deny location access and make a photo fail.  Both the permission advice and Retry Photo should be reachable.  Restore the photo without losing the comparison.
3. At 320 × 480 and in full screen at 472 × 500, fail a photo after the farm is centered.  The button should clear the tract names or numbers and the map should stay in place.
4. Enlarge the error and action to 150% and 200% with a wide fallback font at 320 × 240, 473 × 256, 480 × 256 and 844 × 390.  Check that both lines fit inside the Retry Photo button and activate it without touching nearby controls.
5. Check the same views with no status.  Tract numbers should return when the notice clears.  A pan while a message is present must leave the camera where the user put it.
6. At 320 × 568 and 390 × 844, let the photo fail before or during a measurement.  Undo a point and press Done.  All six names must remain clear of Retry Photo and the view must stay in place.
7. Pause the December photo, then the February photo with December overlays.  The loading message should wrap before the toolbar.  Open Measure and Map Layers before letting the requests finish.  Check that the open drawer leaves the whole message visible at 320 × 501 and 844 × 390.

At 200% in a short window, reserve 44 pixels for the scrollable note and let the two-line warning use the remaining width.  This keeps the action clear of the map key and Full Screen even with DejaVu Sans.

The change affects the page only.  Counts, imagery, measurements, tract boundaries and data files remain unchanged.
