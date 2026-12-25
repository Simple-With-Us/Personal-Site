import { expect, test, type Page } from "@playwright/test";

// January 2022 has a sharper photo laid over its first one.  The pieces of
// that sharper photo are asked for only at a close view, and they can come
// late or fail.  While one is delayed or missing the first January photo must
// stay readable, and a piece that arrives after another date was picked must
// never show over that date.  Each date here is one flat color, so the canvas
// itself says which photo is on the map:  December green, February brown, the
// first January photo blue and its sharper pieces red.
//
// A name from the page's script: that script is a classic script, so its
// top-level names are in the page's global scope but not on window.

const SIZES = [[1375, 900], [390, 844]];

async function installLayers(page: Page) {
  const pictures = await page.evaluate(() => {
    const flat = (fill: string) => {
      const canvas = document.createElement("canvas");
      canvas.width = canvas.height = 64;
      const pen = canvas.getContext("2d")!;
      pen.fillStyle = fill;
      pen.fillRect(0, 0, 64, 64);
      return canvas.toDataURL("image/png").split(",")[1];
    };
    return { dec: flat("#324832"), feb: flat("#78501e"), jan: flat("#1e3c8c"), sharp: flat("#c81e1e") };
  });
  const fixtures = ["dec", "feb", "jan"].map((id) => ({
    id, name: id,
    overview: { src: "photos/base/" + id + ".webp", w: 2016, h: 1880 },
    tiles: Array.from({ length: 64 }, (_, n) => ({
      x: (n % 8) * 252, y: Math.floor(n / 8) * 235, w: 252, h: 235,
      src: "photos/base/" + id + "-" + n + ".jpg",
    })),
  }));
  await page.route("**/farm-data.js", async (route) => {
    const response = await route.fetch();
    const body = await response.text() + "\nwindow.FARM_DATA.photos=" +
      JSON.stringify(fixtures) + ";\nwindow.FARM_DATA.sharp={jan:window.FARM_DATA.sharp.jan};";
    await route.fulfill({ response, body });
  });
  // the first picture of the sharper photo is the same January photo, only smaller
  await page.route("**/photos/jan-2/o.webp", (route) =>
    route.fulfill({ body: Buffer.from(pictures.jan, "base64"), contentType: "image/png" }));
  await page.route("**/photos/jan-2/*/*.webp", (route) =>
    route.fulfill({ body: Buffer.from(pictures.sharp, "base64"), contentType: "image/png" }));
  await page.route("**/photos/base/dec*", (route) =>
    route.fulfill({ body: Buffer.from(pictures.dec, "base64"), contentType: "image/png" }));
  await page.route("**/photos/base/feb*", (route) =>
    route.fulfill({ body: Buffer.from(pictures.feb, "base64"), contentType: "image/png" }));
  await page.route("**/photos/base/jan*", (route) =>
    route.fulfill({ body: Buffer.from(pictures.jan, "base64"), contentType: "image/png" }));
}

// Hold the next sharper January piece, and later let it through whole or cut it off.
async function holdNextPiece(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((done) => { release = done; });
  let finish!: () => void;
  const answered = new Promise<void>((done) => { finish = done; });
  let first = true;
  let held = "";
  await page.route("**/photos/jan-2/*/*.webp", async (route) => {
    if (!first) return route.fallback();
    first = false;
    held = new URL(route.request().url()).pathname.split('/').pop()!;
    await gate;
    // the page may have dropped the request by now, which is the point of the test
    try { if (cut) await route.abort(); else await route.fallback(); } catch { /* already gone */ } finally { finish(); }
  });
  let cut = false;
  return {
    held: () => held,
    letThrough: () => { release(); return answered; },
    cutOff: () => { cut = true; release(); return answered; },
  };
}

// The share of the canvas that each photo's color covers.  Over several frames it is the frame with the most January in it.
async function hues(page: Page, frames = 1) {
  return page.evaluate(async (frames) => {
   const read = () => {
    const canvas = document.querySelector("#c") as HTMLCanvasElement;
    const pen = canvas.getContext("2d", { willReadFrequently: true })!;
    const data = pen.getImageData(0, 0, canvas.width, canvas.height).data;
    const known = [[50, 72, 50], [120, 80, 30], [30, 60, 140], [200, 30, 30]];
    const count = [0, 0, 0, 0];
    let other = 0;
    for (let i = 0; i < data.length; i += 16) {
      let best = -1;
      let least = 3 * 40 * 40;
      for (let k = 0; k < 4; k += 1) {
        const gap = (data[i] - known[k][0]) ** 2 + (data[i + 1] - known[k][1]) ** 2 + (data[i + 2] - known[k][2]) ** 2;
        if (gap < least) { least = gap; best = k; }
      }
      if (best < 0 || data[i + 3] < 250) other += 1;
      else count[best] += 1;
    }
    const total = other + count.reduce((a, b) => a + b, 0);
    return { dec: count[0] / total, feb: count[1] / total, jan: count[2] / total, sharp: count[3] / total, other: other / total };
   };
   let worst = read();
   for (let n = 1; n < frames; n += 1) {
     await new Promise((next) => requestAnimationFrame(next));
     const now = read();
     if (now.jan + now.sharp > worst.jan + worst.sharp) worst = now;
   }
   return worst;
  }, frames);
}

