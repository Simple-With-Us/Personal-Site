# Ground Changes Since 2017 on the farm map

Date: 2026-12-25
Issues: PS-157, with the findings from PS-159
Lane: `claude-ps-157-farm-ground-changes`, branch `claude/ps-157-farm-ground-changes`.

## What changed

- The Layers panel has one more layer under Elevation & Old Maps, Ground Changes Since 2017, off at first.  It draws dashed yellow outlines of five places where the ground changed.  A place too small to see is drawn as a small diamond, because round marks are trees.
- A tap, a click or the Enter key at the middle of the map opens the small card: what changed, the tract, how much higher or lower, the size, and between which dates.  The card says it was read from photos and laser data and not measured on the ground.  It gives no position.
- The layer's note says it covers open ground only, that changes under ~1.5 ft are left out because they could be survey error, and that photos show the places too.
- The switch, the fade slider, Share links, Photo Only, print and the key work as they do for the other layers.
- The data is `farm/data/ground-changes.json`.  `pack.py` checks it and packs it whole.
- The Summary now says what the dead pine range for Tracts 2 to 4 leaves out: differences between readers would make it wider, and a tract's figure is rougher than the total.  No figure changed.
- The February 2026 readings are now credited to one AI reader working by eye.  The page had said software made them.  Only January 2022 was read by software.  `farm/data/README.md` says what `group` means in the `read` column.
- Three findings from the review of pull request 377 are fixed.  The range check in `pack.py` names a missing or zero figure instead of stopping with an error, and two loading tests wait for the request itself instead of 15 seconds.

## Verification

`site/tests/farm-e2e/ground-changes.spec.ts` reads the drawn pixels on each of the five outlines, taps each one and reads its card, and covers the shared link, Photo Only, print, the keyboard and the 320 px width.  `summary.spec.ts` covers the two wording changes.  `python3 -B farm/pack.py --selftest` covers the data check.  Whole farm suite:  desktop 208 passed, phone-390 250, phone-320 212, none failed.  These counts include the iPhone fixes.  Lint and types were clean.

## Not done

- Nothing was measured on the ground.
- A sixth place, in Tract 6, is left out and the layer's note says so.  It lies under trees.  One surface shows it ~2 ft lower, and two others don't.
- A tree drawn to size under the pointer still opens the tree's card.  Zoomed out, a tap inside an outline opens the place's card, not a dot's.
