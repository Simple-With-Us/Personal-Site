# Farm Tools

Small command-line tools for working with the farm's data.  They are not part of the map page, and nothing here changes what the page shows.

This public repository holds code only.  Do not add photos, point clouds, place names or server details here.

## Inventory Point Clouds

`inventory_pointclouds.py` lists what each drone flight produced: point clouds, elevation models, orthomosaics and photo folders.  It reads files in place, uploads nothing and writes a small report.

It knows these projects by their files: a PIX4Dmatic project by its `.p4m` file, a PIX4Dmapper project by its `.p4d` file, an OpenDroneMap (WebODM) project by its `odm_` folders and a RealityCapture or RealityScan project by its `.rcproj` file or name.  Everything else is grouped by folder.

### What It Reports

Per project:

- Point clouds in LAS or LAZ: version, point format, point count, scale and offset in the file's units and, where the file says what those units are, in meters, coordinate system, bounds, RGB, return counts, classes from a sample, GPS time range, the flight date worked out from GPS time, points per square meter and file size.  A LAS file and its LAZ copy count once, whatever the letter case of their names, when their point counts agree and their bounds lie within a centimeter in the file's units, or within the coarser of the two files' scales on that axis when that is larger, since a LAZ copy may round.  When they do not, they are two clouds, both are counted, and the Notes column says so.  Two LAS files, or two LAZ files, whose names differ only in letter case are one cloud on the same terms, and when they are not, both are counted and said too.  A file whose points could not be read is counted nowhere and hides no other file.
- GeoTIFFs: pixel size, bands, data type, ground resolution in centimeters and inches where the ground unit is known, coordinate system, bounds, nodata and sampled statistics (minimum, maximum, mean, spread and the 1, 5, 50, 95 and 99 percentiles).  NaN and infinite cells are left out of them, and a band with no valid cell gets no statistics and says so.
- JPEG folders: count, total size, camera model and the earliest and latest photo date from EXIF.
- A DSM and DTM pair that names the same coordinate system: a sampled canopy height model (DSM minus DTM), its percentiles, the share of cells below -0.3 m and above 0.5 m, and the covered area in hectares.  Each file's heights are changed to meters by its own unit first.

It writes `inventory.json` with full detail, `inventory.md` with one table row per project and a Notes column, and a short console summary.  The Notes column says why a DSM has no canopy model, and what its flight dates rest on.  It also names a file whose stated unit contradicts its coordinate code, a pair whose DSM and DTM carry different dates, the share of a cloud's GPS times that was left out of its date, a cloud that gives no flight date and the reason, and two files that share a name but are not one cloud, in point count or in bounds.

### Run It

Python 3.12 is what it was tested on.  Older versions down to 3.9 may work, and that was not tried.  Only `numpy` is required.  `laspy` reads LAS, `lazrs` adds LAZ, `rasterio` reads GeoTIFFs and builds the canopy height model, `tifffile` is a fallback for GeoTIFF headers and `pillow` reads EXIF.  `pyproj` reads a coordinate system's units and looks up the unit of a coordinate system that a file names only by its EPSG code.  A missing library is named in the report and the rest still runs.

```sh
python3 -m venv venv
venv/bin/pip install numpy laspy lazrs rasterio tifffile pillow pyproj
venv/bin/python inventory_pointclouds.py --selftest
venv/bin/python inventory_pointclouds.py "PATH/TO/FLIGHTS" --out inventory
```

- `--selftest` builds a small synthetic project tree under `testdata/` beside the tool's folder, inventories it and checks the result.  It must print `86 checks passed, 0 failed`.  It rewrites that `testdata/` folder each time, so keep real data somewhere else.
- `--out OUTDIR` is where the report goes.
- `--sample N` is how many points are kept from each point cloud; the default is 200,000.  Every point is still read once, so a large cloud takes its full read time, and on a cloud-only folder its full download.  The kept points are a uniform sample over the whole file, so class counts from a large cloud are close estimates, not exact counts.

### Limits

