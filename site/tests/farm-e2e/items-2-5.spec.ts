import { expect, test, type Page } from "@playwright/test";

function faultsOf(page: Page) {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  return faults;
}

test("Item 2: Summary leads with live pines and shows trust caveats beside numbers", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  const sum = page.locator("#p-sum");
  await expect(sum).toContainText("likely live pines across all six tracts");
  await expect(sum).toContainText("estimated in Tracts 2 to 4 (distinct from the 5822 dead pine dots marked across all six tracts)");
  await expect(sum).toContainText("Nothing was checked on the ground.");
  const kpiLabs = await sum.locator(".kpis.est .kpi .lab").allTextContents();
  expect(kpiLabs[0]).toContain("live pines (all tracts)");
  expect(kpiLabs[1]).toContain("likely dead dots");
  expect(kpiLabs[2]).toContain("possible dead dots");
  await expect(sum).toContainText("~25%");
  await expect(sum).toContainText("82% (74–89)");
  await expect(sum).toContainText("about a third");
  await expect(sum).toContainText("not tested in Tracts 1, 5 or 6");
  expect(faults).toEqual([]);
});

test("Item 3: keyboard focus, Enter on canvas, Escape in card, Space on rows, tab arrows", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");

  // Tab arrow navigation
  const tabSum = page.locator("#t-sum");
  await tabSum.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#t-lay")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#t-lay")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(tabSum).toHaveAttribute("aria-selected", "true");

  // Space on cluster row opens card with dialog role, focuses card, announces
  await page.locator("#t-spots").click();
  const firstSpot = page.locator("#sp tr.s").first();
  await firstSpot.focus();
  await page.keyboard.press("Space");
  const card = page.locator("#card");
  await expect(card).toBeVisible();
  await expect(card).toHaveAttribute("role", "dialog");
  await expect(card).toBeFocused();
  await expect(page.locator("#ann")).toContainText("details opened");
  // Escape inside card closes it
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(page.locator("#ann")).toContainText("Details closed.");

  // Space on tract row navigates
  await page.locator("#t-tracts").click();
  const firstTract = page.locator("#p-tracts tr.s").first();
  await firstTract.focus();
  await page.keyboard.press("Space");
  await expect(page.locator("#td")).toContainText("Tract 1");

  // Canvas Enter inspects centered feature
  await page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    const sp = g("D").spots[0];
    g("fit")(g("bb")(sp.r), 80);
    g("home", null);
  }).catch(() => {});
  await page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    const sp = g("D").spots[0];
    (0, eval)(`selSpot=-1;clus=true;home=null;s=8;ox=W/2-(${sp.x})*s;oy=Hh/2-(${sp.y})*s;draw();`);
  });
  const canvas = page.locator("#c");
  await canvas.focus();
  await page.keyboard.press("Enter");
  await expect(card).toBeVisible();
  await expect(card).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card).toBeHidden();
  await expect(canvas).toBeFocused();

  expect(faults).toEqual([]);
});

test("Item 4: Title Case buttons and plain wording", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  await expect(page.locator("#full")).toContainText("Full Screen");
  await expect(page.locator("#full")).toHaveAttribute("aria-label", "Full Screen");
  await page.locator("#full").click();
  await expect(page.locator("#full")).toHaveAttribute("aria-label", "Exit Full Screen");
  await page.locator("#full").click();
  await expect(page.locator("#full")).toHaveAttribute("aria-label", "Full Screen");
  await expect(page.locator("#b-spots")).toHaveText("See the Largest Clusters");
  await expect(page.locator("#b-sv")).toHaveText("Show This on the Map");
  await expect(page.locator("#p-sum")).toContainText("hidden under taller trees");
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay")).toContainText("Elevation & Old Maps");
  await expect(page.locator("#p-lay")).toContainText("Reset All Sliders");
  const fadeAria = await page.locator('#p-lay [data-tr]').first().getAttribute("aria-label");
  expect(fadeAria).toMatch(/^fade of /);
  await page.locator("#t-help").click();
  await expect(page.locator("#p-help")).toContainText("fade slider");
  await page.locator("#zm").click();
  await expect(page.locator("#md")).toHaveText("Done");
  await page.locator("#md").click();
  expect(faults).toEqual([]);
});

test("Item 5: print CSS hides panels/cards and shows readable key and scale bar", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  // Open card and layers panel first
  await page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    g("openCard")("<h3>Test Card</h3><p>Body</p>");
    g("tpSet")(true);
  });
  await page.emulateMedia({ media: "print" });
  for (const sel of ["#side", "#zc", "#ph", "#phn", "#msg", "#card", "#tp", "#full", "#tomap", "#tip", "#mk", "#ann", "#none"]) {
    const disp = await page.locator(sel).evaluate((el) => getComputedStyle(el).display);
    expect(disp, `${sel} hidden in print`).toBe("none");
  }
  const mlDisp = await page.locator("#ml").evaluate((el) => getComputedStyle(el).display);
  expect(mlDisp).toBe("block");
  const keyDisp = await page.locator("#keyContent").evaluate((el) => getComputedStyle(el).display);
  expect(keyDisp).toBe("block");
  const scBg = await page.locator("#sc").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(scBg).toBe("rgb(255, 255, 255)");
  const scBarBg = await page.locator("#sc i").evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(scBarBg).toBe("rgb(27, 31, 26)");
  expect(faults).toEqual([]);
});
