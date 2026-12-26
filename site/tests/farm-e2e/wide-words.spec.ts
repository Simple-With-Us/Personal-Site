import { expect, test, type Page } from "@playwright/test";

// The page uses each phone's own font, and some are wider than the one on the computer that runs these tests:
// many Android fonts are, and so is an iPhone's with bold text.  Every case sets its own screen size, so one
// touch project covers them all.
test.beforeEach(() => {
  test.skip(test.info().project.name !== "phone-390", "Explicit phone sizes with touch");
});

const LETTERS = "the quick brown fox jumps over the lazy dog", WIDE = 402;
const frames = (page: Page) => page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(done)))));

// Spreads the letters until these words are as wide in bold as in DejaVu Sans, one of the widest fonts a phone
// or a computer falls back to.  Where that font is in use already, nothing changes.
async function widen(page: Page) {
  await page.evaluate(([letters, wide]) => {
    const pen = document.createElement("canvas").getContext("2d")!;
    pen.font = "600 16px system-ui";
    const spread = Math.max(0, (wide as number) - pen.measureText(letters as string).width) / (letters as string).length / 16;
    document.head.insertAdjacentHTML("beforeend", `<style>*{letter-spacing:${spread}em!important}</style>`);
  }, [LETTERS, WIDE] as const);
  await frames(page);
}
async function open(page: Page, width: number, height: number, safe = false) {
  if (safe) {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: { top: 0, left: 31, right: 31, bottom: 10 } });
  }
  await page.setViewportSize({ width, height });
  await page.goto("/");
  await expect(page.locator("#peekFigures .peekFigure")).toHaveCount(2);
  await widen(page);
}

// Every text the given number of times as large, read before any is changed, so nothing grows twice.  A phone's
// own setting enlarges the style's size, so tab names that are smaller at the moment start from their full size.
async function enlarge(page: Page, factor: number, within = "body") {
  await page.evaluate(([factor, within]) => {
    document.getElementById("tabs")!.classList.remove("tight");
    const all = [...document.querySelectorAll<HTMLElement>(`${within},${within} *`)].filter(e => !e.closest("svg"));
    const sizes = all.map(e => [e, parseFloat(getComputedStyle(e).fontSize)] as const);
    for (const [e, size] of sizes) e.style.fontSize = size * (factor as number) + "px";
  }, [factor, within] as const);
  await frames(page);
}
async function openCard(page: Page) {
  await page.evaluate(() => { globalThis.eval("(()=>{const i=K.findIndex((k,i)=>k===0&&!SP[i]);moved=1;home=null;s=9;ox=W/2-X[i]/10*s;oy=Hh*.6-Y[i]/10*s;sel=i;treeCard(i);draw()})()"); });
  await expect(page.locator("#card")).toBeVisible();
  await expect(page.locator("#card .canopyHere").filter({ hasText: "…" })).toHaveCount(0);
  await frames(page);
}
const tabRow = (page: Page) => page.evaluate(() => {
  const tabs = [...document.querySelectorAll<HTMLElement>("#tabs button")], boxes = tabs.map(e => e.getBoundingClientRect()), row = document.getElementById("tabs")!;
  const tight = row.classList.contains("tight"), height = tabs[0]!.offsetHeight;
  row.classList.remove("tight");
  const full = tabs[0]!.offsetHeight;
  row.classList.toggle("tight", tight);
  return {
    lost: full - height,
    rows: new Set(boxes.map(r => Math.round(r.top))).size,
    gap: Math.min(...boxes.slice(1).map((r, i) => r.left - boxes[i]!.right)),
    onScreen: boxes.every(r => r.left >= 0 && r.right <= innerWidth && r.bottom <= innerHeight && Math.min(r.width, r.height) >= 44),
    size: parseFloat(getComputedStyle(tabs[1]!).fontSize),
  };
});

for (const [width, height] of [[320, 568], [330, 640], [344, 640], [360, 640], [375, 667], [390, 844], [412, 915]] as const) {
  test(`five wide tab names share one row of the peek at ${width} × ${height}`, async ({ page }) => {
    await open(page, width, height);
    const row = await tabRow(page);
    expect(row, "one row, with each tab as tall as at full size").toMatchObject({ rows: 1, onScreen: true, lost: 0 });
    expect(row.gap, "a clear gap between two names").toBeGreaterThanOrEqual(4);
    expect(row.size, "the names stay easy to read").toBeGreaterThanOrEqual(13);
  });
}

test("the tab names get smaller only when that keeps them in one row", async ({ page }) => {
  await open(page, 390, 844);
  expect((await tabRow(page)).size, "there is room").toBe(16);
  await open(page, 320, 568);
  await enlarge(page, 1.5);
  // larger text wraps at the size its reader asked for
  expect(await tabRow(page)).toMatchObject({ rows: 2, size: 21.75 });
  await expect(page.locator("#tabs"), "the style of the smaller names is off again").not.toHaveClass(/tight/);
});

