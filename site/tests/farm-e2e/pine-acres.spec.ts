import { expect, test, type Page } from "@playwright/test";

// Live pines per acre, the way the owner counts them:  pines over the acres that hold pines, not over the
// whole tract.  Tract 5 was cut and pine grew back mixed with hardwoods, so its pine acres include those.
// The table says "acres on map" for all of a tract's land and "pine acres" for the part that holds pines.
const G = "\u00a0 ";
const GENERAL = "Pine acres leave out hardwood areas and open ground." + G
  + "In Tracts 2, 3 and 4 they are the blocks that are only or mostly pine, drawn by eye over the December 2026 photo on December 29." + G
  + "Tract 6 has only scattered pines, so it has none." + G
  + "The health report has the older acres.";
const TRACT5 = "Tract 5 was cut between 2012 and 2014, and pine grew back mixed with hardwoods, so its pine acres include those hardwoods.";
// tract, whole tract, pine acres, live pines per pine acre
const LAND = [
  ["1", "26.6", "2.6", "too few pines"],
  ["2", "88.4", "50.4", "~135 (115–160)"],
  ["3", "91.0", "52.7", "~335 (305–370)"],
  ["4", "90.6", "72.7", "~175 (150–200)"],
  ["5", "57.6", "44.2", "~80 (65–105)"],
  ["6", "10.3", "0.0", "too few pines"],
  ["all", "364.4", "222.6", "~185 (170–205)"],
];
const run = <T>(page: Page, code: string) => page.evaluate(c => globalThis.eval(c), code) as Promise<T>;
const tab = (page: Page, id: string) => page.locator("#" + id).click();
const setPhoto = (page: Page, id: string) => page.locator('#ph select[data-s="photo"]').selectOption(id);
const card = (page: Page, tract: number) => run<string>(page, `goTract(${tract - 1});document.getElementById("td").textContent`);
const cells = (page: Page, table: number, tag: string) => page.locator("#p-tracts table").nth(table).locator("tr").evaluateAll((rows, name) =>
  rows.map(row => [...row.querySelectorAll(name)].map(cell => cell.textContent!)).filter(row => row.length), tag);

test("the first table labels mapped acres, and the per-acre table divides by pine acres", async ({ page }) => {
  await page.goto("/");
  await tab(page, "t-tracts");
  expect(await cells(page, 0, "th")).toEqual([["tract", "acres on map", "live pines", "likely dead pine dots", "possible dead pine dots"]]);
  await expect(page.locator("#p-tracts")).toContainText("Panola CAD lists 91.336 acres each for Tracts 2, 3 and 4.");
  expect((await cells(page, 0, "td")).map(row => row.slice(0, 2))).toEqual(LAND.map(([tract, whole]) => [tract, whole]));
  expect(await cells(page, 1, "th")).toEqual([["tract", "pine acres", "live pines per pine acre"]]);
  expect(await cells(page, 1, "td")).toEqual(LAND.map(([tract, , pine, live]) => [tract, pine, live]));
  // why the two acres differ, read before the figures
  const heading = page.locator("#p-tracts h2", { hasText: "Live Pines per Pine Acre" });
  await expect(heading).toHaveCount(1);
  expect(await heading.evaluate(h => h.nextElementSibling!.textContent)).toBe(GENERAL + G + TRACT5);
  expect(await heading.evaluate(h => h.nextElementSibling!.nextElementSibling!.nextElementSibling!.matches(".tableScroll"))).toBe(true);
});

test("a tract's card gives its whole tract and its pine acres, and Tract 5's says why hardwoods are in them", async ({ page }) => {
  await page.goto("/");
  await tab(page, "t-tracts");
  for (const [tract, whole, pine, live] of LAND.slice(0, 6)) {
    const text = await card(page, Number(tract));
    expect(text).toContain(`mapped area: ${whole} acres`);
    expect(text.includes("Panola CAD lists 91.336 acres for this tract.")).toBe(["2", "3", "4"].includes(tract));
    expect(text).not.toContain("size:");
    if (live.startsWith("~")) {
      expect(text).toContain(`pine acres: ${pine} live pines per pine acre: ${live}`);
      expect(text).toContain("live dots are on them, so it uses that share of the live pine estimate.");
    } else expect(text).not.toContain("pine acre");
    expect(text.split(TRACT5)).toHaveLength(tract === "5" ? 2 : 1);
  }
  expect(await card(page, 5)).toContain("4613 of the 4952 live dots are on them");
  expect(await card(page, 4)).toContain("17,229 of the 18,057 live dots are on them");
});

