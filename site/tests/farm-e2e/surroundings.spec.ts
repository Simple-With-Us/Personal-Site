import { expect, test, type Page } from "@playwright/test";

// Flat stand-ins:  each photo, and each wider one, is a single color.
const photo: Record<string, string> = { p2005: "#9090a0", p2018a: "#9090a0", dec: "#297645", p2022: "#b06032", p2024: "#c8c8c8", p1960: "#9090a0" };
const wide: Record<string, string> = { p2009: "#e02020", p2018b: "#e02020", p2020: "#e02020", p2022: "#e02020", p2024: "#2020e0" };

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

// A flat picture with one part of another color, or see-through, given in shares of its width and height.
async function picture(page: Page, id: string, color: string, part: number[], other = "") {
  const image = await page.evaluate(([color, other, part]) => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 256;
    const ctx = canvas.getContext("2d")!, [x, y, w, h] = (part as number[]).map(share => share * 256);
    ctx.fillStyle = color as string;
    ctx.fillRect(0, 0, 256, 256);
    ctx.clearRect(x, y, w, h);
    if (other) { ctx.fillStyle = other as string; ctx.fillRect(x, y, w, h); }
    return canvas.toDataURL("image/png").split(",")[1];
  }, [color, other, part] as const);
  await page.route(id, route => route.fulfill({ contentType: "image/png", body: Buffer.from(image, "base64") }));
}
const named = (page: Page) => page.locator("#keyContent .lg.wd");
const closeOn = (page: Page, x: number, y: number) => page.evaluate(([x, y]) => {
  globalThis.eval(`s=6;ox=W/2-(${x})*s;oy=Hh/2-(${y})*s;home=null;draw()`);
}, [x, y]);

