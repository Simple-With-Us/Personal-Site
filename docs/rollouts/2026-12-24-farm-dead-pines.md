# December 2026 dead pines, marked again

The Tree Farm Analysis map has its December 2026 dead pines marked again on the sharper December photo.  More dots mean better marking, not more deaths.  The likely totals are unchanged: ~45,100 live pines (43,400–47,000), and ~4300 dead in Tracts 2 to 4 (3800–4900).

## Dots

- 4494 likely and 1328 possible.  3844 of them were dead pine dots before and keep their ids, 1978 are added, and 414 old ones are out.
- Where a likely mark sits on an older live, hardwood, bare or "may not be a pine" dot, the older dot is hidden, so no tree shows twice.  Live pine dots go from 51,106 to 50,994.  A possible mark hides nothing.
- Possible dots are fainter and off at first.
- In Tracts 2 to 4, 82% (74–89) of the likely marks are right, and they find 80% (71–87) of the dead pines, from 72 random squares read without seeing the dots.  A possible one is right about a third of the time.  Tract 5 has too few checks to say.
- February 2026 lines stay only on dots kept from the old set.  Nothing is said about when a tree on an added dot died.

## Clusters

- A cluster is 5 or more likely dead pines, each within ~30 ft of others in it.  The link was ~33 ft before.  With more dots that joined hundreds of trees into one outline.
- There are 165, and the largest has 73 likely dead pines on ~1.0 acres.
- 109 keep their number, 56 are new, and 71 old numbers are gone, 11 of them joined into another cluster.  Old numbers are not used again.

## Survival

The December 2026 answers for all three starts are matched to the new dots.  Only a likely mark counts as a dead pine.  The move from "no live crown" to "dead pine" is better marking.

## January 2022 Labels

The tree files had "green" and "not green" the wrong way round for January 2022, and `farm/pack.py` swapped them back, so the page was right.  Both are fixed together.  With only that change made, the packed data is the same, byte for byte.

## From the Last Review

- A large, sharp screen no longer fetches the sharper December photo before someone zooms in.
- Sharper pieces wait until their first photo is ready.

## Tree Heights

April 2021 now has Tract 1 too: 99% covered, with a median of 56 ft where trees stand over 15 ft.  Tracts 5 and 6 did not pass their test on that date and stay blank.  The picture on the server has to be the new one.

## Checks

Run on December 24, 2026 against a local build with the map's photos.  The test scripts need the photos, so they are not in this repository.

- New dots, clusters, pop-ups and survival in Chrome at three window sizes: 255 checks, 0 failed
- Both sharper dates in Chrome at three window sizes: 67 checks, 0 failed
- Every date in Safari's engine at three window sizes: 345 checks, 0 failed
- Packed survival counts match the source files exactly for all four groups

The map is hosted on its own, so merging this does not update it.
