import { expect, test, type CDPSession, type Locator, type Page } from "@playwright/test";

// Safari's 200% text lays a phone out at half its size:  an iPhone 16 Pro Max is 220 x 395 upright and
// 478 x 220 on its side, or about 180 high while Safari's bars show.  The smaller iPhones come to 187 to 195
// and 426.  Every case sets its own screen size, so one touch project covers them all.
test.beforeEach(() => {
  test.skip(test.info().project.name !== "phone-390", "Explicit phone sizes with touch");
});

const UPRIGHT = [[220, 395], [195, 330], [187, 330]], SIDE = [[478, 220], [478, 180], [426, 190]];
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPj/HwADBwIAMCbHYQAAAABJRU5ErkJggg==", "base64");
const run = <T>(page: Page, code: string) => page.evaluate(c => globalThis.eval(c), code) as Promise<T>;
const frames = (page: Page) => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));

// The size, with the room an iPhone on its side keeps for its camera and its home bar.
async function resize(page: Page, cdp: CDPSession, width: number, height: number) {
  const side = width > height;
  await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: side ? 31 : 0, right: side ? 31 : 0, bottom: side ? 10 : 0 } });
  await page.setViewportSize({ width, height });
  await expect.poll(() => run(page, "document.documentElement.clientWidth===" + width + "&&document.documentElement.clientHeight===" + height + "&&W===map.clientWidth&&Hh===map.clientHeight")).toBe(true);
  await frames(page);
}
async function open(page: Page, width: number, height: number) {
  await page.route("**/photos/**", route => route.fulfill({ contentType: "image/png", body: PIXEL }));
  const cdp = await page.context().newCDPSession(page);
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await resize(page, cdp, width, height);
  return cdp;
}

const TREES: Record<string, string> = { "likely dead pine": "K.findIndex((k,i)=>k===0&&!SP[i])", "live pine": "K.indexOf(1)" };
async function openCard(page: Page, kind: string) {
  if (kind === "cluster") await run(page, "goSpot(D.spots[0].n);0");
  else await run(page, `(()=>{const i=${TREES[kind]};moved=1;home=null;s=9;ox=W/2-X[i]/10*s;oy=Hh*.6-Y[i]/10*s;sel=i;treeCard(i);draw()})()`);
  await expect(page.locator("#card")).toBeVisible();
  await expect(page.locator("#card .canopyHere").filter({ hasText: "…" })).toHaveCount(0);
  await frames(page);
}

// A finger lands somewhere on a button, so its corners count as well as its middle.
const taps = (target: Locator) => target.evaluate(e => {
  const r = e.getBoundingClientRect(), [a, b] = parseFloat(getComputedStyle(e).borderRadius) > r.width * .4 ? [.2, .8] : [.1, .9];
  return r.width > 0 && [[.5, .5], [a, a], [b, a], [a, b], [b, b]].every(([x, y]) => e.contains(document.elementFromPoint(r.left + x * r.width, r.top + y * r.height)));
});
const look = (page: Page) => page.evaluate(() => {
  const at = (id: string) => document.getElementById(id)!, card = at("card"), box = card.getBoundingClientRect(), map = at("map").getBoundingClientRect();
  const [px, py] = globalThis.eval("[cardPoint[0]*s+ox,cardPoint[1]*s+oy]");
  const top = card.querySelector(".cardTop")!.getBoundingClientRect(), row = card.querySelector(".go")!, pinned = card.classList.contains("pinned");
  return {
    scroll: card.scrollTop, end: card.scrollHeight - card.clientHeight - card.scrollTop < 1.5,
    onScreen: box.left >= 0 && box.right <= document.documentElement.clientWidth && box.bottom <= Math.min(innerHeight, map.bottom),
    share: box.width * box.height / (map.width * map.height),
    covered: [...document.querySelectorAll("#ph,#full,#sc,#ml")].filter(e => {
      const r = e.getBoundingClientRect();
      return r.width && r.left < box.right - .5 && r.right > box.left + .5 && r.top < box.bottom - .5 && r.bottom > box.top + .5;
    }).map(e => e.id),
    tree: document.elementFromPoint(map.left + px, map.top + py)?.id,
    lines: (box.bottom - top.bottom - (pinned ? row.getBoundingClientRect().height : 0)) / parseFloat(getComputedStyle(card).lineHeight),
    text: [top.bottom, pinned ? row.getBoundingClientRect().top : box.bottom],
  };
});

// A finger drawn slowly up the inside of the card, and lifted after it has stopped.  Neither a wheel nor a script.
async function drag(page: Page, cdp: CDPSession) {
  const [x, from, to] = await page.evaluate(() => {
    const card = document.getElementById("card")!, box = card.getBoundingClientRect(), top = card.querySelector(".cardTop")!.getBoundingClientRect().bottom;
    const row = card.classList.contains("pinned") ? card.querySelector(".go")!.getBoundingClientRect().top : box.bottom;
    const from = Math.min(row, innerHeight) - 4;
    return [box.left + box.width / 2, from, Math.max(top + 3, from - 60)];
  });
  const send = (type: "touchStart" | "touchMove" | "touchEnd", y?: number) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: y === undefined ? [] : [{ x, y }] });
  await send("touchStart", from);
  // Each step waits until the page has drawn the one before.  The last steps stay in one place, so the finger has stopped and nothing glides on after it lifts.
  for (const part of [.1, .2, .3, .4, .5, .6, .7, .8, .9, 1, 1, 1, 1]) {
    await send("touchMove", from + (to - from) * part);
    await frames(page);
  }
  await send("touchEnd");
  await frames(page);
}

