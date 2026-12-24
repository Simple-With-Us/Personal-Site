#!/usr/bin/env python3
"""inventory_pointclouds.py — portable inventory for drone photogrammetry outputs.

Walks ROOT, groups files into "projects" by folder structure and file name
(case-insensitive, tolerant matching), and reports per project:

* Point clouds (LAS/LAZ via laspy, PLY via a header peek): version, point
  format id, point count, scale/offset, CRS (EPSG or WKT summary), bounds,
  RGB presence, return counts, classification histogram from a sample,
  GPS time min/max, derived flight date(s) from GPS time, points per m^2
  over the bounding box, file size.  Keeps a uniform reservoir sample of N
  points (default 200,000).  Every point is read once, but never more than
  the sample is held in memory, so a large cloud still takes its full read
  time, and on a cloud-only folder its full download.
* GeoTIFFs (DSM/DTM/orthomosaic via rasterio): pixel size, bands, dtype,
  GSD in centimeters and inches, CRS, bounds, nodata, and decimated
  statistics (min/max/mean/std and 1/5/50/95/99 percentiles) that stay small
  in memory.  With rasterio missing, a tifffile fallback reports shape,
  dtype and pixel scale only and says so.
* JPEG photo folders (via Pillow): count, total size, camera model, min and
  max EXIF DateTimeOriginal.
* DSM/DTM pairs per project: a decimated canopy height model (DSM minus
  DTM) on the shared grid, resampling the finer grid onto the coarser one
  with rasterio when needed; reports CHM percentiles, share of cells below
  -0.3 m (pits), share above 0.5 m, and covered area in hectares.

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

GPS time assumption: adjusted standard GPS time (seconds since
1980-01-06 00:00:00 GPS week epoch), converted to UTC with a fixed
GPS-UTC leap-second offset of 18 s (valid since 2017-01-01).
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

POINT_EXTS = {".las", ".laz", ".ply"}
RASTER_EXTS = {".tif", ".tiff"}
IMAGE_EXTS = {".jpg", ".jpeg"}

DEFAULT_SAMPLE = 200_000
MAX_SAMPLE = 5_000_000  # memory bound: ~5M points * ~50 B ≈ 250 MB
STATS_TARGET_CELLS = 1_000_000  # decimated raster read cap (per band)
CHM_TARGET_CELLS = 262_144  # 512x512 working grid for the CHM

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
    """Adjusted standard GPS time -> UTC datetime (fixed 18 s offset)."""
    return GPS_EPOCH + dt.timedelta(seconds=float(t) - GPS_MINUS_UTC_S)


def rnd(x: Any) -> Any:
    """Round a number for display/JSON; pass through non-numbers."""
    if isinstance(x, (int, np.integer)) and not isinstance(x, bool):
        return int(x)
    try:
        return round(float(x), 6)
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
    m = re.search(r'ID\s*\[\s*"EPSG"\s*,\s*"?(\d+)', wkt) or re.search(
        r'AUTHORITY\s*\[\s*"EPSG"\s*,\s*"(\d+)"', wkt
    )
    if m:
        return {"epsg": int(m.group(1)), "source": source}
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
        if found.get(key_id):
            return {"epsg": int(found[key_id]), "source": "GeoTIFF keys VLR (%s)" % kind}
    return None


def geotiff_keys_crs(raw: Any) -> dict[str, Any] | None:
    """EPSG code from a GeoTIFF keys record (TIFF tag 34735), read by hand.

    Returns None for anything malformed, so a bad record costs the CRS only.
    """
    if callable(raw):
        try:
            raw = raw()
        except Exception:
            return None
    if not isinstance(raw, (bytes, bytearray)):
        return None
    raw = bytes(raw)
    try:
        found: dict[int, int] = {}
        n_keys = min(int.from_bytes(raw[6:8], "little"), max(0, (len(raw) - 8) // 8))
        for i in range(n_keys):
            key_id, loc, _cnt, value = struct.unpack_from("<HHHH", raw, 8 + 8 * i)
            if key_id in (3072, 2048) and loc == 0 and value:
                found.setdefault(key_id, value)
    except (struct.error, ValueError, IndexError):
        return None
    return _keyed_crs(found)


def _vlr_crs(vlr: Any, wkt_cls: Any) -> dict[str, Any] | None:
    """The CRS one VLR names, or None.  Never raises: a record the tool cannot
    read costs the CRS, not the rest of the point cloud's facts."""
    known_wkt = wkt_cls is not None and isinstance(vlr, wkt_cls)
    name_desc = (type(vlr).__name__ + " " + str(getattr(vlr, "description", "") or "")).lower()
    if known_wkt or "wkt" in name_desc:
        for attr in ("string", "wkt", "wkt_string"):
            s = getattr(vlr, attr, None)
            if isinstance(s, bytes):
                s = s.decode("utf-8", "replace")
            if isinstance(s, str) and s:
                return wkt_summary(s, "WKT VLR")
    if "epsg" in name_desc:
        for attr in ("codes", "epsg", "epsg_codes", "code"):
            val = getattr(vlr, attr, None)
            if val:
                code = val[0] if isinstance(val, (list, tuple)) else val
                try:
                    return {"epsg": int(code), "source": "EPSG VLR"}
                except (TypeError, ValueError):
                    pass
    # A GeoTIFF keys VLR (record id 34735) is read by hand, so no pyproj is
    # needed for the usual case: a projected CRS given as an EPSG code.
    keys = getattr(vlr, "geo_keys", None) or []
    found: dict[int, int] = {}
    for key in keys:
        key_id = int(getattr(key, "id", 0) or 0)
        if key_id in (3072, 2048) and int(getattr(key, "tiff_tag_location", -1) or 0) == 0 and int(
            getattr(key, "value_offset", 0) or 0
        ):
            found.setdefault(key_id, int(key.value_offset))
    got = _keyed_crs(found)
    if got:
        return got
    if getattr(vlr, "record_id", None) == 34735 or "geotiff" in name_desc:
        return geotiff_keys_crs(getattr(vlr, "record_data", None))
    return None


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
        if got:
            return got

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
    """Drop the LAS sentinel 0 (no GPS time) and any non-finite value."""
    if gps.size == 0:
        return gps
    return gps[np.isfinite(gps) & (gps > 0)]


