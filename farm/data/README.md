# Map Data

This is the data the Tree Farm Analysis map page shows.  It holds nothing the page does not show.  The photos are not here.

Everything was read from photos.  Nothing was checked on the ground.  Dot counts are what the map holds.  In Tracts 2 and 4 some big crowns have more than one dot, so there are fewer trees than dots.  In Tract 3 the dots miss ~1 pine in 6, so there are more trees than dots.  `est` in `map.json` is the likely number of live pines, with its range.  The limits for each part are in `map.json`, in the same words as the page.

| File | What it is |
|---|---|
| `map.json` | Dates, figures, limits, photo credits and the acres marked on each older photo |
| `tracts.json` | Outlines of Tracts 1 to 6 |
| `clusters.json` | Groups of dead pines, one per line, with outline and counts.  `live_within_50ft` counts dots |
| `trees/tract-1.csv` to `tract-6.csv` | Tree dots inside each tract |
| `trees/outside.csv` | Tree dots just outside the tract lines |
| `trees/lost-since-2022.csv` | Possible pines seen in January 2022 and not in December 2026 |
| `feb-blur-green.json` | Ids of possible dead pines with no February 2026 reading that were probably green then, judged by color on the blurred map.  It is not a reading from a sharp photo, and it does not say what kind of tree it is |
| `pine-squares.csv` | 20 m squares that are mostly pine, with live pine dots in each |
| `hardwood.png` | Hardwood areas in December 2026 |
| `older/<date>.png` | Areas marked on each of the 22 older dates.  The two that start with `s` are satellite pictures |
| `dots/<date>.json` | Single trees marked on 15 dates.  `jan` is January 2022 |
| `carried/<date>.json` | Pines not seen on that photo but known from another one, on 6 dates.  The page draws them as rings |
| `survival.json` | Pines followed from an older photo to December 2026 |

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

Pines are there only for the dates and tracts that passed a test.  A lower count on a later date does not mean trees died.  Growing crowns hide smaller trees, and rows were thinned out of Tract 4 and likely Tract 2.

Hardwoods are only the clearest ones.  Where `seen` is false in `map.json`, the marks are trees seen on a Winter photo and carried to this date, so they can sit ~25 feet off.

## Rings

Each file in `carried/` has `kind` and `pine`.  `pine` is pines by tract, as x, y, x, y and so on, in tenths of a meter.  They are never part of a count of pines seen.

| Kind | Meaning |
|---|---|
| `back` | Seen on a later photo, so it was already standing.  Tract 3 is carried back from January 2022, Tracts 2 and 4 from January 2018 |
| `live` | Seen in January 2018, and a live crown covers the spot on this photo.  It can be a neighbor's crown |

Carried-back rings cover only trees that lived to be seen later, so they are not a count of what stood then.  In January and November 2018 only the planted rows show in Tract 3, not single seedlings, so a ring can sit a few feet off.

## Survival

`survival.json` has one entry per tract, each with four lists of x, y, x, y and so on, in tenths of a meter, at the December 2026 position.  The lists are, in order: live crown there, edge of a live crown, no live crown there, dead pine there.  Tract 3 is followed from January 2022, Tracts 2 and 4 from January 2018.

A live crown can be a neighbor's, so the first list is the most that can have survived.  It does not show that the same tree lived.

## Using It

`python3 ../pack.py OUT_FOLDER` turns this folder into the one file the page loads.