for (const [width, height] of [...UPRIGHT, ...SIDE]) {
  test(`a finger reaches everything in a card at ${width} × ${height}`, async ({ page }) => {
    test.setTimeout(120_000);
    const cdp = await open(page, width, height), card = page.locator("#card");
    const copy = card.locator("[data-copy]"), maps = card.getByRole("link", { name: "Open in Google Maps" });
    for (const kind of ["likely dead pine", "live pine", "cluster"]) {
      await openCard(page, kind);
      const first = await look(page);
      expect(first.scroll, `a new card for a ${kind} starts at the top`).toBe(0);
      expect(first, kind).toMatchObject({ onScreen: true, covered: [], tree: "c" });
      expect(first.share, "less than half of the map is covered").toBeLessThan(.47);
      expect(await taps(card.locator(".more"))).toBe(true);
      expect(await taps(card.locator(".x"))).toBe(true);
      // Only the smallest phones, held upright, have no room to keep these two in view.
      const kept = width >= 220;
      if (kept) {
        expect([await taps(copy), await taps(maps)], `the position buttons for a ${kind} show at once`).toEqual([true, true]);
        expect(first.lines).toBeGreaterThan(2);
      }
      const seen = { copy: false, maps: false, at: false };
      let last = -1;
      for (let n = 0; n < 40; n++) {
        const now = await look(page);
        seen.copy ||= await taps(copy);
        seen.maps ||= await taps(maps);
        const at = await card.locator(".at").evaluate(e => { const r = e.getBoundingClientRect(); return [r.top, r.bottom]; });
        seen.at ||= at[0] >= now.text[0] - 1 && at[1] <= now.text[1] + 1;
        if (now.end) break;
        expect(now.scroll, `drag ${n} moved the ${kind}'s text`).toBeGreaterThan(last);
        last = now.scroll;
        await drag(page, cdp);
      }
      expect(seen, kind).toEqual({ copy: true, maps: true, at: true });
      expect((await look(page)).end).toBe(true);
      expect(await page.evaluate(() => scrollY), "the page itself stayed").toBe(0);
    }
  });
}

test("turning the phone moves a card's buttons, and keeps the focus and the details", async ({ page }) => {
  const cdp = await open(page, 220, 395), card = page.locator("#card"), copy = card.locator("[data-copy]"), maps = card.getByRole("link");
  await openCard(page, "likely dead pine");
  await copy.focus();
  for (const [width, height, home] of [[478, 220, "cardTop"], [220, 395, "card"], [478, 180, "cardTop"], [390, 844, "card"]] as const) {
    await resize(page, cdp, width, height);
    await expect.poll(() => copy.evaluate(e => { const box = e.parentElement!.parentElement!; return box.id || box.className; })).toBe(home);
    await expect(copy).toBeFocused();
    expect([await taps(copy), await taps(maps), await taps(card.locator(".more")), await taps(card.locator(".x"))]).toEqual([true, true, true, true]);
    await expect(card.locator(".go")).toHaveCount(1);
  }
  await resize(page, cdp, 478, 220);
  await card.getByRole("button", { name: "More Details" }).tap();
  const sheet = page.locator("#detailSheet");
  await expect(sheet.getByRole("button", { name: "Copy Position" })).toHaveCount(1);
  await expect(sheet.getByRole("link", { name: "Open in Google Maps" })).toHaveCount(1);
});

for (const [width, height] of [...UPRIGHT, ...SIDE]) {
  test(`the words of the date box stay inside it at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    const outside = () => page.evaluate(() => [...document.querySelectorAll("#ph .dateCaption,#ph .dateValue,#ph .po")].flatMap(e => {
      // a letter's box is taller than its line, so only the line counts
      const range = document.createRange(), line = parseFloat(getComputedStyle(e).lineHeight), own = e.closest(".dateChoice,.po")!.getBoundingClientRect(), all = document.getElementById("ph")!.getBoundingClientRect();
      range.selectNodeContents(e);
      return [...range.getClientRects()].filter(r => {
        const spare = Math.max(0, r.height - line) / 2;
        return r.width && [own, all].some(b => r.left < b.left - .5 || r.right > b.right + .5 || r.top + spare < b.top - .5 || r.bottom - spare > b.bottom + .5);
      }).map(() => e.textContent!.trim());
    }));
    expect(await outside()).toEqual([]);
    // An iPhone can enlarge the text of a page on its side by itself.  The box grows with it.
    await page.evaluate(() => {
      const sizes = [...document.querySelectorAll<HTMLElement>("#ph *")].map(e => [e, parseFloat(getComputedStyle(e).fontSize)] as const);
      for (const [e, size] of sizes) e.style.fontSize = size * 1.4 + "px";
    });
    await frames(page);
    expect(await outside(), "with larger text").toEqual([]);
  });
}

for (const [width, height] of UPRIGHT) {
  test(`the map's buttons and the tabs stay on the screen at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "nothing makes the page wider").toBe(0);
    const boxes = await page.evaluate(() => ["full", "mk", "sc", "ph", "zc"].map(id => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      return { id, left: r.left, right: r.right, top: r.top, bottom: r.bottom };
    }));
    for (const [i, a] of boxes.entries()) {
      expect(a.left, a.id).toBeGreaterThanOrEqual(13);
      expect(a.right, a.id).toBeLessThanOrEqual(width - 13);
      for (const b of boxes.slice(i + 1)) expect(a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom, `${a.id} and ${b.id} are apart`).toBe(false);
    }
    const full = page.locator("#full");
    expect([await taps(full), await taps(page.locator("#mk"))]).toEqual([true, true]);
    await full.tap();
    await expect(page.locator("body")).toHaveClass(/\bfull\b/);
    expect(await taps(full)).toBe(true);
    await full.tap();
    await expect(page.locator("body")).not.toHaveClass(/\bfull\b/);
    for (const tab of await page.getByRole("tab").all()) {
      await tab.scrollIntoViewIfNeeded();
      expect(await taps(tab), await tab.innerText()).toBe(true);
    }
  });
}

