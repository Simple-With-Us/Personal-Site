import { expect, test, type Page } from "@playwright/test";

// On a slow line the sharper pieces of a close view can wait half a minute.
// After three seconds the page says so with a small quiet cue.  The cue takes
// no tap, sits over no control, and leaves as soon as the last piece arrives.
// A failed piece keeps its own warning and Retry, with no cue.
//
// A name from the page's script: that script is a classic script, so its
// top-level names are in the page's global scope but not on window.

const SIZES = [[1375, 900], [390, 844], [568, 320]];
const CONTROLS = ["card", "ph", "phn", "photoState", "gpsFull", "zc", "tl", "msg", "ml", "full", "sc", "tp"];
const PLACED = ["tl", "zc", "ph", "card", "gpsFull", "ml", "full", "sc"];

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
    return { dec: flat("#324832"), jan: flat("#1e3c8c"), sharp: flat("#c81e1e") };
  });
  const fixtures = ["dec", "jan"].map((id) => ({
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
  await page.route("**/photos/base/jan*", (route) =>
    route.fulfill({ body: Buffer.from(pictures.jan, "base64"), contentType: "image/png" }));
}

// Hold every sharper January piece until released, and say when the first is asked for.
async function holdPieces(page: Page) {
  let release!: () => void;
  const gate = new Promise<void>((done) => { release = done; });
  let asked!: () => void;
  const requested = new Promise<void>((done) => { asked = done; });
  await page.route("**/photos/jan-2/*/*.webp", async (route) => {
    asked();
    await gate;
    // the page may have dropped the request by then
    try { await route.fallback(); } catch { /* already gone */ }
  });
  return {
    requested: Promise.race([requested, new Promise<null>((done) => setTimeout(() => done(null), 15_000))]),
    letThrough: () => { release(); },
  };
}

const closeView = (page: Page) => page.evaluate(() =>
  globalThis.eval("zoom(6 / s);ox=W/2-s*D.tracts[2].x;oy=Hh/2-s*D.tracts[2].y;paint()"));

// Every photo piece the page has asked for has arrived or failed.
const settled = (page: Page) => expect.poll(() => page.evaluate(
  () => globalThis.eval("Object.values(imgs).flat().every(t=>!t.u||!t.i||t.i.complete||t.failed)"),
), { timeout: 30_000 }).toBe(true);

// What the cue covers, and what a tap on it would reach.
// The first January photo and the other pieces have arrived; the held ones are still on their way.
const baseSettled = (page: Page) => expect.poll(() => page.evaluate(
  () => globalThis.eval("Object.values(imgs).flat().every(t=>!t.u||t.u.includes('jan-2/')||!t.i||t.i.complete||t.failed)"),
), { timeout: 30_000 }).toBe(true);

function cueBox(page: Page) {
  return page.evaluate((ids: string[]) => {
    const cue = document.getElementById("detailCue")!;
    const r = cue.getBoundingClientRect();
    const map = document.getElementById("map")!.getBoundingClientRect();
    const over = ids.filter((id) => {
      const e = document.getElementById(id)!, b = e.getBoundingClientRect();
      return e.offsetWidth && e.offsetHeight && getComputedStyle(e).visibility === "visible" &&
        r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top;
    });
    const reach = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return {
      over,
      inside: r.left >= map.left && r.right <= map.right && r.top >= map.top && r.bottom <= map.bottom,
      reach: reach === cue ? "cue" : "through",
      text: cue.textContent,
    };
  }, CONTROLS);
}

// Where the page's parts are, so a cue can be shown to move nothing.
const placed = (page: Page) => page.evaluate((ids: string[]) => Object.fromEntries(
  ids.map((id) => {
    const r = document.getElementById(id)!.getBoundingClientRect();
    return [id, [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)]];
  })), PLACED);

function photoPicker(page: Page) {
  return page.locator('#ph select[data-s="photo"]');
}

async function pick(page: Page, id: string) {
  await photoPicker(page).selectOption(id);
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
}

// The page's clock stops here, so three seconds are three seconds however busy the computer is.
// Pictures still arrive while it stands.  Only the page's own timers and frames wait for tick().
const stopClock = async (page: Page) => page.clock.pauseAt(await page.evaluate(() => Date.now()) + 60_000);
const tick = (page: Page, ms: number) => page.clock.runFor(ms);

async function openJanuary(page: Page, width: number, height: number) {
  await page.clock.install();
  await installLayers(page);
  await page.setViewportSize({ width, height });
  await page.goto("/#photo=jan");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
}

test.describe("Loading detail cue", () => {
  // the sizes are set inside each test, so one browser is enough
  test.beforeEach(() => {
    test.skip(test.info().project.name !== "desktop", "One browser is enough; the sizes are set inside the test.");
  });

  for (const [width, height] of SIZES) {
    test(`the cue names a long wait for close-up pieces and leaves when they arrive, ${width}x${height}`, async ({ page }) => {
      await openJanuary(page, width, height);
      const hold = await holdPieces(page);
      const cue = page.locator("#detailCue");
      await stopClock(page);
      await closeView(page);
      expect(await hold.requested, "the close view asks for sharper January pieces").not.toBeNull();

      // Nothing is said for the first three seconds.
      await tick(page, 2900);
      await expect(cue).toBeHidden();
      const before = await placed(page);

      // Then the cue comes, over nothing, and nothing on the page moves.
      await tick(page, 200);
      await expect(cue).toBeVisible();
      await expect(cue).toHaveText("Loading detail…");
      const box = await cueBox(page);
      expect(box.over, "the cue covers no control").toEqual([]);
      expect(box.inside, "the cue stays inside the map").toBe(true);
      expect(box.reach, "a tap on the cue goes through to the map").toBe("through");
      expect(await placed(page), "nothing moves when the cue comes").toEqual(before);
      await baseSettled(page);
      await expect(cue).toBeVisible();

      // A message that comes up keeps its place, and the cue stays clear of it.
      await page.evaluate(() => { globalThis.eval("say")("A message for the test.", 1500); });
      await expect(page.locator("#msg")).toBeVisible();
      await expect(cue).toBeVisible();
      expect((await cueBox(page)).over, "the cue covers no control while a message is up").toEqual([]);
      await tick(page, 1600);
      await expect(page.locator("#msg")).toBeHidden();
      await expect(cue).toBeVisible();
      expect((await cueBox(page)).over, "the cue covers no control after the message goes").toEqual([]);

      // A tall card can take the cue's place.  The cue moves or leaves at once, and is back after the card closes.
      const besideCard = await page.evaluate(() => globalThis.eval(
        "openCard('<h3>A Card for the Test</h3>'+'<p>A line of text.</p>'.repeat(30));!$('detailCue').hidden"));
      if (besideCard) expect((await cueBox(page)).over, "the cue covers no part of a card").toEqual([]);
      await page.evaluate(() => { globalThis.eval("closeCard()"); });
      await tick(page, 3200);
      await expect(cue).toBeVisible();

      // Painting the map again leaves the cue where it is, and does not even look for a place:  nothing around it has moved.
      expect(await page.evaluate(() => globalThis.eval(`(()=>{
        const cue=$('detailCue'),seen=new MutationObserver(()=>{}),place=placeCue;let looked=0;seen.observe(cue,{attributes:true});
        placeCue=()=>{looked++;place()};
        for(let n=0;n<30;n++)paint();
        placeCue=place;
        return {changed:seen.takeRecords().length,looked}})()`))).toEqual({ changed: 0, looked: 0 });

      // A paper copy never says that detail is loading.
      await page.emulateMedia({ media: "print" });
      await expect(cue).toBeHidden();
      await page.emulateMedia({ media: null });
      await expect(cue).toBeVisible();

      // The last piece arrives and the cue goes.
      await page.clock.resume();
      hold.letThrough();
      await settled(page);
      await expect(cue).toBeHidden();
    });

    test(`a new date waits its own three seconds, ${width}x${height}`, async ({ page }) => {
      await openJanuary(page, width, height);
      const hold = await holdPieces(page);
      const cue = page.locator("#detailCue");
      await stopClock(page);
      await closeView(page);
      expect(await hold.requested, "the close view asks for sharper January pieces").not.toBeNull();
      await tick(page, 3100);
      await expect(cue).toBeVisible();

      // Another date has no sharper pieces to wait for, and the cue goes at once.  It goes with the choice itself, before
      // any painting:  a photo the browser still has can be ready by the first paint, with close-up pieces of its own to wait for.
      expect(await page.evaluate(() => globalThis.eval("setPhoto('dec');({hidden:$('detailCue').hidden,waiting:cueTimer>0})")))
        .toEqual({ hidden: true, waiting: false });
      await page.clock.resume();
      await pick(page, "dec");
      await expect(cue).toBeHidden();

      // Back on January the pieces are asked for again, and the wait starts over.
      await stopClock(page);
      await photoPicker(page).selectOption("jan");
      await expect.poll(async () => { await tick(page, 16); return page.evaluate(() => globalThis.eval("cueTimer>0")); }).toBe(true);
      await tick(page, 2500);
      await expect(cue).toBeHidden();
      await tick(page, 600);
      await expect(cue).toBeVisible();
      await page.clock.resume();
      hold.letThrough();
      await settled(page);
      await expect(cue).toBeHidden();
    });

    test(`a failed piece keeps its warning and Retry, with no cue, ${width}x${height}`, async ({ page }) => {
      await openJanuary(page, width, height);
      const cue = page.locator("#detailCue");
      await page.route("**/photos/jan-2/*/*.webp", (route) => route.abort(), { times: 1 });
      await closeView(page);
      await expect(page.locator("#photoMessage")).toHaveText("Some photo detail is missing.");
      await settled(page);

      // A failed piece waits for Retry, not for the line, so no cue names a wait.
      await page.clock.fastForward(3400);
      await expect(cue).toBeHidden();
      await expect(page.locator("#retryLabel")).toHaveText("Retry Photo");

      // Retry asks for that piece again, and the warning goes as before.
      await page.locator("#retryPhoto").click();
      await expect(page.locator("#photoState")).toBeHidden();
      await settled(page);
      await expect(cue).toBeHidden();
    });
  }
});
