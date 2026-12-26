# Plainer Words On The Farm Map

Date: 2026-12-25
Issue: PS-157

Jet read every sentence a visitor can see on version 52 and listed fifteen that were unclear or claimed too much.  No figure changes.

## Changed

- The checked share of likely dead dots now says two AI readers looking at the photos agreed, not that photo checks confirmed.
- A live crown can be a neighbor's, so some of the pines counted as alive may have died.  The page had called that number the most that can have survived.
- The Tract 2 dam's effect is said to come from the model, and the road culverts are no longer taken to be open.
- Live pines are called estimated trees, and dead pine dots are said not to be an estimate.
- The dead pine estimate, the per-acre assumption, the canopy height check, the Tract 3 count and the January 2015 note are worded more plainly or more carefully.
- The read-me of the downloads says what the p95 column is.
- The ~10 ft position figure now says what it rests on.  Published positions came from ground points on the state's photos, and the 2017 laser survey, matched separately, agrees to within ~4 ft.  90% of the December blocks that could be matched sit within 2.25 m of the laser canopy.  No marker was measured on the ground.
- January 2022 no longer says a few patches may be from another day.  That line was there because 163 drone photos had no known day.  All 163 are now matched, by the camera's own position, to photos from January 15, 2022.

## Left As It Was

- "More dead pine dots than before means better marking, not more deaths" is the owner's own wording.
- The likely and possible labels already say they rest on the software's own estimate.

## Verification

`python3 -B farm/pack.py --selftest`:  45 checks, 0 failed.  `python3 -B farm/tools/exports.py --selftest`:  77 checks, 0 failed.  `site/tests/farm-e2e/summary.spec.ts` holds ten of the new sentences in place and fails if an old claim comes back.
