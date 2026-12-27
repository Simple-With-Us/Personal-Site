import { expect, test, type Locator, type Page } from "@playwright/test";

// On an upright phone the map keeps the screen and the panel is a sheet that
// peeks over its foot with its handle, the title row and the tabs.  Both
// headline numbers lie in a strip over the foot of the map.  The map buttons
// sit in two joined groups of 44 px, with a free place above the four tools for
// the compass.  Wherever the sheet stops it cuts no map control, and with the
// text doubled every button stays in reach with nothing over it.

const PHONES = [[390, 844], [320, 568]];
// what can lie over the map
const ON_MAP = "#zoomPair,#mapTools,#tl,#msg,#card,#full,#sc,#ml,#peekFigures";
// what can lie over the sheet's own header
const IN_SHEET = "#sheetHandle,#top,#tabs,#gpsStatus";
const TABS = ["#t-sum", "#t-lay", "#t-spots", "#t-tracts", "#t-help"];

type Box = { name: string; x: number; y: number; w: number; h: number; shown: boolean };

const overlap = (a: Box, b: { x: number; y: number; w: number; h: number }) =>
  a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;

async function openPhone(page: Page, width: number, height: number, path = "/") {
  await page.setViewportSize({ width, height });
  await page.goto(path);
  await expect(page.locator("#peekFigures .peekFigure")).toHaveCount(2);
}

// True when the whole control is on screen and the page shows it, not another element over it.
async function expectUncovered(target: Locator, what = "the control") {
  await expect.poll(() => target.evaluate(el => {
    const rect = el.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    if (rect.top < -1) return "its top is above the screen";
    if (rect.bottom > innerHeight + 1) return "its bottom is below the screen";
    if (!el.contains(hit)) return "over it lies " + (hit ? hit.id || hit.className || hit.tagName : "nothing") + " at scroll " + scrollY + ", box " + [rect.left, rect.top, rect.right, rect.bottom].map(Math.round).join(",");
    return true;
  }), what + " is on screen with nothing over it").toBe(true);
}

// Every one of these that is on screen lies over none of the others.  A part
// inside another, like the date menus inside the date box, is not a cover.
async function expectNothingCovers(page: Page, selector: string) {
  const covered = await page.evaluate((ids) => {
    const on = [...document.querySelectorAll<HTMLElement>(ids)].filter((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === "visible";
    });
    const hits: string[] = [];
    for (const a of on) for (const b of on) {
      if (a === b || a.contains(b) || b.contains(a)) continue;
      const p = a.getBoundingClientRect(), q = b.getBoundingClientRect();
      if (p.left < q.right - 0.5 && p.right > q.left + 0.5 && p.top < q.bottom - 0.5 && p.bottom > q.top + 0.5) {
        const box = (el: HTMLElement, r: DOMRect) => (el.id || el.className) + " " + [r.left, r.top, r.right, r.bottom].map(Math.round).join(",");
        hits.push(box(a, p) + " meets " + box(b, q));
      }
    }
    return hits;
  }, selector);
  expect(covered, "nothing covers anything else").toEqual([]);
}

async function shownBoxes(page: Page, selector: string): Promise<Box[]> {
  return page.locator(selector).evaluateAll((items) => items.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      name: el.id || el.className,
      x: r.left, y: r.top, w: r.width, h: r.height,
      shown: r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === "visible",
    };
  }));
}

// Wherever the sheet has stopped, its top edge cuts none of these in half, and
// none is left partly above the screen.
const cutControls = (page: Page, selector: string) => page.evaluate((ids) => {
  const edge = document.getElementById("side")!.getBoundingClientRect().top;
  return [...document.querySelectorAll<HTMLElement>(ids)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility === "visible" && (r.top < edge - 0.5 && r.bottom > edge + 0.5 || r.top < -0.5 && r.bottom > 0.5);
  }).map((el) => el.id);
}, selector);

// A finger can reach it: the page can be scrolled so that the whole control is
// on screen with nothing over it, clear of a sticky header, and it is at least 44 px.
async function expectReachable(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  await target.evaluate((el) => {
    const nav = document.getElementById("panelNav")!;
    for (let step = 0; step < 4; step += 1) {
      const r = el.getBoundingClientRect();
      // the sticky header only stands over the text below it, not over its own controls
      const head = el.closest("#side") && !el.closest("#panelNav") && nav.getBoundingClientRect().top <= 0 ? nav.getBoundingClientRect().bottom : 0;
      if (r.top < head) scrollBy(0, -(head + 8 - r.top));
      else if (r.bottom > innerHeight) scrollBy(0, r.bottom - innerHeight + 8);
      else if (r.top < 0) scrollBy(0, r.top - 8);
      else break;
    }
  });
  const box = (await target.boundingBox())!;
  const name = await target.evaluate(el => el.id || el.textContent || el.className);
  await expectUncovered(target, name);
  expect(Math.min(box.width, box.height), name + " is at least 44 px").toBeGreaterThanOrEqual(44);
}

// Text 1.5 or 2 times its size everywhere, the way a phone's larger text
// settings show it.  It can be called again for parts that appear later, and it
// never scales the same text twice.
async function scaleText(page: Page, factor = 2) {
  await page.evaluate((factor) => {
    const fresh = [document.body, ...document.body.querySelectorAll<HTMLElement>("*")]
      .filter((el) => !el.dataset.scaled && !el.closest("svg"));
    // every size is read before any is changed, so text that follows its parent's size is not counted twice
    const sizes = fresh.map((el) => {
      const parent = el.parentElement!;
      return [el, parseFloat(getComputedStyle(el).fontSize), parent ? parseFloat(getComputedStyle(parent).fontSize) : 0] as const;
    });
    for (const [el, size, parentSize] of sizes) {
      el.dataset.scaled = "1";
      if (el.parentElement?.dataset.scaled && size === parentSize) continue;
      el.style.fontSize = size * factor + "px";
    }
  }, factor);
}

