import { expect, test, type Locator, type Page } from "@playwright/test";

const MIN = 280, HOME = 330, STEP = 16;
const desktop = (name: string) => name === "desktop";
const half = (page: Page) => page.evaluate(() => Math.floor(innerWidth / 2));
const sideWidth = (page: Page) => page.locator("#side").evaluate(el => el.getBoundingClientRect().width);
const bar = (page: Page) => page.getByRole("separator", { name: "Property Details Width" });

// A width reaches the panel and to its spoken value together.
async function expectWidth(page: Page, width: number) {
  await expect(bar(page)).toHaveAttribute("aria-valuenow", String(width));
  await expect.poll(() => sideWidth(page)).toBe(width);
}

// The control is on screen, touch-sized, and the page hands a tap on its middle back to it.
async function expectReachable(control: Locator, minimum = 44) {
  await control.evaluate(el => el.scrollIntoView({ block: "center", behavior: "instant" }));
  await expect(control).toBeVisible();
  expect(await control.evaluate((element, minimum) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const hit = document.elementFromPoint(left + width / 2, top + height / 2);
    return width >= minimum && height >= minimum && left >= -1 && top >= -1
      && left + width <= innerWidth + 1 && top + height <= innerHeight + 1 && element.contains(hit);
  }, minimum)).toBe(true);
}

// Doubles the text of the page as it stands, the way a phone's largest text setting does.
// Every size is read before any is changed, so nothing is doubled twice.
async function doubleText(page: Page) {
  await page.evaluate(() => {
    const items: [HTMLElement, number, number | null][] = [];
    const read = (el: Element) => {
      const words = Array.from(el.childNodes).some(n => n.nodeType === Node.TEXT_NODE && (n.textContent ?? "").trim());
      if (words) {
        const style = getComputedStyle(el);
        items.push([el as HTMLElement, parseFloat(style.fontSize), style.lineHeight === "normal" ? null : parseFloat(style.lineHeight)]);
      }
      Array.from(el.children).forEach(read);
    };
    read(document.body);
    for (const [el, size, line] of items) {
      el.style.fontSize = `${size * 2}px`;
      if (line !== null) el.style.lineHeight = `${line * 2}px`;
    }
  });
}

test("the reading panel opens at 330 px with a named divider on its right edge", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  const max = await half(page);
  await expectWidth(page, HOME);
  await expect(bar(page)).toHaveAttribute("aria-valuemin", String(MIN));
  await expect(bar(page)).toHaveAttribute("aria-valuemax", String(max));
  await expect(bar(page)).toHaveAttribute("aria-valuetext", `${HOME} pixels`);
  await expect(bar(page)).toHaveAttribute("aria-controls", "side");
  // The line sits on the panel's edge, and the map takes the rest of the window.
  const boxes = await page.evaluate(() => {
    const side = document.querySelector("#side")!.getBoundingClientRect();
    const grip = document.querySelector("#sideGrip")!.getBoundingClientRect();
    const map = document.querySelector("#map")!.getBoundingClientRect();
    return { edge: side.right, line: grip.left + grip.width / 2, map: map.width, window: innerWidth };
  });
  expect(Math.abs(boxes.line - boxes.edge)).toBeLessThan(1.5);
  expect(boxes.map).toBe(boxes.window - HOME);
  await page.locator("#c").focus();
  await page.keyboard.press("Shift+Tab");
  await expect(bar(page)).toBeFocused();
});

test("arrow keys, Home, End and Enter move the divider inside its limits", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  const max = await half(page);
  await bar(page).focus();
  await page.keyboard.press("ArrowRight");
  await expectWidth(page, HOME + STEP);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await expectWidth(page, HOME - STEP);
  await page.keyboard.press("Home");
  await expectWidth(page, MIN);
  await page.keyboard.press("ArrowLeft");
  await expectWidth(page, MIN);
  await page.keyboard.press("End");
  await expectWidth(page, max);
  await page.keyboard.press("ArrowRight");
  await expectWidth(page, max);
  await page.keyboard.press("Enter");
  await expectWidth(page, HOME);
  await expect(bar(page)).toBeFocused();
});