for (const [width, height] of [[220, 395], [320, 480]]) {
  test(`Home shows the whole farm while the ruler is on at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    const before = await run<number>(page, "s");
    await page.locator("#zm").tap();
    await page.locator("#zf").tap();
    // The ruler clears the foot of the map, so the farm can only grow.
    expect(await run<number>(page, "s")).toBeGreaterThanOrEqual(before);
    expect(await run<boolean>(page, "(b=>b[0]*s+ox>=0&&b[2]*s+ox<=W&&b[1]*s+oy>=0&&b[3]*s+oy<=Hh)(ALLB)")).toBe(true);
  });
}

for (const [width, height] of [[220, 395], [478, 220], [426, 190]]) {
  test(`the note of an older date gives its room to a card at ${width} × ${height}`, async ({ page }) => {
    const cdp = await open(page, width, height), note = page.locator("#phn");
    await page.getByRole("combobox", { name: "photo date", exact: true }).selectOption("feb");
    await expect(note).toBeVisible();
    await openCard(page, "likely dead pine");
    await expect(note).toBeHidden();
    const now = await look(page);
    expect(now).toMatchObject({ onScreen: true, covered: [], tree: "c", scroll: 0 });
    expect(now.lines).toBeGreaterThan(2);
    await expect(page.locator("#card h3")).toContainText("February 2026");
    await drag(page, cdp);
    expect((await look(page)).scroll).toBeGreaterThan(0);
    await page.locator("#card .x").tap();
    await expect(note).toBeVisible();
  });
}

test("the layers can be read and used on the narrowest screens", async ({ page }) => {
  for (const [width, height] of UPRIGHT) {
    await open(page, width, height);
    const camera = await run<number[]>(page, "[ox,oy,s]");
    await page.locator("#zl").tap();
    const panel = page.locator("#tp");
    await expect(panel).toBeVisible();
    await expect.poll(() => panel.evaluate(e => {
      const wide = document.documentElement.clientWidth;
      return [...e.querySelectorAll("button,select,input")].filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > wide + .5); }).length;
    }), "no control is past the edge").toBe(0);
    expect(await panel.locator(".nm").first().evaluate(e => e.getBoundingClientRect().width), "a layer's name has room for a word").toBeGreaterThan(55);
    await panel.getByRole("button", { name: "close" }).tap();
    await expect(panel).toBeHidden();
    expect(await run<number[]>(page, "[ox,oy,s]")).toEqual(camera);
  }
});

test("the ruler leaves the row of map tools free", async ({ page }) => {
  for (const [width, height] of SIDE) {
    await open(page, width, height);
    await page.locator("#zm").tap();
    await expect(page.locator("#msg")).toBeVisible();
    for (const id of ["#zf", "#zg", "#zm", "#zl", "#md"]) expect(await taps(page.locator(id)), `${id} at ${width} × ${height}`).toBe(true);
  }
});

// No word in these is broken or cut:  each lies on one line and ends inside the box of its line.  The values in small are not part of a name and are skipped.
const brokenWords = (target: Locator) => target.evaluateAll(items => {
  const hurt: string[] = [];
  for (const el of items) {
    const right = el.getBoundingClientRect().right, walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (node.parentElement!.closest("small")) continue;
      for (const word of (node.textContent || "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
        const lines = [...range.getClientRects()];
        // A word with lines on more than one row is split, and one that runs past the right of its box is cut.
        if (lines.length && (new Set(lines.map(line => Math.round(line.top))).size > 1 || lines[lines.length - 1].right > right + .5)) hurt.push(word[0]);
      }
    }
  }
  return hurt;
});

// The ruler on, with a line between two points of the map.
const drawLine = (page: Page) => run(page, "setMeas(true); meas.push([700,800],[720,885],[790,920]); measText(); 0");

// Each figure of the ruler, a number and its unit, is on one line.
const splitFigures = (page: Page) => page.locator("#msg .fg b").evaluateAll(all => all.filter(b => new Set([...b.getClientRects()].map(r => Math.round(r.top))).size > 1).map(b => b.textContent));

// The ruler's words are whole, its message lies on the screen, and Undo and Done take a tap.
async function expectRulerWhole(page: Page, width: number, height: number, what: string) {
  await expect(page.locator("#msg .fg>span").first()).toContainText("distance:");
  expect(await brokenWords(page.locator("#msg .fg>span")), what + ": every word of the ruler stays whole").toEqual([]);
  expect(await splitFigures(page), what + ": no number is apart from its unit").toEqual([]);
  const box = (await page.locator("#msg").boundingBox())!;
  expect(box.x >= 0 && box.x + box.width <= width, what + ": the ruler's message lies across the screen").toBe(true);
  for (const id of ["#mu", "#md"]) {
    const r = (await page.locator(id).boundingBox())!;
    expect(r.x >= 0 && r.x + r.width <= width && r.y >= 0 && r.y + r.height <= height, what + ": " + id + " lies on the screen").toBe(true);
    expect(await taps(page.locator(id)), what + ": " + id + " takes a tap").toBe(true);
  }
}

// Every layer's name is whole and clear of its row's switch, symbol and info button, the rows under More Tree Layers too.  Nothing of the sheet is past the screen, and Close takes a tap.
async function expectLayerNamesWhole(page: Page, what: string) {
  const panel = page.locator("#tp");
  await expect(panel).toBeVisible();
  const more = panel.locator("button[data-mo]");
  if (await more.getAttribute("aria-expanded") === "false") await more.tap();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  expect(await panel.locator(".or .nm").count(), what + ": the sheet lists layers").toBeGreaterThan(1);
  expect(await brokenWords(panel.locator(".or .nm")), what + ": every word of a layer's name stays whole").toEqual([]);
  const covers = await panel.evaluate(e => [...e.querySelectorAll<HTMLElement>(".or")].filter(row => {
    const parts = [row.querySelector(".tg")!, row.querySelector(".tg")!.nextElementSibling!, row.querySelector(".nm")!, row.querySelector(".ib")].filter(Boolean).map(x => x!.getBoundingClientRect()).filter(r => r.width);
    return parts.some((p, i) => parts.slice(i + 1).some(q => p.left < q.right - .5 && p.right > q.left + .5 && p.top < q.bottom - .5 && p.bottom > q.top + .5));
  }).map(row => row.querySelector(".nm")!.textContent));
  expect(covers, what + ": nothing in a layer's row covers another part of it").toEqual([]);
  const past = await panel.evaluate(e => [...e.querySelectorAll<HTMLElement>("button,select,input,.nm")].filter(b => { const r = b.getBoundingClientRect(); return r.width && (r.left < 0 || r.right > document.documentElement.clientWidth + .5); }).length);
  expect(past, what + ": nothing of the sheet is past the screen").toBe(0);
  expect(await taps(page.locator("#tp button.x")), what + ": Close takes a tap").toBe(true);
}

// Layers opens over the ruler.  The sheet lists its layers whole, the ruler's words stay whole, Undo and Done stay in reach, and the reading is the same after the sheet closes.
async function expectLayersOverRuler(page: Page, width: number, height: number) {
  const reading = await page.locator("#msg .fg>span").first().innerText();
  await page.locator("#zl").tap();
  await expectLayerNamesWhole(page, "Layers open");
  expect(await brokenWords(page.locator("#msg .fg>span")), "Layers open: every word of the ruler stays whole").toEqual([]);
  for (const id of ["#mu", "#md"]) {
    const r = (await page.locator(id).boundingBox())!;
    expect(r.x >= 0 && r.x + r.width <= width && r.y >= 0 && r.y + r.height <= height, "Layers open: " + id + " lies on the screen").toBe(true);
    expect(await taps(page.locator(id)), "Layers open: " + id + " takes a tap").toBe(true);
  }
  expect(await splitFigures(page), "Layers open: no number is apart from its unit").toEqual([]);
  // The readout moves into a sheet as wide as the screen, so it covers none of the sheet's own controls.
  for (const control of [page.locator("#layerSection"), ...await page.locator("#tp .sheetZoom button").all()])
    if (await control.isVisible()) expect(await taps(control), "Layers open: " + (await control.innerText()).slice(0, 20) + " takes a tap").toBe(true);
  expect(await page.locator("#tp .ovs").evaluate(e => e.clientHeight), "Layers open: the list keeps room for a row").toBeGreaterThanOrEqual(44);
  await page.locator("#tp button.x").tap();
  await expect(page.locator("#tp")).toBeHidden();
  await expect(page.locator("#map>#msg"), "the readout is back on the map").toHaveCount(1);
  await expect(page.locator("#msg .fg>span").first()).toHaveText(reading);
}

// A ruler's figure has no room beside Undo and Done on a very narrow screen, so it takes a line of its own.
for (const [width, height, how] of [...[...UPRIGHT, [239, 467], [268, 460], [320, 480], [435, 467]].map(size => [...size, "upright"]), ...[ [478, 220], [426, 190] ].map(size => [...size, "on its side"])]) {
  test(`the ruler's figures and each layer's name keep their words whole ${how} at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    await drawLine(page);
    await expectRulerWhole(page, width, height, "Layers closed");
    await expectLayersOverRuler(page, width, height);
    await expectRulerWhole(page, width, height, "Layers closed again");
  });
}

