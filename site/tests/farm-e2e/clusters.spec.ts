import { expect, test } from "@playwright/test";

test.beforeEach(async ({page}) => {
  await page.goto("/");
  await page.getByRole("tab", {name: "Clusters"}).click();
});

test("the first cluster is visible below the filters even on the short phone", async ({page}) => {
  await page.setViewportSize({width:320,height:568});
  await page.evaluate(() => scrollTo(0,document.getElementById("map")!.offsetHeight));
  await expect(page.locator("#sp tr").first()).toBeInViewport({ratio: 0.9});
  const layout = await page.evaluate(() => {
    const input = document.getElementById("clusterFind") as HTMLInputElement;
    const context = document.createElement("canvas").getContext("2d")!;
    const style = getComputedStyle(input, "::placeholder");
    context.font = style.fontSize+" "+style.fontFamily;
    return {
      placeholderFits: context.measureText(input.placeholder).width + 48 <= input.clientWidth,
      headersFit: Array.from(document.querySelectorAll("#clusterTable th")).every(cell => cell.scrollWidth <= cell.clientWidth+1),
    };
  });
  expect(layout).toEqual({placeholderFits:true,headersFit:true});
  await page.locator("#sp tr").first().click();
  await expect(page.locator("#card")).toBeVisible();
  await expect.poll(() => page.evaluate(() => {
    const card = document.getElementById("card")!;
    const nearby = [...card.querySelectorAll(".fg>span")].find(el => el.textContent?.includes("live pine dots nearby"));
    return !!nearby && nearby.getBoundingClientRect().bottom <= card.getBoundingClientRect().bottom;
  })).toBe(true);
});

test("the selected group fills the visible map even with phone browser bars", async ({page},info) => {
  // Run the explicit viewport matrix once in a touch-enabled phone context.
  test.skip(info.project.name !== "phone-390", "Explicit compact sizes");
  for (const [width,height] of [[390,664],[375,553],[375,667],[390,720],[412,732],[320,568],[667,375],[844,390]]) {
    await page.setViewportSize({width,height});
    await expect.poll(() => page.evaluate(() => globalThis.eval("Hh === map.clientHeight && W === map.clientWidth")), {timeout: 30_000}).toBe(true);
    await page.locator("#sp tr").first().click();
    await expect(page.locator("#card")).toBeVisible();
    const box = await page.evaluate(() => globalThis.eval(`(() => {
      const extents = bb(D.spots[selSpot].r), m = map.getBoundingClientRect();
      const left = sx(extents[0])+m.left, top = sy(extents[1])+m.top;
      const right = sx(extents[2])+m.left, bottom = sy(extents[3])+m.top;
      return {width:right-left, inside:left>=m.left&&right<=m.right&&top>=m.top&&bottom<=m.bottom,
        hits:['ph','card','zc'].filter(id=>{
          const r=$(id).getBoundingClientRect();
          return left<r.right&&right>r.left&&top<r.bottom&&bottom>r.top;
        })};
    })()`));
    expect(box, width+" × "+height).toMatchObject({inside:true,hits:[]});
    expect(box.width, width+" × "+height).toBeGreaterThan(100);
    await page.locator("#card .x").click();
  }
});

test("a tract with no groups has a clear way back and never implies zero dead trees", async ({page}) => {
  const select = page.locator("#sf");
  const count = await page.locator("#sp tr").count();
  expect(count).toBeGreaterThan(0);
  await select.selectOption("1");
  await expect(page.locator("#sp tr")).toHaveCount(0);
  await expect(page.locator("#clusterResult")).toContainText("No clusters in Tract 1");
  await expect(page.locator("#clusterTable")).toBeHidden();
  await page.getByRole("button", {name: "Reset Filters"}).click();
  await expect(page.locator("#sp tr")).toHaveCount(count);
  await expect(select).toHaveValue("");
  await expect(page.locator("#clusterTable")).toBeVisible();
  expect(await page.locator("#p-spots").evaluate(p => p.scrollWidth <= p.clientWidth)).toBe(true);
});

