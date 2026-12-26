import { expect, test, type Locator } from "@playwright/test";

async function reachable(control: Locator, minimum = 0) {
  await expect(control).toBeVisible();
  expect(await control.evaluate((element, minimum) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return width >= minimum && height >= minimum && element.contains(hit);
  }, minimum)).toBe(true);
}

test("the Layer Section menu keeps the section that was picked", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#zl").press("Enter");
  const menu = page.getByRole("combobox", { name: "Layer Section" });
  await expect(menu).toBeVisible();
  const frames = () => page.evaluate(async () => {
    for (let i = 0; i < 3; i++) await new Promise<void>(done => requestAnimationFrame(() => done()));
  });
  const overlays = await page.getByRole("combobox", { name: "overlay date", exact: true })
    .locator("option").evaluateAll(all => all.map(o => (o as HTMLOptionElement).value));
  const sections = await menu.locator("option").evaluateAll(all => all.map(o => (o as HTMLOptionElement).value));
  expect(sections).toHaveLength(5);
  for (const date of overlays) {
    await page.evaluate(date => globalThis.eval("setOverlayDate")(date), date);
    for (const section of sections) {
      await menu.selectOption(section);
      await frames();
      await expect(menu, `${section} on overlay ${date || "none"}`).toHaveValue(section);
      await expect(page.locator(`#tp [data-go=${section}]`)).toHaveAttribute("aria-current", "true");
    }
  }
  // Scrolling by hand still moves the menu along.
  await page.locator("#tp .ovs").evaluate(list => { list.scrollTop = 0; });
  await expect(menu).toHaveValue(sections[0]);
});

test("long summary figures fit the phone without shrinking the map controls", async ({ page }, info) => {
  // The phone summary and map share the full page width.
  test.skip(info.project.name === "desktop", "Stacked phone panels");
  await page.goto("/");
  await page.addStyleTag({ content: 'html,body{font-family:"DejaVu Sans",system-ui}' });
  for (const width of [320, 360, 375, 390, 412, 430]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await reachable(page.locator("#full"), 44);
  }
});

test("keyboard users can skip to the map and return to the selected tab", async ({ page }) => {
  await page.goto("/");
  for (const id of ["skipMap", "skipDetails"]) {
    await page.keyboard.press("Tab");
    await expect(page.locator("#" + id)).toBeFocused();
  }
  await page.keyboard.press("Enter");
  await expect(page.locator("#t-sum")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#t-lay")).toBeFocused();
  await page.locator("#skipMap").press("Enter");
  await expect(page.locator("#c")).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.locator('#ph [data-s="photo"]')).toBeFocused();
  await page.locator("#skipDetails").press("Enter");
  await expect(page.locator("#t-lay")).toBeFocused();
  for (const [width, height, first] of [[1375, 800, "side"], [390, 844, "map"]] as const) {
    await page.setViewportSize({ width, height });
    await expect(page.locator("#app > :first-child")).toHaveId(first);
    await expect(page.locator("#t-lay")).toBeFocused();
  }
});

test("zoom and all layer sections are reachable with one finger in both map modes", async ({ page }, info) => {
  test.slow();
  // The compact layer sheet supplies one-finger zoom only on phones.
  test.skip(info.project.name === "desktop", "The desktop has separate zoom controls.");
  const sizes = info.project.name === "phone-320" ? [[320, 568], [480, 256]] : [[390, 844], [667, 375]];
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    for (const full of [false, true]) {
      if (full) await page.locator("#full").tap();
      // an upright phone has one joined zoom control on the map; a short window leaves zoom to the layer sheet
      for (const id of ["#zi", "#zo"]) {
        if (height > 500) await expect(page.locator(id)).toBeVisible();
        else await expect(page.locator(id)).toBeHidden();
      }
      await page.getByRole("button", { name: "Map Layers and Zoom" }).tap();
      const picker = page.getByRole("combobox", { name: "Layer Section" });
      if (height <= 610) {
        await reachable(picker, 44);
        await expect(picker.locator("option")).toHaveCount(5);
        for (const group of ["lines", "water", "topo", "areas", "trees"]) {
          await picker.selectOption(group);
          const section = page.locator('#tp [data-g="' + group + '"]');
          await expect.poll(() => section.evaluate(el => {
            const list = el.closest(".ovs")!.getBoundingClientRect();
            const r = el.getBoundingClientRect();
            return Math.min(r.bottom, list.bottom) - Math.max(r.top, list.top) >= 44;
          })).toBe(true);
        }
      } else {
        await expect(picker).toBeHidden();
        await expect(page.locator("#tp [data-go]")).toHaveCount(5);
        for (const control of await page.locator("#tp [data-go]").all()) await reachable(control);
      }
      const scale = () => page.evaluate(() => globalThis.eval("s") as number);
      const start = await scale();
      const zoomIn = page.locator('[data-zoom="in"]');
      const zoomOut = page.locator('[data-zoom="out"]');
      await reachable(zoomIn, 44);
      await zoomIn.tap();
      expect(await scale()).toBeGreaterThan(start);
      await reachable(zoomOut, 44);
      await zoomOut.tap();
      expect(await scale()).toBeCloseTo(start, 5);
      await page.locator("#tp button.x").tap();
      await expect(page.locator("#zl")).toBeFocused();
    }
  }
});

