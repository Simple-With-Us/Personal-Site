#!/usr/bin/env python3
"""inventory_pointclouds.py — portable inventory for drone photogrammetry outputs.

Walks ROOT, groups files into "projects" by folder structure and file name
(case-insensitive, tolerant matching), and reports per project:

* Point clouds (LAS/LAZ via laspy, PLY via a header peek): version, point
  format id, point count, scale/offset in file units and in metres where the
  file says what they are, CRS (EPSG or WKT summary), the ground and height
  units with where each came from (stated, looked up, assumed or unknown),
  bounds, RGB presence, return counts, classification histogram from a sample,
  GPS time min/max, derived flight date(s) from GPS time, points per m^2
  over the bounding box, file size.  Keeps a uniform reservoir sample of N
  points (default 200,000).  Every point is read once, but never more than
  the sample is held in memory, so a large cloud still takes its full read
  time, and on a cloud-only folder its full download.
* GeoTIFFs (DSM/DTM/orthomosaic via rasterio): pixel size, bands, dtype,
  GSD in centimeters and inches, CRS, bounds, nodata, and decimated
  statistics (min/max/mean/std and 1/5/50/95/99 percentiles) that stay small
  in memory.  With rasterio missing, a tifffile fallback reports shape,
  dtype and pixel scale only and says so.  Ground resolution is in centimetres
  only where the ground unit is known.
* JPEG photo folders (via Pillow): count, total size, camera model, min and
  max EXIF DateTimeOriginal.
* DSM/DTM pairs per project: a decimated canopy height model (DSM minus
  DTM) on the shared grid, resampling the finer grid onto the coarser one
  with rasterio when needed; reports CHM percentiles, share of cells below
  -0.3 m (pits), share above 0.5 m, and covered area in hectares.  Heights
  are changed to metres by each file's own unit first, and two rasters are
  one grid only when they agree to a small share of a pixel.  Where no unit
  is stated the model is given in file units and no metres are claimed.
  Each DSM takes the one DTM that fits it best (the same date in the file
  name, then the same name apart from the dsm and dtm words, then the larger
  share of the DSM's ground), so file order never decides; DTMs passed over
  or level with the chosen one are listed under dsm_dtm_unpaired with a reason.
  A DTM sharing less than 5% of the DSM's ground is not paired.  Up to 95%,
  the pair's shared_ground_share says how much of the DSM its model covers
  and the project's hectares are the DSM's own valid ground, not that part.
  A DSM and DTM that cannot be compared, or a DSM with no model, are named
  with the reason under dsm_dtm_unpaired, in errors and in the table's Notes
  column; a raster stored bottom row first gets its smaller bounds first.

Outputs OUTDIR/inventory.json (full detail), OUTDIR/inventory.md (one table
row per project) and a short console summary.  Dates are printed as plain
dates (YYYY-MM-DD).

Dependencies (PyPI; only numpy is required, the rest degrade gracefully):
    numpy      required
    laspy      LAS/LAZ header and sampling
    lazrs      LAZ decompression backend for laspy
    rasterio   GeoTIFF metadata, decimated statistics, DSM/DTM resampling
    tifffile   minimal GeoTIFF fallback when rasterio is unavailable
    pillow     JPEG EXIF (camera model, DateTimeOriginal)
    pyproj     units of a coordinate system, and of one named only by EPSG code

Units: scale, offset, pixel size and bounds are reported in the file's own
units.  Beside them, "units" says what that unit is for the ground and for
height and where that was found: stated in the file, looked up from an EPSG
code, assumed (a file that states no vertical system is taken to measure
height in its ground unit) or unknown.  scale_m, offset_m, pixel_size_m,
points per m2 and hectares are filled only where the unit is known.  A file
with no coordinate system reports none of them.

Run from the folder that holds this file, with a Python 3.12 venv at ./venv
(from a repository checkout the file is farm/tools/inventory_pointclouds.py):
    venv/bin/python inventory_pointclouds.py ROOT [--out OUTDIR] [--sample N]
    venv/bin/python inventory_pointclouds.py --selftest

--selftest builds a synthetic project tree under testdata/selftest/ (PIX4Dmatic,
PIX4Dmapper, OpenDroneMap and RealityCapture style folders; DSM/DTM GeoTIFFs
with synthetic tree bumps, one of them with a DSM finer than its DTM; LAS 1.4
files with RGB and GPS time encoding known dates, one of 250,000 points with
unset GPS times; an LAZ copy when lazrs is available; JPEGs with EXIF
DateTimeOriginal), inventories it, and asserts the reported dates, classes,
GSD, bounds and CHM statistics against the known values; it exits nonzero on
any mismatch.  Note: per the LAS 1.4 spec, point format 6 carries no RGB field
(RGB requires formats 7, 8 or 10), so the selftest RGB+GPS file is point
format 7; the tool itself reads formats 0-10.

All coordinates used in code, test data and docs are obviously synthetic
round numbers in a projected CRS (e.g. easting 250000, northing 3500000);
no real place names appear.  Nothing here talks to external services.

GPS time: each cloud's valid times decide how they are read.  Standard GPS
time (seconds since 1980-01-06 00:00:00) is converted to UTC with a fixed
GPS-UTC leap-second offset of 18 s (valid since 2017-01-01).  Times all
above 1,000,000,000 are standard GPS time, not shifted, and their note says
that Unix time would put the flight ten years earlier; times at or below
it, not all inside one week, are adjusted standard GPS time as the LAS
standard says, and 1,000,000,000 s is added first, so a negative time is a
flight before 2011-09-14 and not a missing one.  Valid GPS times of which
at least 99% lie inside the first week are GPS week time: they name no week,
so the date is unknown and the report says so, and it says how many times
lay outside the week.  The header's GPS time bit is used only
where the times leave the reading open, and a disagreement is noted.  Times
above and below 1,000,000,000 in one cloud give no date, nor does a date
more than one day later than today.  Dates from GPS time are UTC; a photo
date is the camera's clock, so a GPS date one day from a photo date is
shown by the photo date and kept in the JSON as UTC.
"""

from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import shutil
import struct
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import numpy as np

# ---------------------------------------------------------------------------
# Optional dependencies.  Each one degrades gracefully when missing.
# ---------------------------------------------------------------------------

VERSIONS: dict[str, Any] = {}
MISSING: dict[str, str] = {}


def _try_import(name: str, attr: str = "__version__") -> Any:
    try:
        mod = __import__(name)
        VERSIONS[name] = getattr(mod, attr, "unknown")
        return mod
    except Exception as exc:  # pragma: no cover - depends on environment
        VERSIONS[name] = None
        MISSING[name] = str(exc)
        return None


laspy = _try_import("laspy")
lazrs = _try_import("lazrs")
rasterio = _try_import("rasterio")
tifffile = _try_import("tifffile")
pil_image = None
try:
    from PIL import Image as pil_image  # type: ignore[no-redef]
    VERSIONS["pillow"] = getattr(pil_image, "__version__", "unknown")
except Exception as exc:
    VERSIONS["pillow"] = None
    MISSING["pillow"] = str(exc)

pyproj = _try_import("pyproj")

# ---------------------------------------------------------------------------
# Constants
# ---------------------------------------------------------------------------

GPS_EPOCH = dt.datetime(1980, 1, 6, 0, 0, 0)
GPS_MINUS_UTC_S = 18  # leap seconds since 2017-01-01; stated in every output
GPS_WEEK_SECONDS = 604_800  # valid GPS times all inside one week are week time, which names no week
GPS_SHIFT_S = 1_000_000_000  # adjusted standard GPS time, what the LAS standard says bit 0 = 1 names, is this far below standard GPS time
GPS_WEEK_SHARE_PER_CENT = 99  # this share of the valid times inside the first GPS week is week time, stray times and the header's bit notwithstanding
GPS_NEGATIVE_SHARE_PER_CENT = 1  # negative times, this share of the valid times or more, leave a cloud undecided when the header's bit says week time
GPS_DATE_GRACE_DAYS = 1  # a date at most this far past today may be a flight in progress; one later is no flight date

POINT_EXTS = {".las", ".laz", ".ply"}
RASTER_EXTS = {".tif", ".tiff"}
IMAGE_EXTS = {".jpg", ".jpeg"}

DEFAULT_SAMPLE = 200_000
MAX_SAMPLE = 5_000_000  # memory bound: ~5M points * ~50 B ≈ 250 MB
STATS_TARGET_CELLS = 1_000_000  # decimated raster read cap (per band)
CHM_TARGET_CELLS = 262_144  # 512x512 working grid for the CHM
MIN_SHARED_GROUND_SHARE = 0.05  # a DTM sharing less of the DSM's ground than this is not paired with it
FULL_SHARED_GROUND_SHARE = 0.95  # from this share on, a pair's own area may stand for the project's

MAPPER_SUBDIRS = {"1_data", "1_initial", "2_densification", "3_dsm_mosaic", "4_indices"}
ODM_SUBDIRS = {"odm_filterpoints", "odm_meshing", "odm_texturing", "odm_orthophoto",
               "odm_dem", "odm_georeferencing", "odm_report", "odm_gdal"}
MATIC_TOKENS = ("orthomosaic", "transparent_reflectance")
PROJECT_FILES = {".p4m", ".p4d", ".rcp", ".rcproj"}

ASPRS_CLASS_NAMES = {
    0: "never_classified",
    1: "unclassified",
    2: "ground",
    3: "low_vegetation",
    4: "medium_vegetation",
    5: "high_vegetation",
    6: "building",
    7: "noise",
    9: "water",
    17: "bridge_deck",
}


def gps_seconds_to_utc(t: float) -> dt.datetime:
    """Standard GPS time (seconds since 1980-01-06, the billion taken off already)
    -> UTC datetime (fixed 18 s offset)."""
    return GPS_EPOCH + dt.timedelta(seconds=float(t) - GPS_MINUS_UTC_S)


def rnd(x: Any) -> Any:
    """Round a number for display/JSON; pass through non-numbers."""
    if isinstance(x, (int, np.integer)) and not isinstance(x, bool):
        return int(x)
    try:
        return round(float(x), 6)
    except (TypeError, ValueError):
        return x


def rnd_fine(x: Any) -> Any:
    """Round a converted size to twelve significant digits: a millimetre scale
    kept to six decimal places would lose its own fourth digit."""
    try:
        return float("%.12g" % float(x))
    except (TypeError, ValueError):
        return x


# ---------------------------------------------------------------------------
# Project discovery
# ---------------------------------------------------------------------------


class Project:
    def __init__(self, key: str, kind: str, root: Path):
        self.key = key
        self.kind = kind  # pix4dmatic | pix4dmapper | opendronemap | realityscan | loose
        self.root = root
        self.files: list[Path] = []


def raster_role(name: str) -> str:
    n = name.lower()
    if "transparent_reflectance" in n:
        return "reflectance"
    if "dsm" in n and "ortho" not in n:
        return "dsm"
    if "dtm" in n:
        return "dtm"
    if "ortho" in n:
        return "orthophoto"
    return "raster"


def classify_dir(dirpath: Path, subdir_names: set[str], files: list[Path]) -> str | None:
    """Case-insensitive, tolerant project detection at one directory level."""
    low_dirs = {s.lower() for s in subdir_names}
    file_exts = {f.suffix.lower() for f in files}
    file_lows = [f.name.lower() for f in files]
    dirkey = re.sub(r"[ _\-]", "", dirpath.name.lower())
    # A project file names the product outright.  PIX4Dmatic also keeps its
    # images in "1_data", so the folder-name test alone cannot tell the two.
    if ".p4m" in file_exts:
        return "pix4dmatic"
    if ".p4d" in file_exts:
        return "pix4dmapper"
    if (
        "realityscan" in dirkey
        or "realitycapture" in dirkey
        or any("realityscan" in n or "realitycapture" in n for n in file_lows)
        or file_exts & {".rcp", ".rcproj"}
    ):
        return "realityscan"
    if low_dirs & MAPPER_SUBDIRS:
        return "pix4dmapper"
    if low_dirs & ODM_SUBDIRS:
        return "opendronemap"
    if any(tok in n for n in file_lows for tok in MATIC_TOKENS) or "matic" in dirkey:
        return "pix4dmatic"
    return None


def scan_projects(root: Path) -> list[Project]:
    """One os.walk pass; the deepest classified directory owns its whole subtree.

    Inside a project, a nested folder is a project of its own only when it
    holds a project file.  PIX4D writes "orthomosaic.tif" into a flight's own
    results folder, and that folder must stay with its flight.
    """
    projects: dict[str, Project] = {}
    loose: dict[str, Project] = {}
    root = root.resolve()

    for dirpath, dirnames, filenames in os.walk(root):
        dp = Path(dirpath)

        # The deepest classified ancestor owns a folder that is not a project
        # of its own; a project file nested in another one starts a new
        # project, so two flights are never merged into one row.
        owner: Project | None = None
        for p in projects.values():
            if (dp == p.root or p.root in dp.parents) and (
                owner is None or len(p.root.parts) > len(owner.root.parts)
            ):
                owner = p

        files_here = [Path(f) for f in filenames]
        kind = classify_dir(dp, set(dirnames), files_here)
        # An OpenDroneMap project file is named project.json, which has no
        # suffix of its own in PROJECT_FILES, so it is named here as well.
        starts_own_project = any(
            f.suffix.lower() in PROJECT_FILES or f.name.lower() == "project.json"
            for f in files_here
        )
        if kind is not None and owner is not None and not starts_own_project:
            kind = None
        if kind is not None:
            owner = Project(str(dp.relative_to(root)), kind, dp)
            projects[str(dp)] = owner

        if owner is not None:
            owner.files.extend(dp / f for f in filenames)
        else:
            for f in filenames:
                lp = dp / f
                gkey = str(dp.relative_to(root))
                loose.setdefault(gkey, Project(gkey, "loose", dp)).files.append(lp)

    result = sorted(projects.values(), key=lambda p: p.key)
    for g in sorted(loose.values(), key=lambda p: p.key):
        if any(f.suffix.lower() in POINT_EXTS | RASTER_EXTS | IMAGE_EXTS for f in g.files):
            g.key = g.key + " (loose)"
            result.append(g)
    return result


# ---------------------------------------------------------------------------
# LAS / LAZ reading (laspy), bounded memory
# ---------------------------------------------------------------------------


class Reservoir:
    """Exact uniform sample (Algorithm R, vectorized per chunk)."""

    def __init__(self, names: dict[str, Any], capacity: int, rng: np.random.Generator):
        self.buf = {n: np.empty(capacity, dtype=d) for n, d in names.items()}
        self.capacity = capacity
        self.seen = 0
        self.rng = rng

    def add_chunk(self, vals: dict[str, np.ndarray]) -> None:
        m = len(next(iter(vals.values())))
        if m == 0:
            return
        # Fill the free slots first.  Algorithm R's replacement step is only
        # valid once every slot holds a real element; a chunk smaller than the
        # capacity must not leave uninitialized slots behind.
        start = 0
        free = self.capacity - self.seen
        if free > 0:
            take = min(free, m)
            for n, a in self.buf.items():
                a[self.seen:self.seen + take] = vals[n][:take]
            self.seen += take
            start = take
            if start >= m:
                return
        rest = m - start
        thresholds = self.seen + np.arange(1, rest + 1, dtype=np.int64)
        r = self.rng.integers(0, thresholds)  # uniform in [0, seen+i)
        sel = r < self.capacity
        if sel.any():
            idx = r[sel]
            for n, a in self.buf.items():
                a[idx] = vals[n][start:][sel]
        self.seen += rest

    def arrays(self) -> tuple[dict[str, np.ndarray], int]:
        k = min(self.seen, self.capacity)
        return {n: a[:k] for n, a in self.buf.items()}, k


def wkt_summary(wkt: str, source: str) -> dict[str, Any]:
    definitions = wkt_definitions(wkt)
    if definitions:
        epsg = clause_epsg(definitions[0])
        if epsg:
            return {"epsg": epsg, "source": source}
    short = wkt[:160] + ("..." if len(wkt) > 160 else "")
    return {"wkt": short, "source": source}


GEOTIFF_KEY_KINDS = ((3072, "projected"), (2048, "geographic"))


def _keyed_crs(found: dict[int, int]) -> dict[str, Any] | None:
    """Turn the EPSG codes found in a GeoTIFF keys record into a CRS answer.

    A file can carry both a geographic key and a projected one, and a
    projected cloud such as UTM must not be reported by its latitude and
    longitude code, so the projected key wins.
    """
    for key_id, kind in GEOTIFF_KEY_KINDS:
        if found.get(key_id) and found[key_id] != 32767:
            return {"epsg": int(found[key_id]), "source": "GeoTIFF keys VLR (%s)" % kind}
    return None


