# The Farm Map Gives Way to Wider Fonts

Date: 2026-12-25
Issues: PS-157 (farm map)

## Why

The page takes each phone's own font.  Many Android fonts, and an iPhone's with bold text, are wider than the one the page was drawn with.  With DejaVu Sans, one of the widest, twelve browser tests failed.  Two only ran out of time on a busy computer.  The others showed real faults.

## What Changed

- **Tabs.**  In a wide font the five names had no room between them, and at 320 px they took two rows.  The row now takes narrower sides and slightly smaller names, 14.5 px where they were 16 and 13 px where they were 14.5.  Each tab keeps its full height.  Where the names fit, and where a reader has enlarged the text, nothing gets smaller.
- **A tall header.**  Doubled text can make the title and tabs taller than three fifths of the screen.  Then only the tabs stay over the text, and the title row with Back to Map waits at the top.
- **A card on an upright phone.**  The two headline numbers under the map make room when a card would lose its position buttons.  The page used a fixed height for this, and now it measures the card's text.
- **The date box at Safari's 200% text, on its side.**  "Overlay", "Same" and "Photo Only" stay whole, so the box no longer grows over the card.
- **A phone on its side with doubled text.**  Key lay over Full Screen and over the N of the scale.  Full Screen now moves over, the north arrow goes under the scale, and "Overlay" stays one word.  This was wrong in every font.
- **The open key.**  On an upright phone the open key vanished when it met the map tools and a photo finished loading late.  At 320 px that was every date's key, and at 390 px the long ones, in every font.  An open key now lies over the other controls and stays until the reader closes it, and a long one scrolls inside the room above the headline numbers.
- **Tables.**  The Clusters table and the tables of the Tracts tab fit every phone and the reading panel on a desktop.  Figures in neighboring columns stand at least 3.5 px apart, where a tract's acres used to stand 2 px from its live pines on a narrow phone.  February 2026's table of seven columns was up to 20 px too wide on phones of 360 to 375 px in every font.  Its spare width now spreads over the columns, its figures are 15 px on a phone where they were 16, and its headings 11 to 12.  The other tables' headings are 1 px smaller on a desktop and half a pixel smaller below 360 px.

No count, date or figure changes.

## Tests

- `site/tests/farm-e2e/wide-words.spec.ts` spreads the letters until the words are as wide as in DejaVu Sans, so it finds these faults on any computer.  It failed on the page as it was, and each change above was taken out once to see its test fail.  Digits are the exception, because DejaVu's are wider still, so the layout files also run in the real font.
- "An open key stays open" in `phone-sheet.spec.ts` opens the keys of December 2026 and January 2022 with plain and doubled text, and has the page place its controls again while they are open.
- "More and Close stay clear of the text while a card scrolls" opens at 390 × 580, where it was 390 × 600.  The card now shows more of its text at 600, so too little was left to scroll.  What it checks is the same.
- Four long tests may take three times the usual 30 seconds, because they need 20 to 30 on a busy computer.  They are the doubled text test in `phone-sheet.spec.ts`, one finger zoom in `accessibility.spec.ts`, the dragged line in `compare.spec.ts` and the turned ground changes in `rotation.spec.ts`.