test("the divider drags, a double-click resets it, and the map follows", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  await expectWidth(page, HOME);
  const line = await page.evaluate(() => {
    const grip = document.querySelector("#sideGrip")!.getBoundingClientRect();
    return { x: grip.left + grip.width / 2, y: grip.top + grip.height / 2 };
  });
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x + 120, line.y + 30, { steps: 4 });
  await expectWidth(page, HOME + 120);
  // The pointer can go past either limit; the divider stays inside them.
  await page.mouse.move(10, line.y, { steps: 4 });
  await expectWidth(page, MIN);
  await page.mouse.move(line.x + 900, line.y, { steps: 4 });
  await expectWidth(page, await half(page));
  await page.mouse.up();
  await expectWidth(page, await half(page));
  // The canvas takes the map's new size.
  await expect.poll(() => page.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>("#c")!;
    const ratio = devicePixelRatio || 1;
    return Math.round(canvas.width / ratio);
  })).toBe(await page.evaluate(() => document.querySelector("#map")!.clientWidth));
  await bar(page).dblclick();
  await expectWidth(page, HOME);
});

test("a drag that starts in the wider reading size goes on from there", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  const max = await half(page);
  await page.locator("#wide").click();
  await expectWidth(page, max);
  const line = await page.evaluate(() => {
    const grip = document.querySelector("#sideGrip")!.getBoundingClientRect();
    return { x: grip.left + grip.width / 2, y: grip.top + grip.height / 2 };
  });
  await page.mouse.move(line.x, line.y);
  await page.mouse.down();
  await page.mouse.move(line.x - 40, line.y, { steps: 2 });
  await expectWidth(page, max - 40);
  await expect(page.locator("body")).not.toHaveClass(/wide/);
  await page.mouse.move(line.x - 200, line.y, { steps: 4 });
  await expectWidth(page, max - 200);
  await page.mouse.up();
  await expectWidth(page, max - 200);
});

test("the width is remembered, and one that no longer fits is pulled inside the limits", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  const max = await half(page);
  await bar(page).focus();
  await page.keyboard.press("End");
  await expectWidth(page, max);
  await page.reload();
  await expectWidth(page, max);
  // A smaller window shows what fits; the kept width returns with the room for it.
  await page.setViewportSize({ width: 1000, height: 800 });
  await expectWidth(page, 500);
  await expect(bar(page)).toHaveAttribute("aria-valuemax", "500");
  await page.setViewportSize({ width: 1375, height: 900 });
  await expectWidth(page, max);
  // A saved width past the top of the range is shown at the top, and a key moves from there.
  await page.evaluate(() => localStorage.setItem("farm-side-width", "900"));
  await page.reload();
  await expectWidth(page, max);
  await bar(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expectWidth(page, max - STEP);
  // A saved width below the range is not used.
  await page.evaluate(() => localStorage.setItem("farm-side-width", "90"));
  await page.reload();
  await expectWidth(page, HOME);
});

test("'wider for reading' stays inside the limits, and a move leaves it", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  const max = await half(page);
  await page.locator("#wide").click();
  await expect(page.locator("body")).toHaveClass(/wide/);
  await expectWidth(page, max);
  await bar(page).focus();
  await page.keyboard.press("ArrowLeft");
  await expect(page.locator("body")).not.toHaveClass(/wide/);
  await expectWidth(page, max - STEP);
  await expect(page.locator("#wide")).toHaveAttribute("aria-pressed", "false");
  // The button alone goes back to the width the reader chose.
  await page.locator("#wide").click();
  await expectWidth(page, max);
  await page.locator("#wide").click();
  await expectWidth(page, max - STEP);
});

test("Full Screen hides the divider with the panel", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  await expect(bar(page)).toBeVisible();
  await page.locator("#full").click();
  await expect(bar(page)).toBeHidden();
  await page.locator("#full").click();
  await expect(bar(page)).toBeVisible();
  await expectWidth(page, HOME);
});

