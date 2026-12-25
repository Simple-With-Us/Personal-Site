import { expect, test, type Page } from "@playwright/test";

// Flat stand-ins:  each photo, and each wider one, is a single color.
const photo: Record<string, string> = { dec: "#297645", p2022: "#b06032", p2024: "#c8c8c8", p1960: "#9090a0" };
const wide: Record<string, string> = { p2022: "#e02020", p2024: "#2020e0" };

async function prepare(page: Page, held: Promise<void> = Promise.resolve(), first?: (asked: string[]) => Promise<void>) {
  const asked: string[] = [];
  await page.route("**/farm-data.js", async route => {
    const response = await route.fetch();
    const fixture = [{ id: "dec", name: "dec", overview: { src: "photos/dec.webp", w: 2016, h: 1880 }, tiles: [] }];
    const body = await response.text() + "\nwindow.FARM_DATA.photos=" + JSON.stringify(fixture) + ";window.FARM_DATA.sharp={};";
    await route.fulfill({ response, body });
  });
  const images = await page.evaluate(sets => sets.map(set => Object.fromEntries(Object.entries(set).map(([id, color]) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, 32, 32);
    return [id, canvas.toDataURL("image/png").split(",")[1]];
  }))), [photo, wide]);
  await page.route("**/photos/**", async route => {
    const [folder, name] = new URL(route.request().url()).pathname.split("/").slice(-2);
    const outer = folder === "wide", id = outer || folder === "photos" ? name.split(".")[0] : folder;
    asked.push((outer ? "wide " : "") + id);
    const image = images[outer ? 1 : 0][id];
    if (!image) return route.abort();
    if (id === "dec") await held;
    await route.fulfill({ contentType: "image/png", body: Buffer.from(image, "base64") });
  });
  // The page can ask for a wider photo as soon as it opens, so its answers are set up before that.
  await first?.(asked);
  // A photo held back on purpose would hold back the load event too.
  await page.goto("/", { waitUntil: "commit" });
  await page.waitForFunction(() => document.querySelector("#ph select"));
  return asked;
}

// The map's color at a place given in meters from its top left corner, with the overlays out of the way.
const colorAt = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  const [s, ox, oy, q] = globalThis.eval("[s,ox,oy,window.devicePixelRatio||1]");
  const c = document.querySelector<HTMLCanvasElement>("#c")!;
  return Array.from(c.getContext("2d")!.getImageData(Math.round((x * s + ox) * q), Math.round((y * s + oy) * q), 1, 1).data.slice(0, 3));
}, [x, y]);
const lookAt = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  globalThis.eval(`s=.5;ox=W/2-(${x})*s;oy=Hh/2-(${y})*s;home=null;draw()`);
}, [x, y]);
const choose = (page: Page, id: string) => page.locator("#ph select[data-s=photo]").selectOption(id);
const redder = ([r, g, b]: number[]) => r > g + 40 && r > b + 40;
const bluer = ([r, g, b]: number[]) => b > r + 40 && b > g + 40;

test("a date with no wider photo shows the nearest one darker and names it in the key", async ({ page }) => {
  await prepare(page);
  await lookAt(page, -120, 900);
  await expect.poll(async () => redder(await colorAt(page, -120, 900))).toBe(true);
  // Darker than the photo itself, so it can never pass for the date on screen.
  expect((await colorAt(page, -120, 900))[0]).toBeLessThan(0xe0 * .7);
  expect(await colorAt(page, 60, 900)).toEqual([0x29, 0x76, 0x45]);
  await expect(page.locator("#keyContent .lg.wd")).toHaveText("darker land: September 2022 photo");
});

test("a date's own wider photo is shown as it is, and only outside the map's edge", async ({ page }) => {
  await prepare(page);
  await choose(page, "p2022");
  await lookAt(page, -120, 900);
  await expect.poll(() => colorAt(page, -120, 900)).toEqual([0xe0, 0x20, 0x20]);
  expect(await colorAt(page, 60, 900)).toEqual([0xb0, 0x60, 0x32]);
  await expect(page.locator("#keyContent .lg.wd")).toHaveCount(0);
});

test("a photo that reaches only a little further is followed by the nearest wider one", async ({ page }) => {
  await prepare(page);
  await choose(page, "p2024");
  await lookAt(page, -200, 900);
  await expect.poll(async () => bluer(await colorAt(page, -120, 900))).toBe(true);
  await expect.poll(async () => redder(await colorAt(page, -300, 900))).toBe(true);
  await expect(page.locator("#keyContent .lg.wd")).toHaveText("darker land: September 2022 photo");
  // Closer in, only the date's own land is on screen, so the key says nothing more.
  await page.evaluate(() => globalThis.eval("s=4;ox=W/2;oy=Hh/2-900*s;draw()"));
  await expect(page.locator("#keyContent .lg.wd")).toHaveCount(0);
});

test("going back to a date names its darker land again", async ({ page }) => {
  await prepare(page);
  const key = page.locator("#keyContent .lg.wd");
  await lookAt(page, -120, 900);
  await expect(key).toHaveCount(1);
  await choose(page, "p2022");
  await expect(key).toHaveCount(0);
  await choose(page, "dec");
  await lookAt(page, -120, 900);
  await expect(page.locator("#keyContent .lg.wd")).toHaveText("darker land: September 2022 photo");
});

