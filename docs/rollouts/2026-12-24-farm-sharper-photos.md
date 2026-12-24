# Sharper December 2026 and September 2020 photos

The Tree Farm Analysis map lays a sharper photo over the one it had on two dates.  Each pixel covers 8 cm.

- The sharper photo comes in two sets of pieces, clear where it has no photo and faded out over the last 6 m.  The first photo stays under it and shows there.
- Pieces are fetched only for the part in view, and the sharpest ones only close in.  Pieces out of view are let go.
- December 2026 loads the same page as before.  Nothing more is fetched until someone zooms in.
- To go back to the first photo on a date, take that date out of `sharper_photos` in `farm/data/map.json`.  The first photos are unchanged.

## September 2020

- Drone photos from September 5 and 6 cover Tracts 3, 4 and 6 and the east third of Tract 2.  The USDA photo from September 30 shows everywhere else.
- 29,599 pines in Tract 3 are read from the drone photos.  They replace the 23,804 dots read from the USDA photo and the 5130 rings carried back from January 2022.
- Likely totals: Tract 3 ~30,000 (28,900–31,400) and Tract 4 ~14,400 (12,400–16,400).  Tract 4 has no dots.
- The areas are still the ones read on the September 30 photo, and the page says so.

## December 2019 Table

Where the December 2026 panels follow Tract 3 from two dates, a line now says the December 2019 pines are a different set from the Tract 3 column above them.

## Checks

Run on December 24, 2026 against a local build with the map's photos.  The test scripts need the photos, so they are not in this repository.

- First load on a phone size, 5 runs each, on a 40 Mbps line with the processor slowed 4 times: 3.93 seconds before and 3.95 after, and 1.9 KB more
- December 2026 dots at 10 random places in each of Tracts 2 to 5: they sit on their crowns
- September 2020 hardwood rings at 10 places in each of Tracts 2, 3, 4 and 6, on both photos: no steady shift seen on the drone photo
- Both dates in Chrome at three window sizes: 67 checks, 0 failed
- Every date in Safari's engine at three window sizes: 345 checks, 0 failed
- The other 23 dates draw the same as before, in Chrome at three window sizes

The map is hosted on its own, so merging this does not update it.
