import { expect, test, type Locator, type Page } from "@playwright/test";

// A tract's counts by date: the second closed line under a chosen tract's card
// in the Tracts tab, on every date.  Open, it lists each date that counts this
// tract, newest first, with the counts of pine dots and the estimated live
// pines in two labeled groups, and a Show button that opens that date over the
// tract.  It says nothing about what a difference between two dates means.
// Every figure is read from the page's own data, so the specs hold when a
// count is corrected.
//
// A name from the page's script: that script is a classic script, so its
// top-level names are in the page's global scope but not on window.

const line = (page: Page) => page.locator("#tdates");
const rows = (page: Page) => line(page).locator(".dateRow");
async function chooseTract(page: Page, index: number, photo = "") {
  await page.goto("/" + (photo ? `#map=1&photo=${photo}` : ""));
  await page.getByRole("tab", { name: "Tracts" }).click();
  await page.locator(`#p-tracts tr.s[data-i="${index}"]`).click();
  await expect(line(page)).toHaveCount(1);
}
async function openLine(page: Page) {
  await line(page).locator("summary").click();
  await expect(line(page)).toHaveAttribute("open", "");
}
// What one row says: its date's name, its figure and its small line.
const said = (page: Page, nth: number) =>
  rows(page).nth(nth).evaluate((row) => ({
    date: row.dataset.date,
    name: (row.querySelector(".dateTop > span")!.textContent || "").trim(),
    figure: ((row.querySelector("p")!.textContent || "").replace(/\u00a0/g, " ")).trim(),
    small: ((row.querySelector("p.mut")?.textContent || "").replace(/\u00a0/g, " ")).trim(),
  }));
// What the page's data promises a tract, newest first: a row for each date
// that counts it, and none for a date that only carries rings from another
// photo.  The newest photo gives its estimate only.
function promised(page: Page, index: number) {
  return page.evaluate((i) => {
    const g = (name: string) => (0, eval)(name);
    const fmt = (v: number) => { v = Math.round(v); return v < 10000 ? String(v) : v.toLocaleString("en-US"); };
    const k = i + 1, dots: { date: string; figure: string; small: string }[] = [], estimates: { date: string; figure: string; small: string }[] = [];
    const ringOnly: string[] = [], counted: string[] = [];
    for (const id of g("D").order) {
      const A = g("D").singles[id];
      const q = A && A.pine.find((p: number[]) => p[0] === k);
      const tot = A && (A.tot || []).find((p: number[]) => p[0] === k);
      const e = id === "dec" ? g("F").tracts[i].est : tot ? tot.slice(1) : A && A.est && A.pine[0][0] === k ? A.est : null;
      if (q) dots.push({ date: id, figure: `${fmt(q[1])} pine dots on ${q[2].toFixed(1)} acres`, small: `Clear trees found: ${q[3]} · Dots on a real tree: ${q[4]}` });
      if (e) estimates.push({ date: id, figure: `~${fmt(e[0])} (${fmt(e[1])}–${fmt(e[2])}) live pines`, small: "" });
      if (q || e) counted.push(id);
      else if (g("D").car[id]) ringOnly.push(id);
    }
    const names: Record<string, string> = {};
    for (const id of counted.concat(ringOnly)) names[id] = g("YEARS")[id].name;
    return { dots, estimates, counted, ringOnly, names, live: fmt(g("F").tracts[i].live), tracts: g("F").tracts.length as number };
  }, index);
}
// The date the map shows, as the page's script keeps it.
const shown = (page: Page) =>
  page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    return { photo: g("photo") as string, overlay: g("ov") as string, tract: g("selTract") as number, spot: g("selSpot") as number };
  });