// Safari's 150% text lays a large iPhone out about 293 px wide and 520 to 560 high.  Under 320 px wide the Layers sheet holds the ruler's readout at any height and stops below the map tools.
for (const [width, height] of [[195, 501], [220, 620], [260, 501], [293, 530], [293, 560], [319, 640]]) {
  test(`Layers holds the ruler's readout and cuts no map button at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    // The map buttons with only a part above the sheet's edge.
    const cut = () => page.evaluate(() => {
      const sheet = document.getElementById("tp")!, edge = sheet.getBoundingClientRect().top;
      return [...document.querySelectorAll<HTMLElement>("#map button")].filter(b => {
        const r = b.getBoundingClientRect();
        return !sheet.contains(b) && r.width && getComputedStyle(b).visibility === "visible" && r.top < edge - .5 && r.bottom > edge + .5;
      }).map(b => b.id);
    });
    await page.locator("#zl").tap();
    await expect(page.locator("#tp")).toBeVisible();
    expect(await cut(), "without the ruler").toEqual([]);
    await page.locator("#tp button.x").tap();
    await drawLine(page);
    for (const full of [false, true]) {
      if (full) await run(page, "setFull(true);0");
      await page.locator("#zl").tap();
      await expect(page.locator("#tp>#msg"), "the readout is in the sheet").toBeVisible();
      await frames(page);
      expect(await cut(), full ? "in full screen" : "with the ruler").toEqual([]);
      await page.locator("#tp button.x").tap();
      await expectLayersOverRuler(page, width, height);
      await expectRulerWhole(page, width, height, "Layers closed again");
    }
  });
}

// At 501 to 557 px high the sheet reached over the lower part of the Layers button on every upright phone.
test("Layers stops below the map tools on a short upright phone", async ({ page }) => {
  for (const [width, height] of [[320, 501], [320, 530], [360, 512], [375, 553], [430, 540], [375, 557], [600, 520]]) {
    await open(page, width, height);
    await page.locator("#zl").tap();
    await expect(page.locator("#tp")).toBeVisible();
    await frames(page);
    const edge = (await page.locator("#tp").boundingBox())!.y, button = (await page.locator("#zl").boundingBox())!;
    expect(edge, `the sheet starts under the Layers button at ${width} × ${height}`).toBeGreaterThanOrEqual(button.y + button.height - .5);
    expect(await taps(page.locator("#zl")), `the Layers button at ${width} × ${height}`).toBe(true);
    expect(await page.locator("#tp .ovs").evaluate(e => e.clientHeight), `the list keeps room for three rows at ${width} × ${height}`).toBeGreaterThanOrEqual(132);
  }
});

test("a failed photo leaves Layers room for the ruler and a layer on a narrow phone", async ({ page }) => {
  await withPhoto(page);
  await page.route("**/photos/**", route => route.fulfill({ contentType: "image/png", body: PIXEL }));
  await page.route("**/photos/dec.webp", route => route.abort());
  for (const [width, height] of [[293, 530], [293, 560], [260, 501], [195, 501], [195, 611]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await expect(page.locator("#retryPhoto")).toBeVisible();
    await drawLine(page);
    for (const full of [false, true]) {
      const what = `at ${width} × ${height}` + (full ? " in full screen" : "");
      if (full) await run(page, "setFull(true);0");
      await page.locator("#zl").tap();
      await expect(page.locator("#tp>#msg"), what).toBeVisible();
      await frames(page);
      for (const id of ["#retryPhoto", "#mu", "#md", "#layerSection", "#tp button.x"]) expect(await taps(page.locator(id)), `${id} ${what}`).toBe(true);
      expect(await page.locator("#tp .ovs").evaluate(e => e.clientHeight), `the list keeps room for a row ${what}`).toBeGreaterThanOrEqual(44);
      await page.locator("#tp button.x").tap();
    }
  }
});

test("the ruler's readout moves into Layers under 320 px wide and back to the map from there on", async ({ page }) => {
  const cdp = await open(page, 319, 568);
  await drawLine(page);
  await page.locator("#zl").tap();
  await expect(page.locator("#tp>#msg")).toBeVisible();
  // An ordinary phone keeps the sheet's height and has the readout on the map.
  for (const [width, height, top] of [[320, 568, 239], [390, 844, 473]]) {
    await resize(page, cdp, width, height);
    await expect(page.locator("#map>#msg")).toBeVisible();
    expect(await taps(page.locator("#md")), `Done at ${width} × ${height}`).toBe(true);
    expect(Math.round((await page.locator("#tp").boundingBox())!.y), `the sheet's edge at ${width} × ${height}`).toBe(top);
  }
  await resize(page, cdp, 319, 568);
  await expect(page.locator("#tp>#msg")).toBeVisible();
  expect(await taps(page.locator("#md")), "Done in the sheet again").toBe(true);
});

