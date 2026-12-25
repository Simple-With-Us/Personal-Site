import { expect, test, type Locator, type Page } from "@playwright/test";

async function expectDateFocus(field: Locator) {
  await expect(field).toBeFocused();
  await expect(field.locator("..")).toHaveCSS("outline-style", "solid");
  expect(await field.evaluate(select => {
    const r = select.getBoundingClientRect();
    return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2) === select;
  }), "The focused date must also accept a tap").toBe(true);
}

async function expectClearClusterNumber(page: Page) {
  await expect.poll(() => page.evaluate(() => {
    const marker = globalThis.eval("CLB.find(box => box[4] === selSpot)") as
      [number, number, number, number] | undefined;
    if (!marker) return false;
    const [left, top, right, bottom] = marker;
    const canvas = document.querySelector("#c")!;
    const bounds = canvas.getBoundingClientRect();
    return [left + 1, right - 1].every(x => [top + 1, bottom - 1].every(y =>
      document.elementFromPoint(bounds.left + x, bounds.top + y) === canvas,
    ));
  }), "The selected cluster number must stay exposed").toBe(true);
}

for (const [width, height] of [[320, 480], [480, 270], [568, 320], [667, 375]]) {
  test(`a point card leaves the date controls reachable at ${width} × ${height}`, async ({ page }, info) => {
    // Each case sets its own window size, so one touch project covers them all.
    test.skip(info.project.name !== "phone-320", "Run the short-size matrix once with touch enabled");
    await page.setViewportSize({ width, height });
    await page.goto("/");

    const photo = page.getByRole("combobox", { name: "photo date", exact: true });
    const overlay = page.getByRole("combobox", { name: "overlay date", exact: true });
    await page.locator("#c").focus();
    await page.keyboard.press("Tab");
    await expectDateFocus(photo);
    await page.keyboard.press("ArrowDown");
    await expect(photo).toHaveValue("feb");
    await page.keyboard.press("ArrowUp");
    await expect(photo).toHaveValue("dec");
    await page.keyboard.press("Tab");
    await expectDateFocus(overlay);
    await page.keyboard.press("ArrowDown");
    await expect(overlay).toHaveValue("dec");

    await page.getByRole("tab", { name: "Clusters" }).tap();
    const search = page.getByRole("searchbox", { name: "Cluster Number" });
    await search.fill("181");
    await search.press("Enter");
    const card = page.locator("#card");
    await expect(card).toContainText("Cluster 181");
    await expect(card).toBeFocused();

    // Work back through the map toolbar to the date controls in natural order.
    for (let steps = 0; steps < 12; steps++) {
      if (await overlay.evaluate(el => el === document.activeElement)) break;
      await page.keyboard.press("Shift+Tab");
    }
    await expectDateFocus(overlay);
    await page.keyboard.press("ArrowUp");
    await expect(overlay).toHaveValue("");
    await page.keyboard.press("ArrowDown");
    await expect(overlay).toHaveValue("dec");
    await page.keyboard.press("Shift+Tab");
    await expectDateFocus(photo);
    await page.keyboard.press("ArrowDown");
    await expect(photo).toHaveValue("feb");
    await expect(card).toContainText("Cluster 181");
    await expectClearClusterNumber(page);

    const camera = () => page.evaluate(() => globalThis.eval("[ox,oy,s,selSpot]") as number[]);
    const before = await camera();
    await card.getByRole("button", { name: "More Details" }).tap();
    const sheet = page.locator("#detailSheet");
    await expect(sheet).toBeVisible();
    await expect(sheet).toHaveAccessibleName(/Cluster 181/);
    await sheet.getByRole("button", { name: "Back to Map" }).tap();
    await expect(sheet).toBeHidden();
    await expect(card).toBeVisible();
    await expectClearClusterNumber(page);
    expect(await camera()).toEqual(before);
  });
}
