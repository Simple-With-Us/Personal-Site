import { expect, test, type Page } from "@playwright/test";

// The canopy height layer of the Tree Farm Analysis map.  It reads one picture
// per date from heights/ on the server.  build.mjs puts made-up pictures there,
// so every number below comes from those pictures and from the committed
// farm/data/canopy.json.

// The date list of the top bar, which also holds the height dates.
const DATES = 'select[data-s="ov"]';

// A name from the page's own script.  That script is a classic script, so its
// top-level names are in the page's global scope but not on window; each
// evaluate below starts with:  const g = (name) => (0, eval)(name);

// A fault in the page's script fails the test that was running.
function faultsOf(page: Page) {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  return faults;
}

async function pickDate(page: Page, id: string) {
  await page.locator(DATES).first().selectOption(id);
}

test("the height dates are listed and the layer starts off", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  const labels = await page.locator(DATES).first().locator("option").allTextContents();
  expect(labels.some((label) => label.includes("canopy heights, Winter 2017"))).toBe(true);
  expect(labels.some((label) => label.includes("canopy heights, April 2021"))).toBe(true);
  await expect(page.locator("#phn")).toHaveText("");
  await expect(page.locator("#ml")).not.toContainText("Canopy Height");
  expect(faults).toEqual([]);
});

test("Winter 2017 heights: note, key, Summary and Layers", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  await pickDate(page, "winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  const key = page.locator("#ml");
  await expect(key).toContainText("Canopy Height, Winter 2017");
  await expect(key).toContainText("under 3 ft: 180.4 acres");
  await expect(key).toContainText("measured by laser");
  await expect(key).not.toContainText("no height: 0.3 acres");
  const summary = page.locator("#p-sum");
  await expect(summary).toContainText("Canopy Height");
  await expect(summary).toContainText("median where trees stand over 15 ft: 49.5 ft");
  await expect(summary).toContainText("No growth or change figure is given between dates.");
  await page.locator("#t-lay").click();
  const layers = page.locator("#p-lay");
  await expect(layers).toContainText("Canopy Height by Tract");
  await expect(layers).toContainText("Acres by Range");
  expect(faults).toEqual([]);
});

test("the map paints the picture's ranges in the key's colors", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "pixel reading needs the laptop layout");
  const faults = faultsOf(page);
  await page.goto("/");
  await pickDate(page, "winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  const share = await page.evaluate(async () => {
    const g = (name) => (0, eval)(name);
    const frame = () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
    const canvas = document.getElementById("c") as HTMLCanvasElement;
    const snap = () =>
      new Uint8ClampedArray(
        canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height).data,
      );
    const withLayer = snap();
    g("ovSet")(g("BYO").can, false);
    await frame();
    const without = snap();
    g("ovSet")(g("BYO").can, true);
    await frame();
    const alpha = g("AL")("can") as number;
    const palette: number[][] = g("HCOL")
      .slice(1)
      .map((hex: string) => [1, 3, 5].map((at: number) => parseInt(hex.slice(at, at + 2), 16)));
    let changed = 0;
    let close = 0;
    for (let i = 0; i < withLayer.length; i += 4) {
      const moved =
        Math.abs(withLayer[i] - without[i]) +
        Math.abs(withLayer[i + 1] - without[i + 1]) +
        Math.abs(withLayer[i + 2] - without[i + 2]);
      if (moved < 12) continue;
      changed += 1;
      let best = Infinity;
      for (const [red, green, blue] of palette) {
        best = Math.min(
          best,
          Math.abs(withLayer[i] - (alpha * red + (1 - alpha) * without[i])) +
            Math.abs(withLayer[i + 1] - (alpha * green + (1 - alpha) * without[i + 1])) +
            Math.abs(withLayer[i + 2] - (alpha * blue + (1 - alpha) * without[i + 2])),
        );
      }
      if (best <= 12) close += 1;
    }
    return { changed, close, all: withLayer.length / 4 };
  });
  expect(share.changed).toBeGreaterThan(share.all * 0.01);
  expect(share.close / share.changed).toBeGreaterThan(0.95);
  expect(faults).toEqual([]);
});