// No word in these is broken: each is at least as wide as its longest word.
async function expectWholeWords(spans: Locator) {
  const broken = await spans.evaluateAll((items) => items.filter((el) => {
    const style = getComputedStyle(el);
    const words = (el.textContent || "").trim().split(/\s+/).filter(Boolean);
    const context = document.createElement("canvas").getContext("2d")!;
    context.font = style.fontSize + " " + style.fontFamily;
    const longest = Math.max(0, ...words.map((word) => context.measureText(word).width));
    return words.length > 0 && el.clientWidth < longest + 1;
  }).map((el) => el.textContent));
  expect(broken, "every word stays whole").toEqual([]);
}

// The sheet is all the way up over the map, or back at its peek.
async function expectLifted(page: Page) {
  await expect.poll(() => page.evaluate(() => document.getElementById("side")!.getBoundingClientRect().top), "the sheet covers the map").toBeLessThanOrEqual(1);
  await expect(page.locator("#sheetHandle")).toHaveAttribute("aria-expanded", "true");
}
async function expectFolded(page: Page) {
  await expect.poll(() => page.evaluate(() => scrollY), "the sheet is at its peek").toBe(0);
  await expect(page.locator("#sheetHandle")).toHaveAttribute("aria-expanded", "false");
}

const noSidewaysScroll = (page: Page, width: number) =>
  expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth), "nothing scrolls sideways").toBe(width);

