# Turning the Farm Map

Requested on December 25, 2026 (PS-159).

## What Changed

- **Two fingers turn the map.**  The ground between the fingers stays between them while they move, spread and twist.  A twist takes hold after about 10 degrees, so a plain pinch never turns the map.  Let go within 6 degrees of north, and north goes all the way up.
- **A compass.**  It shows below the map buttons, or above them on an upright phone, only while the map is turned, and its red half points north.  One tap turns north back up.
- **With a mouse or keyboard.**  Hold Shift and drag, or press Shift with the left or right arrow for 15 degrees at a time.  Help says so.
- **What turns.**  Photos, outlines, areas, water, contour lines and canopy heights turn, and so do the darker land around the farm, the thin lines where a photo shows no ground and the outlines of the ground changes.  Names, numbers, the scale and the small diamonds of the ground changes stay upright.  The arrow beside the scale, and on a printed map, points to north.
- **What keeps the angle.**  Whole Farm, choosing a tract or a cluster, My Location, a change of date, a new window size and turning the phone.  A shared link never holds an angle and always opens north up.  Back and Forward keep the angle, unless they bring back a map area.  Compare always opens north up.
- **On a phone.**  A chosen tree stays clear of its card at every angle, also when its canopy height arrives late.  A farm that was all in view is all in view after the phone is turned, at the same angle, and turning the phone back returns the exact view.  A map the visitor has turned since is left as they put it.
- **Land that failed to load.**  The map asks for the land around the farm again only while that land is on the turned screen.  Turning the map counts as a move by the visitor, so land that was given up is asked for again.

## How It Works

One angle, `turn`, sits beside the map's place and scale.  `mapX` and `mapY` give the screen place of a spot on the ground, and `landX` and `landY` the ground under a spot on the screen.  New code should use these four.  `sx` and `sy` are only for drawing on a canvas that `spin` has turned.  At angle 0 all of them are the same plain sums as before.

A turned view loads the photo pieces that touch the screen, not all of those in the box around it.  `reaches` decides that, and the "Loading detail…" cue, the darker land in the key and the second try for land that failed follow it too.

Anything that remembers a view has to remember the angle with it.  `sameCamera` compares the place, the scale and the angle, and new code should use it.

## Limits

- Far out, a turned map can show plain dark corners where the wider photos end.
- A turned map takes about a quarter longer to draw than one with north up, measured without a graphics card on 26 dates.  On seven of them a view can take more than half again as long, and 2021 seen from far out takes twice as long.  The slowest part there is the thin lines where a photo shows no ground.  With north up nothing is slower.
- The open key covers the compass on short landscape phones.  It covers some of the other buttons there too.  Close the key to reach it.
- On an upright phone more than 500 pixels high, the compass has its own place above the four tools.  No details, key, layers, ruler or photo warning covered it at five sizes from 320 by 568 to 430 by 932, with normal text or doubled.  On screens 320 wide and under 500 high, the details cover it.
- Safari's 200% text lays a phone out at half its width.  At 220 by 395 and 195 by 330 the compass stands beside the buttons and can be tapped with and without a card.  A note under the dates moves it back below the buttons.  At 195 by 330 the key then covers its lower part, and a failed photo together with an open card covers all of it, or part of it at 220 by 395.  Close the card to reach it.
- Tested in Chromium with real touch input from the browser.  Safari, physical phones, turning on a trackpad and screen readers have not been checked.  On a real iPhone, still to try:  the twist itself against Safari's own page zoom, turning the phone with the map turned while Safari's bars move, My Location's real question, and the compass with Safari's 200% text.

## No Lines Around the Farm

On a turned map a piece of a photo has soft edges.  Where that piece is empty, its white showed through as a thin line across the darker land around the farm.  While the map is turned, the cover over the empty part is now drawn twice: one pixel larger, to reach past those edges, and then exactly in place, so no white shows where the photo ends.  A test looks along all four edges and all four sides of the photo at three angles.

## Checks

`site/tests/farm-e2e/rotation.spec.ts` runs on the desktop and two phone sizes.  It covers the gestures, the compass, taps on trees, clusters, areas, water, single pines and ground changes, measuring, centering, photo pieces and their loading cue, the land around the farm, printing, Compare, links and Back and Forward.  Cards with a late canopy height, turning the phone, the notice of My Location and the compass beside a card run at their own phone sizes, 195 to 932 pixels wide.  The spec also passes with DejaVu Sans as the only font, the one GitHub's machines use.  A test keeps the compass in its place on an upright phone.  Doubled text there was checked with a separate script, not by a test.
