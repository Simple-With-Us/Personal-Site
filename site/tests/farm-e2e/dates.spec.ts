import { expect, test, type Locator } from "@playwright/test";

async function checkDateFaces(bar: Locator) {
  const problems = await bar.evaluate(el => {
    const errors: string[] = [];
    const sync = globalThis.eval("syncDateFace") as (field:HTMLSelectElement) => void;
    for (const field of el.querySelectorAll("select")) {
      const current = field.value;
      const b = field.getBoundingClientRect();
      if(b.width<44 || b.height<44 || document.elementFromPoint(b.left+b.width/2,b.top+b.height/2)!==field)
        errors.push(field.getAttribute("aria-label")!);
      for (const option of field.options) {
        field.value=option.value;
        sync(field);
        const face = field.parentElement!.querySelector<HTMLElement>(".dateFace")!;
        if(!face.textContent || face.offsetHeight>field.offsetHeight ||
          Array.from(face.children).some(label => label.scrollWidth>label.clientWidth+1))
          errors.push(option.text);
      }
      field.value=current;
      sync(field);
    }
    return errors;
  });
  expect(problems).toEqual([]);
}

test("the compact date bar keeps every native option legible and tappable", async ({page}) => {
  await page.goto("/");
  const bar = page.locator("#ph");
  const photo = bar.getByRole("combobox", { name: "photo date", exact: true });
  const overlay = bar.getByRole("combobox", { name: "overlay date", exact: true });
  const choices = await page.evaluate(() => globalThis.eval(
    "({photos:D.order,overlays:['',...D.order.filter(HAS),...HDS.map(h=>h.id)]})"));
  const values = (items:Element[]) => items.map(el => (el as HTMLOptionElement).value);
  expect(await photo.locator("option").evaluateAll(values)).toEqual(choices.photos);
  expect(await overlay.locator("option").evaluateAll(values)).toEqual(choices.overlays);
  await expect(bar.locator(".dateValue")).toHaveText(["Dec 2026", "Same Date"]);
  await checkDateFaces(bar);
  await page.locator("#c").focus();
  await page.keyboard.press("Tab");
  await expect(photo).toBeFocused();
  await expect(bar.locator(".dateChoice").first()).toHaveCSS("outline-style","solid");
  await page.keyboard.press("Tab");
  await expect(overlay).toBeFocused();
  await page.addStyleTag({ content: '#ph * { font-family: "DejaVu Sans", sans-serif }' });
  for (const width of [320, 375, 473]) {
    await page.setViewportSize({ width, height: 320 });
    await checkDateFaces(bar);
  }
});

test("photo, pinned overlay, heights and original resolution remain distinct", async ({page}) => {
  await page.goto("/");
  const bar = page.locator("#ph");
  const photo = bar.locator("select[data-s=photo]");
  const overlay = bar.locator("select[data-s=ov]");
  await photo.selectOption("p2024");
  await expect(bar.locator(".dateValue")).toHaveText(["Early 2024", "Same Date"]);
  await expect(page.locator("#p-sum")).toContainText("6-inch pixels");
  await expect(page.locator("#p-sum")).toContainText("20 cm per pixel");
  await expect(page.locator("#p-sum")).toContainText("The flight date for each tract is unknown.");
  await photo.selectOption("p2018a");
  await expect(page.locator("#p-sum")).toContainText("20 cm per pixel");
  await expect(page.locator("#p-sum")).not.toContainText("flight date for each tract");
  await expect(bar.locator(".dateValue")).toHaveText(["Jan 2018", "Same Date"]);
  await expect(page.locator("#p-sum")).toContainText("The state’s source tiles over these tracts are dated January 23, 2018.");
  await photo.selectOption("p1984");
  await expect(page.locator("#p-sum")).toContainText("3.3 feet per pixel");
  await expect(page.locator("#p-sum")).not.toContainText("January 23, 2018");
  await overlay.selectOption("dec");
  await photo.selectOption("p1995");
  await expect(bar.locator(".dateCaption")).toHaveText(["False Color","Overlay"]);
  await expect(bar.locator(".dateValue")).toHaveText(["Early 1995","Dec 2026"]);
  await overlay.selectOption("winter-2017");
  await expect(bar.locator(".dateCaption").last()).toHaveText("Height Overlay");
  await expect(bar.locator(".dateValue").last()).toHaveText("Winter 2017");
  await overlay.selectOption("");
  await expect(bar.locator(".dateValue").last()).toHaveText("Same Date");
});