for (const [width, height] of PHONES) {
  test(`the sheet peeks with its handle, the title row and the tabs, and the handle lifts it and folds it back, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const map = (await page.locator("#map").boundingBox())!;
    const peek = height - map.height;
    expect(peek, "about 130 px of the sheet shows").toBeGreaterThanOrEqual(130);
    expect(peek, "about 130 px of the sheet shows").toBeLessThanOrEqual(170);

    // Both numbers, with the tract they cover, lie over the foot of the map, above the sheet, without opening it.
    const strip = page.locator("#peekFigures");
    const figures = strip.locator(".peekFigure");
    await expect(figures.nth(0).locator("strong")).toHaveText("Live Pines");
    await expect(figures.nth(0).locator("span:not(.rg)")).toHaveText("Est. · All 6 tracts");
    await expect(figures.nth(0).locator("b")).toHaveText(/^~[\d,]+$/);
    await expect(figures.nth(1).locator("strong")).toHaveText("Standing Dead");
    await expect(figures.nth(1).locator("span:not(.rg)")).toHaveText("Est. · Tracts 2–4");
    await expect(figures.nth(1).locator("b")).toHaveText(/^~[\d,]+$/);
    await expectUncovered(page.locator("#zi"), "zoom in");
    await expectUncovered(page.locator("#zo"), "zoom out");
    // the Summary text keeps its own full copy, with the ranges
    await expect(page.locator("#p-sum .estimates .estimate")).toHaveCount(2);
    await expect(page.locator("#p-sum .estimate>.rg")).toHaveCount(2);
    await expect(strip.locator(".rg").first()).toBeHidden();
    await expect(strip, "the strip is for the eye only").toHaveAttribute("aria-hidden", "true");
    const stripBox = (await strip.boundingBox())!;
    expect(Math.round(stripBox.y + stripBox.height), "the strip ends where the sheet begins").toBe(Math.round((await page.locator("#side").boundingBox())!.y));
    for (const figure of await figures.all()) await expectUncovered(figure);

    // The handle is a real button above the title row, and every tab shows without opening the sheet.
    const handle = page.locator("#sheetHandle");
    await expect(handle).toBeVisible();
    await expect(handle).toHaveAccessibleName("Property Details");
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expectUncovered(handle);
    const handleBox = (await handle.boundingBox())!;
    expect(handleBox.y + handleBox.height, "the handle sits above the title row").toBeLessThanOrEqual((await page.locator("#top").boundingBox())!.y);
    for (const tab of TABS) {
      await expectUncovered(page.locator(tab));
      await expect(page.locator(tab)).toBeInViewport({ ratio: 1 });
    }
    await expectNothingCovers(page, IN_SHEET);
    await expectNothingCovers(page, ON_MAP);

    // The handle lifts the sheet over the map.  The tabs and the text are then in reach.
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await expect.poll(() => page.evaluate(() => document.getElementById("side")!.getBoundingClientRect().top), "the sheet covers the map").toBeLessThanOrEqual(1);
    await expect.poll(() => strip.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }), "the numbers are out of sight under the sheet").toBe(false);
    for (const tab of TABS) await expectUncovered(page.locator(tab));
    await expectUncovered(page.locator("#b-statistics"));
    await expectNothingCovers(page, IN_SHEET);

    // The handle folds it back.
    await handle.click();
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    for (const figure of await figures.all()) await expectUncovered(figure);

    // A swipe lifts it as before, Back to Map folds it, and the handle follows both.
    await page.evaluate(() => scrollTo(0, Math.round(document.getElementById("map")!.offsetHeight * 0.6)));
    await expect(handle).toHaveAttribute("aria-expanded", "true");
    await expectUncovered(handle);
    await expect(page.locator("#tomap")).toBeVisible();
    await page.locator("#tomap").click();
    await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
    await expect(handle).toHaveAttribute("aria-expanded", "false");
  });

  test(`a tab tapped at the peek lifts the sheet to that tab, the chosen one too, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const handle = page.locator("#sheetHandle");
    for (const id of TABS) {
      const tab = page.locator(id);
      const heading = page.locator(id.replace("#t-", "#p-")).locator("h1, h2, h3").first();
      // the second time round it is the chosen tab, tapped after the sheet was folded back
      for (const time of ["first", "again"]) {
        await tab.click();
        await expectLifted(page);
        await expect(tab).toHaveAttribute("aria-selected", "true");
        await expectUncovered(heading, `${id}, ${time}: its heading`);
        await expect(handle, "one name on every tab").toHaveAccessibleName("Property Details");
        await handle.click();
        await expectFolded(page);
      }
    }
  });

  test(`a tab chosen with the keys at the peek lifts the sheet and keeps the focus in sight, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    for (const [from, key, to] of [["#t-sum", "ArrowRight", "#t-lay"], ["#t-sum", "ArrowLeft", "#t-help"], ["#t-lay", "End", "#t-help"], ["#t-help", "Home", "#t-sum"]]) {
      await page.locator(from).press(key);
      await expectLifted(page);
      await expect(page.locator(to)).toHaveAttribute("aria-selected", "true");
      await expect(page.locator(to)).toBeFocused();
      await expectUncovered(page.locator(to), `the tab chosen with ${key}`);
      await expectUncovered(page.locator(to.replace("#t-", "#p-")).locator("h1, h2, h3").first(), `its heading after ${key}`);
      await page.locator("#sheetHandle").click();
      await expectFolded(page);
    }
  });

  test(`a tab lifts a sheet that is less than half up, and leaves one that is further up as before, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const lift = await page.locator("#map").evaluate((el) => (el as HTMLElement).offsetHeight);
    const scrolled = () => page.evaluate(() => Math.round(scrollY));
    const scrollToY = async (y: number) => {
      await page.evaluate((to) => scrollTo(0, to), y);
      await expect.poll(scrolled).toBe(y);
    };
    for (const y of [47, Math.round(lift * 0.3)]) {
      await scrollToY(y);
      await page.locator("#t-lay").click();
      await expectLifted(page);
    }
    const most = Math.round(lift * 0.7);
    await scrollToY(most);
    await page.locator("#t-tracts").click();
    await expect(page.locator("#t-tracts")).toHaveAttribute("aria-selected", "true");
    expect(await scrolled(), "a sheet most of the way up stays where it was").toBe(most);
    // further into the text, a tab goes back to its own top and no further, as before
    await scrollToY(lift + 120);
    await page.locator("#t-help").click();
    await expect.poll(scrolled).toBe(lift);
  });

  test(`Photo Only on another date than the dots takes the December figures off the map, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const strip = page.locator("#peekFigures");
    const photoOnly = page.locator("#ph [data-po]");
    const footGap = () => page.evaluate(() => Math.round(document.getElementById("map")!.getBoundingClientRect().bottom - document.getElementById("full")!.getBoundingClientRect().bottom));
    for (const date of ["jan", "feb"]) {
      await page.locator("#ph select[data-s=photo]").selectOption(date);
      await page.locator("#ph select[data-s=ov]").selectOption("dec");
      await expect(strip, "with the dots on, the note names their date").toBeVisible();
      await photoOnly.click();
      await expect(strip, `${date}: photo only`).toBeHidden();
      await expect.poll(footGap, "the strip takes no room").toBe(14);
      await photoOnly.click();
      await expect(strip, `${date}: the overlays are back`).toBeVisible();
    }
    // a photo of the figures' own date brings them back at once
    await photoOnly.click();
    await expect(strip).toBeHidden();
    await page.locator("#ph select[data-s=photo]").selectOption("dec");
    await expect(strip).toBeVisible();
    await expect(photoOnly, "Photo Only is still on, on December 2026").toContainText("Show Overlays");
  });

  test(`the map buttons are two joined groups of 44 px with a free place above the tools, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    for (const id of ["zi", "zo", "zf", "zg", "zm", "zl"]) {
      const button = page.locator("#" + id);
      await expect(button).toBeVisible();
      await expectUncovered(button);
      const box = (await button.boundingBox())!;
      expect(box.width, id).toBeGreaterThanOrEqual(44);
      expect(box.height, id).toBeGreaterThanOrEqual(44);
    }
    const pair = (await page.locator("#zoomPair").boundingBox())!;
    const tools = (await page.locator("#mapTools").boundingBox())!;
    expect([pair.width, pair.height], "plus and minus are one control").toEqual([88, 44]);
    expect([tools.width, tools.height], "the four tools are one upright group").toEqual([44, 176]);
    expect(Math.round(pair.x + pair.width), "the pair ends at the map's right edge").toBe(width - 14);
    expect(Math.round(tools.x + tools.width), "the tools end at the map's right edge").toBe(width - 14);
    expect(pair.y, "the pair sits below the tools").toBeGreaterThanOrEqual(tools.y + tools.height);

    // The compass's place while north is up: right above the tools, with nothing in it but the map, which takes a touch there.
    const slot = { name: "compass place", x: tools.x, y: tools.y - 44, w: 44, h: 44 };
    for (const other of await shownBoxes(page, "#tl,#ph,#phn,#photoState,#gpsFull,#msg,#full,#sc,#zoomPair,#card,#tp,#peekFigures")) {
      expect(other.shown && overlap(slot, other), "the place above the tools stays free of " + other.name).toBe(false);
    }
    expect(await page.evaluate((slot) => document.elementFromPoint(slot.x + slot.w / 2, slot.y + slot.h / 2)?.id, slot), "a touch in that place reaches the map").toBe("c");
    await expectNothingCovers(page, ON_MAP);

    // Both halves of the zoom control work.
    const scale = () => page.evaluate(() => globalThis.eval("s"));
    const start = await scale();
    await page.locator("#zi").click();
    const closer = await scale();
    expect(closer).toBeGreaterThan(start);
    await page.locator("#zo").click();
    expect(await scale()).toBeLessThan(closer);
  });

  test(`Full Screen and an older date have no strip and keep no room for it, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const gaps = () => page.evaluate(() => {
      const foot = document.getElementById("map")!.getBoundingClientRect().bottom;
      return ["full", "ml", "sc"].map((id) => Math.round(foot - document.getElementById(id)!.getBoundingClientRect().bottom));
    });
    const strip = Math.round((await page.locator("#peekFigures").boundingBox())!.height);
    expect(await gaps(), "the foot controls sit above the strip").toEqual([strip + 14, strip + 14, strip + 14]);
    await page.locator("#full").click();
    await expect(page.locator("#peekFigures")).toBeHidden();
    await expect.poll(gaps, "they go down to the foot of the map").toEqual([14, 14, 14]);
    await page.locator("#full").click();
    await expect.poll(gaps, "and come back").toEqual([strip + 14, strip + 14, strip + 14]);
    // both numbers are from December 2026
    await page.locator("#ph select[data-s=photo]").selectOption("p2021");
    await expect(page.locator("#peekFigures")).toBeHidden();
    await expect.poll(gaps, "an older date").toEqual([14, 14, 14]);
    await page.locator("#ph select[data-s=photo]").selectOption("dec");
    await expect.poll(gaps, "December 2026 again").toEqual([strip + 14, strip + 14, strip + 14]);
  });

  test(`wherever the sheet stops its edge cuts no map control, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const mapHeight = (await page.locator("#map").boundingBox())!.height;
    const controls = "#zoomPair,#mapTools,#tl,#msg,#card,#full,#sc,#ml";

    // A small scroll, like the one a finger leaves before the sheet settles, and larger ones, up to fully lifted.
    for (const y of [47, 40, 150, Math.round(mapHeight / 2), Math.round(mapHeight - 30), Math.round(mapHeight)]) {
      await page.evaluate((scroll) => scrollTo(0, scroll), y);
      await expect.poll(() => cutControls(page, controls), "no control is cut by the sheet at " + y).toEqual([]);
    }

    // After a small scroll Full Screen and Key are still whole and in reach.
    await page.evaluate(() => scrollTo(0, 47));
    for (const id of ["#full", "#mk"]) {
      await expect(page.locator(id)).toBeVisible();
      await expectUncovered(page.locator(id));
    }

    // Back at the peek the numbers are there again.
    await page.evaluate(() => scrollTo(0, 0));
    await expectUncovered(page.locator("#peekFigures .peekFigure").first());
  });

  for (const factor of [1, 2]) test(`an open key stays open while the page places its buttons again, ${width}x${height}, text ${factor} times its size`, async ({ page }) => {
    await openPhone(page, width, height);
    const grow = async () => { if (factor > 1) await scaleText(page, factor); };
    // A photo that loads late places every button of the map again.
    const again = () => page.evaluate(async () => { globalThis.eval("hush()"); await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))); });
    const shown = () => page.evaluate(() => ["zoomPair", "sc", "mapTools", "full", "ml"].filter(id => getComputedStyle(document.getElementById(id)!).visibility === "visible"));
    const key = page.locator("#mk");
    // January 2022 has a long key.  With more layers on, December's is taller than the room above the headline numbers.
    for (const [date, layers] of [["dec", []], ["jan", []], ["dec", ["surv", "hw", "chg", "flow", "low", "pond"]]] as const) {
      await page.locator('#ph select[data-s="photo"]').selectOption(date);
      await page.evaluate(ks => { globalThis.eval(`OV.filter(o=>${JSON.stringify(ks)}.includes(o.k)).forEach(o=>o.set(true));refresh()`); }, layers);
      await grow();
      await again();
      // In a wide font January's doubled note reaches the foot of the smallest screen, and the key is then in Full Screen.
      const inFull = !(await shown()).includes("ml");
      if (inFull) {
        expect([width, factor, date]).toEqual([320, 2, "jan"]);
        await page.locator("#full").click();
      }
      const before = await shown();
      await key.click();
      await grow();
      await again();
      await expect(page.locator("#keyContent"), `${date}: what the key says`).toBeVisible();
      await expectReachable(key);
      expect(await page.evaluate(() => scrollY), `${date}: the page did not have to scroll`).toBe(0);
      // No button comes back under the finger that closes the key.
      expect(await shown(), `${date}: with the key open`).toEqual(expect.arrayContaining(before));
      await key.click();
      await expect(page.locator("#keyContent")).toBeHidden();
      expect(await shown(), `${date}: back when the key closes`).toEqual(before);
      if (inFull) await page.locator("#full").click();
    }
  });

  test(`with the text doubled every button stays in reach, nothing covers anything else and nothing scrolls sideways, ${width}x${height}`, async ({ page }) => {
    test.slow();
    await openPhone(page, width, height);
    // A photo that failed puts its warning and Retry inside the date box.
    await page.evaluate(() => { globalThis.eval("photoStatus")("Photo unavailable."); });
    await expect(page.locator("#ph > #photoState")).toBeVisible();
    await expect(page.locator("#photoMessage")).toHaveText("Photo unavailable.");
    await scaleText(page);
    await expectReachable(page.locator("#retryPhoto"));
    await expectNothingCovers(page, ON_MAP + ",#ph label,#ph .po");
    await noSidewaysScroll(page, width);
    await page.locator("#retryPhoto").click();
    await expect(page.locator("#photoState")).toBeHidden();
    // Each date wraps inside its own column, and its row grows to hold it.
    const spilled = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>("#ph .dateFace")]
      .filter((el) => el.scrollWidth > el.clientWidth + 1 || el.getBoundingClientRect().bottom > el.parentElement!.getBoundingClientRect().bottom + 1)
      .map((el) => el.textContent));
    expect(spilled, "each date stays inside its column and its row").toEqual([]);

    // The map: both date menus, every map button, Key, Full Screen and the sheet's handle.
    for (const menu of await page.locator("#ph select").all()) await expectReachable(menu);
    for (const id of ["#sheetHandle", "#zf", "#zg", "#zm", "#zl", "#full", "#mk", "#ph .po"]) await expectReachable(page.locator(id));
    // On the narrowest screen with the largest text the date box takes the room of the zoom pair.  The layer sheet has Zoom In and Zoom Out of its own.
    for (const id of ["#zi", "#zo"]) {
      const button = page.locator(id);
      if (await button.isVisible()) await expectReachable(button);
    }
    for (const figure of await page.locator("#peekFigures .peekFigure").all()) if (await figure.isVisible()) await expectUncovered(figure);
    await expectNothingCovers(page, ON_MAP + ",#ph label,#ph .po");
    await noSidewaysScroll(page, width);

    // The layer sheet: its close button, its section menu and its own zoom.
    await page.locator("#zl").click();
    await expect(page.locator("#zoomPair")).toBeHidden();
    await scaleText(page);
    for (const item of await page.locator("#tp button.x, #tp .sheetZoom button").all()) await expectReachable(item);
    // the section menu shows only on a short screen, where the sections fold into it
    for (const item of await page.locator("#tp select").all()) if (await item.isVisible()) await expectReachable(item);
    await expectReachable(page.locator("#zl"));
    await expectNothingCovers(page, ON_MAP + ",#tp");
    await noSidewaysScroll(page, width);
    await page.locator("#tp button.x").click();
    await expect(page.locator("#tp")).toBeHidden();

    // The ruler, with a photo that failed meanwhile: its readout keeps its words whole, and Undo, Done and Retry are in reach.
    await page.locator("#zm").click();
    await page.evaluate(() => globalThis.eval("meas.push([700,800],[720,885],[790,920]);measText()"));
    await page.evaluate(() => { globalThis.eval("photoStatus")("Photo unavailable."); });
    await expect(page.locator("#msg > #photoState")).toBeVisible();
    await scaleText(page);
    await expect(page.locator("#msg .fg>span").first()).toContainText("distance:");
    await expectWholeWords(page.locator("#msg .fg>span"));
    for (const id of ["#mu", "#md", "#retryPhoto"]) await expectReachable(page.locator(id));
    await expect(page.locator("#zoomPair")).toBeHidden();
    await expectNothingCovers(page, ON_MAP);
    await noSidewaysScroll(page, width);
    await page.locator("#retryPhoto").click();
    await expect(page.locator("#photoState")).toBeHidden();
    await page.locator("#md").click();

    // The sheet lifted: its handle, Back to Map, Share, every tab and the Statistics button.
    await page.locator("#sheetHandle").click();
    for (const id of ["#sheetHandle", "#tomap", "#share", "#b-statistics"]) await expectReachable(page.locator(id));
    for (const tab of await page.locator("#tabs button").all()) await expectReachable(tab);
    await expectNothingCovers(page, IN_SHEET);
    await noSidewaysScroll(page, width);
  });

  test(`the tabs keep their names whole at 150% text, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    await scaleText(page, 1.5);
    await page.locator("#sheetHandle").click();
    for (const tab of await page.locator("#tabs button").all()) {
      await expectReachable(tab);
      // the name's own text takes one line box
      expect(await tab.evaluate((el) => {
        const range = document.createRange();
        range.selectNodeContents(el.childNodes[0]!);
        return range.getClientRects().length;
      }), "the name stays on one line").toBe(1);
    }
    await expectNothingCovers(page, IN_SHEET);
    await noSidewaysScroll(page, width);
  });
}

// ---- a pull on the handle
const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));
const liftOf = (page: Page) => page.locator("#map").evaluate((el) => (el as HTMLElement).offsetHeight);
async function sheetAt(page: Page, y: number) {
  await page.evaluate((to) => scrollTo(0, to), y);
  await expect.poll(() => scrolled(page)).toBe(y);
}

// Real touches on the handle, through the browser's own input.  Each finger is given as how far it is down from where the handle
// was when the first one landed.  The laptop takes on touch here, which can change its sizes, so this comes before any are read.
async function fingers(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  let at = { x: 0, y: 0 };
  return async (type: "touchStart" | "touchMove" | "touchEnd" | "touchCancel", ...down: number[]) => {
    if (type === "touchStart" && down.length === 1) {
      const box = (await page.locator("#sheetHandle").boundingBox())!;
      at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }
    await cdp.send("Input.dispatchTouchEvent", { type, touchPoints: down.map((dy, id) => ({ x: at.x + id * 60, y: at.y + dy, id })) });
    // The browser hands a move to the page with its next frame.
    await page.evaluate(() => new Promise(next => requestAnimationFrame(() => requestAnimationFrame(next))));
  };
}
type Fingers = Awaited<ReturnType<typeof fingers>>;
// One finger goes down on the handle and travels, down the screen when `far` is positive.  It is still on the glass.
async function hold(send: Fingers, far: number) {
  await send("touchStart", 0);
  for (let i = 1; i <= 8; i += 1) await send("touchMove", far * i / 8);
}
// A whole pull.  While the finger is down the sheet has gone as far as the finger.
async function pull(page: Page, send: Fingers, far: number) {
  const from = Math.min(await scrolled(page), await liftOf(page));
  await hold(send, far);
  expect(await scrolled(page), `the sheet follows a pull of ${far}`).toBe(from - far);
  await send("touchEnd");
}

test("the doubled location hint fits the handle and a drag opens the full instructions", async ({page}, info) => {
  // Desktop has a fixed sidebar, so it has no folded handle or phone tab strip to exercise.
  test.skip(info.project.name === "desktop", "The folded sheet uses the phone layout.");
  const [width, height] = info.project.name === "phone-320" ? [320, 568] : [390, 844];
  await openPhone(page, width, height);
  await page.context().grantPermissions([], {origin:new URL(page.url()).origin});
  await page.getByRole("button", {name:"My Location", exact:true}).tap();
  const hint = page.locator("#gpsPeek");
  await expect(hint).toHaveText("Location · Denied");
  await scaleText(page);
  await expectUncovered(hint);
  expect(await hint.evaluate(el => {
    const range = document.createRange();
    range.selectNodeContents(el);
    const text = range.getBoundingClientRect(), handle = el.parentElement!.getBoundingClientRect();
    return text.left >= handle.left && text.right <= handle.right && text.top >= handle.top && text.bottom <= handle.bottom;
  })).toBe(true);
  await pull(page, await fingers(page), -120);
  await expectLifted(page);
  await expect(hint).toBeHidden();
  await expect(page.locator("#gpsStatus")).toContainText("tap My Location to retry");
  await expect(page.locator("#gpsStatus")).toBeInViewport({ratio:1});
  await page.locator("#sheetHandle").press("Enter");
  await expectFolded(page);
  await expectUncovered(hint);
  await noSidewaysScroll(page, width);
});

for (const [width, height] of PHONES) {
  test(`a pull on the handle moves the sheet, which goes on to its peek or all the way up, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const send = await fingers(page), lift = await liftOf(page);
    await sheetAt(page, lift);
    await pull(page, send, 120);
    await expectFolded(page);

    await sheetAt(page, lift + 300);
    await pull(page, send, 120);
    await expectFolded(page);

    // a short pull goes back to where the sheet was
    await sheetAt(page, lift);
    await pull(page, send, 25);
    await expectLifted(page);
    await expect.poll(() => scrolled(page)).toBe(lift);

    await sheetAt(page, 0);
    await pull(page, send, -120);
    await expectLifted(page);
    await expect.poll(() => scrolled(page)).toBe(lift);

    await sheetAt(page, 0);
    await pull(page, send, -25);
    await expectFolded(page);
  });

  test(`after a pull a tap, Enter and Space work the handle as before, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const handle = page.locator("#sheetHandle"), send = await fingers(page);
    const lift = await liftOf(page);
    await pull(page, send, -120);
    await expectLifted(page);
    await handle.press("Enter");
    await expectFolded(page);
    await pull(page, send, -120);
    await expectLifted(page);
    // Let the last pixel of smooth scrolling settle before measuring the next pull.
    await expect.poll(() => scrolled(page)).toBe(lift);
    await pull(page, send, 120);
    await expectFolded(page);
    await handle.press("Space");
    await expectLifted(page);
    await expect.poll(() => scrolled(page)).toBe(lift);
    await pull(page, send, 120);
    await expectFolded(page);
    await handle.click();
    await expectLifted(page);
    await handle.click();
    await expectFolded(page);
  });

  // A screen reader can click the handle with no touch before it, and the click can look like one from a finger.
  test(`a click with no touch before it works the handle after a pull, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const send = await fingers(page);
    await pull(page, send, -120);
    await expectLifted(page);
    // For half a second after a pull, the page takes a click as the end of that pull.  Wait that out on the page's own clock.
    const pulled = await page.evaluate(() => performance.now());
    await page.waitForFunction((from) => performance.now() - from > 550, pulled);
    await page.locator("#sheetHandle").evaluate((el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 })));
    await expectFolded(page);
  });

  test(`a pull with a mouse is not also a tap, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const lift = await liftOf(page);
    const drag = async (far: number) => {
      const from = await scrolled(page), box = (await page.locator("#sheetHandle").boundingBox())!;
      const x = box.x + box.width / 2, y = box.y + box.height / 2;
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x, y + far, { steps: 8 });
      await expect.poll(() => scrolled(page)).toBe(from - far);
      await page.mouse.up();
    };
    await drag(-120);
    await expectLifted(page);
    await expect.poll(() => scrolled(page)).toBe(lift);
    await drag(25);
    await expectLifted(page);
    await expect.poll(() => scrolled(page)).toBe(lift);
  });

  test(`a second finger or a cancelled touch does not leave the sheet halfway, ${width}x${height}`, async ({ page }) => {
    await openPhone(page, width, height);
    const send = await fingers(page), lift = await liftOf(page);

    await sheetAt(page, lift);
    await hold(send, 60);
    // another finger lands on the handle, where it is now, and the first one goes on
    await send("touchStart", 60, 60);
    await send("touchMove", 120, 60);
    expect(await scrolled(page), "the first finger still holds the sheet").toBe(lift - 120);
    await send("touchEnd");
    await expectFolded(page);

    for (const [far, ends] of [[120, 0], [25, lift]]) {
      await sheetAt(page, lift);
      await hold(send, far);
      expect(await scrolled(page)).toBe(lift - far);
      await send("touchCancel");
      await expect.poll(() => scrolled(page), `cancelled after ${far}`).toBe(ends);
    }
    await page.locator("#sheetHandle").click();
    await expectFolded(page);
  });
}

// The heights of a date can arrive after Back has put the focus on a Show button.  The card is drawn again then.
for (const [width, height] of [[360, 740], [1375, 900]]) {
  test(`a late height picture leaves the focus on the Show button that Back returned to, ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== (width > 780 ? "desktop" : "phone-390"), "One browser for each size.");
    let release = () => undefined as void;
    const held = new Promise<void>(done => { release = done; });
    await page.route("**/heights/*.png", async (route) => { await held; await route.continue(); });
    await openPhone(page, width, height);
    await page.locator('#ph select[data-s="ov"]').selectOption({ label: "heights, December 2026" });
    await page.locator("#t-tracts").click();
    await page.locator('#p-tracts tr.s[data-i="2"]').click();
    await page.locator("#tdates summary").click();
    const show = page.getByRole("button", { name: "Show Early 2024, Pine Dots on the Photo" });
    await show.click();
    await page.goBack();
    await expect(show).toBeFocused();
    const before = await show.elementHandle();
    release();
    await expect.poll(() => before!.evaluate(el => el.isConnected), "the card was drawn again").toBe(false);
    await expect(show).toBeFocused();
  });
}

