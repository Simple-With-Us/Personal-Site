# Farm map layout fixes

The map page in `farm/` had text touching the edge of the window, tabs that did not fit, and uneven spacing in Safari.

- Everything in the panel now sits at least 16 px from its edge, and everything on the map at least 14 px, plus the safe area on phones.
- The page title and an icon button for a wider panel sit above the tabs.
- Headings, tabs and pop-up titles use Title Case.  Plain labels stay lowercase.
- The date box has even rows and is sized to its text.  The three figures sit in one row at every width.
- The scale and north arrow have a dark backing.
- White or gray filler around a photo is covered, so the map has one background.

This changes page code only.  The map is hosted on its own, so merging this does not update it.
