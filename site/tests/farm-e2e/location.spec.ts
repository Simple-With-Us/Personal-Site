import { expect, test, type Page } from "@playwright/test";

type MockFix = { age?: number; accuracy?: number; outside?: boolean; invalidCoordinate?: boolean };
type Watch = { ok: (position: unknown) => void; fail: (error: { code: number }) => void };
type MockLocation = {
  watches: Watch[];
  cleared: number[];
  fix: (id: number, values?: MockFix) => void;
  error: (id: number, code: number) => void;
  deny: () => void;
  grant: () => void;
};
declare global { interface Window { locationTest: MockLocation } }

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
  await page.clock.pauseAt(new Date("2025-01-01T00:01:00Z"));
  await page.addInitScript(() => {
    const watches: Watch[] = [], cleared: number[] = [];
    const permission = Object.assign(new EventTarget(), { state: "granted" });
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => permission } });
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: {
      watchPosition(ok: Watch["ok"], fail: Watch["fail"]) {
        watches.push({ ok, fail });
        return watches.length - 1; // Zero is a valid watch identifier.
      },
      clearWatch(id: number) { cleared.push(id); },
    } });
    window.locationTest = {
      watches, cleared,
      fix(id, { age = 0, accuracy = 8, outside = false, invalidCoordinate = false } = {}) {
        const [latitude, longitude] = globalThis.eval(outside
          ? "toLL(ALLB[2]+100,ALLB[3]+100)" : "toLL(D.tracts[0].x,D.tracts[0].y)");
        watches[id].ok({ timestamp: Date.now()-age, coords: { latitude: invalidCoordinate ? NaN : latitude, longitude, accuracy } });
      },
      error(id, code) { watches[id].fail({ code }); },
      deny() { permission.state = "denied"; permission.dispatchEvent(new Event("change")); },
      grant() { permission.state = "granted"; permission.dispatchEvent(new Event("change")); },
    };
  });
  await page.goto("/");
});

async function fix(page: Page, id: number, values: MockFix = {}) {
  await page.evaluate(({ id, values }) => window.locationTest.fix(id, values), { id, values });
}
async function marker(page: Page) {
  return page.evaluate(() => globalThis.eval("gps && ({accuracy:gps.acc,last:gps.last})"));
}

test("an already visible fix stays out of Share and navigation after a manual zoom", async ({page}) => {
  const button = page.locator("#zg");
  const home = page.locator("#zf");
  const zoomToDot = () => page.evaluate(() => globalThis.eval("zoom(12,sx(gps.x),sy(gps.y))"));
  async function checkPrivate() {
    await page.locator("#share").click();
    const url = new URL(await page.locator("#shareLink").inputValue());
    expect(new URLSearchParams(url.hash.slice(1)).has("view")).toBe(false);
    await expect(page.locator("#shareNote")).toContainText("without your map center or zoom");
    await page.locator("#closeShare").click();
  }
  await home.click();
  await button.click();
  await fix(page, 0);
  expect(await page.evaluate(() => globalThis.eval("home!==null&&gps!==null"))).toBe(true);
  await zoomToDot();
  await checkPrivate();
  await home.click();
  await zoomToDot();
  await checkPrivate();
  await button.click();
  await page.locator("#ph [data-s=photo]").selectOption("feb");
  await checkPrivate();
  for (const step of [0,-1,1]) {
    if (step === -1) await page.goBack();
    if (step === 1) await page.goForward();
    await expect(page.locator("#ph [data-s=photo]")).toHaveValue(step === -1 ? "dec" : "feb");
    expect(await page.evaluate(() => [location.hash,history.state?.farmView].some(value =>
      new URLSearchParams((value || "").slice(1)).has("view")))).toBe(false);
  }
  await checkPrivate();
  await home.click();
  await page.evaluate(() => globalThis.eval("zoom(2)"));
  await page.locator("#share").click();
  expect(await page.locator("#shareLink").inputValue()).toContain("view=");
});

test("precision, tract labels and full-screen controls remain distinct", async ({page}) => {
  const button = page.getByRole("button", { name: "My Location" });
  await button.click();
  await fix(page, 0, {accuracy: 80});
  const summary = page.locator("#gpsStatus");
  await expect(summary).toContainText("estimated radius 262 ft");
  await expect(summary).toContainText("approximate");
  await expect(summary).toContainText("Tract 1");
  await page.locator("#full").click();
  await expect(page.locator("#gpsFull")).toBeVisible();
  expect(await button.evaluate(b => b.scrollWidth <= b.clientWidth)).toBe(true);
  await page.clock.fastForward(1);
  await fix(page, 0, {accuracy: 5});
  await expect(summary).not.toContainText("approximate");
  await button.click();
  await expect(page.locator("#gpsFull")).toBeHidden();
  await expect(page.locator("#ann")).toHaveText("Location stopped.");
  await expect(summary).toBeHidden();
});