test("a phone has no divider and keeps its full-width panel", async ({ page }, info) => {
  test.skip(desktop(info.project.name), "The divider is for wide screens.");
  await page.goto("/");
  await page.evaluate(() => localStorage.setItem("farm-side-width", "900"));
  await page.reload();
  // A hidden separator has no role, so this one is found by its id.
  await expect(page.locator("#sideGrip")).toHaveCSS("display", "none");
  await expect.poll(() => sideWidth(page)).toBe(page.viewportSize()!.width);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(page.viewportSize()!.width);
});

test("Summary keeps two sentences in view and folds the rest under one closed line", async ({ page }) => {
  await page.goto("/");
  const sum = page.getByRole("tabpanel", { name: "Summary" });
  const kept = ["No trees were checked on the ground.", "More dead pine dots than before means better marking, not more deaths."];
  for (const sentence of kept) {
    await expect(sum.getByText(sentence, { exact: false }).first()).toBeVisible();
  }
  const fold = sum.locator("#summary-dots");
  await expect(fold).not.toHaveAttribute("open");
  await expect(sum.getByText("read as green in February 2026", { exact: false })).toBeHidden();
  await expect(sum.getByText("marked again on the new December 2026 photo", { exact: false })).toBeHidden();
  await expect(sum.locator("#b-spots")).toBeVisible();
  await expectReachable(fold.locator("summary"));
  await fold.locator("summary").click();
  await expect(fold).toHaveAttribute("open");
  await expect(sum.getByText("read as green in February 2026", { exact: false })).toBeVisible();
  // The old notes still open on their own line.
  await sum.locator("#summary-counts summary").click();
  await expect(sum.locator("#summary-counts")).toHaveAttribute("open");
  // A reader who opens it finds it open after the photo changes and comes back.
  const photo = page.locator('#ph select[data-s="photo"]');
  await photo.selectOption("p2018a");
  await photo.selectOption("dec");
  await expect(fold).toHaveAttribute("open");
  await fold.locator("summary").click();
  await photo.selectOption("p2018a");
  await photo.selectOption("dec");
  await expect(fold).not.toHaveAttribute("open");
});

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`with text doubled, the Summary fold stays reachable at ${width}x${height}`, async ({ page }, info) => {
    test.skip(desktop(info.project.name), "The phone sizes are checked with touch.");
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const sum = page.getByRole("tabpanel", { name: "Summary" });
    await doubleText(page);
    // The tabs wrap at this text size, so nothing is wider than the screen.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    const summaryWidth = () => page.evaluate(() => document.querySelector("#p-sum")!.scrollWidth);
    expect(await summaryWidth()).toBeLessThanOrEqual(width);
    await expect(sum.getByText("No trees were checked on the ground.", { exact: false }).first()).toBeVisible();
    await expect(sum.getByText("More dead pine dots than before means better marking, not more deaths.", { exact: false })).toBeVisible();
    const fold = sum.locator("#summary-dots");
    await expectReachable(fold.locator("summary"));
    expect(await summaryWidth()).toBeLessThanOrEqual(width);
    await fold.locator("summary").click();
    await expect(fold).toHaveAttribute("open");
    await expect(sum.getByText("read as green in February 2026", { exact: false })).toBeVisible();
    await expectReachable(sum.locator("#b-spots"));
    expect(await summaryWidth()).toBeLessThanOrEqual(width);
  });
}

test("with text doubled, the panel's header stays inside a 330 px panel", async ({ page }, info) => {
  test.skip(!desktop(info.project.name), "A phone has no divider.");
  await page.goto("/");
  await doubleText(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(1375);
  await expectReachable(page.locator("#share"));
  // The wider-reading button is 36 px on a screen without touch.
  await expectReachable(page.locator("#wide"), 36);
  for (const tab of await page.locator("#tabs button").all()) {
    await expectReachable(tab, 36);
  }
  // No tab runs past the panel onto the divider or the map.
  const outside = await page.evaluate(() => {
    const side = document.querySelector("#side")!.getBoundingClientRect();
    return Array.from(document.querySelectorAll<HTMLElement>("#tabs button"))
      .filter(tab => { const box = tab.getBoundingClientRect(); return box.left < side.left - 1 || box.right > side.right + 1; })
      .map(tab => tab.textContent);
  });
  expect(outside).toEqual([]);
  await expectReachable(bar(page), 11);
  await expectWidth(page, HOME);
});
