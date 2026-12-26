# Phone Sheet Taps, Back From a Date and Photo Only

Date: 2026-12-25
Issues: PS-157 (farm map)

## Why

- On an upright phone the panel is a sheet that peeks over the foot of the map.  A tap on one of its tabs moved only the underline, so it looked as if nothing had happened.
- After opening a date from Counts by Date, the browser's Back lost the reader's place.  On a phone the sheet stayed folded with the keyboard focus below the screen.  On a wide screen the panel jumped to the top of the tract's card.
- The sheet's handle was named "Summary Panel" to screen readers on every tab.
- With Photo Only on an older photo, such as January 2022 or February 2026, the strip over a phone's map still showed the December 2026 estimates with no date, while the only date on screen was the photo's.

## What Changed

- On an upright phone, a tab tapped while the sheet is at its peek, or less than half lifted, lifts the sheet and shows that tab from its top.  The chosen tab does this too, and so do the arrow keys, Home and End.  Wide screens, phones on their side, Full Screen and a sheet more than half lifted behave as before.
- Back from a Show button in Counts by Date returns to that button, with Counts by Date open and the Tracts tab chosen.  On an upright phone the sheet is up.  Forward does not go to a button, and shared links and reloading behave as before.
- On a phone, if going back or forward leaves the focus on a tract's card below the screen, the map takes the focus.
- The sheet's handle is now named "Farm Details".
- While Photo Only is on and the photo's date is not the date of the figures, the strip is empty and takes no room.  Showing the overlays, or choosing a photo of the figures' own date, brings it back.  The Summary tab still names both dates.

No figure changes.

## How It Works

Each history entry the page makes now carries a number, so one step Back can be told from Forward.  The entry being left also notes which Show button was used.  The browser puts its own saved scroll position back after a step Back, so the page moves to the button a frame later.

## Verification

- New tests in `site/tests/farm-e2e/phone-sheet.spec.ts` cover the tabs by tap and by key, Back from a date on two phone sizes and one wide size with Forward after it, and Photo Only on January 2022 and February 2026.
- They fail on the page as it was, except the one for wide and sideways screens, which holds behavior that did not change.
- One older test now expects the handle's new name.
