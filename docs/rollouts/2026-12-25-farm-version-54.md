# Farm Map Version 54

Date: 2026-12-25
Issues: PS-157, PS-159 (turning the map)

Version 54 joins pieces that have their own notes: [plain words](2026-12-25-farm-plain-words.md), [turning the map](2026-12-25-farm-map-rotation.md), [the panel's width](2026-12-25-farm-panel-width.md), [the phone sheet and map buttons](2026-12-25-farm-phone-sheet-and-map-buttons.md) and [each tract's counts by date](2026-12-25-farm-tract-counts-by-date.md).  This note holds the small fixes that belong to none of them.

## Small Fixes

- The key names "ground changes since 2017" only when the page has ground changes to show.
- A shared link can't turn on a ground or old map layer that has nothing to show.  The page treats it like a layer it does not know: it says "This view is unavailable" and shows the whole farm.  Layers that depend on the date are not checked, because a link lists every layer that is on, also those its date has nothing for.
- Going Back while the compass is still turning the map shows the area in the address, with north exactly up.  It already did, because fitting the farm ends a turn.  The step is now also written out where a view is restored, and it has a test.

## Wording From the Review

Wise reviewed pull request 379.  These are its points.  No count, estimate or range changes.

- A tree's card says "An AI reader looked at this tree on photos from five dates", where it said "We read this tree by eye".
- The April 2021 note says its 48 squares were "16 in each of Tracts 2 to 4".  It said "16 in each tract", and the farm has six.
- Where a range covers only the choice of squares, the page, its data and the downloads now say it allows "only for which squares happened to be picked".
- The Well Pad Bank changed "Between April 2021 and December 2026".  It said "After April 2021", the only change without an end date.  The later side was measured on the surfaces made from the December 2026 photos, compared with the ground of the 2017 laser survey.
- Under Dead Pines in Tracts 2 to 4, Summary says that figures are rounded and may not add up exactly.  The three tracts add to 100 less than the total.
- There and on Tract 3's own card the page says "Tract 3's figure may be too low.  A new count is under way."  It is not on the dots, and there is no new number yet.

## Safari's 200% Text on an iPhone

At 200% text Safari lays the page out at half the phone's size.  An iPhone 16 Pro Max is then 220 x 395 upright and about 478 x 220 on its side.  The faults were seen on live version 53 in Safari on a simulator.  The fixes were made and tested in Chromium at those sizes, so Safari itself still has to confirm them.

- **A card on an upright phone.**  Copy Position and Open in Google Maps stay in view at the foot of the card, and the text scrolls between them and the top row.  On phones under 220 px wide there is no room for that, so they come at the end of the text.
- **A card on its side.**  All four buttons share the top row, the text scrolls below them, and the card covers about two fifths of the map.  In version 53 it had almost no room for text, and a finger could not scroll to the buttons.
- **The date box.**  "Same Date" wraps inside its box, and the box grows when a phone enlarges its text.  On its side the box is one row.
- **The foot of the map.**  The scale, the Key and the round button fit next to each other on the narrowest screens.  The page is no longer wider than the screen: the tabs and the tables wrap.
- **Found on the way.**  A new card starts at its top, not where the last one was scrolled to.  Home with the ruler on no longer shrinks the farm to a dot in a narrow, short window.  The layers panel fits the narrowest screens.  The note of an older date steps aside while a card is open.

One thing did not come up in Chromium: on version 53 at 220 x 395 a slow swipe did scroll the card, while in Safari it moved nothing.  The new tests draw a real finger up the card.

## The Second Address

The map also opens at treetracts.com/familyfarm.  The small note of a print ends with that address, and Help ends with one line that links to it, except when the page is already open there.  The name of the page, its title and its share links stay as they were.

## Checks

Lint and types were run in a copy of `site`:

- `node_modules/.bin/eslint --quiet tests`: exit 0, no errors.
- `node_modules/.bin/tsc --noEmit`: exit 0, no errors.

The rest was run from the repository:

- `python3 farm/pack.py --selftest`: 45 checks, 0 failed.
- `python3 farm/tools/exports.py --selftest`: 77 checks, 0 failed.
- The whole farm browser suite in Chromium: 965 passed, 289 skipped, 0 failed.  Each skipped test is written for another screen size, and passes there.

Each piece was also broken on purpose in two places, and a test noticed every time.  Safari was not used for any of this.

## From Version 52

The false tall square of grass in Tract 1's heights came out with version 52.  That picture is published with the release and isn't kept in this repository.
