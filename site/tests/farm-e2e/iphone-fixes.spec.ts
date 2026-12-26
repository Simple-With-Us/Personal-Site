import { expect, test, type Page } from "@playwright/test";

// Three things seen on an iPhone:  position buttons hidden below the edge of a
// card, a farm cut off by turning the phone, and square shadows on the sliders.
//
// Every case sets its own screen size, so one touch project covers them all.
test.beforeEach(() => {
  test.skip(test.info().project.name !== "phone-390", "Explicit phone sizes with touch");
});

const run = <T>(page: Page, code: string) => page.evaluate(c => globalThis.eval(c), code) as Promise<T>;

async function open(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await page.waitForFunction(() => globalThis.eval("typeof draw==='function'&&W===map.clientWidth&&Hh===map.clientHeight"));
}

// The map takes its new size and its new view in one step, so the size says when both are in place.
async function resize(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await expect.poll(() => run(page, "innerWidth===" + width + "&&innerHeight===" + height + "&&W===map.clientWidth&&Hh===map.clientHeight")).toBe(true);
}

// Every font size the page states, times a factor, as larger text does.
const enlarge = (page: Page, factor: number) => page.evaluate(x => {
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules) as (CSSStyleRule & { cssRules?: CSSRuleList })[]) {
      if (rule.cssRules?.length) walk(rule.cssRules);
      const size = rule.style?.fontSize;
      if (size && /px|clamp|calc/.test(size)) rule.style.setProperty("font-size", `calc(${x}*(${size}))`, rule.style.getPropertyPriority("font-size"));
    }
  };
  for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
}, factor);

const TREES: Record<string, string> = {
  "likely dead pine": "K.findIndex((k,i)=>k===0&&!SP[i])",
  "possible dead pine": "K.findIndex((k,i)=>k===5&&!SP[i]&&T[i]<6)",
  "live pine": "K.indexOf(1)",
};

async function openCard(page: Page, kind: string) {
  if (kind === "cluster") await run(page, "goSpot(D.spots[0].n)");
  else await run(page, `(()=>{const i=${TREES[kind]};moved=1;home=null;s=9;ox=W/2-X[i]/10*s;oy=Hh*.6-Y[i]/10*s;sel=i;treeCard(i);draw()})()`);
  await expect(page.locator("#card")).toBeVisible();
  await expect(page.locator("#card .canopyHere").filter({ hasText: "…" })).toHaveCount(0);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
}

const look = (page: Page) => page.evaluate(() => {
  const at = (id: string) => document.getElementById(id)!, card = at("card"), box = card.getBoundingClientRect();
  // a finger lands somewhere on the button, so its corners count as well as its middle
  const taps = (e: Element | null) => {
    if (!e) return false;
    const r = e.getBoundingClientRect();
    return [[.5, .5], [.1, .15], [.9, .15], [.1, .85], [.9, .85]].every(([x, y]) => e.contains(document.elementFromPoint(r.left + x * r.width, r.top + y * r.height)));
  };
  const top = card.querySelector(".cardTop")!.getBoundingClientRect(), row = card.querySelector(".go")!;
  const [px, py] = globalThis.eval("[sx(cardPoint[0]),sy(cardPoint[1])]"), map = at("map").getBoundingClientRect();
  const pinned = getComputedStyle(row).position === "sticky", line = parseFloat(getComputedStyle(card).lineHeight);
  return {
    copy: taps(card.querySelector("[data-copy]")), maps: taps(card.querySelector("a[target]")),
    more: taps(card.querySelector(".more")), close: taps(card.querySelector(".x")),
    // the row they sit in is solid from edge to edge, so no text shows beside or between them
    solid: Array.from({ length: 21 }, (_, i) => box.left + 3 + i * (box.width - 6) / 20).every(x => document.elementFromPoint(x, top.top + top.height * .8)?.closest(".cardTop")),
    covered: Array.from(document.querySelectorAll("#ph,#zc button,#full,#sc,#ml")).filter(e => {
      const r = e.getBoundingClientRect();
      return r.width && r.left < box.right - .5 && r.right > box.left + .5 && r.top < box.bottom - .5 && r.bottom > box.top + .5;
    }).map(e => e.id),
    tree: document.elementFromPoint(map.left + px, map.top + py) === at("c"),
    left: Math.round(card.scrollHeight - card.clientHeight - card.scrollTop),
    arrow: getComputedStyle(card, "::after").content !== "none",
    pinned, lines: (card.clientHeight - top.height - (pinned ? row.getBoundingClientRect().height : 0)) / line,
  };
});

