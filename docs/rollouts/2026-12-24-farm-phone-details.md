# Farm Map Details on Small Screens

## Inspecting a Cluster

Opening Map Layers and Zoom used to clear the selection on a phone while leaving the cluster in the link.  The sheet now hides the preview temporarily.  Its zoom buttons use the selected number as their center.  Closing the sheet restores the card and its scroll position, retaining the new zoom.

At 320 × 568, a card can show only a few lines.  More opens a full record with position actions.  Back to Map or Escape returns to the same selection.  Keyboard focus on a map control brings it back into view when the reading panel covers it.

## Reading a Tract

Selecting a tract now puts its dated figures above the tables.  All Tracts returns to the selected row.  Fit Farm clears the selection.  The December view separates estimates from dots and explains why stand density uses only part of the tract estimate.  The underlying data stays the same.

On short screens the selected tract and All Tracts stay visible together.  A selected cluster stays visible when the phone turns back after closing Layers.  Shared cluster links retain the requested zoom on phones and larger screens.  If the number would be hidden or outside the view, the map moves only far enough to reveal it.  A visible number leaves the shared center unchanged.  Tract links keep the chosen center and zoom even when the tract label falls outside that view.

## Checks

- Compare cached marker updates with full redraws at fractional screen scales.  A full redraw must cover every physical pixel, even at the bottom and right edges.
- Test on a laptop and at both phone widths.  Check the map position, marker, focus, selected row, link and scroll after opening and closing Layers.
- Open More, copy the position, dismiss it with Back to Map or Escape and check that the camera stayed still.  Verify that route changes dismiss obsolete details.
- Check every tract on photo, height and older overlay dates, including dates without tree counts.  At 320 × 568, deny location access and check that the warning, heading and All Tracts button all stay in view.
- The photo retry test uses a retrying assertion for tile completion.  The browser build also runs the synthetic cluster tests, including a rounding case where a 0.83-acre polygon would read as 0.82 acre if measured after its corners were rounded.
