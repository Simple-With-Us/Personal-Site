# The December live pine range says what it covers

Date: 2026-12-25
Issues: PS-157 (farm map)
Lane: `claude-ps-157-farm-pine-range`, branch `claude/ps-157-farm-pine-range`.

## What changed

The December 2026 number of live pines stays ~45,100.  Its range changes from 43,400–47,000 to roughly 41,000–50,000, and each tract’s live and per-acre ranges widen with it.  The page says these are pines seen from above.  One paragraph under How Reliable Are the Counts? says what the range covers, and the estimates table says it in a new column.  The April 2021 and September 2020 notes now say their ranges cover only which squares were picked.  `pack.py` now checks that every range holds its estimate, that the stand and per-acre ranges follow from it, and that the whole farm has all of them.

## Why

The old range covered only which sample squares were picked.  The new one also allows for how much photo readers differ.

## For the method note

- Old range, kept as a sampling-only figure:  43,400–47,000.
- With the sampling weights put in, the total is ~44,900, 0.4% lower.  A second count on the original December photos gives ~40,700 in Tracts 2 to 4, against ~40,900.
- The allowance for readers rests on only a few pairs who read the same squares, so its own size is loosely known.
- Not explained by the count:  Tract 3 had ~29,600 pines in 2019 and ~19,700 now, and ~8000 of the difference is not standing dead.  Those pines may have died and fallen, or may be hidden under others.  The 2018 counts are lower than December’s live plus dead pines, by ~28% in Tract 2 and ~14% in Tract 4, with no planting since.  Some pines may have been hidden on the 2018 photos.  Photos can’t settle either one.
- What would settle it:  a person reading fresh squares, then plots counted on the ground.

## What the range leaves out

Mistakes all the readers share, and pines hidden under taller trees.  No trees were checked on the ground.  The standing dead range (3800–4900) and the ranges for other dates have not changed, and cover only which squares were picked.

## The January 2022 photo has its days

The map said its flight day was unknown.  Photos from five folders were matched to it at 28 spots.  It is a mix of drone photos from January 15, which was cloudy, and January 16, which was sunny.  The page now says so where it describes that photo.  The date's name stays January 2022.  A few patches could come from other photos whose day is unknown.

## Verification

`site/tests/farm-e2e/field-use.spec.ts` holds the same live pine range for every tract on the page, in the tract card and in the saved table, finds the old total range nowhere, and reads the headline at 320, 390 and 1500 pixels and in print.  `pack.py --selftest` and `exports.py --selftest` pass.  The README of the downloaded tables grew with the new wording, so its length limit went from 2650 to 2900 characters.
