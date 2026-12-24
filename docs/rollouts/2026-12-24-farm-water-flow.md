# Water flow on the farm map

The Tree Farm Analysis map can now show how water would drain, where it could stand, and when each pond first shows on a photo.

- Three new layers under Water, all off at first: water flow, low spots, and ponds by first photo.  Each has the same switch and slider as the other layers, and a tap opens a card.
- The flow lines and low spots are modeled from the 2017 laser ground.  Nobody watched the water.  Stretches the model is less sure of are dashed.  See [the map's README](../../farm/README.md) for the method and limits.
- Only the ponds and one draw follow the overlay date.  The other lines are the 2017 ground on every date, because no older laser survey was found.
- The Layers tab has a short section on what changed over the years.
- With the three layers off, the map draws the same pixels as before.  See Checks.

The map is hosted on its own, so merging this does not update it.  The layers need `topo/water.json`, which is kept beside the photos and is not in this repository.  Until that file is in place, turning a water layer on shows a message that it could not load, and the switch goes back off.

## Checks

Run on December 24, 2026 against a local build of this page with the live map's photos.  The test script needs the photos, so it is not in this repository.

- 32 checks in Chrome and the same 32 in WebKit, 0 failed, no page errors: the ponds and the old draw on 15 dates, the three cards, Photo Only on and back, a missing file, and the panel's tabs at five window sizes from 320 x 568 to 1920 x 1080.
- Four of those compare every pixel of the map with the live page, on four dates with the water layers off.  All four are identical.
