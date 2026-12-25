import { expect, test, type Page } from "@playwright/test";

// The canopy height layer of the Tree Farm Analysis map.  It reads one picture
// per date from heights/ on the server.  build.mjs puts made-up pictures there,
// so every number below comes from those pictures and from the committed
// farm/data/canopy.json.
//
// The made-up picture is "no tested height" everywhere except a block from
// x 600 to 1400 and y 500 to 1300 in the map's frame, which steps through the
// eight ranges in 64 meter squares.  Nearly all of that block lies inside the
// tracts.

// The date list of the top bar, which also holds the height dates.
const DATES = '#ph select[data-s="ov"]';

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
  await page.locator(DATES).selectOption(id);
}

// Waits until the height picture of the date on screen is read and drawn.
async function heightsReady(page: Page) {
  await expect
    .poll(() =>
      page.evaluate(() => {
        const g = (name) => (0, eval)(name);
        return g("canLive")() as boolean;
      }),
    )
    .toBe(true);
  await page.evaluate(
    () =>
      new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      ),
  );
}

test("the height dates are listed, newest first, and the layer starts off", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  const newest = page.locator(DATES).locator("option", { hasText: "heights, December 2026" });
  await expect(newest).toHaveCount(1);
  const labels = await page.locator(DATES).locator("option").allTextContents();
  const at = ["December 2026", "April 2021", "September 2020", "Winter 2017"].map((when) =>
    labels.findIndex((label) => label.trim() === `heights, ${when}`),
  );
  expect(at.every((index) => index >= 0)).toBe(true);
  expect([...at].sort((a, b) => a - b)).toEqual(at);
  await expect(page.locator("#phn")).toHaveText("");
  await expect(page.locator("#ml")).not.toContainText("Canopy Height");
  expect(faults).toEqual([]);
});

test("Winter 2017 heights: note, key, Summary and Layers", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  const key = page.locator("#ml");
  await expect(key).toContainText("Canopy Height, Winter 2017");
  await expect(key).toContainText("under 3 ft: 180.4 acres");
  await expect(key).toContainText("measured by laser");
  // Every acre is measured on this date, so there is no row for ground without a height.
  await expect(key).not.toContainText("no height");
  const summary = page.locator("#p-sum");
  await expect(summary).toContainText("Median Where Trees Stand Over 15 ft");
  await expect(summary).toContainText("Tract 1: 50 ft");
  await expect(summary).not.toContainText("49.5");
  await expect(summary).toContainText("No growth or change figure is given between dates.");
  await page.locator("#t-lay").click();
  const layers = page.locator("#p-lay");
  await expect(layers).toContainText("Canopy Height by Tract");
  await expect(layers).toContainText("Acres by Range");
  expect(faults).toEqual([]);
});

test("the map paints the picture's ranges in the key's colors, inside the tracts only", async ({
  page,
}) => {
  // The pixel probes use the laptop canvas size and scale.
  test.skip(test.info().project.name !== "desktop", "pixel reading needs the laptop layout");
  const faults = faultsOf(page);
  await page.goto("/#canopy=winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  await heightsReady(page);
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
    // A canvas pixel back to the map's frame, in meters.
    const scale = g("s") as number;
    const left = g("ox") as number;
    const top = g("oy") as number;
    const perCss = canvas.width / canvas.getBoundingClientRect().width;
    const tractAt = g("tractAt") as (x: number, y: number) => number;
    const width = canvas.width;
    let changed = 0;
    let close = 0;
    let outside = 0;
    for (let p = 0; p < withLayer.length; p += 4) {
      const moved =
        Math.abs(withLayer[p] - without[p]) +
        Math.abs(withLayer[p + 1] - without[p + 1]) +
        Math.abs(withLayer[p + 2] - without[p + 2]);
      if (moved < 12) continue;
      const k = p / 4;
      const x = (((k % width) + 0.5) / perCss - left) / scale;
      const y = ((Math.floor(k / width) + 0.5) / perCss - top) / scale;
      const inside = tractAt(x, y) >= 0;
      // Pixels two canvas steps from a tract edge mix the layer with what is
      // under it, or sit on a line or a label, so they are left out.
      const m = 2 / perCss / scale;
      const nearEdge =
        [x - m, x + m].some((at) => (tractAt(at, y) >= 0) !== inside) ||
        [y - m, y + m].some((at) => (tractAt(x, at) >= 0) !== inside);
      if (nearEdge) continue;
      if (!inside) {
        outside += 1;
        continue;
      }
      if (!(x >= 600 && x < 1400 && y >= 500 && y < 1300)) continue;
      changed += 1;
      let best = Infinity;
      for (const [red, green, blue] of palette) {
        best = Math.min(
          best,
          Math.abs(withLayer[p] - (alpha * red + (1 - alpha) * without[p])) +
            Math.abs(withLayer[p + 1] - (alpha * green + (1 - alpha) * without[p + 1])) +
            Math.abs(withLayer[p + 2] - (alpha * blue + (1 - alpha) * without[p + 2])),
        );
      }
      if (best <= 12) close += 1;
    }
    return { changed, close, outside, all: withLayer.length / 4 };
  });
  // The block has a height everywhere, so each of its changed pixels is one
  // of the key's colors seen through the layer's translucency, once.
  expect(share.changed).toBeGreaterThan(share.all * 0.02);
  expect(share.close / share.changed).toBeGreaterThan(0.95);
  // Stripes for ground without a height stay inside the tracts too.
  expect(share.outside).toBeLessThan(50);
  expect(faults).toEqual([]);
});