test("Summary's figure for the farm is per pine acre and says what those acres are", async ({ page }) => {
  await page.goto("/");
  await page.locator("#summary-acre summary").click();
  const text = (await page.locator("#summary-acre > div").textContent())!;
  expect(text).toBe("~185(170–205) per pine acre" + GENERAL + G + TRACT5
    + "pine acres: 223 live pines on them: ~41,000 (37,300–45,500) per acre over all the land: ~125 (115–135)"
    + "This assumes the dots count the same share of trees on pine acres as on the rest of the land.");
});

test("other dates name the whole tract too, and December 2019 counts per pine acre", async ({ page }) => {
  await page.goto("/");
  await tab(page, "t-tracts");
  for (const date of ["p2019", "p2018a", "p2021", "s1973"]) {
    await setPhoto(page, date);
    expect((await cells(page, 0, "th"))[0].slice(0, 2), date).toEqual(["tract", "acres on map"]);
    expect(await card(page, 5), date).toContain("mapped area: 57.6 acres");
  }
  await setPhoto(page, "p2019");
  expect(await card(page, 3)).toMatch(/mapped area: 91\.0 acres .*pine acres: 54\.\d live pines per pine acre: ~540/);
  const sum = page.locator("#p-sum");
  await expect(sum.locator(".kpi .lab").last()).toHaveText("live pines per pine acre");
  await expect(sum).toContainText(/pine acres: 54\.\d/);
});

test("the old words and the old figures are gone from every date, every tract's card and every download", async ({ page }) => {
  test.setTimeout(120_000);
  test.skip(test.info().project.name !== "desktop", "The words are the same at every size.");
  await page.goto("/");
  const dates = await page.locator('#ph select[data-s="photo"] option').evaluateAll(list => list.map(o => (o as HTMLOptionElement).value));
  expect(dates.length).toBeGreaterThan(20);
  const words = /pine stands?|in-stand|stand acre|stand density|wetland/i;
  // the figures of the newest photo alone, because an older one has 15.9 acres of something else
  const figures = /\b211\.6\b|\b212\b|~195 |~170 |\b15\.9\b|41,700|\b47,?155\b|\b3,?407\b|\b239\.9\b|\b55\.5\b|\b56\.5\b|\b81\.0\b|42,800|\b48,?361\b|\b10,?264\b|\b15,?459\b|\b17,?832\b/;
  for (const date of dates) {
    await setPhoto(page, date);
    const said = await run<string>(page, `(()=>{let t=["p-sum","p-lay","p-tracts","p-help"].map(i=>document.getElementById(i).textContent).join(" ");
      for(let i=0;i<6;i++){goTract(i);t+=" "+document.getElementById("td").textContent}return t})()`);
    expect(said.match(words)?.[0], date).toBeUndefined();
    if (date === "dec") expect(said.match(figures)?.[0]).toBeUndefined();
  }
  const list = await (await page.request.get("/exports/index.json")).json() as { files: { name: string }[] };
  for (const name of ["index.json", ...list.files.map(file => file.name)]) {
    const text = (await (await page.request.get("/exports/" + name)).text()).replace(/_/g, " ");
    expect(text.match(words)?.[0], name).toBeUndefined();
    if (/by-tract|README|index/.test(name)) expect(text.match(figures)?.[0], name).toBeUndefined();
  }
});