test("a growing full-screen location label avoids tracts without moving a manually framed map", async ({page}) => {
  await page.setViewportSize({width: 900, height: 768});
  // Let the resize observer redraw the canvas under the paused GPS clock.
  await page.clock.runFor(50);
  await expect.poll(() => page.evaluate(() => globalThis.eval("W === map.clientWidth && Hh === map.clientHeight"))).toBe(true);
  await page.locator("#full").click();
  await page.locator("#zf").click();
  await page.locator("#zg").click();
  await fix(page, 0);
  // Place a label under the status in the synthetic farm, then lengthen the status.
  await page.evaluate(() => {
    const rect = document.getElementById("gpsFull")!.getBoundingClientRect();
    const box = document.getElementById("c")!.getBoundingClientRect();
    const t = globalThis.eval("D.tracts[0]");
    t.x = (rect.left + 30 - box.left - globalThis.eval("ox")) / globalThis.eval("s");
    t.y = (rect.top + 10 - box.top - globalThis.eval("oy")) / globalThis.eval("s");
  });
  await page.clock.runFor(1);
  await fix(page, 0, {accuracy: 90});
  await page.clock.runFor(64);
  expect(await page.evaluate(() => {
    const r = document.getElementById("gpsFull")!.getBoundingClientRect();
    const b = document.getElementById("c")!.getBoundingClientRect();
    const x = b.left + globalThis.eval("sx(D.tracts[0].x)");
    const y = b.top + globalThis.eval("sy(D.tracts[0].y)");
    return x < r.left-30 || x > r.right+27 || y < r.top-6 || y > r.bottom+15;
  })).toBe(true);
  await page.locator("#c").press("+");
  const frame = () => page.evaluate(() => globalThis.eval("[s,ox,oy]"));
  const manual = await frame();
  await page.evaluate(() => window.locationTest.deny());
  await page.clock.runFor(64);
  expect(await frame()).toEqual(manual);
});

test("fix age changes without callbacks and expiry clears the marker", async ({page}) => {
  await page.locator("#zg").click();
  await fix(page, 0, {accuracy: 0});
  await expect(page.locator("#gpsStatus")).toContainText("Current location · estimated radius 0 ft");
  expect(await marker(page)).toEqual({accuracy: 0, last: false});
  await page.clock.runFor(5000);
  await expect(page.locator("#gpsStatus")).toContainText("Current location");
  await page.clock.runFor(1);
  await expect(page.locator("#gpsStatus")).toContainText("Recent location");
  await page.clock.runFor(10000);
  expect(await marker(page)).toEqual({accuracy: 0, last: true});
  await page.clock.runFor(14999);
  expect(await marker(page)).toBeNull();
  await expect(page.locator("#gpsStatus")).toContainText("expired");
  await fix(page, 0);
  await expect(page.locator("#gpsStatus")).toContainText("estimated radius 26 ft");
});

test("rejects malformed, future and out-of-order fixes and recovers after temporary failure", async ({page}) => {
  await page.locator("#zg").click();
  for (const invalid of [{accuracy: -1}, {accuracy: Infinity}, {age: -1001}, {invalidCoordinate: true}, {age: 31000}]) {
    await fix(page, 0, invalid);
    expect(await marker(page)).toBeNull();
  }
  await page.clock.runFor(20000);
  await expect(page.locator("#gpsStatus")).toHaveText("Still looking for your location…");
  await fix(page, 0, {accuracy: 2});
  await page.clock.runFor(10);
  await fix(page, 0, {age: 11, accuracy: 99});
  expect(await marker(page)).toEqual({accuracy: 2, last: false});
  await page.evaluate(() => window.locationTest.error(0, 3));
  expect(await marker(page)).toBeNull();
  await expect(page.locator("#gpsStatus")).toContainText("timed out");
  await fix(page, 0, {outside: true});
  await expect(page.locator("#gpsStatus")).toContainText("outside mapped tract bounds");
  await page.evaluate(() => window.locationTest.error(0, 2));
  expect(await marker(page)).toBeNull();
  await page.clock.runFor(1);
  await fix(page, 0);
  await expect(page.locator("#gpsStatus")).toContainText("Current location");
});