test("find an exact cluster number, open it with Return, and keep it out of another tract", async ({page}) => {
  const search = page.getByRole("searchbox", {name: "Cluster Number"});
  await search.fill("12");
  await expect(page.locator("#sp tr")).toHaveCount(1);
  await expect(page.locator("#sp tr")).toHaveAttribute("data-n", "12");
  await search.press("Enter");
  await expect(page.locator("#card")).toContainText("Cluster 12");
  await expect(page.locator("#card")).toContainText("inside or within ~50 ft");
  await expect(page).toHaveURL(/spot=12/);
  await page.keyboard.press("Escape");
  await expect(search).toBeFocused();
  await page.locator("#sf").selectOption("2");
  await expect(page.locator("#clusterResult")).toContainText("Cluster 12 is in Tract 3");
  await search.fill("9999");
  await expect(page.locator("#clusterResult")).toContainText("No cluster numbered 9999");
  await search.fill("<b>12</b>");
  await expect(page.locator("#sp tr")).toHaveCount(0);
  await expect(page.locator("#clusterResult")).toHaveText("Enter a cluster number using digits only.");
  await page.goBack();
  await expect(page.locator("#card")).toBeHidden();
});

test("the cluster list has one Tab stop and its headings stay visible on long jumps", async ({page}) => {
  const rows = page.locator("#sp tr");
  await expect(page.locator('#sp tr[tabindex="0"]')).toHaveCount(1);
  await rows.first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(rows.nth(1)).toBeFocused();
  await page.keyboard.press("End");
  await expect(rows.last()).toBeFocused();
  const header = page.locator("#clusterTable th").first();
  await expect(header).toBeInViewport({ratio: 0.9});
  await expect(rows.last()).toBeInViewport({ratio: 0.9});
  await page.keyboard.press("Home");
  await expect(rows.first()).toBeFocused();
  await expect.poll(() => page.evaluate(() => {
    const row = document.querySelector("#sp tr")!.getBoundingClientRect();
    const cells = [...document.querySelectorAll("#clusterTable th")];
    const heading = cells[0].getBoundingClientRect();
    const nav = document.getElementById("panelNav")!.getBoundingClientRect();
    return heading.top >= nav.bottom - 1 && row.top >= heading.bottom - 1 || {
      header: [heading.top,heading.bottom], navBottom: nav.bottom, rowTop: row.top,
      margin: getComputedStyle(document.querySelector("#sp tr")!).scrollMarginTop,
    };
  })).toBe(true);
});

test("order by number or area, preserve original data order, and return to the largest clusters", async ({page}) => {
  const original = await page.evaluate(() => globalThis.eval("D.spots.map(p=>p.n)"));
  const rows = page.locator("#sp tr");
  const order = page.getByRole("combobox", {name: "Sort Clusters"});
  const values = (column: number) => rows.evaluateAll((els, i) => els.map(el => Number(el.children[i].textContent)), column);
  await order.selectOption("number");
  const numbers = await values(0);
  expect(numbers).toEqual([...numbers].sort((a,b) => a-b));
  await order.selectOption("acres");
  const sizes = await values(4);
  expect(sizes).toEqual([...sizes].sort((a,b) => b-a));
  await page.locator("#sf").selectOption("3");
  const filtered = await values(5);
  expect(filtered.length).toBeGreaterThan(0);
  expect(filtered.every(n => n===3)).toBe(true);
  await expect(page.locator("#clusterResult")).toContainText(filtered.length+" clusters");
  await page.getByRole("tab", {name: "Summary"}).click();
  await page.locator("#b-spots").click();
  expect(await values(0)).toEqual(original);
  expect(await page.evaluate(() => globalThis.eval("D.spots.map(p=>p.n)"))).toEqual(original);
  await expect(page.locator("#sf")).toHaveValue("");
  await expect(page.locator("#clusterNotes")).toContainText("15 m");
  await expect(page.locator("#clusterNotes")).toContainText("more than one cluster");
  await expect(page.locator("#sp tr.fl").first()).toHaveAccessibleName(/hardwoods/i);
});