test("a landscape tap cannot immediately click the close button it just opened", async ({ page }) => {
  // This tap uses the phone touch context rotated to landscape.
  test.skip(test.info().project.name !== "phone-390", "Landscape touch");
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/#canopy=winter-2017");
  await heightsReady(page);
  // Place a real, tested map cell directly under the spot where Close appears.
  const target = await page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    const canvas = document.querySelector("#c")!;
    const bounds = canvas.getBoundingClientRect();
    const x = 1024.5, y = 1100.5;
    const px = g("sx")(x), py = g("sy")(y);
    const cell = g("canCell")(px, py);
    if (cell < 0) throw new Error("Missing test cell");
    g("canCard")(cell, px, py);
    const close = document.querySelector("#card .x")!.getBoundingClientRect();
    const spot = { x: close.left + close.width / 2, y: close.top + close.height / 2 };
    g("closeCard")();
    if (document.elementFromPoint(spot.x, spot.y) !== canvas) throw new Error("Spot obscured");
    spot.x -= bounds.left;
    spot.y -= bounds.top;
    g("zoom")(4, px, py);
    g(`ox += ${spot.x - g("sx")(x)}; oy += ${spot.y - g("sy")(y)}; draw()`);
    return spot;
  });
  await page.locator("#c").tap({ position: target });
  const card = page.locator("#card");
  await expect(card).toContainText("Canopy Height");
  await expect(card).toBeVisible({ timeout: 1500 });
  await card.getByRole("button", { name: "close" }).tap();
  await expect(card).toBeHidden();
});

test("a height note arriving after zoom keeps the same ground under a finger", async ({ page }) => {
  const faults = faultsOf(page);
  let release!: () => void;
  const gate = new Promise<void>((done) => { release = done; });
  await page.route("**/heights/winter-2017.png", async (route) => {
    await gate;
    await route.continue();
  });
  const request = page.waitForRequest("**/heights/winter-2017.png");
  await page.goto("/", { waitUntil: "domcontentloaded" });
  await pickDate(page, "winter-2017");
  await request;
  const snapshot = () => page.evaluate(async () => {
    const g = (name: string) => (0, eval)(name);
    for (let i = 0; i < 5; i++) await new Promise<void>((done) => requestAnimationFrame(() => done()));
    return [g("ox"), g("oy"), g("s")];
  });
  await page.evaluate(() => (0, eval)("goTract(4)"));
  const before = await snapshot();
  const note = page.locator("#phn");
  const oldHeight = await note.evaluate(el => el.clientHeight);
  release();
  await heightsReady(page);
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  expect(await note.evaluate(el => el.clientHeight)).toBeGreaterThan(oldHeight);
  expect(await snapshot()).toEqual(before);
  expect(faults).toEqual([]);
});