// On a screen at most 500 px high the Layers sheet was 46 percent of the width, too narrow for a layer's row.  Up to 435 px wide it takes the whole width.  Wider, it stays a drawer beside the map, and a name with too little room beside its switch takes the line under it.
for (const [width, height] of [[195, 350], [239, 467], [240, 467], [260, 467], [268, 460], [434, 467], [435, 467], [440, 467], [481, 350], [500, 350], [512, 350]]) {
  test(`the Layers sheet has room for its rows and each name keeps its words whole at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    await page.locator("#zl").tap();
    await expect(page.locator("#tp")).toBeVisible();
    const sheet = (await page.locator("#tp").boundingBox())!;
    if (width > 435) {
      expect(sheet.width, "the Layers sheet is at least 200 px wide").toBeGreaterThanOrEqual(200);
      expect(sheet.width, "the map stays beside the Layers sheet").toBeLessThan(width - 100);
    } else expect(sheet.width, "the Layers sheet is as wide as the screen").toBe(width);
    await expectLayerNamesWhole(page, `${width} × ${height}`);
  });
}

test("a message over a Layers sheet as wide as the screen can be read and leaves the sheet's controls free", async ({ page }) => {
  for (const [width, height] of [[195, 350], [268, 460], [435, 467]]) {
    await open(page, width, height);
    await page.locator("#zl").tap();
    await run(page, "say('The water layers could not be loaded.',0);0");
    const message = page.locator("#msg");
    await expect(message).toBeVisible();
    expect(await brokenWords(message), `the message at ${width} × ${height}`).toEqual([]);
    const box = (await message.boundingBox())!;
    expect(box.x >= 0 && box.x + box.width <= width && box.y >= 0 && box.y + box.height <= height, `the message is on the screen at ${width} × ${height}`).toBe(true);
    for (const control of [page.locator("#layerSection"), page.locator("#tp button.x"), ...await page.locator("#tp .sheetZoom button").all()]) expect(await taps(control), `the sheet's controls at ${width} × ${height}`).toBe(true);
  }
});

