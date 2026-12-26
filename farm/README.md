# Tree Farm Analysis

This is the source of the interactive map page.  It is plain HTML and JavaScript with no packages.

This repository is public.  It holds the page code and the map data the page already shows.  Photos, working files, names of people or places, and server details are not here and must not be added.

| File | What it is |
|---|---|
| `index.html` | The page and its styles |
| `farm.js` | The map, layers, panels and tools |
| `data/` | The map data.  See [its notes](data/README.md) |
| `pack.py` | Turns `data/` into the one file the page loads |
| `prepare_photos.py` | Makes small overviews and separate original photo tiles outside this repository |
| `tools/` | The command-line tools. See [their notes](tools/README.md) |

## Data

The page looks for `farm-data.js` beside `index.html`.  That file sets `window.FARM_DATA`.  Without it the page says there is no map data yet and loads nothing else.

Run `python3 pack.py OUT_FOLDER` to make it from `data/`, then copy `index.html` and `farm.js` into the same folder.  The photos are kept outside this repository, so a page built this way has no photos behind the map.

Older photos come from `photos/`, older areas from `areas/`, single trees from `dots/` and pine rings from `carried/`, each fetched only when picked.  Pines followed to later dates are in `survival.json` and `survival-2019.json`, fetched when that layer is turned on.

A photo that covers only part of the map has `b`, its box in meters, and `lv`, its sets of pieces from coarse to sharp, in `data/map.json`.  Its pieces are WebP pictures that are clear where there is no photo, and the page draws slanted lines there.  The sharpest pieces are asked for only close in, and the ones out of view are let go.

Three dates have sharper photos at close zoom — December 2026, January 2022 and September 2020.  In `data/map.json`, each `sharper_photos` entry gives its levels (`lv`) and folder (`dir`) in `photos/`.  December (`dec`) and September (`p2020`) supply their own bounds (`b`).  Here `b` is the left and top edge, then the width and height, in meters.  January (`jan`) omits `b` and uses the full 2,016 by 1,880 meter frame.  December has three levels.  The sharpest, 32 meter pieces at 4 cm a pixel, exists only where that map is sharp and shows the same trees in the same places as the level under it, so `lv` lists many pieces that don't exist.  December and September tiles fade over 20 feet at their edges.  January detail fades within the last three meters inside the tract outlines.  The base photo stays visible outside the sharper layer or while its tiles load.  Remove an entry from `sharper_photos` to use only the base photo for that date.

`.gitignore` in this folder keeps out everything else.

### On-Demand Base Photos

To prepare December 2026, February 2026 and January 2022, run `python3 prepare_photos.py PHOTOS.json NEW_FOLDER` with Pillow and WebP support.  Use the existing three-date input with inline JPEG tiles and a fresh output directory outside this repository.  The tool checks the tile grid and writes a 1,600-pixel-wide overview per date.  It preserves each original JPEG and names the files by content so identical pieces can be reused.

Run `python3 pack.py OUT_FOLDER NEW_FOLDER/photos.json` and include `NEW_FOLDER/photos/base/` at `photos/base/` beside the other photos in the same edition.  Keep all private inputs and built assets outside the repository.  Verify that every referenced image is present before switching editions.  The original inline photo format and the photo-free build both still work.

At whole-farm scale, the viewer opens the selected overview.  When the overview would look soft, the map fetches visible pieces even at the initial scale.  It starts up to six detail requests at a time, dropping to two after a timeout.  Changing dates clears the previous scene.  A failed request leaves the selected date in place with a **Retry Photo** button.  To exercise the preparer without real aerials, run `python3 -IB tests/farm_prepare_photos.py` from the repository root.

### January 2022 Detail

The January overview and the original 40 cm base tiles stay in place.  The additional WebP layer uses the same map grid, with 168 m tiles and six display pixels per meter.  Its source is an aligned export with 16.9 cm pixels.  It includes photos taken on January 15 and 16, 2022, matched at 28 spots.  The original camera resolution differs between them.  At Fit Farm the extra layer makes no request.  Away from Fit Farm, the viewer asks for visible detail at 2.4 device pixels per meter and above.  A transparent edge inside the tract outlines reveals the original layer underneath.

Keep the detail tiles outside this repository.  In a prepared edition, reconcile all 144 grid cells against the 75 WebP files and 69 omitted cells in `sharper_photos.jan.lv`.  Verify that a missing tile leaves the original photo visible and that Retry Photo restores the sharper image.

## Topography

The hillshade and contour lines come from `topo/hillshade.jpg` and `topo/contours.json`, kept with the photos outside this repository and fetched only when turned on.