test("off/on callbacks, permission revocation and foreground resumption are isolated", async ({page}) => {
  const button = page.locator("#zg");
  await button.click();
  await fix(page, 0);
  await button.click();
  await button.click();
  await fix(page, 0);
  await page.evaluate(() => window.locationTest.error(0, 1));
  expect(await marker(page)).toBeNull();
  await expect(button).toHaveAttribute("aria-pressed", "true");
  await fix(page, 1);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  expect(await marker(page)).toBeNull();
  await page.clock.runFor(10000);
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await fix(page, 1);
  await fix(page, 2, {age: 500});
  expect(await marker(page)).toBeNull();
  await fix(page, 2);
  expect(await marker(page)).toEqual({accuracy: 8, last: false});
  await page.evaluate(() => window.locationTest.deny());
  expect(await marker(page)).toBeNull();
  await fix(page, 2);
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#gpsStatus")).toContainText("blocked");
  expect(await page.evaluate(() => [window.locationTest.cleared, window.locationTest.watches.length])).toEqual([[0,1,2],3]);
  await page.evaluate(() => window.locationTest.grant());
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await fix(page, 3);
  expect(await marker(page)).toEqual({accuracy: 8, last: false});
});

test("a location warning leaves the selected tract and return button in reach", async ({page}) => {
  await page.setViewportSize({width:320, height:568});
  await page.clock.resume();
  await page.locator("#zg").click();
  await page.evaluate(() => window.locationTest.error(0, 1));
  await expect(page.locator("#gpsStatus")).toContainText("blocked");
  await page.locator("#t-tracts").click();
  const row = page.locator('#p-tracts tr[data-i="2"]');
  await row.click();
  await expect(page.locator("#tractList")).toBeInViewport({ratio:1});
  await expect(page.locator("#td h2")).toBeInViewport({ratio:1});
  await expect(page.locator("#gpsStatus")).toBeInViewport({ratio:1});
  await expect(page.locator("#zf")).toBeInViewport({ratio:1});
  await page.locator("#tractList").click();
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
});

test("location updates preserve measurement vertices, camera and reachable controls", async ({page}) => {
  await page.locator("#zm").click();
  await page.evaluate(() => globalThis.eval("meas.push([1,1],[2,1],[2,2]);measText();"));
  await page.locator("#zg").click();
  const camera = await page.evaluate(() => globalThis.eval("ox+=25;[ox,oy,s]"));
  await fix(page, 0);
  await page.clock.runFor(30000);
  await expect(page.locator("#msg")).toContainText("area if closed");
  expect(await page.evaluate(() => globalThis.eval("[ox,oy,s]"))).toEqual(camera);
  await page.locator("#mu").click();
  expect(await page.evaluate(() => globalThis.eval("meas.length"))).toBe(2);
  await page.locator("#md").click();
  await expect(page.locator("#zm")).toHaveAttribute("aria-pressed", "false");
});

test("tab visibility pauses the watch and a browser denial leaves location off", async ({page}) => {
  const button = page.locator("#zg");
  await button.click();
  await fix(page, 0);
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable: true, value: true});
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pagehide"));
  });
  expect(await marker(page)).toBeNull();
  await page.evaluate(() => {
    Object.defineProperty(document, "hidden", {configurable: true, value: false});
    document.dispatchEvent(new Event("visibilitychange"));
    window.dispatchEvent(new Event("pageshow"));
  });
  await page.evaluate(() => window.locationTest.error(1, 1));
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#gpsStatus")).toContainText("blocked");
  expect(await page.evaluate(() => window.locationTest.cleared)).toEqual([0,1]);
});

test("browsing during first acquisition keeps the camera and compact controls accessible", async ({page}) => {
  const camera = await page.evaluate(() => globalThis.eval("s*=4;ox-=W*4;oy-=Hh*4;home=null;draw();[ox,oy,s]"));
  await page.locator("#zg").click();
  await page.locator("#t-help").click();
  await fix(page, 0);
  expect(await page.evaluate(() => globalThis.eval("[ox,oy,s]"))).toEqual(camera);
  await page.locator("#full").click();
  await expect(page.locator("#gpsFull")).toContainText("estimated radius 26 ft");
  const reachable = await page.locator("#zg").evaluate(button => {
    const r=button.getBoundingClientRect();
    return button.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  });
  expect(reachable).toBe(true);
  await page.locator("#zm").click();
  await expect(page.locator("#md")).toBeVisible();
  await page.locator("#md").click();
});
