import { expect, test, type Page } from "@playwright/test";

// The one closed line under a chosen tract's card in the Tracts tab, for the
// newest photo: "Where These Figures Come From".  Open, it says only what the
// card and Summary do not say for that tract, in about sixty words, and points
// to Summary for the rest.  Every figure is read from the page's own data, so
// the specs hold when a count is corrected.  The line looks like the rest of
// the page: the arrow of the Summary topics, and a page button.
//
// A name from the page's script: that script is a classic script, so its
// top-level names are in the page's global scope but not on window.

async function chooseTract(page: Page, index: number) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Tracts" }).click();
  await page.locator(`#p-tracts tr.s[data-i="${index}"]`).click();
  await expect(page.locator("#ts")).toHaveCount(1);
}
const line = (page: Page) => page.locator("#ts");
async function openLine(page: Page) {
  await line(page).locator("summary").click();
  await expect(line(page)).toHaveAttribute("open", "");
}
// The words shown inside the line, without its heading.
const wordsInside = (page: Page) =>
  line(page).evaluate((element) =>
    (element.textContent || "").replace(element.querySelector("summary")!.textContent || "", "").trim().split(/\s+/).length,
  );
// What the page says for a tract: its squares, and its last canopy reading with its coverage.
function said(page: Page, index: number) {
  return page.evaluate((i) => {
    const g = (name: string) => (0, eval)(name);
    const squares = g("D").txt.trust.join(" ").match(new RegExp(`Tract ${i + 1}: (\\d+) squares`));
    const height = g("HDS").find((h: { t: Record<string, unknown> }) => h.t[String(i + 1)]);
    const figures = height ? (height.t[String(i + 1)] as number[]) : null;
    return {
      squares: squares ? +squares[1] : 0,
      when: height ? (height.w as string) : "",
      cover: figures ? Math.round(figures[1] * 100) : 0,
      newest: g("YEARS").dec.name as string,
    };
  }, index);
}

// The arrow the browser draws after a line's heading or a topic's heading.
// It is read only while its tab shows, because a hidden box has no transform.
const arrow = (page: Page, selector: string, open: boolean) =>
  page.locator(selector).evaluate((box, isOpen) => {
    if ((box as HTMLDetailsElement).open !== isOpen) (box as HTMLDetailsElement).open = isOpen;
    const heading = box.querySelector("summary")!;
    const after = getComputedStyle(heading, "::after");
    const frame = heading.getBoundingClientRect();
    const range = document.createRange();
    range.selectNodeContents(heading);
    const text = range.getBoundingClientRect();
    const style = getComputedStyle(heading);
    return {
      shape: [
        after.width, after.height,
        after.borderTopWidth, after.borderRightWidth, after.borderBottomWidth, after.borderLeftWidth,
        after.borderTopStyle, after.borderRightStyle, after.borderBottomStyle, after.borderLeftStyle,
        after.borderTopColor, after.borderRightColor, after.borderBottomColor, after.borderLeftColor,
        after.marginTop, after.marginRight, after.marginBottom,
      ].join(" "),
      turn: after.transform,
      before: getComputedStyle(heading, "::before").content,
      // the heading's words stop short of the arrow's place at the right end
      room: frame.right - parseFloat(style.paddingRight) - parseFloat(style.borderRightWidth) - text.right,
    };
  }, open);

// The outline of a button: what makes it a page button rather than plain words.
const outline = (page: Page, selector: string) =>
  page.locator(selector).evaluate((element) => {
    const style = getComputedStyle(element);
    return [style.borderTopWidth, style.borderTopStyle, style.borderTopColor, style.borderTopLeftRadius, style.backgroundColor].join(" ");
  });

test("a chosen tract has one closed line under its card; open, it says in about sixty words where the estimate and the canopy reading come from", async ({
  page,
}) => {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  await chooseTract(page, 2);
  const want = await said(page, 2);
  await expect(line(page)).not.toHaveAttribute("open", "");
  // the date is on the card above, not again on the line
  await expect(line(page).locator("summary")).toHaveText("Where These Figures Come From");
  await expect(page.locator("#td .kpi > .mut").first()).toHaveText(want.newest);
  // the card comes first, the line after it
  expect(
    await line(page).evaluate((element) => element.compareDocumentPosition(document.querySelector("#td .kpi")!) & Node.DOCUMENT_POSITION_PRECEDING),
  ).toBeTruthy();
  await openLine(page);
  const text = line(page);
  await expect(text).toContainText(`comes from ${want.squares} squares read without seeing the dots.`);
  await expect(text).toContainText(`for this tract is from ${want.when}, over ${want.cover}% of the tract.`);
  await expect(text).toContainText("Nothing was checked on the ground, and heights are in ranges, not single feet.");
  expect(await wordsInside(page)).toBeLessThanOrEqual(75);
  await expect(text.locator("button")).toHaveCount(1);
  expect(faults).toEqual([]);
});

