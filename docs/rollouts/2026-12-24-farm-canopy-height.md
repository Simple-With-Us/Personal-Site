# Canopy height ranges on the farm map

The Tree Farm Analysis map can now show tree heights in ranges, in feet, over any photo.  This was asked for on December 24, 2026 (PS-152).

- One new layer under Areas, `canopy height`, off at first, with the same switch and slider as the other layers.
- Each date with heights is its own entry in the overlay list, with no photo of its own, so the heights can sit over every photo.  Four dates are in the data, newest first: December 2026, April 2021, September 2020 and Winter 2017.  September 2020 has Tracts 3, 4 and 6 only, and April 2021 Tracts 2, 3 and 4.  Claude tested this head on the live page with all four real pictures, and asked for two notes on December 2026: Tract 3 mixes the 2017 pines with old trees along the creek, and narrow gaps between trees can read as trees in Tract 5.  Winter 2017 was measured by laser and the others were read from photos.  More are added in `farm/data/canopy.json`.
- Eight ranges: under 3 ft, 3 to 8, 8 to 15, 15 to 30, 30 to 45, 45 to 60, 60 to 75 and over 75 ft.  Ground with no tested height is striped, inside the tracts.
- A tap gives the range at that spot and the most common range within 37 ft.  The Summary, Layers and Tracts tabs give the acres in each range and the median height where trees stand over 15 ft, in whole feet.  A link can open the page on a height date: `#canopy=<date>`, and `#canopy=1` opens the newest.
- Not shown: a growth or change figure between dates, and any height as single feet.  Nothing was checked on the ground, and each date's note says whether its heights are from laser or from photos.

The map is hosted on its own, so merging this does not update it.  The pictures are `heights/<date>.png` beside the photos, and they are not in this repository.  Until a picture is in place, picking its date shows a message that it could not be loaded, and no key.

`farm/tools/canopy_heights.py check PICTURE --date ID` checks a picture before it is published: its size, its grays, and that its acres by range and its ground with no tested height match the figures in `farm/data/canopy.json`.

## What the reviews found

Both reviews ran on the first head, and all of it is fixed here.

- The colors drew as stripes after the first paint: the tract cut kept the hatch pattern as its fill.
- The layer was two thirds see-through where the slider said 35%: the translucency was applied twice.
- The stripes for ground with no tested height covered the whole map, not the tracts only.
- A second tap on the same spot closed the card in Tract 1 only.
- The key stayed on the page with the layer off, or after its picture failed to load.
- Each date visited kept about 34 MB.  The last two dates read are kept now.  Reading a picture still takes place on the main thread, about one frame per picture; a worker was not added.
- The page crashed at start when the packed data has no photos, which is how the CI job assembles it.  The packer says the map works without photos, and now it does.
- Smaller: the heights in whole feet, one line per tract under a heading so the unit is not cut off, a shorter name in the date list, no row for what there is none of, the last rows of a picture in the 37 ft search, and the date list newest first.

Kody's second pass ran on the head after those fixes, and left four findings.  All four are fixed here.

- September 2020 said that Tract 2 has no figures, but the data had no way to say so, and the checker counted its acres as missing.  A date can now list such tracts in `unfigured`.  A tap there still gives a height, the Tracts tab says so, and the checker passes the tract when its picture has heights in it.
- The date on screen could be dropped from the kept pictures while two others were loading, and its layer went blank.  The date on screen and any picture still loading are never dropped now, and a date asked for again moves to the front, so the two kept are the last two used.
- The key said a picture could not be loaded while it was still loading.  It says "Its picture is loading." until the picture is read.  After a failure the key and the note under the date box say so at once, and the picture is asked for again when its date is picked again or the layer is turned on again, never in a loop.
- The packed dates could be in any order, and the page lists them as packed.  Each date now has a `date`, and the packer refuses a list that is not newest first by it.

## Checks

Run on December 24, 2026.

- 107 checks of the page script against a stub page in Node, 0 failed: 89 of the page and 5 of its links, each run with a made-up picture and with no photo packed, and 13 for December 2019 beside this layer.  They cover the key, the three tabs, the spot card and its close in a later tract, four dates, the layer switch, Photo Only, a picture of the wrong size or color, a picture held back while the key says it is loading, the date on screen kept when other pictures finish, a failed picture marked and asked for again on a new visit, and a link that opens on a height date.
- The checker's `--selftest`: 15 checks, 0 failed.
- Main is taken in twice, after #356 (December 2019) and after #357 (sharper photos for December 2026 and September 2020).  The stub checks were run again on each merged script.
- A Playwright spec runs in CI at 1375, 390 and 320 pixels wide, with made-up pictures and no photo: `site/tests/farm-e2e/canopy.spec.ts`.  One test reads the canvas: every changed pixel inside the made-up picture's block is one of the key's colors seen through the layer's translucency once, and nothing changes outside the tracts.  One holds the picture's request back until the key has been read as loading, then lets it through; Kody asked for that in place of a fixed wait, which made the test depend on timing.