- Point clouds are sampled: every point is read and N are kept, so class counts and densities are estimates.
- Units come from the file.  Every point cloud and raster carries a `units` record for the ground and for height, and each says whether the unit was stated in the file, looked up from an EPSG code, assumed or unknown.  A file that states no vertical coordinate system gets its heights in the ground unit, marked as assumed.  Where nothing states a unit, nothing is reported in meters: no points per square meter, no ground resolution and no hectares, and a canopy model comes out in file units under `chm_file_units` instead of `chm_m`.  A file that states a linear unit beside an EPSG code whose unit is another, a US survey foot against a meter or against an international foot, disagrees with itself, and the Notes column names the file, the code, both units and what that leaves unknown:  with the ground unit at odds nothing is given in meters, the heights included when the file states no vertical system and they were to be in the ground unit;  with the height unit alone at odds no heights are given in meters, while the hectares, density and ground resolution still are when the file states its ground unit, and when nothing states it the note says the ground unit is unknown as well.  Two sizes within two parts in ten million are the same unit, so a US survey foot rounded to 0.30480061 agrees with its code.  A GeoTIFF's own unit keys are checked against its own system codes too, a height unit beside a height code as well as a ground unit beside a ground code.  A unit code that is in the file but not in the tool's table, such as 9036, leaves that unit unknown, with a note;  the code of the system beside it is not asked, because pyproj cannot say what a unit code is.  Without `pyproj` the code's unit is not checked: the stated unit is kept, and `inventory.json` says so with `epsg_unit_checked` false.
- A coordinate system named only by an EPSG code needs `pyproj` to find its unit.  Without `pyproj`, a WKT is read by its own unit clauses, and a code without a unit clause stays unknown.
- Flight dates assume GPS time minus 18 seconds, which is right from January 1, 2017 on.  A point with no GPS time is left out;  its count is the kept sample's unset share scaled to the whole file, so it does not change with `--sample`.  Standard GPS time above 1,000,000,000 is taken as it is.  At or below that, and not all inside one week, it is adjusted standard GPS time, as the LAS standard says, and 1,000,000,000 seconds are added first;  a negative time is a flight before September 14, 2011, not a missing one.  Dates from GPS time are UTC.  A cloud whose GPS times are at least 99 percent inside one GPS week carries week time, which names no week, so its date is unknown and the Notes column says so, with how many stray times lie outside the week, whatever the header's bit says.  Times inside the first week beside later standard times are left out of the date, which comes from the later ones, and the Notes column says what share was left out;  beside adjusted times, a first-week time within a day of the others is kept.  The header's GPS time bit is used only where the times leave the reading open, and a disagreement is noted.  Times above and below 1,000,000,000 in one cloud give no date, and so does a date more than one day later than today, which may be Unix time, damaged, or standard GPS time from before September 14, 2011 that was never shifted;  the Notes column says why, and no Unix date is guessed.  `inventory.json` says which reading each cloud was given, in plain words, under `gps_time_reading`, and its type under `gps_time_type`: GPS week time, standard GPS time or undecided.  A cloud read as standard GPS time, not shifted, keeps its date;  its note says that if the software wrote Unix time the flight was about ten years earlier.  When the times can be read no way, the type is undecided and no date is given;  with the header's bit at week time and a hundredth or more of the times negative beside week time, the note says how many are negative and that week time cannot be.  A GPS date one day from a photo date is the same flight and is shown by the photo date;  `inventory.json` keeps the GPS date as `flight_dates_gps_utc`.
- The canopy height model is sampled on the coarser of the two grids, so its edges are smoothed.  Two rasters count as one grid only when their pixel sizes, origins and rotation agree to a small share of a pixel, so a DTM that lies a cell or more to one side is resampled onto the work grid first.
- When several DTMs could pair with one DSM, the tool takes the one with the same date in its file name, then the one with the same name apart from the dsm and dtm words, then the one covering more of the DSM, so file order never decides.  Two that are still level give no canopy model, and a DTM passed over is named in the report as not used.  A date in a file name is read year first (`2021-12-24`, `2021_12_24`, `20211224`), with its time of day in the same run of digits (`20240118123045`, `202103101430`), or month first (`12-24-2021`, `12_24_2021`).  Only a real calendar date inside the allowed years uses up its part of the name, so `dsm_2022_04_10_1030.tif` is 2022-04-10 and not April 10 of the year 1030, and `dsm_03-10-2021-14-30.tif` is 2021-03-10.  Ten digits in a run are no date, and neither is a time of day that cannot be.  No year before 1990 or after next year is taken, and a name that can be read two ways gives no date, as `dsm_03-10-2021-04-10.tif` and `plot-03-05-2022-04-10-dsm.tif` are.  A DSM and a DTM may carry different dates, because bare ground rarely changes; the Notes column then names both files and both dates.  A DTM that shares under 5 percent of the DSM's ground is not paired.  Between 5 and 95 percent the canopy heights stand for that share only: the Notes column says so, and the project's hectares are the whole DSM's own valid ground, with `area_method` naming the rule.
- A DSM and DTM that cannot be compared, because their coordinate systems or vertical references differ or one states none, are listed with the reason under `dsm_dtm_unpaired` and in the row's Notes, and a DSM or DTM that could not be read is named.  Only a DSM left without a canopy model lists them, each reason once, so a folder of flights in several coordinate systems stays quiet.  Two files in one coordinate system that share no ground cost no words.
- The comparison uses each band’s scale, offset, declared elevation unit and validity mask.  Check the vertical reference before using the results.  A pair with mismatched vertical datums has no reported canopy heights.  Without a canopy model, a project with one DSM takes the hectares of that DSM's own valid ground, a project with several DSMs the box around the DSMs alone, and a project with no DSM the box around its clouds or rasters; `area_method` names the rule.  When a DSM's own ground has no measure, because it states no ground unit or has no valid cell, the point cloud's box stands in instead and `area_method` says why the DSM was passed over;  the box around every raster is never taken while a DSM is there, and with no point cloud either the hectares are none, with the reason.  A box is marked approximate and requires compatible, projected coordinates.
- From the repository root, run `python3 tests/farm_inventory_units.py` in the same environment for 77 additional synthetic checks.
- A web map projection, such as EPSG:3857, states meters that are stretched away from the equator.  The tool takes them as they are, so away from the equator its hectares come out too large, its points per square meter too small and its ground resolution too coarse.  At 33 degrees north the area is ~40 percent too large.  Use a file in a local system, such as UTM or a state plane, for those figures.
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
- `python3 farm/pack.py --selftest` checks this, and the packer's other checks, on made-up data and reads none of the real files.  It must print `pack.py selftest: 54 checks, 0 failed`.  One test polygon covers 0.83 acres before its vertices are rounded and 0.82 acres afterward.  Only 0.83 is valid.
- `python3 farm/tools/cluster_outlines.py check` runs the same checks on the real files and writes nothing.
- `python3 farm/tools/cluster_outlines.py rewrite` changes the outline only.  For a tract or acreage error, check the source dots first.  If they belong to different tracts, resolve the assignments before proceeding.  Correct the row by hand using a quoted tract number and the acreage from `pack.cluster_geometry`, then rerun `check`.
- `python3 farm/tools/cluster_outlines.py --selftest` runs both selftests.  It must print `pack.py selftest: 54 checks, 0 failed` and `selftest: 9 checks, 0 failed`.  The browser test build runs this check locally and in CI.