def dates_from_gps(gps: np.ndarray) -> list[str]:
    gps = valid_gps(gps)
    if gps.size == 0:
        return []
    dates = sorted({gps_seconds_to_utc(t).date().isoformat() for t in gps.tolist()})
    return dates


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
            info["scale"] = [rnd(s) for s in h.scales]
            info["offset"] = [rnd(o) for o in h.offsets]
            info["crs"] = las_crs(h)
            info["bounds"] = {
                "min": [rnd(h.x_min), rnd(h.y_min), rnd(h.z_min)],
                "max": [rnd(h.x_max), rnd(h.y_max), rnd(h.z_max)],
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
                    info["flight_dates_gps"] = dates_from_gps(gps)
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
                info["points_per_m2"] = rnd(h.point_count / bbox_w)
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
    out: dict[str, Any] = {
        "band": band,
        "decimated_shape": [oh, ow],
        "decimation_factor": f,
        "sampled_pixels": int(vals.size),
    }
    if vals.size == 0:
        out["error"] = "no valid pixels in decimated read"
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
            info["error"] = "rasterio is missing; shape/dtype/pixel scale only (no CRS, nodata or statistics)"
        else:
            info["error"] = "rasterio and tifffile are both missing; GeoTIFF not read"
        return info
    try:
        with rasterio.open(path) as src:
            resx, resy = float(src.res[0]), float(src.res[1])
            epsg = src.crs.to_epsg() if src.crs is not None else None
            units = str(getattr(src.crs, "linear_units", "") or "") if src.crs is not None else ""
            metric = units in ("metre", "meter")
            b = src.bounds
            info.update(
                pixel_size=[rnd(resx), rnd(resy)],
                crs_units=units or "unknown",
                gsd_cm=rnd(resx * 100.0) if metric else None,
                gsd_in=rnd(resx * 100.0 / 2.54) if metric else None,
                crs="EPSG:%d" % epsg if epsg else (src.crs.to_wkt()[:160] if src.crs is not None else None),
                bounds={"min": [rnd(b.left), rnd(b.bottom)], "max": [rnd(b.right), rnd(b.top)]},
                shape=[int(src.height), int(src.width)],
                band_count=int(src.count),
                dtypes=list(src.dtypes),
                nodata=src.nodata if src.nodata is None else rnd(src.nodata),
                overview_levels=len(src.overviews(1)),
            )
            info["band_stats"] = [band_decimated_stats(src, band) for band in range(1, src.count + 1)]
            if not metric:
                info["note"] = "CRS is not metre-based; GSD columns are null (pixel_size is in CRS units)"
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
            if "ModelPixelScale" in tags:
                sx, sy = tags["ModelPixelScale"].value[0], tags["ModelPixelScale"].value[1]
                info["pixel_size"] = [rnd(sx), rnd(sy)]
                info["gsd_cm"] = rnd(sx * 100.0)  # assumes metre-based CRS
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


def analyze_chm_pair(dsm_path: Path, dtm_path: Path, rel_dsm: str, rel_dtm: str) -> dict[str, Any]:
    out: dict[str, Any] = {"dsm": rel_dsm, "dtm": rel_dtm}
    if rasterio is None:
        out["error"] = "rasterio is missing; CHM not computed"
        return out
    from affine import Affine
    from rasterio.enums import Resampling
    from rasterio.warp import reproject

    try:
        with rasterio.open(dsm_path) as d, rasterio.open(dtm_path) as t:
            if d.crs is not None and t.crs is not None and d.crs != t.crs:
                out["error"] = "DSM and DTM CRS differ; CHM not computed"
                return out
            same_grid = d.shape == t.shape and d.crs == t.crs and np.allclose(
                np.asarray(d.transform)[:6], np.asarray(t.transform)[:6], atol=1e-9
            )
            # The work grid is the coarser raster's.  "coarse" and "fine" say
            # which grid is used; they must not decide which raster is the DSM.
            dsm_is_coarse = float(d.res[0]) * float(d.res[1]) >= float(t.res[0]) * float(t.res[1])
            coarse, fine = (d, t) if dsm_is_coarse else (t, d)

            f = max(1, math.ceil(math.sqrt((coarse.height * coarse.width) / CHM_TARGET_CELLS)))
            oh = max(1, math.ceil(coarse.height / f))
            ow = max(1, math.ceil(coarse.width / f))
            work_transform = coarse.transform * Affine.scale(coarse.width / ow, coarse.height / oh)

            cdata = coarse.read(1, out_shape=(1, oh, ow), masked=True)
            resampled = False
            if same_grid:
                fdata = fine.read(1, out_shape=(1, oh, ow), masked=True)
            else:
                dest = np.full((oh, ow), np.nan, dtype="float32")
                reproject(
                    source=rasterio.band(fine, 1),
                    destination=dest,
                    src_transform=fine.transform,
                    src_crs=fine.crs,
                    dst_transform=work_transform,
                    dst_crs=coarse.crs,
                    resampling=Resampling.bilinear,
                    src_nodata=fine.nodata,
                    dst_nodata=np.nan,
                )
                fdata = np.ma.masked_invalid(dest)
                resampled = True

            dsm_data, dtm_data = (cdata, fdata) if dsm_is_coarse else (fdata, cdata)
            chm = dsm_data.astype("float64") - dtm_data.astype("float64")
            comp = chm.compressed()
            out["same_grid"] = bool(same_grid)
            out["resampled_fine_to_coarse"] = resampled
            out["dsm_was_finer"] = not dsm_is_coarse and not same_grid
            out["grid_pixel_size_m"] = [rnd(work_transform.a), rnd(abs(work_transform.e))]
            out["grid_shape"] = [oh, ow]
            if comp.size == 0:
                out["error"] = "no valid DSM/DTM overlap"
                return out
            p01, p05, p50, p95, p99 = np.percentile(comp, [1, 5, 50, 95, 99])
            out["chm_m"] = {
                "min": rnd(comp.min()),
                "max": rnd(comp.max()),
                "mean": rnd(comp.mean()),
                "std": rnd(comp.std()),
                "percentiles": {
                    "p01": rnd(p01), "p05": rnd(p05), "p50": rnd(p50), "p95": rnd(p95), "p99": rnd(p99),
                },
            }
            out["share_below_-0.3m"] = rnd(float((comp < -0.3).mean()))
            out["share_above_0.5m"] = rnd(float((comp > 0.5).mean()))
            cell_area = abs(work_transform.a * work_transform.e - work_transform.b * work_transform.d)
            out["covered_area_hectares"] = rnd(comp.size * cell_area / 10_000.0)
            out["covered_area_units"] = "hectares (valid cells x cell area)"
    except Exception as exc:
        out["error"] = "%s: %s" % (type(exc).__name__, exc)
    return out


def bbox_area(r: dict[str, Any]) -> float:
    b = r["bounds"]
    return max(0.0, b["max"][0] - b["min"][0]) * max(0.0, b["max"][1] - b["min"][1])


def pair_dsm_dtm(rasters: list[dict[str, Any]]) -> list[tuple[dict[str, Any], dict[str, Any]]]:
    """Greedy pairing by bounding-box overlap.

    A DSM is paired only when it shares ground with the DTM.  The score is the
    overlap divided by the smaller of the two boxes, so a DSM that lies inside
    a DTM scores 1.0 and two rasters from different flights score 0 and are
    left unpaired instead of producing a bogus canopy model.
    """
    dsms = [r for r in rasters if r.get("role") == "dsm" and "bounds" in r]
    dtms = [r for r in rasters if r.get("role") == "dtm" and "bounds" in r]
    pairs: list[tuple[dict[str, Any], dict[str, Any]]] = []
    for dtm in dtms:
        best, best_score = None, 0.0
        for dsm in dsms:
            lo_x = max(dsm["bounds"]["min"][0], dtm["bounds"]["min"][0])
            lo_y = max(dsm["bounds"]["min"][1], dtm["bounds"]["min"][1])
            hi_x = min(dsm["bounds"]["max"][0], dtm["bounds"]["max"][0])
            hi_y = min(dsm["bounds"]["max"][1], dtm["bounds"]["max"][1])
            area = max(0.0, hi_x - lo_x) * max(0.0, hi_y - lo_y)
            smaller = min(bbox_area(dsm), bbox_area(dtm))
            score = area / smaller if smaller > 0 else 0.0
            if score > best_score:
                best, best_score = dsm, score
        if best is not None:
            pairs.append((best, dtm))
            dsms.remove(best)
    return pairs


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

    las_dates: list[str] = []
    photo_dates: list[str] = []
    point_total = 0
    bbox: list[float] | None = None
    # A .laz next to its .las twin is the same cloud; count its points once.
    # Only a .las that was read hides its twin: one that failed to open must
    # not take the readable copy down with it.
    las_stems = {
        Path(pc["path"]).with_suffix("")
        for pc in point_clouds
        if pc.get("point_count") and pc.get("path", "").lower().endswith(".las")
    }
    for pc in point_clouds:
        if pc.get("path", "").lower().endswith(".laz") and Path(pc["path"]).with_suffix("") in las_stems:
            continue
        point_total += int(pc.get("point_count") or 0)
        las_dates.extend(pc.get("flight_dates_gps") or [])
        b = pc.get("bounds")
        if b and pc.get("point_count"):
            bx = [b["min"][0], b["min"][1], b["max"][0], b["max"][1]]
            bbox = bx if bbox is None else [
                min(bbox[0], bx[0]), min(bbox[1], bx[1]), max(bbox[2], bx[2]), max(bbox[3], bx[3]),
            ]
    for pf in photo_folders:
        photo_dates.extend(pf.get("dates") or [])

    chm_pairs: list[dict[str, Any]] = []
    for dsm, dtm_ in pair_dsm_dtm(rasters):
        res = analyze_chm_pair(root / dsm["path"], root / dtm_["path"], dsm["path"], dtm_["path"])
        chm_pairs.append(res)
        if "error" in res:
            info["errors"].append({"path": res.get("dsm"), "error": res["error"]})

    # Project-level aggregates
    gsd_vals = [r["gsd_cm"] for r in rasters if r.get("gsd_cm") is not None]
    area_ha = None
    area_method = None
    with_bounds = [r for r in rasters if "bounds" in r]
    if chm_pairs and "covered_area_hectares" in chm_pairs[0]:
        area_ha = chm_pairs[0]["covered_area_hectares"]
        area_method = "canopy height model grid"
    elif bbox is not None:
        area_ha = rnd(max(0.0, bbox[2] - bbox[0]) * max(0.0, bbox[3] - bbox[1]) / 10_000.0)
        area_method = "approximate (point cloud bounding-box rectangle)"
    elif with_bounds:
        lo_x = min(r["bounds"]["min"][0] for r in with_bounds)
        lo_y = min(r["bounds"]["min"][1] for r in with_bounds)
        hi_x = max(r["bounds"]["max"][0] for r in with_bounds)
        hi_y = max(r["bounds"]["max"][1] for r in with_bounds)
        area_ha = rnd(max(0.0, hi_x - lo_x) * max(0.0, hi_y - lo_y) / 10_000.0)
        area_method = "approximate (raster bounding-box rectangle)"
    elif rasters:
        area_method = "none (no raster or point cloud could be read for its bounds)"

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
        flight_dates=sorted(set(las_dates) | set(photo_dates)),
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
        "gps_time_interpretation": "adjusted standard GPS time; UTC = 1980-01-06 + t - %d s" % GPS_MINUS_UTC_S,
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
        "GPS time is read as adjusted standard GPS time with a fixed GPS-UTC leap-second",
        "offset of %d s (valid since 2017-01-01)." % doc["gps_utc_leap_second_offset_s"],
        "",
        "| Project | Kind | Flight dates | Hectares | GSD (cm) | Points | Files present |",
        "|---|---|---|---|---|---|---|",
    ]
    for p in doc["projects"]:
        lines.append(
            "| %s | %s | %s | %s | %s | %s | %s |" % (
                p["name"],
                p["kind"],
                fmt_dates(p["flight_dates"]),
                "%.2f" % p["area_hectares"] if p["area_hectares"] is not None else "-",
                "%.1f" % p["gsd_cm"] if p["gsd_cm"] is not None else "-",
                "{:,}".format(p["point_count_total"]) if p["point_count_total"] else "-",
                p["files_present"],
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
) -> None:
    import rasterio as rio
    from rasterio.transform import from_origin

    h, w = bands[0].shape
    profile = dict(driver="GTiff", height=h, width=w, count=len(bands), dtype=dtype, crs=CROSS,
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


def geotiff_keys_vlr(epsg: int, geographic: int = 0) -> bytes:
    """GeoTIFF keys record (TIFF tag 34735).

    With `geographic` it holds a GeographicTypeGeoKey (2048) first, then the
    ProjectedCSTypeGeoKey (3072), the order a real file uses.
    """
    keys = ([(2048, geographic)] if geographic else []) + [(3072, epsg)]
    return struct.pack("<HHHH", 1, 1, 0, len(keys)) + b"".join(
        struct.pack("<HHHH", k, 0, 1, v) for k, v in keys
    )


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
    check("two loose groups", sum(1 for n in names if "(loose)" in n) == 2, str(sorted(names)))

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
    check("LAS points per m2 ~1.5", approx(float(lasinfo.get("points_per_m2", 0)), 1.5, 0.01),
          str(lasinfo.get("points_per_m2")))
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
