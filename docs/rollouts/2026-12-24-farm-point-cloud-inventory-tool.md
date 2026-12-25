# Point cloud inventory tool

`farm/tools/inventory_pointclouds.py` is a new command-line tool that lists what each drone flight over the farm produced.  See [the tool's notes](../../farm/tools/README.md).

## Why

The flight outputs (point clouds, DSM, DTM, orthomosaics and photo folders) sit on the owner's own drives, and none of them are in this repository.  Before they can be analyzed by flight date, someone has to list them: which flights exist, what each one contains, its date, ground resolution, coverage and a first canopy height summary.  One tool that runs on any computer does that without moving the files, and it uploads nothing.

## What Changed

- `farm/tools/inventory_pointclouds.py`: the tool.  It reads LAS, LAZ and GeoTIFF headers and every point of each point cloud, keeps a uniform sample of those points, groups files into projects by their project files and folder names, pairs each DSM with a DTM it shares ground with, and writes `inventory.json` and `inventory.md`.
- `farm/tools/README.md`: what it reports, how to run it and its limits.
- `farm/.gitignore` lets the two tool files in.  Nothing else in `farm/` changes.
- `farm/README.md` lists the tool.

The tool has no place names, coordinates or paths in it.  Its self-test uses round-number synthetic values.

## First Review

Kody's review of the first version found nine bugs in the tool, and run instructions in the tool and in this note that named a folder which is not in the repository.  All of them are fixed, and each one has a self-test case now.

- The point sample was filled wrongly for any cloud over 100,000 points, so class counts and dates could come from unset memory.
- The canopy height model came out upside down when the DSM was finer than the DTM.
- A GPS time of 0, which means none was recorded, became the date 1980-01-05.
- A PIX4Dmatic project was reported as PIX4Dmapper, because both keep images in `1_data`.  The tool now goes by the project file: `.p4m` is PIX4Dmatic and `.p4d` is PIX4Dmapper.
- A project nested inside another was merged into the outer one.
- A DSM was paired with a DTM even when they shared no ground.
- A raster with no bounds stopped the whole run.
- The day span of a flight list counted flight days instead of calendar days.
- A coordinate system stored as GeoTIFF keys was not read without an extra library.  The tool reads it by hand now.
- The run instructions and this note named a `scripts/` folder that is not in the repository.

Two more were fixed that the review did not list: a RealityCapture project is known by its `.rcproj` file, and a LAS file with its LAZ copy is counted once.

## Second Review

Kody's second review found six more problems, most of them in the fixes above.  All of them are fixed, and each one has a self-test case now.

- A LAS file that could not be read still hid its LAZ copy, so a cloud could be missing from the report.  Only a LAS that was read hides its copy now.
- A flight's own output folder, the one that holds its orthomosaic, was split off as a project of its own.  Inside a project, only a project file starts a new one.
- A malformed coordinate record could stop the rest of a point cloud from being read.  It now costs only the coordinate system.
- A file with both a geographic and a projected coordinate code was reported by the geographic one.  The projected one wins now.
- The notes said `--sample N` limits how many points are read.  Every point is still read once, and the tool's docstring, `farm/tools/README.md` and the What Changed section of this note now say so.
- The canopy test for a DSM finer than its DTM checks against the size and share of the synthetic crowns, instead of a hand-written range.

## Third Review

Kody's third review found four more problems, three of them in the second review's fixes.  All of them are fixed, and each one has a self-test case now.

- The number of points with no GPS time was the kept sample's count, not the file's, so it changed with `--sample`.  It is now the sample's unset share scaled to the whole file.
- An OpenDroneMap project nested inside another project was merged into the outer one, because its `project.json` was not treated as a project file.  It is now, and a nested OpenDroneMap project in the self-test gets its own row.
- The synthetic GeoTIFF keys record wrote its key count as the record version.  It now declares version 1, as the format requires.
- This note's What Changed section still described the tool as reading a sample of points.  It now says every point is read and a uniform sample is kept, like the tool's docstring and `farm/tools/README.md`.

## Checks

Run on December 24, 2026 on Linux with Python 3.12.16, numpy 2.5.5, rasterio 1.5.2, laspy 2.7.0, lazrs 0.9.0, pillow 13.0.0 and tifffile 2026.12.12.  The commands were run from a copy of the tool outside the repository, because the self-test writes a `testdata/` folder beside itself.

- `venv/bin/python inventory_pointclouds.py --selftest`: 55 checks, 0 failed, at the default sample of 200,000 points and also at 5,000 and 70,000.
- The self-test builds four project styles (PIX4Dmatic, PIX4Dmapper, OpenDroneMap and RealityCapture) and loose files, with a DSM finer than its DTM, a 250,000-point cloud, unset GPS times, a coordinate system stored as GeoTIFF keys, a project nested inside another, a nested OpenDroneMap project, a flight's own output folder, an unreadable LAS beside its readable LAZ copy and a malformed coordinate record.
- With `lazrs` left out of the environment, the tool named the missing library and still inventoried everything else.
- `py_compile` passed.

Not checked: a real flight.  No flight output was on hand when this was written, so the first real run is the next step.

## Units and Grids

A fourth change, made on the Mac on December 24, 2026.  It changes what the tool reports, and adds 31 self-test checks.

**The Problem.**  Scale, offset, pixel size, points per square meter and hectares were all read as if every file were in meters.  A LAS header's scale is in the file's own units, and only the file's coordinate records say what those are.  A 0.01 scale in a feet coordinate system is 3 mm, not a centimeter.  A file with no coordinate system at all was still given a density in square meters.

**What Changed**
- Every point cloud and raster carries a `units` record for the ground and for height.  Each says whether the unit was stated in the file, looked up from an EPSG code, assumed or unknown.  A file that states no vertical coordinate system is taken to measure height in its ground unit, and the record says that this was assumed.
- `scale_m`, `offset_m` and `pixel_size_m` are filled only where the unit is known.  Where it is not, they are null, and nothing is reported in meters: `points_per_m2` becomes null with `points_per_square_unit` beside it, the ground resolution becomes null, and a project of clouds in unlike or unknown units gets no area in hectares.
- A canopy pair changes each file's heights to meters by its own unit before subtracting, so a DSM in feet over a DTM in meters comes out right.  Where no height unit is stated the model is still given, in file units under `chm_file_units`, and the meter thresholds are not applied.
- Two rasters are one grid only when their pixel sizes, origins and rotation agree to a small share of a pixel.  The old comparison was relative to the coordinate values, so near 2,000,000 it accepted two grids a centimeter and a half apart, which is one and a half cells of a centimeter grid.
- A DSM pairs only with a DTM that names the same coordinate system.  Units are read with pyproj when it is there, and from the WKT's own unit clauses when it is not.  pyproj is optional, and no other dependency changed.

**What it looks like.**  The old and the new tool on the same synthetic files:

| Case | Old tool | New tool |
|---|---|---|
| Feet cloud, points per m2 | 1.0 | 10.76 |
| Cloud with no coordinate record, points per m2 | 1.0 | null |
| Project of clouds in unlike units, hectares | 50,000 | null |
| Canopy pair in feet, tallest height | 10.0 m | 3.048 m |
| Same pair, covered area | 1.0 ha | 0.093 ha |
| Heights in feet against heights in meters | not computed | 3.048 m |
| DTM 1.5 cells off a centimeter grid | subtracted as the same grid, heights off by 7.5 mm | resampled first |

On the real January 2022 orthomosaic, whose coordinate system is in US survey feet, the old tool gave no ground resolution and the new one gives 16.9 cm.

**Original Unit Checks.**  Run on a Mac with Python 3.12.13, numpy 2.5.5, rasterio 1.5.2, laspy 2.7.0, lazrs, pillow 13.0.0, tifffile 2026.12.12 and pyproj 3.8.0.

- `inventory_pointclouds.py --selftest`: 86 checks, 0 failed, at the default sample of 200,000 points and also at 5,000 and 70,000.
- The same selftest with pyproj, tifffile, lazrs and pillow made unimportable, one at a time and together: 86 checks, 0 failed each time.
- The old tool was run on the same synthetic files that the new selftest builds.  The table above is what it reported for the cases the new checks cover.
- `py_compile` passed.

Not checked: a DSM and DTM pair from a real flight, and a file in meters with a vertical coordinate system of its own.  The real files on hand had no such pair.

## Calibrated Elevations and Mixed Units

The tool applies each raster band’s scale and offset before comparing elevations.  A band’s declared vertical unit takes precedence over the fallback assumption that elevations use the same units as horizontal positions.  The vertical unit in a GeoTIFF is key 4099.  Key 3096 describes an angle.

The inventory checks horizontal and vertical references separately.  Heights on the same vertical datum can use different units.  An unresolved or incompatible vertical reference stops the comparison.  The resampling step preserves invalid cells and avoids extending heights beyond the outer pixel centers.  Project areas are bounding-box estimates, reported only for compatible projected coordinates with a known linear unit.

The 86 self-checks and 19 additional fixtures passed on Linux without PyProj and on macOS with PyProj.  The fixtures include a stored elevation that needs calibration to produce a 10 m canopy, explicit feet and meters on the same vertical datum, mismatched datums, rotated grids and a masked interior.  These tests use synthetic files.  They do not establish that a real flight has a usable terrain model.

## Pairing, Dates and Reasons

An independent review on December 24, 2026 found places where the tool gave a confident wrong number or said nothing.  Findings 1, 2, 5, 6, 7 and 8 of that review are fixed here in four changes, and each change has its checks in `tests/farm_inventory_units.py`.

- Each DSM now takes the DTM that fits it best, by the same date in the file name, then the same name apart from the dsm and dtm words, then the larger share of the DSM's ground, so file order never decides.  Two DTMs that are still level give no canopy model for that DSM, and a DTM passed over is named in the report as not used.
- A DTM sharing under 5 percent of the DSM's ground is not paired.  Up to 95 percent the canopy heights are computed for that share only: the row says so, and the project's hectares are the DSM's own valid ground rather than the shared part, with `area_method` naming the rule.
- A cloud whose GPS times all lie inside one GPS week carries week time, which names no week, so its date is unknown and the row says so.  The header's GPS time bit is compared with the times, and a disagreement is noted.  Dates from GPS time are labeled UTC, and a GPS date one day from a photo date is shown by the photo date, with the GPS date kept in `inventory.json`.
- A DSM and DTM that cannot be compared, because their coordinate systems or vertical references differ or one states none, are recorded once with a reason that names both files, and a DSM or DTM that could not be read is named.  A raster stored bottom row first is read with its smaller bounds first, so it pairs.

The selftest still prints 86 checks, 0 failed, and the additional checks went from 19 to 36.  Each new check fails on the version before this change.

## Seven Smaller Fixes

A further change, made on December 25, 2026, fixes findings 3, 9 and 10 of an independent review and four more places where the tool gave a wrong number or too many words.  Finding 4 was rejected and findings 11 and 12 were left alone.  Each fix has its checks in `tests/farm_inventory_units.py`.

- A file that states a linear unit beside an EPSG code whose unit is another, a US survey foot against a meter or against an international foot, has an unknown unit: nothing from it is given in meters, and the row names the file, the code and both units.  Without `pyproj` the stated unit is kept and `inventory.json` says the code was not checked.
- A float raster with NaN or infinite cells gets statistics over its valid cells, and a band with no valid cell says so.
- A LAS file and its LAZ copy count once whatever the letter case of their names, and two files of one kind whose names differ only in letter case count once when their point counts and bounds agree.
- A DSM keeps the canopy from a ground model of another date, and the row names both files and both dates.  A date written month first in a file name is read like the others.
- A DSM that has its canopy no longer lists the ground models it cannot be compared with, and a DSM without one gives each reason once.
- A cloud with week time beside standard time is dated from the standard times, and the row says what share was left out.
- Without a canopy model, a project's hectares are the valid ground of its one DSM, or with several DSMs the box around the DSMs alone, so a ground model of the field next door no longer enlarges the flight.  A project without a DSM is unchanged.

The selftest still prints 86 checks, 0 failed, and the additional checks went from 36 to 51.  Each new check fails on the version before its fix, with and without `pyproj`.

## Last Fixes to Dates, Hectares, Units and Copies

A further change, made on December 25, 2026, fixes three findings from running the tool against flight dates and hectares whose answers were known, and six more from a second reviewer's probes.  Each fix has its checks in `tests/farm_inventory_units.py`.

- Standard GPS time is read by each cloud's own times.  All above 1,000,000,000 is taken as it is;  at or below it, and not all inside one week, it is adjusted standard GPS time, as the LAS standard says, and 1,000,000,000 seconds are added first.  A flight before September 14, 2011 is no longer said to have no GPS time, and one stored to the standard is no longer dated 32 years early.  Times above and below that number in one cloud, and a date more than one day later than today, give no date, and the Notes column says why.  `inventory.json` names each cloud's reading under `gps_time_reading`.
- A project whose DSM has no canopy and no measure of its own ground takes the hectares of its point cloud's box again, with one DSM or several, and `area_method` says why the DSM was passed over.  The box around every raster is still never taken while a DSM is there.
- A note about a unit that contradicts its code says what is really unknown: the heights alone, the ground alone, or both.
- A US survey foot rounded to 0.30480061 is the same unit as its code: sizes within two parts in ten million agree.
- Year-first dates in a file name are read first, and month-first dates only in what is left of the name.  No year before 1990 or after next year is taken, and a name that can be read two ways gives no date.
- A file whose points could not be read no longer hides its whole copy or a file of the same name, and is counted nowhere.
- A LAS file and its LAZ copy are one cloud only when their point counts agree.  Otherwise both are counted, and the Notes column says so.
- A GeoTIFF's own unit keys are checked against its own system codes, so heights keyed in US survey feet beside a height code in meters give no canopy in meters and a note.
- A unit code the tool does not know, such as 9036, leaves that unit unknown, with a note, instead of borrowing the unit of the system code beside it.

The selftest still prints 86 checks, 0 failed, and the additional checks went from 51 to 68.  Each new check fails on the version before its fix, with and without `pyproj`.

## Fourth Round: Stray Times, True Reasons, Names and Copies

A further change, made on December 25, 2026, fixes findings 1 to 10 of a third review of the last fixes;  finding 11 was left alone.  Each fix has its checks in `tests/farm_inventory_units.py`.

- A cloud whose valid GPS times are at least 99 percent inside the first GPS week is week time and has no date, whatever the header's bit says.  One negative point no longer dates a week-time file to September 14, 2011, and the note says how many times lay outside the week.  A real adjusted flight across that day keeps both its dates.
- The note no longer says every GPS time is negative when 243 of 1000 are positive.  With the header's bit at week time and a hundredth or more of the times negative beside week time, the cloud stays undecided and without a date, and the note says how many times are negative, that week time cannot be negative, and what the bit says.
- A reading that cannot be made is typed `undecided` in `gps_time_type`, as `gps_time_reading` already said.  Nothing in the tool or this note went by the old word.
- A date later than today is still refused, and its reason now names all three things the times may be: Unix time, standard GPS time from before September 14, 2011 that was never shifted, or damaged times.
- A cloud read as standard GPS time, not shifted, keeps its date, and its note says that if the software wrote Unix time the flight was about ten years earlier.
- Only a real calendar date inside the allowed years uses up its part of a file name, so `dsm_03-10-2021-14-30.tif` is 2021-03-10 again.  A month-first date that shares its digits with a year-first one and names another day makes two readings, so `dsm_03-10-2021-04-10.tif` and `plot-03-05-2022-04-10-dsm.tif` give no date now.
- Fourteen digits that are a real date and a real time, or twelve without seconds, give that date.  Ten give none, and neither does an impossible time of day.
- A unit note says a unit is not in doubt only when the file states it.  When the heights were to be in a ground unit that is at odds, the note says they are not given in meters either.
- Two LAS files, or two LAZ files, under one name are both counted and said when they are not one cloud, as a LAS and LAZ pair is.  A LAS and LAZ of equal counts are two clouds when their bounds differ by more than a centimeter in the file's units, or by more than the coarser of their scales when that is larger.

The selftest still prints 86 checks, 0 failed, and the additional checks went from 68 to 77.  Each new check fails on `round3`, with and without `pyproj`.

## Review on Pull Request 373

Kody's review found three faults, fixed on December 25, 2026.  Each has a check that fails on the code before it.

- With three files under one name, the Notes column could call a hidden copy counted.  The totals were right.  Notes are now written once every file is counted or hidden.
- A cloud whose heights are kept in whole units loosened the comparison of its ground edges too, so two clouds less than a meter apart could pass as one.  Each axis now goes by its own scale.
- Two ground models were called level when their coverage differed by less than the six decimals the report shows.  The larger coverage now wins.  Differences under a billionth are rounding noise and still count as level.

The reason given for a ground model that lost on coverage now says the winner covers more, not that each covers the same share.  The additional checks went from 77 to 78.

## First Real Files

On December 25, 2026 the tool from before this change and the finished one were run on the same 77 real LAZ files, 1,024,523 points.  They are the public overview samples of the government's 2017 laser survey of the region.  The survey's own records give the answer:  adjusted GPS time, flown January 20 to March 1, 2017.

| | Files With Exactly the Right Flight Days | Years Reported |
|---|---:|---|
| Before | 0 of 77 | 1985 |
| After | 77 of 77 | 2017 |

Every one of these files has its GPS time bit at week time, which is wrong.  The tool goes by the times themselves and notes the conflict.  The samples use a web map projection, so their areas and densities were not judged, and the tool's README now says why.

## Follow-Ups

- Run the tool on the farm's own drone flights once a point cloud or surface model has been exported from one.  A search of the farm's photo folders on December 25, 2026 found photos and project files, and no exported point cloud.
- Add per-tract canopy height and change between flight dates once the report shows which flights have a DSM and a DTM.

The map is hosted on its own, so merging this does not update it.