- Source: the U.S. Geological Survey 3D Elevation Program's 1 meter bare-ground elevation, made from laser data.  Sampled returns across all six tracts carry GPS times consistent with February 25, 2017.  The page takes the date from `FLOWN` in `farm.js`.  It is in the public domain.
- The [regional survey report](../docs/rollouts/2026-12-25-farm-survey-sources.md) gives about 4 inches at 95% confidence on open ground and a 95th percentile of about 6 inches in vegetation.  These regional results do not specify the error at a particular spot.
- Position: the elevation was moved 4.1 m west and 5.1 m north onto the page's frame.  This is the same steady move the public photos need.  Nothing was bent to fit.
- Hillshade: 1 m cells, slopes drawn 3 times as steep, lit from six sides with the most light from the northwest.
- Contours: heights are smoothed over ~2 m first, and closed bumps under 80 square meters are left out.  Heights are feet above sea level (NAVD88).

Two old U.S. Geological Survey paper maps are `topo/map-1983.jpg` and `topo/map-1958.jpg`, also kept outside this repository and fetched only when turned on.

- 1983 map: scale 1:24,000, aerial photos from 1975, field checked in 1977, contour lines every 10 ft.
- 1958 map: scale 1:62,500, aerial photos from 1954, contour lines every 20 ft.
- Position: the scans use the position the Survey gave them, then the same steady move as the elevation.  Against the 2017 survey, roads and ponds on the 1983 map sit within ~25 ft.  Roads on the 1958 map sit within ~50 ft, and its creeks can be ~150 ft off.
- Neither map can show a small change in the ground, so there is no map of changes.

## Water

Three layers, all off at first, come from one file, `topo/water.json`, kept with the photos outside this repository and fetched only when one is turned on.

- Water flow: lines where water would gather and run, with arrows pointing downhill.  They are modeled from the same 2017 laser ground as the hillshade, over a wider area than the tracts so that water from uphill land counts.  Nobody watched the water.
- How it is modeled: each spot drains to its lowest neighbor.  Where a road or dam blocks the way, the model takes the easiest way through.  Pipes under roads do not show in laser data, so the five culverts found on photos were opened by hand first.  Lines that moved when small height errors were added are dashed as less sure.  Only lines that drain 2 acres or more are shown, because smaller ones moved too often.
- Culverts: drawn as white bars with the water flow layer, on overlay dates from when the road above them was built.  Their size and condition were not checked.
- Low spots: places the model finds that water could stand.  A pipe nobody has marked would let one drain.
- Ponds: the first photo that clearly shows each one.  A pond may be older than that.
- Over the years: only the ponds and one draw follow the overlay date.  The 2017 survey is the oldest detailed one found, so the other lines are the 2017 ground on every date.  The one draw is the old course under the largest Tract 2 pond's dam, traced from the 1968 and 1984 photos.
- Tested against the federal stream map: 87% of its stream length inside the tracts is within 10 m of a modeled line, against 27% for random points.  Not checked on the ground, and not a basis for grading or drainage work.

## Canopy Height

One layer, `canopy height`, draws tree heights in eight ranges, in feet, over any photo.  It is off at first.

- Each date with heights is its own entry in the overlay list, with no photo of its own, so the layer can sit over every photo.  The list has them newest first, and turning the layer on picks the newest.
- Picture: `heights/<date>.png` beside the photos, outside this repository and fetched only when its date is picked.  It is 2016 by 1880 pixels, one per meter of the page's frame, and every pixel is a gray whose value is 25 times its range number: 0 for no tested height, 1 to 8 for the ranges.  The page refuses a picture of any other shape and says so.
- Figures: `data/canopy.json` holds the range edges, the colors and, for each date, the acres in each range for each tract, and each tract's acres as the height data counts them, which can be a tenth of an acre off its size on the Tracts tab.  See [the data notes](data/README.md).
- On the page: the key lists the ranges with their acres, and ground with no tested height is striped.  A tap gives the range at that spot and the most common range within 37 ft.  The Summary, Layers and Tracts tabs give the acres by range and the median height where trees stand over 15 ft, in whole feet.
- Not shown: a growth or change figure between dates, and any height as single feet.  The heights come from laser or from photos, and nothing was checked on the ground.  Each date's note says which, word for word.
- Before a picture is published, `python3 tools/canopy_heights.py check PICTURE --date ID` confirms its shape and that its acres by range, and its ground with no tested height, match `data/canopy.json`.  A tract that the date lists in `unfigured` is passed where the picture has heights in it, and named where it has none.  It needs Pillow and numpy.

## Layers

Every layer is one entry in the `OV` table in `farm.js`: its group, name, detail, color sample, switch, starting translucency and note.  The Layers tab, the panel on the map, the sliders and the Photo Only button are all built from that table, so a new layer is one new entry.

Each layer that is on has a translucency slider under its row, from solid to see-through.  Only settings that differ from the defaults are kept, in the browser's own storage, and nothing is sent anywhere.  Settings saved by the earlier version carry over.

## Deploying

This folder is outside `site/` and `start/`, so neither Vercel project serves it.  The page is hosted on its own and updated by hand after a farm pull request merges.  Copy each height picture to `heights/` at the same time, and check it first as above.