// Double the text of the whole page, as a phone's largest setting does: every element once, with its own size doubled.
async function scaleText(page: Page, factor = 2) {
  await page.evaluate((f) => {
    const fresh = [...document.body.querySelectorAll<HTMLElement>("*")].filter((el) => !el.closest("svg"));
    // every size is read before any is changed, so text that follows its parent's size is not counted twice
    const sizes = fresh.map((el) => {
      const parent = el.parentElement!;
      return [el, parseFloat(getComputedStyle(el).fontSize), parent ? parseFloat(getComputedStyle(parent).fontSize) : 0] as const;
    });
    for (const [el, size, parentSize] of sizes) {
      el.dataset.scaled = "1";
      if (el.parentElement?.dataset.scaled && size === parentSize) continue;
      el.style.fontSize = size * f + "px";
    }
  }, factor);
}
// Nothing gets wider than the screen or the pane, every Show button is at least 44 px, and nothing sticks out of the line.
async function expectFits(page: Page, label: string) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: the page`).toBe(true);
  const got = await line(page).evaluate((element) => {
    const pane = document.querySelector("#p-tracts")!;
    const edge = element.getBoundingClientRect();
    return {
      pane: pane.scrollWidth <= pane.clientWidth,
      outside: [...element.querySelectorAll("*")].filter((child) => {
        const box = child.getBoundingClientRect();
        return box.width > 0 && (box.right > edge.right + 1 || box.left < edge.left - 1);
      }).length,
      buttons: [...element.querySelectorAll(".dateRow button")].map((button) => {
        const box = button.getBoundingClientRect();
        return box.height >= 44 && box.width >= 44;
      }),
    };
  });
  expect(got.pane, `${label}: the pane`).toBe(true);
  expect(got.outside, `${label}: nothing sticks out of the line`).toBe(0);
  expect(got.buttons.length, `${label}: the line has buttons`).toBeGreaterThan(0);
  expect(got.buttons.every(Boolean), `${label}: every Show button is at least 44 px`).toBe(true);
}

test("a chosen tract has a second closed line under its card, named Counts by Date, on every date", async ({ page }) => {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  await chooseTract(page, 2);
  await expect(line(page)).not.toHaveAttribute("open", "");
  await expect(line(page).locator("summary")).toHaveText("Counts by Date");
  // the card comes first, and on the newest photo the line of its figures before it
  const order = await line(page).evaluate((element) => [
    element.compareDocumentPosition(document.querySelector("#td .kpi")!) & Node.DOCUMENT_POSITION_PRECEDING,
    element.compareDocumentPosition(document.querySelector("#ts")!) & Node.DOCUMENT_POSITION_PRECEDING,
  ].map(Boolean));
  expect(order).toEqual([true, true]);
  // the same tract on another date: the line is there, and the line of the newest photo's figures is not
  await page.locator("#ph select[data-s=photo]").selectOption("jan");
  await expect(line(page)).toHaveCount(1);
  await expect(line(page).locator("summary")).toHaveText("Counts by Date");
  await expect(page.locator("#td h2")).toHaveText("Tract 3");
  await expect(page.locator("#ts")).toHaveCount(0);
  expect(faults).toEqual([]);
});

for (let index = 0; index < 6; index += 1) {
  test(`Tract ${index + 1} lists its dates newest first, dot counts and estimates in two labeled groups, each as the page's data says`, async ({ page }) => {
    const faults: string[] = [];
    page.on("pageerror", (error) => faults.push(error.message));
    await chooseTract(page, index);
    const want = await promised(page, index);
    await openLine(page);
    await expect(rows(page)).toHaveCount(want.dots.length + want.estimates.length);
    const all = want.dots.concat(want.estimates);
    for (const [nth, row] of all.entries()) {
      const got = await said(page, nth);
      expect(got.date, `row ${nth}`).toBe(row.date);
      expect(got.name, `${row.date}: the date's name`).toContain(want.names[row.date]);
      expect(got.figure, `${row.date}: the figure`).toBe(row.figure);
      expect(got.small, `${row.date}: the tests`).toBe(row.small);
    }
    // the groups in order, each named, and only when it has a row
    const labels = await line(page).locator("strong").allTextContents();
    expect(labels).toEqual([want.dots.length && "Pine Dots on the Photo", want.estimates.length && "Estimated Live Pines"].filter(Boolean));
    // a date can have a button in each list, and each has a name of its own
    const names = await line(page).locator(".dateRow button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
    expect(new Set(names).size, "no two Show buttons share a name").toBe(names.length);
    for (const id of want.ringOnly) await expect(line(page).locator(`.dateRow[data-date="${id}"]`)).toHaveCount(0);
    // the note of the data folder stands over the rows
    expect((await line(page).locator(":scope > p").innerText()).replace(/\u00a0/g, " ")).toBe(
      "A lower count on a later date does not mean trees died.  Growing crowns hide smaller trees, and rows were thinned out of Tract 4 and likely Tract 2.",
    );
    expect(faults).toEqual([]);
  });
}

