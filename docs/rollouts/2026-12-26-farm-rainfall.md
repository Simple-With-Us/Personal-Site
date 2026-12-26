# Rainfall Behind the Likely Cause

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

- The farm map names drought stress, then engraver beetles, as the likely cause of the pines that died since February 2026.  It gave the pattern of the dead pines as a reason, and nothing about the drought itself.

## What Changed

- Under "Why, and What to Look For", one more paragraph:  from January through November 2026 the area had ~10.6 inches less rain than normal, and only 13 of the past 132 years were drier over those months.  It names drought.gov as the source, with a link.
- The doubled divider under that section is gone.

No figure of the farm changes.  The cause is still called likely, because no trunk was checked for this map.

## Source

- drought.gov, the local figures, read on this date:  14th driest January through November in 132 years, 10.64 inches from normal.  They are updated each month, so later readings will differ from the text here.

## Verification

- `site/tests/farm-e2e/summary.spec.ts` checks the paragraph and its link.
- The whole farm suite in Chromium, from `site/`:  `npx playwright test --config playwright.farm.config.ts`.  All passed:  334 at desktop size, 496 on a 390 px phone and 325 on a 320 px phone.
- Seven of its files again with a wider font (the file list is in `.github/workflows/site-ci.yml`).  All 301 passed.
- Not run in Safari.
