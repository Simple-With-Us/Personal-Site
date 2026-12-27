# Sharing and Locking Maps

PS-157 · December 26, 2026

## What Changed

Share Comparison opens the chosen photo dates at the same divider position.  When possible, it also restores the part of the farm in view.  A comparison opened while using location or measuring shares the dates and divider alone.  The share panel says which view the recipient will see.  A link never grants access.

On the protected sites, Help offers Lock Maps.  This ends access for that site in this browser.  The other hostname has a separate session.  Local copies do not display a lock control.

The map distinguishes live pine estimates from dots on the photo.  Help explains the capture dates for the December map, the incomplete coverage of individual trees and the limits of photo positions.  The underlying figures and map data are unchanged.

## Verification

The combined preview passed 507 browser checks with 63 skipped.  Separate checks covered sharing, going back, copying, reopening a comparison and leaving private locations out of links.  The layout was checked in Chromium and Mac WebKit, including 320 pixels and enlarged text.

The wide-font run exposed an extra line on the folded phone panel.  It hid the zoom buttons at 320 × 568 and crowded a tract label at 260 × 560.  The folded panel now abbreviates Estimate as Est. while Summary keeps the full word.  All 16 applicable checks for these layouts passed with DejaVu Sans.

## Release Checks

Keep the existing map data, download index, imagery and access controls.  Open a shared link while locked and check that unlocking restores both dates and the divider.  Try Lock Maps, Back and a fresh visit on each host.  Check that the other site retains its own session.  If these checks fail, restore the previous page and its compressed copy together.
