# Farm map data in the repo

The Tree Farm Analysis map page in `farm/` now has its data beside its code, so one pull request can cover both.

- `farm/data/` holds the tree dots, clusters, tract outlines, hardwood areas and the areas marked on 20 older photos.
- It is only what the page shows.  Photos stay out.
- Fields the page never read were left out, and cluster positions are worked out from the map position instead of being stored twice.
- `farm/pack.py` makes the page's data file from `farm/data/`.
- August 2024 is new, with 304 acres of trees, 57 acres cleared or open and 4 acres of water.  Early 2024 changed too.  Lanes and roads are now traced by hand on both dates.

The map is hosted on its own, so merging this does not update it.
