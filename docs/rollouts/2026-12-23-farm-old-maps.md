# Old topographic maps and the last Tract 3 rows on the farm map

The Tree Farm Analysis map can now show two old topographic maps, and Tract 3's older dates include the short rows along its edges.

## Old Topographic Maps

- 1983 Topographic Map: aerial photos from 1975, contour lines every 10 ft.
- 1958 Topographic Map: aerial photos from 1954, contour lines every 20 ft.
- Both are off at first, and each has its own translucency slider.  They are scans from the U.S. Geological Survey, credited on the page.
- The old maps are too coarse to show small changes in the ground, and the page says so.

## Tract 3

- September 2020 pine dots go from 23,461 to 23,804, on 55.2 acres.
- January 2022 pine dots go from 28,449 to 28,793, on 55.2 acres.
- Early 2024 pine dots go from 22,136 to 22,274, on 55.9 acres.
- Pines followed from January 2022: 28,793.  Live crown there: 15,462.  Edge of a live crown: 5671.  No live crown there: 6310.  Dead pine there: 1350.
- The added dots were looked over once, not tested, and the page says so.
- December 2026 totals do not change.

## Checks

Run on December 23, 2026 in Chrome against a local build.  The test scripts need the photos, so they are not in this repository.

- `oldtest.py`: both old maps, their sliders, key, credit and failed downloads.  68 checks, 0 failed
- `survtest.py`: 1375 x 820 and 390 x 844: 66 checks each, 0 failed
- `test17.py`: every date and panel.  1440, 390 and 844 px wide: 0 failed
- `kodytest.py`: the layers panel and messages at 13 window sizes.  146 checks, 0 failed
- `estlook.py`, `dottest.py` and `topotest.py`: 0 failed

The map is hosted on its own, so merging this does not update it.  The scans are not in this repository.
