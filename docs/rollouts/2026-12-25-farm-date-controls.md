# Farm Photo and Overlay Controls

## What Changed

Photo and Overlay now sit side by side.  Each uses a native selector with the full dates in its menu.  The shorter date on the map leaves more room for the trees.  The caption identifies false color and height overlays.  The overlay follows the photo until someone pins a date.  Choosing the first option restores that behavior.

On narrow portrait screens, Photo Only stays on its own row.  When a tree is open, a photo failure leaves a separate space for Retry Photo.  On short landscape screens the key and full-screen button sit beside the scale so even the longest date notes leave the tract names visible.  A narrow map beside a desktop reading pane starts with a collapsible key, too.

The early 2024 regional photo has six-inch source pixels.  The most detailed images on this map show 20 cm per pixel, about eight inches.  The regional acquisition window spans January 20 through March 16.  The [Texas imagery service](https://imagery.geographic.texas.gov/server/rest/services/ETCOG/ETCOG24_NC_6in/ImageServer) does not give a flight date for each tract.  The change clarifies the text and leaves the imagery and figures alone.

## Shared Cluster Visibility

When a desktop window narrows, the map now sets the new center before checking whether a cluster needs to move.  The old order could shift Cluster 100 by 149 pixels on a change from 1,700 to 900 pixels wide.  The map measures each selected number with the same font and padding it uses to draw the label.  This keeps three-digit numbers clear of the date panel and the map edges.  Only the visible controls block the map.  The transparent space between them remains usable.

## Verification

- Open every date on desktop, small portrait and landscape screens.  The visible date must fit and the native selection must agree with the date shown.  Tab from the map to Photo and Overlay and check the focus outline.
- Pin a different overlay, choose a false-color photo, switch to a height surface and return to the photo date.  Check that Photo Only restores the previous layers.
- Open a cluster, turn the phone, retry a failed image and check label clearance in both map modes.  Compare the selected marker and scale against the preceding release.
