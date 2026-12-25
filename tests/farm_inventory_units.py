#!/usr/bin/env python3
"""Check elevation units, reference systems, mask handling, DSM/DTM pairing and flight dates on synthetic files."""

import contextlib
import datetime as dt
import importlib.util
from pathlib import Path
import struct
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

from affine import Affine
import numpy as np
import rasterio
from rasterio.crs import CRS
from rasterio.transform import from_origin


script = Path(__file__).resolve().parents[1] / "farm" / "tools" / "inventory_pointclouds.py"
spec = importlib.util.spec_from_file_location("units_under_review", script)
tool = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = tool
spec.loader.exec_module(tool)
FT_US = 1200 / 3937
E0, N_TOP = 250_000, 3_500_100  # a tile's west and north edges: synthetic round numbers
SOUTH_UP = Affine(1, 0, E0, 0, 1, N_TOP - 100.0)  # the same tile stored bottom row first: y grows with the row


def write_raster(path, amount, *, crs="EPSG:32631", transform=None, size=20,
                 units=None, scale=1, offset=0, mask=None, values=None):
    if transform is None:
        transform = from_origin(250_000, 3_500_000, 1, 1)
    if values is None:
        values = np.full((size, size), amount, dtype=np.float32)
    with rasterio.open(path, "w", driver="GTiff", width=values.shape[1], height=values.shape[0],
                       count=1, dtype="float32", crs=crs, transform=transform) as dst:
        dst.write(values.astype(np.float32), 1)
        dst.scales = (scale,)
        dst.offsets = (offset,)
        if units:
            dst.set_band_unit(1, units)
        if mask is not None:
            dst.write_mask(mask)
    return path


def crown_tile(size=100):
    """(DSM, DTM) of a size x size tile: ground at 100 m and four 10 x 10 cell crowns 10 m tall.
    At the default 100 cells of 1 m, the true canopy is 10 m on 4 percent of the tile and its mean is 0.4 m."""
    yy, xx = np.mgrid[0:size, 0:size]
    crown = np.zeros((size, size), bool)
    for cx, cy in ((15, 15), (55, 20), (25, 60), (70, 70)):
        crown |= (xx >= cx) & (xx < cx + 10) & (yy >= cy) & (yy < cy + 10)
    ground = np.full((size, size), 100.0, dtype=np.float32)
    return np.where(crown, 110.0, ground).astype(np.float32), ground


UTM15_FTUS = CRS.from_epsg(26915).to_wkt().replace(  # EPSG 26915 is in metres; this unit clause says survey feet
    'UNIT["metre",1,AUTHORITY["EPSG","9001"]]', 'UNIT["US survey foot",0.304800609601219,AUTHORITY["EPSG","9003"]]')
# the true units of the codes used here; those of height systems belong to the vertical axis
CODE_UNITS = {26915: ("metre", 1.0), 2264: ("US survey foot", FT_US), 5703: ("metre", 1.0), 6360: ("US survey foot", FT_US)}
HEIGHT_CODES = {5703, 6360}


def code_units_known():
    """pyproj looks the codes up when it is there.  Without it, the codes these checks
    use are looked up in CODE_UNITS, so the same checks run with and without pyproj."""
    if tool.pyproj is not None:
        return contextlib.nullcontext()

    def lookup(code, source="table"):
        if int(code) not in CODE_UNITS:
            return None
        record = tool.unit_record(*CODE_UNITS[int(code)], source, "looked up")
        return {"horizontal": dict(tool.UNKNOWN_UNIT) if int(code) in HEIGHT_CODES else record,
                "vertical": record if int(code) in HEIGHT_CODES else dict(tool.UNKNOWN_UNIT)}
    return patch.object(tool, "units_from_epsg", lookup)


def write_cloud(path, gps, header_bit, *, count=1000, vlrs=()):
    """A LAS 1.2 point format 1 file of count points on a 100 x 20 m patch carrying `gps` as
    raw stored GPS time.  `header_bit` is the header's GPS time type: 0 says week time, 1 standard."""
    import laspy
    las = laspy.create(point_format=1, file_version="1.2")
    las.header.offsets = np.array([E0, N_TOP - 100.0, 0.0])
    las.x = np.tile(np.linspace(E0, E0 + 100, 50), 20)[:count]
    las.y = np.repeat(np.linspace(N_TOP - 100.0, N_TOP - 80.0, 20), 50)[:count]
    las.z = np.full(count, 100.0)
    las.gps_time = np.asarray(gps, dtype="float64")[:count]
    for vlr in vlrs:
        las.vlrs.append(vlr)
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    las.write(str(path))
    raw = bytearray(Path(path).read_bytes())
    struct.pack_into("<H", raw, 6, header_bit)  # the header's global encoding, a uint16 at byte 6
    Path(path).write_bytes(raw)
    return Path(path)


