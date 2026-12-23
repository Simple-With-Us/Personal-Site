# Likely live pines, pine survival and earlier dates on the farm map

## Live Pines

Some big crowns have more than one live pine dot, so the number of dots is higher than the number of trees.  The map now leads with likely trees and names dots as dots.

- live pines: ~41,700 (39,700 to 44,100)
- live pine dots on the map: 51,106
- No dot was moved, joined or removed.  The lower number does not mean trees died.
- Live pines per acre of pine stand: ~180 (175 to 190).  It was 223 when dots were counted.
- Dead pines keep their dots and groups.  With missed ones added and wrong dots taken out, Tracts 2 to 4 likely hold ~4300 (3800 to 4900).
- The numbers come from readers who counted 310 random squares without seeing the dots.  Readers differ by up to ~25%, trees hidden under others are not counted, and nothing was checked on the ground.

## Survival and Earlier Dates

The Tree Farm Analysis map can now follow pines from an older photo to December 2026, and it goes back through the 1970s.

- A layer marks pines mapped in January 2018 (Tracts 2 and 4) and January 2022 (Tract 3) by what stands there now: a live crown, the edge of one, no live crown, or a dead pine.  It is off at first and has its own translucency slider.
- A live crown can be a neighbor's, so the count of live crowns is the most that can have survived.  No live crown can mean the tree died and fell, is in shade, or was overtopped.  Tract 4, and likely the same-age pines in Tract 2, were thinned twice, and both thinnings look finished before January 2018.
- Two satellite dates are new: Winters 1973 to 1976 and Winters 1978 to 1983, with areas of trees and open ground.  The 1968 areas are now split into pine, hardwood and mixed.
- January 2022 pine dots now cover Tract 4 inside an outline.
- Tract 3's dots are redone on three dates, because the first outline cut off planted rows.  September 2020 goes from 17,660 to 23,461, January 2022 from 21,176 to 28,449 and Early 2024 from 18,775 to 22,136.  Older trees that weren't cut in 2016 aren't counted.
- 109 January 2022 dots, 29 January 2018 dots and 2 September 2020 dots sat on bare ground and were taken off.

The satellite pictures are from NASA and USGS Landsat.  They are not in this repository, the same as the photos.

## Checks

Run on December 23, 2026 in Chrome against a local build.  The test scripts need the photos, so they are not in this repository.

- `estlook.py`: every new figure, no old figure left as a number of trees, and no side scroll at 1375, 390 and 320 px.  141 checks, 0 failed
- `survtest.py`: counts, colors, labels and wording of the survival layer.  1375 x 820 and 390 x 844: 66 checks each, 0 failed
- `test17.py`: every date and panel.  1440, 390 and 844 px wide: 0 failed
- `kodytest.py`: the layers panel and messages at 13 window sizes.  146 checks, 0 failed
- `dottest.py`, `topotest.py` and `notetest26.py`: 0 failed

The map is hosted on its own, so merging this does not update it.
