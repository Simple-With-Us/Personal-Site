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
