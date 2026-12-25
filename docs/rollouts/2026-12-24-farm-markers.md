# Farm Map Marker Rendering

At the farm-wide scale, moving one location marker used to repaint thousands of tree dots.  The map now saves the area under the last marker and restores those pixels before painting the next marker.  A pan, a changed layer or photo, a print request or an area larger than 131,072 backing pixels uses a full draw.

## Verification

The browser regression compares the resulting pixels with a full render at three viewport widths.  It exercises the edge of the map, large accuracy circles, location age, selection, distance measuring, date, opacity, density and fractional movement.  Changing a layer in the same frame as the marker must invalidate the saved area.

Profile panning and location updates separately on mobile hardware.  Only a stationary map with a changing marker is expected to benefit.
