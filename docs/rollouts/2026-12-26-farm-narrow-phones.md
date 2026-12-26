# Tract Labels, Title and Map Layers on Very Narrow Phones

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

The version before fitted the farm map's panels to large text, but only on a screen up to 500 px high.  Safari's 150% text lays a large iPhone out about 293 px wide and 520 to 560 px high, just past that limit.

- At 260 x 501 px two tract labels lay under Zoom, Key and Full Screen when the map opened.
- At 195 x 350 px a strip of the title showed under the map, with its letters cut off.
- At about 293 x 530 px Map Layers covered half of its own button, and the ruler's readout stayed outside it.
- Map Layers also covered up to 24 px of its button on every upright phone 501 to 555 px high, at ordinary text too.  A small iPhone in Safari, 375 x 553 px, is one of them.

## What Changed

- On a map under 320 px wide where no place is clear for the tract names, the farm gets a little smaller and shows its tract numbers, clear of every button.
- Where not one line of the title fits under the map, only the handle shows until the page is scrolled or Share has the focus.  Screen readers find the title all the same.
- On every upright phone, Map Layers stops below the map tools.
- Under 320 px wide the ruler's readout, Undo and Done move into Map Layers at any height.

No figure changes.  At ordinary text sizes only Map Layers changes, and only on phones 501 to 557 px high, where it is up to 24 px lower.

## How It Works

`clearLabels` in `farm/farm.js` tries places and scales for the names as before.  If none is clear it tries again for the numbered badges, in smaller steps.  `fitTitle` measures the first line of the title and sets a class on the page.  The height of Map Layers is one CSS rule that also leaves 220 px for the four map tools.

## Left as It Is

- At 195 px wide and 350 to 422 px high, some tract numbers of January and February touch each other or lie under the date note.
- At 310 x 520, 320 x 530 and 360 x 512 px the scale line touches Tract 4's name when the map opens.
- Under 320 px wide and 501 to 640 px high, Zoom In and Zoom Out are hidden inside Map Layers while both the ruler and a failed photo need the room.

## Verification

- 11 new tests in `site/tests/farm-e2e/large-text.spec.ts` cover the labels at Home, the title, the readout, a failed photo and the lower edge of Map Layers.
- Map Layers was measured at 4 widths from 320 to 768 px and 67 heights from 501 to 699 px, also in Full Screen.  It covers no map button.
- At 320 px and wider, 294 ordinary views and 380 views with a turned map or a failed photo were compared with the version before.  They were the same.  That was before the lower edge of Map Layers changed.
- Tested in Chromium only.
