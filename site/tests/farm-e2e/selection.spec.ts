import { expect, test } from "@playwright/test";

test("opening Layers preserves the selected cluster and zooming keeps its marker in place", async ({page}, info) => {
  await page.goto("/#spot=4");
  const card = page.locator("#card");
  await expect(card).toContainText("Cluster 4");
  const layers = page.locator("#zl");
  const camera = () => page.evaluate(() => globalThis.eval(
    "[sx(D.spots[selSpot].x),sy(D.spots[selSpot].y),s,card.scrollTop]"
  ) as number[]);
  await card.evaluate(el => {el.scrollTop = 42;});
  const first = await camera();
  await layers.focus();
  await layers.press("Enter");
  await expect(layers).toHaveAttribute("aria-expanded", "true");
  if (info.project.name === "desktop") {
    await expect(card).toBeVisible();
  } else {
    await expect(card).toBeHidden();
    await page.getByRole("button", {name: "Zoom In", exact: true}).tap();
  }
  await page.keyboard.press("Escape");
  await expect(layers).toBeFocused();
  await expect(card).toBeVisible();
  await expect(card).toContainText("Cluster 4");
  await expect(page).toHaveURL(/spot=4/);
  const last = await camera();
  expect(last[0]).toBeCloseTo(first[0], 3);
  expect(last[1]).toBeCloseTo(first[1], 3);
  expect(last[2]).toBeCloseTo(info.project.name === "desktop" ? first[2] : first[2]*1.6, 3);
  expect(last[3]).toBe(first[3]);
});

test("after a turn to landscape the selected marker and tract controls remain reachable", async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.goto("/#spot=4");
  await page.locator("#zl").click();
  await page.setViewportSize({width:568,height:320});
  await expect.poll(() => page.evaluate(() => globalThis.eval("W===map.clientWidth && Hh===map.clientHeight")), {timeout: 30_000}).toBe(true);
  await page.locator("#tp button.x").click();
  const markerVisible = () => page.evaluate(() => globalThis.eval(`(() => {
    const p=D.spots[selSpot],m=map.getBoundingClientRect();
    return W===map.clientWidth && Hh===map.clientHeight &&
      document.elementFromPoint(sx(p.x)+m.left, sy(p.y)+m.top)===cv;
  })()`));
  await expect.poll(markerVisible).toBe(true);
  await page.setViewportSize({width:320,height:568});
  await expect.poll(markerVisible).toBe(true);
  await page.setViewportSize({width:568,height:320});
  await expect.poll(markerVisible).toBe(true);
  await page.locator("#card button.x").click();
  await page.locator("#t-tracts").click();
  await page.locator('#p-tracts tr[data-i="2"]').click();
  await expect(page.locator("#tractList")).toBeInViewport({ratio:.95});
  await expect(page.locator("#zf")).toBeInViewport();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth<=innerWidth)).toBe(true);
});

test("choosing a tract puts its dated details first with a return to the selected row", async ({page}) => {
  await page.goto("/");
  await page.getByRole("tab", {name: "Tracts", exact:true}).click();
  const chosen = page.locator('#p-tracts tr[data-i="2"]');
  await chosen.click();
  const details = page.locator("#td");
  await expect(details.getByRole("heading")).toHaveText("Tract 3");
  await expect(details).toContainText("December 2026");
  await expect(details).toContainText("estimated standing dead pines");
  await expect(details).toContainText("Mapped Dots");
  await expect(details).toContainText("15,459 of the 16,599");
  await expect(details.getByRole("heading")).toBeInViewport();
  await expect.poll(() => details.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  await details.getByRole("button", {name:/All Tracts/}).click();
  await expect(chosen).toBeFocused();
  await expect(chosen).toBeInViewport();
  if (await page.locator("#tomap").isVisible()) await page.locator("#tomap").click();
  await page.locator("#zf").click();
  await expect(details).toBeHidden();
  await expect(page.locator("#p-tracts tr.sel")).toHaveCount(0);
});

test("tabbing back to the map from the reading panel uncovers the focused button", async ({page}, info) => {
  await page.goto("/");
  await page.getByRole("tab", {name: "Tracts", exact:true}).click();
  const share = page.locator("#share");
  if (info.project.name === "desktop") {
    await share.focus();
    await expect(share).toBeInViewport();
    return;
  }
  await page.evaluate(() => scrollTo({top: document.body.scrollHeight, behavior: "instant"}));
  await share.focus();
  await share.press("Shift+Tab");
  await expect.poll(() => page.evaluate(() => {
    const active = document.activeElement!;
    const rect = active.getBoundingClientRect();
    return document.getElementById("map")!.contains(active) &&
      active.contains(document.elementFromPoint(rect.x+rect.width/2, rect.y+rect.height/2));
  })).toBe(true);
});
