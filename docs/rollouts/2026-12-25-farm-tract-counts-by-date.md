# Each tract's counts by date

Date: 2026-12-25
Issues: PS-154, PS-151 (each tract across its dates)
Author: ZCode.

## What changed

- In the Tracts tab, a chosen tract's card is followed by a second closed line, "Counts by Date", on every date.  It stays closed until the reader opens it, as the download line does, and it stays as the reader left it when another tract or date is chosen.
- Open, it lists the dates that count this tract, newest first, in two labeled groups.  "Pine Dots on the Photo" gives each date's dot count with the acres counted, and under it the two test results in the words of the page's own table in Summary: clear trees found, and dots on a real tree.  "Estimated Live Pines" gives each date's estimate with its range.  The newest photo gives its estimate only, never its live dots.
- Each row has a Show button that opens that date over the tract, with the overlay back on its own photo.  The row of the date on the map is marked.  One tap is one entry in the browser's history, so Back returns to the view before.  The card is drawn again, so the map takes the focus, as it does for Back to Map.
- A note stands over the rows, the one in the data folder: "A lower count on a later date does not mean trees died.  Growing crowns hide smaller trees, and rows were thinned out of Tract 4 and likely Tract 2."
- Nothing in the line says what a difference between two dates means: no difference, rate or bar, and not the words lost, gained or changed.  A date that only carries rings from another photo has no row.
- Every figure is read from the page's data when the card is drawn.  Nothing in the data changes, and there is no new download.

## Choices made on the way

- The second group is named for what its figures are, not for sample squares.  The December 2026 estimate, the April 2021 totals and the September 2020 totals come from squares, and the December 2019 estimate is its dots scaled up for ground with no photo.  All four are the likely number of live pines with a range.
- The two test numbers of a dot count are the column heads of the December 2019 table in Summary, and they are shown as they are, with no reading of their own.
- The line shows on every date, since it is about the tract and not about the photo.
- A photo's pixel size follows its date only where the page says it in two words.

## Verification

site/tests/farm-e2e/tract-dates.spec.ts reads every row from the page's data for all six tracts: the dates, their order, the two groups, and the figure and the tests of each row.  Other specs hold the newest photo to its estimate, find no word on a difference, check Show with the overlay on another date and Back, the name of each button and the keyboard, that only the button opens a date, the open state kept, the sentence gaps, and that nothing gets wider than the pane at the three sizes.  On the narrowest phone, with the text doubled, each row wraps and every Show button can be tapped.  Pictures at 1375 by 900, 390 by 844 and 320 by 640 were read by eye as well.

The page was then broken twenty ways, from oldest first to a Show that leaves the overlay, loses the focus, or lets a whole row open a date, and a test failed each time.

The whole farm suite on the three sizes, on ZCode's own branch before the merge into version 54: 615 passed, 99 skipped, none failed.

In version 54 the line was also checked in the resizable panel at 280 px, on the phone sheet at 390 by 844 and 320 by 568, and on a turned map, where Show keeps the angle and fits the tract as closely as the Tracts list does.  Show had used the box around the tract there, which left it smaller.

## Not done

- The line does not say where each older estimate comes from, square by square.  Those counts are prose in the data, not numbers, and the newest photo's squares are already in the line above.
- On a phone, Show scrolls to the map as Back to Map does.
