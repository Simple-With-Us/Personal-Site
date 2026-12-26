import { expect, test, type Page } from "@playwright/test";

// Ground Changes Since 2017:  five outlines on the Tree Farm Analysis map,
// off until asked for, each opening the page's small card.

const ONLY = "/#map=1&photo=dec&layers=chg";
const NONE = "/#map=1&photo=dec&layers=";
const CHECK = "#p-lay [data-ov=chg]";

// The cards in the order of the data.  The page puts a no-break space in each
// sentence gap, which toContainText reads as a space.
const FEB = "Between January 2022 and February 2026. From photos and laser data, not measured on the ground.";
const CARDS = [
  [
    "Driveway Entrance Built Up",
    "Tract 1. About 3 ft higher, up to ~5 ft, over ~2700 sq ft.",
    "Between April 2021 and January 2022. From photos and laser data, not measured on the ground.",
  ],
  ["Small Pit Dug", "Tract 3. About 2 ft lower, up to ~3 ft to the water (not the bottom), over ~950 sq ft.", FEB],
  ["Low Mound Removed", "Tract 3. About 1.5 ft lower, over ~1700 sq ft.", FEB],
  [
    "Well Pad Bank Worn or Graded Back",
    "Tract 4. About 2 ft lower, up to ~3 ft, over ~4500 sq ft.",
    "Between April 2021 and December 2026. From photos and laser data, not measured on the ground.",
  ],
  ["Pit Dug in a Clearing", "Tract 5. Up to ~3.5 ft lower, over ~2400 sq ft with its edges.", FEB],
];

// Counts the layer's yellow on each of the five places, close up or with the
// whole farm in view, where a small diamond stands for a place too small to see.
function inked(page: Page, close: boolean) {
  return page.evaluate((close) => globalThis.eval(`(() => {
    const q = window.devicePixelRatio || 1;
    const inkAt = (x, y) => {
      const d = g.getImageData(Math.round(x * q) - 8, Math.round(y * q) - 8, 17, 17).data;
      for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 200 && d[i + 2] < 70) return 1;
      return 0;
    };
    return D.changes.map(c => {
      const xs = c.r.map(p => p[0]), ys = c.r.map(p => p[1]);
      const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
      if (${close}) { home = null; s = 6; ox = W / 2 - x * s; oy = Hh / 2 - y * s; } else fit(ALLB, 20);
      paint();
      const small = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) * s < 12;
      const at = small
        ? [[sx(x), sy(y)]]
        : c.r.slice(1).map((p, i) => [(sx(p[0]) + sx(c.r[i][0])) / 2, (sy(p[1]) + sy(c.r[i][1])) / 2]);
      return at.filter(p => inkAt(p[0], p[1])).length / at.length > 0.7;
    });
  })()`), close) as Promise<boolean[]>;
}

const ALL = [true, true, true, true, true];
const NO = [false, false, false, false, false];

// Brings one place to the middle of the map and gives the page point of a spot
// inside its outline, or of one well away from it.
async function aim(page: Page, i: number, away = false) {
  await page.locator("#c").scrollIntoViewIfNeeded();
  return page.evaluate(([i, away]) => globalThis.eval(`(() => {
    closeCard();
    const r = D.changes[${i}].r, xs = r.map(p => p[0]), ys = r.map(p => p[1]);
    const inside = (x, y) => r.slice(1).reduce((k, p, j) => {
      const [a, b] = r[j];
      return (b > y) !== (p[1] > y) && x < (p[0] - a) * (y - b) / (p[1] - b) + a ? !k : k;
    }, false);
    // the middle row of the outline, halfway across its first stretch inside
    const y = (Math.min(...ys) + Math.max(...ys)) / 2 + 0.1;
    const cuts = r.slice(1).flatMap((p, j) => {
      const [a, b] = r[j];
      return (b > y) !== (p[1] > y) ? [(p[0] - a) * (y - b) / (p[1] - b) + a] : [];
    }).sort((a, b) => a - b);
    const x = (cuts[0] + cuts[1]) / 2;
    if (!inside(x, y)) throw new Error("no spot inside");
    home = null; s = 6; ox = W / 2 - x * s; oy = Hh / 2 - y * s; paint();
    const box = cv.getBoundingClientRect();
    return { x: box.left + W / 2 + (${away} ? 70 : 0), y: box.top + Hh / 2 };
  })()`), [i, away] as const) as Promise<{ x: number; y: number }>;
}

async function press(page: Page, at: { x: number; y: number }, touch: boolean) {
  if (touch) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
}

