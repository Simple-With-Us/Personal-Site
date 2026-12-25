# Farm Map Location

Use **My Location** to request a foreground position.  A blue marker shows the device reading and a separate circle shows the estimated radius at map scale.  The position summary identifies the tract containing the center when possible.  A large radius can extend beyond an outline.  It cannot identify a particular tree or establish a property boundary.

After five seconds without a newer reading, the label says **Recent**.  After fifteen seconds the marker turns gray and the label says **Last**.  It disappears at thirty seconds.  Stopping location or losing permission clears the marker and the watch.  Switching away pauses the watch and returning requires a new fix.  Measurements, date choices and manual navigation survive those changes.  A delayed reading cannot override the user’s pan or zoom.

The map does not send, save or print a device position.  The existing coordinate and map buttons on feature cards still act on the selected map feature.

In full screen, the whole-farm view makes room if a longer location message would cover a tract label.  A manual view stays put.  Turning location off replaces the last screen reader announcement with “Location stopped.”

## Checks

The farm browser suite provides synthetic positions and a controlled clock for expiry, a reported radius of zero, low precision, invalid or late readings, permission changes, temporary failures, foreground return, measurements and camera stability.  Repeat on a physical phone for GPS quality, performance under tree cover, battery use and system permission dialogs.
