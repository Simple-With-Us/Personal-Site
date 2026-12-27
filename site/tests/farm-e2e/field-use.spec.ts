import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";

function faultsOf(page: Page) {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  return faults;
}

test("estimated trees stay distinct from mapped dots and include coverage and uncertainty", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  const sum = page.getByRole("tabpanel", { name: "Summary" });
  await expect(sum.locator(".estimate.live")).toContainText("Live PinesEstimate · All 6 tracts~45,100pines seen from above(roughly 41,000–50,000)");
  await expect(sum.locator(".estimate.dead")).toContainText("Standing DeadEstimate · Tracts 2–4~4300(3800–4900)");
  await expect(sum).toContainText("These estimates and map dots come from earlier AI analysis of drone photos.");
  await expect(sum).toContainText("A tree-by-tree review is pending.");
  await expect(sum).toContainText("No trees were checked on the ground.");
  await expect(sum.locator(".mark dt")).toHaveText(["live pine dots", "likely dead pines", "possible dead pines"]);
  await expect(sum.locator(".mark dd")).toHaveText(["50,994", "4494", "1328"]);
  await expect(sum).toContainText("5822 dead pine dots include possible ones");
  await expect(sum).toContainText("hardwoods that lost their leaves");
  const notes = sum.locator(".countNotes");
  await notes.locator("summary").click();
  await expect(notes.locator("p").first()).toBeVisible();
  for (const phrase of ["82% (74–89)", "about a third", "too few checks"]) {
    await expect(notes).toContainText(phrase);
  }
  // The dead pine range leaves out reader differences, which the live pine range beside it includes.
  const dead = sum.locator("#summary-dead");
  await expect(dead).toContainText("allow only for which squares happened to be picked");
  await expect(dead).toContainText("rougher than the total");
  await expect(sum).toContainText("One AI reader judged that by eye on the original photos.");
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
  await expect(page.locator("#p-help")).toContainText("drone photos taken November 30 through December 2");
  await expect(page.locator("#p-help")).toContainText("Some trees have no dot.");
  await expect(page.locator("#p-help")).toContainText("Tap a tree dot");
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
  const key = page.locator("#keyContent");
  await expect(key).not.toContainText("possible dead pine dots");
  await page.evaluate(() => globalThis.eval("ovSet(BYO.d5,true)"));
  const keyButton = page.locator("#mk");
  if (await keyButton.isVisible() && await keyButton.getAttribute("aria-expanded") === "false") await keyButton.click();
  for (const label of ["likely dead pine dots", "possible dead pine dots"]) {
    await expect(key.locator(".lg").filter({ hasText: label })).toBeVisible();
  }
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
  for (const label of ["likely dead pine dots", "possible dead pine dots"]) {
    await expect(key.locator(".lg").filter({ hasText: label })).toBeVisible();
  }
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

// December 2026 live pines by tract, then all six:  likely, low, high, and as the page writes them.
const PINES = [
  { likely: "230", low: "150", high: "550", csv: ["230", "150", "550"] },
  { likely: "8000", low: "6800", high: "9400", csv: ["8000", "6800", "9400"] },
  { likely: "19,700", low: "18,100", high: "21,800", csv: ["19700", "18100", "21800"] },
  { likely: "13,200", low: "11,500", high: "15,100", csv: ["13200", "11500", "15100"] },
  { likely: "3900", low: "3100", high: "4900", csv: ["3900", "3100", "4900"] },
  { likely: "33", low: "20", high: "370", csv: ["33", "20", "370"] },
  { likely: "45,100", low: "41,000", high: "50,000", csv: ["45100", "41000", "50000"] },
];
const OLD_TOTAL = /43,?400\s*\u2013\s*47,?000/;

test("the page, each tract and the saved table give the same live pine range", async ({ page }) => {
  const faults = faultsOf(page);
  await page.goto("/");
  const body = page.locator("body");
  await expect(body).not.toContainText(OLD_TOTAL);
  // one explanation of the range, in one place
  expect((await body.textContent())!.split("It is a rough range.")).toHaveLength(2);
  await expect(page.locator("#summary-trust")).toContainText("allow only for which squares happened to be picked");
  await page.getByRole("tab", { name: "Tracts" }).click();
  const rows = page.locator("#p-tracts table").first().locator("tbody tr");
  await expect(rows).toHaveCount(PINES.length);
  for (const [i, t] of PINES.entries()) {
    await expect(rows.nth(i)).toContainText(`~${t.likely}(${t.low}\u2013${t.high})`);
  }
  await page.locator("#dl summary").click();
  const [saved] = await Promise.all([page.waitForEvent("download"), page.locator('#dl button[data-file="estimates-by-tract.csv"]').click()]);
  const lines = (await readFile((await saved.path())!, "utf8")).trim().split("\n").map((line) => line.replace(/"[^"]*"/g, "date").split(","));
  const at = (name: string) => lines[0].indexOf(name);
  expect(lines.slice(1).map((r) => [r[at("live_pines_estimated")], r[at("live_pines_low")], r[at("live_pines_high")]])).toEqual(PINES.map((t) => t.csv));
  expect(lines.slice(1).every((r) => r[at("what_the_ranges_cover")].startsWith("December 2026 live pine ranges are rough"))).toBe(true);
  for (const [i, t] of PINES.slice(0, 6).entries()) {
    await page.evaluate((n) => (0, eval)("goTract")(n), i);
    await expect(page.locator("#td")).toContainText(`estimated live pines: ~${t.likely} (${t.low}\u2013${t.high})`);
    await expect(body).not.toContainText(OLD_TOTAL);
  }
  expect(faults).toEqual([]);
});

test("the headline range stays whole at narrow, phone and wide sizes and in print", async ({ page }) => {
  // the numbers never split, and nothing runs past the box that holds them
  const fits = (box: string, numbers: string) =>
    page.evaluate(([b, n]) => {
      const outer = document.querySelector(b)!.getBoundingClientRect();
      const range = document.querySelector(n)!;
      const inner = range.getBoundingClientRect();
      return { lines: range.getClientRects().length, inside: inner.width > 0 && inner.left >= outer.left - 0.5 && inner.right <= outer.right + 0.5 };
    }, [box, numbers]);
  for (const [width, height] of [[320, 568], [390, 844], [1500, 900]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator(".estimate.live")).toContainText("pines seen from above(roughly 41,000\u201350,000)");
    expect(await fits(".estimate.live", ".estimate.live .rg .rg"), `${width} px`).toEqual({ lines: 1, inside: true });
  }
  await page.evaluate(() => window.dispatchEvent(new Event("beforeprint")));
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("#printEstimates")).toContainText("~45,100 pines seen from above (roughly 41,000\u201350,000)");
  await expect(page.locator("body")).not.toContainText(OLD_TOTAL);
  expect(await fits("#printEstimates", "#printEstimates .rg")).toEqual({ lines: 1, inside: true });
});

test("a tree's card says that an AI reader looked at it on five dates", async ({ page }) => {
  await page.goto("/");
  const card = (tree: string) => page.evaluate((pick) => {
    const g = (code: string) => (0, eval)(code);
    g(`(()=>{const i=${pick};sel=i;treeCard(i)})()`);
    return document.getElementById("card")!.textContent!;
  }, tree);
  const settled = await card("[...LE].find(i=>!NEW.has(i))"), open = await card("[...PE].find(i=>!NEW.has(i)&&!LE.has(i)&&!LG.has(i))");
  expect(settled).toContain("An AI reader looked at this tree on photos from five dates.\u00a0 It was green in two or more Winters");
  expect(open).toContain("An AI reader looked at this tree on photos from five dates and could not settle it.\u00a0 ");
  for (const text of [settled, open]) expect(text).not.toMatch(/\bwe read\b|by eye/i);
});

test("the April 2021 note says which tracts its squares were in", async ({ page }) => {
  await page.goto("/");
  await page.locator("#ph [data-s=photo]").selectOption("p2021");
  await expect(page.locator("#p-sum")).toContainText("48 random squares, 16 in each of Tracts 2 to 4, read by AI readers");
});

test("the dead pine figures say they are rounded, and Tract 3's own figure says it may be too low", async ({ page }) => {
  const low = "Tract 3\u2019s figure may be too low.\u00a0 A new count is under way.";
  await page.goto("/");
  // why the sentence is there: the tracts add to 100 less than the total
  const [total, tracts] = await page.evaluate(() => {
    const facts = (0, eval)("D.facts");
    return [facts.all.est_dead[0], facts.tracts.filter((t: { est_dead?: number[] }) => t.est_dead).map((t: { est_dead: number[] }) => t.est_dead[0])] as [number, number[]];
  });
  expect(tracts).toHaveLength(3);
  expect(total - tracts.reduce((sum, value) => sum + value, 0)).toBe(100);
  const summary = (await page.locator("#summary-dead").textContent())!;
  expect(summary).toContain("Figures are rounded, so they may not add up exactly.\u00a0 " + low);
  expect(summary.split(low)).toHaveLength(2);
  await page.locator("#t-tracts").click();
  for (const tract of [0, 1, 2, 3, 4, 5]) {
    await page.locator(`#p-tracts tr.s[data-i="${tract}"]`).click();
    const details = page.locator("#td");
    // the card must be this tract's before a missing sentence means anything
    await expect(details).toContainText(`Tract ${tract + 1}`);
    if (tract === 2) await expect(details).toContainText(low);
    else await expect(details).not.toContainText(low);
  }
});
