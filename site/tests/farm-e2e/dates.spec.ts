import { expect, test } from "@playwright/test";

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
  await page.locator("#c").focus();
  await page.keyboard.press("Tab");
  await expect(photo).toBeFocused();
  await expect(bar.locator(".dateChoice").first()).toHaveCSS("outline-style","solid");
  await page.keyboard.press("Tab");
  await expect(overlay).toBeFocused();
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
  await overlay.selectOption("dec");
  await photo.selectOption("p1995");
  await expect(bar.locator(".dateCaption")).toHaveText(["False Color Photo","Overlay"]);
  await expect(bar.locator(".dateValue")).toHaveText(["Early 1995","Dec 2026"]);
  await overlay.selectOption("winter-2017");
  await expect(bar.locator(".dateCaption").last()).toHaveText("Height Overlay");
  await expect(bar.locator(".dateValue").last()).toHaveText("Winter 2017");
  await overlay.selectOption("");
  await expect(bar.locator(".dateValue").last()).toHaveText("Same Date");
});
