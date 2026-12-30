# Map Data

This folder holds the map data and the original footprints used to check canopy acreage.  Photos are stored separately.

## County Parcel Lines

`tracts.json` holds the registered parcel outlines and label anchors for the map and report.  The local photo grid measures metres east and south.  The original export wrote county corners directly into that grid, even though the GPS conversion already corrects the photo position.  For that export only, subtract 3.0 m from x and 4.5 m from y, once.  For a new source, use the inverse of the map’s GPS conversion on each geographic coordinate instead.  Never apply both corrections.

Check all six outlines through the forward GPS conversion against the original county geometry before replacing this file.  The current maximum difference is under 0.10 m after rounding.  That measures agreement between files.  Only a survey can establish the boundary on the ground.

Historical tree labels, ground-cover figures and download tables retain their original assignments.  A marker close to a line can therefore carry a different tract label.  Keep the original reading sheets for manual review.

## Data Files

Everything was read from photos.  Nothing was checked on the ground.  Dot counts are what the map holds.  In Tracts 2 and 4 some big crowns have more than one dot, so there are fewer trees than dots.  In Tract 3 the dots miss ~1 pine in 6, so there are more trees than dots.  `est` in `map.json` is the likely number of live pines seen from above, with its range, as best, low, high.  For December 2026 that rough range covers which sample squares were checked and differences between photo readers, and leaves out mistakes all the readers share and pines hidden under taller trees.  The standing dead range and other dates’ ranges allow only for which squares happened to be picked.  `pack.py` refuses a range that does not hold its estimate, or a per-acre range that does not follow from it.  The limits for each part are in `map.json`, in the same words as the page.

| File | What it is |
|---|---|
| `map.json` | Dates, figures, limits, photo credits and the acres marked on each older photo |
| `tracts.json` | County parcel lines in the photo grid for Tracts 1 to 6 |
| `canopy-footprints.json` | Original analysis outlines for checking the published canopy height tables |
| `clusters.json` | Groups of 5 or more likely dead pines, largest first, one per line, with outline and counts.  Dots within 9 m are linked, and a linked dot needs 4 others within 9 m to link further, and the outline has a 4 m margin.  `live_within_50ft` counts live dots inside the outline and up to 15 m (about 50 ft) beyond it.  The outline is the whole one at two decimals, closed, and it holds exactly `possible_inside` possible dead pines.  `pack.py` checks this at build time, verifies that all members are in the named tract and recomputes acres before rounding the vertices.  `tools/cluster_outlines.py` writes and checks the outlines |
| `trees/tract-1.csv` to `tract-6.csv` | Tree dots inside each tract |
| `trees/outside.csv` | Tree dots just outside the tract lines |
| `trees/lost-since-2022.csv` | Possible pines seen in January 2022 and not in December 2026 |
| `feb-blur-green.json` | Ids of possible dead pines with no February 2026 reading that were probably green then, judged by color on the blurred map.  It is not a reading from a sharp photo, and it does not say what kind of tree it is |
| `ground-changes.json` | Five places where the ground changed since the 2017 laser survey:  tract, the card's words and a closed outline in meters.  Open ground only, from December 2026 photos, not measured on the ground.  `pack.py` checks it |
| `pine-squares.csv` | 20 m squares that are mostly pine, with live pine dots in each.  The map shades them by live dots per acre |
| `hardwood.png` | Hardwood areas in December 2026 |
| `older/<date>.png` | Areas marked on each of the 22 older dates.  The two that start with `s` are satellite pictures |
| `dots/<date>.json` | Single trees marked on 16 dates.  `jan` is January 2022, and `p2019` is December 2019, Tract 3 only |
| `carried/<date>.json` | Pines not seen on that photo but known from other ones, on 7 dates.  The page draws them as rings |
| `survival.json` | Pines followed from an older photo to December 2026 |
| `canopy.json` | The ranges of canopy height in feet, and one entry per date with tested heights. The pictures are not here |
| `tree-heights.json` | Canopy height around each tree dot in December 2026:  one byte per dot, in `id` order, in base64.  Feet divided by 5, and 0 where there is no reading.  It is the 95th percentile of the 1 m cells within the crown (1.5 to 3 m from its center), where at least half of them have a height.  From photos above the 2017 laser ground, not a measured tree.  Its date must be the newest one in `canopy.json` |
| `wider-photos.json` | How far each public photo reaches past the map's edge, in meters west, east, north and south, and which one a date borrows where it has none.  The pictures are on the server, in `photos/wide/` |
| `survival-2019.json` | Tract 3 pines followed from December 2019 to three later dates |

