# County Parcel Alignment

PS-157 · December 26, 2026

## What Changed

The GPS conversion accounts for the way the December photo sits on the ground.  The county corners were already in ground coordinates, so the former export shifted them a second time.  The map now places the lines and their label anchors 3 m west and 4.5 m north in the photo grid.  The map uses the same registered outline for drawing, selecting an area, locating a phone, fitting a tract and clipping layers.

The aerial photos, GPS conversion, tree markers, earlier measurements and tables are unchanged.  The canopy validator uses a frozen copy of its original sampling area so existing acreage checks keep testing the ground they measured.  The layer description and map help explain why a historic tract label can disagree with the line near an edge.

## Verification

- Converted each displayed corner back to the county grid and compared it with the original parcel file and Google Earth export.  All six outlines agree within 0.10 m.  This tests file alignment only.  The fence was never used as a control point.
- Checked both sides of the southwest turn of Tract 5 using simulated phone locations.  These checks, the complete outline comparison and the wording tests passed on desktop and at 320 and 390 pixels.
- The canopy check passed its 15 self-tests and verified the four published height images against their corresponding tables.

## Publishing

Refresh the page and its download index together under the same build identifier.  Keep the existing access controls.  Verify the overview, both sides of the corner, sheet navigation, old photo dates and downloads after release.  Restore the preceding release together with its original index if a check fails.

Use the registered outlines in the next PDF.  Flag trees near the earlier edges for individual visual review before changing any inventory assignment.
