import { expect, test, type Locator } from "@playwright/test";

async function expectUncovered(target: Locator) {
  await expect.poll(() => target.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return rect.top >= -1 && rect.bottom <= innerHeight + 1 && el.contains(hit);
  })).toBe(true);
}

test("Statistics and Overview keep keyboard focus below the tabs", async ({ page }) => {
  await page.goto("/");
  // on a phone the panel peeks over the foot of the map until its handle lifts it
  const handle = page.locator("#sheetHandle");
  if (await handle.isVisible()) await handle.click();
  const pane = page.locator("#p-sum");
  const jump = pane.getByRole("button", { name: "Statistics", exact: true });
  const title = pane.getByRole("heading", { name: "Detailed Statistics" });
  await expectUncovered(jump);
  await jump.press("Enter");
  await expect(title).toBeFocused();
  await expectUncovered(title);
  await expect(pane.locator(".summaryTopic")).toHaveCount(6);
  await expect(pane.locator(".summaryTopic[open]")).toHaveCount(0);
  const acre = pane.locator("#summary-acre summary");
  const survival = pane.locator("#summary-survival summary");
  await acre.click();
  await survival.press("Space");
  await expect(pane.locator(".summaryTopic[open]")).toHaveCount(2);
  await expect(pane.locator("#summary-acre")).toContainText("per acre over all the land");
  const tables = pane.locator("#summary-survival table");
  await expect(tables).toHaveCount(2);
  await tables.last().scrollIntoViewIfNeeded();
  await expectUncovered(survival);
  await expect.poll(() => pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await pane.getByRole("button", { name: "Back to Summary Overview" }).click();
  await expect(jump).toBeFocused();
  await expectUncovered(jump);
  await expect(pane.locator(".summaryTopic[open]")).toHaveCount(2);
  await expect(pane.locator(".estimate.live")).toBeInViewport();
});

test("the likely cause is in view for December 2026, with its reasons and signs behind one line", async ({ page }) => {
  await page.goto("/");
  const handle = page.locator("#sheetHandle");
  if (await handle.isVisible()) await handle.click();
  const pane = page.locator("#p-sum");
  await expect(pane.getByRole("heading", { name: "Likely Cause Since February 2026" })).toBeVisible();
  await expect(pane.locator("#cause")).toContainText("Drought stress, then engraver (Ips) beetles.");
  const more = pane.locator("#summary-cause");
  await expect(more).not.toHaveAttribute("open");
  await more.locator("summary").click();
  // the numbers come from the same figures as the rest of the page
  const figures = await page.evaluate("[febGreen(0), al.likely, Math.max(...D.spots.map(s => s.k))].map(v => fmt(v))") as string[];
  for (const figure of figures) await expect(more).toContainText(figure);
  await expect(more).toContainText("Photos alone can’t prove a cause.");
  await expect(more).toContainText("~10.6 inches less rain than normal");
  const rain = more.getByRole("link", { name: "drought.gov", exact: true });
  await expect(rain).toHaveAttribute("href", "https://www.drought.gov/");
  await expect(rain).toHaveAttribute("rel", "noopener");
  await expect(more.getByRole("link", { name: /Texas A&M Forest Service/ })).toHaveAttribute("rel", "noopener");
  await expect.poll(() => pane.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  // it is about December 2026, so an older date doesn’t show it, and the open line stays open on the way back
  const photo = page.locator('#ph select[data-s="photo"]');
  await photo.selectOption("p2018a");
  await expect(pane.locator("#cause")).toHaveCount(0);
  await photo.selectOption("dec");
  await expect(more).toHaveAttribute("open");
});

for (const [width, height] of [[550, 320], [568, 320], [620, 350], [667, 375], [844, 390]]) {
  test(`a sideways phone at ${width}x${height} can reach Statistics directly below the map`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const jump = page.locator("#b-statistics");
    await expectUncovered(jump);
    const tabs = page.locator("#tabs button");
    const positions = () => tabs.evaluateAll(items => items.map(el => {
      const box = el.getBoundingClientRect();
      return [box.x, box.y - document.querySelector("#panelNav")!.getBoundingClientRect().y];
    }));
    const start = await positions();
    await jump.click();
    await expectUncovered(page.locator("#summary-statistics"));
    await expectUncovered(page.locator("#tomap"));
    await expectUncovered(page.locator("#share"));
    await expectUncovered(page.locator("#t-sum"));
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(await positions()).toEqual(start);
    expect(await page.locator("#top h1").evaluate(h => h.scrollWidth <= h.clientWidth)).toBe(true);
    await page.locator("#tomap").click();
    await expectUncovered(jump);
    for (const id of ["lay", "spots", "tracts", "help", "sum"]) {
      await page.locator("#t-" + id).click();
      expect(await positions()).toEqual(start);
    }
    await page.locator('#ph select[data-s="photo"]').selectOption("p2018a");
    expect(await positions()).toEqual(start);
  });
}

test("wider fallback fonts keep Statistics in reach on short screens", async ({ page }) => {
  await page.setViewportSize({ width: 550, height: 320 });
  await page.goto("/");
  await page.addStyleTag({ content: `
    #side, #side #tomap, #side #tabs button, #side #top h1 {
      font-family: "DejaVu Sans", sans-serif;
    }
  ` });
  for (const width of [550, 568, 620]) {
    await page.setViewportSize({ width, height: 320 });
    const jump = page.locator("#b-statistics");
    await expectUncovered(jump);
    await jump.click();
    for (const id of ["tomap", "share", "t-sum", "t-help", "summary-statistics"]) {
      await expectUncovered(page.locator("#" + id));
    }
    expect(await page.locator("#top h1").evaluate(h =>
      h.scrollWidth <= h.clientWidth && h.scrollHeight <= h.clientHeight + 1
    )).toBe(true);
    await page.locator("#tomap").click();
    await expectUncovered(jump);
  }
});

test("enlarged landscape labels leave Share and Back to Map usable", async ({ page }) => {
  await page.setViewportSize({ width: 568, height: 320 });
  await page.goto("/");
  await page.addStyleTag({ content: `
    #side { padding-inline:44px }
    #panelNav #top h1 { font-size:30px }
    #panelNav #tabs button { font-size:28px }
  ` });
  await page.locator("#b-statistics").click();
  await expectUncovered(page.locator("#tomap"));
  await expectUncovered(page.locator("#share"));
  await expectUncovered(page.locator("#t-sum"));
  await expectUncovered(page.locator("#t-help"));
  await page.locator("#tomap").click();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("the January photo and follow-up counts keep their separate denominators", async ({ page }) => {
  await page.goto("/");
  const pane = page.locator("#p-sum");
  await pane.locator("#summary-survival summary").click();
  const note = "The January 2018 photo shows 6717 pine marks in Tract 2.";
  await expect(pane.getByText(note, { exact: false })).toBeVisible();
  await expect(pane.locator("#summary-survival")).toContainText("the other 6716 spots");
  const table = pane.locator("#summary-survival table").first();
  await expect(table.locator("tbody tr td:nth-child(2)")).toHaveText([
    "January 2018", "6716", "419963%", "114617%", "72811%", "64310%",
  ]);
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay")).toContainText(note);
  await page.locator("#t-sum").click();
  const photo = page.locator('#ph select[data-s="photo"]');
  await photo.selectOption("p2018a");
  await expect(pane.locator(".summaryTopics")).toHaveCount(0);
  await expect(pane).toContainText("6717");
  await expect(pane).not.toContainText(note);
  await photo.selectOption("dec");
  await expect(pane.locator("#summary-survival")).toHaveCount(1);
  await expect(pane.locator("#summary-survival")).toHaveJSProperty("open", true);
  await pane.locator("#summary-survival summary").click();
  await pane.locator("#summary-photo summary").click();
  await pane.locator("#summary-counts summary").click();
  await photo.selectOption("p2018a");
  await photo.selectOption("dec");
  await expect(pane.locator("#summary-survival")).toHaveJSProperty("open", false);
  await expect(pane.locator("#summary-photo")).toHaveJSProperty("open", true);
  await expect(pane.locator("#summary-counts")).toHaveJSProperty("open", true);
  await page.reload();
  await expect(pane.locator("#b-statistics")).toBeVisible();
  await expect(pane.locator("details[open]")).toHaveCount(0);
});

test("the page says what its figures rest on, and claims no more", async ({ page }) => {
  await page.goto("/");
  // the words of every panel, also the closed parts, for the newest photo and for January 2022
  const words = () => page.evaluate(() => ["p-sum", "p-lay", "p-tracts", "p-help"].map(id => document.getElementById(id)!.textContent).join("\n").replace(/\s+/g, " "));
  const newest = await words();
  for (const said of [
    "two AI readers looking at the photos agreed with 82% (74–89) of likely dead dots",
    "These estimates add dead pines the map missed and leave out dots that weren’t dead pines:",
    "This assumes the dots count the same share of trees on pine acres as on the rest of the land.",
    "so some of these pines may have died.",
    "minus pines that seem to have died since",
    "In the model, the Tract 2 dam, built between 1984 and 1995, moved one draw.",
    "If those are open, no low spot in the model is held back by the road.",
    "Each live pine estimate sits above its map dot count. The last two columns count dots for likely and possible dead pines.",
    "In 65 checks against tree shadows, not measured trees,",
    "A tree dot marks an approximate spot in a photo. Look for the tree nearby. No one measured its position on the ground.",
    "The white lines come from county parcel records. Use a survey to locate a property line.",
    "Near the edges, tree labels, land cover colors and acreage figures can follow the old lines, up to 18 ft away.",
  ]) expect(newest).toContain(said);
  for (const claimed of ["Photo positions are good to", "Google Maps to walk to it", "photo checks confirmed", "the most that can have survived", "With those open", "Live pines are likely trees"]) {
    expect(newest).not.toContain(claimed);
  }
  await page.locator('#ph select[data-s="photo"]').selectOption("jan");
  const january = await words();
  expect(january).toContain("It includes drone photos taken on January 15 and 16, 2022.");
  expect(january).not.toContain("may be from another day");
});

test("the January and February views say who read the photo", async ({ page }) => {
  await page.goto("/");
  const photo = page.locator('#ph select[data-s="photo"]');
  for (const [date, who, other] of [["feb", "One AI reader made", "Software made"], ["jan", "Software made", "One AI reader made"]]) {
    await photo.selectOption(date);
    await expect(page.locator("#p-sum")).toContainText(`${who} these readings, and they can be wrong for a single tree.`);
    await expect(page.locator("#p-sum")).not.toContainText(other);
    await page.evaluate(() => (0, eval)("treeCard(Array.from(K).findIndex((k,i)=>k===0&&RD.feb.g[i]===1&&RD.jan.g[i]===1))"));
    await expect(page.locator("#card")).toContainText(`${who} this reading, and it can be wrong for a single tree.`);
  }
});

test("Help distinguishes the phone, photo and county outline at large text sizes", async ({page}) => {
  await page.goto("/#map=1&photo=dec&layers=tract&view=364,1211,16");
  const handle = page.locator("#sheetHandle");
  if (await handle.isVisible()) await handle.click();
  await page.locator("#t-help").click();
  const help = page.locator("#p-help");
  await expect(help).toBeVisible();
  for (const scale of [1, 2]) {
    await help.evaluate((node, value) => node.style.fontSize = (16 * value) + "px", scale);
    for (const message of [
      "The circle shows your device’s estimated accuracy, which can vary under trees.",
      "Photos and parcel lines can be off by a different amount.",
      "Use a survey to locate a property line. A fence may follow a different path.",
      "Nothing here was checked on the ground.",
      "Pine totals are estimates.",
    ]) {
      const row = help.locator("p").filter({hasText:message});
      await row.scrollIntoViewIfNeeded();
      await expect(row).toBeInViewport();
      expect(await row.evaluate(node => node.scrollWidth <= node.clientWidth+1)).toBe(true);
    }
  }
});
