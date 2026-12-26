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
