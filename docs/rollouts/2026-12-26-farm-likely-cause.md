# The Likely Cause of the Dead Pines Is Back

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

- The first version of the farm map, and the report with it, named what likely killed the pines that died since February 2026:  drought stress and engraver (Ips) beetles.  A later version left it out and said only that photos cannot show a cause.
- The owner says the first version was right, and wants it known.

## What Changed

- The December 2026 Summary has a heading, "Likely Cause Since February 2026", with one plain sentence in view.  One closed line below it gives the reasons, the signs to look for on a trunk, and a link to the Texas A&M Forest Service's page on both kinds of bark beetle.
- The details line of the cluster list names the likely cause.
- Help says that photos alone cannot prove the cause, and where the likely one is.

No figure changes.  The cause is called likely everywhere, because no trunk was checked for this map.

## How It Works

- `causeOf` in `farm/farm.js` writes it.  Its three numbers come from the same figures as the rest of the page:  the likely dead pines, those that read as green in February 2026, and the largest cluster.
- It shows only with the December 2026 overlay, like the other figures of that date.

## Sources

- Reasons:  the owner, the first report, and the February and December 2026 photos.
- Signs on the trunk, and how the two beetles differ:  [Texas A&M Forest Service](https://tfsweb.tamu.edu/forest-land/forest-health/southern-pine-beetle-pine-engraver-ips-bark-beetle/), read on this date.

## Verification

- New test in `site/tests/farm-e2e/summary.spec.ts`.
- The whole farm suite in Chromium, from `site/`:  `npx playwright test --config playwright.farm.config.ts`.  All 1155 tests passed at three sizes (334, 496 and 325).
- Seven of its files again with a wider font (the file list is in `.github/workflows/site-ci.yml`).  All 301 passed.
- Not run in Safari.