for (const [width, height] of [[390, 844], [440, 763], [390, 664], [320, 568], [844, 390]]) {
  test(`every card keeps its buttons in reach at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    for (const kind of [...Object.keys(TREES), "cluster"]) {
      await openCard(page, kind);
      const now = await look(page);
      expect(now, kind).toMatchObject({ copy: true, maps: true, more: true, close: true, solid: true, covered: [], tree: true });
      expect(now.arrow, kind + ":  the arrow shows only while there is more to read").toBe(now.left > 1);
      if (now.left > 1) expect(now.lines, kind).toBeGreaterThanOrEqual(2);
      await page.locator("#card .x").tap();
      await expect(page.locator("#card")).toBeHidden();
    }
  });
}

test("More Details keeps its own full-width buttons, one close under the other", async ({ page }) => {
  await open(page, 390, 844);
  await openCard(page, "likely dead pine");
  await page.locator("#card .more").tap();
  const [body, copy, maps] = await Promise.all(["#detailBody", "#detailBody [data-copy]", "#detailBody a[target]"]
    .map(async part => (await page.locator(part).boundingBox())!));
  expect(copy.width).toBeCloseTo(body.width - 36, 0);
  expect(maps.width).toBeCloseTo(copy.width, 0);
  expect(maps.y - copy.y - copy.height).toBeCloseTo(8, 0);
});

test("the three counts of a cluster can be read on the shortest phone", async ({ page }) => {
  await open(page, 320, 568);
  await openCard(page, "cluster");
  const seen = await page.locator("#card .fg > span").evaluateAll(all => all.slice(0, 3).map(e => {
    const r = e.getBoundingClientRect();
    return [e.textContent!.split(":")[0], [.25, .5, .75].every(y => e.contains(document.elementFromPoint(r.left + 20, r.top + y * r.height)))];
  }));
  expect(seen).toEqual([["likely dead pines", true], ["possible dead pines inside", true], ["live pine dots nearby", true]]);
});

test("More and Close stay clear of the text while a card scrolls, and the arrow leaves at the end", async ({ page }) => {
  // The map keeps more of an upright phone than it did, so a card on 390 × 664 shows nearly all its text.  This height leaves enough to scroll.
  await open(page, 390, 580);
  await openCard(page, "likely dead pine");
  const card = page.locator("#card"), end = await card.evaluate(e => e.scrollHeight - e.clientHeight);
  expect(end).toBeGreaterThan(60);
  for (const to of [15, 40, end - 20, end, 0]) {
    await card.evaluate((e, y) => { e.scrollTop = y; }, to);
    await expect.poll(async () => (await look(page)).arrow, "scrolled to " + to).toBe(to < end);
    expect(await look(page), "scrolled to " + to).toMatchObject({ copy: true, maps: true, more: true, close: true, solid: true });
  }
  // the last line of text clears the buttons
  await card.evaluate(e => { e.scrollTop = e.scrollHeight; });
  expect(await card.evaluate(e => {
    const last = e.querySelector(".at")!.getBoundingClientRect();
    return e.querySelector(".at")!.contains(document.elementFromPoint(last.left + 20, last.bottom - 2));
  })).toBe(true);
});

for (const [width, height, factor] of [[390, 844, 1.5], [390, 844, 2], [430, 932, 2], [320, 568, 1.5], [320, 568, 2], [844, 390, 1.5], [844, 390, 2]]) {
  test(`larger text leaves a card readable at ${width} × ${height} and ${factor * 100}%`, async ({ page }) => {
    await open(page, width, height);
    await enlarge(page, factor);
    for (const kind of ["likely dead pine", "live pine"]) {
      await openCard(page, kind);
      const now = await look(page);
      expect(now, kind).toMatchObject({ more: true, close: true, solid: true, covered: [], tree: true });
      expect(now.arrow, kind).toBe(now.left > 1);
      // The buttons stay in view only while that leaves two lines.  Otherwise the arrow leads down to them.
      if (now.left > 1) expect(now.lines, kind).toBeGreaterThanOrEqual(now.pinned ? 2 : 1.4);
      if (now.pinned) expect(now, kind).toMatchObject({ copy: true, maps: true });
      else expect(now.arrow, kind).toBe(true);
      for (const [button, name] of [["[data-copy]", "copy"], ["a[target]", "maps"]]) {
        await page.locator("#card " + button).evaluate(e => e.scrollIntoView({ block: "nearest" }));
        expect(await look(page), kind + ", scrolled to " + name).toMatchObject({ [name]: true, more: true, close: true, solid: true });
      }
      await page.locator("#card").evaluate(e => { e.scrollTop = e.scrollHeight; });
      await expect.poll(async () => (await look(page)).arrow, kind).toBe(false);
    }
  });
}

for (const [width, height] of [[440, 790], [390, 790], [320, 568]]) for (const factor of [1, 1.5]) {
  test(`a card whose canopy height arrives late keeps every button in reach at ${width} × ${height} and ${factor * 100}%`, async ({ page }) => {
    for (const kind of Object.keys(TREES)) {
      let release!: () => void;
      const gate = new Promise<void>(done => { release = done; });
      await page.route("**/tree-heights.json*", async route => { await gate; await route.continue(); });
      await open(page, width, height);
      if (factor > 1) await enlarge(page, factor);
      await run(page, `(()=>{const i=${TREES[kind]};moved=1;home=null;s=9;ox=W/2-X[i]/10*s;oy=Hh*.6-Y[i]/10*s;sel=i;treeCard(i);draw()})()`);
      await expect(page.locator("#card .canopyHere")).toContainText("…");
      release();
      await expect(page.locator("#card .canopyHere")).toHaveText(/ ft$|no height reading$/);
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      const now = await look(page);
      expect(now, kind).toMatchObject({ more: true, close: true, covered: [], tree: true });
      expect(now.arrow, kind).toBe(now.left > 1);
      // Only the smallest screen with larger text has no room for the buttons, and there they are a scroll away.
      if (factor === 1 || width > 320) expect(now, kind).toMatchObject({ copy: true, maps: true });
      for (const [button, name] of [["[data-copy]", "copy"], ["a[target]", "maps"]]) {
        await page.locator("#card " + button).evaluate(e => e.scrollIntoView({ block: "nearest" }));
        expect(await look(page), kind + ", scrolled to " + name).toMatchObject({ [name]: true, tree: true });
      }
      await page.unroute("**/tree-heights.json*");
    }
  });
}

test("a canopy height that arrives late never hides the tree, and never moves a map the person has moved", async ({ page }) => {
  for (const moved of [false, true]) {
    let release!: () => void;
    const gate = new Promise<void>(done => { release = done; });
    await page.route("**/tree-heights.json*", async route => { await gate; await route.continue(); });
    await open(page, 430, 932);
    // At 200% some fonts bring the card to its full height, and then it scrolls instead of growing.
    await enlarge(page, 1.5);
    await run(page, "(()=>{const i=K.indexOf(1);moved=1;home=null;s=9;ox=W/2-X[i]/10*s;oy=Hh*.6-Y[i]/10*s;sel=i;treeCard(i);draw()})()");
    await expect(page.locator("#card .canopyHere")).toContainText("…");
    // Only just wide enough for "…", so the height takes another line in every font.
    await page.locator("#card .canopyHere").evaluate((e: HTMLElement) => {
      e.style.display = "inline-block";
      e.style.whiteSpace = "nowrap";
      e.style.maxWidth = Math.ceil(e.getBoundingClientRect().width) + 1 + "px";
      e.style.whiteSpace = "normal";
    });
    await expect.poll(async () => (await look(page)).tree).toBe(true);
    const height = () => page.locator("#card").evaluate(e => e.offsetHeight), before = await height();
    if (moved) await run(page, "(()=>{ox-=40;oy+=6;draw()})()");
    const own = await view(page);
    release();
    await expect.poll(height).toBeGreaterThan(before);
    if (moved) {
      await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
      expectSame(await view(page), own);
    } else await expect.poll(async () => (await look(page)).tree).toBe(true);
    await page.unroute("**/tree-heights.json*");
  }
});

// Safari lays the page out at half its width for 200% text:  440 and 390 become 220 and 195.
for (const [width, height] of [[220, 395], [195, 330]]) {
  test(`every button of a card is on the screen with Safari's 200% text, ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    for (const kind of [...Object.keys(TREES), "cluster"]) {
      await openCard(page, kind);
      const out = await page.locator("#card").evaluate(card => {
        const map = document.getElementById("map")!.getBoundingClientRect();
        return [card, ...Array.from(card.querySelectorAll(".x,.more,.go .btn,h3"))].filter(e => {
          const r = e.getBoundingClientRect();
          return r.width && (r.left < map.left - .5 || r.right > map.right + .5);
        }).map(e => e.className || e.tagName);
      });
      expect(out, kind).toEqual([]);
    }
  });
}