test("the ruler keeps its place in the Tab order and its focus while Layers covers the map", async ({ page }) => {
  await open(page, 268, 460);
  await drawLine(page);
  await page.locator("#zl").tap();
  await expect(page.locator("#tp>#msg")).toBeVisible();
  await page.locator("#layerSection").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#md")).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator("#mu")).toBeFocused();
  // Wider, the sheet leaves room for the readout on the map.
  await page.setViewportSize({ width: 600, height: 460 });
  await expect(page.locator("#map>#msg")).toBeVisible();
  await expect(page.locator("#mu")).toBeFocused();
  await page.setViewportSize({ width: 268, height: 460 });
  await expect(page.locator("#tp>#msg")).toBeVisible();
  await expect(page.locator("#mu")).toBeFocused();
});

// The farm's data with one main photo, so the page asks for it and the land around it.
async function withPhoto(page: Page) {
  await page.route("**/farm-data.js", async route => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: await answer.text() + '\nwindow.FARM_DATA.photos=[{id:"dec",name:"dec",overview:{src:"photos/dec.webp",w:2016,h:1880},tiles:[]}];window.FARM_DATA.sharp={};' });
  });
}

test("Layers as wide as the screen keeps Retry in reach and its own controls free of a photo's message", async ({ page }) => {
  await withPhoto(page);
  let fail!: () => void;
  const gate = new Promise<void>(done => { fail = done; });
  await page.route("**/photos/**", route => route.fulfill({ contentType: "image/png", body: PIXEL }));
  await page.route("**/photos/dec.webp", async route => { await gate; await route.abort(); });
  await page.setViewportSize({ width: 268, height: 460 });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "true");
    await page.locator("#zl").tap();
    await expect(page.locator("#msg")).toContainText("Loading the");
    await frames(page);
    for (const control of [page.locator("#layerSection"), page.locator("#tp button.x"), ...await page.locator("#tp .sheetZoom button").all()]) expect(await taps(control), "a control while the photo loads").toBe(true);
  } finally {
    fail();
  }
  await expect(page.locator("#retryPhoto")).toBeVisible();
  for (const [width, height] of [[268, 460], [435, 467], [195, 350]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => run(page, "W===map.clientWidth&&Hh===map.clientHeight&&W===" + width)).toBe(true);
    // Layers opens again with Retry on the map, so Retry has to move into it.
    await page.locator("#tp button.x").tap();
    await expect(page.locator("#tp")).toBeHidden();
    await page.locator("#zl").tap();
    await expect(page.locator("#tp")).toBeVisible();
    await frames(page);
    for (const id of ["#retryPhoto", "#layerSection", "#tp button.x"]) expect(await taps(page.locator(id)), `${id} at ${width} × ${height}`).toBe(true);
  }
});

// The line that names a land photo is the longest in the Key.
for (const [width, height] of [[195, 350], [239, 467], [240, 467], [260, 467], [268, 460], [260, 563]]) {
  test(`the Key with a photo's date in it does not scroll sideways at ${width} × ${height}`, async ({ page }) => {
    await withPhoto(page);
    await open(page, width, height);
    await run(page, "fit(ALLB,10);draw();0");
    await page.locator("#mk").tap();
    await expect(page.locator("#mk")).toHaveAttribute("aria-expanded", "true");
    const key = page.locator("#ml");
    await expect(key.locator(".lg.wd")).toBeVisible();
    expect(await key.evaluate(e => e.scrollWidth - e.clientWidth), "the Key does not scroll sideways").toBeLessThanOrEqual(0);
    expect(await brokenWords(key.locator(".lg span:not(.dot)")), "every word of the Key stays whole").toEqual([]);
  });
}

