"""Build the three dated base layers outside the source tree.

Usage: python3 prepare_photos.py PHOTOS.json OUT_FOLDER

The input is the photo list accepted by pack.py.  Only the operator preparing
these optional assets needs Pillow.  The raw JPEG pieces stay byte-for-byte
identical.  The overview is for orientation only.
"""

import base64
import hashlib
import io
import json
import math
import sys
from pathlib import Path

from PIL import Image


def emit(folder, data, extension):
    digest = hashlib.sha256(data).hexdigest()
    filename = f"{digest}.{extension}"
    destination = folder / filename
    if destination.exists():
        if destination.read_bytes() != data:
            raise ValueError(f"Existing photo does not match {filename}")
    else:
        with destination.open("xb") as stream:
            stream.write(data)
    return "photos/base/" + filename


def valid_number(number):
    return type(number) in (float, int) and math.isfinite(number)


def prepare_one(photo, folder):
    tiles = photo["tiles"]
    if not 1 <= len(tiles) <= 128:
        raise ValueError("Invalid tile count")
    for t in tiles:
        if not all(valid_number(t[k]) for k in ("x", "y", "w", "h")):
            raise ValueError("Invalid photo bounds")
        if min(t["x"], t["y"]) < 0 or min(t["w"], t["h"]) <= 0:
            raise ValueError("Invalid tile size or origin")
    width = max(t["x"] + t["w"] for t in tiles)
    height = max(t["y"] + t["h"] for t in tiles)
    if not (2016 <= width <= 2018 and 1880 <= height <= 1882):
        raise ValueError("Unexpected base layer extent")

    # Use common pixel edges so adjacent pieces meet exactly after reduction.
    scale = 1600 / width
    canvas = Image.new("RGB", (1600, round(height * scale)), (32, 38, 31))
    overview_area = 0
    pieces, boxes = [], []
    for t in tiles:
        tile = {k: t[k] for k in ("x", "y", "w", "h")}
        x, y = t["x"], t["y"]
        left, top, right, bottom = [
            round(v * scale) for v in (x, y, x + t["w"], y + t["h"])
        ]
        if right <= left or bottom <= top:
            raise ValueError("Tile is narrower than one overview pixel")
        if any(left < r and right > l and top < b and bottom > a for l, a, r, b in boxes):
            raise ValueError("Overlapping tiles in base layer")
        boxes.append((left, top, right, bottom))
        overview_area += (right - left) * (bottom - top)
        data = base64.b64decode(t["d"], validate=True)
        with Image.open(io.BytesIO(data), formats=["JPEG"]) as image:
            if image.width > 4096 or image.height > 4096:
                raise ValueError("Oversized base photo tile")
            if image.getexif() or image.info.get("xmp") or image.info.get("comment"):
                raise ValueError("Unexpected metadata in base photo")
            if abs(image.width * t["h"] / t["w"] - image.height) > 1:
                raise ValueError("Tile proportions do not match its bounds")
            part = image.convert("RGB").resize((right-left, bottom-top), Image.Resampling.LANCZOS)
            canvas.paste(part, (left, top))
        tile["src"] = emit(folder, data, "jpg")
        pieces.append(tile)
    if overview_area != canvas.width * canvas.height:
        raise ValueError("The base layer has missing tiles")
    preview = io.BytesIO()
    canvas.save(preview, format="WEBP", quality=86, method=5)
    return {
        "id": photo["id"], "name": photo["name"], "tiles": pieces,
        "overview": {"src": emit(folder, preview.getvalue(), "webp"), "w": width, "h": height},
    }


def prepare(photos, out):
    if len(photos) != 3 or {p["id"] for p in photos} != {"dec", "feb", "jan"}:
        raise ValueError("Expected the three distinct base photo dates")
    folder = out / "photos" / "base"
    folder.mkdir(parents=True, exist_ok=True)
    return [prepare_one(photo, folder) for photo in photos]


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit(__doc__)
    source, output = map(Path, sys.argv[1:])
    if Path(__file__).resolve().parents[1] in (output.resolve(), *output.resolve().parents):
        raise SystemExit("Choose an output folder outside the source tree")
    if output.exists() and (not output.is_dir() or any(output.iterdir())):
        raise SystemExit("Use a new or empty output folder")
    manifest = prepare(json.loads(source.read_text(encoding="utf-8")), output)
    with (output / "photos.json").open("x", encoding="utf-8") as file:
        json.dump(manifest, file, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        file.write("\n")
