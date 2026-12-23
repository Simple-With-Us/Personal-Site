# Map Data

This is the data the Tree Farm Analysis map page shows.  It holds nothing the page does not show.  The photos are not here.

Everything was read from photos.  Nothing was checked on the ground.  Counts are what the map holds, not a full count of the farm.  The limits for each part are in `map.json`, in the same words as the page.

| File | What it is |
|---|---|
| `map.json` | Dates, figures, limits, photo credits and the acres marked on each older photo |
| `tracts.json` | Outlines of Tracts 1 to 6 |
| `clusters.json` | Groups of dead pines, one per line, with outline and counts |
| `trees/tract-1.csv` to `tract-6.csv` | Tree dots inside each tract |
| `trees/outside.csv` | Tree dots just outside the tract lines |
| `trees/lost-since-2022.csv` | Possible pines seen in January 2022 and not in December 2026 |
| `feb-blur-green.json` | Ids of possible dead pines with no February 2026 reading that were probably green then, judged by color on the blurred map.  It is not a reading from a sharp photo, and it does not say what kind of tree it is |
| `pine-squares.csv` | 20 m squares that are mostly pine, with live pines in each |
| `hardwood.png` | Hardwood areas in December 2026 |
| `older/<date>.png` | Areas marked on each of the 20 older photos |
| `dots/<date>.json` | Single trees marked on 15 dates.  `jan` is January 2022 |

## Positions

`x` is meters east and `y` is meters south of the top left corner of the photos.  `frame.latlon` in `map.json` turns them into latitude and longitude.

In `pine-squares.csv` `x` and `y` count squares, not meters.

## Tree Columns

| Column | Meaning |
|---|---|
| `id` | Drawing order.  The ids run from 0 with none missing |
| `radius` | Crown radius on the photo, meters |
| `kind` | What the dot was read as in December 2026.  A pine marked `dead` is likely or possible, see `read` |
| `cluster` | Number of the dead pine cluster it is in |
| `jan2022`, `feb2026` | How a dead pine's spot read in those photos |
| `read` | How a dead pine was sorted.  `likely`, `likely, green in feb` and `group` show as likely dead pines.  `not settled` or empty shows as possible.  `moved to hardwood` marks crowns first read as dead pines and now shown as hardwood |

## Pictures

Each pixel is 1 m.  In `hardwood.png` a pixel is 10 x (tract x 4 + class), with tract counted from 0 and classes 1 likely hardwood, 2 possible hardwood, 3 can't tell.

In `older/` a pixel is 5 x (tract x 8 + class), with classes 1 pine, 2 hardwood, 3 mixed trees, 4 trees, 5 cleared or open, 6 water, 7 can't tell.  Class 1 means young planted pine on the dates where `map.json` says so.

## Single Trees

Each file in `dots/` has three parts.  `single_trees` in `map.json` has the counts per tract, the acres counted and the test results.

| Part | Meaning |
|---|---|
| `outlines` | Edges of the ground where pines were counted, in meters |
| `pine` | Pines by tract, as x, y, x, y and so on, in tenths of a meter |
| `hardwood` | Hardwoods as x, y, tract and so on, with x and y in tenths of a meter |

Pines are there only for the dates and tracts that passed a test.  A lower count on a later date does not mean trees died, because growing crowns hide smaller trees.

Hardwoods are only the clearest ones.  Where `seen` is false in `map.json`, the marks are trees seen on a Winter photo and carried to this date, so they can sit ~25 feet off.

## Using It

`python3 ../pack.py OUT_FOLDER` turns this folder into the one file the page loads.