## Pine Acres

Live pines per acre are pines over the acres that hold pines, not over the whole tract.  In `figures` of `map.json`, `ac` is the whole tract, `pine_ac` its pine acres, and `live_stand` the live dots on them.  `est_acre` is `est` times the share of the live dots on pine acres, over `pine_ac`, to the nearest five.  `pine_ac` has three decimals where it was measured that finely, so that nothing is rounded twice, and the page and the downloads show one.

| Tracts | Where the pine acres come from |
|---|---|
| 1 | The squares of `pine-squares.csv` inside the tract, with likely hardwood left out.  Its acres and dots are carried over from before December 29, 2026 |
| 2, 3 and 4 | The blocks that are only or mostly pine, drawn by eye over the December 2026 photo on December 29, 2026.  Paths, roads, ponds, well pads, buildings, open ground and hardwoods are out |
| 5 | The ground marked as pine in January 2009, class 1 in `older/p2009.png`.  `pine_from` in `map.json` names that map |
| 6 | None.  It is pasture and hardwoods with scattered pines, which keep their dots and their estimate |

Tract 5 is the exception because it was cut at some time between the photos of July 2012 and August 2014, and pine grew back mixed with hardwoods.  Squares that are mostly pine hold only 15.9 of its acres, and the regrown ground is 44.2.  4613 of its 4952 live dots are on it.

`pack.py` rebuilds Tract 5's two figures from that map and the tree list at every build, and stops if either differs.  It also stops if the farm's row does not follow from its tracts.  It does not rebuild the other five tracts, and the drawing itself is not in this repository.

For Tracts 2, 3 and 4 the drawing was cut into 1 m squares.  Each square, and each tree dot in it, belongs to the tract that the square's center is in.  `live_stand` counts only the dots of the tract's own list, so 27 dots of Tract 2's list that fall on Tract 3's pine ground are in neither figure, and not in the farm's row, which is the sum of the tracts.  With them the farm's rounded density stays the same.  Nothing was checked on the ground.  The purple squares on the map are not pine acres.  They are a coarser reading of the ground that is mostly pine today, so they cover less of Tract 5 and a little more of Tracts 2, 3, 4 and 6.

## Positions

`x` is meters east and `y` is meters south of the top left corner of the photos.  `frame.latlon` in `map.json` turns them into latitude and longitude.

In `pine-squares.csv` `x` and `y` count squares, not meters.

## Tree Columns

| Column | Meaning |
|---|---|
| `id` | Drawing order.  The ids run from 0 with none missing |
| `radius` | Crown radius on the photo, meters |
| `kind` | What the dot was read as in December 2026.  `dead red` and `dead bare` are dead pines kept from the older set, and `dead` ones were added on the new photo.  See `mark` |
| `cluster` | Number of the dead pine cluster it is in |
| `jan2022`, `feb2026` | How a dead pine's spot read in those photos.  Empty for the added ones |
| `mark` | `likely` or `possible`, for dead pines inside the tracts.  Of the likely ones in Tracts 2 to 4, 82% (74–89) are right, and they find 80% (71–87) of the dead pines.  Possible ones are right about a third of the time |
| `read` | An earlier reading of a kept dead pine.  It does not set `mark`.  `likely`: green in two or more Winters, by eye.  `likely, green in feb`: also green in February 2026.  `group`: called likely together with others, because one AI reader saw it green on the February 2026 photos.  It was not looked at again on the other dates.  `not settled`: read by eye without an answer.  `moved to hardwood` marks crowns first read as dead pines and now shown as hardwood |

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

December 2019 has pines in Tract 3 only and no hardwoods.  `est` is the likely number of live pines with its range.  It is higher than the dots because 3% of the planted ground has no photo.

September 2020 has its pines from the drone photos of September 5 and 6.  `tot` is the likely number of live pines by tract with its range: Tract 3, and Tract 4, which has no dots.  The areas on that date were read on the September 30 photo.  Neither they nor the hardwood marks were read again.

April 2021 has totals only, for Tracts 2, 3 and 4, in `tot`.  It has no file in `dots/`, because its single marks did not pass their test.

## Rings

Each file in `carried/` has `kind` and `pine`.  `pine` is pines by tract, as x, y, x, y and so on, in tenths of a meter.  They are never part of a count of pines seen.

