# Culverts on the farm map's water layer

The Tree Farm Analysis map now marks the five culverts found under the well road, and its water model runs with them open.

- The water flow layer draws each culvert as a white bar across the road, with a line in the key.  A tap opens a card.  They show only on overlay dates from after the road was built.
- Pipes do not show in laser data, so the model had to be told about them.  One is in Tract 4, three are in Tract 3 and one is by the Tract 2 pad.  All five show on photos.
- With them open, the model has 5 low spots, down from 8.  None of the 5 is held back by the road.  The flow lines, acres and ponds stay the same.
- Lines now stop at the tract lines.  A few ran up to ~42 ft past them before.
- The Layers tab gives when the pads and road were cleared: spring 2006 and early 2007, read from satellite pictures.

The map is hosted on its own, so merging this does not update it.  It needs the new `topo/water.json`, which is kept beside the photos and is not in this repository.  With the older file the layer still works and shows no culverts.

## Checks

Run on December 24, 2026 against a local build of this page with the live map's photos.  The test script needs the photos, so it is not in this repository.

- 39 checks in Chrome and the same 39 in WebKit, 0 failed, no page errors.  They cover the culverts on four dates, their card and key, and everything checked for the first water layers.
- Four of those compare every pixel of the map with the live page, on four dates with the water layers off.  All four are identical.