test("the layer is off at first, and its switch and slider draw and hide five outlines", async ({ page }) => {
  await page.goto("/");
  await page.locator("#t-lay").click();
  await expect(page.locator(CHECK)).not.toBeChecked();
  expect(await inked(page, true)).toEqual(NO);
  await page.locator(CHECK).check();
  await expect(page.locator("#p-lay [data-row=chg]")).toContainText("5 places");
  expect(await inked(page, true)).toEqual(ALL);
  expect(await inked(page, false)).toEqual(ALL);
  expect(await page.evaluate(() => globalThis.eval("D.changes.map(c => c.tract)"))).toEqual([1, 3, 3, 4, 5]);

  await page.locator('#p-lay [data-i="chg"]').click();
  await expect(page.locator("#p-lay [data-row=chg] .nt")).toHaveText(
    /^Open ground only, because cameras can’t see the ground under trees\.\s+Changes under ~1\.5 ft are left out, because they could be survey error\.\s+Photos from before and after show these places too\.\s+One more possible place, in Tract 6, was too unsure to show\.$/,
  );
  await page.locator('#p-lay [data-tr="chg"]').fill("100");
  expect(await inked(page, true)).toEqual(NO);
});

test("a tap on each outline opens its own card", async ({ page, hasTouch }) => {
  await page.goto(ONLY);
  const card = page.locator("#card");
  for (const [i, words] of CARDS.entries()) {
    await press(page, await aim(page, i), hasTouch);
    await expect(card.locator("h3")).toHaveText(words[0]);
    for (const line of words.slice(1)) await expect(card).toContainText(line);
  }
});

test("with the page's own layers on, a tap on a small outline still opens its card", async ({ page, hasTouch }) => {
  await page.goto("/");
  await page.locator("#t-lay").click();
  await page.locator(CHECK).check();
  for (const scale of [0, 2]) {
    for (const [i, words] of CARDS.entries()) {
      // on phones the list just used still lies over the map until the page is back at the top
      await page.evaluate(() => scrollTo(0, 0));
      const at = (await page.evaluate(([i, scale]) => globalThis.eval(`(() => {
        closeCard();
        const r = D.changes[${i}].r, xs = r.map(p => p[0]), ys = r.map(p => p[1]);
        const x = (Math.min(...xs) + Math.max(...xs)) / 2, y = (Math.min(...ys) + Math.max(...ys)) / 2;
        if (${scale}) { home = null; s = ${scale}; ox = W / 2 - x * s; oy = Hh / 2 - y * s; } else wholeFarm();
        paint();
        const box = cv.getBoundingClientRect();
        return { x: box.left + sx(x), y: box.top + sy(y) };
      })()`), [i, scale] as const)) as { x: number; y: number };
      await press(page, at, hasTouch);
      await expect(page.locator("#card h3")).toHaveText(words[0]);
    }
  }
});

test("a tap just outside an edge still opens the card, unless a tree was tapped", async ({ page, hasTouch }) => {
  await page.goto(ONLY);
  for (const [i, words] of CARDS.entries()) {
    await aim(page, i);
    // 5 px straight out from the edge that lies nearest to the top, brought to the middle of the map
    const at = (await page.evaluate(i => globalThis.eval(`(() => {
      const P = chgAt(D.changes[${i}]).P, k = P.slice(1).map((p, j) => [(p[1] + P[j][1]) / 2, j + 1]).sort((a, b) => a[0] - b[0])[0][1];
      const [a, b] = P[k - 1], [d, e] = P[k], n = Math.hypot(d - a, e - b), up = d > a ? 1 : -1;
      const x = (a + d) / 2 + up * 5 * (e - b) / n, y = (b + e) / 2 - up * 5 * (d - a) / n, box = cv.getBoundingClientRect();
      let inn = false;
      P.slice(1).forEach((p, j) => { const [a, b] = P[j]; if (b > y !== p[1] > y && x < (p[0] - a) * (y - b) / (p[1] - b) + a) inn = !inn; });
      const tree = chgPick(x, y, false, 0, 0);
      ox += W / 2 - x; oy += Hh / 2 - y; paint();
      return { x: box.left + W / 2, y: box.top + Hh / 2, inn, tree };
    })()`), i)) as { x: number; y: number; inn: boolean; tree: unknown };
    expect(at.inn, "the spot is outside " + words[0]).toBe(false);
    expect(at.tree, "a tapped tree keeps the tap near " + words[0]).toBe(null);
    await press(page, at, hasTouch);
    await expect(page.locator("#card h3")).toHaveText(words[0]);
  }
});

const withoutChanges = (page: Page) => page.addInitScript(() => {
  let data: Record<string, unknown> | undefined;
  Object.defineProperty(window, "FARM_DATA", { get: () => data, set: v => { delete v.changes; data = v; } });
});

test("data from before this layer leaves the row out and the page working", async ({ page }) => {
  await withoutChanges(page);
  await page.goto(ONLY);
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay [data-ov=hill]")).toBeVisible();
  await expect(page.locator(CHECK)).toHaveCount(0);
  await page.evaluate(() => globalThis.eval("paint()"));
});

