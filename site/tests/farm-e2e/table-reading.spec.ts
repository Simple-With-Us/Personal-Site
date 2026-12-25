import { expect, test, type Page } from "@playwright/test";

async function expectLocalScroll(page: Page, selector: string, label: string) {
  const box = page.locator(selector + " .tableScroll[tabindex]").first();
  await expect(box).toHaveAccessibleName(new RegExp("^" + label + " table [0-9]+, scroll across"));
  await expect(box).toHaveRole("region");
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await box.focus();
  await expect(box).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => box.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => scrollX)).toBe(0);
}

test("large type scrolls within the active table and keeps every column reachable", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("console", line => {
    if (line.type() === "error" && line.text().includes("ResizeObserver")) errors.push(line.text());
  });
  await page.addInitScript(() => window.addEventListener("error", event => {
    if (event.message.includes("ResizeObserver")) console.error(event.message);
  }));
  await page.setViewportSize({ width: 550, height: 320 });
  await page.goto("/");
  const style = await page.addStyleTag({ content: `
    #side{padding-inline:44px}
    .pane table th,.pane table td,.pane table span,.pane table div{font-size:30px!important}
  ` });
  await page.locator("#t-tracts").click();
  await expectLocalScroll(page, "#p-tracts", "Tracts");
  const row = page.locator('#p-tracts tr[data-i="2"]');
  await row.press("Space");
  await expect(page.locator("#td h2")).toHaveText("Tract 3");
  await page.locator("#t-lay").click();
  await expectLocalScroll(page, "#ln", "Layers");
  await page.locator("#t-sum").click();
  await page.locator("#summary-survival summary").click();
  await expectLocalScroll(page, "#summary-survival", "Summary");
  await page.locator("#tomap").click();
  await page.locator('#ph select[data-s="photo"]').selectOption("p2018a");
  await expectLocalScroll(page, "#p-sum", "Summary");
  await style.evaluate(el => el.remove());
  await page.setViewportSize({ width: 844, height: 390 });
  const first = page.locator("#p-sum .tableScroll").first();
  await expect(first).toBeVisible();
  await expect(page.locator("#p-sum .tableScroll[tabindex]")).toHaveCount(0);
  await expect(first).not.toHaveAttribute("role");
  expect(errors).toEqual([]);
});

test("enlarged density estimates leave room for their ranges", async ({ page }) => {
  await page.goto("/");
  await page.locator("#summary-acre summary").click();
  await page.addStyleTag({ content: ".row > b {font-size:40px}" });
  const rows = page.locator("#summary-acre .row");
  await expect(rows.first()).toBeVisible();
  const gaps = await rows.evaluateAll(items => items.map(row => {
    const estimate = row.querySelector("b")!;
    const range = row.querySelector("span")!;
    return range.getBoundingClientRect().left - estimate.getBoundingClientRect().left - estimate.scrollWidth;
  }));
  expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8);
});

test("portrait estimates and layer labels reflow before reaching adjacent controls", async ({ page }) => {
  await page.goto("/");
  for (const width of [320,390]) {
    await page.setViewportSize({ width, height: 740 });
    await page.locator("#t-sum").click();
    const estimates = page.locator(".estimates .estimate");
    const sameLine = () => estimates.evaluateAll(items =>
      items[0].getBoundingClientRect().top === items[1].getBoundingClientRect().top);
    await expect(estimates).toHaveCount(2);
    expect(await sameLine()).toBe(true);
    const style = await page.addStyleTag({ content: `
      .estimate b,.kpi .big{font-size:50px}
      .estimate span,.kpi .rg,.dates label span,.nm small{font-size:27px}
      .nm{font-size:32px}
    ` });
    expect(await sameLine()).toBe(false);
    expect(await estimates.evaluateAll(items => items.every(e => e.scrollWidth <= e.clientWidth))).toBe(true);
    await page.locator("#t-lay").click();
    const labelFit = () => page.locator("#p-lay .or").evaluateAll(rows => rows.every(el => {
      const note = el.querySelector(".nm small")!;
      const end = el.querySelector(".ib")?.getBoundingClientRect().left ?? el.getBoundingClientRect().right;
      return note.getBoundingClientRect().right <= end + 1 &&
        el.querySelector(".nm")!.getBoundingClientRect().right <= end + 1;
    }));
    expect(await labelFit()).toBe(true);
    expect(await page.locator("#p-lay .dates label span").evaluateAll(nodes =>
      nodes.length > 0 && nodes.every(e => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    await page.locator("#t-sum").click();
    const photo = page.locator('#ph select[data-s="photo"]');
    await photo.selectOption("p2019");
    const historical = page.locator(".kpis.one .kpi");
    await expect(historical).toHaveCount(2);
    expect(await historical.evaluateAll(items => items.every(e => e.scrollWidth <= e.clientWidth))).toBe(true);
    await photo.selectOption("dec");
    await style.evaluate(el => el.remove());
  }
});

test("enlarged cluster columns keep their numbers aligned and filters remove hidden scroll stops", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.goto("/");
  await page.locator("#t-spots").click();
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.evaluate(() => window.addEventListener("error", event => {
    if (event.message.includes("ResizeObserver")) document.body.dataset.resizeError = event.message;
  }));
  const active = page.locator("#p-spots .tableScroll[tabindex]");
  await expect(page.locator("#clusterTable")).toBeVisible();
  await expect(active).toHaveCount(0);
  const style = await page.addStyleTag({ content: "#clusterTable :is(th,td){font-size:30px}" });
  await expectLocalScroll(page, "#p-spots", "Clusters");
  expect(await page.locator("#clusterTable :is(td,th)").evaluateAll(cells =>
    cells.every(e => e.scrollWidth <= e.clientWidth + 1))).toBe(true);
  await page.locator("#sp tr").first().focus();
  await page.keyboard.press("End");
  await expect(page.locator("#sp tr").last()).toBeFocused();
  await expect(page.locator("#clusterTable th").first()).toBeInViewport();
  await page.locator("#clusterFind").fill("99999");
  await expect(active).toHaveCount(0);
  await expect(page.locator("#p-spots .tableHint")).toBeHidden();
  await page.locator("#clusterFind").clear();
  await expect(active).toHaveCount(1);
  await page.setViewportSize({ width: 720, height: 900 });
  await expect(active).toHaveCount(0);
  await page.setViewportSize({ width: 320, height: 568 });
  await expect(active).toHaveCount(1);
  expect(await page.evaluate(() => document.body.dataset.resizeError)).toBeUndefined();
  expect(errors).toEqual([]);
  await style.evaluate(el => el.remove());
  await expect(active).toHaveCount(0);
});
