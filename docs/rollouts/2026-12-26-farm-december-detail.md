# Sharper December Photo Close In, and a Larger Farm on Very Narrow Phones

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

- The owner has a new map of the December 2026 drone photos in which each pixel covers 1.6 inches.  Until now the closest December photo on the page covered 3 inches a pixel.
- A reviewer looked at the page in an iPhone simulator.  On screens under 320 px wide, such as a small phone at large text, the whole farm took only about half of the free map.
- At 200% text a tap on the handle of the phone sheet did nothing, and a screen reader's list left the handle out.

## What Changed

- December has a third, sharper set of photo pieces for the closest zoom.  A piece is there only where the new map is sharper than the photo under it and shows the same trees in the same places.  Elsewhere the page keeps the photo it had, so there is no gap and no dot leaves its tree.  The note under the photo's date says so.
- On maps under 320 px wide the whole farm takes the largest place that keeps every tract's number clear.  Wider maps are fitted as before.
- At large text the handle keeps a full-size place to tap at the foot of the screen, a tap or Enter lifts the sheet, and a second one puts it back.

No figure changes.  The new map isn't used for any count.

## How It Works

- `sharper_photos.dec.lv` in `farm/data/map.json` has a third level:  pieces of 32 meters, asked for from 16 pixels a meter on, and the list of pieces that don't exist.  The page's code for levels was there already.  The pieces are kept outside this repository, like all photos.
- `fit` in `farm/farm.js` tries more places for the farm when the map is under 320 px wide, and measures each against the numbers, the date box and the buttons.
- `sheetLifted` in `farm/farm.js` compares the scroll with the handle's own height.  Before, a keyboard's focus could scroll the handle into view, and the page took the sheet for lifted.

## Verification

- New tests:  `site/tests/farm-e2e/december-detail.spec.ts`, and additions to `phone-sheet.spec.ts`.
- The whole farm suite in Chromium, from `site/`:  `npx playwright test --config playwright.farm.config.ts`.  1152 tests passed, none failed, at the desktop, 390 px and 320 px screen sizes.
- Seven of its files again with a wider font (`FONTCONFIG_FILE` set to `tests/farm-e2e/wide-font.conf`, the file list is in `.github/workflows/site-ci.yml`).  301 tests passed, none failed.
- Photo pieces from every part of the farm were looked at beside the photo they lie on.  The worst smears seen are in the older photo.
- Not run in Safari.  That is looked at in an iPhone simulator after the release.
