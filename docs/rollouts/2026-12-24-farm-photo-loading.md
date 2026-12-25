# Farm Map Photo Loading

The map can now open a small overview for the selected date and retrieve the original detail as you zoom in or when a high-resolution display needs it at the initial scale.  Up to six pieces load at once.  Each has 150 seconds to finish on a weak connection.  After a timeout, the page limits new work to two pieces at a time.  Changing photos releases the preceding images and cancels outstanding loads.  The map clears the previous scene before showing a different date.  A message with **Retry** identifies an unavailable photo or missing detail.  Retry keeps usable photos and fetches only missing pieces.

## Preparing an Edition

Use the [photo preparation instructions](../../farm/README.md#on-demand-base-photos).  Include the new asset folder and the page in the same edition.  Do not commit any imagery or the generated manifest.  Older inline builds and photo-free test builds continue to work.

## Checks

- Exercise date changes, zoom, request cancellation, failure and retry in the farm browser tests.  Check that a late warning leaves the map dimensions and the location under a finger unchanged.
- Run `python3 -IB tests/farm_prepare_photos.py` with Pillow and WebP support.  The fixtures use generated colors only.
- Compare every full-resolution tile with the previous edition by content and position.  Check that all other data stays identical.
- Verify whole-farm and close-up views, overlays and printed output at phone and desktop sizes.  Compare actual transferred bytes on a fresh load with caching disabled.
- If checks fail, keep or restore the complete previous edition, including its original page and photos.
