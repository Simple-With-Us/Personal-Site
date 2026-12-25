# Land Around the Farm and Tree Heights

Both were requested on December 25, 2026 (PS-159).

## What Changed

- **Land around the farm.** The map no longer stops at a dark edge.  Fourteen dates show their own public photo beyond it:  up to 560 m on twelve of them, and 160 to 260 m on early 2024 and January 2018.  Seven other dates borrow the nearest one, and so do those two past their own reach.  It is drawn darker, and the key names it while it is on screen.
- **Tree heights.** A tree's card now gives one more figure, such as "canopy here: ~70 ft", and Help says how close such heights came to the checks.  78,486 of the 85,539 dots have a reading.
- **Escape in Share.** Pressing Escape closes Share and nothing else.  Before, it also erased a measurement or closed a panel behind it.
- **Back in Compare Photos.** Back closes the comparison and leaves the map as it was.  Before, it left the site on a first visit, or jumped to an earlier date.

## How It Was Made

- The wider photos come from the raw state photos already on hand, moved by the same offset as each date's own photo.  Each was compared with the finished photo inside the map's edge, and the best match was at no shift on all fourteen.  They are 2 m per pixel, 2.6 MB in all, and one or two load only when a date needs them, after its own photo.
- The heights are the December 2026 canopy above the 2017 laser ground.  Each is the 95th percentile within the dot's crown, rounded to 5 ft.  Against 65 shadow checks the canopy heights were typically within 3 ft, and 90% within 14 ft.
- The page only accepts the heights file it was packed with, by its SHA-256.  A saved copy from an older release can have just as many heights, for other trees.
- A wider photo or a heights file that fails or never answers is given up and asked for again later.

## Limits

- The six oldest dates (1940 to 1978) still have a plain background.  No wider photo of them is saved.
- The comparison view still shows only the map itself.
- A height is the canopy around the dot, not a measured tree.  Nothing was checked on the ground.