class UnitReview(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        # macOS may alias its temporary directory through /private.
        self.root = Path(self.temp.name).resolve()

    def raster(self, name, value, **kwargs):
        return write_raster(self.root / f"{name}.tif", value, **kwargs)

    def analyze(self, dsm, dtm):
        return tool.analyze_chm_pair(dsm, dtm, dsm.name, dtm.name)

    def project(self):
        project = next(group for group in tool.scan_projects(self.root) if group.files)
        return tool.analyze_project(project, self.root, 10)

    def tile(self, folder, name, values, x0=E0, crs="EPSG:32631", transform=None):
        """A tile under folder/name.tif with its west edge at x0, 1 m cells, north row first
        unless `transform` says otherwise."""
        (self.root / folder).mkdir(parents=True, exist_ok=True)
        if transform is None:
            transform = from_origin(x0, N_TOP, 1, 1)
        return write_raster(self.root / folder / f"{name}.tif", 0, values=values, crs=crs, transform=transform)

    def project_in(self, folder, sample=10):
        project = next(group for group in tool.scan_projects(self.root) if group.key.startswith(folder))
        return tool.analyze_project(project, self.root, sample)

    def read(self, folder, name):
        return tool.read_geotiff(self.root / folder / name, name, tool.raster_role(name))

    def test_height_scale_offset(self):
        dsm = self.raster("test_dsm", 1050, scale=.1, offset=5)
        dtm = self.raster("test_dtm", 10_000, scale=.01)
        result = self.analyze(dsm, dtm)
        self.assertAlmostEqual(result.get("chm_m",{}).get("mean", -9999),10,places=5,msg=result)

    def test_explicit_band_feet(self):
        dsm = self.raster("test_dsm",10,units="ft")
        dtm = self.raster("test_dtm",1,units="m")
        result = self.analyze(dsm,dtm)
        self.assertAlmostEqual(result.get("chm_m",{}).get("mean",-9999),2.048,places=5,msg=result)

    def test_raster_only_area_us_feet(self):
        self.raster("only_ortho",1,crs="EPSG:2276")
        result = self.project()
        self.assertAlmostEqual(result["area_hectares"],400*FT_US**2/10_000,places=6,msg=result["area_method"])

    def test_raster_only_unknown_area(self):
        self.raster("only_ortho",1,crs=None)
        result = self.project()
        self.assertIsNone(result["area_hectares"],result["area_method"])

    def test_raster_extent_requires_compatible_crs(self):
        self.raster("first_ortho",1,crs="EPSG:32631")
        self.raster("second_ortho",1,crs="EPSG:32632",
                    transform=from_origin(252_000,3_502_000,1,1))
        result = self.project()
        self.assertIsNone(result["area_hectares"],result["area_method"])

    def test_cloud_extent_requires_compatible_crs(self):
        for index, code in enumerate((32631,32632)):
            path = self.root / f"cloud-{index}.las"
            x, y = 250_000+1000*index, 3_500_000+1000*index
            vlr = tool.geotiff_keys_vlr_for_keys([(3072,code),(3076,9001),(4099,9001)])
            tool.write_synthetic_las(path, np.array([x,x+20,x]), np.array([y,y+20,y+20]),
                                     np.ones(3), [.01,.01,.01], [x,y,0], [vlr])
        result = self.project()
        self.assertIsNone(result["area_hectares"],result["area_method"])

    def test_geo_tifffile_without_rasterio(self):
        t = from_origin(-93, 35, .001, .001)
        path = self.raster("geo_ortho",1,crs="EPSG:4326",transform=t)
        with patch.object(tool,"rasterio",None):
            result = tool.read_geotiff(path,path.name,"ortho")
        self.assertIsNone(result.get("gsd_cm"),result)
        self.assertIsNone(result.get("pixel_size_m"),result)

    def test_feet_tifffile_without_rasterio(self):
        path = self.raster("feet_ortho",1,crs="EPSG:2276")
        with patch.object(tool,"rasterio",None):
            result = tool.read_geotiff(path,path.name,"ortho")
        self.assertAlmostEqual(result.get("gsd_cm",-9999),FT_US*100,places=4,msg=result)

    def test_wkt2_without_pyproj(self):
        wkt = CRS.from_epsg(2276).to_wkt(version="WKT2_2019")
        with patch.object(tool,"pyproj",None):
            result = tool.units_from_wkt_text(wkt)
        self.assertAlmostEqual(result["horizontal"]["to_m"],FT_US,places=10,msg=result)
        self.assertEqual(tool.wkt_summary(wkt,"synthetic actual WKT2").get("epsg"),2276)

    def test_raw_geokeys_keep_their_units(self):
        raw = tool.geotiff_keys_record([(3072,2276),(3076,9003),(4099,9001)])
        record = SimpleNamespace(record_id=34735,record_data=raw)
        result = tool._vlr_crs(record,None)
        self.assertAlmostEqual(result.get("_units",{}).get("horizontal",{}).get("to_m",-9999),FT_US,places=10,msg=result)

    def test_rectified_grid_angle_is_not_a_vertical_unit(self):
        units=tool.units_from_geotiff_keys({3076:9001,3096:9003})
        self.assertIsNone(units["vertical"]["to_m"],units)

    def test_rotated_centimetre_grid_tolerance(self):
        a = SimpleNamespace(shape=(20,20), transform=Affine(0,.01,2_000_000,.01,0,3_500_000))
        b = SimpleNamespace(shape=a.shape, transform=Affine(0,.01,2_000_000+.00001,.01,0,3_500_000))
        self.assertFalse(tool.same_grid(a,b))

    def test_shifted_grid_does_not_extrapolate_edge(self):
        dtm_transform=from_origin(250_000.015,3_500_000,.01,.01)
        dsm_transform=from_origin(250_000,3_500_000,.01,.01)
        dsm=self.raster("test_dsm",5,transform=dsm_transform)
        dtm=self.raster("test_dtm",5,transform=dtm_transform)
        with rasterio.open(dsm, "r+") as writer:
            row = 5+.5*(np.arange(20)+.5)*.01
            writer.write(np.tile(row,(20,1)).astype("float32"),1)
        with rasterio.open(dtm, "r+") as writer:
            row = 5+.5*((np.arange(20)+.5)*.01+.015)
            writer.write(np.tile(row,(20,1)).astype("float32"),1)
        result=self.analyze(dsm,dtm)
        self.assertAlmostEqual(result.get("chm_m",{}).get("min",-9999),0,places=3,msg=result)
        self.assertEqual(result.get("valid_cell_count"),360)

    def test_compound_vertical_references(self):
        dsm=self.raster("test_dsm",10,crs="EPSG:32631+5703")
        dtm=self.raster("test_dtm",1,crs="EPSG:32631+5773")
        result=self.analyze(dsm,dtm)
        self.assertIn("vertical",result.get("error","").lower(),result)
        self.assertNotIn("chm_m",result)

    def test_compound_same_datum_different_units(self):
        dsm=self.raster("test_dsm",10,crs="EPSG:32631+6360")
        dtm=self.raster("test_dtm",1,crs="EPSG:32631+5703")
        result=self.analyze(dsm,dtm)
        self.assertAlmostEqual(result.get("chm_m",{}).get("mean",-9999),10*FT_US-1,places=5,msg=result)

    def test_compound_mixed_units_with_resampling(self):
        dsm=self.raster("test_dsm",10,crs="EPSG:32631+6360")
        dtm=self.raster("test_dtm",1,crs="EPSG:32631+5703",size=40,
                        transform=from_origin(250_000,3_500_000,.5,.5))
        result=self.analyze(dsm,dtm)
        self.assertTrue(result.get("resampled_fine_to_coarse"),result)
        self.assertAlmostEqual(result.get("chm_m",{}).get("mean",-9999),10*FT_US-1,places=5,msg=result)

    def test_scaled_mixed_grid_preserves_quality_mask(self):
        dsm=self.raster("test_dsm",1100,scale=.1,size=20)
        mask=np.full((40,40),255,dtype=np.uint8)
        mask[10:30,10:30]=0
        dtm=self.raster("test_dtm",10_000,scale=.01,size=40,mask=mask,
                        transform=from_origin(250_000,3_500_000,.5,.5))
        result=self.analyze(dsm,dtm)
        self.assertAlmostEqual(result.get("chm_m",{}).get("mean",-9999),10,places=5,msg=result)
        self.assertEqual(result.get("valid_cell_count"),300,result)
        self.assertAlmostEqual(result.get("covered_area_hectares",-9999),.03,places=6,msg=result)

    def test_declared_but_unrecognized_vertical_unit(self):
        dsm=self.raster("test_dsm",10,units="unsupported_unit")
        dtm=self.raster("test_dtm",1,units="m")
        result=self.analyze(dsm,dtm)
        self.assertIn("unit",result.get("error","").lower(),result)
        self.assertNotIn("chm_m",result)

    def test_differing_crsless_grids_rejected_explicitly(self):
        dsm=self.raster("test_dsm",10,crs=None)
        dtm=self.raster("test_dtm",1,crs=None,transform=from_origin(250_000.1,3_500_000,1,1))
        result=self.analyze(dsm,dtm)
        self.assertIn("registration",result.get("error","").lower(),result)
        self.assertNotIn("chm_file_units",result)

    # --- two DTMs for one DSM: the choice must not depend on file order ---------------
    @staticmethod
    def names(result):
        """(DSM, DTM) file names of a project's canopy pairs."""
        return [(Path(p["dsm"]).name, Path(p["dtm"]).name) for p in result["dsm_dtm_pairs"]]

    def test_the_dtm_with_the_dsms_date_is_used_in_both_file_orders(self):
        dsm, dtm = crown_tile()
        self.tile("flight", "dsm_2022-03-10", dsm)
        self.tile("flight", "dtm_2022-03-10", dtm)
        self.tile("flight", "dtm_2022-01-05", dtm - 2.0)  # another flight's terrain, 2 m lower
        result = self.project_in("flight")
        self.assertEqual(self.names(result), [("dsm_2022-03-10.tif", "dtm_2022-03-10.tif")], result["dsm_dtm_pairs"])
        pair = result["dsm_dtm_pairs"][0]
        self.assertAlmostEqual(pair["chm_m"]["max"], 10, places=5, msg=pair)  # with the other DTM: 12
        self.assertAlmostEqual(pair["chm_m"]["mean"], 0.4, places=5, msg=pair)  # with the other DTM: 2.4
        passed_over = result.get("dsm_dtm_unpaired", [])
        self.assertEqual([Path(u["dtm"]).name for u in passed_over], ["dtm_2022-01-05.tif"], passed_over)
        self.assertIn("dtm_2022-01-05.tif", passed_over[0]["reason"])
        self.assertIn("not used", passed_over[0]["reason"])
        self.assertTrue(any("dtm_2022-01-05.tif" in note for note in result.get("notes", [])), result.get("notes", []))
        names = ("dtm_2022-01-05.tif", "dtm_2022-03-10.tif", "dsm_2022-03-10.tif")
        rasters = [self.read("flight", name) for name in names]
        for order in (rasters, rasters[::-1]):
            pairs = tool.pair_dsm_dtm(order, [])
            self.assertEqual([(d["path"], t["path"]) for d, t in pairs], [("dsm_2022-03-10.tif", "dtm_2022-03-10.tif")], pairs)

    def test_the_dtm_with_the_dsms_name_is_preferred_over_one_sorted_first(self):
        dsm, dtm = crown_tile()
        for name, values in (("site_dsm", dsm), ("other_dtm", dtm - 2.0), ("site_dtm", dtm)):
            self.tile("stem", name, values)
        pairs = self.project_in("stem")["dsm_dtm_pairs"]
        self.assertEqual(self.names({"dsm_dtm_pairs": pairs}), [("site_dsm.tif", "site_dtm.tif")], pairs)
        self.assertAlmostEqual(pairs[0]["chm_m"]["max"], 10, places=5, msg=pairs[0])

    def test_the_dtm_covering_more_of_the_dsm_is_preferred(self):
        dsm, dtm = crown_tile()
        self.tile("share", "dsm", dsm)
        self.tile("share", "dtm_a", dtm[:, :60], x0=E0 + 40.0)  # the east 60 columns: 60 percent of the DSM
        self.tile("share", "dtm_b", dtm)  # all of it
        pairs = self.project_in("share")["dsm_dtm_pairs"]
        self.assertEqual(self.names({"dsm_dtm_pairs": pairs}), [("dsm.tif", "dtm_b.tif")], pairs)
        self.assertAlmostEqual(pairs[0]["chm_m"]["mean"], 0.4, places=5, msg=pairs[0])

    def test_a_dtm_covering_slightly_more_wins_and_rounding_noise_does_not(self):
        def raster(path, role, east):
            return {"path": path, "role": role, "crs_key": "a", "vertical_key": None,
                    "bounds": {"min": [E0, N_TOP - 1000.0], "max": [E0 + east, N_TOP]}}

        dsm = raster("dsm.tif", "dsm", 1000.0)
        # 0.2 mm of 1000 m is a five-millionth of the ground, under the six decimals the report shows
        for short, winner in ((0.0002, ["dtm_b.tif"]), (1e-7, [])):
            rasters = [dsm, raster("dtm_a.tif", "dtm", 900.0 - short), raster("dtm_b.tif", "dtm", 900.0)]
            for order in (rasters, rasters[::-1]):
                passed_over = []
                self.assertEqual([t["path"] for _, t in tool.pair_dsm_dtm(order, passed_over)], winner, (short, passed_over))
                self.assertIn("covers more of the DSM's ground" if winner else "equally well (each covering 90%", passed_over[0]["reason"])

    def test_level_dtms_give_no_canopy_and_name_both_in_either_order(self):
        dsm, dtm = crown_tile()
        for name, values in (("demo_dsm", dsm), ("demo_dtm_a", dtm), ("demo_dtm_b", dtm - 2.0)):
            self.tile("level", name, values)
        result = self.project_in("level")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        passed_over = result.get("dsm_dtm_unpaired", [])
        self.assertEqual(sorted(Path(u["dtm"]).name for u in passed_over), ["demo_dtm_a.tif", "demo_dtm_b.tif"], passed_over)
        reason = passed_over[0]["reason"]
        for name in ("demo_dsm.tif", "demo_dtm_a.tif", "demo_dtm_b.tif"):
            self.assertIn(name, reason)
        self.assertEqual(len([note for note in result.get("notes", []) if "equally" in note]), 1, result.get("notes", []))
        self.assertTrue(any("CHM not computed" in e["error"] for e in result["errors"]), result["errors"])
        names = ("demo_dsm.tif", "demo_dtm_a.tif", "demo_dtm_b.tif")
        rasters = [self.read("level", name) for name in names]
        for order in (rasters, rasters[::-1], [rasters[2], rasters[0], rasters[1]]):
            passed_over = []
            self.assertEqual(tool.pair_dsm_dtm(order, passed_over), [], passed_over)
            self.assertEqual(sorted(u["dtm"] for u in passed_over), ["demo_dtm_a.tif", "demo_dtm_b.tif"], passed_over)

    # --- a DTM that shares only part of the DSM's ground --------------------------------
    def test_a_dtm_sharing_a_sliver_of_the_dsm_is_not_paired_and_says_why(self):
        dsm, dtm = crown_tile()
        self.tile("sliver", "demo_dsm", dsm)
        self.tile("sliver", "demo_dtm", dtm, x0=E0 + 99.0)  # one 1 m column of common ground: 1 percent of the DSM
        result = self.project_in("sliver")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])  # the old tool paired them, at 0.01 ha
        self.assertEqual((tool.MIN_SHARED_GROUND_SHARE, tool.FULL_SHARED_GROUND_SHARE), (0.05, 0.95))
        passed_over = result.get("dsm_dtm_unpaired", [])
        self.assertEqual(len(passed_over), 1, passed_over)
        for text in ("demo_dsm.tif", "demo_dtm.tif", "1%"):
            self.assertIn(text, passed_over[0]["reason"])
        self.assertTrue(any("demo_dtm.tif" in note and "1%" in note for note in result.get("notes", [])), result.get("notes", []))

    def test_a_finer_dsm_larger_than_the_dtm_still_shares_only_that_part(self):
        dsm, _ = crown_tile(size=200)  # 0.5 m cells: a 100 x 100 m tile whose four crowns lie in its north-west 40 x 40 m
        self.tile("finer", "demo_dsm", dsm, transform=from_origin(E0, N_TOP, 0.5, 0.5))
        self.tile("finer", "demo_dtm", np.full((40, 40), 100.0, dtype=np.float32))  # 1 m cells over that corner: 16 percent of the DSM
        result = self.project_in("finer")
        self.assertEqual(result["area_hectares"], 1.0, result["area_method"])  # the shared corner alone is 0.16 ha
        self.assertIn("16%", result["area_method"])
        pair = result["dsm_dtm_pairs"][0]
        self.assertEqual(pair["dsm_was_finer"], True, pair)
        self.assertAlmostEqual(pair["shared_ground_share"], 0.16, places=6, msg=pair)
        self.assertAlmostEqual(pair["dsm_area_hectares"], 1.0, places=6, msg=pair)
        self.assertAlmostEqual(pair["covered_area_hectares"], 0.16, places=6, msg=pair)
        self.assertAlmostEqual(pair["chm_m"]["max"], 10, places=5, msg=pair)
        self.assertTrue(any("16%" in note for note in result.get("notes", [])), result.get("notes"))

    def test_a_dtm_covering_a_fifth_of_the_dsm_says_so_and_the_hectares_stay_the_dsms(self):
        dsm, dtm = crown_tile()
        self.tile("fifth", "demo_dsm", dsm)
        self.tile("fifth", "demo_dtm", dtm[:, :20])  # the west 20 columns: a fifth of the DSM
        result = self.project_in("fifth")
        self.assertEqual(result["area_hectares"], 1.0, result["area_method"])  # the old tool: 0.2, the shared part
        pair = result["dsm_dtm_pairs"][0]
        self.assertAlmostEqual(pair["chm_m"]["max"], 10, places=5, msg=pair)
        self.assertAlmostEqual(pair["chm_m"]["mean"], 0.25, places=5, msg=pair)  # half a crown: 50 cells at 10 m over 2000
        self.assertAlmostEqual(pair["covered_area_hectares"], 0.20, places=6, msg=pair)
        self.assertAlmostEqual(pair["shared_ground_share"], 0.20, places=6, msg=pair)
        self.assertIn("DSM", result["area_method"])
        self.assertIn("20%", result["area_method"])
        self.assertTrue(any("20%" in note for note in result.get("notes", [])), result.get("notes", []))
        doc = {"root": str(self.root), "gps_utc_leap_second_offset_s": 18, "projects": [result], "missing_libraries": {}}
        row = [line for line in tool.render_markdown(doc).splitlines() if line.startswith("| fifth")][0]
        self.assertIn("20%", row)
        self.assertIn("1.00", row)
        self.tile("nearly", "demo_dsm", dsm)
        self.tile("nearly", "demo_dtm", dtm[:, :96])  # 96 percent: past the upper limit, so the pair stands for the project
        result = self.project_in("nearly")
        self.assertAlmostEqual(result["area_hectares"], 0.96, places=6, msg=result["area_method"])
        self.assertTrue(result["area_method"].startswith("first canopy height model"), result["area_method"])

    # --- dates: GPS week time, and UTC against the camera's clock ----------------------
    def cloud(self, folder, gps, header_bit):
        write_cloud(self.root / folder / "cloud.las", gps, header_bit)
        return self.project_in(folder)["point_clouds"][0]

    def table_row(self, result):
        doc = {"root": str(self.root), "gps_utc_leap_second_offset_s": 18, "projects": [result], "missing_libraries": {}}
        name = result["name"].split(" (")[0]
        return [line for line in tool.render_markdown(doc).splitlines() if line.startswith("| %s " % name)][0]

    def test_gps_week_time_with_the_header_bit_clear_gives_no_date(self):
        week_time = np.linspace(60.0, 2 * 86_400 + 6 * 3_600, 1000)  # 00:01 to day 2, 06:00 inside one GPS week
        pc = self.cloud("week0", week_time, 0)
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_dates_gps"))  # the old tool: January 1980
        self.assertEqual(pc.get("gps_time_type"), "GPS week time")
        self.assertIn("unknown", pc.get("flight_date_note", ""))
        self.assertNotIn("gps_time_note", pc)  # the header agrees with the times
        result = self.project_in("week0")
        self.assertEqual(result["flight_dates"], [], result["flight_dates"])
        self.assertEqual(result["flight_dates_gps_utc"], [])
        self.assertTrue(any("unknown" in note and "week" in note for note in result.get("notes", [])), result.get("notes", []))

    def test_gps_week_time_with_the_header_bit_set_is_still_unknown_and_noted(self):
        week_time = np.linspace(60.0, 2 * 86_400 + 6 * 3_600, 1000)
        pc = self.cloud("week1", week_time, 1)  # the header says standard time; the times say week time
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_dates_gps"))
        self.assertEqual(pc.get("gps_time_type"), "GPS week time")
        self.assertIn("header", pc.get("gps_time_note", ""), pc)
        result = self.project_in("week1")
        self.assertEqual(result["flight_dates"], [], result["flight_dates"])
        self.assertTrue(any("header" in note for note in result.get("notes", [])), result.get("notes", []))

    def test_a_few_stray_times_do_not_turn_week_time_into_a_date(self):
        # 999 times from 00:01 to day 2, 07:33 inside one GPS week, and one of -100: week time with a damaged
        # point.  It was not flown on 2011-09-14, so its date is unknown, whatever the header's bit says.
        week_time = np.linspace(60.0, 200_000.0, 999)
        for bit in (0, 1):
            folder = "stray_%d" % bit
            write_cloud(self.root / folder / "cloud.las", np.concatenate([week_time, [-100.0]]), bit)
            result = self.project_in(folder, sample=5000)  # every point kept, so the stray one is in the sample
            pc = result["point_clouds"][0]
            self.assertEqual((pc.get("flight_dates_gps"), result["flight_dates"]), ([], []), (pc, result["flight_dates"]))  # the last round, bit 1: 2011-09-14 and 2011-09-15, with confidence
            self.assertEqual(pc.get("gps_time_type"), "GPS week time", pc.get("gps_time_type"))
            self.assertNotIn("gps_time_first_week_share", pc)
            self.assertEqual(pc.get("gps_time_min"), -100.0)  # the stray time is read, and is still the smallest
            note = pc.get("gps_time_note", "")
            self.assertIn("1 of the 1000 valid GPS times lie outside the first GPS week and are passed over as stray: 999 lie inside one week", note, note)
            self.assertTrue(any("week time" in n and "cloud.las" in n and "unknown" in n for n in result["notes"]), result["notes"])
            if bit:
                self.assertIn("the header bit says standard GPS time, but nearly every GPS time lies inside one week", note, note)
            else:
                self.assertNotIn("header", note, note)  # the header agrees with the times
        # the line is 99 percent: 990 week times and 10 stray ones are still week time
        write_cloud(self.root / "line" / "cloud.las", np.concatenate([np.linspace(60.0, 500_000.0, 990), np.linspace(-100.0, -10.0, 10)]), 1)
        pc = tool.read_las(self.root / "line" / "cloud.las", "line/cloud.las", 5000)
        self.assertEqual((pc.get("gps_time_type"), pc.get("flight_dates_gps")), ("GPS week time", []), pc)
        # a real flight across the zero of adjusted time, 2011-09-13 23:30 to 2011-09-14 02:30 UTC, has 757 of its
        # 1000 times before it: with the bit at 1 it is adjusted, and keeps both its dates
        write_cloud(self.root / "cross" / "cloud.las", np.linspace(-8182.0, 2618.0, 1000), 1)
        pc = tool.read_las(self.root / "cross" / "cloud.las", "cross/cloud.las", 5000)
        self.assertEqual((pc.get("gps_time_type"), pc.get("flight_dates_gps")), ("standard GPS time", ["2011-09-13", "2011-09-14"]), pc)

    def test_standard_gps_time_with_the_header_bit_clear_is_dated_and_noted(self):
        gps = tool.gps_seconds(dt.datetime(2024, 1, 18, 6, 0, 0), 600.0, 1000)  # 06:00 to 06:10 UTC
        pc = self.cloud("standard0", gps, 0)  # the header says week time, as some writers leave it
        self.assertEqual(pc.get("flight_dates_gps"), ["2024-01-18"], pc.get("flight_dates_gps"))
        self.assertEqual(pc.get("gps_time_type"), "standard GPS time")
        self.assertIn("UTC", pc.get("flight_date_note", ""), pc)
        self.assertIn("header", pc.get("gps_time_note", ""), pc)
        result = self.project_in("standard0")
        self.assertEqual(result["flight_dates"], ["2024-01-18"], result["flight_dates"])
        self.assertEqual(result["flight_dates_gps_utc"], ["2024-01-18"])
        self.assertTrue(any("UTC" in note for note in result.get("notes", [])), result.get("notes", []))
        self.assertTrue(any("header" in note for note in result.get("notes", [])), result.get("notes", []))

    def test_an_evening_flight_is_shown_by_its_photo_date_and_the_gps_date_is_kept_in_utc(self):
        start = dt.datetime(2026, 6, 16, 0, 30)  # UTC: 7:30 PM on 2026-06-15 by a central clock
        self.cloud("evening", tool.gps_seconds(start, 1_200.0, 1000), 1)
        for i, clock in enumerate(("19:30:00", "19:40:00", "19:49:00")):
            tool.write_synthetic_jpeg(self.root / "evening" / f"IMG_{i}.JPG", "Cam X", "Maker", "2026:06:15 " + clock)
        result = self.project_in("evening")
        self.assertEqual(result["flight_dates"], ["2026-06-15"], result["flight_dates"])  # the old tool: 06-15, 06-16
        self.assertEqual(result["flight_dates_gps_utc"], ["2026-06-16"], result.get("flight_dates_gps_utc"))
        self.assertTrue(any("2026-06-16" in note and "UTC" in note for note in result.get("notes", [])), result.get("notes", []))
        self.assertEqual(self.table_row(result).split(" | ")[2], "2026-06-15", self.table_row(result))
        # East of Greenwich the GPS date is the day before the photos': the same rule.
        self.cloud("morning", tool.gps_seconds(dt.datetime(2026, 6, 15, 23, 30), 1_200.0, 1000), 1)  # 08:30 on 2026-06-16, nine hours east of Greenwich
        tool.write_synthetic_jpeg(self.root / "morning" / "IMG_0.JPG", "Cam X", "Maker", "2026:06:16 08:00:00")
        self.assertEqual(self.project_in("morning")["flight_dates"], ["2026-06-16"])
        # Further apart, they are two dates and both are shown.
        self.cloud("apart", tool.gps_seconds(start, 1_200.0, 1000), 1)
        tool.write_synthetic_jpeg(self.root / "apart" / "IMG_0.JPG", "Cam X", "Maker", "2026:06:10 10:00:00")
        result = self.project_in("apart")
        self.assertEqual(result["flight_dates"], ["2026-06-10", "2026-06-16"], result["flight_dates"])
        self.assertEqual(result["flight_dates_gps_utc"], ["2026-06-16"])

    # --- standard GPS time: shifted as the LAS standard says, or not --------------------
    SHIFT = 1_000_000_000  # adjusted standard GPS time is this far below standard GPS time

    def stored(self, moment, shifted, span=600.0):
        """GPS time as a writer stores a UTC moment: standard, or adjusted as the LAS standard says."""
        gps = tool.gps_seconds(moment, span, 1000)
        return gps - self.SHIFT if shifted else gps

    def test_standard_gps_time_adjusted_as_the_las_standard_says_keeps_its_date(self):
        # at 18:00 UTC a leap second either way cannot move the day
        for day in ((2024, 1, 18), (2017, 2, 25), (2009, 3, 1)):
            pc = self.cloud("adjusted_%d" % day[0], self.stored(dt.datetime(*day, 18), shifted=True), 1)
            self.assertEqual(pc.get("flight_dates_gps"), ["%04d-%02d-%02d" % day], pc.get("flight_date_note"))  # the old tool: 32 years earlier, or no date
        # before 2011-09-14 an adjusted time is negative: a time, not a missing one
        self.assertLess(pc["gps_time_min"], 0)
        self.assertNotIn("gps_time_unset_points", pc)
        self.assertIn("adjusted standard GPS time", pc.get("gps_time_reading", ""), pc)
        self.assertIn("UTC", pc.get("flight_date_note", ""), pc)

    def test_standard_gps_time_not_shifted_keeps_its_date_whatever_the_headers_bit(self):
        gps = self.stored(dt.datetime(2024, 1, 18, 18), shifted=False)
        pc = self.cloud("not_shifted", gps, 1)
        self.assertEqual(pc.get("flight_dates_gps"), ["2024-01-18"], pc.get("flight_date_note"))
        self.assertIn("not shifted", pc.get("gps_time_reading", ""), pc)
        # adjusted times in a file whose writer left the header's bit at week time
        pc = self.cloud("adjusted_bit_zero", gps - self.SHIFT, 0)
        self.assertEqual(pc.get("flight_dates_gps"), ["2024-01-18"], pc.get("flight_date_note"))  # the old tool: 1992-05-11
        self.assertIn("header", pc.get("gps_time_note", ""), pc)
        result = self.project_in("adjusted_bit_zero")
        self.assertEqual(result["flight_dates"], ["2024-01-18"], result["flight_dates"])
        self.assertTrue(any("header" in note for note in result["notes"]), result["notes"])

    def test_unix_time_gives_no_date_and_says_why(self):
        start = (dt.datetime(2024, 1, 18, 18) - dt.datetime(1970, 1, 1)).total_seconds()
        pc = self.cloud("unix", np.linspace(start, start + 600.0, 1000), 1)
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_date_note"))  # the old tool: 2034-01-22
        self.assertIn("Unix time or damaged", pc.get("gps_time_note", ""), pc)
        result = self.project_in("unix")
        self.assertEqual(result["flight_dates"], [], result["flight_dates"])
        self.assertTrue(any("unix/cloud.las" in note and "Unix time" in note for note in result["notes"]), result["notes"])

    def test_a_date_later_than_today_names_all_the_things_the_times_may_be(self):
        # a flight of 2009-03-01 18:00 UTC whose standard GPS time was never shifted: it is below the billion, so
        # read as adjusted it lands in 2040.  The date is refused, and the reason names what the times may be.
        gps = tool.gps_seconds(dt.datetime(2009, 3, 1, 18), 1800.0, 1000)
        self.assertLess(gps.max(), tool.GPS_SHIFT_S)
        pc = self.cloud("early_unshifted", gps, 1)
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_dates_gps"))
        misplaced = (dt.datetime(1980, 1, 6) + dt.timedelta(seconds=float(gps[0]) + 1_000_000_000 - 18)).date().isoformat()
        self.assertEqual(misplaced, "2040-11-07")  # arithmetic of its own, not the tool's
        note = pc.get("gps_time_note", "")
        self.assertIn("read as adjusted standard GPS time the times give 2040-11-07, later than today: they may be Unix time, "
                      "standard GPS time from before September 14, 2011 that was never shifted, or damaged, so no date is given "
                      "and no Unix date is guessed", note, note)
        self.assertTrue(pc.get("flight_date_note", "").startswith("date unknown: read as adjusted standard GPS time"), pc)
        self.assertTrue(any("early_unshifted/cloud.las" in n and "never shifted" in n for n in self.project_in("early_unshifted")["notes"]))

    def test_a_cloud_read_as_standard_gps_time_not_shifted_says_it_may_be_unix_time(self):
        # Unix time 1,433,160,000 to 1,433,161,800 is 2015-06-01 12:00 to 12:30 UTC; read as GPS time it is 2025-06-05.
        # The times alone cannot tell the two apart, so the date stands, and the note says what it may be instead.
        start = (dt.datetime(2015, 6, 1, 12) - dt.datetime(1970, 1, 1)).total_seconds()
        times = np.linspace(start, start + 1800.0, 1000)
        pc = self.cloud("unix_2015", times, 1)
        self.assertEqual((pc.get("flight_dates_gps"), pc.get("gps_time_type")), (["2025-06-05"], "standard GPS time"), pc)
        self.assertIn("not shifted", pc.get("gps_time_reading", ""), pc)
        self.assertEqual(pc.get("gps_time_note"), "if the software wrote Unix time instead of GPS time, the flight was about ten years earlier than this date")
        # nothing else changes for it: no share, and the UTC date note as before
        self.assertNotIn("gps_time_first_week_share", pc)
        self.assertIn("UTC", pc.get("flight_date_note", ""), pc)
        result = self.project_in("unix_2015")
        self.assertEqual(result["flight_dates"], ["2025-06-05"], result["flight_dates"])
        self.assertTrue(any("unix_2015/cloud.las" in n and "Unix time" in n and "ten years earlier" in n for n in result["notes"]), result["notes"])
        # the bit at week time has its disagreement said too, after that sentence
        pc = self.cloud("unix_2015_bit0", times, 0)
        self.assertIn("header bit says GPS week time, but the GPS times do not all lie inside one week", pc.get("gps_time_note", ""), pc)
        self.assertTrue(pc.get("gps_time_note", "").startswith("if the software wrote Unix time instead of GPS time"), pc)
        self.assertEqual(result["flight_dates"], ["2025-06-05"], result["flight_dates"])

    def test_negative_times_alone_need_the_headers_bit(self):
        gps = self.stored(dt.datetime(2009, 3, 1, 18), shifted=True)
        self.assertLess(gps.max(), 0)
        pc = self.cloud("negative_bit_zero", gps, 0)  # nothing but the bit could say they are adjusted times
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_date_note"))
        self.assertIn("negative", pc.get("gps_time_note", ""), pc)  # the old tool called them times unset
        self.assertNotIn("gps_time_unset_points", pc)
        pc = self.cloud("negative_bit_one", gps, 1)
        self.assertEqual(pc.get("flight_dates_gps"), ["2009-03-01"], pc.get("flight_date_note"))  # the old tool: no date

    def test_negative_times_beside_week_time_leave_the_reading_undecided_for_a_true_reason(self):
        # 2011-09-13 23:30 to 2011-09-14 02:30 UTC, adjusted: 757 of the 1000 times negative and 243 inside the first
        # week, with the header's bit at week time.  It may be a week-time file with damaged times or an adjusted flight
        # across that day, so no date is given, and every word of the reason is true.
        times = np.linspace(-8182.0, 2618.0, 1000)
        write_cloud(self.root / "cross_zero" / "cloud.las", times, 0)
        pc = tool.read_las(self.root / "cross_zero" / "cloud.las", "cross_zero/cloud.las", 5000)  # every point kept
        self.assertEqual((int((times < 0).sum()), int(((times > 0) & (times <= tool.GPS_WEEK_SECONDS)).sum())), (757, 243))
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_dates_gps"))
        note = pc.get("gps_time_note", "")
        for text in ("757 of the 1000 valid GPS times are negative, which week time cannot be, and the header's bit says week time",
                     "no date is given"):
            self.assertIn(text, note, note)
        self.assertNotIn("every GPS time is negative", note, note)  # the last round said so: false, 243 of the times are positive
        self.assertIn("date unknown: 757 of the 1000 valid GPS times are negative", pc.get("flight_date_note", ""), pc)
        self.assertIn("undecided: 757 of the 1000 valid GPS times are negative", pc.get("gps_time_reading", ""), pc)
        result = self.project_in("cross_zero", sample=5000)
        self.assertEqual(result["flight_dates"], [], result["flight_dates"])
        self.assertTrue(any("cross_zero/cloud.las" in n and "757 of the 1000 valid GPS times are negative" in n for n in result["notes"]), result["notes"])
        # negative times with others beyond the first week are adjusted times, as before, and the bit's disagreement is said
        beyond = np.concatenate([np.linspace(-8182.0, -100.0, 100), np.linspace(700_000.0, 702_600.0, 900)])  # the rest on 2011-09-22
        write_cloud(self.root / "beyond_week" / "cloud.las", beyond, 0)
        pc = tool.read_las(self.root / "beyond_week" / "cloud.las", "beyond_week/cloud.las", 5000)
        self.assertEqual(pc.get("flight_dates_gps"), ["2011-09-13", "2011-09-14", "2011-09-22"], pc)
        self.assertIn("header bit says GPS week time, but the GPS times do not all lie inside one week", pc.get("gps_time_note", ""), pc)

    def test_an_undecided_reading_has_no_type_but_undecided(self):
        # Three clouds no reading can be made of: a moment stored shifted and not shifted, a flight whose adjusted
        # times are all negative with the bit at week time, and one whose negative times lie beside week time.
        moment = dt.datetime(2024, 1, 18, 18)
        cases = {"both_ways": (np.concatenate([self.stored(moment, shifted=False), self.stored(moment, shifted=True)]), 1),
                 "all_negative": (self.stored(dt.datetime(2009, 3, 1, 18), shifted=True), 0),
                 "part_negative": (np.linspace(-8182.0, 2618.0, 1000), 0)}
        for folder, (times, bit) in cases.items():
            write_cloud(self.root / folder / "cloud.las", times, bit, count=times.size)
            pc = tool.read_las(self.root / folder / "cloud.las", folder + "/cloud.las", 5000)  # every point kept
            self.assertTrue(pc["gps_time_reading"].startswith("undecided"), pc["gps_time_reading"])
            self.assertEqual((pc["gps_time_type"], pc["flight_dates_gps"]), ("undecided", []), pc)  # the last round typed it standard GPS time
            # nothing is built on the old word: no date of it reaches the project, and its reason is said there
            result = self.project_in(folder, sample=5000)
            self.assertEqual((result["flight_dates"], result["flight_dates_gps_utc"]), ([], []), result["flight_dates"])
            self.assertTrue(any(folder + "/cloud.las" in n and "no date" in n for n in result["notes"]), result["notes"])
        # a reading that is made keeps its type
        write_cloud(self.root / "plain_type" / "cloud.las", self.stored(moment, shifted=True), 1)
        pc = tool.read_las(self.root / "plain_type" / "cloud.las", "plain_type/cloud.las", 5000)
        self.assertEqual((pc["gps_time_type"], pc["flight_dates_gps"]), ("standard GPS time", ["2024-01-18"]), pc)

    def test_times_shifted_and_not_shifted_in_one_cloud_give_no_date_and_say_why(self):
        moment = dt.datetime(2024, 1, 18, 18)
        gps = np.concatenate([self.stored(moment, shifted=False), self.stored(moment, shifted=True)])
        write_cloud(self.root / "both_kinds" / "cloud.las", gps, 1, count=2000)
        pc = tool.read_las(self.root / "both_kinds" / "cloud.las", "both_kinds/cloud.las", 5000)  # every point kept: both kinds are in the sample
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_date_note"))  # the old tool: 1992-05-11 and 2024-01-18
        self.assertIn("above 1,000,000,000", pc.get("gps_time_note", ""), pc)
        notes = self.project_in("both_kinds", sample=5000)["notes"]
        self.assertTrue(any("both_kinds/cloud.las" in note and "no date" in note for note in notes), notes)

    def test_an_adjusted_time_inside_the_first_week_beside_the_others_is_kept(self):
        # 2011-09-14 00:30 to 02:30 UTC: adjusted time crosses zero there, and stays inside the first GPS week
        gps = self.stored(dt.datetime(2011, 9, 14, 0, 30), shifted=True, span=7200.0)
        self.assertLess(gps.min(), 0)
        self.assertLess(gps.max(), tool.GPS_WEEK_SECONDS)
        pc = self.cloud("across_the_shift", gps, 1)
        self.assertEqual(pc.get("flight_dates_gps"), ["2011-09-14"], pc)  # the old tool: week time, no date
        self.assertNotIn("gps_time_first_week_share", pc)
        # a time inside the first week far from the others is still week time, and its share is said
        far = np.concatenate([np.full(800, self.stored(dt.datetime(2024, 1, 18, 18), shifted=True)[-1]), np.linspace(100.0, 500_000.0, 200)])
        pc = tool.read_las(write_cloud(self.root / "adjusted_week_time" / "cloud.las", far, 1), "adjusted_week_time/cloud.las", 5000)
        self.assertEqual(pc.get("flight_dates_gps"), ["2024-01-18"], pc)
        self.assertEqual(pc.get("gps_time_first_week_share"), 0.2, pc)
        self.assertIn("20% of the valid GPS times", pc.get("gps_time_note", ""), pc)

    def test_a_date_more_than_one_day_ahead_of_today_is_no_flight_date(self):
        today = dt.date.today()
        ahead = lambda days: tool.gps_seconds(dt.datetime.combine(today + dt.timedelta(days=days), dt.time(12)), 600.0, 1000)
        pc = self.cloud("tomorrow", ahead(1), 1)  # a flight in progress, or just done, east of the date line
        self.assertEqual(pc.get("flight_dates_gps"), [(today + dt.timedelta(days=1)).isoformat()], pc)
        pc = self.cloud("day_after", ahead(2), 1)
        self.assertEqual(pc.get("flight_dates_gps"), [], pc.get("flight_date_note"))  # the old tool gave the date
        self.assertIn("later than today", pc.get("gps_time_note", ""), pc)

    def test_the_report_and_the_json_say_how_gps_time_is_read(self):
        self.cloud("week_of_names", self.stored(dt.datetime(2024, 1, 18, 18), shifted=True), 1)
        doc = tool.run_inventory(self.root, self.root / "out", 10)
        for text in ("adjusted standard GPS time", "1,000,000,000 s added", "not shifted", "week time", "later than today"):
            self.assertIn(text, doc["gps_time_interpretation"], doc["gps_time_interpretation"])  # the old tool: "adjusted standard GPS time; UTC = ..."
        paragraph = (self.root / "out" / "inventory.md").read_text().split("\n\n")[2]
        for text in ("adjusted standard GPS time", "1,000,000,000", "negative before 2011-09-14", "later than today"):
            self.assertIn(text, paragraph, paragraph)

    # --- why there is no canopy model, and rasters stored bottom row first --------------
    def test_mismatched_vertical_references_are_recorded_with_both_files(self):
        dsm, dtm = crown_tile()
        self.tile("datums", "demo_dsm", dsm, crs="EPSG:32631+5703")  # NAVD88 heights
        self.tile("datums", "demo_dtm", dtm, crs="EPSG:32631+5773")  # EGM96 heights
        result = self.project_in("datums")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        passed_over = result.get("dsm_dtm_unpaired", [])  # the old tool said nothing at all
        self.assertEqual(len(passed_over), 1, passed_over)
        for text in ("demo_dsm.tif", "demo_dtm.tif", "vertical references differ"):
            self.assertIn(text, passed_over[0]["reason"])
        self.assertTrue(any("demo_dsm.tif" in note and "vertical" in note for note in result.get("notes", [])), result.get("notes", []))
        self.assertTrue(any("vertical" in e["error"] and e.get("dtm", "").endswith("demo_dtm.tif") for e in result["errors"]),
                        result["errors"])

    def test_one_file_stating_a_vertical_reference_and_the_other_none_is_recorded(self):
        dsm, dtm = crown_tile()
        self.tile("stated", "demo_dsm", dsm, crs="EPSG:32631+5703")
        self.tile("stated", "demo_dtm", dtm)  # states no vertical system
        result = self.project_in("stated")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        passed_over = result.get("dsm_dtm_unpaired", [])  # the old tool said nothing at all
        self.assertEqual(len(passed_over), 1, passed_over)
        reason = passed_over[0]["reason"]
        for text in ("demo_dsm.tif", "demo_dtm.tif", "DSM states a vertical reference and the DTM states none"):
            self.assertIn(text, reason)
        self.assertTrue(any("states none" in note for note in result.get("notes", [])), result.get("notes", []))

    def test_different_coordinate_systems_are_recorded_once_and_a_far_dtm_costs_no_words(self):
        dsm, dtm = crown_tile()
        self.tile("zones", "demo_dsm", dsm)
        self.tile("zones", "demo_dtm", dtm, crs="EPSG:32632")
        result = self.project_in("zones")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        self.assertEqual([u["reason"] for u in result.get("dsm_dtm_unpaired", [])],
                         ["zones/demo_dsm.tif and zones/demo_dtm.tif: DSM and DTM CRS differ; CHM not computed"],
                         result.get("dsm_dtm_unpaired", []))
        self.assertEqual(len([note for note in result.get("notes", []) if "CRS differ" in note]), 1, result.get("notes", []))
        self.tile("quiet", "a_dsm", dsm)
        self.tile("quiet", "a_dtm", dtm)
        self.tile("quiet", "far_dtm", dtm, x0=E0 + 100_000.0)  # another flight's terrain, same coordinate system
        self.tile("quiet", "far_dsm", dsm, x0=E0 + 200_000.0)  # and another flight's surface
        result = self.project_in("quiet")
        self.assertEqual(self.names(result), [("a_dsm.tif", "a_dtm.tif")], result["dsm_dtm_pairs"])
        self.assertEqual(result.get("dsm_dtm_unpaired", []), [], result.get("dsm_dtm_unpaired", []))
        self.assertEqual(result.get("notes", []), [], result.get("notes", []))

    def test_a_raster_that_cannot_be_read_is_named(self):
        dsm, dtm = crown_tile()
        self.tile("broken", "demo_dsm", dsm)
        (self.root / "broken" / "demo_dtm.tif").write_bytes(b"not a tiff")
        result = self.project_in("broken")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        self.assertTrue(any("demo_dtm.tif" in note and "could not be read" in note for note in result.get("notes", [])), result.get("notes", []))

    def test_a_dtm_stored_bottom_row_first_pairs_and_gives_the_right_canopy(self):
        dsm, dtm = crown_tile()
        self.tile("up_dtm", "demo_dsm", dsm)
        self.tile("up_dtm", "demo_dtm", dtm[::-1], transform=SOUTH_UP)  # row 0 is the south row
        bounds = self.read("up_dtm", "demo_dtm.tif")["bounds"]
        self.assertEqual(bounds, {"min": [E0, N_TOP - 100.0], "max": [E0 + 100.0, N_TOP]}, bounds)  # the old tool: top below bottom
        pair = self.project_in("up_dtm")["dsm_dtm_pairs"][0]
        self.assertAlmostEqual(pair["chm_m"]["max"], 10, places=5, msg=pair)
        self.assertAlmostEqual(pair["chm_m"]["mean"], 0.4, places=5, msg=pair)
        self.assertAlmostEqual(pair["share_above_0.5m"], 0.04, places=6, msg=pair)
        self.assertAlmostEqual(pair["covered_area_hectares"], 1.0, places=6, msg=pair)

    def test_a_dsm_stored_bottom_row_first_pairs_and_gives_the_right_canopy(self):
        dsm, dtm = crown_tile()
        self.tile("up_dsm", "demo_dsm", dsm[::-1], transform=SOUTH_UP)
        self.tile("up_dsm", "demo_dtm", dtm)
        bounds = self.read("up_dsm", "demo_dsm.tif")["bounds"]
        self.assertEqual(bounds, {"min": [E0, N_TOP - 100.0], "max": [E0 + 100.0, N_TOP]}, bounds)
        pair = self.project_in("up_dsm")["dsm_dtm_pairs"][0]
        self.assertAlmostEqual(pair["chm_m"]["max"], 10, places=5, msg=pair)
        self.assertAlmostEqual(pair["chm_m"]["mean"], 0.4, places=5, msg=pair)
        self.assertAlmostEqual(pair["share_above_0.5m"], 0.04, places=6, msg=pair)
        self.assertAlmostEqual(pair["covered_area_hectares"], 1.0, places=6, msg=pair)

    # --- a unit that contradicts the EPSG code beside it --------------------------------
    def wkt_cloud(self, folder, wkt=None, keys=None):
        """A 100 x 100 point cloud on a 100 x 100 unit patch: 1.00 point per square unit."""
        from laspy.vlrs.known import WktCoordinateSystemVlr
        x = np.tile(np.linspace(E0, E0 + 100, 100), 100)
        y = np.repeat(np.linspace(N_TOP - 100, N_TOP, 100), 100)
        vlr = WktCoordinateSystemVlr(wkt) if wkt else tool.geotiff_keys_vlr_for_keys(keys)
        tool.write_synthetic_las(self.root / folder / "cloud.las", x, y, np.full(x.size, 100.0),
                                 [.01, .01, .01], [E0, N_TOP - 100, 0], [vlr])
        return self.project_in(folder)

    def assert_unit_conflict(self, result, stated, code, code_unit):
        pc = result["point_clouds"][0]
        unit = pc["units"]["horizontal"]
        self.assertEqual((unit["kind"], unit["to_m"], unit.get("stated"), unit.get("epsg"), unit.get("code_unit")),
                         ("conflict", None, stated, code, code_unit), pc["units"])
        self.assertEqual(pc["scale_m"], [None, None, None], pc)
        self.assertIsNone(pc["points_per_m2"], pc)  # 1.00 or 10.76 per square metre, and the file cannot say which
        self.assertIsNone(result["area_hectares"], result["area_method"])
        notes = [n for n in result["notes"] if "cloud.las" in n and str(code) in n and stated in n and code_unit in n]
        self.assertEqual(len(notes), 1, result["notes"])
        self.assertIn("unknown", notes[0])
        self.assertIn(str(code), pc.get("note", ""), pc)

    def test_a_cloud_whose_unit_contradicts_its_epsg_code_has_no_unit(self):
        with code_units_known():
            # survey feet beside a metre code: the old tool gave 10.76 points per square metre and 0.0929 ha
            self.assert_unit_conflict(self.wkt_cloud("wkt_feet", UTM15_FTUS), "US survey foot", 26915, "metre")
            # metres beside a survey foot code: the old tool gave 1.00 per square metre and 1.00 ha
            metre = tool.FTUS_WKT.replace('UNIT["US survey foot",0.3048006096012192', 'UNIT["metre",1')
            self.assert_unit_conflict(self.wkt_cloud("wkt_metre", metre), "metre", 2264, "US survey foot")
            # an international foot beside a survey foot code is a disagreement too
            foot = tool.FTUS_WKT.replace('UNIT["US survey foot",0.3048006096012192', 'UNIT["foot",0.3048')
            self.assert_unit_conflict(self.wkt_cloud("wkt_foot", foot), "foot", 2264, "US survey foot")
            # survey feet keyed beside a metre code
            self.assert_unit_conflict(self.wkt_cloud("keys_feet", keys=[(3072, 26915), (3076, 9003)]),
                                      "US survey foot", 26915, "metre")
            # a file that agrees with its code is untouched and costs no words
            agrees = self.wkt_cloud("agrees", tool.FTUS_WKT)
        unit = agrees["point_clouds"][0]["units"]["horizontal"]
        self.assertEqual((unit["kind"], unit["name"]), ("stated", "US survey foot"), unit)
        self.assertAlmostEqual(unit["to_m"], FT_US, places=12)
        self.assertAlmostEqual(agrees["point_clouds"][0]["points_per_m2"], 1 / FT_US ** 2, places=4)
        self.assertFalse([n for n in agrees["notes"] if "2264" in n or "unit" in n], agrees["notes"])

    def test_a_note_says_whether_a_contradiction_leaves_the_heights_the_ground_or_both_unknown(self):
        # a vertical system appended after the projection, the way older American lidar files carry it
        navd = (',VERTCS["NAVD88",VDATUM["North American Vertical Datum 1988"],AXIS[3,up],'
                'UNIT[%s,AUTHORITY["EPSG","%d"]],AUTHORITY["EPSG","%d"]]')
        with code_units_known():
            # only the height unit is at odds: survey feet beside NAVD88, which is in metres
            result = self.wkt_cloud("height_at_odds", tool.FTUS_WKT + navd % ('"US survey foot",0.3048006096012192', 9003, 5703))
            pc = result["point_clouds"][0]
            self.assertEqual((pc["units"]["horizontal"]["kind"], pc["units"]["vertical"]["kind"]), ("stated", "conflict"), pc["units"])
            # the ground unit is not in doubt, so these are still given
            self.assertAlmostEqual(pc["points_per_m2"], 1 / FT_US ** 2, places=4, msg=pc)
            self.assertAlmostEqual(result["area_hectares"], 10_000 * FT_US ** 2 / 10_000, places=6, msg=result["area_method"])
            self.assertIsNone(pc["scale_m"][2], pc)
            note = pc["note"]
            self.assertIn("its height unit is US survey foot but its EPSG code 5703 is in metre", note, note)
            self.assertIn("height unit is unknown", note, note)
            self.assertIn("its ground unit is not in doubt", note, note)
            self.assertNotIn("nothing from it", note, note)  # the old tool: nothing from it is given in metres
            self.assertTrue(any("height unit is unknown" in n and "height_at_odds/cloud.las" in n for n in result["notes"]), result["notes"])
            # only the ground unit is at odds
            note = self.wkt_cloud("ground_at_odds", UTM15_FTUS)["point_clouds"][0]["note"]
            self.assertIn("its ground unit is US survey foot but its EPSG code 26915 is in metre", note, note)
            self.assertIn("ground unit is unknown", note, note)
            self.assertNotIn("height unit", note, note)
            self.assertNotIn("nothing from it", note, note)
            # both are at odds: metres beside a survey foot code on the ground and in height
            both = tool.FTUS_WKT.replace('UNIT["US survey foot",0.3048006096012192', 'UNIT["metre",1') + navd % ('"metre",1', 9001, 6360)
            result = self.wkt_cloud("both_at_odds", both)
            pc = result["point_clouds"][0]
            self.assertEqual([pc["units"][axis]["kind"] for axis in ("horizontal", "vertical")], ["conflict", "conflict"], pc["units"])
            self.assertIsNone(result["area_hectares"], result["area_method"])
            note = pc["note"]
            self.assertIn("its ground unit is metre but its EPSG code 2264 is in US survey foot", note, note)
            self.assertIn("its height unit is metre but its EPSG code 6360 is in US survey foot", note, note)
            self.assertIn("both its units are unknown and nothing from it is given in metres", note, note)

    def test_a_unit_note_says_no_unit_is_not_in_doubt_unless_it_is_known(self):
        with code_units_known():
            # only the height unit is at odds, and nothing states the ground unit: it is unknown as well, so no
            # hectares, density, ground resolution or heights are given in metres
            result = self.wkt_cloud("height_alone", keys=[(3072, 32763), (4096, 5703), (4099, 9003)])
            pc = result["point_clouds"][0]
            self.assertEqual((pc["units"]["horizontal"]["kind"], pc["units"]["vertical"]["kind"]), ("unknown", "conflict"), pc["units"])
            note = pc["note"]
            self.assertIn("its height unit is US survey foot but its EPSG code 5703 is in metre, its height unit is unknown and "
                          "its heights are not given in metres; its ground unit is unknown as well, so nothing from it is given in metres", note, note)
            self.assertNotIn("not in doubt", note, note)  # the last round said so, and nothing states the ground unit
            self.assertEqual((pc["scale_m"], pc["points_per_m2"], result["area_hectares"]), ([None, None, None], None, None), pc)
            # only the ground unit is at odds, and the file states no vertical system: the heights were to be in the
            # ground unit, so they are not given in metres either
            pc = self.wkt_cloud("ground_alone", UTM15_FTUS)["point_clouds"][0]
            self.assertEqual((pc["scale_m"], pc["units"]["vertical"]["kind"]), ([None, None, None], "unknown"), pc)
            note = pc["note"]
            self.assertIn("its ground unit is US survey foot but its EPSG code 26915 is in metre, its ground unit is unknown and no "
                          "hectares, density or ground resolution from it are given in metres; its heights were to be in the ground "
                          "unit, so they are not given in metres either", note, note)
            # the same when the ground unit is a code the tool does not know
            note = self.wkt_cloud("unreadable_ground", keys=[(3072, 26915), (3076, 9036)])["point_clouds"][0]["note"]
            self.assertIn("its ground unit is unknown and no hectares, density or ground resolution from it are given in metres; "
                          "its heights were to be in the ground unit, so they are not given in metres either", note, note)
            # a ground unit the file does state, beside a height unit at odds, is not in doubt, as before
            navd = (',VERTCS["NAVD88",VDATUM["North American Vertical Datum 1988"],AXIS[3,up],'
                    'UNIT[%s,AUTHORITY["EPSG","%d"]],AUTHORITY["EPSG","%d"]]')
            note = self.wkt_cloud("height_at_odds_again", tool.FTUS_WKT + navd % ('"US survey foot",0.3048006096012192', 9003, 5703))["point_clouds"][0]["note"]
            self.assertIn("its ground unit is not in doubt", note, note)

    def test_a_us_survey_foot_rounded_in_the_file_is_the_same_unit_as_its_code(self):
        # eight digits, as real files write it: within two parts in ten million of the code's own size
        rounded = tool.FTUS_WKT.replace("0.3048006096012192", "0.30480061")
        with code_units_known():
            result = self.wkt_cloud("rounded_foot", rounded)
            # an international foot is two parts in a million off: still another unit
            intl = self.wkt_cloud("rounded_intl", tool.FTUS_WKT.replace('"US survey foot",0.3048006096012192', '"foot",0.3048'))["point_clouds"][0]
        pc = result["point_clouds"][0]
        self.assertEqual((pc["units"]["horizontal"]["kind"], pc["units"]["horizontal"]["name"]), ("stated", "US survey foot"), pc["units"])  # the old tool: a contradiction, survey foot against survey foot
        self.assertAlmostEqual(pc["points_per_m2"], 1 / 0.30480061 ** 2, places=4, msg=pc)  # the old tool: none
        self.assertAlmostEqual(result["area_hectares"], 10_000 * 0.30480061 ** 2 / 10_000, places=6, msg=result["area_method"])  # the old tool: none
        self.assertFalse([n for n in result["notes"] if "unit" in n or "2264" in n], result["notes"])
        self.assertEqual((intl["units"]["horizontal"]["kind"], intl["units"]["horizontal"].get("code_unit")), ("conflict", "US survey foot"), intl["units"])

    def test_without_pyproj_the_stated_unit_is_kept_and_the_json_says_the_code_was_not_checked(self):
        with patch.object(tool, "pyproj", None):
            result = self.wkt_cloud("no_lookup", UTM15_FTUS)
        unit = result["point_clouds"][0]["units"]["horizontal"]
        self.assertEqual((unit["kind"], unit["name"], unit.get("epsg"), unit.get("epsg_unit_checked")),
                         ("stated", "US survey foot", 26915, False), unit)
        # not in the table, or every ordinary file would carry it
        self.assertFalse([n for n in result["notes"] if "26915" in n or "unit" in n or "check" in n], result["notes"])

    def test_rasters_whose_unit_contradicts_their_epsg_code_give_no_metres(self):
        dsm, dtm = crown_tile()
        with code_units_known():
            self.tile("tif_feet", "demo_dsm", dsm, crs=UTM15_FTUS)
            self.tile("tif_feet", "demo_dtm", dtm, crs=UTM15_FTUS)
            raster = self.read("tif_feet", "demo_dsm.tif")
            result = self.project_in("tif_feet")
        unit = raster["units"]["horizontal"]
        self.assertEqual((unit["kind"], unit.get("stated"), unit.get("epsg"), unit.get("code_unit")),
                         ("conflict", "US survey foot", 26915, "metre"), raster["units"])
        for key in ("gsd_cm", "gsd_in", "pixel_size_m"):  # the old tool: 30.48 cm, or 100 cm by the code
            self.assertIsNone(raster[key], raster)
        self.assertIn("26915", raster["note"])
        pair = result["dsm_dtm_pairs"][0]
        self.assertNotIn("chm_m", pair)  # the old tool: 3.048 m, or 10 m by the code
        self.assertAlmostEqual(pair["chm_file_units"]["max"], 10, places=5, msg=pair)
        self.assertIsNone(pair["covered_area_hectares"], pair)
        self.assertIsNone(result["area_hectares"], result["area_method"])  # the old tool: 0.0929 ha
        for name in ("demo_dsm.tif", "demo_dtm.tif"):
            self.assertTrue(any(name in n and "26915" in n and "US survey foot" in n and "metre" in n for n in result["notes"]),
                            result["notes"])

    def keyed_tiff(self, folder, name, values, keys):
        """A GeoTIFF whose GeoTIFF keys are written by hand, as old American files carry them:
        1 m cells from the tile's west and north edges."""
        import tifffile
        (self.root / folder).mkdir(parents=True, exist_ok=True)
        tifffile.imwrite(str(self.root / folder / name), np.asarray(values, dtype="float32"), extratags=[
            (33550, "d", 3, (1.0, 1.0, 0.0), False), (33922, "d", 6, (0.0, 0.0, 0.0, E0, N_TOP, 0.0), False),
            (34735, "H", len(keys), tuple(keys), False)])

    def test_a_geotiffs_own_height_unit_key_is_checked_against_its_own_height_code(self):
        dsm, dtm = crown_tile()
        # UTM zone 31N (32631), NAVD88 height (5703, in metres), and heights keyed as US survey feet (9003)
        self.keyed_tiff("own_height_unit", "dsm_2022-04-10.tif", dsm,
                        [1, 1, 0, 4, 1024, 0, 1, 1, 3072, 0, 1, 32631, 4096, 0, 1, 5703, 4099, 0, 1, 9003])
        self.tile("own_height_unit", "dtm_2021-03-10", dtm, crs="EPSG:32631+5703")
        with code_units_known():
            result = self.project_in("own_height_unit")
            raster = self.read("own_height_unit", "dsm_2022-04-10.tif")
            # the ground unit keyed beside a metre code is a disagreement too
            self.keyed_tiff("own_ground_unit", "dsm.tif", dsm, [1, 1, 0, 3, 1024, 0, 1, 1, 3072, 0, 1, 26915, 3076, 0, 1, 9003])
            ground = self.read("own_ground_unit", "dsm.tif")
        unit = raster["units"]["vertical"]
        self.assertEqual((unit["kind"], unit.get("stated"), unit.get("epsg"), unit.get("code_unit")),
                         ("conflict", "US survey foot", 5703, "metre"), raster["units"])
        self.assertEqual(raster["units"]["horizontal"]["name"], "metre", raster["units"])  # the ground is not in doubt
        self.assertAlmostEqual(raster["gsd_cm"], 100.0, places=4, msg=raster)
        pair = result["dsm_dtm_pairs"][0]
        self.assertNotIn("chm_m", pair, pair)  # the old tool: a 10 m canopy over heights it cannot compare
        self.assertIn("one height unit is stated and the other is not", pair.get("error", ""), pair)
        self.assertIn("its height unit is US survey foot but its EPSG code 5703 is in metre", raster["note"], raster["note"])
        self.assertTrue(any("dsm_2022-04-10.tif" in n and "5703" in n and "US survey foot" in n and "metre" in n for n in result["notes"]), result["notes"])
        self.assertIsNone(ground["gsd_cm"], ground)  # the old tool: 100 cm, the metre of the code
        self.assertEqual(ground["units"]["horizontal"]["kind"], "conflict", ground["units"])

    def test_a_unit_code_the_tool_does_not_know_leaves_the_unit_unknown_with_a_note(self):
        with code_units_known():
            for code in (9036, 9005):
                result = self.wkt_cloud("unit_code_%d" % code, keys=[(3072, 26915), (3076, code)])
                pc = result["point_clouds"][0]
                unit = pc["units"]["horizontal"]
                self.assertEqual((unit["kind"], unit["to_m"], unit.get("unit_code")), ("declared_unknown", None, code), pc["units"])  # the old tool: metre, looked up from 26915
                self.assertIsNone(pc["points_per_m2"], pc)  # the old tool: 1.0
                self.assertIn("points_per_square_unit", pc)
                self.assertIsNone(result["area_hectares"], result["area_method"])  # the old tool: 1.00
                self.assertIn("its ground unit as EPSG %d" % code, pc.get("note", ""), pc)
                self.assertTrue(any("cloud.las" in n and str(code) in n and "not a unit this tool knows" in n for n in result["notes"]), result["notes"])
            # user defined and 0 are no unit statement: the code beside them is asked, as before
            self.assertEqual(self.wkt_cloud("unit_code_32767", keys=[(3072, 26915), (3076, 32767)])["point_clouds"][0]["points_per_m2"], 1.0)
            self.assertEqual(self.wkt_cloud("unit_code_0", keys=[(3072, 26915), (3076, 0)])["point_clouds"][0]["points_per_m2"], 1.0)

    # --- NaN and infinite samples in a float raster with no nodata value ----------------
    def test_nan_and_infinite_cells_are_left_out_of_the_statistics(self):
        values = np.full((100, 100), 100.0, dtype=np.float32)
        values[64:] = 110.0  # 3600 cells at 110 and, below, 5400 at 100: mean 104
        values[:9] = np.nan  # 900 cells
        values[9, :50], values[9, 50:] = np.inf, -np.inf  # 100 more
        path = self.raster("nan_dsm", 0, values=values)
        stats = tool.read_geotiff(path, path.name, "dsm")["band_stats"][0]
        self.assertEqual((stats["sampled_pixels"], stats.get("non_finite_pixels_skipped")), (9000, 1000), stats)
        self.assertEqual((stats["min"], stats["max"]), (100.0, 110.0), stats)  # the old tool: nan, nan
        self.assertAlmostEqual(stats["mean"], 104.0, places=4, msg=stats)
        self.assertAlmostEqual(stats["percentiles"]["p50"], 100.0, places=4, msg=stats)
        self.assertAlmostEqual(stats["percentiles"]["p99"], 110.0, places=4, msg=stats)

    def test_a_raster_with_no_valid_cell_gives_no_statistics_and_says_so(self):
        values = np.full((20, 20), np.nan, dtype=np.float32)
        values[0, :5] = np.inf
        path = self.raster("void_dsm", 0, values=values)
        stats = tool.read_geotiff(path, path.name, "dsm")["band_stats"][0]
        for key in ("min", "max", "mean", "std", "percentiles"):
            self.assertNotIn(key, stats)
        self.assertEqual(stats["sampled_pixels"], 0, stats)
        self.assertIn("NaN or infinite", stats.get("error", ""), stats)

    # --- a LAS and its LAZ twin whose names differ in letter case ----------------------
    def test_a_las_hides_its_laz_twin_whatever_the_letter_case(self):
        gps = tool.gps_seconds(dt.datetime(2024, 1, 18, 6, 0, 0), 600.0, 1000)
        write_cloud(self.root / "twin" / "Cloud.LAS", gps, 1)
        write_cloud(self.root / "twin" / "cloud.laz", gps, 1)
        result = self.project_in("twin")
        self.assertEqual(result["point_count_total"], 1000, result["files_present"])  # the old tool: 2000
        # a LAS that cannot be read does not hide its readable twin
        (self.root / "broken_twin").mkdir()
        (self.root / "broken_twin" / "Cloud.LAS").write_bytes(b"not a las file")
        write_cloud(self.root / "broken_twin" / "cloud.laz", gps, 1)
        self.assertEqual(self.project_in("broken_twin")["point_count_total"], 1000)

    def test_a_las_whose_points_cannot_be_read_hides_no_other_cloud_and_is_counted_nowhere(self):
        gps = tool.gps_seconds(dt.datetime(2024, 1, 18, 6), 600.0, 1000)
        # the whole header and three points: laspy reads the header, then fails on the points
        cut = write_cloud(self.root / "cut_laz" / "Cloud.LAS", gps, 1)
        cut.write_bytes(cut.read_bytes()[:327])
        write_cloud(self.root / "cut_laz" / "cloud.laz", gps, 1)
        result = self.project_in("cut_laz")
        clouds = {Path(c["path"]).name: c for c in result["point_clouds"]}
        self.assertTrue(clouds["Cloud.LAS"].get("error"), clouds["Cloud.LAS"])
        self.assertEqual((result["point_count_total"], result["flight_dates"]), (1000, ["2024-01-18"]), result)  # the old tool: the copy hidden, and no date
        # the same with two files of one kind whose names differ only in letter case
        cut = write_cloud(self.root / "cut_case" / "A.las", gps, 1)
        write_cloud(self.root / "cut_case" / "a.las", gps, 1)
        cut.write_bytes(cut.read_bytes()[:327])
        result = self.project_in("cut_case")
        self.assertTrue({Path(c["path"]).name: c.get("error") for c in result["point_clouds"]}["A.las"], result["point_clouds"])
        self.assertEqual((result["point_count_total"], result["flight_dates"]), (1000, ["2024-01-18"]), result)  # the old tool: a.las hidden, and no date
        # a whole LAS beside a cut LAZ copy: the LAS is counted once
        cut = write_cloud(self.root / "cut_copy" / "cloud.las", gps, 1)
        cut = write_cloud(self.root / "cut_copy" / "cloud.laz", gps, 1)
        cut.write_bytes(cut.read_bytes()[:375])
        result = self.project_in("cut_copy")
        self.assertEqual((result["point_count_total"], result["flight_dates"]), (1000, ["2024-01-18"]), result)

    def test_two_clouds_that_share_a_name_but_not_a_point_count_are_both_counted_and_said(self):
        gps = tool.gps_seconds(dt.datetime(2024, 1, 18, 6), 600.0, 5000)
        write_cloud(self.root / "namesake" / "A.las", gps, 1, count=3000)
        write_cloud(self.root / "namesake" / "a.laz", gps, 1, count=5000)  # another cloud under the same name
        result = self.project_in("namesake")
        self.assertEqual(result["point_count_total"], 8000, result["files_present"])  # the old tool: 3000, and no word
        self.assertIn("namesake/A.las and namesake/a.laz share a name but not a point count (3000 against 5000), so both are counted",
                      result["notes"], result["notes"])
        # a real copy, with the same count, is still one cloud and costs no words
        write_cloud(self.root / "copy" / "B.las", gps, 1)
        write_cloud(self.root / "copy" / "b.laz", gps, 1)
        result = self.project_in("copy")
        self.assertEqual((result["point_count_total"], [n for n in result["notes"] if "share a name" in n]), (1000, []), result)

    def test_two_las_files_differing_only_in_letter_case_are_one_cloud_only_when_they_agree(self):
        probe = self.root / "Probe"
        probe.write_bytes(b"")
        folded = (self.root / "probe").exists()
        probe.unlink()
        if folded:
            self.skipTest("this file system does not tell letter case apart")
        gps = tool.gps_seconds(dt.datetime(2024, 1, 18, 6, 0, 0), 600.0, 1000)
        write_cloud(self.root / "same" / "A.las", gps, 1)
        write_cloud(self.root / "same" / "a.las", gps, 1)
        self.assertEqual(self.project_in("same")["point_count_total"], 1000)  # the old tool: 2000
        write_cloud(self.root / "differ" / "A.las", gps, 1)
        write_cloud(self.root / "differ" / "a.las", gps, 1, count=500)  # another cloud: 500 points, a smaller patch
        self.assertEqual(self.project_in("differ")["point_count_total"], 1500)
        self.assertIn("differ/A.las and differ/a.las share a name but not a point count (1000 against 500), so both are counted",
                      self.project_in("differ")["notes"])
        # a file that is hidden is never called counted, whichever of the three it is
        gps = tool.gps_seconds(dt.datetime(2024, 1, 18, 6, 0, 0), 600.0, 2000)
        for folder, counts, total, said in (
                ("hidden_laz", {"A.las": 1000, "a.las": 2000, "a.laz": 1000}, 3000, ("A.las", "a.las", 1000, 2000)),
                ("hidden_las", {"A.las": 1000, "a.las": 1000, "a.laz": 500}, 1500, ("A.las", "a.laz", 1000, 500))):
            for name, count in counts.items():
                write_cloud(self.root / folder / name, gps, 1, count=count)
            result = self.project_in(folder)
            self.assertEqual(result["point_count_total"], total, result["files_present"])
            self.assertEqual([n for n in result["notes"] if "share a name" in n], [
                "%s/%s and %s/%s share a name but not a point count (%d against %d), so both are counted" % (
                    folder, said[0], folder, said[1], said[2], said[3])], result["notes"])

    def test_two_clouds_under_one_name_are_both_counted_and_said_however_their_files_differ(self):
        # point clouds on a line of 0.1 m steps, so their stored bounds are exact: min x is E0 plus the shift
        def cloud(folder, name, shift=0.0, count=1000, scale=0.01):
            tool.write_synthetic_las(self.root / folder / name, E0 + shift + 0.1 * np.arange(count),
                                     np.full(count, N_TOP - 100.0), np.full(count, 100.0), [scale] * 3, [E0, N_TOP - 100.0, 0.0])

        # two LAS files, and two LAZ files, under one name: 8000 points, and a word, as the .las and .laz pair gets
        for kind in ("las", "laz"):
            folder = "same_kind_" + kind
            cloud(folder, "A." + kind, count=3000)
            cloud(folder, "a." + kind, count=5000)
            result = self.project_in(folder)
            self.assertEqual(result["point_count_total"], 8000, result["files_present"])  # 8000 before too, and no word
            self.assertIn("%s/A.%s and %s/a.%s share a name but not a point count (3000 against 5000), so both are counted" % (
                folder, kind, folder, kind), result["notes"], result["notes"])
        # a .las and a .laz of 1000 points each over patches 5 km apart are two clouds: 2000 points, and a word
        cloud("apart", "A.las")
        cloud("apart", "a.laz", shift=5000.0)
        result = self.project_in("apart")
        self.assertEqual(result["point_count_total"], 2000, result["files_present"])  # the last round: 1000, and no word
        self.assertIn("apart/A.las and apart/a.laz share a name and a point count (1000) but not bounds, so both are counted", result["notes"], result["notes"])
        # two files of one kind equally far apart are said too
        cloud("apart_kind", "A.las")
        cloud("apart_kind", "a.las", shift=5000.0)
        self.assertIn("apart_kind/A.las and apart_kind/a.las share a name and a point count (1000) but not bounds, so both are counted",
                      self.project_in("apart_kind")["notes"])
        # a copy whose bounds are rounded by one step of its scale is one cloud: 1000 points, no words
        cloud("rounded", "A.las")
        cloud("rounded", "a.laz", shift=0.01)
        result = self.project_in("rounded")
        self.assertEqual((result["point_count_total"], [n for n in result["notes"] if "share a name" in n]), (1000, []), result)
        # five steps of that scale apart is another cloud; with a coarser scale it is within the tolerance again
        cloud("steps", "A.las")
        cloud("steps", "a.laz", shift=0.05)
        self.assertEqual(self.project_in("steps")["point_count_total"], 2000)
        cloud("coarse", "A.las", scale=0.1)
        cloud("coarse", "a.laz", shift=0.05, scale=0.1)
        result = self.project_in("coarse")
        self.assertEqual((result["point_count_total"], [n for n in result["notes"] if "share a name" in n]), (1000, []), result)
        first = {"scale": [0.01, 0.01, 0.01], "bounds": {"min": [250000.0, 3500000.0, 100.0], "max": [250009.9, 3500000.0, 100.0]}}
        for shift, scale, agree in ((0.01, 0.01, True), (0.0100001, 0.01, False), (0.05, 0.1, True), (0.2, 0.1, False), (5000.0, 0.1, False)):
            second = {"scale": [scale] * 3, "bounds": {"min": [250000.0 + shift, 3500000.0, 100.0], "max": [250009.9 + shift, 3500000.0, 100.0]}}
            self.assertIs(tool.bounds_agree(first, second), agree, (shift, scale))  # one centimetre, or the coarser scale when that is larger
        # each axis goes by its own scale: heights in whole meters loosen the heights only
        first["scale"] = [0.01, 0.01, 1.0]
        for axis, agree in ((0, False), (1, False), (2, True)):
            low, high = [250000.0, 3500000.0, 100.0], [250009.9, 3500000.0, 100.0]
            low[axis], high[axis] = low[axis] + 0.5, high[axis] + 0.5
            second = {"scale": [0.01, 0.01, 1.0], "bounds": {"min": low, "max": high}}
            self.assertIs(tool.bounds_agree(first, second), agree, axis)

    # --- a ground model from another date ------------------------------------------------
    def test_a_dtm_from_another_date_gives_a_canopy_and_one_note_naming_both_files_and_dates(self):
        dsm, dtm = crown_tile()
        self.tile("dated", "dsm_2022-04-10", dsm)
        self.tile("dated", "dtm_2021-03-10", dtm)
        result = self.project_in("dated")
        self.assertEqual(self.names(result), [("dsm_2022-04-10.tif", "dtm_2021-03-10.tif")], result["dsm_dtm_pairs"])
        self.assertAlmostEqual(result["dsm_dtm_pairs"][0]["chm_m"]["max"], 10, places=5)
        said = [n for n in result["notes"] if "dsm_2022-04-10.tif" in n and "dtm_2021-03-10.tif" in n
                and "2022-04-10" in n and "2021-03-10" in n and "another date" in n]
        self.assertEqual(len(said), 1, result["notes"])  # the old tool: no word at all
        # one date: no note
        self.tile("one_date", "dsm_2022-04-10", dsm)
        self.tile("one_date", "dtm_2022-04-10", dtm)
        self.assertEqual(self.project_in("one_date")["notes"], [])

    def test_month_first_dates_in_file_names_are_read_and_used_for_pairing(self):
        self.assertEqual(tool.name_dates("x/dsm_12-24-2021.tif"), {"2021-12-24"})
        self.assertEqual(tool.name_dates("dtm_12_24_2021.tif"), {"2021-12-24"})
        self.assertEqual(tool.name_dates("dtm_2021-12-24.tif"), {"2021-12-24"})
        self.assertEqual(tool.name_dates("dtm_20211224.tif"), {"2021-12-24"})
        self.assertEqual(tool.name_dates("dtm_12-24_2021.tif"), set())  # two separators: not a date
        self.assertEqual(tool.name_dates("dtm_24-12-2021.tif"), set())  # day first is no month 24
        dsm, dtm = crown_tile()
        self.tile("month_first", "dsm_12-24-2021", dsm)
        self.tile("month_first", "dtm_12_24_2021", dtm)
        self.tile("month_first", "dtm_03_10_2021", dtm - 2.0)  # another flight's terrain, 2 m lower
        result = self.project_in("month_first")
        # the old tool read neither date, found the two DTMs level and gave no canopy
        self.assertEqual(self.names(result), [("dsm_12-24-2021.tif", "dtm_12_24_2021.tif")], result["dsm_dtm_unpaired"])
        self.assertAlmostEqual(result["dsm_dtm_pairs"][0]["chm_m"]["max"], 10, places=5)
        self.assertFalse([n for n in result["notes"] if "another date" in n], result["notes"])
        self.tile("month_first_other", "dsm_12-24-2021", dsm)
        self.tile("month_first_other", "dtm_03_10_2021", dtm)
        notes = self.project_in("month_first_other")["notes"]
        self.assertTrue(any("2021-12-24" in n and "2021-03-10" in n and "dtm_03_10_2021.tif" in n for n in notes), notes)

    def test_year_first_dates_in_file_names_win_and_no_year_out_of_range_is_taken(self):
        self.assertEqual(tool.name_dates("x/dsm_2022_04_10_1030.tif"), {"2022-04-10"}, tool.name_dates("x/dsm_2022_04_10_1030.tif"))  # the old tool: 1030-04-10
        self.assertEqual(tool.name_dates("x/dsm_2022_04_10.tif"), {"2022-04-10"})  # the old tool: none
        self.assertEqual(tool.name_dates("plot-03-05-2022-04-10-dsm.tif"), set(), tool.name_dates("plot-03-05-2022-04-10-dsm.tif"))  # two readings, March 5 and April 10; the last round: 2022-04-10
        self.assertEqual(tool.name_dates("dsm_13-12-2021-03-10.tif"), {"2021-03-10"})  # the old tool: none
        self.assertEqual(tool.name_dates("dsm_02-30-2021-04-10.tif"), {"2021-04-10"})
        self.assertEqual(tool.name_dates("dsm_2021-12-24_export_2022-01-20.tif"), {"2021-12-24", "2022-01-20"})  # a flight date and an export date
        this_year = dt.date.today().year
        self.assertEqual(tool.name_dates("dsm_01-02-0001.tif"), set())  # the old tool: 0001-01-02
        self.assertEqual(tool.name_dates("dsm_1989-12-31.tif"), set())  # the old tool: 1989-12-31
        self.assertEqual(tool.name_dates("dsm_1990-01-01.tif"), {"1990-01-01"})
        self.assertEqual(tool.name_dates("dsm_%d-01-01.tif" % (this_year + 1)), {"%d-01-01" % (this_year + 1)})
        self.assertEqual(tool.name_dates("dsm_%d-01-01.tif" % (this_year + 2)), set())  # the old tool: the date
        # a name with a year-first date and another day, month first, can be read two ways
        self.assertEqual(tool.name_dates("ortho_2021-03-10_mosaic-05-06-2021.tif"), set())
        self.assertEqual(tool.name_dates("ortho_2021-03-10_mosaic-03-10-2021.tif"), {"2021-03-10"})
        # so a DSM with a time in its name pairs with the DTM of its own date
        dsm, dtm = crown_tile()
        self.tile("timed_names", "dsm_2022_04_10_1030", dsm)
        self.tile("timed_names", "dtm_2022_04_10_1415", dtm)
        self.tile("timed_names", "dtm_2021_03_10_1415", dtm - 2.0)  # another flight's terrain, 2 m lower
        result = self.project_in("timed_names")
        self.assertEqual(self.names(result), [("dsm_2022_04_10_1030.tif", "dtm_2022_04_10_1415.tif")], result["dsm_dtm_unpaired"])  # the old tool: no canopy, the three level
        self.assertAlmostEqual(result["dsm_dtm_pairs"][0]["chm_m"]["max"], 10, places=5)

    def test_only_a_real_date_in_a_name_uses_up_its_part_of_the_name(self):
        # 2021-14-30 is no calendar date and 2028-01-01 is out of range, so neither hides the month-first date beside it
        for name, date in (("dsm_03-10-2021-14-30.tif", "2021-03-10"), ("dsm_03_10_2021_14_30.tif", "2021-03-10"),
                           ("dtm_03-10-2021-14-30_v2.tif", "2021-03-10"), ("dsm_12-31-2023-23-59.tif", "2023-12-31"),
                           ("dsm_2028-01-01_03-10-2021.tif", "2021-03-10")):
            self.assertEqual(tool.name_dates(name), {date}, (name, tool.name_dates(name)))  # the last round: no date from any of them
        # a real month-first date sharing its digits with a real year-first one is another way to read the name
        for name in ("dsm_03-10-2021-04-10.tif", "plot-03-05-2022-04-10-dsm.tif", "dsm_03_10_2021_04_10.tif"):
            self.assertEqual(tool.name_dates(name), set(), (name, tool.name_dates(name)))  # the last round: 2021-04-10, 2022-04-10
        # the same day both ways is one reading
        self.assertEqual(tool.name_dates("ortho_2021-03-10_mosaic-03-10-2021.tif"), {"2021-03-10"})
        # so a DSM with a month-first date and a time in its name pairs with the DTM of its own date
        dsm, dtm = crown_tile()
        self.tile("timed_month_first", "dsm_03-10-2021-14-30", dsm)
        self.tile("timed_month_first", "dtm_2021-03-10", dtm)
        self.tile("timed_month_first", "dtm_2021-12-24", dtm)
        pairs = self.project_in("timed_month_first")["dsm_dtm_pairs"]
        self.assertEqual(self.names({"dsm_dtm_pairs": pairs}), [("dsm_03-10-2021-14-30.tif", "dtm_2021-03-10.tif")], pairs)  # the last round: no pair, so no canopy model
        self.assertAlmostEqual(pairs[0]["chm_m"]["max"], 10, places=5)

    def test_a_date_and_time_in_one_run_of_digits_give_the_date(self):
        self.assertEqual(tool.name_dates("DJI_20240118123045_0001_DSM.tif"), {"2024-01-18"})  # the last round: no date
        self.assertEqual(tool.name_dates("dsm_202103101430.tif"), {"2021-03-10"})  # YYYYMMDDHHMM, twelve digits
        self.assertEqual(tool.name_dates("dsm_2021031014.tif"), set())  # ten digits are no date
        for name in ("DJI_20240118246045_DSM.tif", "dsm_202103102460.tif",  # an impossible hour
                     "DJI_20240118126045_DSM.tif", "dsm_202103101260.tif",  # minute
                     "DJI_20240118123060_DSM.tif",  # second
                     "DJI_20240230123045_DSM.tif",  # February 30
                     "DJI_202401181230456_DSM.tif"):  # fifteen digits
            self.assertEqual(tool.name_dates(name), set(), (name, tool.name_dates(name)))
        # eight digits alone are a date, as before
        self.assertEqual(tool.name_dates("dsm_20210310.tif"), {"2021-03-10"})
        # a compact date with its time, and another day month first: two readings, no date
        self.assertEqual(tool.name_dates("DJI_20240118123045_03-10-2021.tif"), set())
        # and a DSM so named pairs with the DTM of its own date
        dsm, dtm = crown_tile()
        self.tile("compact_name", "DJI_20240118123045_0001_DSM", dsm)
        self.tile("compact_name", "dtm_2024-01-18", dtm)
        self.tile("compact_name", "dtm_2021-03-10", dtm - 2.0)  # another flight's terrain, 2 m lower
        pairs = self.project_in("compact_name")["dsm_dtm_pairs"]
        self.assertEqual([(Path(p["dsm"]).name, Path(p["dtm"]).name) for p in pairs],
                         [("DJI_20240118123045_0001_DSM.tif", "dtm_2024-01-18.tif")], pairs)  # the last round: no pair, so no canopy model
        self.assertAlmostEqual(pairs[0]["chm_m"]["max"], 10, places=5)

    # --- too many reasons -------------------------------------------------------------
    def test_five_flights_in_five_coordinate_systems_give_five_canopies_and_no_reasons(self):
        dsm, dtm = crown_tile()
        for zone in range(31, 36):  # five UTM zones over the same synthetic numbers
            self.tile("five", "flight%d_dsm" % zone, dsm, crs="EPSG:326%d" % zone)
            self.tile("five", "flight%d_dtm" % zone, dtm, crs="EPSG:326%d" % zone)
        result = self.project_in("five")
        self.assertEqual(sorted(self.names(result)),
                         [("flight%d_dsm.tif" % z, "flight%d_dtm.tif" % z) for z in range(31, 36)], result["dsm_dtm_pairs"])
        for pair in result["dsm_dtm_pairs"]:
            self.assertAlmostEqual(pair["chm_m"]["max"], 10, places=5, msg=pair)
        self.assertEqual(result["dsm_dtm_unpaired"], [])  # the old tool: twenty reasons
        self.assertEqual((result["notes"], result["errors"]), ([], []))

    def test_a_dsm_with_no_canopy_gives_each_reason_once(self):
        dsm, dtm = crown_tile()
        self.tile("alone", "demo_dsm", dsm)
        for zone in (32, 33, 34):
            self.tile("alone", "zone%d_dtm" % zone, dtm, crs="EPSG:326%d" % zone)
        self.tile("alone", "navd_dtm", dtm, crs="EPSG:32631+5703")
        result = self.project_in("alone")
        self.assertEqual(result["dsm_dtm_pairs"], [])
        self.assertEqual(sorted(Path(u["dtm"]).name for u in result["dsm_dtm_unpaired"]),
                         ["navd_dtm.tif", "zone32_dtm.tif", "zone33_dtm.tif", "zone34_dtm.tif"], result["dsm_dtm_unpaired"])
        crs = [n for n in result["notes"] if "CRS differ" in n]
        self.assertEqual(len(crs), 1, result["notes"])  # the old tool: three
        for name in ("demo_dsm.tif", "zone32_dtm.tif", "zone33_dtm.tif", "zone34_dtm.tif"):
            self.assertIn(name, crs[0])
        self.assertEqual(len([n for n in result["notes"] if "states none" in n and "navd_dtm.tif" in n]), 1, result["notes"])
        self.assertEqual(len(result["notes"]), 2, result["notes"])
        self.assertEqual(len(result["errors"]), 2, result["errors"])

    # --- a cloud with both kinds of GPS time ------------------------------------------
    def test_first_week_times_beside_standard_times_are_left_out_of_the_date_and_their_share_noted(self):
        week_time = np.linspace(3_600.0, 7_200.0, 250)  # 250 of 1000: inside the first GPS week
        standard = tool.gps_seconds(dt.datetime(2024, 1, 18, 6, 0, 0), 600.0, 750)
        path = write_cloud(self.root / "mixed" / "cloud.las", np.concatenate([week_time, standard]), 1)
        pc = tool.read_las(path, "mixed/cloud.las", 5000)  # every point kept: the share is exact
        self.assertEqual(pc["flight_dates_gps"], ["2024-01-18"], pc)  # the old tool: 1980-01-06 and 2024-01-18
        self.assertEqual(pc["gps_time_type"], "standard GPS time")
        self.assertEqual(pc.get("gps_time_first_week_share"), 0.25, pc)
        self.assertIn("25% of the valid GPS times", pc.get("gps_time_note", ""), pc)
        result = self.project_in("mixed")
        self.assertEqual(result["flight_dates"], ["2024-01-18"], result["flight_dates"])
        self.assertFalse([d for d in result["flight_dates_gps_utc"] if d.startswith("1980")], result["flight_dates_gps_utc"])
        self.assertTrue(any("mixed/cloud.las" in n and "first GPS week" in n for n in result["notes"]), result["notes"])
        # standard times alone: no share and no word of week time; the one note is the caution about Unix time
        pc = tool.read_las(write_cloud(self.root / "plain" / "cloud.las", standard, 1, count=750), "plain/cloud.las", 5000)
        self.assertNotIn("gps_time_first_week_share", pc)
        self.assertNotIn("first GPS week", pc.get("gps_time_note", ""), pc)
        self.assertIn("Unix time", pc.get("gps_time_note", ""), pc)

    # --- hectares when a DSM has no canopy ----------------------------------------------
    def test_a_dsm_with_no_canopy_gives_the_hectares_of_its_own_valid_ground(self):
        dsm, dtm = crown_tile()
        mask = np.full(dsm.shape, 255, dtype="uint8")
        mask[90:] = 0  # the flight stops short of its last ten rows: 9000 cells of ground, 0.90 ha
        (self.root / "edge").mkdir()
        write_raster(self.root / "edge" / "demo_dsm.tif", 0, values=dsm, transform=from_origin(E0, N_TOP, 1, 1), mask=mask)
        self.tile("edge", "next_field_dtm", dtm, x0=E0 + 99)  # one column in common, 1 percent of the DSM
        result = self.project_in("edge")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        self.assertEqual([u["dtm"] for u in result["dsm_dtm_unpaired"]], ["edge/next_field_dtm.tif"], result["notes"])
        self.assertIn("shares only 1%", result["notes"][0], result["notes"])
        self.assertAlmostEqual(result["area_hectares"], 0.90, places=6, msg=result["area_method"])  # the old tool: 1.99 ha
        self.assertEqual(result["area_method"], "DSM's own valid ground (no canopy height model)")

    def test_several_dsms_with_no_canopy_give_the_box_around_the_dsms_only(self):
        dsm, dtm = crown_tile()
        for name, x0, values in (("here_dsm", E0, dsm), ("here_dtm", E0 + 99, dtm),
                                 ("there_dsm", E0 + 200, dsm), ("there_dtm", E0 + 299, dtm)):
            self.tile("two_flights", name, values, x0=x0)
        result = self.project_in("two_flights")
        self.assertEqual(result["dsm_dtm_pairs"], [], result["dsm_dtm_pairs"])
        self.assertAlmostEqual(result["area_hectares"], 3.00, places=6, msg=result["area_method"])  # the old tool: 3.99 ha
        self.assertEqual(result["area_method"], "approximate (DSM bounding-box rectangle)")
        # without a DSM nothing changes
        self.tile("dtm_only", "demo_dtm", dtm)
        alone = self.project_in("dtm_only")
        self.assertEqual((alone["area_hectares"], alone["area_method"]),
                         (1.0, "approximate (raster bounding-box rectangle)"), alone["area_method"])

    METRE_WKT = 'PROJCS["Synthetic UTM",UNIT["metre",1],AUTHORITY["EPSG","32631"]]'  # a unit clause, so pyproj is not needed

    def metre_cloud(self, folder, side=20):
        """A cloud over a 100 x `side` m patch south of the tile's top edge, in metres by its own unit clause."""
        from laspy.vlrs.known import WktCoordinateSystemVlr
        x = np.tile(np.linspace(E0, E0 + 100, 50), side)
        y = np.repeat(np.linspace(N_TOP - float(side), N_TOP, side), 50)
        tool.write_synthetic_las(self.root / folder / "cloud.las", x, y, np.full(x.size, 100.0), [.01, .01, .01],
                                 [E0, N_TOP - float(side), 0], [WktCoordinateSystemVlr(self.METRE_WKT)])

    def test_a_dsm_whose_ground_cannot_be_measured_gives_way_to_the_point_clouds_box(self):
        dsm, dtm = crown_tile()
        self.tile("void_cloud", "demo_dsm", np.full(dsm.shape, np.nan, dtype=np.float32))
        self.metre_cloud("void_cloud")  # its box is 100 x 20 m: 0.20 ha
        result = self.project_in("void_cloud")
        self.assertAlmostEqual(result["area_hectares"], 0.20, places=6, msg=result["area_method"])  # the old tool: none
        self.assertEqual(result["area_method"], "approximate (point cloud bounding-box rectangle); the DSM was passed over: void_cloud/demo_dsm.tif has no valid sampled cell")
        self.tile("no_unit_cloud", "demo_dsm", dsm, crs=None)
        self.metre_cloud("no_unit_cloud")
        result = self.project_in("no_unit_cloud")
        self.assertAlmostEqual(result["area_hectares"], 0.20, places=6, msg=result["area_method"])  # the old tool: none
        self.assertEqual(result["area_method"], "approximate (point cloud bounding-box rectangle); the DSM was passed over: "
                         "no_unit_cloud/demo_dsm.tif states no known ground unit, so its valid ground has no hectares")
        # a DSM that can be measured keeps its own ground beside a cloud four times its size
        from laspy.vlrs.known import WktCoordinateSystemVlr
        self.tile("measured_cloud", "demo_dsm", dsm)
        x, y = np.tile(np.linspace(E0, E0 + 200, 20), 20), np.repeat(np.linspace(N_TOP - 200.0, N_TOP, 20), 20)
        tool.write_synthetic_las(self.root / "measured_cloud" / "cloud.las", x, y, np.full(400, 100.0), [.01, .01, .01],
                                 [E0, N_TOP - 200.0, 0], [WktCoordinateSystemVlr(self.METRE_WKT)])
        result = self.project_in("measured_cloud")
        self.assertEqual((result["area_hectares"], result["area_method"]), (1.0, "DSM's own valid ground (no canopy height model)"), result["area_method"])

    def test_several_dsms_whose_ground_cannot_be_measured_give_way_to_the_point_clouds_box(self):
        dsm, dtm = crown_tile()
        for name in ("a_dsm", "b_dsm"):
            self.tile("two_no_unit", name, dsm, crs=None)
        self.metre_cloud("two_no_unit")
        result = self.project_in("two_no_unit")
        self.assertAlmostEqual(result["area_hectares"], 0.20, places=6, msg=result["area_method"])  # the old tool: none
        self.assertEqual(result["area_method"], "approximate (point cloud bounding-box rectangle); the DSMs were passed over, because their bounds do not share a known CRS")
        # without the cloud the reason stays, and an orthomosaic's box is never taken in its place
        write_raster(self.root / "two_no_unit" / "orthomosaic.tif", 1, crs="EPSG:32631", transform=from_origin(E0, N_TOP, 1, 1))
        (self.root / "two_no_unit" / "cloud.las").unlink()
        result = self.project_in("two_no_unit")
        self.assertIsNone(result["area_hectares"], result["area_method"])
        self.assertEqual(result["area_method"], "none (DSM bounds do not share a known CRS)")
        # a cloud that states no unit either adds nothing, and both reasons are given
        self.tile("no_unit_anything", "demo_dsm", dsm, crs=None)
        write_cloud(self.root / "no_unit_anything" / "cloud.las", tool.gps_seconds(dt.datetime(2024, 1, 18, 6), 600.0, 1000), 1)
        result = self.project_in("no_unit_anything")
        self.assertIsNone(result["area_hectares"], result["area_method"])
        self.assertEqual(result["area_method"], "none (point cloud bounds do not share a known linear unit); the DSM was passed over: "
                         "no_unit_anything/demo_dsm.tif states no known ground unit, so its valid ground has no hectares")

    def test_a_dsm_whose_valid_ground_cannot_be_measured_gives_no_hectares_and_the_reason(self):
        dsm, dtm = crown_tile()
        self.tile("void", "demo_dsm", np.full(dsm.shape, np.nan, dtype=np.float32))
        self.tile("void", "next_field_dtm", dtm, x0=E0 + 99)
        result = self.project_in("void")
        self.assertIsNone(result["area_hectares"], result["area_method"])  # the old tool: 1.99 ha
        self.assertIn("demo_dsm.tif has no valid sampled cell", result["area_method"])
        self.tile("no_unit", "demo_dsm", dsm, crs=None)
        self.tile("no_unit", "demo_dtm", dtm, crs=None)
        result = self.project_in("no_unit")
        self.assertIsNone(result["area_hectares"], result["area_method"])
        self.assertIn("demo_dsm.tif states no known ground unit", result["area_method"])


if __name__ == "__main__":
    unittest.main()
