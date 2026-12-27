# Location and Tabs on the Phone Map

Date: 2026-12-26

Issue: PS-157

On the folded phone sheet, a location message used to take up space between the title and the tabs.  A permission denial put the top of the tabs at 601 px on a 320 × 568 screen and 857 px on a 390 × 844 screen.

The folded sheet now shows a short status in the Farm Details handle, leaving all five tabs in place.  Opening the sheet shows the full status, including the estimated radius of a fix or instructions to retry after a denial.  My Location keeps the full message as its accessible description in both positions.

## Verification

The Chromium location tests use simulated fixes and permission changes.  The new regression checks that every tab fits inside the viewport and that a touch at its center reaches it while the map stays in place.  It also checks the expanded sheet, Full Screen, and landscape.

A second test doubles the text size, checks that the denial hint fits inside the handle, drags the handle open, and folds the sheet using Enter.  Both phone regressions run at 320 × 568 and 390 × 844.  With location denied, the tabs stay at 516–561 px and 792–839 px respectively, the same positions as before tapping My Location.

The full `location.spec.ts` and the selected `phone-sheet.spec.ts` gesture and enlarged-text cases passed across the desktop and two phone projects (91 passed, two phone-only cases skipped on desktop).  Playwright ran locally against the updated page and script with previously packed farm assets.

With the suite’s DejaVu Sans font configuration, both new regressions and the existing doubled-text checks also passed (10 passed, the same two desktop exclusions).  Both runs used `playwright.farm.config.ts` with three Chromium workers.  Safari and physical devices were untested.
