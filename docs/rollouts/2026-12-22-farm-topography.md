# Topography and translucency on the farm map

The Tree Farm Analysis map can now show the shape of the ground, and every overlay has a translucency slider.

- Hillshade and contour lines, both off at first.  Contours are every 2 ft with a heavier labeled line every 10 ft.  Zoomed out, only the 10 ft lines show.
- They come from a public U.S. Geological Survey lidar survey flown January to March 2017.  See [the map's README](../../farm/README.md) for the method.
- A layers button on the map opens the topography switches and the sliders.  The Layers tab has the same ones.
- A slider shows only while its overlay is on.  0% is solid and 100% is invisible.  Settings stay in the browser, and one button resets them.
- With nothing changed, the map draws the same pixels as before.  See Checks.

The map is hosted on its own, so merging this does not update it.  The elevation files are not in this repository.

## Checks

Run on December 23, 2026 in Chrome, against a local build of this page and the live map before this change.  The test scripts need the photos, so they are not in this repository.

- `topotest.py http://localhost:8828/ https://farm.jays.services/` draws all 23 dates on both pages at two zoom levels, and six of the dates at four, then compares every pixel of the canvas.
  - 1375 x 820 (desktop): 58 of 58 pictures identical, 146 checks, 0 failed
  - 390 x 844 (phone): 58 of 58 pictures identical, 147 checks, 0 failed
- `kodytest.py http://localhost:8828/` checks 13 window sizes from 320 x 568 to 1920 x 1080, with the side panel at its normal and wide sizes and in full screen.  Every slider and the reset button can be reached, messages stay readable and clear of the open panel and the note under the date box, on phones too, and a drag is stored once.
  - 146 checks, 0 failed