test("the compass of a turned map lies clear of Full Screen on a narrow, short screen", async ({ page }) => {
  for (const [width, height] of [[240, 467], [268, 460], [299, 460], [311, 460], [320, 480]]) {
    await open(page, width, height);
    await run(page, "turnTo(Math.PI/6);draw();0");
    const compass = page.locator("#zn");
    await expect(compass).toBeVisible();
    const box = (await compass.boundingBox())!;
    for (const id of ["#full", "#mk", "#zm", "#zl", "#ph"]) {
      const other = (await page.locator(id).boundingBox())!;
      expect(box.x < other.x + other.width - .5 && box.x + box.width > other.x + .5 && box.y < other.y + other.height - .5 && box.y + box.height > other.y + .5, `${id} under the compass at ${width} × ${height}`).toBe(false);
    }
    expect(await taps(compass), `the compass at ${width} × ${height}`).toBe(true);
  }
});

test("a tract's number and all its figures are in sight at once on a very narrow phone", async ({ page }) => {
  for (const [width, height] of [[240, 520], [260, 563], [299, 640]]) {
    await open(page, width, height);
    await page.evaluate(() => document.getElementById("t-tracts")!.click());
    for (const date of ["dec", "feb"]) {
      await page.locator('#ph select[data-s="photo"]').selectOption(date);
      const table = page.locator("#p-tracts .byTract");
      await expect(table).toBeVisible();
      await frames(page);
      expect(await table.evaluate(e => { const own = e.closest(".tableScroll")!; return own.scrollWidth - own.clientWidth; }), `${date} at ${width} × ${height}`).toBeLessThanOrEqual(0);
      expect(await brokenWords(table.locator("th")), `the headings of ${date} at ${width} × ${height}`).toEqual([]);
    }
  }
});

test("every figure in the Tracts table has its own words beside it at 200% text", async ({ page }) => {
  for (const [width, height] of [[187, 330], [220, 395], [299, 640]]) {
    await open(page, width, height);
    await page.evaluate(() => document.getElementById("t-tracts")!.click());
    for (const date of ["dec", "feb", "p2021"]) {
      await page.locator('#ph select[data-s="photo"]').selectOption(date);
      const table = page.locator("#p-tracts .byTract");
      await expect(table.locator("tbody tr")).toHaveCount(7);
      await frames(page);
      const found = await table.evaluate(e => {
        const heads = [...e.querySelectorAll("th")].map(h => h.textContent!), wrong: string[] = [];
        for (const row of e.querySelectorAll("tbody tr")) {
          let end = -Infinity;
          [...row.children].forEach((cell, i) => {
            const at = `${row.children[0]!.textContent} ${heads[i]}`, words = getComputedStyle(cell, "::before").content, box = cell.getBoundingClientRect(), value = cell.firstElementChild!.getBoundingClientRect();
            if (words !== JSON.stringify(heads[i])) wrong.push(`${at}: the words are ${words}`);
            if (value.left < box.left - .5 || value.right > box.right + .5 || value.bottom > box.bottom + .5) wrong.push(`${at}: the figure leaves its line`);
            if (i && box.top < end - .5) wrong.push(`${at}: over the line above`);
            if (i) end = box.bottom;
          });
        }
        return wrong;
      });
      expect(found, `${date} at ${width} × ${height}`).toEqual([]);
    }
  }
  // An ordinary phone keeps the table with its headings on top.
  await open(page, 320, 568);
  await page.locator("#t-tracts").tap();
  await expect(page.locator("#p-tracts .byTract thead")).toBeVisible();
  expect(await page.locator("#p-tracts .byTract td").nth(2).evaluate(e => getComputedStyle(e, "::before").content)).toBe("none");
});

// The tracts whose name, or number on a small map, is under a map control or past the edge of the map.
const hiddenTracts = (page: Page) => run<string[]>(page, `(()=>{
  const box=map.getBoundingClientRect(),small=compactTractBadges(),radius=tractBadgeRadius+tractBadgeStroke/2;
  const controls=['ph','phn','mapTools','zoomPair','zn','full','ml','sc','peekFigures'].map($).filter(e=>e.offsetWidth&&getComputedStyle(e).visibility==='visible').map(e=>[e.id,e.getBoundingClientRect()]);
  return D.tracts.flatMap((t,i)=>{
    const x=box.left+mapX(t.x,t.y),y=box.top+mapY(t.x,t.y),[l,r,u,d]=small?[radius,radius,radius,radius]:[26,27,14,6];
    const over=controls.filter(([,q])=>x-l<q.right&&x+r>q.left&&y-u<q.bottom&&y+d>q.top).map(([id])=>id);
    if(x-l<box.left||x+r>box.right||y-u<box.top||y+d>box.bottom)over.push('the edge');
    return over.map(id=>'Tract '+(i+1)+' under '+id)
  })
})()`);