test("Summary separates photo and reading dates and can reunite them", async ({ page }) => {
  await page.goto("/");
  const bar = page.locator("#ph");
  const photo = bar.locator("select[data-s=photo]");
  const overlay = bar.locator("select[data-s=ov]");
  const summary = page.locator("#p-sum");
  const dates = summary.locator(".dateContext");
  const match = dates.getByRole("button", { name: "Use Photo Date" });
  await photo.selectOption("jan");
  await expect(dates).toHaveCount(0);
  const detail = summary.locator("#summary-source-jan");
  await detail.locator("summary").click();
  await expect(detail).toContainText("17 cm per pixel");
  await expect(detail).toContainText("40 cm per pixel");
  await expect(detail).toContainText("It includes drone photos taken on January 15 and 16, 2022.");
  await overlay.selectOption("feb");
  await expect(dates.locator("strong")).toHaveText(["January 2022", "February 2026"]);
  await expect(summary).toContainText("checked on the February 2026 photo");
  await expect(detail).toHaveAttribute("open", "");
  await overlay.selectOption("winter-2017");
  await expect(dates.locator("strong")).toHaveText(["January 2022", "Winter 2017"]);
  await expect(dates).toContainText("Heights");
  await photo.selectOption("p2018a");
  await expect(detail).toHaveCount(0);
  const source = summary.locator("#summary-source-p2018a");
  await source.locator("summary").click();
  await expect(source).toContainText("January 23, 2018");
  await expect(source).toContainText("20 cm per pixel");
  await overlay.selectOption("dec");
  await expect(dates.locator("strong")).toHaveText(["January 2018", "December 2026"]);
  // on a phone the sheet has risen over the map while Summary was read
  if (await page.locator("#sheetHandle").isVisible()) await page.evaluate(() => scrollTo(0, 0));
  await bar.locator(".po").click();
  await expect(match).toHaveCount(0);
  await bar.locator(".po").click();
  await match.focus();
  await page.keyboard.press("Enter");
  await expect(overlay).toHaveValue("");
  await expect(photo).toHaveValue("p2018a");
  await expect(dates).toHaveCount(0);
  await expect(summary).toBeFocused();
  await expect(summary).toContainText("Acres by Tract");
  await expect(summary).not.toContainText("Winter 2017");
  await page.goBack();
  await expect(photo).toHaveValue("p2018a");
  await expect(overlay).toHaveValue("dec");
  await expect(dates.locator("strong")).toHaveText(["January 2018", "December 2026"]);
  await page.goForward();
  await expect(overlay).toHaveValue("");
  await expect(dates).toHaveCount(0);
  await overlay.selectOption("jan");
  await photo.selectOption("p1984");
  await expect(dates.locator("strong")).toHaveText(["March 1984, False Color", "January 2022"]);
  await expect(summary.locator("#summary-source-p1984")).toContainText("3.3 feet per pixel");
});

test("Photo Only explains hidden overlays and restores the pinned choice", async ({page}) => {
  await page.goto("/");
  const bar = page.locator("#ph");
  const overlay = bar.locator("select[data-s=ov]");
  const date = bar.locator(".dateValue").last();
  const toggle = bar.locator("[data-po]");
  await toggle.click();
  await expect(date).toHaveText("Hidden");
  await expect(overlay).toHaveAccessibleDescription(/Overlays are hidden/);
  await toggle.click();
  await expect(date).toHaveText("Same Date");
  await overlay.selectOption("jan");
  await toggle.click();
  await bar.locator("select[data-s=photo]").selectOption("p2018a");
  await expect(date).toHaveText("Hidden");
  await expect(overlay).toHaveValue("jan");
  await toggle.click();
  await expect(overlay).not.toHaveAttribute("aria-describedby");
  await expect(date).toHaveText("Jan 2022");
  await toggle.click();
  await overlay.selectOption("winter-2017");
  await expect(date).toHaveText("Winter 2017");
  await expect(toggle).toHaveText("Photo Only");
});

test("topography distinguishes regional survey accuracy from local conditions", async ({page}) => {
  await page.goto("/");
  const notes = page.locator("#ln");
  await expect(notes).toContainText("February 25, 2017");
  await expect(notes).toContainText("Regional elevation tests");
  await expect(notes).toContainText("open ground");
  await expect(notes).toContainText("vegetation");
  await expect(notes).toContainText("Local errors can be larger.");
  await expect(notes).not.toContainText("accurate to");
});