const onlyDec = (h: Awaited<ReturnType<typeof hues>>) => h.dec >= 0.985 && h.jan <= 0.005 && h.sharp === 0 && h.feb === 0;
// The sharper pieces of January are large on the screen, so at this view either
// January color can cover most of the map.  Readable means the whole map is one
// of them, with no hole and nothing of another date.
const janBase = (h: Awaited<ReturnType<typeof hues>>) => h.jan + h.sharp >= 0.98 && h.dec <= 0.005 && h.feb === 0 && h.other <= 0.02;
const janSharp = (h: Awaited<ReturnType<typeof hues>>) => h.sharp >= 0.3 && h.dec <= 0.005 && h.feb === 0 && h.other <= 0.02;

// Every photo piece the page has asked for has arrived or failed, except a held one.
const settled = (page: Page, except = "") => expect.poll(() => page.evaluate(
  (code) => globalThis.eval(code),
  "Object.values(imgs).flat().every(t=>!t.u||!t.i||t.i.complete||t.failed" + (except ? "||t.u.includes(" + JSON.stringify(except) + ")" : "") + ")",
), { timeout: 30_000 }).toBe(true);

// The page fades between photos, so a color is waited for, not read once.
const until = (check: () => Promise<boolean>, message: string) =>
  expect.poll(check, { message, timeout: 20_000 }).toBe(true);

function photoPicker(page: Page) {
  return page.locator('#ph select[data-s="photo"]');
}

async function pick(page: Page, id: string) {
  await photoPicker(page).selectOption(id);
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
}

const camera = (page: Page) => page.evaluate(() => globalThis.eval("[W,Hh,s,ox,oy]"));

test.describe("January close-ups across date changes", () => {
  // the sizes are set inside each test, so one browser is enough
  test.beforeEach(() => {
    test.skip(test.info().project.name !== "desktop", "One browser is enough; the sizes are set inside the test.");
  });

for (const [width, height] of SIZES) {
  test(`a sharper January piece that arrives late shows over no other date, ${width}x${height}`, async ({ page }) => {
    await installLayers(page);
    await page.setViewportSize({ width, height });
    await page.goto("/#photo=jan");
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
    await page.evaluate(() => globalThis.eval("photoOnly")());
    const hold = await holdNextPiece(page);
    await page.evaluate(() => globalThis.eval("zoom(6 / s);ox=W/2-s*D.tracts[2].x;oy=Hh/2-s*D.tracts[2].y;paint()"));
    await expect.poll(hold.held, { message: "the close view asks for a sharper January piece", timeout: 15_000 }).not.toBe("");
    await settled(page, hold.held());
    const start = await camera(page);
    await expect(page.locator("#photoState")).toBeHidden();
    await until(async () => janBase(await hues(page)), "the first January photo shows while a sharper piece is delayed");

    // December takes the map first.  Only then is the delayed January piece let through.
    await pick(page, "dec");
    await until(async () => onlyDec(await hues(page)), "December fills the map");
    await hold.letThrough();
    await settled(page);
    const late = await hues(page, 60);
    expect(late.sharp, "no sharper January pixel over December: " + JSON.stringify(late)).toBe(0);
    expect(late.jan, "no first January photo over December: " + JSON.stringify(late)).toBeLessThan(0.005);

    // Back on January the piece is asked for again and drawn over its own date,
    // and the same holds through two more rounds with the overlay turned on and off.
    for (let round = 0; round < 3; round += 1) {
      await pick(page, "jan");
      await expect(page.locator("#photoState")).toBeHidden();
      await until(async () => janSharp(await hues(page)), `January shows its sharper piece, round ${round + 1}`);
      expect(await camera(page), "the map does not move").toEqual(start);
      await page.evaluate(() => { globalThis.eval("photoOnly")(); globalThis.eval("photoOnly")(); });
      await pick(page, "dec");
      await until(async () => onlyDec(await hues(page)), `December fills the map again, round ${round + 1}`);
    }
    expect(await camera(page), "the map does not move").toEqual(start);
  });

  test(`a missing sharper January piece leaves the first photo readable, ${width}x${height}`, async ({ page }) => {
    await installLayers(page);
    await page.setViewportSize({ width, height });
    await page.goto("/#photo=jan");
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
    await page.evaluate(() => globalThis.eval("photoOnly")());
    await page.route("**/photos/jan-2/*/*.webp", (route) => route.abort(), { times: 1 });
    await page.evaluate(() => globalThis.eval("zoom(6 / s);ox=W/2-s*D.tracts[2].x;oy=Hh/2-s*D.tracts[2].y;paint()"));
    await expect(page.locator("#photoMessage")).toHaveText("Some photo detail is missing.");
    await settled(page);
    const start = await camera(page);
    await until(async () => janBase(await hues(page)), "the first January photo shows where a piece is missing");

    // December carries no word of January's missing piece, and January is asked for again whole.
    await pick(page, "dec");
    await expect(page.locator("#photoState")).toBeHidden();
    await until(async () => onlyDec(await hues(page)), "December fills the map");
    await pick(page, "feb");
    await expect(page.locator("#photoState")).toBeHidden();
    await until(async () => { const h = await hues(page); return h.feb >= 0.985 && h.jan <= 0.005 && h.sharp === 0; }, "February fills the map");
    await pick(page, "jan");
    await settled(page);
    await expect(page.locator("#photoState")).toBeHidden();
    await until(async () => janSharp(await hues(page)), "January comes back with its sharper piece");
    expect(await camera(page), "the map does not move").toEqual(start);
  });
}
});
