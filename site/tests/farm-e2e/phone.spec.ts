import { expect, test, type Locator, type Page } from "@playwright/test";

const sizes = [
  { width: 320, height: 568, project: "phone-320" },
  { width: 390, height: 844, project: "phone-390" },
  { width: 568, height: 320, project: "phone-320" },
  { width: 667, height: 375, project: "phone-390" },
];

async function expectTappableCenter(button: Locator) {
  await expect(button).toBeVisible();
  expect(
    await button.evaluate((element) => {
      const { left, top, width, height } = element.getBoundingClientRect();
      const hit = document.elementFromPoint(left + width / 2, top + height / 2);
      return element.contains(hit);
    }),
  ).toBe(true);
}

async function expectClearTractCenters(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
    const bounds = canvas.getBoundingClientRect();
    const tracts = globalThis.eval("D.tracts") as { x: number; y: number }[];
    const sx = globalThis.eval("sx") as (x: number) => number;
    const sy = globalThis.eval("sy") as (y: number) => number;
    // Check the full label against controls, including those that ignore taps.
    const overlays = [...document.querySelectorAll("#ph, #phn, #sc, #ml, #full, #zc, #photoState, #gpsFull")].flatMap((element) => {
      if (getComputedStyle(element).visibility !== "visible" || !element.getClientRects().length) return [];
      return [{ id: element.id, rect: element.getBoundingClientRect() }];
    });
    const failures: string[] = [];
    if (tracts.length !== 6) failures.push(`expected six tracts, found ${tracts.length}`);
    tracts.forEach((tract, index) => {
      const x = bounds.left + sx(tract.x);
      const y = bounds.top + sy(tract.y);
      if (x-28 < bounds.left || x+31 > bounds.right || y-16 < bounds.top || y+7 > bounds.bottom) {
        failures.push(`Tract ${index + 1} is outside the map`);
        return;
      }
      const hit = document.elementFromPoint(x, y);
      const overlay = overlays.find(({ rect }) =>
        x+31 >= rect.left && x-28 <= rect.right && y+10 >= rect.top && y-16 <= rect.bottom,
      );
      if (hit !== canvas || overlay) {
        const cover = overlay?.id || hit?.id || hit?.tagName || "the viewport edge";
        failures.push(`Tract ${index + 1} is covered by ${cover}`);
      }
    });
    return failures;
  })).toEqual([]);
}

test("portrait photo warnings and Done keep names clear without moving the farm", async ({ page }, info) => {
  // Only the two phone projects emulate the touch input used by tap().
  test.skip(info.project.name === "desktop", "Portrait touch layouts");
  const width = info.project.name === "phone-320" ? 320 : 390;
  await page.setViewportSize({ width, height: width === 320 ? 568 : 844 });
  await page.goto("/");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#zf").tap();
  await expectClearTractCenters(page);
  const camera = () => page.evaluate(() => globalThis.eval("[ox,oy,s,W,Hh]"));
  const start = await camera();
  const measure = page.locator("#zm");
  const retry = page.locator("#retryPhoto");
  for (const during of [false, true]) {
    const fail = () => page.evaluate(() => globalThis.eval("photoStatus('Photo unavailable.')"));
    if (!during) {
      await fail();
      await expectTappableCenter(retry);
      await expectClearTractCenters(page);
    }
    await measure.tap();
    await page.locator("#c").tap({ position: { x: 138, y: 170 } });
    if (during) await fail();
    await page.locator("#c").tap({ position: { x: 113, y: 203 } });
    await expect(page.locator("#msg")).toContainText("distance");
    await page.locator("#mu").tap();
    await page.locator("#md").tap();
    await expect(measure).toBeFocused();
    await expectTappableCenter(retry);
    await expectClearTractCenters(page);
    expect(await camera()).toEqual(start);
    await retry.tap();
    await expect(retry).toBeHidden();
    expect(await camera()).toEqual(start);
  }
});

