# One layer list with sliders on the farm map

The Tree Farm Analysis map has one list of layers in place of separate switches and sliders.

- The list has four groups: Trees, Areas, Topo, and Lines and Labels.  Each layer has a switch, a color sample, a name and a short detail.  Its slider shows under it while it is on.
- Notes are behind a small info button.
- Double-tapping a slider, or tapping its value, puts it back.  One button resets them all.
- Photo Only hides every layer, and a second tap brings the same ones back.
- On phones the list is a sheet below the map, or beside it when the phone is sideways.  While a slider over the map moves, the rest of the list hides.
- Hillshade now darkens and brightens the photo instead of covering it with gray.
- When two layers that cover the ground are on together, the upper one starts lighter so both can be seen.
- Each December tree layer, the tract lines and the tract labels have their own slider.  Settings saved before carry over.
- The contour row says 2 ft or 10 ft, whichever is drawn at that zoom.

No counts, positions or data changed.  With nothing switched, every date draws the same picture as before.

## Checks

Run on December 23, 2026 in Chrome against a local build, with pictures in Safari's engine.  The test scripts need the photos, so they are not in this repository.

- `uitest.py`: touch, sliders, Photo Only, sizes, keyboard, every layer alone and every pair that covers the ground.  370 checks, 0 failed
- `topo.py`: 62 of 62 pictures the same as the live map at each of two window sizes
- `t17.py`: every older date at three window sizes.  1129 checks, 0 failed
- `surv.py`: 132 checks, 0 failed
- `kody.py`: the panel and messages at 13 window sizes.  146 checks, 0 failed

The map is hosted on its own, so merging this does not update it.
