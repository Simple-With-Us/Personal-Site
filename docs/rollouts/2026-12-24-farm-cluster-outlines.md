# Pine Cluster Outlines and Canopy Acres

The cluster layer now draws every corner of each rounded outline.  Keeping only every fourth point put 12 possible dead pine marks outside the displayed line across 11 of the 165 clusters.  The full outlines show 285 inclusions, matching the original counts.  A dot can fall inside more than one outline.  No tree, cluster number, estimate or count changed.

The existing Canopy Height table counts the ground in one-meter cells.  Tract 5 measures 57.5 acres there and 57.6 acres on the Tracts tab.  This update checks the source values without changing the table.

## Browser Tests

The layout and sharing tests retry their assertions as the viewport settles and the browser selects a link.  Allow up to 30 seconds for the canvas to catch up with the new size, tile loading to settle or the browser to select a link.  Check the whole label area after Fit Farm, the position when the height note arrives and the printed scale bar and north indicator in the bitmap.

## Checks

- `python3 farm/pack.py --selftest` runs 24 synthetic checks.  The build rejects a damaged outline even if its counts still match.  It rejects missing and invalid cluster memberships, duplicate IDs, missing rows, incorrect member counts and an incorrect number of possible dots inside a ring.  A cluster must lie in the stated tract.  The tract number must be a quoted string to match the browser’s filter.  Compute its area using the unrounded outline and the original 4,046.856 square meters per acre, then round the result to two decimals.  Rounding the corner coordinates first can change the last digit.
- `python3 farm/tools/cluster_outlines.py --selftest` runs those checks and nine more for the file helper.
- One test outline measures 0.83 acres before its coordinates are rounded and 0.82 acres afterward.  The build accepts only 0.83.  The file helper rewrites outlines alone.  Check tract assignments and correct the stored tract or acreage separately.
- The Playwright build runs both selftests before assembling its page.  Changes to these checks run locally and in the browser job in CI.
- `python3 farm/tools/cluster_outlines.py check` compares the stored outlines with their marked trees.  The shape is a convex hull with a four-meter margin, rounded to two decimal places.  A stored vertex has to equal the calculated value.
- The packer compares canopy acres with the tract area.  The observed difference is at most 0.1 acre.  A quarter-acre tolerance catches a swapped pair of neighboring tracts whose areas differ by 0.4 acre.

- A separate check compares the sum of eight rounded height ranges with the measured ground.  The largest observed difference was 0.2 acre.  The half-acre allowance covers 0.4 acre of bin rounding plus the effect of rounding the tract area and covered fraction.

## Verification and Recovery

Check the IDs, counts, tree positions and cluster outlines against the preceding edition.  Open the map at both phone and desktop sizes and compare the selected outline and card.  Retain the prior edition for rollback.