test("a tree tapped near the bottom stays visible above its card and later warnings", async ({ page }, info) => {
  // Only the phone layout places a bottom card over the tapped location.
  test.skip(info.project.name === "desktop", "Compact card layout");
  await page.goto("/");
  const canvas = page.locator("#c");
  const point = await page.evaluate(() => globalThis.eval(`(() => {
    const tree = K.findIndex((kind, i) => vis(kind) && T[i] === 2);
    const x = Math.round(W * .53), y = Math.round(Hh * .72);
    clus = false; hwOn = false; home = null; s = 2;
    ox = x - X[tree] / 10 * s; oy = y - Y[tree] / 10 * s;
    draw();
    return { x, y };
  })()`));
  await canvas.tap({ position: point });
  await expect(page.locator("#card")).toBeFocused();
  const uncovered = () => page.evaluate(() => globalThis.eval(`(() => {
    if (sel < 0) return false;
    const rect = cv.getBoundingClientRect();
    const x = sx(X[sel] / 10) + rect.left, y = sy(Y[sel] / 10) + rect.top;
    return document.elementFromPoint(x, y) === cv;
  })()`));
  await expect.poll(uncovered).toBe(true);
  await page.evaluate(() => globalThis.eval("photoStatus('Some photo detail is missing.')"));
  await reachable(page.locator("#ph #retryPhoto"), 44);
  await reachable(page.locator("#ph .po"), 44);
  await expect(page.locator("#ph #retryPhoto")).toHaveAccessibleName("Retry Photo");
  expect(await page.locator("#ph .po").evaluate(button =>
    button.getBoundingClientRect().right <= document.getElementById("retryPhoto")!.getBoundingClientRect().left
  )).toBe(true);
  await expect.poll(uncovered).toBe(true);
  await page.keyboard.press("ArrowRight");
  const manual = await page.evaluate(() => globalThis.eval("[ox,oy,s]"));
  await page.evaluate(() => globalThis.eval("photoStatus()"));
  await page.evaluate(async () => {
    for (let i = 0; i < 4; i++) await new Promise<void>((done) => requestAnimationFrame(() => done()));
  });
  expect(await page.evaluate(() => globalThis.eval("[ox,oy,s]"))).toEqual(manual);
  await page.keyboard.press("Escape");
  await expect(canvas).toBeFocused();
  await expect(page.locator("#tl #photoState")).toHaveCount(1);
});

test("a cluster card supports map keys, then Escape returns to the same row", async ({ page }) => {
  await page.goto("/");
  // A wider system font used to wrap the heading when Back to Map appeared.
  await page.addStyleTag({ content: 'html,body{font-family:"DejaVu Sans",system-ui}' });
  const panel = page.locator("#panelNav");
  const headingHeight = await panel.evaluate(el => el.offsetHeight);
  await page.locator("#t-spots").click();
  const row = page.locator("#sp tr.s").nth(4);
  await row.scrollIntoViewIfNeeded();
  await row.focus();
  const scroll = await page.evaluate(() => scrollY);
  await page.keyboard.press("Enter");
  await expect(page.locator("#card")).toBeFocused();
  const camera = () => page.evaluate(() => globalThis.eval("[ox,s]") as number[]);
  const [left, scale] = await camera();
  await page.keyboard.press("ArrowLeft");
  expect((await camera())[0]).toBe(left + 70);
  await page.keyboard.press("Equal");
  expect((await camera())[1]).toBeGreaterThan(scale);
  await page.keyboard.press("Tab");
  await expect(page.locator("#card .x")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
  if (await page.evaluate(() => matchMedia("(max-width:780px)").matches)) {
    await expect(page.locator("#tomap")).toBeVisible();
  }
  expect(await panel.evaluate(el => el.offsetHeight)).toBe(headingHeight);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeCloseTo(scroll, 0);
});

test("a loading notice cannot push a cluster outline under the details", async ({ page }, info) => {
  // Only the portrait phone layout stacks date controls above the details card.
  test.skip(info.project.name === "desktop", "Portrait details layout");
  await page.goto("/");
  for (const height of info.project.name === "phone-320" ? [568, 740] : [844]) {
    await page.setViewportSize({ width: info.project.name === "phone-320" ? 320 : 390, height });
    await expect.poll(() => page.evaluate(() => globalThis.eval("Hh === map.clientHeight && W === map.clientWidth")), {timeout: 30_000}).toBe(true);
    await page.evaluate(() => globalThis.eval("closeCard(); say('Loading the photo…'); say.w=photo; goSpot(12)"));
    await expect(page.locator("#card")).toBeVisible();
    await expect(page.locator("#msg")).toBeHidden();
    const visible = await page.evaluate(() => globalThis.eval(`(() => {
      const extents = bb(D.spots[selSpot].r), top = map.getBoundingClientRect().top;
      return { top:top+sy(extents[1]), bottom:top+sy(extents[3]),
        controls:$('ph').getBoundingClientRect().bottom, card:card.getBoundingClientRect().top,
        obstacles:['phn','photoState','msg','zc'].map(id=>[id,$(id).getBoundingClientRect().bottom]), Hh };
    })()`));
    expect(visible.top, JSON.stringify(visible)).toBeGreaterThanOrEqual(visible.controls);
    expect(visible.bottom, JSON.stringify(visible)).toBeLessThanOrEqual(visible.card);
  }
});

test("Undo keeps focus and Done returns it to the ruler", async ({ page }) => {
  await page.goto("/");
  await page.locator("#zm").press("Enter");
  await page.evaluate(() => globalThis.eval("meas.push([700,800],[720,885],[790,920]);measText()"));
  await page.locator("#mu").press("Enter");
  await expect(page.locator("#mu")).toBeFocused();
  await page.locator("#md").press("Enter");
  await expect(page.locator("#zm")).toBeFocused();
  await expect(page.locator("#zm")).toHaveAttribute("aria-pressed", "false");
});
