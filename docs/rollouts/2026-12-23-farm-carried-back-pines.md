# Carried-back pines and a better Tract 3 count on the farm map

The Tree Farm Analysis map shows, as light blue rings, pines that were not seen on an older photo but are known from another one.

| Date | Tract | Rings | Count |
|---|---|---|---|
| September 2020 | 3 | carried back | 5130 |
| November 2018 | 3 | carried back | 23,468 |
| January 2018 | 3 | carried back | 23,468 |
| January 2015 | 2 | carried back | 6716 |
| January 2015 | 4 | carried back | 12,338 |
| January 2022 | 2 | live crown | 5586 |
| Early 2024 | 4 | live crown | 7064 |

- The rings are one new layer in the Trees group, with its own switch and slider.  They are listed apart from the pines seen and never added to that count.
- They are on at first and show from the zoom where they stop covering each other and the photo.  Farther out the key says to zoom in.
- Each date's file is fetched only when that date is picked.

Three late review findings from the last change are fixed too.

- Tree layers with the same translucency are drawn on one sheet, so dots that overlap no longer show through each other.
- A slider value someone picks is kept even when it equals the starting value at that moment.
- A tap somewhere else between two taps on a slider no longer counts as a double tap.

## Live Pines

Tract 3 was counted better, so its likely live pines and the total for all six tracts changed.  It is not growth or new trees.

| | live pines | per acre of pine stand |
|---|---|---|
| Tract 3 | ~19,700 (18,400–21,200) | ~325 (305–350) |
| All six tracts | ~45,100 (43,400–47,000) | ~195 (190–205) |

- Over all the land it is ~125 (120–130) per acre.
- 74 random squares in Tract 3 were counted on single February 2026 photos, and the pines that died since were taken off.  Tracts 2 and 4 were checked the same way, 30 squares each, and held.
- The page no longer says there are fewer trees than dots everywhere.  That is so in Tracts 2 and 4, but in Tract 3 the dots miss ~1 pine in 6.
- The dots, the dead pines and the other tracts did not change.

## Labels and Contour Color

- Labels no longer end in "there", because a pop-up is already about the spot that was picked: live crown, edge of a live crown, no live crown, dead pine.
- The contour lines can be drawn in five colors or any other one.  The heights change with them, and the edge turns light around a dark color.  The choice is kept in the browser, like the sliders, and the first color is the one the lines had before.
- The two choices at the top left are labeled photo and overlay.  Screen readers still say photo date and overlay date.

## Checks

Run on December 23, 2026 in Chrome against a local build, with pictures in Safari's engine.  The test scripts need the photos, so they are not in this repository.

- `ring.py`: counts against the files, both drop-downs on every date, an overlay date different from the photo date, Photo Only, sliders, pop-ups and wording at two window sizes.  With the map at its first view, every date draws the same picture as before.  536 checks, 0 failed
- Dragging the map with 9652 rings in view: 17 ms per frame, the same as without rings
- `uitest.py`: 370 checks, 0 failed
- `t17.py`: every older date at three window sizes, 0 failed
- `surv.py` and `kody.py`: 0 failed
- `three.py`: every kind of pop-up on every date, every contour color, and the date box on every date, at two window sizes.  With the first color, zoomed pictures of every date are the same as before.  3253 checks, 0 failed
- Zoomed in with the rings switched off, all 48 pictures compared are the same as the live map

The map is hosted on its own, so merging this does not update it.