test("a long press on the map can select the card's words but no label over the map", async ({ page }) => {
  await open(page, 390, 844);
  await openCard(page, "live pine");
  const select = (css: string) => page.locator(css).first().evaluate(e => getComputedStyle(e).userSelect);
  for (const css of ["#c", "#ph label", "#sc", "#ml"]) expect(await select(css), css).toBe("none");
  for (const css of ["#card h3", "#card p"]) expect(await select(css), css).toBe("text");
});

test("text made larger while a card is open brings up the arrow", async ({ page }) => {
  await open(page, 390, 844);
  await openCard(page, "live pine");
  expect(await look(page)).toMatchObject({ arrow: false, pinned: true });
  await enlarge(page, 2);
  await expect.poll(async () => (await look(page)).arrow).toBe(true);
  expect(await look(page)).toMatchObject({ more: true, close: true, solid: true });
});

// ---- turning the phone
type View = { ox: number; oy: number; s: number; w: number; h: number; whole: boolean };
const view = (page: Page) => run<View>(page,
  "({ox,oy,s,w:W,h:Hh,whole:sx(ALLB[0])>=0&&sy(ALLB[1])>=0&&sx(ALLB[2])<=W&&sy(ALLB[3])<=Hh})");

async function drag(page: Page, dx: number, dy: number) {
  const box = (await page.locator("#c").boundingBox())!, x = box.x + box.width * .5, y = box.y + box.height * .7;
  await page.mouse.move(x, y);
  await page.mouse.down();
  await page.mouse.move(x + dx, y + dy, { steps: 3 });
  await page.mouse.up();
  await expect.poll(() => run(page, "home===null&&moved")).toBe(1);
}

