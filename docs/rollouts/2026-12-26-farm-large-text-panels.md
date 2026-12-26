# Map Layers, Ruler and Key at Large Text, and Back in Safari

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

At 150% text or more a phone lays the farm map out on a screen only 195 to 435 px wide and about 350 to 470 px high.

- Map Layers took 46 percent of that width, so layer names stood one letter to a line.
- With the ruler on, its readout shrank to a strip beside Undo and Done, and it covered Map Layers.
- The Key scrolled sideways when it named the date of a land photo.
- The table of all tracts scrolled sideways, and the tract number went out of sight.
- With the map turned, the compass lay partly under Full Screen.

In Safari, Back after Show in Counts by Date returned to the button and then scrolled away from it, because Safari puts back its own saved scroll after the page has moved.

## What Changed

- On a screen up to 500 px high and 435 px wide, Map Layers takes the whole width.  The ruler's readout and Retry for a failed photo move into it, so nothing is covered.  Other messages stand at the lower edge.
- A layer's name takes the line under its switch where the list has 220 px or less.  No word is split.
- The ruler's figures take their own lines above Undo and Done on a very small screen, and a number stays beside its unit.
- The Key's lines wrap up to 359 px wide.
- The table of all tracts gives each tract two lines up to 299 px wide, so nothing scrolls sideways there.
- The compass stands beside the map tools up to 319 px wide.
- A history entry that returns to a Show button turns off the browser's own scroll.  Every other entry keeps it.

No figure changes.  At ordinary text sizes nothing moves.

## How It Works

`positionPhotoAlert` in `farm/farm.js` already moved the ruler's readout into Map Layers on narrow desktop windows.  It now does the same where Map Layers covers the map on a phone.  The readout stays first in the Tab order, as it is on the map, and CSS shows it under the heading.  The layer names use a container query, so the width of the list decides and not the width of the screen.  `remember` sets `history.scrollRestoration` for the entry it has just written.

## Left as It Is

- In a wide font, the table of all tracts still scrolls sideways by up to 19 px at 300 to 319 px.
- Zoom In and Zoom Out are hidden inside Map Layers on the smallest screens while the ruler or a failed photo needs the room.
- Turned on its side, a phone shows the sheet up to 60 percent of its height.  That is on purpose.

## Verification

- New tests in `site/tests/farm-e2e/large-text.spec.ts` cover the ruler, layer names, messages, Tab order, Retry, the Key, the compass and the table at up to 11 sizes each.  `wide-words.spec.ts` checks the layer names in a wider font.
- `phone-sheet.spec.ts` checks the scroll setting after Back and Forward.  Chromium does not show Safari's fault, so that test guards the setting only.  The fault was repeated in Safari on an iPhone simulator, and it is gone there with this change.  The large-text layout was tried there too, on a page 268 x 460 px, with the same results as in Chromium.
- At eight ordinary phone and desktop sizes, 136 states of the page were compared with the version before.  No element moved and no pixel changed.