test("a tap on the map gives the range at that spot", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  await heightsReady(page);
  // A spot inside a tract where the made-up picture has a height: its block
  // runs from x 600 to 1400 and y 500 to 1300 in the map's frame.
  const spot = await page.evaluate(async () => {
    const g = (name) => (0, eval)(name);
    const frame = () => new Promise<void>((done) => requestAnimationFrame(() => done()));
    const tractAt = g("tractAt") as (x: number, y: number) => number;
    const heights: number[] = g("CANF")[g("yr")].v;
    const perPicture = g("HN") as number;
    const label = g("hLab") as (n: number, dash?: number) => string;
    let first: { x: number; y: number; tract: number; label: string } | null = null;
    // Zoom to the last tract that has such a spot on screen, so that a tap in
    // a tract other than the first is tried too.
    for (let tract = 5; tract >= 0; tract -= 1) {
      g("goTract")(tract);
      for (let i = 0; i < 3; i += 1) await frame();
      const { l, u, r, b } = g("ins")() as { l: number; u: number; r: number; b: number };
      // The card opens over the lower part of the map, so the spot is looked
      // for above the middle of the map's free area.
      const top = u + 20;
      const bottom = u + (g("Hh") - u - b) / 2;
      for (let y = 505; y < 1295; y += 7) {
        for (let x = 605; x < 1395; x += 7) {
          const px = g("sx")(x + 0.5) as number;
          const py = g("sy")(y + 0.5) as number;
          if (px < l + 20 || px > g("W") - r - 20 || py < top || py > bottom) continue;
          if (tractAt(x + 0.5, y + 0.5) !== tract) continue;
          const cell = g("canCell")(px, py) as number;
          if (cell < 0 || heights[cell % perPicture] === 0) continue;
          const range = heights[cell % perPicture];
          // A range in the middle is preferred: its label has a dash in it.
          if (range > 1) return { x: px, y: py, tract, label: label(range, 1) };
          if (!first) first = { x: px, y: py, tract, label: label(range, 1) };
        }
      }
    }
    return first;
  });
  if (!spot) throw new Error("no spot with a height inside a tract");
  const canvas = page.locator("#c");
  const touch = test.info().project.name !== "desktop";
  if (touch) await canvas.tap({ position: { x: spot.x, y: spot.y } });
  else await canvas.click({ position: { x: spot.x, y: spot.y } });
  const card = page.locator("#card");
  await expect(card).toContainText(`Canopy Height · Tract ${spot.tract + 1}`);
  await expect(card).toContainText("Winter 2017");
  await expect(card).toContainText(`height: ${spot.label}`);
  await expect(card).toContainText("most common within 37 ft:");
  expect(await card.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
  await expect(card).toContainText("Heights are in ranges, not single feet.");
  if (!touch) {
    // A second tap on the same spot closes the card.  On a phone the card
    // covers the bottom of the map, so the spot may be under it.
    await canvas.click({ position: { x: spot.x, y: spot.y } });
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
  await expect(key).toContainText("no height: 34.3 acres");
  await expect(key).toContainText("Striped ground has no tested height.");
  await expect(key).toContainText("read from photos, not checked on the ground");
  const summary = page.locator("#p-sum");
  await expect(summary).toContainText("ground with no tested height: 34.3 acres");
  await expect(summary).toContainText(/Tract 1:\s*56 ft/);
  await expect(summary).toContainText("Tract 3: shown by range below");
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay")).toContainText(
    "Tracts 5, 6 have no tested height for this date.",
  );
  await page.locator("#t-tracts").click();
  const tracts = page.locator("#p-tracts");
  await expect(tracts).toContainText("none tested");
  await expect(tracts).toContainText("most acres in: under 3 ft (23.1 acres)");
  await expect(tracts).toContainText("most acres in: under 3 ft (41.9 acres)");
  expect(faults).toEqual([]);
});

test("September 2020: a date that says what is missing", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=1");
  await pickDate(page, "september-2020");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from September 2020.");
  await expect(page.locator("#ml")).toContainText("Canopy Height, September 2020");
  await page.locator("#t-lay").click();
  const layers = page.locator("#p-lay");
  await expect(layers).toContainText("Tracts 1 and 5 have no photos on this date.");
  await expect(layers).toContainText("Tract 2 has no figures");
  await expect(layers).toContainText("Tract 3's median is of the old trees along the creeks.");
  await expect(layers).not.toContainText("have no tested height for this date");
  expect(faults).toEqual([]);
});

test("a link opens the page on the newest height date", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/#canopy=1");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from December 2026.");
  await expect(page.locator("#ml")).toContainText("Canopy Height, December 2026");
  await expect(page.locator("#ml")).toContainText("no height: 20.9 acres");
  // The notes Claude asked for on this date, under the table in Layers.
  await page.locator("#t-lay").click();
  const layers = page.locator("#p-lay");
  await expect(layers).toContainText("Tract 3 mixes the 2017 pines");
  await expect(layers).toContainText("Narrow gaps between trees can read as trees.");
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
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from December 2026.");
  await expect(page.locator("#ml")).toContainText("Canopy Height, December 2026");
  expect(faults).toEqual([]);
});

test("a link can open the page on a chosen height date", async ({ page }) => {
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
  await expect(page.locator("#ml")).toContainText("Its picture could not be loaded.");
  await expect(page.locator("#ml")).not.toContainText("Canopy Height,");
  await expect(page.locator("#phn")).toContainText("could not be loaded");
  expect(faults).toEqual([]);
});

test("the key says so while a picture is still on its way", async ({ page }) => {
  const faults = faultsOf(page);
  // The request waits at this gate until the loading state has been read, so
  // the test does not depend on how long a picture takes.
  let open = () => {};
  const gate = new Promise<void>((done) => {
    open = done;
  });
  await page.route("**/heights/*.png", async (route) => {
    await gate;
    await route.continue();
  });
  await page.goto("/#canopy=1", { waitUntil: "domcontentloaded" });
  await expect(page.locator("#ml")).toContainText("Its picture is loading.");
  await expect(page.locator("#ml")).not.toContainText("could not be loaded");
  await expect(page.locator("#ml")).not.toContainText("Canopy Height,");
  open();
  await expect(page.locator("#ml")).toContainText("Canopy Height, December 2026");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from December 2026.");
  expect(faults).toEqual([]);
});