function expectSame(now: View, was: View) {
  for (const key of ["ox", "oy", "s"] as const) expect(now[key], key).toBeCloseTo(was[key], 6);
}

// the ground in the middle, and how large it is drawn
function expectSameGround(now: View, was: View) {
  expect(now.s).toBe(was.s);
  expect((now.w / 2 - now.ox) / now.s).toBeCloseTo((was.w / 2 - was.ox) / was.s, 6);
  expect((now.h / 2 - now.oy) / now.s).toBeCloseTo((was.h / 2 - was.oy) / was.s, 6);
}

for (const [width, height] of [[390, 844], [320, 568], [440, 956], [844, 390]]) {
  test(`a farm that was all in view stays in view after a turn from ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    await drag(page, 6, 4);
    const own = await view(page);
    expect(own.whole).toBe(true);
    await resize(page, height, width);
    const turned = await view(page);
    expect(turned.whole).toBe(true);
    // Safari's bars move the edge by a few pixels, which must not draw the farm at another size.
    await resize(page, height, width + 6);
    expectSameGround(await view(page), turned);
    await resize(page, height, width);
    // Turning back returns the view exactly as it was left.
    await resize(page, width, height);
    expectSame(await view(page), own);
  });
}

test("a closer view keeps its own middle and size through a turn", async ({ page }) => {
  await open(page, 390, 844);
  await drag(page, 6, 4);
  await run(page, "zoom(4,W/2+30,Hh/2-20)");
  const own = await view(page);
  expect(own.whole).toBe(false);
  await resize(page, 844, 390);
  expectSameGround(await view(page), own);
  await resize(page, 390, 844);
  expectSame(await view(page), own);
});

test("a small farm that still fits after a turn is left at its own size", async ({ page }) => {
  await open(page, 320, 568);
  await drag(page, 6, 4);
  await run(page, "zoom(.7,W/2,Hh/2)");
  const own = await view(page);
  await resize(page, 568, 320);
  const turned = await view(page);
  expect(turned.whole).toBe(true);
  expectSameGround(turned, own);
});

test("a turn that arrives in steps ends with the whole farm in view", async ({ page }) => {
  for (const between of [[390, 390], [844, 844]]) {
    await open(page, 390, 844);
    await drag(page, 6, 4);
    const own = await view(page);
    await resize(page, between[0], between[1]);
    await resize(page, 844, 390);
    expect((await view(page)).whole, "by way of " + between.join(" × ")).toBe(true);
    await resize(page, 390, 844);
    expectSame(await view(page), own);
  }
});

test("a view chosen after a turn keeps its size when only the height changes", async ({ page }) => {
  await open(page, 390, 844);
  await drag(page, 6, 4);
  await resize(page, 844, 390);
  expect((await view(page)).whole).toBe(true);
  await run(page, "zoom(1.02,W/2,Hh/2)");
  const own = await view(page);
  for (const height of [384, 340, 300]) {
    await resize(page, 844, height);
    expectSameGround(await view(page), own);
  }
  await resize(page, 844, 390);
  expectSame(await view(page), own);
});

test("bars and a keyboard change the height without drawing the farm again", async ({ page }) => {
  await open(page, 390, 844);
  await drag(page, 6, 4);
  const own = await view(page);
  // a few pixels of a browser bar, then a keyboard that leaves less height than width
  for (const height of [838, 790, 380]) {
    await resize(page, 390, height);
    expectSameGround(await view(page), own);
  }
  await resize(page, 390, 844);
  expectSame(await view(page), own);
});

test("Full Screen keeps the view, and a turn inside it keeps the farm whole", async ({ page }) => {
  await open(page, 390, 844);
  await drag(page, 6, 4);
  const own = await view(page), full = page.locator("#full");
  await full.click();
  expectSameGround(await view(page), own);
  await full.click();
  expectSame(await view(page), own);
  await full.click();
  await resize(page, 844, 390);
  expect((await view(page)).whole).toBe(true);
  await full.click();
  await expect.poll(async () => (await view(page)).whole).toBe(true);
});

test("a turn with Layers open leaves the farm whole once it closes", async ({ page }) => {
  await open(page, 390, 844);
  await drag(page, 6, 4);
  await page.locator("#zl").click();
  await expect(page.locator("#tp")).toBeVisible();
  await resize(page, 844, 390);
  await page.locator("#tp button.x").click();
  await expect(page.locator("#tp")).toBeHidden();
  expect((await view(page)).whole).toBe(true);
});

for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
  test(`the chosen tree stays clear of its card through a turn from ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    for (const near of [true, false]) {
      if (near) await openCard(page, "likely dead pine");
      else await run(page, "(()=>{fit(ALLB,20);home=null;const i=K.findIndex((k,i)=>k===0&&!SP[i]&&Y[i]>9000);sel=i;treeCard(i);draw()})()");
      const turns = [[height, width], [width, height], [height, width], [width, height]];
      for (const [w, h] of turns) {
        await resize(page, w, h);
        await expect.poll(async () => (await look(page)).tree, (near ? "close" : "whole farm") + " at " + w + " × " + h).toBe(true);
      }
    }
  });
}