test("the newest photo gives only its best estimate and its range, never its live dots", async ({ page }) => {
  const hidden: string[] = [];
  for (let index = 0; index < 6; index += 1) {
    await chooseTract(page, index);
    const want = await promised(page, index);
    await openLine(page);
    const newest = await said(page, want.dots.length);
    expect(newest.date).toBe("dec");
    expect(newest.figure).toMatch(/^~[\d,]+ \([\d,]+–[\d,]+\) live pines$/);
    for (const nth of Array.from({ length: want.dots.length }, (_, n) => n)) {
      const got = await said(page, nth);
      if (got.date === "dec" || got.figure.includes(want.live)) hidden.push(`Tract ${index + 1} row ${nth}`);
    }
    const text = (await line(page).innerText()).replace(/\u00a0/g, " ");
    if (text.includes(`${want.live} pine dots`) || text.includes(`${want.live} live dots`)) hidden.push(`Tract ${index + 1}: its live dots`);
  }
  expect(hidden).toEqual([]);
});

test("no word says what a difference between two dates means", async ({ page }) => {
  for (const index of [1, 2, 3, 4]) {
    await chooseTract(page, index);
    await openLine(page);
    const text = (await line(page).innerText()).replace(/\u00a0/g, " ");
    expect(text.match(/\b(more|fewer|less|lost|gained|change|changed|increase|increased|decrease|decreased|grew|shrank|decline|declined|difference)\b/i), `Tract ${index + 1}`).toBeNull();
    // no sum, no difference and no rate between two numbers
    expect(text.match(/\d\s?[+\-−×/]\s?\d/), `Tract ${index + 1}`).toBeNull();
    expect(text.match(/\b(percent|rate)\b/i), `Tract ${index + 1}`).toBeNull();
    // the one word about dying is the note's own
    expect(text.match(/died/g)).toHaveLength(1);
  }
});

test("Show opens a date over the tract with the overlay back on its own photo, and Back returns to the view before", async ({ page }) => {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  await page.goto("/");
  // the overlay on another date than the photo, as a reader may leave it
  await page.locator("#ph select[data-s=ov]").selectOption("jan");
  await page.getByRole("tab", { name: "Tracts" }).click();
  await page.locator('#p-tracts tr.s[data-i="2"]').click();
  await openLine(page);
  const before = await shown(page);
  const entries = await page.evaluate(() => history.length);
  await line(page).locator('.dateRow[data-date="p2021"] button').click();
  await expect.poll(() => shown(page)).toEqual({ photo: "p2021", overlay: "", tract: 2, spot: -1 });
  // the tract fills the map
  await expect.poll(() => page.evaluate(() => {
    const g = (name: string) => (0, eval)(name);
    const box = g("bb")(g("D").tracts[2].r.flat());
    return g("sx")(box[0]) >= -0.5 && g("sx")(box[2]) <= g("W") + 0.5 && g("sy")(box[1]) >= -0.5 && g("sy")(box[3]) <= g("Hh") + 0.5 && g("sx")(box[2]) - g("sx")(box[0]) > g("W") / 2;
  })).toBe(true);
  await expect(line(page)).toHaveAttribute("open", "");
  await expect(page.locator('#tdates .dateRow[data-date="p2021"] .dateTop > span')).toHaveAttribute("aria-current", "true");
  await expect(page.locator("#td .kpi > .mut").first()).toHaveText("April 2021");
  await expect(page.locator("#t-tracts")).toHaveAttribute("aria-selected", "true");
  await expect.poll(() => page.evaluate(() => location.hash)).toContain("photo=p2021");
  expect(await page.evaluate(() => location.hash)).toContain("tract=3");
  expect(await page.evaluate(() => history.length), "one entry for one deliberate navigation").toBe(entries + 1);
  await expect.poll(() => page.evaluate(() => scrollY), "the map is in view").toBe(0);
  // the card was drawn again, so the map takes the place of the button that was pressed
  await expect(page.locator("#c")).toBeFocused();

  await page.goBack();
  await expect.poll(() => shown(page)).toEqual({ photo: before.photo, overlay: before.overlay, tract: 2, spot: -1 });
  await expect(line(page)).toHaveAttribute("open", "");
  await expect(page.locator('#tdates .dateRow[data-date="dec"] .dateTop > span')).toHaveAttribute("aria-current", "true");
  expect(faults).toEqual([]);
});