test("a date with no wider photo names the visible background image and its source without a swatch", async ({ page }) => {
  await prepare(page);
  await lookAt(page, -120, 900);
  await expect.poll(async () => redder(await colorAt(page, -120, 900))).toBe(true);
  // Darker than the photo itself, so it can never pass for the date on screen.
  expect((await colorAt(page, -120, 900))[0]).toBeLessThan(0xe0 * .7);
  expect(await colorAt(page, 60, 900)).toEqual([0x29, 0x76, 0x45]);
  await expect(page.locator("#keyContent .lg.wd")).toHaveText("Surrounding imagery from September 2022 (USDA NAIP)");
  await expect(named(page).locator(".dot")).toHaveCount(0);
  expect(await named(page).evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
});

test("the background credit follows the image source across older dates", async ({ page }) => {
  await prepare(page);
  for (const [id, label] of [["p2005", "January 2009 (Texas Orthoimagery Program)"], ["p2018a", "November 2018 (USDA NAIP)"]]) {
    await choose(page, id);
    await lookAt(page, -400, 900);
    await expect(named(page)).toHaveText("Surrounding imagery from " + label);
    await expect(named(page).locator(".dot")).toHaveCount(0);
  }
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
  await expect(page.locator("#keyContent .lg.wd")).toHaveText("Surrounding imagery from September 2022 (USDA NAIP)");
  // Closer in, only the date's own land is on screen, so the key says nothing more.
  await page.evaluate(() => globalThis.eval("s=4;ox=W/2;oy=Hh/2-900*s;draw()"));
  await expect(page.locator("#keyContent .lg.wd")).toHaveCount(0);
});

test("a wider photo lies the right way round, as far as it reaches on each side", async ({ page }) => {
  await prepare(page);
  await choose(page, "p2024");
  // It reaches 200 m west, 160 m east, 240 m north and 260 m south, so no two sides can be swapped.
  for (const [x, y, beyondX, beyondY] of [[-185, 900, -215, 900], [2161, 900, 2191, 900], [1000, -225, 1000, -255], [1000, 2125, 1000, 2155]]) {
    await lookAt(page, x, y);
    await expect.poll(async () => bluer(await colorAt(page, x, y))).toBe(true);
    await expect.poll(async () => redder(await colorAt(page, beyondX, beyondY))).toBe(true);
  }
});

test("filler inside a photo shows the nearest date, and the key names it only while some is on screen", async ({ page }) => {
  // the west quarter is the flat white a map export puts where nothing was flown
  await prepare(page, undefined, () => picture(page, "**/photos/dec.webp", photo.dec, [0, 0, .25, 1], "#ffffff"));
  await closeOn(page, 250, 900);
  await expect.poll(async () => redder(await colorAt(page, 250, 900))).toBe(true);
  expect((await colorAt(page, 250, 900))[0]).toBeLessThan(0xe0 * .7);
  await expect(named(page)).toHaveText("Surrounding imagery from September 2022 (USDA NAIP)");
  // zoomed in where the photo is whole, no surrounding imagery is on screen
  await closeOn(page, 1300, 900);
  await expect(named(page)).toHaveCount(0);
  await closeOn(page, 504, 900);
  await expect(named(page)).toHaveCount(1);
});

test("a photo of one tract names the nearest date only where it shows no ground itself", async ({ page }) => {
  // December 2019 covers 720 by 680 m, from 920 m east and 560 m south.  Here its north half is see-through.
  await prepare(page, undefined, () => picture(page, "**/photos/p2019/o.webp", "#9090a0", [0, 0, 1, .5]));
  await choose(page, "p2019");
  await closeOn(page, 1280, 1070);
  await expect.poll(() => colorAt(page, 1280, 1070)).toEqual([0x90, 0x90, 0xa0]);
  await expect(named(page)).toHaveCount(0);
  for (const [x, y] of [[1280, 730], [800, 1070]]) {
    await closeOn(page, x, y);
    await expect(named(page)).toHaveText("Surrounding imagery from September 2020 (USDA NAIP)");
    await closeOn(page, 1280, 1070);
    await expect(named(page)).toHaveCount(0);
  }
});

test("choosing another date lets go of a wider photo that is still arriving", async ({ page }) => {
  const ended: string[] = [];
  page.on("requestfailed", request => { if (request.url().includes("/photos/wide/")) ended.push(request.url().split("/").pop()!); });
  const asked = await prepare(page, undefined, asked => page.route("**/photos/wide/p2022.webp", () => { asked.push("held"); }));
  await lookAt(page, -120, 900);
  await expect.poll(() => asked.includes("held")).toBe(true);
  await choose(page, "p1960");
  await expect.poll(() => ended).toEqual(["p2022.webp"]);
  expect(await page.evaluate(() => globalThis.eval("Object.keys(wideIm)"))).toEqual([]);
});

test("going back to a date restores the surrounding imagery credit", async ({ page }) => {
  await prepare(page);
  const key = page.locator("#keyContent .lg.wd");
  await lookAt(page, -120, 900);
  await expect(key).toHaveCount(1);
  await choose(page, "p2022");
  await expect(key).toHaveCount(0);
  await choose(page, "dec");
  await lookAt(page, -120, 900);
  await expect(page.locator("#keyContent .lg.wd")).toHaveText("Surrounding imagery from September 2022 (USDA NAIP)");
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

// The page's clock stands still here, so each wait is exact.
async function failing(page: Page) {
  await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2025-01-01T00:01:00Z"));
  const state = { good: false, tried: 0 };
  await prepare(page, undefined, () => page.route("**/photos/wide/**", route => {
    if (state.good) return route.fallback();
    state.tried += 1;
    return route.abort();
  }));
  // Loading and painting need the clock to move, in steps far shorter than any wait.
  const reach = async (n: number) => {
    await expect.poll(async () => { await page.clock.runFor(5); return state.tried; }).toBe(n);
    await expect.poll(() => page.evaluate(() => globalThis.eval("Object.values(wideIm).every(w=>w.again>0)"))).toBe(true);
  };
  return { state, reach };
}

test("land around the farm that fails to load comes in on its own, with no move by the visitor", async ({ page }) => {
  const { state, reach } = await failing(page);
  await lookAt(page, -120, 900);
  await reach(1);
  state.good = true;
  await page.clock.runFor(3_900);
  expect(redder(await colorAt(page, -120, 900))).toBe(false);
  await expect.poll(async () => { await page.clock.runFor(50); return redder(await colorAt(page, -120, 900)); }).toBe(true);
  await expect(named(page)).toHaveText("Surrounding imagery from September 2022 (USDA NAIP)");
});

test("the map asks three times on its own, then waits for the visitor to move", async ({ page }) => {
  const { state, reach } = await failing(page);
  await lookAt(page, -120, 900);
  await reach(1);
  for (const [wait, n] of [[4_000, 2], [15_000, 3], [15_000, 4]]) {
    await page.clock.runFor(wait - 100);
    expect(await page.evaluate(() => globalThis.eval("wideIm.p2022.again>0")), "too soon for try " + n).toBe(true);
    expect(state.tried).toBe(n - 1);
    await page.clock.runFor(100);
    await reach(n);
  }
  // no more timers, and painting the same view again asks for nothing
  await page.clock.runFor(120_000);
  await page.evaluate(() => globalThis.eval("for(let n=0;n<30;n+=1)paint()"));
  expect(await page.evaluate(() => globalThis.eval("wideIm.p2022.again>0&&!wideIm.p2022.timer"))).toBe(true);
  expect(state.tried).toBe(4);
  await lookAt(page, -130, 900);
  await reach(5);
  // land that is no longer on screen is not asked for, though a try was still to come
  await closeOn(page, 1300, 900);
  await page.clock.runFor(60_000);
  expect(state.tried).toBe(5);
  // coming back to the very same view asks again, now and after every try there was used up
  await lookAt(page, -130, 900);
  await reach(6);
  for (const n of [7, 8, 9]) {
    await page.clock.runFor(15_000);
    await reach(n);
  }
  await page.clock.runFor(120_000);
  expect(state.tried).toBe(9);
  await closeOn(page, 1300, 900);
  await page.clock.runFor(100);
  state.good = true;
  await lookAt(page, -130, 900);
  await expect.poll(async () => { await page.clock.runFor(5); return redder(await colorAt(page, -120, 900)); }).toBe(true);
});

test("dragging the map during a wait asks for nothing until the wait is over", async ({ page }) => {
  const { state, reach } = await failing(page);
  await lookAt(page, -120, 900);
  await reach(1);
  for (let n = 1; n <= 20; n += 1) {
    await lookAt(page, -120 - n, 900);
    await page.clock.runFor(100);
  }
  expect(state.tried).toBe(1);
  await page.clock.runFor(2_000);
  await reach(2);
  await page.clock.runFor(1_000);
  expect(state.tried).toBe(2);
});

test("choosing another date ends the wait for land that failed", async ({ page }) => {
  const { state, reach } = await failing(page);
  await lookAt(page, -120, 900);
  await reach(1);
  const timer = await page.evaluate(() => {
    const w = globalThis.eval("window"), stop = w.clearTimeout, waiting = globalThis.eval("wideIm.p2022.timer");
    w.ended = [];
    w.clearTimeout = (id: number) => { w.ended.push(id); return stop.call(w, id); };
    return waiting;
  });
  expect(timer).toBeTruthy();
  await choose(page, "p1960");
  expect(await page.evaluate(() => globalThis.eval("window.ended"))).toContain(timer);
  expect(await page.evaluate(() => globalThis.eval("Object.keys(wideIm)"))).toEqual([]);
  await page.clock.runFor(120_000);
  expect(state.tried).toBe(1);
  // back on the first date, the land is asked for at once
  await choose(page, "dec");
  await lookAt(page, -120, 900);
  await reach(2);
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
  await expect(page.locator("#card .canopyHere")).toHaveText(`· canopy here: ~${feet[i] * 5} ft`);
  const none = await page.evaluate(all => globalThis.eval("K").findIndex((k: number, i: number) => k === 1 && !all[i]), [...feet]);
  expect(none).toBeGreaterThan(-1);
  await openTree(page, String(none));
  await expect(page.locator("#card .canopyHere")).toHaveText("· no height reading");
  // A spot where a pine was lost has no crown to give a height for.
  await openTree(page, "K.indexOf(6)");
  await expect(page.locator("#card .canopyHere")).toHaveCount(0);
});

test("the card still opens when the heights cannot be loaded, and the next one asks again", async ({ page }) => {
  let asked = 0;
  await page.route("**/tree-heights.json*", route => ++asked === 1 ? route.abort() : route.continue());
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card h3")).toBeVisible();
  await expect(page.locator("#card .canopyHere")).toHaveCount(0);
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card .canopyHere")).toContainText(/~\d+ ft/);
  expect(asked).toBe(2);
});

test("heights that never arrive are given up, and the next card asks again", async ({ page }) => {
  let asked = 0;
  await page.clock.install();
  await page.route("**/tree-heights.json*", route => ++asked === 1 ? undefined : route.continue());
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card .canopyHere")).toHaveText("· canopy here: …");
  await expect.poll(() => asked).toBe(1);
  await page.clock.fastForward(30_001);
  await expect(page.locator("#card .canopyHere")).toHaveCount(0);
  await openTree(page, "K.indexOf(1)");
  await expect(page.locator("#card .canopyHere")).toContainText(/~\d+ ft/);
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
  await expect(page.locator("#card .canopyHere")).toHaveCount(0);
  expect(asked).toBe(0);
  expect(faults).toEqual([]);
});

// ---- the same line in the sheet a phone opens for the whole card
const sheetLine = "#detailBody .canopyHere", cardLine = "#card .canopyHere";
const phoneCard = async (page: Page) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await openTree(page, "K.indexOf(1)");
};

test("More Details gives the height too, on the first card of a visit", async ({ page }) => {
  await phoneCard(page);
  await expect(page.locator(cardLine)).toContainText(/~\d+ ft/);
  await page.locator("#card .more").click();
  await expect(page.locator(sheetLine)).toHaveText((await page.locator(cardLine).textContent())!);
});

test("a height that arrives while More Details is open reaches the card as well", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>(done => { release = done; });
  await page.route("**/tree-heights.json*", async route => { await held; await route.continue(); });
  await phoneCard(page);
  await page.locator("#card .more").click();
  await expect(page.locator(sheetLine)).toHaveText("· canopy here: …");
  release();
  await expect(page.locator(sheetLine)).toContainText(/~\d+ ft/);
  await expect(page.locator(cardLine)).toContainText(/~\d+ ft/);
});

test("without heights neither the card nor More Details keeps the line", async ({ page }) => {
  let release = () => {};
  const held = new Promise<void>(done => { release = done; });
  await page.route("**/tree-heights.json*", async route => { await held; await route.abort(); });
  await phoneCard(page);
  await page.locator("#card .more").click();
  await expect(page.locator(sheetLine)).toHaveCount(1);
  release();
  await expect(page.locator(sheetLine)).toHaveCount(0);
  await expect(page.locator(cardLine)).toHaveCount(0);
  // and a sheet opened after the failure starts without it
  await page.locator("#backToPoint").click();
  await page.locator("#card .more").click();
  await expect(page.locator("#detailBody h3")).toBeVisible();
  await expect(page.locator(sheetLine)).toHaveCount(0);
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
  await expect(page.locator("#card .canopyHere")).toHaveCount(0);
});

// ---- large text on a phone draws the farm so small that the screen reaches past the last land photo
const NONE = [32, 38, 31];
// How many of the map's pixels are the plain background, and a mark of all of them and of those in the box around the farm.
const survey = (page: Page) => page.evaluate(none => {
  globalThis.eval("paint()");
  const [s, ox, oy, turn, q, pts] = globalThis.eval("[s,ox,oy,turn,window.devicePixelRatio||1,D.tracts.flatMap(t=>t.r.flat())]");
  const c = document.querySelector<HTMLCanvasElement>("#c")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
  const at = (pts as number[][]).map(([x, y]) => [(x * Math.cos(turn) - y * Math.sin(turn)) * s + ox, (x * Math.sin(turn) + y * Math.cos(turn)) * s + oy]);
  const xs = at.map(p => p[0] * q), ys = at.map(p => p[1] * q), box = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
  let plain = 0, all = 0, farm = 0;
  for (let y = 0, i = 0; y < c.height; y++) for (let x = 0; x < c.width; x++, i += 4) {
    const v = (d[i] << 16) + (d[i + 1] << 8) + d[i + 2];
    if (d[i] === none[0] && d[i + 1] === none[1] && d[i + 2] === none[2]) plain++;
    all = (Math.imul(all, 31) + v) | 0;
    if (x >= box[0] && x <= box[2] && y >= box[1] && y <= box[3]) farm = (Math.imul(farm, 31) + v) | 0;
  }
  return { plain, all, farm };
}, NONE);
// The same view drawn as it was before the photo's end faded out.
const unfaded = async (page: Page) => {
  await page.evaluate(() => globalThis.eval("if(typeof landEnd==='function'){window.faded=landEnd;landEnd=()=>{}}"));
  const got = await survey(page);
  await page.evaluate(() => globalThis.eval("if(window.faded)landEnd=window.faded"));
  return got;
};
const openSize = async (page: Page, width: number, height: number) => {
  test.skip(test.info().project.name !== "phone-390", "One browser is enough; the sizes are set inside the test.");
  await page.setViewportSize({ width, height });
  await prepare(page);
  await expect.poll(() => page.evaluate(() => globalThis.eval("wideNear()"))).toBe("p2022");
};

for (const [width, height] of [[268, 460], [201, 345]]) {
  test(`past the land photo the map fades to one tone and leaves the farm as it was, ${width} × ${height}`, async ({ page }) => {
    await openSize(page, width, height);
    await expect.poll(async () => (await survey(page)).plain).toBe(0);
    const now = await survey(page), before = await unfaded(page);
    expect(before.plain).toBeGreaterThan(0);
    expect(now.farm).toBe(before.farm);
    await page.evaluate(() => globalThis.eval("turnTo(35*Math.PI/180);wholeFarm();draw()"));
    expect((await unfaded(page)).plain).toBeGreaterThan(0);
    await expect.poll(async () => (await survey(page)).plain, "turned").toBe(0);
  });
}

test("where the land photo fills the screen, the map is as it was", async ({ page }) => {
  await openSize(page, 402, 690);
  await expect.poll(async () => (await survey(page)).plain).toBe(0);
  expect((await survey(page)).all).toBe((await unfaded(page)).all);
});

for (const how of ["has not loaded", "has failed"]) test(`the plain background shows while the land photo ${how}`, async ({ page }) => {
  test.skip(test.info().project.name !== "phone-390", "One browser is enough; the sizes are set inside the test.");
  await page.setViewportSize({ width: 201, height: 345 });
  let asked = 0;
  await prepare(page, undefined, () => page.route("**/photos/wide/**", route => { asked++; return how === "has failed" ? route.abort() : undefined; }));
  await expect.poll(() => asked).toBeGreaterThan(0);
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  expect((await survey(page)).plain).toBeGreaterThan(1000);
});