| Kind | Meaning |
|---|---|
| `back` | Seen on a later photo, so it was already standing.  Tract 3 is carried back from January 2022, Tracts 2 and 4 from January 2018 |
| `both` | Seen before and after this photo, and not looked for on it.  In April 2021 Tract 3 is from December 2019 and January 2022, and Tracts 2 and 4 from January 2018 and January 2022.  In Tracts 2 and 4 the later sighting is a live crown at that spot, which can be a neighbor's |
| `live` | Seen in January 2018, and a live crown covers the spot on this photo.  It can be a neighbor's crown |

A `both` file also has `seen`, which the page words its notes from.  Each entry has the `tracts`, the photo `before` and the photo `after`, and `crown` is true where only a live crown was seen after.  `pack.py` stops if a tract with rings is not named there once.

Carried-back rings cover only trees that lived to be seen later, so they are not a count of what stood then.  In January 2009, 332 pines whose spot was clearly bare ground are left out.  In January and November 2018 only the planted rows show in Tract 3, not single seedlings, so a ring can sit a few feet off.

## Survival

`survival.json` has one entry per tract, each with four lists of x, y, x, y and so on, in tenths of a meter, at the December 2026 position.  The lists are, in order: live crown, edge of a live crown, no live crown, dead pine.  Tract 3 is followed from January 2022, Tracts 2 and 4 from January 2018.

A live crown can be a neighbor's, so some of the pines in the first list may have died.  It does not show that the same tree lived.

`survival-2019.json` follows the Tract 3 pines seen on December 21, 2019.  `at` holds their places as x, y, x, y and so on, in tenths of a meter, and `move` the step from there to the December 2026 position.  `jan` (January 2022), `p2024` (early 2024) and `dec` (December 2026) hold one digit for each pine: 0 live crown, 1 edge of a live crown, 2 no live crown, 3 dead pine.  Dead pines were looked for only in December 2026.  The December 2019 count is not to be set against later counts as a loss.

## Canopy Height

`canopy.json` holds the ranges of canopy height, in feet, and one entry for each date that has heights that passed their test.  A date that fails its test is left out, not filled in from another date.  Nothing is checked on the ground.

| Part | Meaning |
|---|---|
| `edges` | The 7 numbers that split the 8 ranges: under the first, between each pair, and over the last.  The page makes every label from them, so a change is made here only |
| `colors` | The color of each palette number, 0 to 8 |
| `id` | The date's name.  It is its own overlay date and never a photo date of `order` in `map.json`, so the heights draw over any photo |
| `when` | When the heights were measured, as the page shows it |
| `date` | The year and month the heights are of, as `YYYY-MM`, or the year alone when the month is not known.  The packer refuses a list that is not newest first by it, because the page shows the dates in the order of this file |
| `how` | `photos` for heights read from drone photos, `laser` for heights measured by laser |
| `about` | One sentence on what the heights were made from.  The page shows it word for word |
| `note` | Optional.  What the Layers and Tracts tabs say in place of their list of tracts with no tested height, for a date that needs its own words |
| `tracts` | The tracts with tested heights, keyed `1` to `6`.  Each holds `acres` (the ground of the tract in the height data, a square meter at a time, so within about a tenth of an acre of the tract's acres in `map.json`, with a build tolerance of a quarter acre), `covered` (the share of the tract with a tested height), `median`, `p95` (the height the tallest 5% reach), `ranges` (the acres in each of the 8 ranges), `over15` where a median of the trees over 15 ft means something, and an optional `note` |
| `unfigured` | Optional. Tracts where the picture has heights but this page gives no figures for that date, as Tract 2 in September 2020.  A tap there still shows a height, the Tracts tab says so, and the checker passes such a tract |

`over15` is left out where the tall trees are too few to read one by one, as in Tract 3 in April 2021.  There the page shows the acres by range instead, with the tract's note.  The page shows `p95` and `over15` in whole feet.  So the acres under the Canopy Height table can differ by a tenth of an acre from the tract's size on the Tracts tab.  Tract 5 reads 57.5 acres in the canopy table and 57.6 on the Tracts tab.

The picture for each date is `heights/<id>.png` on the server, beside the photo tiles and `topo/`.  It is never in this repository.  It is 2016 x 1880 pixels, one per meter of the photo frame, already in true position on that frame.  It is an 8-bit PNG, gray or palette, and the value of range number `n` is 25 x `n`, from 0 to 200, so the page can read the number back.  Palette 0 is no height for that date, which is not the same as open ground.  `farm/tools/canopy_heights.py` checks a picture.

A lower range or an empty cell on a later date is never described as a tree dying.  No growth or change figure is given between dates.

## Using It

`python3 ../pack.py OUT_FOLDER` turns this folder into the one file the page loads.
