import { expect, test, type Page } from "@playwright/test";

function faultsOf(page: Page) {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  return faults;
}

test("estimated trees stay distinct from mapped dots and include coverage and uncertainty", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  const sum = page.getByRole("tabpanel", { name: "Summary" });
  await expect(sum.locator(".estimate.live")).toContainText("Live PinesAll six tracts~45,100(43,400–47,000)");
  await expect(sum.locator(".estimate.dead")).toContainText("Standing DeadTracts 2 to 4~4300(3800–4900)");
  await expect(sum).toContainText("No trees were checked on the ground.");
  await expect(sum.locator(".mark dt")).toHaveText(["live pine dots", "likely dead pines", "possible dead pines"]);
  await expect(sum.locator(".mark dd")).toHaveText(["50,994", "4494", "1328"]);
  await expect(sum).toContainText("5822 dead pine dots include possible ones");
  await expect(sum).toContainText("hardwoods that lost their leaves");
  const notes = sum.locator(".countNotes");
  await notes.locator("summary").click();
  await expect(notes.locator("p").first()).toBeVisible();
  for (const phrase of ["~25%", "82% (74–89)", "about a third", "too few checks"]) {
    await expect(notes).toContainText(phrase);
  }
  expect(faults).toEqual([]);
});

test("keyboard focus, Enter on canvas, Escape in card, Space on rows, tab arrows", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");

  // Tab arrow navigation
  const tabSum = page.locator("#t-sum");
  await tabSum.focus();
  await page.keyboard.press("ArrowRight");
  await expect(page.locator("#t-lay")).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#t-lay")).toBeFocused();
  await expect(page.locator('[role="tab"][tabindex="0"]')).toHaveCount(1);
  await expect(tabSum).toHaveAttribute("tabindex", "-1");
  await page.keyboard.press("ArrowLeft");
  await expect(tabSum).toHaveAttribute("aria-selected", "true");

  const layers = page.locator("#zl");
  await layers.press("Enter");
  await expect(page.locator("#tp .nav button").first()).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("#tp")).toBeHidden();
  await expect(layers).toBeFocused();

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

test("Title Case buttons and plain wording", async ({ page }) => {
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

test("print CSS hides panels/cards and shows readable key and scale bar", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  // Print a historical photo with the December tree estimates on top.
  await page.locator('#ph select[data-s="photo"]').selectOption("jan");
  await page.locator('#ph select[data-s="ov"]').selectOption("dec");
  // Open card and layers panel first
  await page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    g("openCard")("<h3>Test Card</h3><p>Body</p>");
    g("tpSet")(true);
  });
  // Print a single bitmap with the original scale and north indicator.
  const snapshot = await page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
    const before = [canvas.width, canvas.height];
    window.dispatchEvent(new Event("beforeprint"));
    const paper = document.querySelector<HTMLCanvasElement>("#paper")!;
    // Read the physical bitmap, including the scale and north indicator.
    const ctx = paper.getContext("2d")!;
    const q = devicePixelRatio;
    const origin = paper.height - Math.round(42*q);
    const width = Number.parseFloat(document.querySelector<HTMLElement>("#scb")!.style.width);
    const bar = ctx.getImageData(0,origin+Math.round(28*q),paper.width,1).data;
    const dark = (i:number) => bar[i*4]<80 && bar[i*4+1]<80 && bar[i*4+2]<80 && bar[i*4+3]>220;
    const from = Math.ceil(5*q), end = Math.floor((width+3)*q);
    const ink = Array.from({length:Math.max(0,end-from)},(_,i)=>dark(from+i));
    const north = ctx.getImageData(paper.width-Math.round(38*q),origin,Math.round(38*q),Math.round(26*q)).data;
    const hasNorth = north.some((v,i)=>i%4===0 && v<80 && north[i+3]===255);
    return { before, after: [paper.width, paper.height], hasNorth,
      hasBar: ink.length>0 && ink.every(Boolean) && !dark(Math.ceil((width+6)*q)) };
  });
  expect(snapshot.after[0]).toBeGreaterThan(0);
  expect(snapshot.after[0]).toBeLessThanOrEqual(snapshot.before[0]);
  expect(snapshot.after[1]).toBeGreaterThan(42);
  expect(snapshot.hasBar).toBe(true);
  expect(snapshot.hasNorth).toBe(true);
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#paper")).toBeVisible();
  await expect(page.locator("#printDates")).toHaveText("Photo · January 2022");
  await expect(page.locator("#printEstimates h2")).toHaveText("Estimated Pines · December 2026");
  await expect(page.locator("#printScope")).toBeVisible();
  await expect(page.locator("#printScope")).toHaveText("Map Key · All Six Tracts");
  await expect(page.locator("#printEstimates")).toContainText("Standing dead, Tracts 2 to 4");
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
  await expect(page.locator("#sc")).toBeHidden();
  await page.emulateMedia({ media: "screen" });
  await page.evaluate(() => window.dispatchEvent(new Event("afterprint")));
  await expect(page.locator("#c")).toBeVisible();
  await expect(page.locator("#paper")).toBeHidden();
  expect(faults).toEqual([]);
});
