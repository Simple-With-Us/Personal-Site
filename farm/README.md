# Tree Farm Analysis

This is the source of the interactive map page.  It is plain HTML and JavaScript with no build step and no packages.

This repository is public, so it holds only the page code.  The map data, photos and area pictures are not here and must not be added.

| File | What it is |
|---|---|
| `index.html` | The page and its styles |
| `farm.js` | The map, layers, panels and tools |

## Data

The page looks for `farm-data.js` beside `index.html`.  That file sets `window.FARM_DATA`.  Without it the page says there is no map data yet and loads nothing else.  Older photos come from `photos/` and older areas from `areas/`, each fetched only when picked.

`.gitignore` in this folder keeps those files out.

## Deploying

This folder is outside `site/` and `start/`, so neither Vercel project serves it.  The page is hosted on its own.
