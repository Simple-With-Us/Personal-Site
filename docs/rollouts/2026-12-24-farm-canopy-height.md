# Canopy height ranges on the farm map

The Tree Farm Analysis map can now show tree heights in ranges, in feet, over any photo.  This was asked for on December 24, 2026 (PS-152).

- One new layer under Areas, `canopy height`, off at first, with the same switch and slider as the other layers.
- Each date with heights is its own entry in the overlay list, with no photo of its own, so the heights can sit over every photo.  Two dates are in the data: Winter 2017, measured by laser, and April 2021, read from photos.  More are added in `farm/data/canopy.json`.
- Eight ranges: under 3 ft, 3 to 8, 8 to 15, 15 to 30, 30 to 45, 45 to 60, 60 to 75 and over 75 ft.  Ground with no tested height is striped.
- A tap gives the range at that spot and the most common range within 37 ft.  The Summary, Layers and Tracts tabs give the acres in each range and the median height where trees stand over 15 ft.  A link can open the page on a height date: `#canopy=<date>`.
- Not shown: a growth or change figure between dates, and any height as single feet.  Nothing was checked on the ground, and each date's note says whether its heights are from laser or from photos.

The map is hosted on its own, so merging this does not update it.  The pictures are `heights/<date>.png` beside the photos, and they are not in this repository.  Until a picture is in place, picking its date shows a message that it could not be loaded.

`farm/tools/canopy_heights.py check PICTURE --date ID` checks a picture before it is published: its size, its grays, and that its acres by range match the figures in `farm/data/canopy.json`.

## Checks

Run on December 24, 2026.

- 64 checks of the page script against a stub page in Node, 0 failed, with a made-up picture: the key, the three tabs, the spot card and its close, both dates, the layer switch, Photo Only, a picture of the wrong size or color, and a link that opens on a height date.
- The checker's `--selftest`: 13 checks, 0 failed.
- A Playwright spec runs in CI at 1375, 390 and 320 pixels wide, with made-up pictures and no photo: `site/tests/farm-e2e/canopy.spec.ts`.