test("the line and the download line carry the arrow of the Summary topics, at their right end", async ({ page }) => {
  await chooseTract(page, 2);
  await page.getByRole("tab", { name: "Summary" }).click();
  const topic = { closed: await arrow(page, "#summary-trust", false), open: await arrow(page, "#summary-trust", true) };
  expect(topic.closed.turn, "the Summary tab shows while its arrow is read").not.toBe("none");
  expect(topic.open.turn, "the arrow turns once the topic is open").not.toBe(topic.closed.turn);
  await page.getByRole("tab", { name: "Tracts" }).click();
  for (const id of ["#dl", "#ts"]) {
    for (const open of [false, true] as const) {
      const got = await arrow(page, id, open);
      const state = `${id} ${open ? "open" : "closed"}`;
      expect(got.shape, state).toBe(topic[open ? "open" : "closed"].shape);
      expect(got.turn, state).toBe(topic[open ? "open" : "closed"].turn);
      expect(got.before, `${state}: nothing is drawn before the heading`).toBe("none");
      expect(got.room, `${state}: room for the arrow after the words`).toBeGreaterThanOrEqual(16.5);
    }
  }
});

test("the link is a page button named after the Summary topic it opens", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  const button = line(page).locator("button");
  await expect(button).toHaveText("How Reliable Are the Counts?");
  expect((await page.locator("#summary-trust > summary").innerText()).trim()).toBe("How Reliable Are the Counts?");
  expect(await outline(page, "#ts-summary")).toBe(await outline(page, "#tractList"));

  await button.click();
  await expect(page.getByRole("tab", { name: "Summary" })).toHaveAttribute("aria-selected", "true");
  await expect(page.locator("#summary-trust")).toHaveAttribute("open", "");
  await expect(page.locator("#summary-trust > summary")).toBeFocused();
});

for (let index = 0; index < 6; index += 1) {
  test(`Tract ${index + 1} has its line, in about sixty words and with nothing past the pane`, async ({ page }) => {
    const faults: string[] = [];
    page.on("pageerror", (error) => faults.push(error.message));
    await chooseTract(page, index);
    const want = await said(page, index);
    await openLine(page);
    const text = line(page);
    if (want.squares) await expect(text).toContainText(`${want.squares} squares`);
    else await expect(text).toContainText("no square count");
    if (want.when) await expect(text).toContainText(`${want.when}, over ${want.cover}%`);
    else await expect(text).toContainText("No canopy reading gives figures");
    expect(await wordsInside(page)).toBeLessThanOrEqual(75);
    expect(
      await text.evaluate((element) => {
        const edge = element.getBoundingClientRect().right;
        return [...element.querySelectorAll("*")].filter(
          (child) => child.getBoundingClientRect().width > 0 && child.getBoundingClientRect().right > edge + 1,
        ).length;
      }),
    ).toBe(0);
    expect(faults).toEqual([]);
  });
}

test("the line stays as the reader left it when another tract is chosen", async ({ page }) => {
  await chooseTract(page, 2);
  await openLine(page);
  await page.locator('#p-tracts tr.s[data-i="3"]').click();
  await expect(line(page).locator("summary")).toContainText("Where These Figures Come From");
  await expect(line(page)).toHaveAttribute("open", "");
  await line(page).locator("summary").click();
  await page.locator('#p-tracts tr.s[data-i="2"]').click();
  await expect(line(page).locator("summary")).toContainText("Where These Figures Come From");
  await expect(line(page)).not.toHaveAttribute("open", "");
});

test("the line needs no sideways scroll on the narrowest phone", async ({ page }, info) => {
  test.skip(info.project.name !== "phone-320", "Checked at the narrowest width the page supports.");
  await chooseTract(page, 2);
  await openLine(page);
  const pane = page.locator("#p-tracts");
  expect(await pane.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  expect(await line(page).evaluate((element) => element.getBoundingClientRect().width)).toBeGreaterThanOrEqual(280);
});

test("another date keeps the tract's card as it was, with no line", async ({ page }) => {
  await page.goto("/#canopy=winter-2017");
  await page.getByRole("tab", { name: "Tracts" }).click();
  await page.locator('#p-tracts tr.s[data-i="2"]').click();
  await expect(line(page)).toHaveCount(0);
  await expect(page.locator("#td .kpi")).toBeVisible();
});
