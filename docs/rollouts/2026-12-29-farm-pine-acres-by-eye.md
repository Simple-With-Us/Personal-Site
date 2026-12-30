# Pine Acres for Tracts 2, 3 and 4 Are Drawn by Eye

Date: 2026-12-29
Issues: PS-157 (farm map)

## Why

The owner counts live pines per acre only over ground that is only or mostly pine, and that ground has a clear shape on the photo.  The page used 20 m squares instead.  Squares at the edge of the pines took in open ground and hardwoods, and squares in thin or dark places were left out.  Tract 6 is hardwood and pasture, so it has no pine acres.

## What Changed

| | Before | Now |
|---|---|---|
| Tract 2, pine acres | 55.5 | 50.4 |
| Tract 2, live dots on them | 10,264 of 11,078 | 9597 of 11,078 |
| Tract 2, live pines per pine acre | ~135 (115–155) | ~135 (115–160) |
| Tract 3, pine acres | 56.5 | 52.7 |
| Tract 3, live dots on them | 15,459 of 16,599 | 14,784 of 16,599 |
| Tract 3, live pines per pine acre | ~325 (300–360) | ~335 (305–370) |
| Tract 4, pine acres | 81.0 | 72.7 |
| Tract 4, live dots on them | 17,832 of 18,057 | 17,229 of 18,057 |
| Tract 4, live pines per pine acre | ~160 (140–185) | ~175 (150–200) |
| Tract 6, pine acres | 0.2 | 0.0 |
| All tracts, pine acres | 239.9 | 222.6 |
| All tracts, live dots on them | 48,361 of 50,994 | 46,395 of 50,994 |
| All tracts, live pines on them | ~42,800 (38,900–47,400) | ~41,000 (37,300–45,500) |
| All tracts, live pines per pine acre | ~180 (160–200) | ~185 (170–205) |

No count of live or dead pines changes, and no estimate for a tract or the farm.  No dot, height or line on the map changes.  Tracts 1 and 5 keep their pine acres.  Tract 1's acres and dots are carried over as they were.  Tract 6's 63 live dots and its estimate stay, because no pine acres does not mean no pines.  The page says where the acres come from, that they were drawn on December 29, and that the health report has the older ones.  The date at the foot of Help is December 29, 2026.

## How the Acres Are Made

The pine blocks were drawn by eye over the December 2026 photo.  Paths, roads, ponds, well pads, buildings, open ground and hardwoods are out.  Dark places inside a block are pines in shade, and they stay in.  The drawing was then cut into 1 m squares.  Each square, and each tree dot in it, belongs to the tract that the square's center is in.  Only the dots of a tract's own list count, so 27 dots of Tract 2's list on Tract 3's pine ground are left out of both tracts and of the farm's row.

The estimate of live pines, times the share of the tract's own live dots that are on its pine acres, over those acres, gives the live pines per pine acre.  The acres are kept to three decimals in `farm/data/map.json` and each figure is rounded once.  With 50.4 acres in place of 50.424, Tract 2 would read ~140.

A second reader checked the drawing against the single drone photos at 17 places, and every square meter of it against the tract lines.  A third reader checked it again on the photo.  Both asked for changes, and both passed the final drawing.  The drawing is not in this repository.

The owner set the rule for this ground on December 29:  only or mostly pine, in its real shape, and none in Tract 6.  The second reader then checked every row of the table above, the words on the page and both downloads against the estimates the page already had, before anything was published.

## Verification

- `pack.py --selftest` and `exports.py --selftest` pass.  The build works out every per-acre figure again and stops if one does not follow.
- `site/tests/farm-e2e/pine-acres.spec.ts` holds the new figures and words of the tables, the cards, Summary and the downloads, and looks for the old figures.
- The note in the downloads grew, so its length limit went from 3100 to 3400 characters.
- Nothing was checked on the ground.

## Lock File

The same change brings `site/package-lock.json` back in step with `site/package.json`.  The dependency update of December 28 raised the `nf3` override to 0.4.5 and left 0.4.4 in the lock file, so `npm ci` stopped in every job that installs.  Only the `nf3` entry moves, and one flag on another entry that npm sets itself.