// Show for the date already open changes no address, but it folds the sheet and takes the focus, so Back returns to it.
for (const [width, height] of [[390, 844], [1440, 900]]) {
  test(`Back after Show for the date already open returns to its button, then leaves the tract, ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== (width > 780 ? "desktop" : "phone-390"), "One browser for each size.");
    const phone = width <= 780;
    const tract = () => page.evaluate(() => (0, eval)("selTract") as number);
    const entries = () => page.evaluate(() => history.length);
    for (const how of ["pointer", "Enter", "Space"]) {
      await openPhone(page, width, height);
      await page.locator("#t-tracts").click();
      await page.locator('#p-tracts tr.s[data-i="2"]').click();
      await page.locator("#tdates summary").click();
      const show = page.locator('#tdates button[data-date="dec"]').last();
      const before = await entries();
      if (how !== "pointer") await show.press(how);
      else if (phone) await show.tap();
      else await show.click();
      await expect(page.locator("#c"), how).toBeFocused();
      if (phone) await expectFolded(page);
      expect(await entries(), `one entry for ${how}`).toBe(before + 1);
      // the same button pressed again adds no entry, so one Back still returns to it
      if (how !== "pointer") await show.press(how);
      else if (phone) await show.tap();
      else await show.click();
      await expect(page.locator("#c"), how).toBeFocused();
      expect(await entries(), `no entry for a second ${how}`).toBe(before + 1);

      await page.goBack();
      await expect(show, how).toBeFocused();
      await expectUncovered(show, `the Show button used by ${how}`);
      expect(await tract(), how).toBe(2);
      await expect(page.locator("#t-tracts")).toHaveAttribute("aria-selected", "true");
      if (phone) await expectLifted(page);

      await page.goBack();
      await expect.poll(tract, how).toBe(-1);

      await page.goForward();
      await expect.poll(tract, how).toBe(2);
      await page.goForward();
      await expect.poll(tract, how).toBe(2);
      await expect.poll(() => page.evaluate(() => {
        const r = document.activeElement!.getBoundingClientRect();
        return r.top < innerHeight && r.bottom > 0;
      }), `the focus is on the screen after Forward, ${how}`).toBe(true);
    }
  });
}

for (const [width, height] of [[360, 740], [320, 568], [1375, 900]]) {
  test(`Back from a date opened in Counts by Date returns to its Show button, ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== (width > 780 ? "desktop" : "phone-390"), "One browser for each size.");
    const phone = width <= 780;
    await openPhone(page, width, height);
    const at = () => page.evaluate(() => (0, eval)("photo") as string);
    const restoration = () => page.evaluate(() => history.scrollRestoration);
    const focusInSight = () => page.evaluate(() => {
      const r = document.activeElement!.getBoundingClientRect();
      return r.top < innerHeight && r.bottom > 0;
    });
    await page.locator("#t-tracts").click();
    await page.locator('#p-tracts tr.s[data-i="2"]').click();
    await page.locator("#tdates summary").click();
    // the last of a date's buttons:  where it has two, that is the one under the estimates
    const show = page.getByRole("button", { name: "Show Early 2024, Pine Dots on the Photo" });
    await show.click();
    await expect.poll(at).not.toBe("dec");
    const opened = await at();

    await page.goBack();
    await expect.poll(at).toBe("dec");
    await expect(page.locator("#tdates")).toHaveAttribute("open", "");
    await expect(page.locator("#t-tracts")).toHaveAttribute("aria-selected", "true");
    await expect(show).toBeFocused();
    await expectUncovered(show, "the Show button that was used");
    if (phone) await expectLifted(page);
    // Safari puts back its own saved scroll after the page has moved to the button, unless the entry keeps it out.  Chromium does not show that fault, so this guards the setting.
    expect(await restoration()).toBe("manual");

    await page.goForward();
    await expect.poll(at).toBe(opened);
    expect(await restoration()).toBe("auto");
    if (phone) {
      // folded is a scroll of 0
      await expectFolded(page);
      await expect.poll(focusInSight, "the focus is on something on the screen").toBe(true);
    }
    await expect(show).not.toBeFocused();

    // Back from another choice does not go to a button, and on a phone leaves no focus below the screen.
    await page.locator('#p-tracts tr.s[data-i="4"]').dispatchEvent("click");
    await expect(page.locator("#td h2")).toHaveText("Tract 5");
    await page.goBack();
    await expect(page.locator("#td h2")).toHaveText("Tract 3");
    await expect(show).not.toBeFocused();
    if (phone) await expect.poll(focusInSight).toBe(true);
  });
}