test("Show on a turned map keeps the angle and fits the tract as closely as the Tracts list does", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  const camera = () => page.evaluate(() => ["s", "ox", "oy", "turn"].map((name) => (0, eval)(name) as number));
  for (const degrees of [30, 200]) {
    // turned, and moved away from the tract
    await page.evaluate((angle) => (0, eval)(`turnTo(${angle});zoom(3,0,0);0`), degrees * Math.PI / 180);
    const turned = (await camera())[3];
    await line(page).locator('.dateRow[data-date="p2021"] button').click();
    await expect.poll(() => shown(page)).toMatchObject({ photo: "p2021", tract: 2 });
    const byDate = await camera();
    expect(byDate[3], `the angle at ${degrees}`).toBe(turned);
    // the same tract, chosen in the list with the same date on the map
    await page.locator('#p-tracts tr.s[data-i="2"]').click();
    const byList = await camera();
    for (const [n, value] of byList.entries()) expect(byDate[n], `the view at ${degrees}`).toBeCloseTo(value, 6);
    await line(page).locator('.dateRow[data-date="jan"] button').click();
    await expect.poll(() => shown(page)).toMatchObject({ photo: "jan", tract: 2 });
  }
});

test("each Show button is named after its date and its list and works from the keyboard", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  const want = await promised(page, 2);
  const names = await line(page).locator(".dateRow button").evaluateAll((buttons) => buttons.map((button) => button.getAttribute("aria-label")));
  const listed = (rows: { date: string }[], head: string) => rows.map((row) => `Show ${want.names[row.date]}, ${head}`);
  expect(names).toEqual(listed(want.dots, "Pine Dots on the Photo").concat(listed(want.estimates, "Estimated Live Pines")));
  const button = line(page).locator('.dateRow[data-date="jan"] button');
  await button.focus();
  await expect(button).toBeFocused();
  await page.keyboard.press("Enter");
  await expect.poll(() => shown(page)).toMatchObject({ photo: "jan", overlay: "", tract: 2 });
});

// The center of an element, brought into view first and proved to be under the pointer, so a miss cannot pass for a result.
async function center(target: Locator) {
  await target.scrollIntoViewIfNeeded();
  const box = (await target.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  expect(await target.evaluate((element, [px, py]) => element.contains(document.elementFromPoint(px, py)), [x, y]), "the element is under the pointer").toBe(true);
  return { box, x, y };
}

test("only the Show button opens a date: a drag that copies a figure, or a tap on the row's date, leaves the date as it is", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  const before = await shown(page);
  // a tap on the row's date, beside its button
  const date = await center(line(page).locator('.dateRow[data-date="p2021"] .dateTop > span'));
  await page.mouse.click(date.x, date.y);
  expect(await shown(page)).toEqual(before);
  expect(await page.evaluate(() => location.hash)).not.toContain("photo=p2021");
  // a drag across a row's figure, as a reader copying it makes
  const figure = await center(line(page).locator('.dateRow[data-date="p2021"] p').first());
  await page.mouse.move(figure.box.x + 2, figure.y);
  await page.mouse.down();
  await page.mouse.move(figure.box.x + figure.box.width - 2, figure.y, { steps: 4 });
  await page.mouse.up();
  expect(await shown(page)).toEqual(before);
  // the button of the same row still opens the date
  const button = await center(line(page).locator('.dateRow[data-date="p2021"] button'));
  await page.mouse.click(button.x, button.y);
  await expect.poll(() => shown(page)).toMatchObject({ photo: "p2021", overlay: "", tract: 2 });
});

test("the line stays as the reader left it when another tract is chosen, and after Show", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  await page.locator('#p-tracts tr.s[data-i="4"]').click();
  await expect(page.locator("#td h2")).toHaveText("Tract 5");
  await expect(line(page)).toHaveAttribute("open", "");
  await line(page).locator('.dateRow[data-date="p2009"] button').click();
  await expect.poll(() => shown(page)).toMatchObject({ photo: "p2009", tract: 4 });
  await expect(line(page)).toHaveAttribute("open", "");
  await line(page).locator("summary").click();
  await page.locator('#p-tracts tr.s[data-i="2"]').click();
  await expect(page.locator("#td h2")).toHaveText("Tract 3");
  await expect(line(page)).not.toHaveAttribute("open", "");
});

