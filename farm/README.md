# Tree Farm Analysis

This is the source of the interactive map page.  It is plain HTML and JavaScript with no packages.

This repository is public.  It holds the page code and the map data the page already shows.  Photos, working files, names of people or places, and server details are not here and must not be added.

| File | What it is |
|---|---|
| `index.html` | The page and its styles |
| `farm.js` | The map, layers, panels and tools |
| `data/` | The map data.  See [its notes](data/README.md) |
| `pack.py` | Turns `data/` into the one file the page loads |

## Data

The page looks for `farm-data.js` beside `index.html`.  That file sets `window.FARM_DATA`.  Without it the page says there is no map data yet and loads nothing else.

Run `python3 pack.py OUT_FOLDER` to make it from `data/`, then copy `index.html` and `farm.js` into the same folder.  The photos are kept outside this repository, so a page built this way has no photos behind the map.

Older photos come from `photos/`, older areas from `areas/` and single trees from `dots/`, each fetched only when picked.

`.gitignore` in this folder keeps out everything else.

## Deploying

This folder is outside `site/` and `start/`, so neither Vercel project serves it.  The page is hosted on its own and updated by hand after a farm pull request merges.