test("a tab does not scroll a wide screen or a phone on its side", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "One browser is enough; the sizes are set inside the test.");
  for (const [width, height] of [[1375, 900], [844, 390], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator("#peekFigures .peekFigure")).toHaveCount(2);
    for (const id of ["#t-lay", "#t-sum"]) {
      // on its side the tabs start below the map, so the click is sent without scrolling to them
      await page.locator(id).dispatchEvent("click");
      await expect(page.locator(id)).toHaveAttribute("aria-selected", "true");
      expect(await page.evaluate(() => scrollY), `${width}x${height}`).toBe(0);
    }
  }
});

test("a wide screen and a short window keep the buttons and the numbers where they were", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "One browser is enough; the sizes are set inside the test.");
  for (const [width, height] of [[1375, 900], [568, 320]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator("#peekFigures .peekFigure")).toHaveCount(2);
    await expect(page.locator("#sheetHandle")).toBeHidden();
    await expect(page.locator("#peekFigures")).toBeHidden();
    // the two numbers stay in the Summary text, right after its first row
    expect(await page.evaluate(() => {
      const figures = document.querySelector("#p-sum .estimates")!;
      return [figures.parentElement!.id, figures.previousElementSibling!.className];
    })).toEqual(["p-sum", "survey summaryIntro"]);
    expect(await page.locator("#zoomPair").evaluate((el) => el.getBoundingClientRect().width), "the groups are not drawn").toBe(0);
    if (height > 500) {
      for (const id of ["#zi", "#zo", "#zf"]) {
        await expect(page.locator(id)).toBeVisible();
        expect(await page.locator(id).evaluate((el) => el.getBoundingClientRect().width)).toBe(44);
      }
    } else {
      await expect(page.locator("#zi")).toBeHidden();
      await expect(page.locator("#zo")).toBeHidden();
    }
  }
});

