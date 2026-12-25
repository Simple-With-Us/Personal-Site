# Farm Map Location

Use **My Location** to request a foreground position.  A blue marker shows the device reading and a separate circle shows the estimated radius at map scale.  The position summary identifies the tract containing the center when possible.  A large radius can extend beyond an outline.  It cannot identify a particular tree or establish a property boundary.

After five seconds without a newer reading, the label says **Recent**.  After fifteen seconds the marker turns gray and the label says **Last**.  It disappears at thirty seconds.  Stopping location or losing permission clears the marker and the watch.  Switching away pauses the watch and returning requires a new fix.  Measurements, date choices and manual navigation survive those changes.  A delayed reading cannot override the user’s pan or zoom.

The map does not send, save or print a device position.  The existing coordinate and map buttons on feature cards still act on the selected map feature.

In full screen, the whole-farm view makes room if a longer location message would cover a tract label.  A manual view stays put.  Turning location off replaces the last screen reader announcement with “Location stopped.”

## Finding the Marker

The first fresh in-bounds reading can move the map just enough to uncover the marker behind a control.  A reading outside the farm does not use up that opportunity.  The map waits if you are measuring, and manual navigation still cancels the move.  A marker beyond the visible map is brought toward the center.  The zoom stays the same.  Later readings never follow you automatically.  You can keep measuring or move the map while waiting.  If access is blocked during full-screen measurement on a phone, the ruler shows how to retry.

While a request is active, Share leaves out the center and zoom.  If the browser denies the first request before giving a position, the original public view can be shared again.  After any valid position, including one outside the farm, Share keeps omitting the view until you turn location off and tap Whole Farm.

Elapsed time limits how long the marker can stay visible even when the device clock moves backward.  A callback after a clock rollback of more than one second starts a fresh watch with cached positions disabled.  The replacement watch leaves the map in place.

## Checks

Start with an outside reading and a follow-up hidden under the photo picker.  Check that the first reading leaves the view in place and the second uncovers the dot.  Also try missing, out-of-range and unreadable position fields and verify that the watch still accepts the next valid fix.  Pan it back under the picker and verify that further readings leave the map alone.  Check denial before and after a valid reading, retry while measuring, clock rollback and callback ordering across foreground sessions.

If the browser sends a missing or unreadable location error, the map clears the marker and waits for a new fix.  A permission denial still stops the watch.

The farm browser suite provides synthetic positions and a controlled clock for expiry, a reported radius of zero, low precision, invalid or late readings, permission changes, temporary failures, foreground return, measurements and camera stability.  Repeat on a physical phone for GPS quality, performance under tree cover, battery use and system permission dialogs.