def geotiff_keys(raw: Any) -> dict[int, int]:
    """{key id: value} of the short-value entries of a GeoTIFF keys record
    (TIFF tag 34735), read by hand.  A key stored twice keeps its first value.

    Returns {} for anything malformed, so a bad record costs the CRS only.
    """
    if callable(raw):
        try:
            raw = raw()
        except Exception:
            return {}
    if not isinstance(raw, (bytes, bytearray)):
        return {}
    raw = bytes(raw)
    try:
        found: dict[int, int] = {}
        n_keys = min(int.from_bytes(raw[6:8], "little"), max(0, (len(raw) - 8) // 8))
        for i in range(n_keys):
            key_id, loc, _cnt, value = struct.unpack_from("<HHHH", raw, 8 + 8 * i)
            if loc == 0 and value:
                found.setdefault(key_id, value)
    except (struct.error, ValueError, IndexError):
        return {}
    return found


def geotiff_keys_crs(raw: Any) -> dict[str, Any] | None:
    """EPSG code from a GeoTIFF keys record (TIFF tag 34735), read by hand.

    Returns None for anything malformed, so a bad record costs the CRS only.
    """
    return _keyed_crs(geotiff_keys(raw))


def geotiff_keys_of_file(path: Path) -> dict[int, int]:
    """The GeoTIFF keys of a TIFF's first page, read with tifffile; {} without it."""
    if tifffile is None:
        return {}
    try:
        with tifffile.TiffFile(str(path)) as tf:
            tag = tf.pages[0].tags.get("GeoKeyDirectoryTag")
            if tag is None:
                return {}
            vals = tuple(int(v) for v in tag.value)
            return geotiff_keys(struct.pack("<%dH" % len(vals), *vals))
    except Exception:
        return {}


# ---------------------------------------------------------------------------
# Linear units: how many metres one file unit is, sideways and in height
# ---------------------------------------------------------------------------
# A unit record never guesses silently.  `kind` says where its number came from:
#   "stated"     the file itself names the unit, by name and size or by unit code
#   "looked up"  the file names a coordinate system by code and a lookup gave its unit
#   "assumed"    the file states no vertical coordinate system, so heights are taken
#                to be in the horizontal unit, the usual convention for drone outputs
#   "unknown"    nothing says, and there is no convention to fall back on
#   "angular"    the coordinate system is in degrees, so it holds no distances
#   "conflict"   the file states a linear unit beside an EPSG code whose unit is
#                another, so the file disagrees with itself and nothing says which is right
#   "declared_unknown"  the file declares a unit or a system the tool cannot read, such
#                as a unit code that is not in its table; `unit_code` names such a code
# `to_m` is metres per file unit, or None when that is not known.

UNKNOWN_UNIT: dict[str, Any] = {"name": None, "to_m": None, "source": "unknown", "kind": "unknown"}

GEOTIFF_KEY_PROJECTED_UNIT = 3076  # ProjLinearUnitGeoKey
GEOTIFF_KEY_VERTICAL_UNIT = 4099  # VerticalUnitsGeoKey
GEOTIFF_KEY_VERTICAL_CRS = 4096  # VerticalCSTypeGeoKey
GEOTIFF_KEY_VERTICAL_DATUM = 4098  # VerticalDatumGeoKey
# EPSG unit codes a GeoTIFF keys record names for a linear unit.
GEOTIFF_UNIT_CODES = {9001: ("metre", 1.0), 9002: ("foot", 0.3048), 9003: ("US survey foot", 0.30480060960121924)}
GEOTIFF_KEY_USER_DEFINED = 32767  # a key value that names nothing of the tool's own
UNIT_SAME_SHARE = 2e-7  # sizes this close are the same unit: real files round the US survey foot to 0.30480061
ANGULAR_UNITS = {"degree", "degree (supplier to define representation)", "arc-degree", "arc-minute", "arc-second",
                 "grad", "gon", "radian", "rad"}
UNNAMED_UNITS = {"", "unnamed", "unknown", "unitless", "not applicable"}
# Units named without a size (by GDAL or a unit code), lower case: metres per unit.
UNIT_NAMES = {
    "metre": 1.0, "meter": 1.0, "m": 1.0,
    "foot": 0.3048, "feet": 0.3048, "ft": 0.3048, "international foot": 0.3048,
    "us survey foot": 0.30480060960121924, "u.s. survey foot": 0.30480060960121924,
    "us survey feet": 0.30480060960121924, "ftus": 0.30480060960121924,
    "us-ft": 0.30480060960121924,
    "kilometre": 1000.0, "kilometer": 1000.0, "centimetre": 0.01, "centimeter": 0.01,
    "millimetre": 0.001, "millimeter": 0.001,
}
_WKT_TOKEN = re.compile(r'"(?:[^"]|"")*"|(?P<key>[A-Z][A-Z0-9_]*)\s*[\[(]|(?P<close>[\])])', re.I)
_WKT_UNIT_CLAUSE = re.compile(r'^(?:LENGTHUNIT|ANGLEUNIT|UNIT)\s*[\[(]\s*"([^"]*)"\s*,\s*([-+0-9.eE]+)', re.I)
_EPSG_IN_WKT = re.compile(r'^(?:AUTHORITY|ID)\s*[\[(]\s*"EPSG"\s*,\s*"?(\d+)', re.I)
_VERTICAL_CLAUSES = {"VERT_CS", "VERTCS", "VERTCRS", "VERTICALCRS"}
_COMPOUND_CLAUSES = {"COMPD_CS", "COMPOUNDCRS"}


@dataclass
class WktClause:
    key: str
    text: str
    children: list[WktClause]


def wkt_definitions(wkt: str) -> list[WktClause]:
    """Keep structural children so base ellipsoid and parameter units stay separate."""
    roots: list[WktClause] = []
    stack: list[tuple[str, int, list[WktClause]]] = []
    for token in _WKT_TOKEN.finditer(wkt):
        key = token.group("key")
        if key is not None:
            stack.append((key.upper(), token.start(), []))
        elif token.group("close"):
            if not stack:
                return []
            name, start, children = stack.pop()
            clause = WktClause(name, wkt[start:token.end()], children)
            (stack[-1][2] if stack else roots).append(clause)
    return roots if not stack else []


def coordinate_parts(wkt: str) -> tuple[WktClause | None, WktClause | None]:
    roots = wkt_definitions(wkt)
    if len(roots) == 1 and roots[0].key in _COMPOUND_CLAUSES:
        roots = roots[0].children
    if len(roots) == 1 and roots[0].key == "BOUNDCRS":
        source = next((node for node in roots[0].children if node.key == "SOURCECRS"), None)
        if source is not None:
            return coordinate_parts(source.children[0].text) if source.children else (None, None)
    horizontal = next((node for node in roots if node.key not in _VERTICAL_CLAUSES | {"ID", "AUTHORITY"}), None)
    vertical = next((node for node in roots if node.key in _VERTICAL_CLAUSES), None)
    return horizontal, vertical


def clause_epsg(clause: WktClause) -> int | None:
    for child in clause.children:
        found = _EPSG_IN_WKT.match(child.text)
        if found:
            return int(found.group(1))
    return None


def clause_unit(clause: WktClause, source: str, axis: int = 0) -> dict[str, Any] | None:
    axes = [child for child in clause.children if child.key == "AXIS"]
    children = (axes[axis].children if len(axes) > axis else []) + clause.children
    for child in children:
        unit = _WKT_UNIT_CLAUSE.match(child.text)
        if not unit:
            continue
        name, factor = unit.groups()
        if is_angular(name):
            return unit_record(name, None, source + " axis unit (angular)", "angular")
        try:
            linear = linear_unit(name, float(factor))
        except ValueError:
            continue
        if linear:
            return unit_record(*linear, source + " axis unit", "stated")
    return None


def unit_record(name: Any, to_m: Any, source: str, kind: str) -> dict[str, Any]:
    return {"name": name, "to_m": None if to_m is None else float(to_m), "source": source, "kind": kind}


def is_angular(name: Any) -> bool:
    return isinstance(name, str) and (name.strip().lower() in ANGULAR_UNITS or name.strip().lower().startswith("degree"))


def linear_unit(name: Any, factor: Any) -> tuple[str, float] | None:
    """(unit name, metres per unit) for a linear unit, or None when the unit is
    angular, unnamed or has no size.  An angular unit's number is radians per
    unit, so a degree must never pass for a length."""
    if not isinstance(name, str) or not name.strip():
        return None
    if isinstance(factor, bool) or not isinstance(factor, (int, float)) or not math.isfinite(factor) or factor <= 0:
        return None
    n = name.strip().lower()
    if is_angular(name) or n in UNNAMED_UNITS:
        return None
    return name.strip(), float(factor)


def _axis_unit(axis: Any) -> tuple[str, float] | None:
    return linear_unit(getattr(axis, "unit_name", None), getattr(axis, "unit_conversion_factor", None))


def units_from_pyproj_crs(crs: Any, source: str, kind: str = "stated") -> dict[str, dict[str, Any]] | None:
    """Units of a pyproj CRS by its axes: the first horizontal axis and, when the
    CRS has one, the vertical axis.  None when pyproj is missing or cannot read it."""
    if pyproj is None or crs is None:
        return None
    try:
        parts = list(crs.sub_crs_list) if crs.is_compound else [crs]
        vertical = next((p for p in parts if getattr(p, "is_vertical", False)), None)
        horizontal = next((p for p in parts if p is not vertical), None)
        out: dict[str, dict[str, Any]] = {"horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT)}
        if horizontal is not None:
            axes = list(horizontal.axis_info)
            got = _axis_unit(axes[0]) if axes else None
            if got:
                out["horizontal"] = unit_record(got[0], got[1], source + " (horizontal axis)", kind)
            elif axes and str(getattr(axes[0], "unit_name", "")).strip().lower() in ANGULAR_UNITS:
                out["horizontal"] = unit_record(axes[0].unit_name, None, source + " (angular axis)", "angular")
            if not crs.is_compound and len(axes) >= 3:  # a three-dimensional CRS: its third axis is a height
                got = _axis_unit(axes[2])
                if got:
                    out["vertical"] = unit_record(got[0], got[1], source + " (height axis)", kind)
        if vertical is not None:
            axes = list(vertical.axis_info)
            got = _axis_unit(axes[0]) if axes else None
            if got:
                out["vertical"] = unit_record(got[0], got[1], source + " (vertical axis)", kind)
        return out
    except Exception:
        return None


def units_from_epsg(epsg: Any, source: str = "EPSG code looked up with pyproj") -> dict[str, dict[str, Any]] | None:
    """Units of a coordinate system named only by an EPSG code.  Needs pyproj; a
    code alone does not say whether it is metres or feet."""
    if pyproj is None:
        return None
    try:
        crs = pyproj.CRS.from_epsg(int(epsg))
    except Exception:
        return None
    return units_from_pyproj_crs(crs, source, "looked up")


def _units_from_wkt_by_pyproj(wkt: Any, source: str, kind: str) -> dict[str, dict[str, Any]] | None:
    if pyproj is None or not isinstance(wkt, str) or not wkt.strip():
        return None
    try:
        crs = pyproj.CRS.from_wkt(wkt)
    except Exception:
        return None
    return units_from_pyproj_crs(crs, source, kind)


def units_from_wkt_text(wkt: str, source: str = "WKT") -> dict[str, dict[str, Any]] | None:
    """Read units from CRS axes, never from their ellipsoid or projection parameters."""
    out = _units_from_wkt_by_pyproj(wkt, source, "stated") or {
        "horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT),
    }
    horizontal, vertical = coordinate_parts(wkt)
    for key, clause in (("horizontal", horizontal), ("vertical", vertical)):
        if clause is None or out[key]["kind"] != "unknown":
            continue
        found = clause_unit(clause, source)
        if found is None:
            looked = units_from_epsg(clause_epsg(clause), source + " CRS authority")
            found = looked[key] if looked else None
        if found and found["kind"] != "unknown":
            out[key] = found
    for key, clause in (("horizontal", horizontal), ("vertical", vertical)):
        if clause is not None:
            out[key] = unit_beside_code(out[key], clause_epsg(clause), key)
    if vertical is not None and out["vertical"]["kind"] == "unknown":
        out["vertical"] = unit_record(None, None, source + " declares a vertical CRS", "declared_unknown")
    return out


def unit_beside_code(stated: dict[str, Any], code: Any, axis: str) -> dict[str, Any]:
    """A stated linear unit checked against the unit of the EPSG code beside it.

    A file that names a coordinate system by code and also states a linear unit
    agrees with itself only when the code's unit is the stated one.  Where they
    differ, a US survey foot against a metre or against an international foot,
    nothing in the file says which is right, so the unit is unknown: the record
    keeps what was stated and what the code says under `stated`, `epsg` and
    `code_unit`.  Two sizes within UNIT_SAME_SHARE of each other are the same
    unit: real files round the US survey foot, and it is two parts in a million
    from the international foot.  Without pyproj, or for a code that cannot be
    looked up, the code's unit is not known: the stated unit is kept, with
    `epsg_unit_checked` False beside it.  A record that agrees, or has no code
    or no stated unit, is given back as it came.
    """
    if not code or stated.get("kind") != "stated" or not stated.get("to_m"):
        return stated
    looked = units_from_epsg(code, "EPSG code looked up with pyproj")
    code_unit = (looked or {}).get(axis) or {}
    if not code_unit.get("to_m"):
        return dict(stated, epsg=int(code), epsg_unit_checked=False)
    if abs(code_unit["to_m"] - stated["to_m"]) <= UNIT_SAME_SHARE * code_unit["to_m"]:
        return stated
    return {"name": None, "to_m": None, "source": stated["source"], "kind": "conflict",
            "stated": stated["name"], "epsg": int(code), "code_unit": code_unit["name"]}


def unit_conflict_note(rel: str, units: dict[str, dict[str, Any]] | None) -> str | None:
    """A plain note for a file whose units cannot be trusted, saying what that
    leaves unknown: the heights alone, the ground alone, or both.  None when
    the file's units are sound.  Two things are named: a stated unit that
    contradicts the EPSG code beside it (the file, the code and both units), and
    a unit code that is not in the tool's table."""
    units = units or {}
    at_odds = {axis: unit for axis, unit in units.items() if unit.get("kind") == "conflict"}
    unreadable = {axis: unit for axis, unit in units.items() if unit.get("unit_code")}
    if not at_odds and not unreadable:
        return None
    said: list[str] = []
    if at_odds:
        found = ["its %s unit is %s but its EPSG code %d is in %s" % (
            "ground" if axis == "horizontal" else "height", unit["stated"], unit["epsg"], unit["code_unit"])
            for axis, unit in at_odds.items()]
        said.append("%s disagrees with itself: %s, %s" % (rel, " and ".join(found), _what_is_unknown(at_odds, units)))
    if unreadable:
        keyed = ["its %s unit as EPSG %d" % ("ground" if axis == "horizontal" else "height", unit["unit_code"])
                 for axis, unit in unreadable.items()]
        said.append("%s states %s, which %s not a unit this tool knows, so %s" % (
            rel, " and ".join(keyed), "are" if len(keyed) > 1 else "is", _what_is_unknown(unreadable, units)))
    return "; ".join(said)


def _what_is_unknown(at_odds: dict[str, Any], units: dict[str, Any] | None) -> str:
    """The close of a unit note: what the axes at odds leave unknown.  `units` is
    the file's whole pair of records, so the other axis is asked whether its unit
    is known on its own before anything is said not to be in doubt."""
    ground = (units or {}).get("horizontal") or {}
    heights = (units or {}).get("vertical") or {}
    if len(at_odds) == 2:
        return "both its units are unknown and nothing from it is given in metres"
    if "horizontal" in at_odds:
        # without a ground unit no area, density or ground resolution is metred
        said = "its ground unit is unknown and no hectares, density or ground resolution from it are given in metres"
        if heights.get("kind") in {"unknown", "assumed"}:
            # the file states no vertical system, so its heights were to be in the ground unit
            return said + "; its heights were to be in the ground unit, so they are not given in metres either"
        return said
    said = "its height unit is unknown and its heights are not given in metres"
    if ground.get("to_m"):
        return said + "; its ground unit is not in doubt"
    if ground.get("kind") == "angular":
        return said + "; its ground is in degrees, so nothing else from it is given in metres"
    return said + "; its ground unit is unknown as well, so nothing from it is given in metres"


def units_from_geotiff_keys(keys: dict[int, int], source: str = "GeoTIFF keys") -> dict[str, dict[str, Any]] | None:
    """Units a GeoTIFF keys record names: unit codes outright, or a coordinate
    system code that needs a lookup.  None when it names none.

    A unit code that is there but not in the table is the file's own word all
    the same: that unit is unknown, with `unit_code` for the note, and the
    system code keyed beside it is not asked.  pyproj cannot say what such a
    code is: it knows coordinate systems, whose codes share the numbers.  The
    user-defined value and 0 are no unit statement and change nothing.
    """
    if not keys:
        return None
    out: dict[str, dict[str, Any]] = {"horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT)}
    code = keys.get(GEOTIFF_KEY_PROJECTED_UNIT)
    if code in GEOTIFF_UNIT_CODES:
        name, to_m = GEOTIFF_UNIT_CODES[code]
        out["horizontal"] = unit_record(name, to_m, "%s: ProjLinearUnitGeoKey %d" % (source, code), "stated")
    code = keys.get(GEOTIFF_KEY_VERTICAL_UNIT)
    if code in GEOTIFF_UNIT_CODES:
        name, to_m = GEOTIFF_UNIT_CODES[code]
        out["vertical"] = unit_record(name, to_m, "%s: VerticalUnitsGeoKey %d" % (source, code), "stated")
    for axis, key_id, label in (("horizontal", GEOTIFF_KEY_PROJECTED_UNIT, "ProjLinearUnitGeoKey"),
                                ("vertical", GEOTIFF_KEY_VERTICAL_UNIT, "VerticalUnitsGeoKey")):
        code = keys.get(key_id)
        if code and code != GEOTIFF_KEY_USER_DEFINED and code not in GEOTIFF_UNIT_CODES:
            out[axis] = dict(unit_record(None, None, "%s: %s %d is not a unit this tool knows" % (source, label, code),
                                         "declared_unknown"), unit_code=int(code))
    for key_id, which, label in ((3072, "horizontal", "ProjectedCSTypeGeoKey"), (4096, "vertical", "VerticalCSTypeGeoKey"),
                                 (2048, "horizontal", "GeographicTypeGeoKey")):
        if out[which]["to_m"] is not None or "unit_code" in out[which] or not keys.get(key_id):
            continue
        looked = units_from_epsg(keys[key_id], "%s: %s %d looked up with pyproj" % (source, label, keys[key_id]))
        if looked and (looked[which]["to_m"] or looked[which]["kind"] == "angular"):
            out[which] = looked[which]
    # A unit keyed outright is checked against the unit of the system keyed beside it.
    for axis, key_id in (("horizontal", 3072), ("vertical", GEOTIFF_KEY_VERTICAL_CRS)):
        if keys.get(key_id) and keys[key_id] != 32767:
            out[axis] = unit_beside_code(out[axis], keys[key_id], axis)
    if (keys.get(GEOTIFF_KEY_VERTICAL_CRS) or keys.get(GEOTIFF_KEY_VERTICAL_DATUM)
            or keys.get(GEOTIFF_KEY_VERTICAL_UNIT)) and out["vertical"]["kind"] == "unknown":
        out["vertical"] = unit_record(None, None, source + " declares a vertical CRS", "declared_unknown")
    return out


def with_height_convention(units: dict[str, dict[str, Any]] | None) -> dict[str, dict[str, Any]]:
    """A complete pair of unit records.  A file that states no vertical coordinate
    system gets its heights in the horizontal unit, and the record says that this
    was assumed rather than stated."""
    out: dict[str, dict[str, Any]] = {"horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT)}
    for key in out:
        got = (units or {}).get(key)
        if got and (got.get("to_m") or got.get("kind") in {"angular", "declared_unknown", "conflict"}):
            out[key] = dict(got)
    horizontal = out["horizontal"]
    if out["vertical"]["kind"] == "unknown" and horizontal["to_m"]:
        out["vertical"] = {
            "name": horizontal["name"], "to_m": horizontal["to_m"], "kind": "assumed",
            "source": "assumed to be the horizontal unit: the file states no vertical coordinate system",
        }
    return out


def horizontal_key(crs: Any) -> str | None:
    """Comparable identity of the horizontal CRS, independent of elevation units."""
    if crs is None:
        return None
    try:
        horizontal, _ = coordinate_parts(crs.to_wkt())
        if horizontal is not None:
            epsg = clause_epsg(horizontal)
            return f"EPSG:{epsg}" if epsg else horizontal.text
    except Exception:
        pass
    return None


def vertical_key(crs: Any, path: Path | None = None) -> str | None:
    """Datum identity only. Equivalent feet/metre vertical CRSes share a datum."""
    vertical = coordinate_parts(crs.to_wkt())[1] if crs is not None else None
    if vertical is None and path is not None:
        keys = geotiff_keys_of_file(path)
        datum = keys.get(GEOTIFF_KEY_VERTICAL_DATUM)
        if datum and datum != 32767:
            return f"vertical datum EPSG:{datum}"
        epsg = keys.get(GEOTIFF_KEY_VERTICAL_CRS)
        if epsg and epsg != 32767:
            try:
                vertical = coordinate_parts(rasterio.crs.CRS.from_epsg(epsg).to_wkt())[1]
            except Exception:
                return f"vertical CRS EPSG:{epsg}"
        elif epsg or datum:
            return "unresolved user-defined vertical CRS"
    if vertical is None:
        horizontal = coordinate_parts(crs.to_wkt())[0] if crs is not None else None
        if horizontal is None or sum(node.key == "AXIS" for node in horizontal.children) < 3:
            return None
        return "three-dimensional CRS: " + horizontal.text
    for node in vertical.children:
        if node.key not in {"VDATUM", "VERT_DATUM", "VERTICALDATUM", "VERTICALREFERENCEFRAME"}:
            continue
        epsg = clause_epsg(node)
        if epsg:
            return f"vertical datum EPSG:{epsg}"
        name = re.search(r'"((?:[^"]|"")*)"', node.text)
        if name:
            return "vertical datum: " + re.sub(r"[\W_]+", "", name.group(1).lower())
    return "vertical CRS: " + vertical.text


def compatible_heights(left: str | None, right: str | None) -> bool:
    return left == right and left != "unresolved user-defined vertical CRS"


def horizontal_crs(crs: Any) -> Any:
    horizontal, vertical = coordinate_parts(crs.to_wkt())
    return rasterio.crs.CRS.from_wkt(horizontal.text) if horizontal is not None and vertical else crs


def _vlr_crs(vlr: Any, wkt_cls: Any) -> dict[str, Any] | None:
    """The CRS one VLR names, or None.  Never raises: a record the tool cannot
    read costs the CRS, not the rest of the point cloud's facts.

    A record that names units carries them under "_units", whether or not it
    names a coordinate system; las_crs() strips that private key.
    """
    known_wkt = wkt_cls is not None and isinstance(vlr, wkt_cls)
    name_desc = (type(vlr).__name__ + " " + str(getattr(vlr, "description", "") or "")).lower()
    if known_wkt or "wkt" in name_desc:
        for attr in ("string", "wkt", "wkt_string"):
            s = getattr(vlr, attr, None)
            if isinstance(s, bytes):
                s = s.decode("utf-8", "replace")
            if isinstance(s, str) and s:
                got = wkt_summary(s, "WKT VLR")
                got["_units"] = units_from_wkt_text(s, "WKT VLR")
                return got
    if "epsg" in name_desc:
        for attr in ("codes", "epsg", "epsg_codes", "code"):
            val = getattr(vlr, attr, None)
            if val:
                code = val[0] if isinstance(val, (list, tuple)) else val
                try:
                    code = int(code)
                except (TypeError, ValueError):
                    continue
                return {"epsg": code, "source": "EPSG VLR", "_units": units_from_epsg(code, "EPSG VLR %d" % code)}
    # A GeoTIFF keys VLR (record id 34735) is read by hand, so no pyproj is
    # needed for the usual case: a projected CRS given as an EPSG code.
    keys = getattr(vlr, "geo_keys", None) or []
    found: dict[int, int] = {}
    for key in keys:
        key_id = int(getattr(key, "id", 0) or 0)
        if key_id in (2048, 3072, GEOTIFF_KEY_PROJECTED_UNIT, GEOTIFF_KEY_VERTICAL_CRS,
                      GEOTIFF_KEY_VERTICAL_DATUM, GEOTIFF_KEY_VERTICAL_UNIT) and int(
            getattr(key, "tiff_tag_location", -1) or 0
        ) == 0 and int(getattr(key, "value_offset", 0) or 0):
            found.setdefault(key_id, int(key.value_offset))
    got = _keyed_crs(found)
    if got:
        got["_units"] = units_from_geotiff_keys(found, "GeoTIFF keys VLR")
        return got
    if getattr(vlr, "record_id", None) == 34735 or "geotiff" in name_desc:
        found = geotiff_keys(getattr(vlr, "record_data", None))
        got = _keyed_crs(found)
        units = units_from_geotiff_keys(found, "GeoTIFF keys VLR")
        if units:
            result = got or {}
            result["_units"] = units
            return result
        if got:
            return got
    return None


def _public_crs(got: dict[str, Any] | None) -> dict[str, Any] | None:
    public = {k: v for k, v in (got or {}).items() if not k.startswith("_")}
    return public or None


def las_crs(header: Any) -> dict[str, Any] | None:
    """EPSG code or WKT summary from VLRs (no pyproj needed); pyproj fallback.

    Never raises, so an odd coordinate record cannot cost the other facts
    of a point cloud.
    """
    wkt_cls: Any = None
    try:
        from laspy.vlrs.known import WktCoordinateSystemVlr as wkt_cls
    except Exception:
        pass

    vlrs = list(getattr(header, "vlrs", []) or [])
    vlrs += list(getattr(header, "evlrs", []) or [])
    for vlr in vlrs:
        try:
            got = _vlr_crs(vlr, wkt_cls)
        except Exception:
            got = None
        if _public_crs(got):
            return _public_crs(got)

    if pyproj is not None:
        try:
            crs = header.parse_crs()
            if crs is not None:
                epsg = crs.to_epsg()
                if epsg:
                    return {"epsg": int(epsg), "source": "header via pyproj"}
                return wkt_summary(crs.to_wkt(), "header via pyproj")
        except Exception:
            pass
    return None


def _usable(units: dict[str, dict[str, Any]] | None) -> bool:
    # A unit code the tool cannot read counts: the file did say something, and a
    # later record or a lookup must not quietly replace it with metres.
    return bool(units) and any(
        u.get("to_m") or u.get("kind") in {"angular", "conflict"} or "unit_code" in u for u in units.values()
    )


def las_units(header: Any) -> dict[str, dict[str, Any]]:
    """Horizontal and vertical units of a LAS header, from the same records its
    coordinate system comes from.  Never raises; what nothing states stays unknown."""
    wkt_cls: Any = None
    try:
        from laspy.vlrs.known import WktCoordinateSystemVlr as wkt_cls
    except Exception:
        pass
    vlrs = list(getattr(header, "vlrs", []) or [])
    vlrs += list(getattr(header, "evlrs", []) or [])
    for vlr in vlrs:
        try:
            got = _vlr_crs(vlr, wkt_cls)
        except Exception:
            got = None
        if got and _usable(got.get("_units")):
            return with_height_convention(got["_units"])
    if pyproj is not None:
        try:
            crs = header.parse_crs()
            if crs is not None:
                return with_height_convention(units_from_pyproj_crs(crs, "header via pyproj", "looked up"))
        except Exception:
            pass
    return with_height_convention(None)


def histogram_and_summary(cls: np.ndarray) -> tuple[dict[str, int], str]:
    if cls.size == 0:
        return {}, ""
    counts = np.bincount(cls.astype(np.int64))
    hist = {str(int(k)): int(v) for k, v in enumerate(counts) if v}
    top = sorted(hist.items(), key=lambda kv: -kv[1])[:3]
    parts = []
    for code, cnt in top:
        name = ASPRS_CLASS_NAMES.get(int(code), "class_%d" % int(code))
        parts.append(f"{name}({code}) {cnt * 100.0 / cls.size:.1f}%")
    return hist, ", ".join(parts)


def valid_gps(gps: np.ndarray) -> np.ndarray:
    """Drop the LAS sentinel 0 (no GPS time) and any non-finite value.  A negative
    time is kept: adjusted standard GPS time is negative before 2011-09-14."""
    if gps.size == 0:
        return gps
    return gps[np.isfinite(gps) & (gps != 0)]


def header_says_week_time(header: Any) -> bool:
    """What a LAS header's GPS time type bit says: week time (bit clear) or
    standard GPS time (bit set)."""
    encoding = getattr(header, "global_encoding", 0)
    bit = getattr(encoding, "gps_time_type", None)
    if bit is None:  # an older laspy hands the field over as a plain integer
        bit = int(getattr(encoding, "value", encoding) or 0) & 1
    return not int(bit)


def gps_time_reading(gps: np.ndarray, header_week: bool, today: dt.date | None = None) -> dict[str, Any]:
    """How a cloud's valid GPS times are read, and the dates they give.

    The times decide; the header's bit (0 week time, 1 standard GPS time) is
    used only where they leave the reading open, because some writers leave it
    at 0 on standard time and some skip the LAS standard's billion.

    * at least GPS_WEEK_SHARE_PER_CENT per cent inside the first GPS week: week time,
      which names no week, so no date, whatever stray times and the header's bit say;
    * all above GPS_SHIFT_S: standard GPS time, not shifted.  Its date stands,
      and the note says that Unix time would put the flight ten years earlier;
    * all at or below it, and not week time: adjusted standard GPS time, as
      the LAS standard says, with GPS_SHIFT_S added.  This holds with the bit
      at 0 too, and the note says so, except when the times outside the week
      are all negative and are GPS_NEGATIVE_SHARE_PER_CENT per cent or more
      of the valid times: only the bit could vouch for them, so with the bit
      at 0 no date is given, and the note says how many are negative, that
      week time cannot be, and what the bit says;
    * some above and some below: no date, unless both readings give the same days.

    Inside the first GPS week a time beside later standard times looks like week
    time and is left out of the date, and the share is said.  With adjusted
    times it can also be a real time of 2011-09-14 to 21, so one within a day
    of another time is kept.

    A date more than GPS_DATE_GRACE_DAYS past today is no flight date: the
    times may be Unix time or damaged, and, where they were read as adjusted,
    standard GPS time of a flight before 2011-09-14 that was never shifted.
    No date is given then, and the Unix date is not guessed.

    Returns `type` (the value of gps_time_type: GPS week time, standard GPS
    time, or undecided where no reading can be made and no date is given),
    `reading` (plain words), `dates`, `note` (what the header's bit adds, and
    what was left out), `first_week_share` and `date_note` (the value of
    flight_date_note).
    """
    today = dt.date.today() if today is None else today
    out: dict[str, Any] = {"type": "standard GPS time", "reading": "", "dates": [], "note": "",
                           "first_week_share": None, "date_note": ""}
    first_week = (gps > 0) & (gps <= GPS_WEEK_SECONDS)
    rest = gps[~first_week]
    if not rest.size or 100 * int(first_week.sum()) >= GPS_WEEK_SHARE_PER_CENT * gps.size:
        # A few stray or damaged times must not turn week time into a date, whatever the header's bit says.
        out["type"] = "GPS week time"
        out["reading"] = "GPS week time: seconds inside one GPS week, which names no week"
        out["date_note"] = "date unknown: the GPS times are week time, which names no week"
        said: list[str] = []
        if rest.size:
            said.append("%d of the %d valid GPS times lie outside the first GPS week and are passed over as stray: "
                        "%d lie inside one week, so the times are week time" % (rest.size, gps.size, int(first_week.sum())))
        if not header_week:
            said.append("the header bit says standard GPS time, but %s lies inside one week, so the times are read as week time"
                        % ("every GPS time" if not rest.size else "nearly every GPS time"))
        out["note"] = "; ".join(said)
        return out

    def dated(shift: float) -> tuple[list[str], float | None, int]:
        """(dates with `shift` added, share of the valid times left out as week
        time or None, how many inside the first week were kept as real times)."""
        # A time inside the first week is a real standard time when another
        # valid time lies within a day of it; sorted, so each asks its neighbours.
        others = np.sort(rest)
        keep = np.zeros(int(first_week.sum()), bool)
        if keep.size:
            week = gps[first_week]
            at = np.searchsorted(others, week)
            low, high = others[np.clip(at - 1, 0, others.size - 1)], others[np.clip(at, 0, others.size - 1)]
            keep = np.minimum(np.abs(week - low), np.abs(high - week)) <= 86_400
        used = np.concatenate([rest, gps[first_week][keep]])
        dates = sorted({gps_seconds_to_utc(t + shift).date().isoformat() for t in used.tolist()})
        left = first_week.sum() - int(keep.sum())
        return dates, (float(left) / gps.size if left else None), int(keep.sum())

    billion = format(GPS_SHIFT_S, ",")
    utc = "dates from GPS time are UTC (%s)"

    def plain_note() -> None:
        # the bit at 0 on times past one week: the times are read anyway, and the note says so
        if header_week:
            note_bits.append("the header bit says GPS week time, but the GPS times do not all lie inside one week")

    above = rest > GPS_SHIFT_S
    note_bits: list[str] = []
    short = "standard GPS time"
    negatives = int((gps < 0).sum())
    if not above.any():
        if header_week and (rest < 0).all() and 100 * negatives >= gps.size * GPS_NEGATIVE_SHARE_PER_CENT:
            # The times outside the week are all negative, and they are a hundredth or more of
            # the valid times: only the header's bit could vouch for them, and it says week time.
            if negatives == gps.size:
                out["reading"] = "undecided: every GPS time is negative and the header's bit says week time"
                why = ("every GPS time is negative and the header's bit says week time: read as adjusted standard GPS "
                       "time they would fall before 2011-09-14, but nothing says they are that, so no date is given")
            else:
                out["reading"] = ("undecided: %d of the %d valid GPS times are negative, which week time cannot be, "
                                  "and the header's bit says week time" % (negatives, gps.size))
                why = ("%d of the %d valid GPS times are negative, which week time cannot be, and the header's bit says "
                       "week time: read as adjusted standard GPS time the negative ones would fall before 2011-09-14 and "
                       "the rest in the week that follows, but nothing says they are that, so no date is given" % (
                           negatives, gps.size))
            out["type"] = "undecided"
            out["note"], out["date_note"] = why, "date unknown: " + why
            return out
        short = "adjusted standard GPS time"
        out["reading"] = "adjusted standard GPS time, as the LAS standard says: %s s added" % billion
        out["dates"], out["first_week_share"], kept = dated(GPS_SHIFT_S)
        out["date_note"] = utc % ("adjusted standard GPS time plus %s s, minus %d s" % (billion, GPS_MINUS_UTC_S))
        if kept:
            # a time of 2011-09-14 to 21 looks like week time but lies beside the others
            note_bits.append("%d of the valid GPS times lie inside the first GPS week but within a day of the others, "
                             "so they were kept as adjusted times of September 2011" % kept)
        plain_note()
    elif above.all():
        out["reading"] = "standard GPS time, not shifted"
        out["dates"], out["first_week_share"], _ = dated(0.0)
        out["date_note"] = utc % ("standard GPS time minus %d s" % GPS_MINUS_UTC_S)
        # The times alone cannot tell GPS time from Unix time, which is about ten years behind it.
        out["note"] = ("if the software wrote Unix time instead of GPS time, the flight was about ten years earlier "
                       "than this date")
        plain_note()
    else:
        plain, shifted = dated(0.0)[0], dated(GPS_SHIFT_S)[0]
        if plain != shifted:
            out["reading"] = "undecided: the GPS times lie above and below %s, shifted and not shifted" % billion
            why = ("%d of the valid GPS times are above %s and %d at or below it, so they are not all shifted or all "
                   "not shifted: read not shifted they give %s, adjusted %s, so no date is given" % (
                       int(above.sum()), billion, int((~above).sum()),
                       ", ".join(plain) or "no day", ", ".join(shifted) or "no day"))
            plain_note()
            out["type"] = "undecided"
            out["note"], out["date_note"] = "; ".join(filter(None, note_bits + [why])), "date unknown: " + why
            return out
        out["reading"] = "standard GPS time: the times lie above and below %s, and shifted and not shifted give the same days" % billion
        out["dates"], out["first_week_share"], _ = dated(0.0)
        out["date_note"] = utc % ("standard GPS time minus %d s" % GPS_MINUS_UTC_S)
        plain_note()
    if out["first_week_share"] is not None:
        share = out["first_week_share"]
        percent = "under 0.1" if share < 0.0005 else ("%.1f" % (share * 100)).rstrip("0").rstrip(".")
        note_bits.append("%s%% of the valid GPS times lie inside the first GPS week and look like week time, "
                         "so they were left out of the date" % percent)
    later = [d for d in out["dates"] if dt.date.fromisoformat(d) > today + dt.timedelta(days=GPS_DATE_GRACE_DAYS)]
    if later:
        # Unix time read as GPS time lands about ten years ahead; so may damaged times.  Times read as
        # adjusted may also be standard GPS time of a flight before 2011-09-14 that was never shifted.
        out["dates"] = []
        may_be = ("Unix time, standard GPS time from before September 14, 2011 that was never shifted, or damaged"
                  if short == "adjusted standard GPS time" else "Unix time or damaged")
        why = ("read as %s the times give %s, later than today: they may be %s, so no date is given "
               "and no Unix date is guessed" % (short, ", ".join(later), may_be))
        note_bits.append(why)
        out["date_note"] = "date unknown: " + why
    out["note"] = "; ".join(filter(None, [out["note"]] + note_bits))
    return out


def one_day_apart(first: str, second: str) -> bool:
    try:
        return abs((dt.date.fromisoformat(first) - dt.date.fromisoformat(second)).days) == 1
    except ValueError:
        return False


def shown_flight_dates(gps_dates: list[str], photo_dates: list[str]) -> list[str]:
    """The GPS dates that stand on their own among a project's flight dates.

    A GPS date is UTC and a photo date is the camera's clock, so one evening
    flight gives the day after (or, east of Greenwich, the day before).  A GPS
    date one day from a photo date is that flight and is shown by the photo
    date; further off, both are shown.  The JSON keeps every GPS date in UTC.
    """
    return [d for d in gps_dates if not any(one_day_apart(d, p) for p in photo_dates)]


def read_las(path: Path, rel: str, sample_n: int) -> dict[str, Any]:
    info: dict[str, Any] = {
        "path": rel,
        "kind": "las" if path.suffix.lower() == ".las" else "laz",
        "size_bytes": path.stat().st_size,
    }
    if laspy is None:
        info["error"] = "laspy is missing; LAS/LAZ contents not read"
        return info
    try:
        with laspy.open(path) as reader:
            h = reader.header
            dims = set(h.point_format.dimension_names)
            has_rgb = "red" in dims
            has_gps = "gps_time" in dims

            info["format"] = "LAS %d.%d" % (h.version.major, h.version.minor)
            info["point_format_id"] = int(h.point_format.id)
            info["point_count"] = int(h.point_count)
            sx, sy, sz = (float(v) for v in h.scales)
            ox, oy, oz = (float(v) for v in h.offsets)
            # Scale and offset are in the file's own units, which this header
            # does not name by itself: the coordinate records below do.
            # twelve significant digits: a scale of a tenth of a micrometre must not print as zero
            info["scale"] = [rnd_fine(sx), rnd_fine(sy), rnd_fine(sz)]
            info["offset"] = [rnd(ox), rnd(oy), rnd(oz)]
            info["crs"] = las_crs(h)
            epsg = (info["crs"] or {}).get("epsg")
            info["crs_key"] = f"EPSG:{epsg}" if epsg else None
            units = las_units(h)
            info["units"] = units
            fx, fz = units["horizontal"]["to_m"], units["vertical"]["to_m"]
            # The same numbers in metres, or None on an axis whose unit nothing states.
            info["scale_m"] = [rnd_fine(sx * fx) if fx else None, rnd_fine(sy * fx) if fx else None, rnd_fine(sz * fz) if fz else None]
            info["offset_m"] = [rnd_fine(ox * fx) if fx else None, rnd_fine(oy * fx) if fx else None, rnd_fine(oz * fz) if fz else None]
            info["bounds"] = {
                "min": [rnd(h.x_min), rnd(h.y_min), rnd(h.z_min)],
                "max": [rnd(h.x_max), rnd(h.y_max), rnd(h.z_max)],
            }
            info["bounds_units"] = {
                "xy": units["horizontal"]["name"] or "unknown",
                "z": units["vertical"]["name"] or "unknown",
            }
            info["rgb"] = bool(has_rgb)
            rc = [int(x) for x in h.number_of_points_by_return]
            while rc and rc[-1] == 0:
                rc.pop()
            info["return_counts"] = rc

            names = {"x": "f8", "y": "f8", "z": "f8"}
            if has_gps:
                names["gps_time"] = "f8"
            if "classification" in dims:
                names["classification"] = "u1"
            if has_rgb:
                names.update({"red": "u2", "green": "u2", "blue": "u2"})

            rng = np.random.default_rng(0)
            # Every point is read once and N of them are kept, spread evenly
            # over the whole file, so class shares from a large cloud are close
            # estimates.  Reading less would bias the sample toward the start.
            reservoir = Reservoir(names, sample_n, rng)
            for chunk in reader.chunk_iterator(points_per_iteration=min(sample_n, 100_000)):
                reservoir.add_chunk({n: np.asarray(getattr(chunk, n)) for n in names})

            arrays, k = reservoir.arrays()
            info["sample_size"] = k
            info["sample_source"] = (
                "all points" if reservoir.seen <= sample_n else "uniform reservoir of %d from %d" % (k, reservoir.seen)
            )

            hist, dom = histogram_and_summary(arrays.get("classification", np.array([], dtype="u1")))
            info["classification_histogram"] = hist
            info["dominant_classes"] = dom

            gps_raw = arrays.get("gps_time")
            if gps_raw is not None and gps_raw.size:
                gps = valid_gps(np.asarray(gps_raw, dtype="f8"))
                if gps.size:
                    info["gps_time_min"] = rnd(gps.min())
                    info["gps_time_max"] = rnd(gps.max())
                    # The times say how they are read; the header's bit only
                    # closes what they leave open.
                    reading = gps_time_reading(gps, header_says_week_time(h))
                    info["gps_time_type"] = reading["type"]
                    info["gps_time_reading"] = reading["reading"]
                    info["flight_dates_gps"] = reading["dates"]
                    info["flight_date_note"] = reading["date_note"]
                    if reading["first_week_share"] is not None:
                        info["gps_time_first_week_share"] = rnd(reading["first_week_share"])
                    if reading["note"]:
                        info["gps_time_note"] = reading["note"]
                    if reading["type"] != "GPS week time":
                        info["leap_second_assumption"] = "GPS-UTC offset %d s" % GPS_MINUS_UTC_S
                if gps.size < gps_raw.size:
                    # gps_raw is the kept sample, so scale its unset share
                    # to the whole file: the field sits beside point_count.
                    info["gps_time_unset_points"] = int(round(
                        (gps_raw.size - gps.size) / gps_raw.size * h.point_count))
                    if not gps.size:
                        info["gps_time_note"] = "no point carries a GPS time"

            bbox_w = (h.x_max - h.x_min) * (h.y_max - h.y_min)
            if bbox_w > 0:
                # A density in square metres needs the ground unit.  Without it
                # the density is given per square file unit and says so.
                per_unit = h.point_count / bbox_w
                if fx:
                    info["points_per_m2"] = rnd(per_unit / (fx * fx))
                else:
                    info["points_per_m2"] = None
                    info["points_per_square_unit"] = rnd(per_unit)
                    info["note"] = "coordinate units are unknown, so the density is per square file unit, not per square metre"
            if unit_conflict_note(rel, units):
                info["note"] = unit_conflict_note(rel, units)
    except Exception as exc:
        info["error"] = "%s: %s" % (type(exc).__name__, exc)
        if path.suffix.lower() == ".laz" and lazrs is None:
            info["error"] += " (LAZ decompression needs the lazrs package)"
    return info


def peek_ply(path: Path, rel: str) -> dict[str, Any]:
    """Read a PLY header only (stdlib): format, vertex count, properties."""
    info: dict[str, Any] = {"path": rel, "kind": "ply", "size_bytes": path.stat().st_size}
    try:
        with open(path, "rb") as fh:
            head = fh.read(65_536)
        if not head.startswith(b"ply"):
            info["error"] = "missing PLY magic"
            return info
        idx = head.find(b"end_header")
        if idx < 0:
            info["error"] = "end_header beyond the 64 KiB header peek"
            return info
        text = head[:idx].decode("latin-1")
        fmt = None
        vertices = None
        props: list[str] = []
        for line in text.splitlines():
            parts = line.strip().split()
            if len(parts) >= 3 and parts[0] == "format":
                fmt = parts[1]
            elif len(parts) >= 3 and parts[0] == "element" and parts[1] == "vertex":
                vertices = int(parts[2])
            elif len(parts) >= 3 and parts[0] == "property":
                props.append(parts[-1])
        info.update(
            format=fmt,
            vertices=vertices,
            properties=props[:24],
            has_xyz=bool({"x", "y", "z"} <= set(props)),
            note="header peek only; vertex attributes are not parsed",
        )
    except Exception as exc:
        info["error"] = "%s: %s" % (type(exc).__name__, exc)
    return info


# ---------------------------------------------------------------------------
# GeoTIFF reading (rasterio; tifffile fallback)
# ---------------------------------------------------------------------------


def band_decimated_stats(src: Any, band: int) -> dict[str, Any]:
    f = max(1, math.ceil(math.sqrt((src.height * src.width) / STATS_TARGET_CELLS)))
    oh = max(1, math.ceil(src.height / f))
    ow = max(1, math.ceil(src.width / f))
    arr = src.read(band, out_shape=(1, oh, ow), masked=True)
    vals = arr.compressed()
    # NaN and infinite samples are not valid cells either, nodata value or not.
    finite = np.isfinite(vals) if vals.dtype.kind in "fc" else np.ones(vals.shape, bool)
    out: dict[str, Any] = {
        "band": band,
        "decimated_shape": [oh, ow],
        "decimation_factor": f,
        "sampled_pixels": int(finite.sum()),
    }
    if not finite.all():
        out["non_finite_pixels_skipped"] = int(vals.size - finite.sum())
    vals = vals[finite]
    if vals.size == 0:
        out["error"] = "no valid pixels in decimated read" + (
            " (every sampled cell is NaN or infinite)" if out.get("non_finite_pixels_skipped") else "")
        return out
    v = vals.astype("float64")
    p01, p05, p50, p95, p99 = np.percentile(v, [1, 5, 50, 95, 99])
    out.update(
        min=rnd(v.min()),
        max=rnd(v.max()),
        mean=rnd(v.mean()),
        std=rnd(v.std()),
        percentiles={"p01": rnd(p01), "p05": rnd(p05), "p50": rnd(p50), "p95": rnd(p95), "p99": rnd(p99)},
    )
    return out


def raster_units(src: Any, path: Path | None = None) -> dict[str, dict[str, Any]]:
    """Horizontal and vertical units of a GeoTIFF's coordinate system.  Never raises.

    The CRS text is read with pyproj when it is there and by its unit clauses
    otherwise.  A vertical unit keyed on its own is not part of the CRS text
    GDAL builds, so the file's keys are read for it.
    """
    crs = getattr(src, "crs", None)
    got: dict[str, dict[str, Any]] | None = None
    if crs is not None:
        try:
            got = units_from_wkt_text(crs.to_wkt(), "GeoTIFF CRS")
        except Exception:
            got = None
    if crs is not None and (got is None or (got["horizontal"]["to_m"] is None
                                            and got["horizontal"]["kind"] not in {"angular", "conflict"})):
        # GDAL's own name for the unit; no pyproj needed
        name = str(getattr(crs, "linear_units", "") or "").strip()
        if name.lower() in UNIT_NAMES:
            got = got or {"horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT)}
            got["horizontal"] = unit_record(name, UNIT_NAMES[name.lower()], "CRS linear unit named by GDAL", "stated")
        elif got is not None and getattr(crs, "is_geographic", False) and got["horizontal"]["kind"] == "unknown":
            got["horizontal"] = unit_record(None, None, "GDAL names the CRS geographic", "angular")
    if path is not None:
        # A unit the file keys outright is checked against the system it keys
        # beside it, whatever the CRS text says: GDAL leaves a keyed height unit
        # out of that text, so the text alone would not show the disagreement.
        for axis, unit in (units_from_geotiff_keys(geotiff_keys_of_file(path), "GeoTIFF keys") or {}).items():
            if unit.get("kind") == "conflict":
                got = got or {"horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT)}
                got[axis] = unit
    if path is not None and got is not None:
        # GDAL leaves the EPSG code out of the CRS text it hands back when the
        # file's unit contradicts it, so the code is read from the file's keys.
        keys = geotiff_keys_of_file(path)
        for axis, key_id in (("horizontal", 3072), ("vertical", GEOTIFF_KEY_VERTICAL_CRS)):
            if keys.get(key_id) and keys[key_id] != 32767:
                got[axis] = unit_beside_code(got[axis], keys[key_id], axis)
    if path is not None and (got is None or any(unit["kind"] in {"unknown", "declared_unknown"} for unit in got.values())):
        keyed = units_from_geotiff_keys(geotiff_keys_of_file(path), "GeoTIFF keys")
        if keyed:
            got = got or {"horizontal": dict(UNKNOWN_UNIT), "vertical": dict(UNKNOWN_UNIT)}
            for axis, unit in keyed.items():
                if got[axis]["kind"] in {"unknown", "declared_unknown"} and unit["kind"] != "unknown":
                    got[axis] = unit
    units = with_height_convention(got)
    band_units = getattr(src, "units", ())
    name = str(band_units[0] or "").strip() if band_units else ""
    # The band unit GDAL hands back is read from the same keys, so it cannot
    # settle a disagreement or an unreadable code the file's own keys have left.
    unsettled = units["vertical"].get("kind") == "conflict" or "unit_code" in units["vertical"]
    if name and name.lower() not in UNNAMED_UNITS and not unsettled:
        factor = UNIT_NAMES.get(name.lower())
        units["vertical"] = unit_record(name, factor, "band 1 sample unit",
                                        "stated" if factor is not None else "declared_unknown")
    return units


def read_geotiff(path: Path, rel: str, role: str) -> dict[str, Any]:
    info: dict[str, Any] = {
        "path": rel,
        "kind": "geotiff",
        "role": role,
        "size_bytes": path.stat().st_size,
    }
    if rasterio is None:
        if tifffile is not None:
            peek_geotiff_tifffile(path, info)
            info["error"] = "rasterio is missing; only TIFF header and available GeoTIFF unit keys were read"
        else:
            info["error"] = "rasterio and tifffile are both missing; GeoTIFF not read"
        return info
    try:
        with rasterio.open(path) as src:
            resx, resy = float(src.res[0]), float(src.res[1])
            epsg = src.crs.to_epsg() if src.crs is not None else None
            units = raster_units(src, path)
            # Ground resolution and area need the horizontal unit; nothing else does.
            fx = units["horizontal"]["to_m"]
            # A raster stored bottom row first reports its top below its bottom;
            # the smaller number is the minimum either way.
            b = src.bounds
            info.update(
                pixel_size=[rnd(resx), rnd(resy)],
                units=units,
                gsd_cm=rnd(resx * fx * 100.0) if fx else None,
                gsd_in=rnd(resx * fx * 100.0 / 2.54) if fx else None,
                pixel_size_m=[rnd_fine(resx * fx), rnd_fine(resy * fx)] if fx else None,
                crs_units=units["horizontal"]["name"] or "unknown",
                crs="EPSG:%d" % epsg if epsg else (src.crs.to_wkt()[:160] if src.crs is not None else None),
                crs_key=horizontal_key(src.crs),
                vertical_key=vertical_key(src.crs, path),
                bounds={"min": [rnd(min(b.left, b.right)), rnd(min(b.bottom, b.top))],
                        "max": [rnd(max(b.left, b.right)), rnd(max(b.bottom, b.top))]},
                shape=[int(src.height), int(src.width)],
                band_count=int(src.count),
                dtypes=list(src.dtypes),
                nodata=src.nodata if src.nodata is None else rnd(src.nodata),
                band_storage=[{"scale": float(scale), "offset": float(offset), "unit": unit}
                              for scale, offset, unit in zip(src.scales, src.offsets, src.units)],
                band_stats_basis="stored samples before band scale and offset",
                overview_levels=len(src.overviews(1)),
            )
            info["band_stats"] = [band_decimated_stats(src, band) for band in range(1, src.count + 1)]
            conflict = unit_conflict_note(rel, units)
            if conflict:
                info["note"] = conflict
            elif not fx:
                if src.crs is None:
                    info["note"] = "no coordinate system: units are unknown, so GSD columns are null (pixel_size is in file units)"
                elif units["horizontal"]["kind"] == "angular":
                    info["note"] = "CRS is geographic (degrees); GSD columns are null (pixel_size is in degrees)"
                else:
                    info["note"] = "CRS has no known linear unit; GSD columns are null (pixel_size is in file units)"
    except Exception as exc:
        info["error"] = "%s: %s" % (type(exc).__name__, exc)
    return info


def peek_geotiff_tifffile(path: Path, info: dict[str, Any]) -> None:
    """Minimal tifffile fallback: shape, dtype, pixel scale, nodata flag."""
    try:
        with tifffile.TiffFile(str(path)) as tf:
            page = tf.pages[0]
            info["shape"] = list(page.shape)
            info["dtype"] = str(page.dtype)
            tags = page.tags
            keys = geotiff_keys_of_file(path)
            units = with_height_convention(units_from_geotiff_keys(keys))
            info["units"] = units
            crs = _keyed_crs(keys)
            epsg = (crs or {}).get("epsg")
            info["crs"] = f"EPSG:{epsg}" if epsg else None
            if 33550 in tags:
                sx, sy = tags[33550].value[:2]
                info["pixel_size"] = [rnd(sx), rnd(sy)]
                factor = units["horizontal"]["to_m"]
                info["gsd_cm"] = rnd(sx * factor * 100.0) if factor else None
                info["gsd_in"] = rnd(sx * factor * 100.0 / 2.54) if factor else None
                info["pixel_size_m"] = [rnd_fine(sx*factor), rnd_fine(sy*factor)] if factor else None
            if "GDAL_NODATA" in tags:
                info["nodata"] = str(tags["GDAL_NODATA"].value)
            info["has_geo_tags"] = "GeoKeyDirectoryTag" in tags
    except Exception as exc:
        info["error"] = "%s: %s" % (type(exc).__name__, exc)


# ---------------------------------------------------------------------------
# JPEG photo folders (Pillow)
# ---------------------------------------------------------------------------

EXIF_DT_FORMAT = "%Y:%m:%d %H:%M:%S"


def parse_exif_dt(raw: Any) -> dt.datetime | None:
    if isinstance(raw, bytes):
        raw = raw.decode("ascii", "replace")
    if not isinstance(raw, str):
        return None
    try:
        return dt.datetime.strptime(raw.strip(), EXIF_DT_FORMAT)
    except ValueError:
        return None


def read_jpeg(path: Path, rel: str) -> dict[str, Any]:
    info: dict[str, Any] = {"path": rel, "size_bytes": path.stat().st_size}
    if pil_image is None:
        info["error"] = "pillow is missing; EXIF not read"
        return info
    try:
        with pil_image.open(path) as im:
            info["width"], info["height"] = int(im.size[0]), int(im.size[1])
            ex = im.getexif()
            info["make"] = ex.get(271)
            info["model"] = ex.get(272)
            ifd = ex.get_ifd(0x8769) if hasattr(ex, "get_ifd") else {}
            raw = ifd.get(36867)
            if raw is not None:
                if isinstance(raw, bytes):
                    raw = raw.decode("ascii", "replace")
                info["datetime_original_raw"] = raw
                parsed = parse_exif_dt(raw)
                if parsed is not None:
                    info["datetime_original"] = parsed.strftime("%Y-%m-%d %H:%M:%S")
                    info["_dt"] = parsed
    except Exception as exc:
        info["error"] = "%s: %s" % (type(exc).__name__, exc)
    return info


def summarize_photo_folder(folder_rel: str, entries: list[dict[str, Any]]) -> dict[str, Any]:
    dts = [e["_dt"] for e in entries if "_dt" in e]
    models = sorted({e["model"] for e in entries if e.get("model")})
    makes = sorted({e["make"] for e in entries if e.get("make")})
    out: dict[str, Any] = {
        "dir": folder_rel,
        "count": len(entries),
        "bytes": sum(int(e["size_bytes"]) for e in entries),
        "camera_makes": makes,
        "camera_models": models,
    }
    if dts:
        out["datetime_original_min"] = min(dts).strftime("%Y-%m-%d %H:%M:%S")
        out["datetime_original_max"] = max(dts).strftime("%Y-%m-%d %H:%M:%S")
        out["dates"] = sorted({d.date().isoformat() for d in dts})
    return out


# ---------------------------------------------------------------------------
# DSM/DTM canopy height model (rasterio)
# ---------------------------------------------------------------------------


def same_grid(a: Any, b: Any) -> bool:
    """True when two rasters divide the ground into the very same cells.

    Everything is compared against the pixel size.  A plain relative comparison
    of two origins near 2,000,000 lets a difference of a couple of centimetres
    through, and on a centimetre grid that is two whole cells.
    """
    if a.shape != b.shape:
        return False
    # An affine transform reads (pixel width, row rotation, x origin, column
    # rotation, pixel height, y origin); a north-up raster has zeros for rotation.
    ta, tb = list(a.transform)[:6], list(b.transform)[:6]
    pixel = min(math.hypot(ta[0], ta[3]), math.hypot(ta[1], ta[4]),
                math.hypot(tb[0], tb[3]), math.hypot(tb[1], tb[4]))
    if pixel == 0:
        return False

    def same(u: float, v: float, cells: float) -> bool:
        # Numbers as large as the coordinates carry rounding of their own size,
        # which is allowed for on top of the share of a pixel.
        return abs(u - v) <= cells * pixel + 1e-14 * max(abs(u), abs(v))

    # pixel sizes within a millionth of a pixel, origins within a ten-thousandth,
    # and rotation terms equal (zero against zero for a north-up raster)
    return (same(ta[0], tb[0], 1e-6) and same(ta[4], tb[4], 1e-6)
            and same(ta[1], tb[1], 1e-9) and same(ta[3], tb[3], 1e-9)
            and same(ta[2], tb[2], 1e-4) and same(ta[5], tb[5], 1e-4))


def height_samples(source: Any, samples: Any) -> Any:
    scale, offset = float(source.scales[0]), float(source.offsets[0])
    if not math.isfinite(scale) or not math.isfinite(offset) or scale == 0:
        raise ValueError("invalid height band scale or offset")
    return samples.astype("float64") * scale + offset


def interpolate_support(fine: Any, transform: Any, height: int, width: int) -> Any:
    """Restrict bilinear resampling to the domain spanned by source centers."""
    relative = ~fine.transform @ transform
    rows, cols = np.ogrid[0:height, 0:width]
    x = relative.a*(cols+.5) + relative.b*(rows+.5) + relative.c
    y = relative.d*(cols+.5) + relative.e*(rows+.5) + relative.f
    epsilon = 1e-6
    return ((x >= .5-epsilon) & (x <= fine.width-.5+epsilon)
            & (y >= .5-epsilon) & (y <= fine.height-.5+epsilon))


def analyze_chm_pair(dsm_path: Path, dtm_path: Path, rel_dsm: str, rel_dtm: str) -> dict[str, Any]:
    """Canopy heights from a DSM and a DTM that share ground.

    Heights come out in metres when both files say what their heights are in,
    each changed by its own unit, and the covered area in hectares when the
    ground unit is known.  Where nothing states a unit the model is still given,
    in file units under its own name, and no metres are claimed for it.
    """
    out: dict[str, Any] = {"dsm": rel_dsm, "dtm": rel_dtm}
    if rasterio is None:
        out["error"] = "rasterio is missing; CHM not computed"
        return out
    from affine import Affine
    from rasterio.enums import Resampling
    from rasterio.warp import reproject

    try:
        with rasterio.open(dsm_path) as d, rasterio.open(dtm_path) as t:
            if d.crs is None or t.crs is None:
                if not (d.crs is None and t.crs is None):
                    out["error"] = "%s has no coordinate system; CHM not computed" % ("DSM" if d.crs is None else "DTM")
                    return out
            elif not horizontal_key(d.crs) or horizontal_key(d.crs) != horizontal_key(t.crs):
                out["error"] = "DSM and DTM CRS differ; CHM not computed"
                return out
            dsm_reference = vertical_key(d.crs, dsm_path)
            dtm_reference = vertical_key(t.crs, dtm_path)
            if not compatible_heights(dsm_reference, dtm_reference):
                out["error"] = "DSM and DTM vertical references differ or are unresolved; CHM not computed"
                return out
            dsm_units, dtm_units = raster_units(d, dsm_path), raster_units(t, dtm_path)
            kh = dsm_units["horizontal"]["to_m"]  # the work grid is this raster's
            kd, kt = dsm_units["vertical"]["to_m"], dtm_units["vertical"]["to_m"]
            out["units"] = {"horizontal": dsm_units["horizontal"], "dsm_height": dsm_units["vertical"],
                            "dtm_height": dtm_units["vertical"]}
            if any(units["vertical"]["kind"] == "declared_unknown" for units in (dsm_units, dtm_units)):
                out["error"] = "a height unit is declared but could not be resolved; CHM not computed"
                return out
            if (kd is None) != (kt is None):
                out["error"] = "one height unit is stated and the other is not; CHM not computed"
                return out
            if kd and kt and kd != kt:
                out["note"] = "DSM and DTM heights are not in the same unit (%s against %s); each was changed to metres before subtracting" % (
                    dsm_units["vertical"]["name"], dtm_units["vertical"]["name"])
            same = same_grid(d, t)
            if not same and d.crs is None:
                out["error"] = "different DSM and DTM grids have no coordinate system for registration; CHM not computed"
                return out
            # The work grid is the coarser raster's.  "coarse" and "fine" say
            # which grid is used; they must not decide which raster is the DSM.
            dsm_is_coarse = float(d.res[0]) * float(d.res[1]) >= float(t.res[0]) * float(t.res[1])
            coarse, fine = (d, t) if dsm_is_coarse else (t, d)

            f = max(1, math.ceil(math.sqrt((coarse.height * coarse.width) / CHM_TARGET_CELLS)))
            oh = max(1, math.ceil(coarse.height / f))
            ow = max(1, math.ceil(coarse.width / f))
            work_transform = coarse.transform @ Affine.scale(coarse.width / ow, coarse.height / oh)

            cdata = np.ma.masked_invalid(coarse.read(1, out_shape=(oh, ow), masked=True))
            resampled = False
            if same:
                fdata = np.ma.masked_invalid(fine.read(1, out_shape=(oh, ow), masked=True))
            else:
                dest = np.full((oh, ow), np.nan, dtype="float64")
                reproject(
                    source=rasterio.band(fine, 1),
                    destination=dest,
                    src_transform=fine.transform,
                    src_crs=horizontal_crs(fine.crs),
                    dst_transform=work_transform,
                    dst_crs=horizontal_crs(coarse.crs),
                    resampling=Resampling.bilinear,
                    src_nodata=fine.nodata,
                    dst_nodata=np.nan,
                )
                fdata = np.ma.masked_where(~interpolate_support(fine, work_transform, oh, ow),
                                           np.ma.masked_invalid(dest))
                resampled = True

            dsm_data, dtm_data = (cdata, fdata) if dsm_is_coarse else (fdata, cdata)
            dsm_height, dtm_height = height_samples(d, dsm_data), height_samples(t, dtm_data)
            if kd and kt:
                chm = dsm_height * kd - dtm_height * kt
            else:
                chm = dsm_height - dtm_height
            comp = chm.compressed()
            cell_area = abs(work_transform.a * work_transform.e - work_transform.b * work_transform.d)
            # The DSM's own valid ground: its valid cells and the area of one.
            dsm_cells, dsm_cell_area = int(np.ma.count(dsm_data)), cell_area
            if not dsm_is_coarse:
                # The work grid is the DTM's and may hold part of the DSM only,
                # so a finer DSM is counted on a grid of its own.
                fd = max(1, math.ceil(math.sqrt((d.height * d.width) / CHM_TARGET_CELLS)))
                dh, dw = max(1, math.ceil(d.height / fd)), max(1, math.ceil(d.width / fd))
                dsm_cells = int(np.ma.count(np.ma.masked_invalid(d.read(1, out_shape=(dh, dw), masked=True))))
                dsm_cell_area = (abs(d.transform.a * d.transform.e - d.transform.b * d.transform.d)
                                 * (d.width / dw) * (d.height / dh))
            out["same_grid"] = bool(same)
            out["resampled_fine_to_coarse"] = resampled
            out["dsm_was_finer"] = not dsm_is_coarse and not same
            out["grid_shape"] = [oh, ow]
            sx, sy = math.hypot(work_transform.a, work_transform.d), math.hypot(work_transform.b, work_transform.e)
            out["grid_pixel_size"] = [rnd_fine(sx), rnd_fine(sy)]
            out["grid_pixel_size_m"] = [rnd_fine(sx * kh), rnd_fine(sy * kh)] if kh else None
            out["valid_cell_count"] = int(comp.size)
            if comp.size == 0:
                out["error"] = "no valid DSM/DTM overlap"
                return out
            # How much of the DSM the model speaks for, as a share of its valid
            # ground.  A DTM's box can cover more than its valid cells do, so
            # the share is counted again here.
            share = min(1.0, comp.size * cell_area / (dsm_cells * dsm_cell_area))
            out["shared_ground_share"] = rnd(share)
            if share < MIN_SHARED_GROUND_SHARE:
                out["error"] = "the DTM has ground for only %d%% of the DSM; CHM not computed" % round(share * 100)
                return out
            p01, p05, p50, p95, p99 = np.percentile(comp, [1, 5, 50, 95, 99])
            stats = {
                "min": rnd(comp.min()),
                "max": rnd(comp.max()),
                "mean": rnd(comp.mean()),
                "std": rnd(comp.std()),
                "percentiles": {
                    "p01": rnd(p01), "p05": rnd(p05), "p50": rnd(p50), "p95": rnd(p95), "p99": rnd(p99),
                },
            }
            if kd and kt:
                # the two thresholds are in metres, so they are metred heights only
                out["chm_m"] = stats
                out["share_below_-0.3m"] = rnd(float((comp < -0.3).mean()))
                out["share_above_0.5m"] = rnd(float((comp > 0.5).mean()))
            else:
                out["chm_file_units"] = stats
                out["share_below_-0.3m"] = None
                out["share_above_0.5m"] = None
                out["note"] = "; ".join(filter(None, [out.get("note"), "height units are not stated, so the canopy model is in file units and the metre thresholds are not applied"]))
            out["covered_area_hectares"] = rnd_fine(comp.size * cell_area * kh * kh / 10_000.0) if kh else None
            out["dsm_area_hectares"] = rnd_fine(dsm_cells * dsm_cell_area * kh * kh / 10_000.0) if kh else None
            if share < FULL_SHARED_GROUND_SHARE:
                out["note"] = "; ".join(filter(None, [out.get("note"), "the canopy height model covers %d%% of the DSM's valid ground" % round(share * 100)]))
            if kh:
                out["covered_area_units"] = "hectares (valid cells x cell area)"
            else:
                out["covered_area_square_units"] = rnd(comp.size * cell_area)
                out["note"] = "; ".join(filter(None, [out.get("note"), "ground units are not stated, so no area in hectares is claimed"]))
    except Exception as exc:
        out["error"] = "%s: %s" % (type(exc).__name__, exc)
    return out


def bbox_area(r: dict[str, Any]) -> float:
    b = r["bounds"]
    return max(0.0, b["max"][0] - b["min"][0]) * max(0.0, b["max"][1] - b["min"][1])


TWIN_BOUNDS_TOLERANCE = 0.01  # bounds this close in file units, a centimetre in metres, are one cloud's


def bounds_agree(first: dict[str, Any], second: dict[str, Any]) -> bool:
    """True when two clouds' bounds lie within TWIN_BOUNDS_TOLERANCE of each
    other, or within the coarser of their own scales when that is larger: a
    .laz copy may round its points to its scale.  Each axis goes by its own
    scale, so heights kept in whole units don't loosen the edges on the ground."""
    def tolerance(axis: int) -> float:
        steps = [pc["scale"][axis] for pc in (first, second) if len(pc.get("scale") or []) == 3]
        return max([TWIN_BOUNDS_TOLERANCE] + [float(s) for s in steps if isinstance(s, (int, float)) and s > 0])

    def edges(pc: dict[str, Any]) -> list[Any]:
        bounds = pc.get("bounds") or {}
        return list(bounds.get("min", [])) + list(bounds.get("max", []))

    mine, theirs = edges(first), edges(second)
    if len(mine) != 6 or len(theirs) != 6:
        return False
    # Numbers as large as the coordinates carry rounding of their own size, which
    # is allowed for on top of the tolerance: a gap of exactly the tolerance is within it.
    return all(abs(x - y) <= tolerance(i % 3) * (1 + 1e-9) + 1e-15 * max(abs(x), abs(y))
               for i, (x, y) in enumerate(zip(mine, theirs)))


_NAME_DATE_YEAR_FIRST = re.compile(
    r"(?<!\d)(?:(\d{4})([-_])(\d{2})\2(\d{2})|(\d{4})(\d{2})(\d{2})(?:(\d{2})(\d{2})(\d{2})?)?)(?!\d)")
_NAME_DATE_MONTH_FIRST = re.compile(r"(?<!\d)(\d{2})([-_])(\d{2})\2(\d{4})(?!\d)")
NAME_YEAR_FIRST = 1990  # an earlier four-digit number beside a date is no year of a flight


def name_date(year: str, month: str, day: str, hour: str | None = None, minute: str | None = None,
              second: str | None = None) -> set[str]:
    """{ISO date} of a year, month and day read from a file name, or {} when it is
    no calendar date, its year is before NAME_YEAR_FIRST or after next year, or
    the time of day written beside it in the same run of digits is impossible."""
    try:
        date = dt.date(int(year), int(month), int(day))
    except ValueError:
        return set()
    if hour is not None and not (int(hour) < 24 and int(minute) < 60 and (second is None or int(second) < 60)):
        return set()
    return {date.isoformat()} if NAME_YEAR_FIRST <= date.year <= dt.date.today().year + 1 else set()


def name_dates(path: str) -> set[str]:
    """Dates written in a file name: year first, as YYYY-MM-DD, YYYY_MM_DD or
    YYYYMMDD, which win; then month first as MM-DD-YYYY or MM_DD_YYYY.

    A compact date may carry its time of day in the same run of digits,
    YYYYMMDDHHMM or YYYYMMDDHHMMSS, so DJI_20240118123045_DSM.tif is
    2024-01-18.  Ten digits are no date, nor is a time that cannot be.

    A name is read one way.  Only a real calendar date inside the allowed
    years uses up its part of the name, so dsm_2022_04_10_1030.tif is
    2022-04-10 and not April 10 of the year 1030, while dsm_03-10-2021-14-30.tif
    is 2021-03-10: 2021-14-30 is no date and hides nothing.  When the name
    holds another day, month first, it can be read two ways and gives no date
    at all.  That holds when the two share digits, as in dsm_03-10-2021-04-10.tif
    and plot-03-05-2022-04-10-dsm.tif, as much as when they are apart.
    """
    text = Path(path).name
    found: set[str] = set()
    for match in _NAME_DATE_YEAR_FIRST.finditer(text):
        year, month, day, hour, minute, second = (
            (match.group(1), match.group(3), match.group(4), None, None, None) if match.group(1)
            else match.group(5, 6, 7, 8, 9, 10))
        found |= name_date(year, month, day, hour, minute, second)
    later: set[str] = set()
    for match in _NAME_DATE_MONTH_FIRST.finditer(text):
        later |= name_date(match.group(4), match.group(1), match.group(3))
    if found and later and not found & later:
        return set()
    return found | later


def name_stem(path: str) -> str:
    """A file name without its suffix and without the dsm and dtm words, lower
    case, so that dsm_2022-03-10.tif and dtm_2022-03-10.tif have one stem."""
    return re.sub(r"dsm|dtm", "", Path(path).stem, flags=re.I).strip(" _-.").lower()


def shared_ground(dsm: dict[str, Any], dtm: dict[str, Any]) -> tuple[float, float]:
    """(area where the two boxes meet, that area's share of the DSM's own box)."""
    lo_x = max(dsm["bounds"]["min"][0], dtm["bounds"]["min"][0])
    lo_y = max(dsm["bounds"]["min"][1], dtm["bounds"]["min"][1])
    hi_x = min(dsm["bounds"]["max"][0], dtm["bounds"]["max"][0])
    hi_y = min(dsm["bounds"]["max"][1], dtm["bounds"]["max"][1])
    overlap = max(0.0, hi_x - lo_x) * max(0.0, hi_y - lo_y)
    own = bbox_area(dsm)
    return overlap, min(1.0, overlap / own) if own > 0 else 0.0


def pair_blocker(dsm: dict[str, Any], dtm: dict[str, Any]) -> str | None:
    """Why a DSM and a DTM cannot be compared, or None when they can be.

    The words are analyze_chm_pair's, so a pair says the same thing whether it
    is stopped here, before the files are opened, or there.
    """
    dsm_crs, dtm_crs = dsm.get("crs_key"), dtm.get("crs_key")
    if dsm_crs != dtm_crs:
        if dsm_crs is None or dtm_crs is None:
            return "the %s has no coordinate system; CHM not computed" % ("DSM" if dsm_crs is None else "DTM")
        return "DSM and DTM CRS differ; CHM not computed"
    dsm_reference, dtm_reference = dsm.get("vertical_key"), dtm.get("vertical_key")
    if compatible_heights(dsm_reference, dtm_reference):
        return None
    if dsm_reference == dtm_reference:
        return "DSM and DTM vertical references are declared but unresolved; CHM not computed"
    if dsm_reference is None or dtm_reference is None:
        return "the %s states a vertical reference and the %s states none; CHM not computed" % (
            ("DSM", "DTM") if dtm_reference is None else ("DTM", "DSM"))
    return "DSM and DTM vertical references differ; CHM not computed"


LEVEL_SHARE = 1e-9  # shares of a DSM's ground this close are equal: computing them leaves that much noise


def pair_dsm_dtm(
    rasters: list[dict[str, Any]], unpaired: list[dict[str, str]] | None = None
) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """Each DSM takes the one DTM that fits it best, and file order never decides.

    A DTM is a candidate for a DSM when both can be compared (one coordinate
    system, compatible vertical references) and they share ground.  Among the
    candidates the order is: the same date in the file name, then the same name
    apart from the dsm and dtm words, then the larger share of the DSM's ground.
    Candidates still level leave the DSM without a canopy model.

    Every DTM that is not used for a DSM is appended to `unpaired` with a reason
    that names both files: the ones the winner outranked, the ones it ties with,
    and the ones it shares too little ground with.  The ones it cannot be
    compared with (another coordinate system or vertical reference) are listed
    only for a DSM left without a canopy model, and each reason is given once,
    naming every DTM it stops.  Two files in one coordinate system whose boxes
    do not meet are another flight's and cost no words.
    """
    unpaired = [] if unpaired is None else unpaired

    def path_of(raster: dict[str, Any]) -> str:
        return str(raster.get("path", ""))

    dsms = sorted((r for r in rasters if r.get("role") == "dsm" and "bounds" in r), key=path_of)
    dtms = sorted((r for r in rasters if r.get("role") == "dtm" and "bounds" in r), key=path_of)
    pairs: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for dsm in dsms:
        dsm_name = path_of(dsm)
        dsm_dates, dsm_stem = name_dates(dsm_name), name_stem(dsm_name)
        candidates = []
        blocked: dict[str, list[str]] = {}  # reason -> the DTMs it stops

        def say_blocked() -> None:
            # Only for a DSM with no canopy model, and each reason once.
            for reason, names in blocked.items():
                text = "%s and %s: %s" % (dsm_name, names[0], reason) if len(names) == 1 else (
                    "%s and each of %s: %s" % (dsm_name, ", ".join(names), reason))
                for name in names:
                    unpaired.append({"dsm": dsm_name, "dtm": name, "reason": text})

        for dtm in dtms:
            overlap, share = shared_ground(dsm, dtm)
            reason = pair_blocker(dsm, dtm)
            if reason:
                if overlap > 0 or dsm.get("crs_key") != dtm.get("crs_key"):
                    blocked.setdefault(reason, []).append(path_of(dtm))
                continue
            if overlap <= 0:
                continue
            if share < MIN_SHARED_GROUND_SHARE:
                unpaired.append({"dsm": dsm_name, "dtm": path_of(dtm),
                                 "reason": "%s and %s: the DTM shares only %d%% of the DSM's ground; CHM not computed" % (
                                     dsm_name, path_of(dtm), round(share * 100))})
                continue
            candidates.append(dtm)
        if not candidates:
            say_blocked()
            continue

        def fit(dtm: dict[str, Any]) -> tuple[bool, bool, float]:
            # date in the name, name stem, share of the DSM's ground as computed, not as shown
            name = path_of(dtm)
            return (bool(dsm_dates & name_dates(name)), name_stem(name) == dsm_stem,
                    shared_ground(dsm, dtm)[1])

        ranked = sorted(candidates, key=fit, reverse=True)
        best = ranked[0]
        by = fit(best)
        level = [dtm for dtm in ranked[1:] if fit(dtm)[:2] == by[:2] and by[2] - fit(dtm)[2] <= LEVEL_SHARE]
        if level:
            # No rule tells the level DTMs apart, so none of them is used.
            say_blocked()
            why = ("the same date in the file name" if by[0] else
                   "the same name apart from dsm and dtm" if by[1] else
                   "each covering %d%% of its ground" % round(by[2] * 100))
            names = [path_of(dtm) for dtm in [best] + level]
            reason = "%s: %s fit it equally well (%s); CHM not computed" % (dsm_name, " and ".join(names), why)
            for dtm in ranked:
                unpaired.append({"dsm": dsm_name, "dtm": path_of(dtm), "reason": reason})
            continue
        pairs.append((dsm, best))
        for dtm in ranked[1:]:
            # the first thing the winner has and this one lacks
            other = fit(dtm)
            why = ("the same date in the file name" if by[0] and not other[0] else
                   "the same name apart from dsm and dtm" if by[1] and not other[1] else
                   "it covers more of the DSM's ground")
            unpaired.append({"dsm": dsm_name, "dtm": path_of(dtm),
                             "reason": "%s not used with %s: %s pairs with it instead (%s)" % (path_of(dtm), dsm_name, path_of(best), why),
                             "used_instead": path_of(best)})
    return pairs


def extent_hectares(sources: list[dict[str, Any]], label: str) -> tuple[float | None, str]:
    """Enclose bounds only when the sources share a known coordinate frame."""
    identifiers = {source.get("crs_key") for source in sources}
    factors = {source["units"]["horizontal"]["to_m"] for source in sources}
    if len(identifiers) != 1 or (None in identifiers and len(sources) > 1):
        return None, f"none ({label} bounds do not share a known CRS)"
    if len(factors) != 1 or None in factors:
        return None, f"none ({label} bounds do not share a known linear unit)"
    factor = factors.pop()
    lo_x = min(r["bounds"]["min"][0] for r in sources)
    lo_y = min(r["bounds"]["min"][1] for r in sources)
    hi_x = max(r["bounds"]["max"][0] for r in sources)
    hi_y = max(r["bounds"]["max"][1] for r in sources)
    area = max(0.0, hi_x-lo_x) * max(0.0, hi_y-lo_y) * factor**2 / 10_000.0
    return rnd_fine(area), f"approximate ({label} bounding-box rectangle)"


def valid_ground_hectares(raster: dict[str, Any]) -> float | None:
    """A raster's own valid ground in hectares, or None when it cannot be measured.

    The cells are those the sampled band statistics kept (nodata, mask, NaN and
    infinite cells are left out), each on the ground at the area its sampling
    gives it.  A raster with no known ground unit, no statistics or no valid
    cell has no measure.
    """
    stats = (raster.get("band_stats") or [{}])[0]
    cells, size_m = stats.get("sampled_pixels"), raster.get("pixel_size_m")
    if not cells or not size_m or not raster.get("shape") or not stats.get("decimated_shape"):
        return None
    (height, width), (rows, cols) = raster["shape"], stats["decimated_shape"]
    one = size_m[0] * (width / cols) * size_m[1] * (height / rows)  # one sampled cell on the ground
    return rnd_fine(cells * one / 10_000.0)


# ---------------------------------------------------------------------------
# Project analysis and outputs
# ---------------------------------------------------------------------------


def analyze_project(project: Project, root: Path, sample_n: int) -> dict[str, Any]:
    info: dict[str, Any] = {
        "name": project.key,
        "kind": project.kind,
        "root": str(project.root),
        "errors": [],
    }
    rel = lambda p: str(p.relative_to(root))
    point_clouds: list[dict[str, Any]] = []
    rasters: list[dict[str, Any]] = []
    jpegs: dict[str, list[dict[str, Any]]] = {}
    other_count = 0
    other_bytes = 0
    total_bytes = 0

    for f in sorted(project.files):
        ext = f.suffix.lower()
        try:
            size = f.stat().st_size
        except OSError as exc:
            info["errors"].append({"path": str(f), "error": str(exc)})
            continue
        total_bytes += size
        r = rel(f)
        if ext in POINT_EXTS:
            if ext == ".ply":
                point_clouds.append(peek_ply(f, r))
            else:
                point_clouds.append(read_las(f, r, sample_n))
        elif ext in RASTER_EXTS:
            rasters.append(read_geotiff(f, r, raster_role(f.name)))
        elif ext in IMAGE_EXTS:
            jpegs.setdefault(str(f.parent.relative_to(root)), []).append(read_jpeg(f, r))
        else:
            other_count += 1
            other_bytes += size

    photo_folders = [
        summarize_photo_folder(folder, entries) for folder, entries in sorted(jpegs.items())
    ]

    notes: list[str] = []

    def say(note: str) -> None:
        if note not in notes:
            notes.append(note)

    las_dates: list[str] = []
    photo_dates: list[str] = []
    point_total = 0
    cloud_bounds: list[dict[str, Any]] = []
    kept_clouds: list[dict[str, Any]] = []
    # A .laz next to its .las twin is the same cloud; count its points once.
    # Names are compared without letter case, so Cloud.LAS hides cloud.laz,
    # but only when their point counts agree and their bounds agree: two
    # clouds can share a name.  Only a .las that was read to its last point
    # hides its twin: one that failed must not take the readable copy down
    # with it.  Two files of one kind whose names differ only in letter case
    # (A.las, a.las) are one cloud on the same terms.  Two files that share a
    # name and are not one cloud are both counted, and the Notes say so,
    # .las and .laz alike.  A cloud that ended in an error hides nothing and
    # is counted nowhere: its header still names points, but its points could
    # not be read.
    def twin_key(path: str) -> tuple[str, str]:
        return str(Path(path).parent), Path(path).stem.lower()

    def whole(pc: dict[str, Any]) -> bool:
        return bool(pc.get("point_count")) and not pc.get("error")

    def one_cloud(first: dict[str, Any], second: dict[str, Any]) -> bool:
        return first.get("point_count") == second.get("point_count") and bounds_agree(first, second)

    def two_clouds(first: dict[str, Any], second: dict[str, Any]) -> None:
        # Said of two counted files under one name; one cloud twice costs no words.
        if one_cloud(first, second):
            return
        if first["point_count"] != second["point_count"]:
            say("%s and %s share a name but not a point count (%d against %d), so both are counted" % (
                first["path"], second["path"], first["point_count"], second["point_count"]))
        else:
            say("%s and %s share a name and a point count (%d) but not bounds, so both are counted" % (
                first["path"], second["path"], second["point_count"]))

    las_twins = [pc for pc in point_clouds if whole(pc) and pc["path"].lower().endswith(".las")]
    for pc in point_clouds:
        key, kind = twin_key(pc["path"]), pc.get("kind")
        hidden = False
        if whole(pc) and kind in ("las", "laz"):
            if kind == "laz":
                # the .las files under its name: one that is the same cloud hides it
                twins = [t for t in las_twins if twin_key(t["path"]) == key]
                hidden = any(one_cloud(t, pc) for t in twins)
            if not hidden:
                # the files of its own kind under its name, read before it
                twins = [s for s in kept_clouds if whole(s) and s.get("kind") == kind and twin_key(s["path"]) == key]
                hidden = any(one_cloud(s, pc) for s in twins)
        if hidden:
            continue
        kept_clouds.append(pc)
        if not whole(pc):
            continue
        point_total += int(pc["point_count"])
        las_dates.extend(pc.get("flight_dates_gps") or [])
        if pc.get("bounds"):
            cloud_bounds.append(pc)
    # Said only now that every file is counted or hidden, so a hidden file is
    # never called counted.  The .las of a pair is named first.
    under_name: dict[tuple[str, str], list[dict[str, Any]]] = {}
    for pc in kept_clouds:
        if whole(pc) and pc.get("kind") in ("las", "laz"):
            under_name.setdefault(twin_key(pc["path"]), []).append(pc)
    for files in under_name.values():
        files.sort(key=lambda pc: pc["kind"] == "laz")
        for at, second in enumerate(files):
            for first in files[:at]:
                two_clouds(first, second)
    for pf in photo_folders:
        photo_dates.extend(pf.get("dates") or [])

    # GPS dates are UTC and photo dates are the camera's clock.  A GPS date one
    # day from a photo date is the same flight and is shown by the photo date;
    # the JSON keeps every GPS date in UTC under flight_dates_gps_utc.
    gps_dates = sorted(set(las_dates))
    shown_gps = shown_flight_dates(gps_dates, sorted(set(photo_dates)))
    for date in gps_dates:
        if date not in shown_gps:
            say("The GPS date %s (UTC) is one day from the photos' %s: one flight, shown by the photo date." % (
                date, " and ".join(sorted(p for p in set(photo_dates) if one_day_apart(date, p)))))
    if shown_gps:
        say("Dates from GPS time are UTC.")
    week_clouds = [pc["path"] for pc in kept_clouds if pc.get("gps_time_type") == "GPS week time"]
    if week_clouds:
        say("Date unknown for %s: its GPS time is week time, which names no week." % ", ".join(week_clouds))
    for pc in kept_clouds:
        if pc.get("gps_time_note"):
            say("%s: %s." % (pc["path"], pc["gps_time_note"]))
    for source in kept_clouds + rasters:
        conflict = unit_conflict_note(source["path"], source.get("units"))
        if conflict:
            say(conflict + ".")

    chm_pairs: list[dict[str, Any]] = []
    unpaired: list[dict[str, str]] = []

    for dsm, dtm_ in pair_dsm_dtm(rasters, unpaired):
        res = analyze_chm_pair(root / dsm["path"], root / dtm_["path"], dsm["path"], dtm_["path"])
        chm_pairs.append(res)
        if "error" in res:
            info["errors"].append({"path": res.get("dsm"), "dtm": res.get("dtm"), "error": res["error"]})
            say("%s and %s: %s" % (res["dsm"], res["dtm"], res["error"]))
        dsm_dates, dtm_dates = name_dates(dsm["path"]), name_dates(dtm_["path"])
        if "error" not in res and dsm_dates and dtm_dates and not dsm_dates & dtm_dates:
            # Bare ground rarely changes, so the pair stands, but not without a word.
            say("%s (%s) is paired with a ground model from another date: %s (%s)." % (
                dsm["path"], ", ".join(sorted(dsm_dates)), dtm_["path"], ", ".join(sorted(dtm_dates))))
    for passed_over in unpaired:
        say(passed_over["reason"])
        # One reason can stand for several DTMs; it is recorded once.
        if "used_instead" not in passed_over and not any(
                e.get("error") == passed_over["reason"] for e in info["errors"]):
            info["errors"].append({"path": passed_over["dsm"], "dtm": passed_over["dtm"], "error": passed_over["reason"]})
    for r in rasters:
        if r.get("role") not in ("dsm", "dtm"):
            continue
        if "bounds" not in r:
            say("%s could not be read for its bounds (%s), so no canopy height model can use it" % (r["path"], r.get("error")))

    # Project-level aggregates
    gsd_vals = [r["gsd_cm"] for r in rasters if r.get("gsd_cm") is not None]
    area_ha = None
    area_method = None
    with_bounds = [r for r in rasters if "bounds" in r]
    covered = next((p for p in chm_pairs
                    if p.get("covered_area_hectares") is not None), None)
    # Without a canopy model, a DSM's own valid ground is the flight's size.
    # The box around every raster would add a DTM of the field next door.
    dsms = [r for r in with_bounds if r.get("role") == "dsm"]
    own = valid_ground_hectares(dsms[0]) if len(dsms) == 1 else None
    if covered is not None and covered.get("shared_ground_share", 1.0) < FULL_SHARED_GROUND_SHARE:
        # Heights for part of a DSM must not make that part the project's size.
        share = round(covered["shared_ground_share"] * 100)
        area_ha = covered["dsm_area_hectares"]
        area_method = "DSM's own valid ground (the canopy height model covers %d%% of it)" % share
        say("Canopy heights cover only %d%% of %s; the hectares are for all of it." % (share, covered["dsm"]))
    elif covered is not None:
        area_ha = covered["covered_area_hectares"]
        area_method = "first canopy height model grid with area in hectares"
    elif own is not None:
        area_ha = own
        area_method = "DSM's own valid ground (no canopy height model)"
    elif len(dsms) > 1:
        # Several DSMs and no canopy: their box alone, and it stays approximate.
        area_ha, area_method = extent_hectares(dsms, "DSM")
    elif dsms:
        # One DSM whose valid ground has no measure: unknown, with the reason,
        # in place of the box around every raster.
        if dsms[0]["units"]["horizontal"]["to_m"]:
            area_method = "none (%s has no valid sampled cell)" % dsms[0]["path"]
        else:
            area_method = "none (%s states no known ground unit, so its valid ground has no hectares)" % dsms[0]["path"]
    elif cloud_bounds:
        area_ha, area_method = extent_hectares(cloud_bounds, "point cloud")
    elif with_bounds:
        area_ha, area_method = extent_hectares(with_bounds, "raster")
    elif rasters:
        area_method = "none (no raster or point cloud could be read for its bounds)"
    if dsms and area_ha is None and cloud_bounds:
        # A DSM that gives no hectares gives way to the point cloud's box, never
        # to the box around every raster, which would add a DTM of the field next door.
        reason = ("the DSMs were passed over, because their bounds " + area_method[len("none (DSM bounds "):-1]
                  if len(dsms) > 1 else "the DSM was passed over: " + area_method[len("none ("):-1])
        area_ha, area_method = extent_hectares(cloud_bounds, "point cloud")
        area_method = "%s; %s" % (area_method, reason)

    has_dsm = any(r.get("role") == "dsm" for r in rasters)
    has_dtm = any(r.get("role") == "dtm" for r in rasters)
    counts = {
        "las_laz": sum(1 for p in point_clouds if p.get("kind") in ("las", "laz")),
        "ply": sum(1 for p in point_clouds if p.get("kind") == "ply"),
        "tif": len(rasters),
        "jpg": sum(pf["count"] for pf in photo_folders),
        "other": other_count,
    }
    parts = []
    if counts["las_laz"]:
        parts.append("%d las/laz" % counts["las_laz"])
    if counts["ply"]:
        parts.append("%d ply" % counts["ply"])
    if counts["tif"]:
        parts.append("%d tif" % counts["tif"])
    if counts["jpg"]:
        parts.append("%d jpg" % counts["jpg"])
    if counts["other"]:
        parts.append("%d other" % counts["other"])
    if has_dsm and has_dtm:
        parts.append("DSM+DTM")
    if any("error" not in c for c in chm_pairs):
        parts.append("CHM")
    if not parts:
        parts.append("no recognized outputs")

    info.update(
        flight_dates=sorted(set(shown_gps) | set(photo_dates)),
        flight_dates_gps_utc=gps_dates,
        gsd_cm=rnd(min(gsd_vals)) if gsd_vals else None,
        area_hectares=area_ha,
        area_method=area_method,
        point_count_total=point_total,
        files_present=", ".join(parts),
        file_counts=counts,
        total_bytes=total_bytes,
        point_clouds=point_clouds,
        rasters=rasters,
        photo_folders=photo_folders,
        dsm_dtm_pairs=chm_pairs,
        dsm_dtm_unpaired=unpaired,
        notes=notes,
    )
    return info


def run_inventory(root: Path, outdir: Path, sample_n: int) -> dict[str, Any]:
    root = root.resolve()
    projects = scan_projects(root)
    docs = [analyze_project(p, root, sample_n) for p in projects]

    doc: dict[str, Any] = {
        "tool": "inventory_pointclouds",
        "root": str(root),
        "sample": sample_n,
        "gps_utc_leap_second_offset_s": GPS_MINUS_UTC_S,
        "gps_time_interpretation": "each cloud's valid GPS times decide how they are read, and the header's bit only where they leave it open: "
                                  "at least %d percent inside the first GPS week is week time, which names no week, and gives no date; " % GPS_WEEK_SHARE_PER_CENT +
                                  "all above 1,000,000,000 is standard GPS time, not shifted, and its note says that Unix time would put the flight about ten years earlier; "
                                  "all at or below it, and not week time, is adjusted standard GPS time as the LAS standard says, "
                                  "with 1,000,000,000 s added; UTC = 1980-01-06 + t - %d s; "
                                  "times inside the first week beside later standard times are left out of the date and their share is noted; "
                                  "times above and below 1,000,000,000 together give no date unless both readings give the same days; "
                                  "a date more than one day later than today is not given" % GPS_MINUS_UTC_S,
        "library_versions": {k: v for k, v in VERSIONS.items()},
        "missing_libraries": {k: v for k, v in MISSING.items()},
        "projects": docs,
    }

    outdir.mkdir(parents=True, exist_ok=True)
    (outdir / "inventory.json").write_text(json.dumps(doc, indent=2, default=str) + "\n")
    (outdir / "inventory.md").write_text(render_markdown(doc) + "\n")
    return doc


def fmt_dates(dates: list[str]) -> str:
    if not dates:
        return "-"
    if len(dates) == 1:
        return dates[0]
    if len(dates) <= 4:
        return ", ".join(dates)
    # The span counts calendar days from the first date to the last, not the
    # number of distinct flight days.
    try:
        span = (dt.date.fromisoformat(dates[-1]) - dt.date.fromisoformat(dates[0])).days + 1
    except ValueError:
        return "%s to %s" % (dates[0], dates[-1])
    return "%s to %s (%d days)" % (dates[0], dates[-1], span)


def render_markdown(doc: dict[str, Any]) -> str:
    lines = [
        "# Photogrammetry inventory",
        "",
        "Root: `%s`" % doc["root"],
        "",
        "GPS time is read by each cloud's own times, with a fixed GPS-UTC leap-second offset of",
        "%d s (valid since 2017-01-01), so its dates are UTC.  A cloud whose GPS times" % doc["gps_utc_leap_second_offset_s"],
        "are at least %d%% inside one week carries week time, which names no week: its date is unknown." % GPS_WEEK_SHARE_PER_CENT,
        "Standard GPS time above 1,000,000,000 is taken as it is; it may be Unix time instead, which would put the flight",
        "about ten years earlier.  Standard GPS time at or below it is",
        "adjusted standard GPS time, as the LAS standard says, and 1,000,000,000 s is added first,",
        "so it is negative before 2011-09-14.  Times inside the first week beside later ones are left",
        "out of the date, and the row's Notes say what share.  Times above and below 1,000,000,000 in",
        "one cloud give no date, and so does a date more than one day later than today; the Notes say why.",
        "",
        "| Project | Kind | Flight dates | Hectares | GSD (cm) | Points | Files present | Notes |",
        "|---|---|---|---|---|---|---|---|",
    ]
    for p in doc["projects"]:
        lines.append(
            "| %s | %s | %s | %s | %s | %s | %s | %s |" % (
                p["name"],
                p["kind"],
                fmt_dates(p["flight_dates"]),
                "%.2f" % p["area_hectares"] if p["area_hectares"] is not None else "-",
                "%.1f" % p["gsd_cm"] if p["gsd_cm"] is not None else "-",
                "{:,}".format(p["point_count_total"]) if p["point_count_total"] else "-",
                p["files_present"],
                " ".join(p.get("notes") or []) or "-",
            )
        )
    if doc["missing_libraries"]:
        lines += ["", "Missing libraries (those checks were skipped): " + ", ".join(sorted(doc["missing_libraries"])) + ""]
    return "\n".join(lines)


def print_summary(doc: dict[str, Any], outdir: Path) -> None:
    print("Scanned %s: %d project group(s)" % (doc["root"], len(doc["projects"])))
    for p in doc["projects"]:
        print(
            "  [%s] %s | %s | %s | GSD %s cm | %s pts | %s" % (
                p["kind"],
                p["name"],
                fmt_dates(p["flight_dates"]),
                "%.2f ha" % p["area_hectares"] if p["area_hectares"] is not None else "- ha",
                "%.1f" % p["gsd_cm"] if p["gsd_cm"] is not None else "-",
                "{:,}".format(p["point_count_total"]) if p["point_count_total"] else "-",
                p["files_present"],
            )
        )
        for note in p.get("notes") or []:
            print("        note: %s" % note)
    if doc["missing_libraries"]:
        for name in sorted(doc["missing_libraries"]):
            print("  missing library: %s (%s) — related checks were skipped" % (name, doc["missing_libraries"][name]))
    print("Wrote %s and %s" % (outdir / "inventory.json", outdir / "inventory.md"))


# ---------------------------------------------------------------------------
# Selftest: synthetic tree with known values
# ---------------------------------------------------------------------------

CROSS = "EPSG:32631"  # projected CRS; coordinates are synthetic round numbers
E0, N0 = 250_000.0, 3_500_000.0  # matic_demo_project
E1, N1 = 251_000.0, 3_500_100.0  # odm_demo_project
E2, N2 = 252_000.0, 3_500_100.0  # loose tile
E3, N3 = 253_000.0, 3_500_000.0  # mapper_demo_project
E4, N4 = 254_000.0, 3_500_000.0  # reality_demo_project
E5, N5 = 2_000_000.0, 3_000_000.0  # units_demo_project, in US survey feet
E6, N6 = 2_000_000.0, 8_000_000.0  # the metre cloud with mixed scales; fine_grid folders also sit at a large origin
E7, N7 = 256_000.0, 3_500_000.0  # the canopy pairs with masks, none or mixed coordinate systems
FT_US = 1200.0 / 3937.0  # metres per US survey foot
FTUS = "EPSG:2264"  # a real projected CRS in US survey feet, so units are not metres
FLIGHT_A = dt.datetime(2026, 6, 15, 10, 0, 0)  # UTC, known date to recover
FLIGHT_B = dt.datetime(2026, 7, 1, 11, 0, 0)


def gps_seconds(flight_utc: dt.datetime, span_s: float, count: int) -> np.ndarray:
    t0 = (flight_utc + dt.timedelta(seconds=GPS_MINUS_UTC_S) - GPS_EPOCH).total_seconds()
    return np.linspace(t0, t0 + span_s, count)


def write_synthetic_tif(
    path: Path,
    bands: list[np.ndarray],
    x0: float,
    y_top: float,
    res: float,
    dtype: str,
    nodata: float | None = None,
    crs: Any = CROSS,
) -> None:
    import rasterio as rio
    from rasterio.transform import from_origin

    h, w = bands[0].shape
    profile = dict(driver="GTiff", height=h, width=w, count=len(bands), dtype=dtype, crs=crs,
                   transform=from_origin(x0, y_top, res, res))
    if nodata is not None:
        profile["nodata"] = nodata
    path.parent.mkdir(parents=True, exist_ok=True)
    with rio.open(path, "w", **profile) as dst:
        for i, band in enumerate(bands, start=1):
            dst.write(band.astype(dtype), i)


def write_synthetic_jpeg(path: Path, model: str, make: str, when: str) -> None:
    if pil_image is None:
        return
    path.parent.mkdir(parents=True, exist_ok=True)
    img = pil_image.new("RGB", (64, 64), (100, 150, 200))
    ex = pil_image.Exif()
    ex[271] = make
    ex[272] = model
    ex.get_ifd(0x8769)[36867] = when
    img.save(path, exif=ex)


def build_matic_project(base: Path) -> tuple[Path, np.ndarray, np.ndarray]:
    """PIX4Dmatic-style project: p4m file, 1_data images, DSM/DTM/ortho/reflectance, LAS+LAZ."""
    proj = base / "matic_demo_project"
    proj.mkdir(parents=True, exist_ok=True)
    (proj / "matic_demo_project.p4m").write_text('{"synthetic": true}\n')

    size = 200  # 200x200 m at 1 m -> 40,000 cells, below the CHM decimation cap
    yy, xx = np.mgrid[0:size, 0:size]
    px = E0 + xx + 0.5
    py = N0 + size - (yy + 0.5)
    rng = np.random.default_rng(42)
    dsm = np.full((size, size), 100.0, dtype="float32")
    spots = [(rng.uniform(E0 + 10, E0 + 190), rng.uniform(N0 + 10, N0 + 190)) for _ in range(20)]
    for cx, cy in spots:
        dsm[(px - cx) ** 2 + (py - cy) ** 2 <= 25.0] = 112.0  # 20 trees, 12 m tall, r=5 m
    dtm = np.full((size, size), 100.0, dtype="float32")
    write_synthetic_tif(proj / "matic_demo_dsm.tif", [dsm], E0, N0 + size, 1.0, "float32")
    write_synthetic_tif(proj / "matic_demo_dtm.tif", [dtm], E0, N0 + size, 1.0, "float32")

    fine = (np.add.outer(np.arange(400), np.arange(400)) % 251).astype("uint8")
    write_synthetic_tif(
        proj / "matic_demo_orthomosaic.tif",
        [fine, fine + 30, fine + 60],  # uint8 addition wraps; modulus unnecessary
        E0, N0 + size, 0.5, "uint8",
    )
    refl = np.linspace(0, 200, 400 * 400, dtype="float32").reshape(400, 400)
    write_synthetic_tif(proj / "matic_demo_transparent_reflectance.tif", [refl], E0, N0 + size, 0.5, "float32")

    n = 60_000
    las = laspy.create(point_format=7, file_version="1.4")  # pf6 carries no RGB per LAS 1.4
    las.header.offsets = np.array([E0, N0, 0.0])
    las.header.scales = np.array([0.001, 0.001, 0.001])
    las.x = np.tile(np.linspace(E0, E0 + 200, 300), 200)
    las.y = np.repeat(np.linspace(N0, N0 + 200, 200), 300)
    las.z = np.full(n, 100.0)
    las.gps_time = gps_seconds(FLIGHT_A, 3599.0, n)
    las.classification = np.where(np.arange(n) % 10 == 0, 5, 2).astype("uint8")
    las.red = np.full(n, 30_000, "uint16")
    las.green = np.full(n, 40_000, "uint16")
    las.blue = np.full(n, 50_000, "uint16")
    las.return_number = np.ones(n, "uint8")
    las.number_of_returns = np.ones(n, "uint8")
    try:
        from laspy.vlrs.known import WktCoordinateSystemVlr

        las.vlrs.append(WktCoordinateSystemVlr('PROJCS["Synthetic UTM",AUTHORITY["EPSG","32631"]]'))
    except Exception:
        pass
    las.write(str(proj / "matic_demo_point_cloud.las"))
    if lazrs is not None:
        las.write(str(proj / "matic_demo_point_cloud.laz"))

    for i, hhmm in enumerate(("10:05:00", "10:30:00", "10:55:00")):
        write_synthetic_jpeg(proj / "1_data" / ("IMG_%04d.JPG" % (1001 + i)), "DemoCam One", "DemoCam",
                             "2026:06:15 " + hhmm)
    return proj, dsm, dtm


def geotiff_keys_record(keys: list[tuple[int, int]]) -> bytes:
    """A GeoTIFF keys record (TIFF tag 34735) holding short-value keys."""
    return struct.pack("<HHHH", 1, 1, 0, len(keys)) + b"".join(
        struct.pack("<HHHH", k, 0, 1, v) for k, v in keys
    )


def geotiff_keys_vlr(epsg: int, geographic: int = 0) -> bytes:
    """GeoTIFF keys record (TIFF tag 34735).

    With `geographic` it holds a GeographicTypeGeoKey (2048) first, then the
    ProjectedCSTypeGeoKey (3072), the order a real file uses.
    """
    return geotiff_keys_record(([(2048, geographic)] if geographic else []) + [(3072, epsg)])


def build_mapper_project(base: Path) -> dict[str, float]:
    """...  Returns the crowns' own facts, so the self-test can check the
    canopy model against them."""
    """PIX4Dmapper-style project holding the cases the first selftest missed.

    - a DSM finer (0.5 m, with bumps) than its DTM (1 m, flat): the canopy
      height model must still come out as DSM minus DTM, the right way up;
    - a 250,000-point cloud, so the sample reservoir fills across chunks;
    - GPS time 0 on every seventh point: the unset sentinel must be dropped;
    - a CRS stored only as a GeoTIFF keys VLR, with no WKT VLR;
    - a second project nested inside this one: it must get its own row.
    """
    proj = base / "mapper_demo_project"
    (proj / "1_data").mkdir(parents=True, exist_ok=True)
    (proj / "2_densification").mkdir(parents=True, exist_ok=True)
    (proj / "3_dsm_mosaic").mkdir(parents=True, exist_ok=True)
    (proj / "mapper_demo_project.p4d").write_text('{"synthetic": true}\n')

    size = 200  # 200 x 200 cells at 0.5 m -> a 100 x 100 m tile
    crown_m, tree_m = 6.0, 10.0  # each crown: 6 m in radius, 10 m tall
    yy, xx = np.mgrid[0:size, 0:size]
    px = E3 + (xx + 0.5) * 0.5
    py = N3 + 100.0 - (yy + 0.5) * 0.5
    dsm = np.full((size, size), 50.0, dtype="float32")
    for cx, cy in [(E3 + 20, N3 + 20), (E3 + 50, N3 + 40), (E3 + 75, N3 + 70), (E3 + 40, N3 + 85)]:
        dsm[(px - cx) ** 2 + (py - cy) ** 2 <= crown_m ** 2] = 50.0 + tree_m  # 4 trees
    dtm = np.full((100, 100), 50.0, dtype="float32")  # 1 m pixels, same extent
    write_synthetic_tif(proj / "3_dsm_mosaic" / "mapper_demo_dsm.tif", [dsm], E3, N3 + 100.0, 0.5, "float32")
    write_synthetic_tif(proj / "3_dsm_mosaic" / "mapper_demo_dtm.tif", [dtm], E3, N3 + 100.0, 1.0, "float32")
    crown_share = float((dsm > 50.5).mean())

    n = 250_000
    las = laspy.create(point_format=7, file_version="1.4")
    las.header.offsets = np.array([E3, N3, 0.0])
    las.header.scales = np.array([0.001, 0.001, 0.001])
    las.x = np.tile(np.linspace(E3, E3 + 100, 500), 500)
    las.y = np.repeat(np.linspace(N3, N3 + 100, 500), 500)
    las.z = np.full(n, 50.0)
    gps = gps_seconds(FLIGHT_A, 7200.0, n)
    gps[np.arange(n) % 7 == 0] = 0.0
    las.gps_time = gps
    las.classification = np.where(np.arange(n) % 5 == 0, 5, 2).astype("uint8")
    las.vlrs.append(
        laspy.VLR(user_id="LASF_Projection", record_id=34735, description="GeoTIFF keys",
                  record_data=geotiff_keys_vlr(32631))
    )
    las.write(str(proj / "2_densification" / "mapper_demo_point_cloud.las"))
    write_synthetic_jpeg(proj / "1_data" / "IMG_2001.JPG", "DemoCam Four", "DemoCam", "2026:06:15 09:10:00")

    # PIX4D writes its orthomosaic into a folder inside the flight.  The name
    # alone would pass for a PIX4Dmatic project, and it must stay with this one.
    (proj / "3_dsm_mosaic" / "2_dsm_orthomosaic").mkdir(parents=True, exist_ok=True)
    band = np.zeros((200, 200), "uint8")
    write_synthetic_tif(proj / "3_dsm_mosaic" / "2_dsm_orthomosaic" / "orthomosaic.tif", [band, band, band],
                        E3, N3 + 100.0, 0.5, "uint8")

    # A coordinate record with both keys: the projected one must win.
    both = laspy.create(point_format=1, file_version="1.2")
    both.header.offsets = np.array([E3, N3, 0.0])
    both.x = np.linspace(E3, E3 + 10, 100)
    both.y = np.repeat(N3, 100)
    both.z = np.full(100, 50.0)
    both.gps_time = gps_seconds(FLIGHT_B, 60.0, 100)
    both.vlrs.append(
        laspy.VLR(user_id="LASF_Projection", record_id=34735, description="GeoTIFF keys",
                  record_data=geotiff_keys_vlr(32631, geographic=4326))
    )
    both.write(str(proj / "2_densification" / "both_keys_point_cloud.las"))

    # An unreadable .las beside a readable .laz of the same cloud.
    twins = proj / "twins"
    twins.mkdir(parents=True, exist_ok=True)
    (twins / "cloud_a.las").write_bytes(b"not a point cloud: truncated on purpose")
    if lazrs is not None:
        good = laspy.create(point_format=1, file_version="1.2")
        good.header.offsets = np.array([E3, N3, 0.0])
        good.x = np.linspace(E3, E3 + 10, 1000)
        good.y = np.repeat(N3, 1000)
        good.z = np.full(1000, 50.0)
        good.gps_time = gps_seconds(FLIGHT_B, 60.0, 1000)
        good.write(str(twins / "cloud_a.laz"))

    # An OpenDroneMap project nested inside this one: it is known by its
    # odm_* folders and its project.json, and it must get its own row.
    nested_odm = proj / "nested_odm"
    (nested_odm / "odm_filterpoints").mkdir(parents=True, exist_ok=True)
    (nested_odm / "project.json").write_text('{"synthetic": true}\n')
    nodm = laspy.create(point_format=1, file_version="1.2")
    nodm.header.offsets = np.array([E3, N3, 0.0])
    nodm.header.scales = np.array([0.001, 0.001, 0.001])
    nodm.x = np.linspace(E3, E3 + 10, 40)
    nodm.y = np.repeat(N3, 40)
    nodm.z = np.full(40, 50.0)
    nodm.gps_time = gps_seconds(FLIGHT_B, 60.0, 40)
    nodm.write(str(nested_odm / "nested_odm_point_cloud.las"))

    inner = proj / "inner_flight"
    inner.mkdir(parents=True, exist_ok=True)
    (inner / "inner_flight.p4m").write_text('{"synthetic": true}\n')
    small = laspy.create(point_format=1, file_version="1.2")
    small.header.offsets = np.array([E3, N3, 0.0])
    small.x = np.linspace(E3, E3 + 10, 50)
    small.y = np.repeat(N3, 50)
    small.z = np.full(50, 50.0)
    small.gps_time = gps_seconds(FLIGHT_B, 60.0, 50)
    small.write(str(inner / "inner_point_cloud.las"))
    return {"share": crown_share, "height": tree_m, "radius": crown_m, "cell": 1.0}


def build_reality_project(base: Path) -> None:
    """RealityCapture-style project: an .rcproj file and an orthomosaic."""
    proj = base / "reality_demo_project"
    proj.mkdir(parents=True, exist_ok=True)
    (proj / "scene.rcproj").write_text('{"synthetic": true}\n')
    band = (np.add.outer(np.arange(80), np.arange(80)) % 97).astype("uint8")
    write_synthetic_tif(proj / "scene_orthomosaic.tif", [band], E4, N4 + 40.0, 0.5, "uint8")


def build_odm_project(base: Path) -> Path:
    """OpenDroneMap-style project with a finer DTM than DSM (exercises resampling)."""
    proj = base / "odm_demo_project"
    (proj / "odm_filterpoints").mkdir(parents=True, exist_ok=True)
    (proj / "project.json").write_text('{"synthetic": true}\n')
    (proj / "odm_filterpoints" / "point_stats.json").write_text('{"synthetic": true}\n')

    size = 50  # 50x50 m extent
    dsm = np.full((size, size), 100.0, dtype="float32")  # 1.0 m pixels
    dtm = np.full((size * 2, size * 2), 100.0, dtype="float32")  # 0.5 m pixels, same extent
    write_synthetic_tif(proj / "odm_dem" / "dsm.tif", [dsm], E1, N1 + size, 1.0, "float32")
    write_synthetic_tif(proj / "odm_dem" / "dtm.tif", [dtm], E1, N1 + size, 0.5, "float32")

    ortho = (np.add.outer(np.arange(200), np.arange(200)) % 199).astype("uint8")
    write_synthetic_tif(
        proj / "odm_texturing" / "odm_orthophoto.tif",
        [ortho, ortho + 40, ortho + 80],
        E1, N1 + size, 0.25, "uint8",
    )

    n = 20_000
    las = laspy.create(point_format=1, file_version="1.2")
    las.header.offsets = np.array([E1, N1, 0.0])
    las.header.scales = np.array([0.001, 0.001, 0.001])
    las.x = np.tile(np.linspace(E1, E1 + 50, 100), 200)
    las.y = np.repeat(np.linspace(N1, N1 + 50, 200), 100)
    las.z = np.full(n, 100.0)
    las.gps_time = gps_seconds(FLIGHT_B, 1200.0, n)
    out = proj / "odm_georeferencing" / ("odm_georeferenced_model.laz" if lazrs is not None else "odm_georeferenced_model.las")
    out.parent.mkdir(parents=True, exist_ok=True)
    las.write(str(out))

    for i, hhmm in enumerate(("09:30:00", "09:45:00")):
        write_synthetic_jpeg(proj / "images" / ("img_%03d.jpg" % (1 + i)), "DemoCam Two", "DemoCam",
                             "2026:07:01 " + hhmm)
    return proj


def build_loose_files(base: Path) -> None:
    tiles = base / "loose_tiles"
    tiles.mkdir(parents=True, exist_ok=True)
    write_synthetic_tif(tiles / "tile_0001.tif", [np.zeros((32, 32), "float32")], E2, N2 + 32, 1.0, "float32")
    ply_lines = ["ply", "format ascii 1.0", "element vertex 10",
                 "property float x", "property float y", "property float z",
                 "property ushort red", "property ushort green", "property ushort blue",
                 "end_header"]
    ply_lines += ["%d.0 %d.0 %d.0 100 200 300" % (i, i, 10 + i) for i in range(10)]
    (tiles / "cloud_0001.ply").write_text("\n".join(ply_lines) + "\n")
    write_synthetic_jpeg(base / "loose_photos" / "img_001.jpg", "DemoCam Three", "DemoCam", "2026:05:01 08:00:00")


# WKT of the feet CRS as files carry it: the geographic degree unit comes first,
# then the projected one.  The second form appends a vertical system after the
# closing bracket, the way older American lidar files do.
FTUS_WKT = (
    'PROJCS["NAD83 / North Carolina (ftUS)",GEOGCS["NAD83",DATUM["North_American_Datum_1983",'
    'SPHEROID["GRS 1980",6378137,298.257222101]],PRIMEM["Greenwich",0],UNIT["degree",0.0174532925199433]],'
    'PROJECTION["Lambert_Conformal_Conic_2SP"],PARAMETER["standard_parallel_1",34.33333333333334],'
    'PARAMETER["standard_parallel_2",36.16666666666666],PARAMETER["latitude_of_origin",33.75],'
    'PARAMETER["central_meridian",-79],PARAMETER["false_easting",2000000],PARAMETER["false_northing",0],'
    'UNIT["US survey foot",0.3048006096012192,AUTHORITY["EPSG","9003"]],AXIS["X",EAST],AXIS["Y",NORTH],'
    'AUTHORITY["EPSG","2264"]]'
)
FTUS_WKT_WITH_FEET_HEIGHTS = FTUS_WKT + (
    ',VERTCS["NAVD88 (ftUS)",VDATUM["North American Vertical Datum 1988"],AXIS[3,up],'
    'UNIT["US survey foot",0.3048006096012192,AUTHORITY["EPSG","9003"]]]'
)


def compound_wkt(ground_epsg: int, height_epsg: int, name: str) -> str:
    """WKT of a ground CRS joined to a vertical CRS (needs pyproj)."""
    return 'COMPOUNDCRS["%s",%s,%s]' % (
        name, pyproj.CRS.from_epsg(ground_epsg).to_wkt().replace("\n", ""),
        pyproj.CRS.from_epsg(height_epsg).to_wkt().replace("\n", ""))


def geotiff_keys_vlr_for_keys(keys: list[tuple[int, int]]) -> laspy.VLR:
    return laspy.VLR(user_id="LASF_Projection", record_id=34735, description="GeoTIFF keys",
                     record_data=geotiff_keys_record(keys))


def write_synthetic_las(
    path: Path, x: np.ndarray, y: np.ndarray, z: np.ndarray, scales: list[float], offsets: list[float],
    vlrs: list[Any] = (),
) -> None:
    las = laspy.create(point_format=1, file_version="1.2")
    las.header.scales = np.array(scales)
    las.header.offsets = np.array(offsets)
    las.x, las.y, las.z = x, y, z
    for vlr in vlrs:
        las.vlrs.append(vlr)
    path.parent.mkdir(parents=True, exist_ok=True)
    las.write(str(path))


def build_units_project(base: Path) -> None:
    """One loose folder of point clouds whose scale and offset mean different things.

    - feet by GeoTIFF keys: the ground keyed as EPSG 2264, the height unit as metre
    - the same feet by WKT text, which states no vertical system
    - feet by WKT with a vertical system appended after the projection, in feet
    - a compound WKT (needs pyproj): feet on the ground, metres in height
    - a centimetre grid with no coordinate record at all
    - a metre cloud with three different scales and a large offset
    """
    from laspy.vlrs.known import WktCoordinateSystemVlr

    proj = base / "units_demo_project"
    grid = 100
    fx = np.tile(np.linspace(E5, E5 + 100, grid), grid)
    fy = np.repeat(np.linspace(N5, N5 + 100, grid), grid)
    z = np.full(fx.size, 100.0)
    centimeter, origin = [0.01, 0.01, 0.01], [E5, N5, 0.0]
    feet_keys = [(3072, 2264), (4096, 5703), (GEOTIFF_KEY_VERTICAL_UNIT, 9001)]
    write_synthetic_las(proj / "feet_keys.las", fx, fy, z, centimeter, origin,
                        [geotiff_keys_vlr_for_keys(feet_keys)])
    write_synthetic_las(proj / "feet_wkt.las", fx, fy, z, centimeter, origin, [WktCoordinateSystemVlr(FTUS_WKT)])
    write_synthetic_las(proj / "feet_wkt_appended_heights.las", fx, fy, z, centimeter, origin,
                        [WktCoordinateSystemVlr(FTUS_WKT_WITH_FEET_HEIGHTS)])
    write_synthetic_las(proj / "no_coordinate_record.las", fx, fy, z, centimeter, origin)
    if pyproj is not None:
        write_synthetic_las(proj / "feet_compound_wkt.las", fx, fy, z, centimeter, origin,
                            [WktCoordinateSystemVlr(compound_wkt(2264, 5703, "feet on the ground, metre heights"))])
    n = 400
    mx = np.tile(np.linspace(E6, E6 + 2, 20), 20)
    my = np.repeat(np.linspace(N6, N6 + 2, 20), 20)
    write_synthetic_las(proj / "metre_mixed_scales.las", mx, my, np.full(n, 100.0), [0.01, 0.02, 0.001], [E6, N6, 100.0],
                        [geotiff_keys_vlr_for_keys([(3072, 32617)])])


def build_units_pairs(base: Path) -> dict[str, float]:
    """Canopy pairs that each break one assumption, each in its own loose folder.
    Returns the crowns' share of the tile, for the threshold checks."""
    size = 100
    yy, xx = np.mgrid[0:size, 0:size]
    px, py = xx + 0.5, size - (yy + 0.5)  # cell centres in file units from the tile's corner
    crown = np.zeros((size, size), bool)
    for cx, cy in ((20, 20), (50, 40), (75, 70), (40, 85)):
        crown |= (px - cx) ** 2 + (py - cy) ** 2 <= 36.0  # four crowns six units in radius
    crown_share = float(crown.mean())
    top = N5 + size

    def pair(folder: str, dsm: np.ndarray, dtm: np.ndarray, dsm_crs: Any, dtm_crs: Any, res: float = 1.0,
             dtype: str = "float32", dsm_nodata: float | None = None, dtm_nodata: float | None = None,
             dtm_x0: float | None = None, dtm_y0: float | None = None) -> None:
        d = base / folder
        write_synthetic_tif(d / "demo_dsm.tif", [dsm], E5, top, res, dtype, nodata=dsm_nodata, crs=dsm_crs)
        write_synthetic_tif(d / "demo_dtm.tif", [dtm], E5 if dtm_x0 is None else dtm_x0,
                            top if dtm_y0 is None else dtm_y0, res, dtype, nodata=dtm_nodata, crs=dtm_crs)

    # feet on the ground and in the heights, with no vertical system stated
    ground_ft = 100.0 / FT_US
    pair("feet_pair", np.where(crown, ground_ft + 10.0, ground_ft).astype("float32"),
         np.full((size, size), ground_ft, dtype="float32"), FTUS, FTUS)
    # the same ground, heights in feet on the DSM and in metres on the DTM
    if pyproj is not None:
        pair("mixed_heights_pair", np.where(crown, ground_ft + 10.0, ground_ft).astype("float32"),
             np.full((size, size), 100.0, dtype="float32"),
             compound_wkt(2264, 6360, "feet on the ground, feet in height"),
             compound_wkt(2264, 5703, "feet on the ground, metres in height"))
    # one-centimetre pixels at a large origin
    fine, cells = 200, 0.01
    fyy, fxx = np.mgrid[0:fine, 0:fine]
    fx_, fy_ = (fxx + 0.5) * cells, fine * cells - (fyy + 0.5) * cells
    small = np.zeros((fine, fine), bool)
    for cx, cy in ((0.4, 0.4), (1.2, 0.9), (1.6, 1.5)):
        small |= (fx_ - cx) ** 2 + (fy_ - cy) ** 2 <= 0.09  # crowns 0.3 m in radius
    ground = 5.0 + 0.5 * fx_  # a slope, so a misplaced cell shows
    fine_dsm = np.where(small, ground + 2.0, ground).astype("float32")
    pair("fine_grid_same", fine_dsm, ground.astype("float32"), CROSS, CROSS, cells)
    # the DTM on the same surface but with its origin 1.5 cells to the right
    pair("fine_grid_shifted", fine_dsm, (5.0 + 0.5 * (fx_ + 1.5 * cells)).astype("float32"), CROSS, CROSS, cells,
         dtm_x0=E5 + 1.5 * cells)
    pair("fine_grid_noise", fine_dsm, ground.astype("float32"), CROSS, CROSS, cells, dtm_x0=E5 + 1e-7, dtm_y0=top - 2e-8)
    # no coordinate system at all
    pair("no_crs_pair", np.where(crown, 110.0, 100.0).astype("float32"), np.full((size, size), 100.0, dtype="float32"), None, None)
    # masks: a 20 by 20 hole as nodata in one file, none in the other
    hole = np.zeros((size, size), bool)
    hole[10:30, 10:30] = True
    dsm_u16 = (500 + 10 * crown).astype("uint16")
    dsm_u16[hole] = 0
    pair("mask_pair", dsm_u16, np.full((size, size), 500.0, dtype="float32"), CROSS, CROSS, dtype="uint16", dsm_nodata=0)
    dtm_hole = np.full((size, size), 500.0, dtype="float32")
    dtm_hole[hole] = -9999.0
    pair("mask_pair_dtm", np.where(crown, 510.0, 500.0).astype("float32"), dtm_hole, CROSS, CROSS, dtm_nodata=-9999.0)
    # one file with a coordinate system and one without; and a pair in degrees
    pair("one_crs_pair", np.where(crown, 110.0, 100.0).astype("float32"), np.full((size, size), 100.0, dtype="float32"), CROSS, None)
    pair("degrees_pair", np.where(crown, 110.0, 100.0).astype("float32"), np.full((size, size), 100.0, dtype="float32"),
         "EPSG:4326", "EPSG:4326")
    return {"crown_share": crown_share}


def approx(a: float, b: float, tol: float) -> bool:
    return abs(a - b) <= tol


def selftest(scripts_dir: Path, sample_n: int) -> int:
    base = scripts_dir.parent / "testdata"
    st_root = base / "selftest"
    outdir = base / "selftest-inventory"
    for d in (st_root, outdir):
        if d.exists():
            shutil.rmtree(d)

    print("Building synthetic tree under %s" % st_root)
    proj_m, dsm, dtm = build_matic_project(st_root)
    build_odm_project(st_root)
    build_loose_files(st_root)
    m_facts = build_mapper_project(st_root)
    build_reality_project(st_root)
    build_units_project(st_root)
    units_facts = build_units_pairs(st_root)
    expected_above = float(((dsm.astype("float64") - dtm.astype("float64")) > 0.5).mean())
    expected_pits = float(((dsm.astype("float64") - dtm.astype("float64")) < -0.3).mean())

    print("Running inventory on the synthetic tree (sample=%d)" % sample_n)
    doc = run_inventory(st_root, outdir, sample_n)

    failures: list[str] = []
    passes: list[str] = []

    def check(name: str, cond: bool, detail: str = "") -> None:
        (passes if cond else failures).append(name + (": " + detail if detail and not cond else ""))
        print(("PASS  %s" if cond else "FAIL  %s") % name + ("" if cond else "  [%s]" % detail))

    kinds = {p["kind"] for p in doc["projects"]}
    names = {p["name"] for p in doc["projects"]}
    check("project kinds detected", {"pix4dmatic", "opendronemap", "loose"} <= kinds, str(sorted(kinds)))
    check("two loose groups", sum(1 for n in names if n in ("loose_photos (loose)", "loose_tiles (loose)")) == 2,
          str(sorted(names)))

    proj = next((p for p in doc["projects"] if p["kind"] == "pix4dmatic" and p["name"] == "matic_demo_project"), None)
    if proj is None:
        failures.append("matic project missing")
        print("FAIL  matic project present")
        return 1

    lasinfo = next((c for c in proj["point_clouds"] if c["path"].endswith(".las")), {})
    check("LAS version 1.4", lasinfo.get("format") == "LAS 1.4", str(lasinfo.get("format")))
    check("LAS point format 7 (RGB+GPS carrier; pf6 has no RGB per spec)",
          lasinfo.get("point_format_id") == 7, str(lasinfo.get("point_format_id")))
    check("LAS point count 60000", lasinfo.get("point_count") == 60_000, str(lasinfo.get("point_count")))
    check("LAS RGB present", lasinfo.get("rgb") is True, str(lasinfo.get("rgb")))
    matic_k = min(sample_n, 60_000)
    mh = lasinfo.get("classification_histogram", {})
    check("LAS classification 90/10 (exactly 54000/60000 when every point is kept)",
          approx(mh.get("2", 0) / matic_k, 0.9, 0.03) and approx(mh.get("5", 0) / matic_k, 0.1, 0.03)
          and (sample_n < 60_000 or (mh.get("2") == 54_000 and mh.get("5") == 6_000)),
          str(mh))
    check("LAS and its LAZ twin count once: 60000 points", proj.get("point_count_total") == 60_000,
          str(proj.get("point_count_total")))
    check("LAS flight date 2026-06-15", lasinfo.get("flight_dates_gps") == ["2026-06-15"],
          str(lasinfo.get("flight_dates_gps")))
    if pyproj is not None:
        check("LAS points per m2 ~1.5", approx(float(lasinfo.get("points_per_m2", 0)), 1.5, 0.01),
              str(lasinfo.get("points_per_m2")))
    else:
        # this synthetic WKT names its CRS by code only and has no unit clause
        check("LAS points per m2 left empty without pyproj when the WKT has no unit clause",
              lasinfo.get("points_per_m2") is None and "points_per_square_unit" in lasinfo,
              str({k: lasinfo.get(k) for k in ("points_per_m2", "points_per_square_unit")}))
    b = lasinfo.get("bounds", {})
    check("LAS bounds ~[250000..250200, 3500000..3500200]",
          approx(float(b.get("min", [0, 0])[0]), E0, 1.0)
          and approx(float(b.get("max", [0, 0])[0]), E0 + 200, 1.0)
          and approx(float(b.get("min", [0, 0, 0])[1]), N0, 1.0)
          and approx(float(b.get("max", [0, 0, 0])[1]), N0 + 200, 1.0),
          str(b))
    check("LAS CRS EPSG:32631 from WKT VLR",
          (lasinfo.get("crs") or {}).get("epsg") == 32631, str(lasinfo.get("crs")))
    check("LAS return counts [60000]", lasinfo.get("return_counts") == [60_000], str(lasinfo.get("return_counts")))

    if lazrs is not None and laspy is not None:
        laz = next((c for c in proj["point_clouds"] if c["path"].endswith(".laz")), {})
        check("LAZ read via lazrs, 60000 points", laz.get("point_count") == 60_000, str(laz.get("point_count")))
    else:
        check("LAZ skipped cleanly when lazrs missing", True)

    rasters = {r["role"]: r for r in proj["rasters"]}
    check("DSM GSD 100 cm", approx(float(rasters["dsm"]["gsd_cm"]), 100.0, 1e-6), str(rasters["dsm"].get("gsd_cm")))
    check("orthomosaic GSD 50 cm", approx(float(rasters["orthophoto"]["gsd_cm"]), 50.0, 1e-6),
          str(rasters["orthophoto"].get("gsd_cm")))
    check("project GSD min 50 cm", approx(float(proj["gsd_cm"]), 50.0, 1e-6), str(proj["gsd_cm"]))
    check("DSM decimated stats present", "percentiles" in rasters["dsm"].get("band_stats", [{}])[0],
          str(rasters["dsm"].get("band_stats", [{}])[0].get("percentiles")))

    chm = proj["dsm_dtm_pairs"][0]
    check("CHM hectares 4.0", approx(float(chm["covered_area_hectares"]), 4.0, 1e-4),
          str(chm.get("covered_area_hectares")))
    check("CHM pits share 0.0", approx(float(chm["share_below_-0.3m"]), expected_pits, 1e-6),
          str(chm.get("share_below_-0.3m")))
    check("CHM above-0.5 share matches generator",
          approx(float(chm["share_above_0.5m"]), expected_above, 1e-6),
          "%s vs %s" % (chm.get("share_above_0.5m"), expected_above))
    check("CHM median 0.0 (only 20 tree crowns)", approx(float(chm["chm_m"]["percentiles"]["p50"]), 0.0, 1e-6),
          str(chm["chm_m"]["percentiles"]["p50"]))

    photos = proj["photo_folders"][0]
    check("matic photos 3, DemoCam One, date 2026-06-15",
          photos["count"] == 3
          and photos["camera_models"] == ["DemoCam One"]
          and photos["dates"] == ["2026-06-15"],
          str({k: photos.get(k) for k in ("count", "camera_models", "dates")}))
    check("project flight dates 2026-06-15", proj["flight_dates"] == ["2026-06-15"], str(proj["flight_dates"]))

    odm = next((p for p in doc["projects"] if p["kind"] == "opendronemap" and p["name"] == "odm_demo_project"), {})
    check("ODM project detected with model laz/las", bool(odm.get("point_clouds")), str(odm.get("point_clouds")))
    if odm.get("point_clouds"):
        odmpc = odm["point_clouds"][0]
        check("ODM model 20000 points, date 2026-07-01",
              odmpc.get("point_count") == 20_000 and odmpc.get("flight_dates_gps") == ["2026-07-01"],
              str({k: odmpc.get(k) for k in ("point_count", "flight_dates_gps")}))
    check("ODM GSD min 25 cm", approx(float(odm.get("gsd_cm") or 0), 25.0, 1e-6), str(odm.get("gsd_cm")))
    odm_chm = (odm.get("dsm_dtm_pairs") or [{}])[0]
    check("ODM CHM 0.25 ha via resampling (finer DTM to coarser DSM)",
          approx(float(odm_chm.get("covered_area_hectares", 0)), 0.25, 1e-4)
          and odm_chm.get("resampled_fine_to_coarse") is True,
          str({k: odm_chm.get(k) for k in ("covered_area_hectares", "resampled_fine_to_coarse")}))

    loose = [p for p in doc["projects"] if p["kind"] == "loose"]
    plyproj = next((p for p in loose if any(c.get("kind") == "ply" for c in p["point_clouds"])), None)
    check("loose PLY header peek, 10 vertices",
          plyproj is not None and plyproj["point_clouds"][0].get("vertices") == 10,
          str(plyproj["point_clouds"][0] if plyproj else None))
    photo_loose = next((p for p in loose if p["photo_folders"]), None)
    check("loose JPEG date 2026-05-01",
          photo_loose is not None and photo_loose["flight_dates"] == ["2026-05-01"],
          str(photo_loose["flight_dates"] if photo_loose else None))

    # --- cases the first review found missing ------------------------------
    mp = next((p for p in doc["projects"] if p["kind"] == "pix4dmapper"), None)
    check("PIX4Dmapper project detected by its .p4d file, with 1_data beside it",
          mp is not None and mp["name"] == "mapper_demo_project",
          str(sorted((p["name"], p["kind"]) for p in doc["projects"])))
    mp_chm = (mp.get("dsm_dtm_pairs") or [{}])[0] if mp else {}
    # Putting the finer DSM on the coarser grid spreads each crown edge by
    # about one coarse cell.  So the share above 0.5 m lies between the
    # crowns' own share and that of crowns one cell wider, and the mean keeps
    # the crowns' volume: tree height times their share.
    mp_above = float(mp_chm.get("share_above_0.5m", -1.0))
    m_grown = m_facts["share"] * ((m_facts["radius"] + m_facts["cell"]) / m_facts["radius"]) ** 2
    check("CHM right way up when the DSM is finer than the DTM",
          mp_chm.get("dsm_was_finer") is True
          and m_facts["share"] - 1e-6 <= mp_above <= m_grown + 1e-6
          and approx(float(mp_chm.get("chm_m", {}).get("mean", 0.0)), m_facts["height"] * m_facts["share"], 0.01)
          and approx(float(mp_chm.get("chm_m", {}).get("max", 0.0)), m_facts["height"], 0.01)
          and approx(float(mp_chm.get("chm_m", {}).get("percentiles", {}).get("p50", -1.0)), 0.0, 1e-6),
          "share %.4f, crowns %.4f to %.4f; %s" % (mp_above, m_facts["share"], m_grown,
                                                 str({k: mp_chm.get(k) for k in ("dsm_was_finer", "chm_m")})))

    # --- cases the second review found missing -----------------------------
    nested = [p["name"] for p in doc["projects"]
              if p["name"].startswith("mapper_demo_project/")
              and not p["name"].endswith("inner_flight")
              and not p["name"].endswith("nested_odm")]
    check("a flight's own output folder stays with the flight",
          not nested and any("orthomosaic.tif" in r["path"] for r in mp.get("rasters", [])),
          str(nested))
    if lazrs is not None:
        twin = next((c for c in mp["point_clouds"] if c["path"].endswith("cloud_a.laz")), {})
        bad = next((c for c in mp["point_clouds"] if c["path"].endswith("cloud_a.las")), {})
        check("an unreadable LAS does not hide its readable LAZ twin",
              bool(bad.get("error")) and twin.get("point_count") == 1000,
              "las error: %s; laz points: %s" % (str(bad.get("error"))[:60], twin.get("point_count")))
    else:
        check("LAZ twin check skipped cleanly when lazrs missing", True)
    bothk = next((c for c in mp["point_clouds"] if c["path"].endswith("both_keys_point_cloud.las")), {})
    check("a projected key wins over a geographic one",
          (bothk.get("crs") or {}).get("epsg") == 32631 and "projected" in str((bothk.get("crs") or {}).get("source")),
          str(bothk.get("crs")))
    import types as _types

    class _BadKeys:
        description = "GeoTIFF keys"

        @property
        def geo_keys(self):
            raise RuntimeError("synthetic: malformed geo keys")

    try:
        guarded = las_crs(_types.SimpleNamespace(vlrs=[_BadKeys()], evlrs=[]))
    except Exception as exc:  # pragma: no cover - the check below reports it
        guarded = exc
    check("a malformed coordinate record costs only the CRS", guarded is None, repr(guarded))
    raw_both = _types.SimpleNamespace(geo_keys=None, record_id=34735, description="GeoTIFF keys",
                                      record_data=lambda: geotiff_keys_vlr(32631, geographic=4326))
    raw_none = _types.SimpleNamespace(geo_keys=None, record_id=34735, description="GeoTIFF keys",
                                      record_data=lambda: b"\x01\x00")
    check("a raw GeoTIFF keys record: projected first, and a truncated one is None",
          (las_crs(_types.SimpleNamespace(vlrs=[raw_both], evlrs=[])) or {}).get("epsg") == 32631
          and las_crs(_types.SimpleNamespace(vlrs=[raw_none], evlrs=[])) is None)
    total = 250_000 + 100 + (1000 if lazrs is not None else 0)
    check("mapper project points: %d" % total, mp.get("point_count_total") == total, str(mp.get("point_count_total")))

    big = next((c for c in (mp or {}).get("point_clouds", []) if c["path"].endswith("mapper_demo_point_cloud.las")), {})
    expected_k = min(sample_n, 250_000)
    hist = big.get("classification_histogram", {})
    got2 = hist.get("2", 0) / max(1, expected_k)
    got5 = hist.get("5", 0) / max(1, expected_k)
    check("250,000-point cloud: %d points sampled across chunks" % expected_k,
          big.get("sample_size") == expected_k, str({k: big.get(k) for k in ("sample_size", "sample_source")}))
    check("250,000-point cloud: class shares about 80/20 in the sample",
          0.76 <= got2 <= 0.84 and 0.16 <= got5 <= 0.24, "class 2 %.3f, class 5 %.3f" % (got2, got5))
    check("unset GPS time (0) is dropped and no 1980-01-05 appears",
          big.get("flight_dates_gps") == ["2026-06-15"]
          and float(big.get("gps_time_min", 0.0)) > 0
          and abs(int(big.get("gps_time_unset_points", 0)) - 35715) < 1500,
          str({k: big.get(k) for k in ("flight_dates_gps", "gps_time_min", "gps_time_unset_points")}))
    check("CRS read from a GeoTIFF keys VLR with no WKT VLR",
          (big.get("crs") or {}).get("epsg") == 32631 and "GeoTIFF keys" in str((big.get("crs") or {}).get("source")),
          str(big.get("crs")))

    inner = next((p for p in doc["projects"] if p["name"].endswith("inner_flight")), None)
    check("a project nested in another gets its own row",
          inner is not None and inner["kind"] == "pix4dmatic" and inner.get("point_count_total") == 50,
          str((inner or {}).get("kind")))
    nodm_proj = next((p for p in doc["projects"] if p["name"].endswith("nested_odm")), None)
    check("a nested OpenDroneMap project gets its own row",
          nodm_proj is not None and nodm_proj["kind"] == "opendronemap"
          and nodm_proj.get("point_count_total") == 40,
          str((nodm_proj or {}).get("kind")))
    check("a GeoTIFF keys record declares version 1",
          struct.unpack_from("<HHHH", geotiff_keys_vlr(32631, geographic=4326), 0) == (1, 1, 0, 2),
          str(struct.unpack_from("<HHHH", geotiff_keys_vlr(32631, geographic=4326), 0)))
    rc = next((p for p in doc["projects"] if p["kind"] == "realityscan"), None)
    check("RealityCapture project detected by its .rcproj file",
          rc is not None and rc["name"] == "reality_demo_project", str(sorted(kinds)))

    # --- units and grids: the third review ---------------------------------
    up = next((p for p in doc["projects"] if p["name"] == "units_demo_project (loose)"), None)
    check("a folder of point clouds in unlike units is one loose group", up is not None, str(sorted(names)))

    def cloud(suffix: str) -> dict[str, Any]:
        return next((c for c in (up or {}).get("point_clouds", []) if c["path"].endswith(suffix)), {})

    def units_of(pc: dict[str, Any], which: str) -> dict[str, Any]:
        return dict((pc.get("units") or {}).get(which) or {})

    feet_keys = cloud("feet_keys.las")
    hu, vu = units_of(feet_keys, "horizontal"), units_of(feet_keys, "vertical")
    # These keys name the ground by its EPSG code only, so its unit is known
    # only where pyproj can look the code up.  The height unit is keyed outright.
    ground_ft = pyproj is not None
    check("feet by GeoTIFF keys: ground US survey foot looked up, height metre stated" if ground_ft
          else "without pyproj a ground unit known only by its EPSG code stays unknown, and a unit keyed outright is kept",
          hu.get("name") == ("US survey foot" if ground_ft else None)
          and hu.get("kind") == ("looked up" if ground_ft else "unknown")
          and approx(float(hu.get("to_m") or 0.0), FT_US if ground_ft else 0.0, 1e-12)
          and vu.get("name") == "metre" and vu.get("kind") == "stated" and vu.get("to_m") == 1.0,
          str(feet_keys.get("units")))
    sm = feet_keys.get("scale_m") or []
    check("a 0.01 scale in feet is 3.048 mm on the ground and, with metres keyed for height, 10 mm up" if ground_ft
          else "without pyproj no metres are claimed for a scale whose ground unit is unknown",
          len(sm) == 3 and sm[0] == sm[1] and approx(float(sm[0] or 0.0), 0.01 * FT_US if ground_ft else 0.0, 1e-9)
          and (sm[0] is None) != ground_ft and sm[2] is not None and approx(float(sm[2]), 0.01, 1e-12)
          and feet_keys.get("scale") == [0.01, 0.01, 0.01]
          and approx(float((feet_keys.get("offset_m") or [0.0])[0] or 0.0), E5 * FT_US if ground_ft else 0.0, 1e-6),
          str({k: feet_keys.get(k) for k in ("scale", "scale_m", "offset_m")}))
    check("points per m2 in a feet cloud: one square foot is 0.0929 square metres" if ground_ft
          else "without pyproj a feet cloud's density is per square file unit",
          approx(float(feet_keys.get("points_per_m2") or 0.0), 1.0 / FT_US ** 2 if ground_ft else 0.0, 0.001)
          and (("points_per_square_unit" in feet_keys) != ground_ft),
          str({k: feet_keys.get(k) for k in ("points_per_m2", "points_per_square_unit")}))
    check("scale, offset and bounds stay in file units and are named",
          feet_keys.get("offset") == [E5, N5, 0.0] and feet_keys.get("bounds") == {
              "min": [E5, N5, 100.0], "max": [E5 + 100, N5 + 100, 100.0]}
          and feet_keys.get("bounds_units") == {"xy": "US survey foot" if ground_ft else "unknown", "z": "metre"},
          str({k: feet_keys.get(k) for k in ("offset", "bounds", "bounds_units")}))

    feet_wkt = cloud("feet_wkt.las")
    hu, vu = units_of(feet_wkt, "horizontal"), units_of(feet_wkt, "vertical")
    check("feet by WKT that states no vertical system: heights are taken in the horizontal unit, and said to be",
          hu.get("name") == "US survey foot" and hu.get("kind") == "stated" and vu.get("kind") == "assumed"
          and approx(float(vu.get("to_m") or 0.0), FT_US, 1e-12)
          and approx(float((feet_wkt.get("scale_m") or [0.0] * 3)[2]), 0.01 * FT_US, 1e-9),
          str(feet_wkt.get("units")))
    appended = cloud("feet_wkt_appended_heights.las")
    hu, vu = units_of(appended, "horizontal"), units_of(appended, "vertical")
    check("a vertical system appended after the projection: feet stated for height",
          hu.get("name") == "US survey foot" and vu.get("name") == "US survey foot" and vu.get("kind") == "stated",
          str(appended.get("units")))
    compound = cloud("feet_compound_wkt.las")
    if pyproj is not None:
        hu, vu = units_of(compound, "horizontal"), units_of(compound, "vertical")
        check("a compound WKT: feet on the ground and metres in height, both stated",
              hu.get("name") == "US survey foot" and hu.get("kind") == "stated"
              and vu.get("name") == "metre" and vu.get("kind") == "stated"
              and approx(float((compound.get("scale_m") or [0.0] * 3)[2]), 0.01, 1e-12), str(compound.get("units")))
    else:
        check("compound WKT case skipped cleanly without pyproj", True)
    bare = cloud("no_coordinate_record.las")
    check("a centimetre grid with no coordinate record claims no metres",
          bare.get("scale") == [0.01, 0.01, 0.01] and bare.get("scale_m") == [None, None, None]
          and bare.get("offset_m") == [None, None, None] and bare.get("points_per_m2") is None
          and "points_per_square_unit" in bare and units_of(bare, "horizontal").get("kind") == "unknown"
          and "unknown" in str(bare.get("note")), str({k: bare.get(k) for k in ("scale_m", "points_per_m2", "points_per_square_unit", "units", "note")}))
    mixed = cloud("metre_mixed_scales.las")
    check("different scales and a large offset are reported as written, and in metres where the CRS says metres",
          mixed.get("scale") == [0.01, 0.02, 0.001] and mixed.get("offset") == [E6, N6, 100.0]
          and (mixed.get("scale_m") == [0.01, 0.02, 0.001] if pyproj is not None else mixed.get("scale_m") == [None, None, None])
          and (mixed.get("offset_m") == [E6, N6, 100.0] if pyproj is not None else mixed.get("offset_m") == [None, None, None])
          and approx(float(mixed.get("points_per_m2") or 0.0), 100.0 if pyproj is not None else 0.0, 0.5),
          str({k: mixed.get(k) for k in ("scale", "scale_m", "offset", "offset_m", "points_per_m2")}))
    check("a project of clouds in unlike or unknown units gets no area in hectares",
          up.get("area_hectares") is None and str(up.get("area_method", "")).startswith("none"),
          str({k: up.get(k) for k in ("area_hectares", "area_method")}))

    real_pyproj = globals()["pyproj"]
    try:
        globals()["pyproj"] = None
        by_text = units_from_wkt_text(FTUS_WKT_WITH_FEET_HEIGHTS, "test WKT")
        by_text_plain = units_from_wkt_text(FTUS_WKT, "test WKT")
    finally:
        globals()["pyproj"] = real_pyproj
    check("WKT unit clauses are read without pyproj: the degree clause skipped, the projected foot and the appended foot found",
          bool(by_text) and approx(float(by_text["horizontal"]["to_m"] or 0.0), FT_US, 1e-12)
          and approx(float(by_text["vertical"]["to_m"] or 0.0), FT_US, 1e-12)
          and bool(by_text_plain) and approx(float(by_text_plain["horizontal"]["to_m"] or 0.0), FT_US, 1e-12)
          and by_text_plain["vertical"]["to_m"] is None, "%s / %s" % (by_text, by_text_plain))
    check("a degree is never a length", linear_unit("degree", 0.0174532925199433) is None
          and linear_unit("metre", 1.0) == ("metre", 1.0) and linear_unit("unnamed", 1.0) is None
          and linear_unit("foot", 0) is None and linear_unit(None, 1.0) is None)

    def grid(x0: float, y0: float, res: float = 0.01) -> Any:
        from rasterio.transform import from_origin

        return _types.SimpleNamespace(shape=(200, 200), transform=from_origin(x0, y0, res, res))

    g0 = grid(E6, N6)
    check("same grid: two identical rasters at a large origin", same_grid(g0, grid(E6, N6)) is True)
    check("same grid: an origin 1.5 cells away is not the same grid", same_grid(g0, grid(E6 + 0.015, N6)) is False)
    check("same grid: rounding the size of the coordinates is the same grid",
          same_grid(g0, grid(E6 + 1e-7, N6 - 2e-8)) is True)
    check("same grid: a pixel a hundred-millionth wider is the same, a hundred-thousandth wider is not",
          same_grid(g0, grid(E6, N6, 0.0100000001)) is True and same_grid(g0, grid(E6, N6, 0.0100001)) is False)
    check("same grid: another shape is never the same grid",
          not same_grid(g0, _types.SimpleNamespace(shape=(199, 200), transform=g0.transform)))
    old_comparison = np.allclose(np.asarray(g0.transform)[:6], np.asarray(grid(E6 + 0.015, N6).transform)[:6], atol=1e-9)
    check("the plain relative comparison this replaces did accept that 1.5-cell shift", old_comparison is True)

    def pair_project(name: str) -> dict[str, Any]:
        return next((p for p in doc["projects"] if p["name"] == name + " (loose)"), {})

    def pair(name: str) -> dict[str, Any]:
        return (pair_project(name).get("dsm_dtm_pairs") or [{}])[0]

    def raster(name: str, role: str) -> dict[str, Any]:
        return next((r for r in pair_project(name).get("rasters", []) if r.get("role") == role), {})

    def brief(res: dict[str, Any]) -> str:
        return str({k: res.get(k) for k in ("same_grid", "resampled_fine_to_coarse", "chm_m", "chm_file_units",
                                             "covered_area_hectares", "covered_area_square_units", "error", "note")})

    feet_pair = pair("feet_pair")
    check("a canopy pair in feet: heights and area are changed to metres",
          approx(float((feet_pair.get("chm_m") or {}).get("max", 0.0)), 10.0 * FT_US, 1e-4)
          and approx(float(feet_pair.get("covered_area_hectares") or 0.0), 10_000.0 * FT_US ** 2 / 10_000.0, 1e-6)
          and approx(float(feet_pair.get("share_above_0.5m") or 0.0), units_facts["crown_share"], 1e-6)
          and feet_pair.get("same_grid") is True, brief(feet_pair))
    feet_dsm = raster("feet_pair", "dsm")
    check("ground resolution in feet: one US survey foot is 30.48 cm",
          approx(float(feet_dsm.get("gsd_cm") or 0.0), 100.0 * FT_US, 1e-4)
          and approx(float((feet_dsm.get("pixel_size_m") or [0.0])[0]), FT_US, 1e-9)
          and units_of(feet_dsm, "vertical").get("kind") == "assumed",
          str({k: feet_dsm.get(k) for k in ("gsd_cm", "pixel_size", "pixel_size_m", "units")}))
    if pyproj is not None:
        mixed_heights = pair("mixed_heights_pair")
        check("heights in feet against heights in metres: each is changed first, so the crowns are 10 ftUS, 3.048 m",
              approx(float((mixed_heights.get("chm_m") or {}).get("max", 0.0)), 10.0 * FT_US, 1e-3)
              and approx(float((mixed_heights.get("chm_m") or {}).get("min", 1.0)), 0.0, 1e-3)
              and "metres" in str(mixed_heights.get("note")), brief(mixed_heights))
    else:
        check("mixed heights case skipped cleanly without pyproj", True)
    same_small = pair("fine_grid_same")
    check("one-centimetre grid at a large origin: identical grids are subtracted cell by cell",
          same_small.get("same_grid") is True and same_small.get("resampled_fine_to_coarse") is False
          and approx(float((same_small.get("chm_m") or {}).get("max", 0.0)), 2.0, 1e-6)
          and approx(float(same_small.get("covered_area_hectares") or 0.0), 0.0004, 1e-9)
          and same_small.get("grid_pixel_size_m") == [0.01, 0.01], brief(same_small))
    shifted = pair("fine_grid_shifted")
    check("one-centimetre grid: a DTM 1.5 cells over is resampled, not subtracted where it does not lie",
          shifted.get("same_grid") is False and shifted.get("resampled_fine_to_coarse") is True
          and approx(float((shifted.get("chm_m") or {}).get("max", 0.0)), 2.0, 1e-3)
          and approx(float((shifted.get("chm_m") or {}).get("min", 1.0)), 0.0, 1e-3), brief(shifted))
    noise = pair("fine_grid_noise")
    check("one-centimetre grid: an origin off by rounding noise is still the same grid",
          noise.get("same_grid") is True and approx(float((noise.get("chm_m") or {}).get("max", 0.0)), 2.0, 1e-6), brief(noise))
    no_crs = pair("no_crs_pair")
    check("a pair with no coordinate system: the model is given in file units and no metres or hectares are claimed",
          "chm_m" not in no_crs and approx(float((no_crs.get("chm_file_units") or {}).get("max", 0.0)), 10.0, 1e-6)
          and no_crs.get("covered_area_hectares") is None
          and approx(float(no_crs.get("covered_area_square_units") or 0.0), 10_000.0, 1e-6)
          and no_crs.get("share_above_0.5m") is None and "not stated" in str(no_crs.get("note")), brief(no_crs))
    for name in ("mask_pair", "mask_pair_dtm"):
        masked = pair(name)
        check("%s: a nodata hole in one file stays out of the canopy model" % name,
              approx(float((masked.get("chm_m") or {}).get("max", 0.0)), 10.0, 1e-6)
              and approx(float((masked.get("chm_m") or {}).get("min", 1.0)), 0.0, 1e-6)
              and approx(float(masked.get("covered_area_hectares") or 0.0), 0.96, 1e-9), brief(masked))
    one_crs = pair_project("one_crs_pair")
    check("a DSM with a coordinate system does not pair with a DTM without one", not one_crs.get("dsm_dtm_pairs"), str(one_crs.get("dsm_dtm_pairs")))
    direct = analyze_chm_pair(st_root / "one_crs_pair" / "demo_dsm.tif", st_root / "one_crs_pair" / "demo_dtm.tif", "d", "t")
    check("and asked directly, it says which file has no coordinate system",
          "DTM has no coordinate system" in str(direct.get("error")) and "chm_m" not in direct, str(direct))
    degrees = pair("degrees_pair")
    degrees_dsm = raster("degrees_pair", "dsm")
    check("a pair in degrees claims no metres, hectares or ground resolution",
          "chm_m" not in degrees and degrees.get("covered_area_hectares") is None
          and approx(float((degrees.get("chm_file_units") or {}).get("max", 0.0)), 10.0, 1e-6)
          and degrees_dsm.get("gsd_cm") is None and degrees_dsm.get("pixel_size_m") is None
          and units_of(degrees_dsm, "horizontal").get("kind") == "angular"
          and "degrees" in str(degrees_dsm.get("note")), "%s %s" % (brief(degrees), str({k: degrees_dsm.get(k) for k in ("gsd_cm", "units", "note")})))
    far = {"role": "dsm", "bounds": {"min": [0.0, 0.0], "max": [10.0, 10.0]}}
    near = {"role": "dsm", "bounds": {"min": [100.0, 100.0], "max": [110.0, 110.0]}}
    ground = {"role": "dtm", "bounds": {"min": [100.0, 100.0], "max": [120.0, 120.0]}}
    pairs = pair_dsm_dtm([far, near, ground])
    check("a DSM pairs only with a DTM it shares ground with", len(pairs) == 1 and pairs[0][0] is near)
    check("a DSM far from every DTM stays unpaired", pair_dsm_dtm([far, ground]) == [])

    check("date span counts calendar days",
          fmt_dates(["2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-20"]).endswith("(6 days)"),
          fmt_dates(["2026-06-15", "2026-06-16", "2026-06-17", "2026-06-18", "2026-06-20"]))

    real_read = read_geotiff
    globals()["read_geotiff"] = lambda p, r, role="raster": {"path": r, "role": "raster", "error": "synthetic: could not open"}
    try:
        tiles = next(p for p in scan_projects(st_root) if p.key.startswith("loose_tiles"))
        no_bounds = analyze_project(tiles, st_root, sample_n)
    finally:
        globals()["read_geotiff"] = real_read
    check("a raster with no bounds does not abort the run",
          no_bounds.get("area_hectares") is None and str(no_bounds.get("area_method", "")).startswith("none"),
          str({k: no_bounds.get(k) for k in ("area_hectares", "area_method")}))

    res = Reservoir({"v": "f8"}, 200_000, np.random.default_rng(1))
    for c in range(3):
        res.add_chunk({"v": np.arange(c * 100_000, (c + 1) * 100_000, dtype="f8")})
    vals, cnt = res.arrays()
    deciles = np.histogram(vals["v"], bins=10, range=(0, 300_000))[0] / cnt
    check("reservoir: 200,000 distinct valid values after three 100,000-point chunks",
          cnt == 200_000 and vals["v"].min() >= 0 and vals["v"].max() < 300_000
          and len(np.unique(vals["v"])) == cnt,
          "n=%d min=%s max=%s" % (cnt, vals["v"].min() if cnt else None, vals["v"].max() if cnt else None))
    check("reservoir: each decile holds 10% give or take 2",
          bool(np.all(deciles > 0.08) and np.all(deciles < 0.12)), str(deciles))
    small = Reservoir({"v": "f8"}, 10, np.random.default_rng(2))
    for c in range(3):
        small.add_chunk({"v": np.arange(c * 4, (c + 1) * 4, dtype="f8")})
    sv, sc = small.arrays()
    check("reservoir: a partial fill never leaves an unset slot",
          sc == 10 and bool(np.all((sv["v"] >= 0) & (sv["v"] < 12))), str(sv["v"]))

    check("inventory.json written", (outdir / "inventory.json").exists())
    md_text = (outdir / "inventory.md").read_text() if (outdir / "inventory.md").exists() else ""
    check("inventory.md written with project rows",
          "matic_demo_project" in md_text and "odm_demo_project" in md_text and "Flight dates" in md_text)

    print("\n%d checks passed, %d failed" % (len(passes), len(failures)))
    for f in failures:
        print("  FAILED: %s" % f)
    return 0 if not failures else 1


# ---------------------------------------------------------------------------
# Main
# ---------------------------------------------------------------------------


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(
        description="Inventory drone photogrammetry outputs (LAS/LAZ/PLY, DSM/DTM/ortho GeoTIFFs, JPEG EXIF)."
    )
    ap.add_argument("root", nargs="?", help="root folder to scan (ignored with --selftest)")
    ap.add_argument("--out", default="inventory_out", help="output directory (default: ./inventory_out)")
    ap.add_argument("--sample", type=int, default=DEFAULT_SAMPLE,
                    help="points kept per point cloud, a uniform sample over the whole file (default %d)" % DEFAULT_SAMPLE)
    ap.add_argument("--selftest", action="store_true",
                    help="build a synthetic tree under testdata/selftest/ and verify known values")
    args = ap.parse_args(argv)

    sample_n = max(1, min(int(args.sample), MAX_SAMPLE))
    scripts_dir = Path(__file__).resolve().parent

    if args.selftest:
        return selftest(scripts_dir, sample_n)

    if not args.root:
        ap.error("ROOT is required unless --selftest is given")
    root = Path(args.root)
    if not root.is_dir():
        print("error: %s is not a directory" % root, file=sys.stderr)
        return 2
    outdir = Path(args.out)
    if outdir.resolve() == root.resolve() or root.resolve() in outdir.resolve().parents:
        print("note: keep OUTDIR outside ROOT when rescanning the same tree (outputs would be counted as files)")
    doc = run_inventory(root, outdir, sample_n)
    print_summary(doc, outdir)
    return 0


if __name__ == "__main__":
    sys.exit(main())
