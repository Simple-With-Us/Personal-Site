# Farm Map: Ring Wording From the Ring Files

## What Changed

Nothing looks different on today's map.  This fixes three review findings on pull request 360 that could have shown up with the next photo date.

- The notes on the April 2021 rings had their dates written into the page code.  They now come from `farm/data/carried/p2021.json` and the date's own name.
- The words "not part of the totals above" now appear only where the page shows totals.  Other dates say "pine count".
- A date with totals but no rings used to stop the Layers tab with an error.  It now fills in as usual, without a ring note.

## Checks

`site/tests/farm-e2e/rings.spec.ts` covers all three on a laptop and two phone sizes.

## Going Back

Revert this change and switch the server back to the release before it.  Nothing else depends on it.