## Exports

`exports.py` writes the download tables of the farm page from the same packed data the page loads.  `pack.py` calls it in the run that writes the page's data, so the tables in `OUT_FOLDER/exports/` are always those of the page beside them.  Nothing of that folder is kept in the repository.

```
python3 farm/tools/exports.py OUT_FOLDER            # the same write on its own
python3 farm/tools/exports.py --selftest            # the tables of the real data, what the checks refuse, and a release run
python3 farm/tools/exports.py --check OUT_FOLDER    # why the files there are not the ones the packed data gives now
```

- Six files: four tables, `README.txt` and `index.json`.  The marks on the map and the readers' estimates are kept apart.
- `README.txt` is the note a visitor gets, written for a landowner: what each table is, what its numbers are, and what was not checked.  It names no script and no digest.  How the files are made is written here.
- `live_pines_per_pine_acre`, with its low and high, does not divide the whole estimate by the pine acres.  Its numerator is the estimate scaled by `share_of_live_pine_dots_on_pine_acres`, the share of the tract's live pine dots that lie on its pine acres.  That is divided by `pine_acres` and rounded to the nearest five, as the page does.  See [Pine Acres](../data/README.md#pine-acres) for what those acres are.  `live_pines_per_acre_of_whole_tract` is the whole estimate over the whole tract, to one decimal.
- The standing dead estimate names the tracts it covers.  `standing_dead_pines_note` carries the page's own sentence where a figure may be too low.
- In `canopy-heights.csv`, `acres_with_tested_heights` is `acres_in_tract` times `share_of_tract_with_tested_heights`, to one decimal, and the write stops unless the eight height ranges add up to it within half an acre.  The medians are named for the cells they come from, the source of each date is given, and a tract with no tested summary has a row with blank figures.
- The build is the sha256 of the packed object as the page loads it, without the build itself.  The same data gives the same build, and one changed figure gives another, even on the same date with the same row counts.  `index.json` names the build, the date of the map, and for every file its name, a plain title, a line about it, its rows, its size and its sha256.
- The page lists the files only while `index.json` names the build of its own data, and saves a file only after its bytes match that sha256.
- Every column is one kind of cell:  a whole count, a share, acres, feet, a tract name or date the page serves, a label of the tool, or a public note of the page.  The write stops when a cell is not its kind, and names the file, the column, the row and the rule, never the value.
- No file holds a position, and the write stops when a written file reads like one.  It also stops at a pair of numbers that reads like a place, degrees, a web or mail address, or a computer's folder.  The two tract tables name the photo they belong to in their last column.  A note that a spreadsheet could read as a formula is written with a leading apostrophe, on one line.
- No date in these files comes from the point clouds.  Every date is the page's own word.
