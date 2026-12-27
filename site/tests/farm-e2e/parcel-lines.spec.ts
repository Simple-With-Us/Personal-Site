import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

type Outline = { name: string; x: number; y: number; outline: [number, number][][] };

// These are the frozen sampling footprints, independent of the displayed layer.
// Check every corner so a new export cannot omit or repeat the registration.
test("the six county parcel lines are registered once in the photo grid", async ({ page }) => {
  const file = new URL("../../../farm/data/canopy-footprints.json", import.meta.url);
  const coverage: Outline[] = JSON.parse(readFileSync(file, "utf8"));
  const west = (x: number) => Math.round(x * 10 - 30) / 10;
  const north = (y: number) => Math.round(y * 10 - 45) / 10;
  expect(coverage).toHaveLength(6);
  await page.goto("/");
  const displayed = await page.evaluate(() => globalThis.eval("D.tracts"));
  expect(displayed).toEqual(coverage.map(t => ({
    n: t.name, x: west(t.x), y: north(t.y),
    r: t.outline.map(ring => ring.map(([x, y]) => [west(x), north(y)])),
  })));
  expect(displayed[4].r[0][4]).toEqual([366.1, 1215.2]);
});