test("a late Retry avoids tract numbers at the narrow and full-screen widths", async ({page}) => {
  await page.goto("/");
  for (const [width,height] of [[320,480],[472,500]]) {
    await page.setViewportSize({width,height});
    if (width === 472) await page.locator("#full").click();
    await page.locator('#ph [data-s="photo"]').selectOption("feb");
    await page.locator('#ph [data-s="ov"]').selectOption("dec");
    await page.locator("#zf").click();
    await expect.poll(() => page.evaluate(() => globalThis.eval(
      "W===map.clientWidth && Hh===map.clientHeight && imgs[photo].every(t=>!t.i||t.i.complete)"
    )), {timeout:30_000}).toBe(true);
    const camera = () => page.evaluate(() => globalThis.eval("[ox,oy,s]"));
    const before = await camera();
    await page.evaluate(() => globalThis.eval("photoStatus('Photo unavailable.')"));
    const retry = page.locator("#retryPhoto");
    await expectTappableCenter(retry);
    expect(await retry.evaluate(button => {
      const r = button.getBoundingClientRect();
      const bounds = document.getElementById("c")!.getBoundingClientRect();
      const {points,badges} = globalThis.eval(
        "({points:D.tracts.map(t=>[sx(t.x),sy(t.y)]),badges:s<badgeScale})"
      ) as {points:[number,number][];badges:boolean};
      return points.every(([px,py]) => {
        const x = px + bounds.left, y = py + bounds.top;
        return badges ? Math.hypot(Math.max(r.left-x,0,x-r.right),Math.max(r.top-y,0,y-r.bottom)) >= 8.75 :
          x+31 < r.left || x-28 > r.right || y+10 < r.top || y-16 > r.bottom;
      });
    })).toBe(true);
    expect(await camera()).toEqual(before);
    await page.evaluate(() => globalThis.eval("photoStatus()"));
    await expect(retry).toBeHidden();
  }
});