// ---- the sliders
test("WebKit's own shadow for iPhone sliders does not reach the handles", async ({ page }) => {
  await open(page, 390, 844);
  await page.getByRole("tab", { name: "Layers" }).tap();
  const slider = page.locator("#p-lay .ts").first();
  await slider.scrollIntoViewIfNeeded();
  const plain = await slider.screenshot();
  // There is no Safari here.  This is the rule from WebKit's html.css, put under the page's own styles as Safari has it.
  await page.evaluate(() => {
    const style = document.createElement("style");
    style.textContent = 'input[type="range"]::-webkit-slider-thumb{background-color:white;border:initial;' +
      "box-shadow:0px 6px 13px rgba(0,0,0,.2),0px .5px 4px rgba(0,0,0,.2)}";
    document.head.prepend(style);
  });
  expect((await slider.screenshot()).equals(plain)).toBe(true);
  // A finger can still take hold 20 px from the middle of the handle, well outside the circle that is drawn.
  const input = slider.locator("input"), box = (await input.boundingBox())!, before = await input.inputValue();
  const share = await input.evaluate((e: HTMLInputElement) => (e.valueAsNumber - +e.min) / (+e.max - +e.min));
  const x = box.x + 22 + share * (box.width - 44), y = box.y + box.height / 2;
  await page.mouse.move(x + 20, y);
  await page.mouse.down();
  expect(await input.inputValue(), "taking hold does not move it").toBe(before);
  await page.mouse.move(x + 80, y, { steps: 4 });
  await page.mouse.up();
  expect(await input.inputValue()).not.toBe(before);
});
