import { expect, test } from "@playwright/test";

test("the full details keep the original map position and return to the same selection", async ({page}, info) => {
  const desktop = info.project.name === "desktop";
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "clipboard", {value: {writeText: async (value: string) => {
      document.body.dataset.copied = value;
    }}});
  });
  await page.goto("/");
  await page.getByRole("tab", {name: "Clusters"}).click();
  const search = page.getByRole("searchbox", {name: "Cluster Number"});
  await search.fill("181");
  await search.press("Enter");
  const card = page.locator("#card");
  await expect(card).toContainText("Cluster 181");
  const more = card.locator(".more");
  if (desktop) {
    await expect(more).toBeHidden();
    await expect(card.getByRole("button", {name: "Copy Position"})).toBeVisible();
    return;
  }
  const camera = () => page.evaluate(() => globalThis.eval("[ox,oy,s,selSpot]") as number[]);
  const before = await camera();
  const sheet = page.locator("#detailSheet");
  await more.tap();
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAccessibleName(/Cluster 181/);
  await expect(sheet).toContainText("live pine dots nearby");
  await expect.poll(() => sheet.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await expect(sheet.getByRole("link", {name: "Open in Google Maps"})).toHaveAttribute("href", /^https:\/\/www\.google\.com\/maps\/search/);
  await sheet.getByRole("button", {name: "Copy Position"}).tap();
  await expect(sheet.getByRole("status")).toHaveText("Position copied.");
  await expect(page.locator("body")).toHaveAttribute("data-copied", await card.locator("[data-copy]").getAttribute("data-copy") ?? "missing");
  await sheet.getByRole("button", {name: "Back to Map"}).tap();
  await expect(sheet).toBeHidden();
  await expect(card).toBeVisible();
  await expect.poll(camera).toEqual(before);
  await more.focus();
  await more.press("Enter");
  await expect(sheet).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await expect(more).toBeFocused();
  await expect(page).toHaveURL(/spot=181/);
  await expect.poll(camera).toEqual(before);
  await card.locator(".x").click();
  await expect(search).toBeFocused();
});
