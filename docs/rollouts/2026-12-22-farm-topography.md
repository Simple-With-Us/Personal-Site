# Topography and translucency on the farm map

The Tree Farm Analysis map can now show the shape of the ground, and every overlay has a translucency slider.

- Hillshade and contour lines, both off at first.  Contours are every 2 ft with a heavier labeled line every 10 ft.  Zoomed out, only the 10 ft lines show.
- They come from a public U.S. Geological Survey lidar survey flown January to March 2017.  See [the map's README](../../farm/README.md) for the method.
- A layers button on the map opens the topography switches and the sliders.  The Layers tab has the same ones.
- A slider shows only while its overlay is on.  0% is solid and 100% is invisible.  Settings stay in the browser, and one button resets them.
- With nothing changed, the map draws the same pixels as before on every date.

The map is hosted on its own, so merging this does not update it.  The elevation files are not in this repository.