// Text at 200% makes a phone's page about this small.  The sheet's handle is drawn there too, so it has to answer.
for (const [width, height] of [[220, 395], [251, 436], [300, 480]]) {
  test(`with large text the handle lifts the sheet and folds it back, ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone-390", "One touch browser is enough; the sizes are set inside the test.");
    await openPhone(page, width, height);
    const handle = page.getByRole("button", { name: "Property Details", exact: true });
    await expect(handle).toBeVisible();
    // at least the 24 px over the title answer.  Where only the handle shows it goes on below the screen, so the tap is on the part in sight
    const box = (await handle.boundingBox())!, inSight = Math.min(height, box.y + box.height) - box.y;
    expect(inSight).toBeGreaterThanOrEqual(24);
    const x = width / 2, y = box.y + inSight / 2;
    expect(await page.evaluate(([x, y]) => document.elementFromPoint(x, y)!.closest("button")?.id, [x, y])).toBe("sheetHandle");
    await page.touchscreen.tap(x, y);
    await expectLifted(page);
    await expectUncovered(handle, "the handle");
    // the handle takes no tap from the buttons in the row under it
    for (const button of await page.locator("#top button").all()) if (await button.isVisible()) await expectUncovered(button);
    await handle.tap();
    await expectFolded(page);
    await handle.focus();
    await page.keyboard.press("Enter");
    await expectLifted(page);
    await noSidewaysScroll(page, width);
  });

  test(`with large text the whole farm fills the map and its numbers clear every control, ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone-390", "One touch browser is enough; the sizes are set inside the test.");
    await openPhone(page, width, height);
    await page.locator("#zf").tap();
    await expect.poll(() => page.evaluate(() => {
      const { W, Hh, s, ox, oy, box, badges, inset, points } = globalThis.eval("({W,Hh,s,ox,oy,box:turnedBox(ALLB,ALLP),badges:s<badgeScale,inset:ins(),points:D.tracts.map(t=>[sx(t.x),sy(t.y)])})");
      const wide = (box[2] - box[0]) * s / (W - inset.l - inset.r), tall = (box[3] - box[1]) * s / (Hh - inset.u - inset.b);
      const problems: string[] = [];
      if (Math.max(wide, tall) < 0.8) problems.push("the farm fills only " + Math.max(wide, tall).toFixed(2) + " of the free map");
      if (box[0] * s + ox < -0.5 || box[2] * s + ox > W + 0.5 || box[3] * s + oy > Hh + 0.5) problems.push("part of the farm is off the map");
      if (!badges) problems.push("the tracts show names, not numbers");
      const map = document.getElementById("c")!.getBoundingClientRect();
      for (const el of document.querySelectorAll<HTMLElement>("#ph,#phn,#sc,#ml,#full,#zc button")) {
        const r = el.getBoundingClientRect();
        if (!r.width || !r.height || getComputedStyle(el).visibility !== "visible") continue;
        points.forEach(([px, py]: [number, number], i: number) => {
          const x = px + map.left, y = py + map.top;
          if (Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom)) < 8.75) problems.push(`Tract ${i + 1} lies under ${el.id}`);
        });
      }
      return problems;
    })).toEqual([]);
  });
}