test("every tract's name or number is clear of the map's controls at Home on a small phone", async ({ page }) => {
  for (const [width, height] of [[260, 501], [260, 502], [260, 560], [280, 501], [195, 501], [293, 560], [195, 422], [320, 568], [390, 844]]) {
    const cdp = await open(page, width, height);
    expect.soft(await hiddenTracts(page), `opened at ${width} × ${height}`).toEqual([]);
    await page.locator("#zf").tap();
    await frames(page);
    expect.soft(await hiddenTracts(page), `after Home at ${width} × ${height}`).toEqual([]);
    // Each control is still there to use.
    for (const id of ["#zf", "#zg", "#zm", "#zl", "#full", "#mk"]) expect.soft(await taps(page.locator(id)), `${id} at ${width} × ${height}`).toBe(true);
    // An ordinary phone keeps the names.
    if (width === 390) expect.soft(await run<boolean>(page, "compactTractBadges()"), `numbers at ${width} × ${height}`).toBe(false);
    await cdp.detach();
  }
  // The box of an older date is taller.
  for (const [width, height] of [[195, 501], [220, 501], [240, 520]]) {
    await open(page, width, height);
    await page.locator('#ph select[data-s="photo"]').selectOption("p2021");
    await page.locator("#zf").tap();
    await frames(page);
    expect.soft(await hiddenTracts(page), `2021 at ${width} × ${height}`).toEqual([]);
  }
  // From 320 px on a turned map keeps its names too.
  await open(page, 320, 568);
  await run(page, "turnTo(5*Math.PI/6);fit(ALLB,10);draw();0");
  expect.soft(await run<boolean>(page, "compactTractBadges()"), "numbers on a turned map at 320 × 568").toBe(false);
});

test("zooming in and back out in Layers leaves the whole farm fitted, and a move or a zoom is kept", async ({ page }) => {
  for (const [width, height] of [[320, 568], [390, 844]]) {
    const view = () => run<number[]>(page, "[s,landX(W/2,Hh/2),landY(W/2,Hh/2)]");
    const layers = async (...buttons: string[]) => {
      await page.locator("#zl").tap();
      for (const way of buttons) await page.locator(`#tp [data-zoom="${way}"]`).tap();
      await page.locator("#tp button.x").tap();
      await frames(page);
    };
    await open(page, width, height);
    const start = await view();
    for (const buttons of [["in", "out"], ["out", "in"], ["in", "in", "out", "out"]]) {
      await layers(...buttons);
      expect.soft(await hiddenTracts(page), `${buttons.join(", ")} at ${width} × ${height}`).toEqual([]);
      (await view()).forEach((value, i) => expect.soft(value, `${buttons.join(", ")} at ${width} × ${height}`).toBeCloseTo(start[i], 3));
    }
    // One zoom stays, and so does a move between two zooms.
    await page.locator("#zl").tap();
    await page.locator('#tp [data-zoom="in"]').tap();
    const [zoomed] = await view();
    await page.locator("#tp button.x").tap();
    await frames(page);
    expect.soft((await view())[0], `one zoom at ${width} × ${height}`).toBe(zoomed);
    await page.locator("#zf").tap();
    await run(page, "zoom(1.6);ox+=40;zoom(1/1.6);0");
    expect.soft(await run<boolean>(page, "home===null"), `a move between two zooms at ${width} × ${height}`).toBe(true);
  }
});

// The first line of the title:  whether it is drawn, and whether all of it is on the screen, give or take the pixel of rounding the page allows.
const titleLine = (page: Page) => page.evaluate(() => {
  const title = document.querySelector("#top h1")!, range = document.createRange();
  range.selectNodeContents(title);
  const line = range.getClientRects()[0];
  return { drawn: getComputedStyle(document.getElementById("top")!).opacity === "1", whole: line.top >= 0 && line.bottom <= document.documentElement.clientHeight + 1 };
});

test("the title under the map shows a whole line or waits until the page is scrolled", async ({ page }) => {
  for (const [width, height] of [[195, 350], [195, 376], [195, 422], [220, 395]]) {
    await open(page, width, height);
    expect(await titleLine(page), `at first at ${width} × ${height}`).toEqual({ drawn: false, whole: false });
    await expect(page.getByRole("heading", { level: 1 }), "a screen reader finds the title").toHaveCount(1);
    await page.evaluate(() => scrollTo(0, 90));
    await expect.poll(() => titleLine(page), `scrolled at ${width} × ${height}`).toEqual({ drawn: true, whole: true });
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(async () => (await titleLine(page)).drawn).toBe(false);
    // The keyboard brings the row into view.
    await page.locator("#share").focus();
    await expect.poll(async () => (await titleLine(page)).drawn, `Share has the focus at ${width} × ${height}`).toBe(true);
  }
  for (const [width, height] of [[260, 467], [293, 560], [320, 568], [390, 844]]) {
    await open(page, width, height);
    expect(await titleLine(page), `at first at ${width} × ${height}`).toEqual({ drawn: true, whole: true });
  }
  // The note of an older date makes the map taller.  In the usual font the title still just fits under it, in a wide one it waits.
  await open(page, 320, 501);
  await page.locator('#ph select[data-s="photo"]').selectOption("feb");
  await expect(page.locator("#phn")).toBeVisible();
  await frames(page);
  const line = await titleLine(page);
  expect(line.drawn, "February at 320 × 501").toBe(line.whole);
});