test("a header taller than three fifths of the screen leaves only its tabs over the text", async ({ page }) => {
  await open(page, 320, 568);
  const parts = () => page.evaluate(() => {
    const box = (id: string) => document.getElementById(id)!.getBoundingClientRect(), nav = box("panelNav"), tabs = box("tabs");
    return { all: nav.height, stays: nav.bottom, tabsTop: tabs.top, tabsBottom: tabs.bottom };
  });
  const toText = () => page.evaluate(() => scrollTo(0, document.getElementById("map")!.offsetHeight + 900));
  await toText();
  const plain = await parts();
  expect(plain.stays, "a header of an ordinary height stays whole").toBeCloseTo(plain.all, 0);
  await enlarge(page, 2);
  await toText();
  const large = await parts();
  expect(large.all).toBeGreaterThan(568 * .6);
  expect(large.tabsTop, "the tabs stay at the top of the screen").toBeCloseTo(0, 0);
  expect(large.tabsBottom, "the text keeps more than half of the screen").toBeLessThan(568 / 2);
  // a control that is brought into view stops below the tabs
  const spots = page.locator("#b-spots");
  await spots.evaluate(e => e.scrollIntoView({ block: "start", behavior: "instant" }));
  const top = await spots.evaluate(e => e.getBoundingClientRect().top);
  expect(top).toBeGreaterThanOrEqual(large.tabsBottom);
  expect(top).toBeLessThan(large.tabsBottom + 40);
  // the title row, with the way back to the map, waits at the top of the text
  await page.evaluate(() => scrollTo(0, document.getElementById("map")!.offsetHeight));
  await expect(page.locator("#tomap")).toBeInViewport({ ratio: 1 });
  await page.locator("#tomap").tap();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
});

test("the two headline numbers make room for a card's buttons", async ({ page }) => {
  for (const [height, strip] of [[600, false], [664, true]] as const) {
    await open(page, 390, height);
    const figure = page.locator("#peekFigures .peekFigure").first(), card = page.locator("#card");
    await expect(figure).toBeVisible();
    await openCard(page);
    await expect(card).toHaveClass(/\bpinned\b/);
    for (const button of ["[data-copy]", "a[target]"]) await expect(card.locator(button)).toBeInViewport({ ratio: 1 });
    const lines = await card.evaluate(e => (e.clientHeight - e.querySelector<HTMLElement>(".cardTop")!.offsetHeight - e.querySelector<HTMLElement>(".go")!.offsetHeight) / parseFloat(getComputedStyle(e).lineHeight));
    expect(lines, "two lines to read").toBeGreaterThanOrEqual(2);
    expect(await figure.isVisible(), `the numbers at ${height}`).toBe(strip);
    await card.locator(".x").tap();
    await expect(figure).toBeVisible();
  }
});

// the words of the date box that take two lines
const broken = (page: Page) => page.evaluate(() => [...document.querySelectorAll("#ph .dateCaption,#ph .dateValue,#ph .po")].flatMap(e => {
  const text = [...e.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent!.trim())!, range = document.createRange();
  return [...text.textContent!.matchAll(/\S+/g)].filter(word => {
    range.setStart(text, word.index);
    range.setEnd(text, word.index + word[0].length);
    return range.getClientRects().length > 1;
  }).map(word => word[0]);
}));

test("the date box of a phone on its side with 200% text keeps its words whole and clear of a card", async ({ page }) => {
  await open(page, 426, 190, true);
  expect(await broken(page), "no word is cut in two").toEqual([]);
  await openCard(page);
  const [box, card] = await Promise.all(["#ph", "#card"].map(async part => (await page.locator(part).boundingBox())!));
  expect(box.y + box.height, "the card starts below the dates").toBeLessThanOrEqual(card.y);
  // an iPhone can enlarge the text of a page on its side by itself
  await page.locator("#card .x").tap();
  await enlarge(page, 1.4, "#ph");
  expect(await page.locator("#ph .po").evaluate(e => {
    const range = document.createRange(), own = e.getBoundingClientRect();
    range.selectNodeContents(e);
    return [...range.getClientRects()].every(r => r.left >= own.left - .5 && r.right <= own.right + .5);
  }), "Photo Only stays inside its button").toBe(true);
});

test("the dates, the scale and the buttons of a phone on its side stay apart with doubled text", async ({ page }) => {
  await open(page, 568, 320);
  await enlarge(page, 2);
  expect(await broken(page), "no word is cut in two").toEqual([]);
  const [dates, scale] = await Promise.all(["#ph", "#sc"].map(async part => (await page.locator(part).boundingBox())!));
  expect(dates.y + dates.height, "the dates end above the scale").toBeLessThanOrEqual(scale.y);
  const boxes = await page.evaluate(() => ["sc", "ml", "full"].map(id => { const r = document.getElementById(id)!.getBoundingClientRect(); return [r.left, r.right]; }));
  expect(boxes[0]![1], "the scale ends before Key").toBeLessThanOrEqual(boxes[1]![0]!);
  expect(boxes[1]![1], "Key ends before Full Screen").toBeLessThanOrEqual(boxes[2]![0]!);
  await page.locator("#full").tap({ position: { x: 5, y: 24 } });
  await expect(page.locator("body")).toHaveClass(/\bfull\b/);
});