test("every sentence gap in the line is a no-break space and a space", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  const gaps = await line(page).evaluate((element) => {
    const texts: string[] = [];
    const walk = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) texts.push(node.textContent || "");
    return texts.filter((text) => / {2}/.test(text) || /[.!?] [A-Z]/.test(text.replace(/\.\u00a0 /g, ".")));
  });
  expect(gaps).toEqual([]);
});

test("nothing gets wider than the pane and every Show button is at least 44 px", async ({ page }, info) => {
  await chooseTract(page, 2);
  await openLine(page);
  await expectFits(page, info.project.name);
});

test("with the text doubled on the narrowest phone, the rows wrap and every Show button stays in reach", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-320", "Checked at the narrowest width the page supports.");
  await chooseTract(page, 2);
  await openLine(page);
  await scaleText(page);
  await expectFits(page, "text doubled");
  // each button can be tapped: it is whole, inside the pane, and nothing of the pane lies over it
  const blocked = await line(page).locator(".dateRow button").evaluateAll((buttons) => {
    const pane = document.querySelector("#p-tracts")!.getBoundingClientRect();
    return buttons.filter((button) => {
      button.scrollIntoView({ block: "center", behavior: "instant" });
      const box = button.getBoundingClientRect();
      const hit = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
      return box.left < pane.left - 1 || box.right > pane.right + 1 || !button.contains(hit);
    }).length;
  });
  expect(blocked).toBe(0);
  // the words of a row stay whole: no line of a row is cut off
  const cut = await rows(page).evaluateAll((rows) => rows.filter((row) => row.scrollWidth > row.clientWidth + 1).length);
  expect(cut).toBe(0);
});

// Every Show button is whole inside the pane and can be pressed: nothing of the page lies over it.
const blocked = (page: Page) => line(page).locator(".dateRow button").evaluateAll((buttons) => {
  const pane = document.querySelector("#p-tracts")!.getBoundingClientRect();
  return buttons.filter((button) => {
    button.scrollIntoView({ block: "center", behavior: "instant" });
    const box = button.getBoundingClientRect();
    return box.left < pane.left - 1 || box.right > pane.right + 1 || !button.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2));
  }).length;
});

test("the line fits the panel at its narrowest, also with the text doubled", async ({ page }, info) => {
  test.skip(info.project.name !== "desktop", "Only a wide screen has a panel that can be resized.");
  await page.addInitScript(() => localStorage.setItem("farm-side-width", "280"));
  await chooseTract(page, 2);
  expect(await page.locator("#side").evaluate((side) => Math.round(side.getBoundingClientRect().width))).toBe(280);
  await openLine(page);
  await expectFits(page, "a panel of 280 px");
  expect(await blocked(page)).toBe(0);
  await scaleText(page);
  await expectFits(page, "a panel of 280 px, text doubled");
  expect(await blocked(page)).toBe(0);
});

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`on the phone sheet every row is in reach, and Show folds the sheet with the whole tract in view, ${width}x${height}`, async ({ page }, info) => {
    test.skip(info.project.name !== "phone-390", "Explicit phone sizes with touch");
    await page.setViewportSize({ width, height });
    await chooseTract(page, 2);
    await openLine(page);
    await expectFits(page, `${width}x${height}`);
    expect(await blocked(page)).toBe(0);
    // only December 2026 has the strip of headline numbers over the foot of the map
    for (const [date, strip] of [["p2021", false], ["dec", true]] as const) {
      await line(page).locator(`.dateRow[data-date="${date}"] button`).tap();
      await expect.poll(() => shown(page)).toMatchObject({ photo: date, tract: 2 });
      await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
      await expect(page.locator("#sheetHandle")).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator("#peekFigures")).toBeVisible({ visible: strip });
      // the whole tract shows between the date box and the strip, or the foot of the map
      const [top, bottom, from, to] = await page.evaluate(() => {
        const g = (name: string) => (0, eval)(name), map = document.getElementById("map")!.getBoundingClientRect(), ys = g("D").tracts[2].r.flat().map((p: number[]) => g("sy")(p[1]));
        const strip = document.getElementById("peekFigures")!.getBoundingClientRect();
        return [Math.min(...ys), Math.max(...ys), document.getElementById("tl")!.getBoundingClientRect().bottom - map.top, (strip.height ? strip.top : map.bottom) - map.top];
      });
      expect(top, date).toBeGreaterThanOrEqual(from);
      expect(bottom, date).toBeLessThanOrEqual(to);
    }
  });
}
