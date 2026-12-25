"""Exercise the optional photo preparation process on synthetic color tiles."""
import base64
import hashlib
import io
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

from PIL import Image


TOOL = Path(__file__).resolve().parents[1] / "farm" / "prepare_photos.py"


def solid(color, **options):
    source = io.BytesIO()
    Image.new("RGB", (252, 470), color).save(source, "JPEG", **options)
    return base64.b64encode(source.getvalue()).decode("ascii")


class PhotoPreparation(unittest.TestCase):
    def setUp(self):
        directory = tempfile.TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.root = Path(directory.name)
        self.output = self.root / "built"
        left, right = solid("red"), solid("blue")
        self.photos = [
            {"id": day, "name": day, "tiles": [
                {"x": 0, "y": 0, "w": 1008, "h": 1880, "d": left},
                {"x": 1008, "y": 0, "w": 1008, "h": 1880, "d": right}
            ]} for day in ("dec", "feb", "jan")
        ]

    def build(self):
        source = self.root / "images.json"
        source.write_text(json.dumps(self.photos), encoding="utf-8")
        return subprocess.run(
            [sys.executable, "-IB", str(TOOL), str(source), str(self.output)],
            text=True, capture_output=True, check=False,
        )

    def assert_rejected(self, reason):
        result = self.build()
        self.assertNotEqual(result.returncode, 0)
        self.assertIn(reason, result.stderr)
        self.assertFalse((self.output / "photos.json").exists())

    def test_exact_pieces_shared_across_three_dates(self):
        result = self.build()
        self.assertEqual(result.returncode, 0, result.stderr)
        manifest = self.output / "photos.json"
        raw = manifest.read_bytes()
        new = json.loads(raw)
        self.assertEqual([p["id"] for p in new], ["dec", "feb", "jan"])
        self.assertEqual(len(list((self.output / "photos/base").iterdir())), 3)
        for old, entry in zip(self.photos, new):
            self.assertEqual(len(entry["tiles"]), 2)
            for original, tile in zip(old["tiles"], entry["tiles"]):
                data = base64.b64decode(original["d"])
                self.assertEqual(tile["src"], f"photos/base/{hashlib.sha256(data).hexdigest()}.jpg")
                self.assertEqual((self.output / tile["src"]).read_bytes(), data)
                self.assertNotIn("d", tile)
                self.assertEqual([tile[k] for k in "xywh"], [original[k] for k in "xywh"])
            with Image.open(self.output / entry["overview"]["src"]) as image:
                self.assertEqual(image.width, 1600)
                self.assertGreater(image.getpixel((795, 25))[0], 220)
                self.assertGreater(image.getpixel((805, 25))[2], 220)
                # Chroma subsampling blends neighboring colors at the seam.
                for x, channel in ((799, 0), (800, 2)):
                    color = image.getpixel((x, 25))
                    self.assertGreater(color[channel], color[2 - channel])
        self.assertNotEqual(self.build().returncode, 0)
        self.assertEqual(manifest.read_bytes(), raw)

    def test_duplicate_date(self):
        self.photos[0]["id"] = "feb"
        self.assert_rejected("distinct base photo dates")

    def test_overlap(self):
        self.photos[0]["tiles"][0]["w"] += 2
        self.assert_rejected("Overlapping tiles")

    def test_missing_strip(self):
        self.photos[0]["tiles"][0]["w"] -= 2
        self.assert_rejected("missing tiles")

    def test_outside_frame(self):
        self.photos[0]["tiles"][0]["y"] = -1
        self.assert_rejected("Invalid tile size or origin")

    def test_invalid_bounds(self):
        self.photos[0]["tiles"][0]["x"] = float("nan")
        self.assert_rejected("Invalid photo bounds")

    def test_invalid_image(self):
        self.photos[0]["tiles"][0]["d"] = "bm90IGEgcGhvdG8="
        self.assert_rejected("cannot identify image")

    def test_private_metadata(self):
        exif = Image.Exif()
        exif[0x010E] = "Synthetic example"
        self.photos[0]["tiles"][0]["d"] = solid("red", exif=exif)
        self.assert_rejected("Unexpected metadata")


if __name__ == "__main__":
    unittest.main()