test("the key names the ground changes only when there are some to show", async ({ page }) => {
  const named = () => page.evaluate(() => globalThis.eval("topoSet('chg',true);legend();document.getElementById('keyContent').textContent.includes('ground changes since 2017')") as boolean);
  await page.goto(NONE);
  expect(await named()).toBe(true);
  await withoutChanges(page);
  await page.reload();
  expect(await named()).toBe(false);
});

test("a shared link cannot turn on ground changes that this edition does not have", async ({ page }) => {
  const layerOn = () => page.evaluate(() => globalThis.eval("topo.chg") as boolean);
  const message = page.locator("#msgText");
  // December has no pine dots and no area colors of its own, but a link lists every layer that is on.
  const link = "/#map=1&photo=dec&layers=pine,areas,chg,tract";
  await page.goto(link);
  expect(await layerOn()).toBe(true);
  await expect(message).not.toContainText("unavailable");
  await withoutChanges(page);
  await page.reload();
  expect(await layerOn()).toBe(false);
  await expect(message).toContainText("This view is unavailable.");
  // The same link without that layer is an ordinary one, and the tract labels it leaves out are off.
  await page.goto(link.replace(",chg", ""));
  await page.reload();
  await expect(message).not.toContainText("unavailable");
  expect(await page.evaluate(() => globalThis.eval("[lineOn.tract,lineOn.names]") as boolean[])).toEqual([true, false]);
});

test("a tap away from an outline, or with the layer off, opens nothing", async ({ page, hasTouch }) => {
  await page.goto(ONLY);
  const card = page.locator("#card");
  for (let i = 0; i < CARDS.length; i++) {
    await press(page, await aim(page, i, true), hasTouch);
    await expect(card).toBeHidden();
  }
  // the same tap that opens the card does nothing once the layer is off
  await press(page, await aim(page, 0), hasTouch);
  await expect(card).toBeVisible();
  await page.goto(NONE);
  await press(page, await aim(page, 0), hasTouch);
  await expect(card).toBeHidden();
});

test("the keyboard opens the card of the outline in the middle of the map", async ({ page }) => {
  await page.goto(ONLY);
  await aim(page, 2);
  await page.locator("#c").press("Enter");
  await expect(page.locator("#card h3")).toHaveText("Low Mound Removed");
  await page.keyboard.press("Escape");
  await expect(page.locator("#card")).toBeHidden();
});

test("a shared link brings the layer back", async ({ page, context }) => {
  await page.goto("/");
  await page.locator("#t-lay").click();
  await page.locator(CHECK).check();
  await page.locator("#share").click();
  const link = await page.locator("#shareLink").inputValue();
  expect(new URLSearchParams(new URL(link).hash.slice(1)).get("layers")?.split(",")).toContain("chg");
  const other = await context.newPage();
  await other.goto(link);
  await other.locator("#t-lay").click();
  await expect(other.locator(CHECK)).toBeChecked();
  expect(await inked(other, true)).toEqual(ALL);
  await other.close();
});

test("Photo Only hides the outlines and their taps, and brings them back", async ({ page, hasTouch }) => {
  await page.goto(ONLY);
  await page.locator("#ph .po").click();
  await expect(page.locator("#ph .po")).toHaveText("Show Overlays");
  expect(await inked(page, true)).toEqual(NO);
  await press(page, await aim(page, 0), hasTouch);
  await expect(page.locator("#card")).toBeHidden();
  await page.locator("#ph .po").click();
  expect(await inked(page, true)).toEqual(ALL);
});

test("a print keeps the outlines and their key only while the layer is on", async ({ page }) => {
  const print = () => page.evaluate(() => {
    dispatchEvent(new Event("beforeprint"));
    const paper = document.querySelector<HTMLCanvasElement>("#paper")!;
    const d = paper.getContext("2d")!.getImageData(0, 0, paper.width, paper.height).data;
    let ink = 0;
    for (let i = 0; i < d.length; i += 4) if (d[i] > 225 && d[i + 1] > 200 && d[i + 2] < 70) ink++;
    const key = document.querySelector("#keyContent")!.textContent!;
    dispatchEvent(new Event("afterprint"));
    return { ink: ink > 20, key: key.includes("ground changes since 2017") };
  });
  await page.goto(ONLY);
  expect(await print()).toEqual({ ink: true, key: true });
  await page.goto(NONE);
  expect(await print()).toEqual({ ink: false, key: false });
});

test("nothing scrolls sideways at 320 px", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(ONLY);
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth);
  await page.locator("#t-lay").click();
  await page.locator('#p-lay [data-i="chg"]').click();
  await expect(page.locator("#p-lay [data-row=chg] .nt")).toBeVisible();
  expect(await fits()).toBe(true);
  for (let i = 0; i < CARDS.length; i++) {
    await aim(page, i);
    await page.locator("#c").press("Enter");
    const card = page.locator("#card");
    await expect(card.locator("h3")).toHaveText(CARDS[i][0]);
    expect(await card.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await fits()).toBe(true);
  }
});
