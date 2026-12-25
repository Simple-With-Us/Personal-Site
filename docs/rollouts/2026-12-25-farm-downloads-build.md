# Farm downloads bound to the build of the page

Date: 2026-12-25
Issues: PS-154 (downloads and management summaries)
Lane: `zc-ps154-tract-summary`, branch `zc/ps154-exports-build`, on main `142c226`.

## What changed

- `farm/pack.py` writes a release folder in one run (`stage()`): the page's data with a `build` field, the download tables of that same packed object in `exports/`, and the older areas, dots and rings as before.
- `farm/tools/exports.py` writes four tables, a README and `index.json`.  The manifest holds the build and, for every file, its name, a plain title, a line about it, its rows, its size and its sha256.
- The Tracts tab ends with one closed line, "Download These Tables".  It opens the list of files of the page's own build.  A file is saved only after its bytes match the sha256 in the list.
- Labels the review asked for:  the standing dead estimate says which tracts it covers and which are not estimated; the per pine stand acre figure says its numerator is scaled by the in-stand share, and the whole tract figure stands beside it; likely and possible dead marks have their own columns; the canopy medians are named for the cells they come from, each date names its source, and a tract without a tested summary says so.
- Every column is one kind of cell, and the write stops when a cell is not its kind.  The message names the file, the column, the row and the rule, never the value.  A note a spreadsheet could read as a formula is written with a leading apostrophe, on one line.  The check compares bytes.

## Why

The first download tool kept its files in the repository, so a rebuilt page could show tables from another build, and its manifest could not tell one build from another with the same date and row counts.  A count column also took any value found anywhere in the packed data, so a position with one decimal could have passed for a count.

## Verification

- `python3 farm/tools/exports.py --selftest`: 65 checks, 0 failed.  It covers a release run in a fresh folder, a stale same-day export, a low-precision position in a count column, a formula-leading note and a note with a return.
- `python3 farm/pack.py --selftest`: 24 checks, 0 failed.
- `site/tests/farm-e2e/downloads.spec.ts`: 27 passed (9 tests on the three browser profiles).  Each file downloads through the browser with the size and the sha256 the manifest gives.  A missing, malformed or other-build manifest shows no line.  A changed or missing file is not saved, the page says so, and a retry saves it.  A page left open across a new edition hides the line.

## Not done

- A release must carry `exports/` beside `farm-data.js`.  Nothing of that folder is kept in the repository.
- No date in these files comes from the point clouds.  A table of flights waits for the corrected point-cloud tool.
- The tract summary block and the per-tract comparisons come next.

## Review fixes (Claude ZZ.3, December 25)

- `canopy-heights.csv` now gives `acres_in_tract` and `acres_with_tested_heights`, the tract's acres times its share, to one decimal.  Before, the column named as tested acres held the whole tract's acres, which is wrong on every row where the tract is not all tested.  The write stops unless the eight height ranges add up to the tested acres within half an acre, unless a tested row has a blank figure, or unless a row without a tested summary carries a figure.
- `README.txt` is a note to a landowner: what each table is, what its numbers are, and what was not checked.  It is 2,603 characters against 4,839.  The page's own paragraph on what was not checked is kept whole; the rest is 45% of what it was.  How the files are made, the build digest, the numerator of the per pine stand acre figure and the in-stand share moved to `farm/tools/README.md`.
- Two download messages had one plain space between sentences.  They have the sentence gap now.
- The download line carries the arrow of the Summary topics at its right, down when closed and up when open.  Before, a filled triangle stood at the left and pointed left once the line was open.  `tract-summary.spec.ts` holds the arrow of both lines equal to the topic's.
- Each file is saved as its own type: `text/csv` for a table, `application/json` for the manifest, `text/plain` for the README.  WebKit is not installed on the server, so whether a `text/plain` table keeps its `.csv` name there was not checked.  The spec reads the type of each file the page hands the browser.

Checks after the fixes: `exports.py --selftest` 73 checks, none failed; `downloads.spec.ts` 27 passed on three profiles.  On main `07fee183`, with the tract line and its review fixes, the whole farm suite on the three profiles: 416 passed, 79 skipped, none failed.

## Independent read (Jet, December 25)

- The list is asked for again each time it opens.  A late answer used to rebuild the buttons and drop the keyboard's place.  Now the same list leaves the buttons alone, and another list keeps the place on the same file.
- A file that hangs is given up after 30 seconds, the page says so, and the next choice works.
- The two tract tables and the clusters say they are for December 2026, on the page and in the README.  The tract tables carry it in a new last column, `photo`.
- The write also stops at a pair of numbers that reads like a place, degrees, a web or mail address, or a computer's folder.  None of today's files has any.
- The empty note stays on the page with no height, so a screen reader can hear the first message.  No real screen reader was used.

`exports.py --selftest`: 76 checks, none failed.  Four new tests in `downloads.spec.ts` fail on the code before these fixes.
