// Made-up canopy height pictures for the farm map's specs.  The real pictures
// stay on the server beside the photos and never enter this repository, so the
// specs draw their own: the same 2016 by 1880 frame, one gray per meter whose
// value is 25 times the range number.  Every pixel is "no tested height" except
// a block in the middle of the frame, which steps through the eight ranges in
// 64 meter squares.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { crc32, deflateSync } from "node:zlib";

export const WIDTH = 2016;
export const HEIGHT = 1880;

function chunk(type, body) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(body.length);
  const typed = Buffer.concat([Buffer.from(type, "ascii"), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed) >>> 0);
  return Buffer.concat([length, typed, crc]);
}

// An 8-bit grayscale PNG with no interlacing, which is all the map reads.
export function grayPng(width, height, value) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) raw[y * (width + 1) + 1 + x] = value(x, y);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

// Writes heights/<date>.png for every date the committed canopy.json names.
export function writeHeights(folder, dates) {
  mkdirSync(folder, { recursive: true });
  dates.forEach((id, n) => {
    writeFileSync(
      join(folder, `${id}.png`),
      grayPng(WIDTH, HEIGHT, (x, y) => {
        const inBlock = x >= 600 && x < 1400 && y >= 500 && y < 1300;
        return inBlock ? 25 * (1 + ((x >> 6) + (y >> 6) + n) % 8) : 0;
      }),
    );
  });
}
