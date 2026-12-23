# Flight date and short topography labels on the farm map

The Tree Farm Analysis map now gives the day its elevation was flown, February 25, 2017.

- The key, the Layers tab and the Help tab give the date in full.  The short labels give it as 2/25/17.
- Each topography layer has a short label with its detail and date: 3 ft and 2/25/17, 10 ft lines and 1975–77, 20 ft lines and 1954.  The full names of the two old maps stay under their labels.
- The 3 ft is the spacing of the heights.  The contour lines are labeled every 2 ft.
- On short windows, the layers panel keeps its height while a message shows.

## Checks

Run on December 23, 2026 in Chrome against a local build.  The test scripts need the photos, so they are not in this repository.

- `datetest.py`: labels, dates and the panel's height.  60 checks, 0 failed
- `oldtest.py`: the old maps.  68 checks, 0 failed
- `kodytest.py`: the layers panel and messages at 13 window sizes.  146 checks, 0 failed
- `topotest.py` and `test17.py`: 0 failed

The map is hosted on its own, so merging this does not update it.