test("a tap on the map gives the range at that spot", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  await pickDate(page, "winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  // A spot inside a tract where the made-up picture has a height: its block
  // runs from x 600 to 1400 and y 500 to 1300 in the map's frame.
  const spot = await page.evaluate(() => {
    const g = (name) => (0, eval)(name);
    const tractAt = g("tractAt");
    const heights: number[] = g("CANF")[g("yr")].v;
    const perPicture = g("HN") as number;
    for (let y = 505; y < 1295; y += 7) {
      for (let x = 605; x < 1395; x += 7) {
        if (tractAt(x + 0.5, y + 0.5) < 0) continue;
        const cell = g("canCell")(g("sx")(x + 0.5), g("sy")(y + 0.5));
        if (cell >= 0 && heights[cell % perPicture] > 0) {
          return { x: x + 0.5, y: y + 0.5, tract: Math.floor(cell / perPicture) };
        }
      }
    }
    return null;
  });
  if (!spot) throw new Error("no spot with a height inside a tract");
  // Zoom to that tract so the spot is on screen, then read where it landed.
  await page.evaluate((tract) => {
    const g = (name) => (0, eval)(name);
    g("goTract")(tract);
  }, spot.tract);
  const at = await page.evaluate(({ x, y }) => {
    const g = (name) => (0, eval)(name);
    return { x: g("sx")(x), y: g("sy")(y) };
  }, spot);
  const canvas = page.locator("#c");
  const touch = test.info().project.hasTouch;
  if (touch) await canvas.tap({ position: at });
  else await canvas.click({ position: at });
  const card = page.locator("#card");
  await expect(card).toContainText(`Canopy Height · Tract ${spot.tract + 1}`);
  await expect(card).toContainText("Winter 2017");
  await expect(card).toContainText(
    /height: (under 3 ft|3 to 8 ft|8 to 15 ft|15 to 30 ft|30 to 45 ft|45 to 60 ft|60 to 75 ft|over 75 ft)/,
  );
  await expect(card).toContainText("most common within 37 ft:");
  await expect(card).toContainText("Heights are in ranges, not single feet.");
  if (!touch) {
    // A second tap on the same spot closes the card.  On a phone the card
    // covers the bottom of the map, so the spot may be under it.
    await canvas.click({ position: at });
    await expect(card).toBeHidden();
  }
  expect(faults).toEqual([]);
});

test("April 2021: ground without a tested height is said and striped", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=1");
  await pickDate(page, "april-2021");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from April 2021.");
  const key = page.locator("#ml");
  await expect(key).toContainText("Canopy Height, April 2021");
  await expect(key).toContainText("no height: 34.0 acres");
  await expect(key).toContainText("Striped ground has no tested height.");
  await expect(key).toContainText("read from photos, not checked on the ground");
  await expect(page.locator("#p-sum")).toContainText(
    "Tract 3, median where trees stand over 15 ft: shown by range below",
  );
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay")).toContainText(
    "Tracts 1, 5, 6 have no tested height for this date.",
  );
  await page.locator("#t-tracts").click();
  const tracts = page.locator("#p-tracts");
  await expect(tracts).toContainText("none tested");
  await expect(tracts).toContainText("most acres in: under 3 ft (41.9 acres)");
  expect(faults).toEqual([]);
});

test("the switch in Layers turns the heights off and on again", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=1");
  await page.locator("#t-lay").click();
  const toggle = page.locator('#p-lay [data-ov="can"]');
  await toggle.uncheck();
  await expect(page.locator("#phn")).toContainText("The canopy height layer is off.");
  await expect(page.locator("#ml")).not.toContainText("Canopy Height,");
  await toggle.check();
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  await expect(page.locator("#ml")).toContainText("Canopy Height, Winter 2017");
  expect(faults).toEqual([]);
});

test("a link can open the page on a height date", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=april-2021");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from April 2021.");
  await expect(page.locator("#ml")).toContainText("Canopy Height, April 2021");
  expect(faults).toEqual([]);
});

test("a picture that cannot be loaded is refused with a message", async ({ page }) => {
  const faults = faultsOf(page);
  await page.route("**/heights/*.png", (route) => route.abort());
  await page.goto("/#canopy=1");
  await expect(page.locator("#msg")).toContainText("could not be loaded");
  await expect(page.locator("#ml")).not.toContainText("Canopy Height,");
  expect(faults).toEqual([]);
});
