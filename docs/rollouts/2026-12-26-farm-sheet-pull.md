# Phone Sheet Pull, Turning the Phone, Back After Show, Button Names and Large Text

Date: 2026-12-26
Issues: PS-157 (farm map)

## Why

- On an upright phone, dragging the handle of the peeking sheet did nothing.
- After a map the reader had moved, turning the phone could leave the farm mostly out of sight.
- After Back returned the focus to a Show button in Counts by Date, a canopy height picture that arrived late drew the card again and the focus was lost.
- Show for the date already open added no history entry, so Back went one step too far and left the tract.
- A date in both lists of Counts by Date had two Show buttons with the same name for a screen reader.
- At 150% text or more on a phone, the screen reached past the September 2022 land photo, and the near-black background looked like a fault.
- After the map had been moved, a change of text size left the farm at its old size, a small part of the screen.

## What Changed

- A pull on the handle moves the sheet with the finger.  Let go after more than 40 px, it goes on to its peek or all the way up.  Under 40 px it goes back.  A tap, Enter and Space work as before.  A second finger does not take the pull over.  A click half a second or more after a pull, as from a screen reader, works the handle.
- When a turn of the phone would leave less than half of the farm in sight, the farm is fitted again.  A farm that still shows whole keeps its size.  A view closer than the whole farm, a chosen tract and an open tree card keep their view.  Turning back returns the view that was left.
- When the same tract and date are drawn again, a Show button that had the focus keeps it.
- Show for the date already open now adds a history entry, so one Back returns to the button and a second leaves the tract.  Pressing the same button again adds no more.
- After Forward on a phone, a focus left below the screen goes to the map.
- Each Show button is named with its date and its list, such as "Show September 2020, Pine Dots on the Photo".
- The end of the land photo fades into one plain tone made from the color of its rim.  Nothing is drawn that could pass for land.
- When a phone's width changes with no turn, a view of the whole farm is fitted again, and going back returns the view that was left.  A closer view and a change of height alone stay as they are.

No figure changes.

## How It Works

The handle takes the pointer while it is down and scrolls the page as far as it has moved.  A turn leaves alone a view in which the farm was bigger than the map.  Otherwise it compares the farm with the part of the map no control covers.  The card notes which date button had the focus, by date and place in the list, before it is drawn again.  A Show button that moves the focus out of the list counts as a step even with the same address.  The tone is taken from a small copy of the land photo, so the plain background still shows while that photo has not loaded or has failed.

## Verification

- New tests in `site/tests/farm-e2e/phone-sheet.spec.ts` cover pulls by touch and mouse, taps and keys after a pull, a second finger, a cancelled touch and the late height picture.
- New tests in `site/tests/farm-e2e/rotation.spec.ts` cover the turn on two phone sizes.
- New tests also cover Back and Forward after Show for the open date, by tap or click, Enter and Space, on a phone and a wide screen.  `tract-dates.spec.ts` checks that no two Show buttons share a name.
- New tests in `surroundings.spec.ts` cover the fade at large text sizes, a screen the photo fills, and a photo that is missing.  `rotation.spec.ts` covers a change of text size.
