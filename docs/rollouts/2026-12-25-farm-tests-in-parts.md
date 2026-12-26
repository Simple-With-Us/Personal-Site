# The Farm Map's Browser Tests Run in Parts

Date: 2026-12-25
Issues: PS-157 (farm map)

## What Changed

- The `farm-e2e` job in `site-ci.yml` stopped at its 15 minute limit with 1190 of 1257 tests done.  Four runners now share the tests with Playwright's `--shard`.  The limit stays at 15 minutes, and one failing part does not stop the others.
- A fifth part, `wide-font`, runs the seven layout files again in DejaVu Sans.  `site/tests/farm-e2e/wide-font.conf` turns every font into it, and the part stops at once if that does not work.
- Each part keeps its own report, `farm-playwright-report-1` to `-4` and `-wide-font`.
- The checks are now called `farm-e2e (1)` to `farm-e2e (4)` and `farm-e2e (wide-font)`.  No other workflow, script or test names the old one.

## Verification

- Playwright's own lists show that the four parts hold every test once.
- To run the layout files in the wide font on Linux, from `site/` with the package `fonts-dejavu-core` installed:

```bash
FONTCONFIG_FILE="$PWD/tests/farm-e2e/wide-font.conf" npx playwright test --config playwright.farm.config.ts clusters.spec iphone-fixes.spec large-text.spec phone-sheet.spec pine-acres.spec sidebar.spec wide-words.spec
```
