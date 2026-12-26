# Live Pines per Acre Counts Pine Acres, and Says So

Date: 2026-12-25
Issues: PS-157 (farm map)

## Why

The owner read the 91.0 acres beside Tract 3's live pines as the acres its pines per acre came from.  They were not, but the page did not say so where those acres stood.  The owner also counts per acre over the ground that holds pines, and in Tract 5 that includes the hardwoods mixed in with the pines that grew back.  The page counted only Tract 5's nearly pure pine squares.

## What Changed

- The first table of the Tracts tab says "whole tract acres", on every date.  A tract's card says "whole tract" where it said "size".
- "Pine stand" is now "pine acres" everywhere:  the Tracts tab, a tract's card, Live Pines per Acre in Summary, December 2019 and the downloads.
- Beside the per-acre table and in Summary, the page says what pine acres leave out, and why Tract 5's include hardwoods.  Tract 5's card says it too.
- Tract 5's pine acres are now the ground that was pine in January 2009, before it was cut.
- At 200% text on an upright phone the first table gives each tract two lines.  Its headings used to break in the middle of a word.  A tract's card keeps its figures whole there too, where 195 dead pines used to read as 19 over 5.
- February 2026's table has seven columns and needed a sideways scroll on a desktop.  It fits now.
- The saved estimates say that Tract 3's standing dead figure may be too low, as the page does.

| | Before | Now |
|---|---|---|
| Tract 5, pine acres | 15.9 | 44.2 |
| Tract 5, live dots on them | 3407 of 4952 | 4613 of 4952 |
| Tract 5, live pines per pine acre | ~170 (135–210) | ~80 (65–105) |
| All tracts, pine acres | 211.6 | 239.9 |
| All tracts, live dots on them | 47,155 | 48,361 |
| All tracts, live pines on them | ~41,700 (37,900–46,200) | ~42,800 (38,900–47,400) |
| All tracts, live pines per pine acre | ~195 (180–220) | ~180 (160–200) |

No count of live or dead pines changes, and no estimate for a tract or the farm.  Tracts 1, 2, 3, 4 and 6 keep their pine acres.  The purple squares on the map stay as they are, because they show ground that is mostly pine today.

## How Tract 5's Figures Are Made

`farm/data/older/p2009.png` marks 44.2 acres of Tract 5 as pine in January 2009.  On the July 2012 photo that ground is still covered with trees.  By August and September 2014 most of it reads as mixed trees or open ground, so the cut came between those photos.  4613 of the tract's 4952 live dots are on it.  The estimate of ~3900 live pines times that share, over 44.2 acres, gives ~80 per acre.

`pack.py` rebuilds the acres and the dots from that map and the tree list at every build.  It stops if `map.json` says anything else, or if the farm's row does not follow from its tracts.  `pine_from` in `map.json` names the map, and a tract with `pine_from` needs its own sentence on the page.

## For Anyone Who Reads the Downloads With a Script

Some columns have new names.

| Old | New |
|---|---|
| `acres` in `marks-by-tract.csv` | `whole_tract_acres` |
| `acres_of_pine_stand` | `pine_acres` |
| `live_pine_dots_in_pine_stands` | `live_pine_dots_on_pine_acres` |
| `share_of_live_pine_dots_in_pine_stands` | `share_of_live_pine_dots_on_pine_acres` |
| `live_pines_per_pine_stand_acre`, with `_low` and `_high` | `live_pines_per_pine_acre`, with `_low` and `_high` |

`estimates-by-tract.csv` has one more column, `standing_dead_pines_note`.  The README of the downloads grew by two sentences on pine acres and one on that note, so its length limit went from 2900 to 3100 characters.

## Verification

- With the old figures the build stopped and named both of Tract 5's.  With only those two changed, it stopped at the farm's row and at Tract 5's old per-acre figure.
- `site/tests/farm-e2e/pine-acres.spec.ts` holds the figures and words of the tables, the cards, Summary, December 2019 and the downloads, and looks for the old words on every date.  It checks that both tables fit from 1375 pixels down to 187, with no sideways scrolling and no heading cut.  It fails on the page as it was.
- `pack.py --selftest` has nine more checks and `exports.py --selftest` three.
- Nothing was checked on the ground.