test("the two tables fit a phone 360 px wide", async ({ page }) => {
  await open(page, 360, 640);
  for (const [tab, table] of [["spots", "#clusterTable"], ["tracts", "#p-tracts .byTract"]] as const) {
    await page.locator("#t-" + tab).tap();
    await expect(page.locator(table)).toBeVisible();
    expect(await page.locator(table).evaluate(e => { const own = e.closest(".tableScroll")!; return own.scrollWidth - own.clientWidth; }), tab).toBeLessThanOrEqual(0);
  }
});

// February 2026 has seven columns, December 2026 the longest figures
test("the tract tables of both newest photos fit every phone and the reading panel beside the map", async ({ page }) => {
  for (const [width, height] of [[1375, 900], [412, 915], [390, 844], [360, 640], [320, 568]] as const) {
    await open(page, width, height);
    await page.locator("#t-tracts").click();
    for (const date of ["dec", "feb"]) {
      await page.locator('#ph select[data-s="photo"]').selectOption(date);
      const table = page.locator("#p-tracts .byTract");
      await expect(table.locator("th")).toHaveCount(date === "feb" ? 7 : 5);
      expect(await table.evaluate(e => { const own = e.closest(".tableScroll")!; return own.scrollWidth - own.clientWidth; }), `${date} at ${width}`).toBeLessThanOrEqual(0);
    }
  }
});

test("a tract table's headings of one word stay whole at 200% text on an upright phone", async ({ page }) => {
  for (const [width, height, date] of [[220, 395, "dec"], [220, 395, "feb"], [187, 330, "dec"], [187, 330, "feb"]] as const) {
    await open(page, width, height);
    await page.locator("#t-tracts").click();
    await page.locator('#ph select[data-s="photo"]').selectOption(date);
    const headings = page.locator("#p-tracts .byTract th");
    await expect(headings).toHaveCount(date === "feb" ? 7 : 5);
    expect(await headings.evaluateAll(all => all.filter(e => {
      const words = document.createRange();
      words.selectNodeContents(e);
      return !/\s/.test(e.textContent!.trim()) && words.getClientRects().length > 1;
    }).map(e => e.textContent)), `${date} at ${width}`).toEqual([]);
  }
});

test("the figures and headings of a tract table's columns stand clear of each other", async ({ page }) => {
  for (const [width, height] of [[1375, 900], [390, 844], [360, 640], [320, 568]] as const) {
    await open(page, width, height);
    await page.locator("#t-tracts").click();
    for (const date of ["dec", "feb"]) {
      await page.locator('#ph select[data-s="photo"]').selectOption(date);
      await expect(page.locator("#p-tracts .byTract th")).toHaveCount(date === "feb" ? 7 : 5);
      const close = await page.locator("#p-tracts .byTract tr").evaluateAll(rows => rows.flatMap(row => {
        const words = [...row.children].map(cell => { const range = document.createRange(); range.selectNodeContents(cell); return range.getBoundingClientRect(); });
        return words.slice(1).map((r, i) => ({ gap: Math.round((r.left - words[i]!.right) * 10) / 10, of: `${row.children[i]!.textContent} | ${row.children[i + 1]!.textContent}` }));
      }).filter(({ gap }) => gap < 3.5));
      expect(close, `${date} at ${width}`).toEqual([]);
    }
  }
});

test("no layer's name is split inside a word in a narrow Layers drawer in a wider font", async ({ page }) => {
  for (const [width, height] of [[239, 467], [268, 460], [440, 467], [481, 350], [500, 350], [540, 350], [580, 350]]) {
    await open(page, width, height);
    await page.locator("#zl").tap();
    const more = page.locator("#tp button[data-mo]");
    if (await more.getAttribute("aria-expanded") === "false") await more.tap();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    const split = await page.locator("#tp .or .nm").evaluateAll(names => names.flatMap(name => {
      const walker = document.createTreeWalker(name, NodeFilter.SHOW_TEXT), hurt: string[] = [];
      // The values in small are not part of a name:  a range of years there may turn after its dash.
      for (let node = walker.nextNode(); node; node = walker.nextNode()) if (!node.parentElement!.closest("small")) for (const word of (node.textContent || "").matchAll(/\S+/g)) {
        const range = document.createRange();
        range.setStart(node, word.index); range.setEnd(node, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map(r => Math.round(r.top))).size > 1) hurt.push(word[0]);
      }
      return hurt;
    }));
    expect(split, `at ${width} × ${height}`).toEqual([]);
  }
});
