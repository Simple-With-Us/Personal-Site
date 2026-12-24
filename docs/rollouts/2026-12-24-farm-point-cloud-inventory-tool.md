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

Run on December 24, 2026 on Linux with Python 3.12.16, numpy 2.5.5, rasterio 1.5.2, laspy 2.7.0, lazrs 0.9.0, pillow 13.0.0 and tifffile 2026.12.12. The commands were run from a copy of the tool outside the repository, because the self-test writes a `testdata/` folder beside itself.

- `venv/bin/python inventory_pointclouds.py --selftest`: 55 checks, 0 failed, at the default sample of 200,000 points and also at 5,000 and 70,000.
- The self-test builds four project styles (PIX4Dmatic, PIX4Dmapper, OpenDroneMap and RealityCapture) and loose files, with a DSM finer than its DTM, a 250,000-point cloud, unset GPS times, a coordinate system stored as GeoTIFF keys, a project nested inside another, a nested OpenDroneMap project, a flight's own output folder, an unreadable LAS beside its readable LAZ copy and a malformed coordinate record.
- With `lazrs` left out of the environment, the tool named the missing library and still inventoried everything else.
- `py_compile` passed.

Not checked: a real flight.  No flight output was on hand when this was written, so the first real run is the next step.

## Follow-ups

- Run the tool on the real flights and read the report.
- Add per-tract canopy height and change between flight dates once the report shows which flights have a DSM and a DTM.

The map is hosted on its own, so merging this does not update it.
