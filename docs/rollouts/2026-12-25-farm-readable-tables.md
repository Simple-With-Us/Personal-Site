# Reading Wide Tables on the Farm Map

Larger text and landscape safe areas can make a table wider than the reading panel.  The map and the rest of the page now stay in place.  A message above a wide table tells the reader to scroll across.  Touch and keyboard users can reach its last column.  A table that already fits adds no extra stop to the tab order.

The density estimate takes the width of its number so that the range beside it stays readable.  The calculation and source data are unchanged.

## Verification

- Enlarge the table text on a 550 × 320 screen with 44 px of space reserved on both sides.  Try the tract list, the layer tables, the survival topic and an older photo.  Check that the table can scroll without widening the page.
- Use Space to open a tract from its row.  Return to a larger window and reset the text size.  The message and the extra tab stop should disappear when a table fits.
- Check for browser errors during resize and date changes.  A scroll hint inside the observed box causes a resize notification loop, so the hint has its own place above the box.
- Run the full farm suite and compare all files in the staged edition with the approved build before release.