test("a date without one keeps the plain background", async ({ page }) => {
  const asked = await prepare(page);
  await choose(page, "p1960");
  await lookAt(page, -120, 900);
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  await expect(page.locator("#keyContent .lg.wd")).toHaveCount(0);
  expect(asked.filter(a => a.startsWith("wide"))).not.toContain("wide p1960");
});

for (const how of ["fails", "never answers"]) test(`a wider photo that ${how} is asked for again later, not on every frame`, async ({ page }) => {
  await page.clock.install();
  let good = false;
  const asked = await prepare(page, undefined, asked => page.route("**/photos/wide/**", route => {
    if (good) return route.fallback();
    asked.push("tried");
    return how === "fails" ? route.abort() : undefined;
  }));
  const tried = () => asked.filter(a => a === "tried").length;
  await lookAt(page, -120, 900);
  await expect.poll(tried).toBe(1);
  if (how === "never answers") await page.clock.fastForward(150_001);
  await page.evaluate(async () => {
    for (let n = 0; n < 30; n += 1) { globalThis.eval("paint()"); await new Promise(next => requestAnimationFrame(next)); }
  });
  expect(tried()).toBe(1);
  good = true;
  await page.clock.fastForward(15_001);
  await lookAt(page, -130, 900);
  await expect.poll(async () => redder(await colorAt(page, -120, 900))).toBe(true);
});

test("the wider photo waits for the date's own photo", async ({ page }) => {
  let release = () => {};
  const asked = await prepare(page, new Promise<void>(done => { release = done; }));
  await lookAt(page, -120, 900);
  await expect.poll(() => asked.includes("dec")).toBe(true);
  // paint 30 frames:  any of them could have asked for the wider photo too soon
  await page.evaluate(async () => {
    for (let n = 0; n < 30; n += 1) { globalThis.eval("paint()"); await new Promise(next => requestAnimationFrame(next)); }
  });
  expect(asked.some(a => a.startsWith("wide"))).toBe(false);
  release();
  await expect.poll(() => asked.includes("wide p2022")).toBe(true);
});

// ---- the canopy height on a tree's card
const openTree = (page: Page, want: string) => page.evaluate(want => globalThis.eval(`(()=>{
  const v=${want};sel=v;treeCard(v);return v})()`), want);

test("a tree's card gives the canopy height around it", async ({ page }) => {
  await page.goto("/");
  const file = await (await page.request.get("/tree-heights.json")).json();
  const feet = Buffer.from(file.feet5, "base64");
  const i = await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#canopyHere")).toHaveText(`· canopy here: ~${feet[i] * 5} ft`);
  const none = await page.evaluate(all => globalThis.eval("K").findIndex((k: number, i: number) => k === 1 && !all[i]), [...feet]);
  expect(none).toBeGreaterThan(-1);
  await openTree(page, String(none));
  await expect(page.locator("#canopyHere")).toHaveText("· no height reading");
  // A spot where a pine was lost has no crown to give a height for.
  await openTree(page, "K.indexOf(6)");
  await expect(page.locator("#canopyHere")).toHaveCount(0);
});

test("the card still opens when the heights cannot be loaded, and the next one asks again", async ({ page }) => {
  let asked = 0;
  await page.route("**/tree-heights.json*", route => ++asked === 1 ? route.abort() : route.continue());
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card h3")).toBeVisible();
  await expect(page.locator("#canopyHere")).toHaveCount(0);
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#canopyHere")).toContainText(/~\d+ ft/);
  expect(asked).toBe(2);
});

test("heights that never arrive are given up, and the next card asks again", async ({ page }) => {
  let asked = 0;
  await page.clock.install();
  await page.route("**/tree-heights.json*", route => ++asked === 1 ? undefined : route.continue());
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#canopyHere")).toHaveText("· canopy here: …");
  await expect.poll(() => asked).toBe(1);
  await page.clock.fastForward(30_001);
  await expect(page.locator("#canopyHere")).toHaveCount(0);
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#canopyHere")).toContainText(/~\d+ ft/);
  expect(asked).toBe(2);
});

test("page data that names no heights file shows a card without them", async ({ page }) => {
  const faults: string[] = [];
  let asked = 0;
  page.on("pageerror", error => faults.push(error.message));
  page.on("request", request => { if (request.url().includes("tree-heights")) asked += 1; });
  await page.route("**/farm-data.js", async route => {
    const response = await route.fetch();
    await route.fulfill({ response, body: await response.text() + "\ndelete window.FARM_DATA.tall;" });
  });
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card h3")).toBeVisible();
  await expect(page.locator("#canopyHere")).toHaveCount(0);
  expect(asked).toBe(0);
  expect(faults).toEqual([]);
});

test("heights from another release are refused, even with one for every dot", async ({ page }) => {
  await page.route("**/tree-heights.json*", async route => {
    const response = await route.fetch(), file = await response.json();
    const feet = Buffer.from(file.feet5, "base64");
    // the same length and a believable height, one step off for a single tree
    feet[feet.length - 1] ^= 1;
    await route.fulfill({ response, json: { ...file, feet5: feet.toString("base64") } });
  });
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card h3")).toBeVisible();
  await expect(page.locator("#canopyHere")).toHaveCount(0);
});
