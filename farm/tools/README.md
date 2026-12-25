# Farm Tools

Small command-line tools for working with the farm's data.  They are not part of the map page, and nothing here changes what the page shows.

This public repository holds code only.  Do not add photos, point clouds, place names or server details here.

## Inventory Point Clouds

`inventory_pointclouds.py` lists what each drone flight produced: point clouds, elevation models, orthomosaics and photo folders.  It reads files in place, uploads nothing and writes a small report.

It knows these projects by their files: a PIX4Dmatic project by its `.p4m` file, a PIX4Dmapper project by its `.p4d` file, an OpenDroneMap (WebODM) project by its `odm_` folders and a RealityCapture or RealityScan project by its `.rcproj` file or name.  Everything else is grouped by folder.

### What It Reports

Per project:

- Point clouds in LAS or LAZ: version, point format, point count, scale and offset, coordinate system, bounds, RGB, return counts, classes from a sample, GPS time range, the flight date worked out from GPS time, points per square meter and file size.  A LAS file and its LAZ copy count once.
- GeoTIFFs: pixel size, bands, data type, ground resolution in centimeters and inches, coordinate system, bounds, nodata and sampled statistics (minimum, maximum, mean, spread and the 1, 5, 50, 95 and 99 percentiles).
- JPEG folders: count, total size, camera model and the earliest and latest photo date from EXIF.
- A DSM and DTM pair that shares ground: a sampled canopy height model (DSM minus DTM), its percentiles, the share of cells below -0.3 m and above 0.5 m, and the covered area in hectares.

It writes `inventory.json` with full detail, `inventory.md` with one table row per project, and a short console summary.

### Run It

Python 3.12 is what it was tested on.  Older versions down to 3.9 may work, and that was not tried.  Only `numpy` is required.  `laspy` reads LAS, `lazrs` adds LAZ, `rasterio` reads GeoTIFFs and builds the canopy height model, `tifffile` is a fallback for GeoTIFF headers and `pillow` reads EXIF.  A missing library is named in the report and the rest still runs.

```sh
python3 -m venv venv
venv/bin/pip install numpy laspy lazrs rasterio tifffile pillow
venv/bin/python inventory_pointclouds.py --selftest
venv/bin/python inventory_pointclouds.py "PATH/TO/FLIGHTS" --out inventory
```

- `--selftest` builds a small synthetic project tree under `testdata/` beside the tool's folder, inventories it and checks the result.  It must print `53 checks passed, 0 failed`.  It rewrites that `testdata/` folder each time, so keep real data somewhere else.
- `--out OUTDIR` is where the report goes.
- `--sample N` is how many points are kept from each point cloud; the default is 200,000.  Every point is still read once, so a large cloud takes its full read time, and on a cloud-only folder its full download.  The kept points are a uniform sample over the whole file, so class counts from a large cloud are close estimates, not exact counts.

### Limits

- Point clouds are sampled: every point is read and N are kept, so class counts and densities are estimates.
- Ground resolution assumes a coordinate system in meters; a geographic coordinate system gives no resolution.
- Flight dates assume GPS time minus 18 seconds, which is right from January 1, 2017 on.  A point with no GPS time is left out; its count is the kept sample's unset share scaled to the whole file, so it does not change with `--sample`.
- The canopy height model is sampled on the coarser of the two grids, so its edges are smoothed.
- PLY files get a header summary only.
- Statistics of large rasters are sampled, so they are close but not exact.
- Files kept only in the cloud (iCloud Drive, or Google Drive in streaming mode) download on first read, so the first run on a cloud folder can be slow and needs free disk space.

## Canopy Heights

`canopy_heights.py` checks a canopy height picture before it is published beside the map's photos.  It needs Pillow and numpy and writes nothing.

- `check PICTURE [--date ID] [--tol ACRES]` reports the picture's size and grays, then the acres of each range in each tract as the picture itself reads them.  With `--date` it compares those acres, and the ground with no tested height, with `farm/data/canopy.json` for that date, and exits 1 when one is off by more than `--tol` acres (1.0).
- `--selftest` checks the checker with made-up pictures.  It must print `15 checks, 0 failed`.
- A picture is 2016 by 1880 pixels, one per meter of the map's frame, and every pixel is a gray whose value is 25 times its range number, 0 to 8.  See [the map's README](../README.md) for what the layer shows.

