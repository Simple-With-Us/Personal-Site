# Whole-Farm View After Zooming, and a Labeled Tracts Table at Large Text

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

Two reviewers looked at the version before, and each found one thing.

- With Map Layers open on a small phone, Zoom In and then Zoom Out brought back the same picture, but the page took it for a view the reader had chosen.  When Map Layers closed, the farm wasn't fitted again and two tract names lay over each other.
- At Safari's 200% text the table of all tracts stacks each tract into two lines.  The figures for likely and possible dead pines then stood under the acres and live pines, with nothing beside them to say what they were.

## What Changed

- A zoom that ends exactly where the whole-farm view was counts as the whole-farm view again.  A real zoom, or a move between two zooms, stays as it is.
- Under 300 px wide each tract in that table is a short list, and every figure has its own words beside it, or above it where both don't fit on one line.  From 300 px on the table is as before.

No figure changes.

## How It Works

`zoom` in `farm/farm.js` remembers the view it left if that was the whole farm, and `backHome` compares the new one with it.  Each cell of the table carries its heading in `data-of`, and one CSS block in `farm/index.html` shows it under 300 px, where the heading row is hidden.

## Verification

- Two new tests in `site/tests/farm-e2e/large-text.spec.ts`.  Both fail on the version before.
- The table was looked at in pictures at 187, 220, 299 and 300 px wide, for December, February and 2021.
- Tested in Chromium only so far.
