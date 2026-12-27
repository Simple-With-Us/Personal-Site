# Property Controls and Printing

PS-157 · December 27, 2026

## What Changed

Use **Property** for map controls shared by different kinds of land.  **Fit Property** returns a photo comparison to the full extent.  **Property Details** identifies the phone sheet and the resizable desktop panel.  Map names, saved settings and existing links stay unchanged.

Print preview draws a separate map without the device location marker.  If the browser cannot prepare that map, the page asks the reader to retry.  A parcel-only print explains the limits of county records and includes a link back to the map.  The link still requires access.

## Verification

At 320 pixels, check that **Fit Property** stays on one line and leaves both zoom controls in reach.  Open the details sheet by touch and keyboard, then resize the desktop panel.  Check an unavailable comparison and a shared view that omits its zoom.

With location enabled, compare the printed map against a view without location.  Check the parcel warning, map rotation and paper labels.  Repeat after canceling a preview, with little graphics memory, and with an early or missing print event.  A failed preview must never expose the live canvas.

## Release Checks

Keep the current map data, imagery, download index and access controls.  After the viewer release, verify both protected routes, loading from a saved comparison and signing out.  If a release check fails, restore the previous viewer and its compressed files together.