test("long date notes leave room for every tract and the scale", async ({ page }, testInfo) => {
  const size = {
    "phone-320": { width: 480, height: 256 },
    "phone-390": { width: 568, height: 320 },
    desktop: { width: 781, height: 600 },
  }[testInfo.project.name];
  if (!size) throw new Error("Missing viewport for this project");
  await page.setViewportSize(size);
  await page.goto("/");
  for (const date of ["jan", "feb", "p2024"]) {
    await page.locator('#ph select[data-s="photo"]').selectOption(date);
    await page.locator("#zf").click();
    await expectClearTractCenters(page);
    const key = page.locator("#mk");
    await expectTappableCenter(key);
    await expectTappableCenter(page.locator("#full"));
    const scaleClear = await page.locator("#sc").evaluate(el => {
      const a = el.getBoundingClientRect();
      return ["#ml", "#full", "#phn"].every(selector => {
        const b = document.querySelector(selector)!.getBoundingClientRect();
        return a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      });
    });
    expect(scaleClear).toBe(true);
    await key.click();
    await expect(page.locator("#keyContent")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(key).toBeFocused();
    await expect(key).toHaveAttribute("aria-expanded", "false");
  }
});

test("tiny map fits the six tracts and keeps a way to reach the reading panel", async ({ page }, testInfo) => {
  const size = {
    "phone-320": { width: 320, height: 256 },
    "phone-390": { width: 375, height: 320 },
    desktop: { width: 427, height: 240 },
  }[testInfo.project.name];
  if (!size) throw new Error("Missing viewport for this project");
  await page.setViewportSize(size);
  await page.goto("/");
  for (const full of [false, true]) {
    if (full) await page.locator("#full").click();
    await expect(page.locator("#full")).toHaveAttribute("aria-pressed", String(full));
    for (const date of ["dec", "jan", "feb", "p2019"]) {
      await page.locator('#ph select[data-s="photo"]').selectOption(date);
      await page.locator("#zf").click();
      await expectClearTractCenters(page);
      const issues = await page.evaluate(() => {
        const errors: string[] = [];
        const side = document.querySelector("#side")!;
        if (!document.body.classList.contains("full") && side.getBoundingClientRect().top > innerHeight - 20)
          errors.push("No space to swipe up");
        const controls = [...document.querySelectorAll("#zc,#full,#ml,#sc,#ph,#phn,#photoState")];
        for (const [i, control] of controls.entries()) {
          const a = control.getBoundingClientRect();
          if (!a.width || !a.height) continue;
          for (const next of controls.slice(i + 1)) {
            const b = next.getBoundingClientRect();
            if (b.width && b.height && a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top)
              errors.push(control.id + " overlaps " + next.id);
          }
        }
        // The circular badges need 17.5 CSS pixels, including the stroke.
        const { s, badgeScale, tracts } = globalThis.eval("({s,badgeScale,tracts:D.tracts})");
        for (const [i, a] of tracts.entries()) {
          for (const b of tracts.slice(i + 1)) {
            const dx = Math.abs(a.x - b.x) * s, dy = Math.abs(a.y - b.y) * s;
            if (s < badgeScale ? Math.hypot(dx, dy) < 17.5 : dx < 56 && dy < 19)
              errors.push(a.n + " overlaps " + b.n);
          }
        }
        return errors;
      });
      expect(issues, date).toEqual([]);
    }
  }
});

function visibleLayers(page: Page) {
  return page.evaluate(
    () => globalThis.eval("OV.filter(live).map((layer) => layer.k)") as string[],
  );
}

for (const { width, height, project } of sizes) {
  test.describe(`compact farm map at ${width} × ${height}`, () => {
    test.beforeEach(async ({ page }) => {
      // Use the touch profile assigned to this size so each combination runs once.
      test.skip(test.info().project.name !== project, `uses the ${project} touch project`);
      await page.setViewportSize({ width, height });
    });

    test("the legend starts closed and Fit Property clears the controls in both map modes", async ({
      page,
    }) => {
      await page.goto("/");
      const legend = page.locator("#ml");
      const key = page.locator("#mk");
      const legendContent = legend.locator("#keyContent");
      const full = page.locator("#full");

      for (const isFull of [false, true]) {
        if (isFull) await full.tap();
        await expect(full).toHaveAttribute("aria-pressed", String(isFull));
        await expect(key).toBeVisible();
        await expect(key).toHaveAttribute("aria-expanded", "false");
        await expect(legendContent).toBeHidden();

        await key.tap();
        await expect(key).toHaveAttribute("aria-expanded", "true");
        await expect(legendContent).toBeVisible();
        await key.tap();
        await expect(key).toHaveAttribute("aria-expanded", "false");

        await key.tap();
        await expect(key).toHaveAttribute("aria-expanded", "true");
        await key.press("Escape");
        await expect(key).toHaveAttribute("aria-expanded", "false");
        await expect(legendContent).toBeHidden();
        await expect(full).toHaveAttribute("aria-pressed", String(isFull));

        await page.locator("#zf").tap();
        await expectClearTractCenters(page);
      }
    });

    test("ruler Undo and Done stay tappable while a map message is shown", async ({ page }) => {
      await page.goto("/");
      await page.locator('#ph select[data-s="photo"]').selectOption("feb");
      await page.locator('#ph select[data-s="ov"]').selectOption("dec");
      await expect(page.locator("#phn")).toHaveText("The dots are from December 2026.");
      await page.evaluate(() => {
        globalThis.eval("setMeas(true); meas.push([700,800],[720,885],[790,920]); measText()");
        globalThis.eval("say")("Checking photo coverage…");
      });
      const status = page.locator("#msg");
      const undo = page.locator("#mu");
      const done = page.locator("#md");
      await expect(status).toContainText("Checking photo coverage…");
      await expect(status).toContainText("area if closed");
      await expect(page.locator("#ph")).toBeHidden();
      await expectTappableCenter(page.locator("#c"));
      await expectTappableCenter(undo);
      await expectTappableCenter(done);

      await undo.tap();
      await expect(status).not.toContainText("area if closed");
      await expect(status).toContainText("Checking photo coverage…");
      await expectTappableCenter(done);
      await done.tap();
      await expect(page.locator("#zm")).toHaveAttribute("aria-pressed", "false");
      await expect(status).toBeHidden();
      await expect(page.locator("#ph")).toBeVisible();
      await expectClearTractCenters(page);
    });

    test("Photo Only restores prior layers and leaves hidden mode when April heights are picked", async ({
      page,
    }) => {
      await page.goto("/");
      await page.locator('#ph select[data-s="photo"]').selectOption("feb");
      await page.locator('#ph select[data-s="ov"]').selectOption("dec");
      const photoOnly = page.locator("#ph .po");
      const overlayDate = page.locator('#ph select[data-s="ov"]');
      await expect(photoOnly).toHaveText("Photo Only");
      const layers = await visibleLayers(page);
      expect(layers.length).toBeGreaterThan(0);

      await photoOnly.tap();
      await expect(photoOnly).toHaveText("Show Overlays");
      expect(await visibleLayers(page)).toEqual([]);
      await photoOnly.tap();
      await expect(photoOnly).toHaveText("Photo Only");
      expect(await visibleLayers(page)).toEqual(layers);

      await photoOnly.tap();
      await expect(photoOnly).toHaveText("Show Overlays");
      await overlayDate.selectOption("april-2021");
      await expect(photoOnly).toHaveText("Photo Only");
      await expect(page.locator("#ph select[data-s=photo]")).toHaveValue("feb");
      await expect(page.locator("#phn")).toHaveText("The canopy heights are from April 2021.");
      expect(await visibleLayers(page)).toContain("can");
      await expectClearTractCenters(page);

      // Changing the note must preserve a custom view.
      const camera = () => page.evaluate(() => globalThis.eval("[s, (W/2-ox)/s, (Hh/2-oy)/s].map(v=>v.toFixed(5))"));
      await page.locator("#c").press("+");
      const zoomed = await camera();
      await overlayDate.selectOption("dec");
      await expect.poll(camera).toEqual(zoomed);
    });

    test("read the summary with the return button clear of the figures", async ({ page }) => {
      await page.goto("/");
      await page.emulateMedia({ reducedMotion: "reduce" });
      await page.evaluate(() => window.scrollTo(0, document.getElementById("map")!.offsetHeight + 240));
      const back = page.getByRole("button", { name: "Back to Map" });
      await expectTappableCenter(back);
      await expect(page.locator("#tabs")).toBeInViewport();
      await back.tap();
      await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(0);
      await expect(back).toBeHidden();
    });

    test("a direct details card scrolls inside the map and its close button can be tapped", async ({
      page,
    }) => {
      await page.goto("/");
      await page.evaluate(() => {
        const details =
          "<h3>Map Details</h3>" + "<p>Details about the selected point.</p>".repeat(32);
        globalThis.eval("openCard")(details);
      });

      const card = page.locator("#card");
      const close = card.getByRole("button", { name: "close" });
      await expect(card).toBeVisible();
      const layout = await card.evaluate((element) => {
        const cardBounds = element.getBoundingClientRect();
        const mapBounds = element.closest("#map")!.getBoundingClientRect();
        element.scrollTop = element.scrollHeight;
        const scrollTop = element.scrollTop;
        // Close must stay reachable even after reading the last line.
        return {
          bounded: cardBounds.top >= mapBounds.top && cardBounds.bottom <= mapBounds.bottom,
          scrolls: scrollTop > 0 && /^(auto|scroll)$/.test(getComputedStyle(element).overflowY),
        };
      });
      expect(layout).toEqual({ bounded: true, scrolls: true });
      await expectTappableCenter(close);
      await close.tap();
      await expect(card).toBeHidden();
    });
  });
}