test("the saved tables call the acres what the page calls them, and say that Tract 3's dead figure may be too low", async ({ page }) => {
  await page.goto("/");
  const table = async (name: string) => {
    const [head, ...rows] = (await (await page.request.get("/exports/" + name)).text()).trim().split("\n").map(line => line.replace(/"[^"]*"/g, "date").split(","));
    return (tract: string, ...columns: string[]) => columns.map(column => {
      expect(head).toContain(column);
      return rows.find(row => row[0] === tract)![head.indexOf(column)];
    });
  };
  const marks = await table("marks-by-tract.csv"), estimates = await table("estimates-by-tract.csv");
  for (const [tract, whole, pine, live] of LAND) {
    const name = tract === "all" ? "All tracts" : `Tract ${tract}`;
    expect(marks(name, "whole_tract_acres", "pine_acres").map(Number)).toEqual([whole, pine].map(Number));
    expect(estimates(name, "live_pines_per_pine_acre", "live_pines_per_pine_acre_low", "live_pines_per_pine_acre_high")).toEqual(live.match(/\d+/g) ?? ["", "", ""]);
  }
  expect(marks("Tract 5", "live_pine_dots_on_pine_acres")).toEqual(["4613"]);
  // Tract 6 is pasture and hardwoods, so none of its few pines stand on pine acres
  expect(marks("Tract 6", "live_pine_dots_on_pine_acres")).toEqual(["0"]);
  expect(estimates("Tract 5", "share_of_live_pine_dots_on_pine_acres")).toEqual(["0.932"]);
  // the same sentence as on the page, for the tract and for the total that holds it
  const low = await run<string>(page, "DEAD3");
  expect(low).toBe("Tract 3’s figure may be too low." + G + "A new count is under way.");
  expect(LAND.map(([tract]) => estimates(tract === "all" ? "All tracts" : `Tract ${tract}`, "standing_dead_pines_note")[0])).toEqual(["", "", low, "", "", "", low]);
  const readme = await (await page.request.get("/exports/README.txt")).text();
  expect(readme).toContain(GENERAL + G + TRACT5);
  expect(readme).toContain("standing_dead_pines_note says where a figure may be too low");
});

// What a reader would see wrong in the boxes of the Tracts tab, which are a table's cells or a card's lines:  a box past the pane, a word or number cut in two, or text outside its box.  A range may turn after its dash.
const faultsIn = (page: Page, boxes: string) => page.locator(boxes).evaluateAll(cells => {
  const pane = document.getElementById("p-tracts")!.getBoundingClientRect(), range = document.createRange(), faults: string[] = [];
  for (const cell of cells) {
    const box = cell.getBoundingClientRect(), walk = document.createTreeWalker(cell, NodeFilter.SHOW_TEXT);
    if (box.left < pane.left - .5 || box.right > pane.right + .5) faults.push(`"${cell.textContent}" is past the pane`);
    for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const word of node.textContent!.matchAll(/[^\s–]+–?/g)) {
      range.setStart(node, word.index);
      range.setEnd(node, word.index + word[0].length);
      const lines = [...range.getClientRects()];
      if (lines.length > 1) faults.push(`"${word[0]}" of "${cell.textContent}" is cut over ${lines.length} lines`);
      if (lines.some(line => line.left < box.left - .5 || line.right > box.right + .5 || line.top < box.top - .5 || line.bottom > box.bottom + .5)) faults.push(`"${word[0]}" of "${cell.textContent}" is outside its box`);
    }
  }
  return faults;
});

// 220 and 187 wide are what Safari's 200% text leaves of a large and a small iPhone, and 478 x 220 is the large one on its side.
for (const [width, height] of [[1375, 900], [390, 844], [320, 640], [844, 390], [568, 320], [478, 220], [220, 395], [187, 330]]) {
  test(`the tract tables fit at ${width} × ${height}, with every heading whole`, async ({ page }) => {
    test.skip(test.info().project.name !== (width > 1000 ? "desktop" : "phone-390"), "One project for each size");
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await tab(page, "t-tracts");
    // the first table has other columns on other dates, seven of them in February 2026
    for (const date of ["jan", "feb", "p2018a", "p2019", "p2021", "dec"]) {
      await setPhoto(page, date);
      await expect(page.locator("#p-tracts table")).toHaveCount(date === "dec" ? 2 : 1);
      await expect(page.locator("#p-tracts .tableScroll[tabindex]"), date).toHaveCount(0);
      await expect(page.locator("#p-tracts .tableHint:visible"), date).toHaveCount(0);
      expect(await faultsIn(page, "#p-tracts :is(th,td)"), date).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), date).toBe(true);
    }
  });
}

for (const [width, height] of [[220, 395], [187, 330]]) {
  test(`every figure on a tract's card stays whole at ${width} × ${height}`, async ({ page }) => {
    test.skip(test.info().project.name !== "phone-390", "One project for each size");
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await tab(page, "t-tracts");
    for (const date of ["dec", "p2018a", "p2019"]) for (const tract of [3, 5]) {
      await setPhoto(page, date);
      expect(await card(page, tract)).toContain(`Tract ${tract}`);
      expect(await faultsIn(page, "#td .fg>span"), `${date}, Tract ${tract}`).toEqual([]);
    }
  });
}