## Cluster Outlines

`pack.py` makes a cluster outline in one place (`cluster_geometry`) and checks every stored outline against it at each build.  `cluster_outlines.py` uses that same routine.  Both run with the Python standard library.

- An outline is the convex hull of the cluster's likely dead pines grown by 4 m, with the corners rounded, at two decimals and closed.  The counts of a row are made inside that whole outline, so the page draws the line the count was made in.
- A build stops if any vertex differs or the outline contains the wrong number of possible dead pines.  Each cluster must contain the stated number of likely dead pines, all in the named tract.  Acreage must match the unrounded outline’s area rounded to the nearest hundredth of an acre.  Only likely dead dots within the six tracts may carry a cluster number, and every such number must refer to a row.
- `python3 farm/pack.py --selftest` checks this on made-up dots and reads no data.  It must print `pack.py selftest: 24 checks, 0 failed`.  One test polygon covers 0.83 acres before its vertices are rounded and 0.82 acres afterward.  Only 0.83 is valid.
- `python3 farm/tools/cluster_outlines.py check` runs the same checks on the real files and writes nothing.
- `python3 farm/tools/cluster_outlines.py rewrite` changes the outline only.  For a tract or acreage error, check the source dots first.  If they belong to different tracts, resolve the assignments before proceeding.  Correct the row by hand using a quoted tract number and the acreage from `pack.cluster_geometry`, then rerun `check`.
- `python3 farm/tools/cluster_outlines.py --selftest` runs both selftests.  It must print `pack.py selftest: 24 checks, 0 failed` and `selftest: 9 checks, 0 failed`.  The browser test build runs this check locally and in CI.

## Exports

`exports.py` writes the download tables of the farm page from the same packed data the page loads.  `pack.py` calls it in the run that writes the page's data, so the tables in `OUT_FOLDER/exports/` are always those of the page beside them.  Nothing of that folder is kept in the repository.

```
python3 farm/tools/exports.py OUT_FOLDER            # the same write on its own
python3 farm/tools/exports.py --selftest            # the tables of the real data, what the checks refuse, and a release run
python3 farm/tools/exports.py --check OUT_FOLDER    # why the files there are not the ones the packed data gives now
```

- Six files: four tables, `README.txt` and `index.json`.  The marks on the map and the readers' estimates are kept apart.
- `README.txt` is the note a visitor gets, written for a landowner: what each table is, what its numbers are, and what was not checked.  It names no script and no digest.  How the files are made is written here.
- `live_pines_per_pine_stand_acre`, with its low and high, does not divide the whole estimate by the pine stand acres.  Its numerator is the estimate scaled by the in-stand share, `share_of_live_pine_dots_in_pine_stands`, the share of the tract's live pine dots that lie inside the pine stands.  That is divided by `acres_of_pine_stand` and rounded to the nearest five, as the page does.  `live_pines_per_acre_of_whole_tract` is the whole estimate over the whole tract, to one decimal.
- The standing dead estimate names the tracts it covers.
- In `canopy-heights.csv`, `acres_with_tested_heights` is `acres_in_tract` times `share_of_tract_with_tested_heights`, to one decimal, and the write stops unless the eight height ranges add up to it within half an acre.  The medians are named for the cells they come from, the source of each date is given, and a tract with no tested summary has a row with blank figures.
- The build is the sha256 of the packed object as the page loads it, without the build itself.  The same data gives the same build, and one changed figure gives another, even on the same date with the same row counts.  `index.json` names the build, the date of the map, and for every file its name, a plain title, a line about it, its rows, its size and its sha256.
- The page lists the files only while `index.json` names the build of its own data, and saves a file only after its bytes match that sha256.
- Every column is one kind of cell:  a whole count, a share, acres, feet, a tract name or date the page serves, a label of the tool, or a public note of the page.  The write stops when a cell is not its kind, and names the file, the column, the row and the rule, never the value.
- No file holds a position, and the write stops when a written file reads like one.  It also stops at a pair of numbers that reads like a place, degrees, a web or mail address, or a computer's folder.  The two tract tables name the photo they belong to in their last column.  A note that a spreadsheet could read as a formula is written with a leading apostrophe, on one line.
- No date in these files comes from the point clouds.  Every date is the page's own word.
