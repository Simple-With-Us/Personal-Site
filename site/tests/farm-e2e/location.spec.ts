import { expect, test, type Page } from "@playwright/test";

type MockFix = { age?: number; accuracy?: number; outside?: boolean; invalidCoordinate?: boolean };
type Watch = { ok: (position: unknown) => void; fail: (error: unknown) => void; options: PositionOptions };
type MockLocation = {
  watches: Watch[];
  cleared: number[];
  fix: (id: number, values?: MockFix) => void;
  error: (id: number, code: number) => void;
  deny: () => void;
  grant: () => void;
  answer: (state: string) => void;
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
      watchPosition(ok: Watch["ok"], fail: Watch["fail"], options: PositionOptions) {
        watches.push({ ok, fail, options });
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
      // what the browser says when it is first asked, with no change afterwards
      answer(state) { permission.state = state; },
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

test("the GPS readout follows both sides of the corrected Tract 5 corner", async ({ page }) => {
  await page.locator("#zg").click();
  for (const [x, y, expected] of [[367, 1214, "Tract 5 on map"], [371, 1217, "outside tract outlines"]] as const) {
    // Both locations fall on the opposite side of the former outline.
    await page.evaluate(({ x, y }) => {
      const [latitude, longitude] = globalThis.eval("toLL")(x, y);
      window.locationTest.watches[0].ok({ timestamp: Date.now(), coords: { latitude, longitude, accuracy: 1 } });
    }, { x, y });
    await expect(page.locator("#gpsStatus")).toContainText(expected);
    await page.clock.runFor(1000);
  }
});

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

test("denial before the first fix keeps a public view and denial after an outside fix keeps it private", async ({page}) => {
  const button = page.locator("#zg");
  async function sharedView() {
    await page.locator("#share").click();
    const url = new URL(await page.locator("#shareLink").inputValue());
    await page.locator("#closeShare").click();
    return new URLSearchParams(url.hash.slice(1)).get("view");
  }
  await page.locator("#c").press("+");
  const publicView = await sharedView();
  expect(publicView).not.toBeNull();
  await button.click();
  expect(await sharedView()).toBeNull();
  await fix(page, 0, { invalidCoordinate: true });
  await page.evaluate(() => window.locationTest.error(0, 1));
  expect(await sharedView()).toBe(publicView);

  await button.click();
  await fix(page, 1, { outside: true });
  expect(await marker(page)).not.toBeNull();
  await page.evaluate(() => window.locationTest.error(1, 2));
  expect(await marker(page)).toBeNull();
  expect(await sharedView()).toBeNull();
  await page.evaluate(() => window.locationTest.deny());
  await expect(button).toHaveAttribute("aria-pressed", "false");
  expect(await sharedView()).toBeNull();
  await page.evaluate(() => window.locationTest.grant());
  await button.click();
  await button.click();
  expect(await sharedView()).toBeNull();
  await page.locator("#zf").click();
  await page.locator("#c").press("+");
  expect(await sharedView()).not.toBeNull();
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

async function rollClockBack(page: Page) {
  const now = await page.evaluate(() => Date.now());
  await page.clock.setSystemTime(new Date(now - 120_000));
}

test("a rollback without callbacks does not extend an existing fix lifetime", async ({page}) => {
  await page.locator("#zg").click();
  await fix(page, 0, { age: 1000 });
  await rollClockBack(page);
  await page.clock.runFor(4001);
  await expect(page.locator("#gpsStatus")).toContainText("Recent location");
  await page.clock.runFor(10000);
  await expect(page.locator("#gpsStatus")).toContainText("Last location");
  await page.clock.runFor(14998);
  expect(await marker(page)).toEqual({ accuracy: 8, last: true });
  await page.clock.runFor(1);
  expect(await marker(page)).toBeNull();
  await expect(page.locator("#gpsStatus")).toContainText("expired");
});

test("a rollback while acquiring replaces the watch and excludes callbacks from both older sessions", async ({page}) => {
  await page.locator("#zg").click();
  await rollClockBack(page);
  await fix(page, 0);
  expect(await page.evaluate(() => [
    window.locationTest.cleared, window.locationTest.watches[1].options.maximumAge,
  ])).toEqual([[0], 0]);
  await fix(page, 0);
  await fix(page, 1, { age: 1 });
  expect(await marker(page)).toBeNull();
  await fix(page, 1, { accuracy: 18 });
  expect(await marker(page)).toEqual({ accuracy: 18, last: false });

  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await rollClockBack(page);
  await page.evaluate(() => window.dispatchEvent(new Event("pageshow")));
  await fix(page, 0);
  await fix(page, 1);
  await fix(page, 2, { age: 1 });
  expect(await marker(page)).toBeNull();
  await fix(page, 2, { accuracy: 24 });
  expect(await marker(page)).toEqual({ accuracy: 24, last: false });

  await rollClockBack(page);
  await fix(page, 2);
  await fix(page, 3, { age: 1 });
  expect(await marker(page)).toBeNull();
  await fix(page, 3, { accuracy: 30 });
  await fix(page, 3, { accuracy: 90 });
  expect(await marker(page)).toEqual({ accuracy: 30, last: false });
  expect(await page.evaluate(() => window.locationTest.cleared)).toEqual([0, 1, 2]);
});

test("malformed position objects leave the first fix and the public camera untouched", async ({page}) => {
  await page.locator("#zg").click();
  const result = await page.evaluate(() => {
    const {ok} = window.locationTest.watches[0];
    const valid = {latitude: 30, longitude: -90, accuracy: 10};
    const timestamp = Date.now();
    const before = globalThis.eval("[ox,oy,s,privateView,gpsSession.latest,gpsSession.center]");
    const bad = [
      null, {}, {coords:null, timestamp}, {coords:valid}, {coords:valid, timestamp:"0"},
      {coords:{...valid,latitude:91}, timestamp}, {coords:{...valid,longitude:-181}, timestamp},
      {coords:{...valid,accuracy:"1"}, timestamp}, {get coords() {throw Error("unavailable");}},
    ];
    for (const item of bad) ok(item);
    return {before,after:globalThis.eval("[ox,oy,s,privateView,gpsSession.latest,gpsSession.center]")};
  });
  expect(result.after).toEqual(result.before);
  expect(await marker(page)).toBeNull();
  await fix(page,0);
  expect(await marker(page)).toEqual({accuracy:8,last:false});
});

test("a missing or unreadable location error clears the marker and permits recovery", async ({page}) => {
  await page.locator("#zg").click();
  for (const brokenGetter of [false, true]) {
    await fix(page, 0);
    expect(await marker(page)).toEqual({accuracy:8,last:false});
    await page.evaluate(broken => {
      const error = broken ? {get code(): number {throw Error("unavailable");}} : null;
      window.locationTest.watches[0].fail(error);
    }, brokenGetter);
    await expect(page.locator("#gpsStatus")).toContainText("Location unavailable.");
    expect(await marker(page)).toBeNull();
    await expect(page.locator("#zg")).toHaveAttribute("aria-pressed", "true");
    // The test clock is paused and the watch rejects duplicate timestamps.
    await page.clock.runFor(1);
  }
  await fix(page, 0);
  expect(await marker(page)).toEqual({accuracy:8,last:false});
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

test("location updates keep all five tabs tappable on the folded phone sheet", async ({page}, info) => {
  // Desktop has a fixed sidebar, so it has no folded handle or phone tab strip to exercise.
  test.skip(info.project.name === "desktop", "The folded sheet uses the phone layout.");
  const viewport = info.project.name === "phone-320" ? {width:320,height:568} : {width:390,height:844};
  await page.setViewportSize(viewport);
  await page.emulateMedia({reducedMotion:"reduce"});
  await page.clock.resume();
  const tabs = page.getByRole("tab");
  const button = page.getByRole("button", {name:"My Location", exact:true});
  const handle = page.getByRole("button", {name:"Property Details", exact:true});
  const status = page.locator("#gpsStatus");
  const hint = page.locator("#gpsPeek");
  await expect(tabs).toHaveCount(5);
  const mapBox = await page.locator("#map").boundingBox();

  async function checkFolded(short: string, detail: RegExp) {
    await expect(handle).toHaveAttribute("aria-expanded", "false");
    await expect(button).toHaveAccessibleDescription(detail);
    await expect(hint).toHaveText(short);
    await expect(hint).toHaveAttribute("aria-hidden", "true");
    await expect(hint).toBeInViewport({ratio:1});
    for (const tab of await tabs.all()) {
      // Check the whole tab before Playwright has any chance to scroll it into view.
      await expect(tab).toBeInViewport({ratio:1});
      expect(await tab.evaluate(el => {
        const r = el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
      })).toBe(true);
    }
    expect(await page.evaluate(() => scrollY)).toBe(0);
    expect(await page.locator("#map").boundingBox()).toEqual(mapBox);
  }

  await button.tap();
  await checkFolded("Location · Finding", /Looking for your location/);
  await page.evaluate(() => window.locationTest.error(0, 3));
  await checkFolded("Location · Waiting", /timed out/);
  await fix(page, 0, {outside:true});
  await checkFolded("Location · ±26 ft", /estimated radius 26 ft.*outside mapped tract bounds/);
  await button.tap();
  await expect(hint).toBeHidden();
  await button.tap();
  await page.evaluate(() => window.locationTest.error(1, 1));
  await checkFolded("Location · Denied", /blocked.*browser settings/);

  await page.locator("#t-help").tap();
  await expect(page.locator("#t-help")).toHaveAttribute("aria-selected", "true");
  await expect(handle).toHaveAttribute("aria-expanded", "true");
  await expect(hint).toBeHidden();
  await expect(status).toBeInViewport({ratio:1});
  await expect(status).toContainText("tap My Location to retry");
  await handle.tap();
  await checkFolded("Location · Denied", /blocked/);
  await page.locator("#full").tap();
  await expect(hint).toBeHidden();
  await expect(page.locator("#gpsFull")).toBeInViewport({ratio:1});
  await expect(page.locator("#gpsFull")).toHaveText("Allow location in browser settings.");
  await page.locator("#full").tap();
  await page.setViewportSize({width:viewport.height,height:viewport.width});
  await expect(hint).toBeHidden();
  await expect(status).toBeVisible();
  await expect(button).toHaveAccessibleDescription(/blocked.*browser settings/);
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

// iPhone Safari can answer "denied" while its own question is still on screen.
const looking = "Looking for your location…", doubt = "Location may be blocked.\u00a0 Allow it in your browser settings.";
async function askDenied(page: Page) {
  await page.evaluate(() => window.locationTest.answer("denied"));
  await page.locator("#zg").click();
  await page.clock.runFor(1);
  await expect(page.locator("#gpsStatus")).toHaveText(looking);
  await expect(page.locator("#zg")).toHaveAttribute("aria-pressed", "true");
}
const watches = (page: Page) => page.evaluate(() => [window.locationTest.watches.length, window.locationTest.cleared.length]);

test("a first answer of denied is not the end:  Allow still brings the location", async ({page}) => {
  const status = page.locator("#gpsStatus");
  await askDenied(page);
  await page.evaluate(() => window.locationTest.grant());
  await expect(status).toHaveText(looking);
  await page.clock.runFor(10_000);
  await expect(status).toHaveText(looking);
  await fix(page, 0);
  await expect(status).toContainText("Current location");
  expect(await watches(page)).toEqual([1, 0]);
});

test("a first answer of denied followed by the watch's own error ends the search", async ({page}) => {
  await askDenied(page);
  await page.evaluate(() => window.locationTest.error(0, 1));
  await expect(page.locator("#zg")).toHaveAttribute("aria-pressed", "false");
  await expect(page.locator("#gpsStatus")).toContainText("Location access is blocked.");
  expect(await watches(page)).toEqual([1, 1]);
  await page.clock.runFor(60_000);
  await expect(page.locator("#gpsStatus")).toContainText("Location access is blocked.");
});

test("a browser that says denied and then nothing gets advice after a wait, and a later Allow still works", async ({page}) => {
  const status = page.locator("#gpsStatus"), button = page.locator("#zg");
  await askDenied(page);
  await page.clock.runFor(7_900);
  await expect(status).toHaveText(looking);
  await page.clock.runFor(200);
  await expect(status).toHaveText(doubt);
  await expect(page.locator("#gpsPeek")).toHaveText("Allow location");
  // Full Screen has little room, so it shows the short line
  await expect(page.locator("#gpsFull")).toHaveText("Allow location in browser settings.");
  await page.clock.runFor(600_000);
  await page.evaluate(() => window.locationTest.error(0, 3));
  await expect(status).toHaveText(doubt);
  await expect(button).toHaveAttribute("aria-pressed", "true");
  expect(await watches(page)).toEqual([1, 0]);
  await page.evaluate(() => window.locationTest.grant());
  await expect(status).toHaveText(looking);
  await fix(page, 0);
  await expect(status).toContainText("Current location");
  // once a location has come, a lost one is no longer put down to blocking
  await page.evaluate(() => { window.locationTest.answer("denied"); window.locationTest.error(0, 3); });
  await expect(status).toContainText("timed out");
});

test("location that is allowed and later turned off ends the search", async ({page}) => {
  for (const [n, first] of ["granted", "denied"].entries()) {
    await page.evaluate(state => window.locationTest.answer(state), first);
    await page.locator("#zg").click();
    await page.clock.runFor(1);
    if (first === "denied") await page.evaluate(() => window.locationTest.grant());
    await fix(page, n);
    expect(await marker(page)).not.toBeNull();
    await page.evaluate(() => window.locationTest.deny());
    expect(await marker(page)).toBeNull();
    await expect(page.locator("#zg")).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator("#gpsStatus")).toContainText("Location access is blocked.");
    expect(await watches(page)).toEqual([n + 1, n + 1]);
  }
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
  if (await page.locator("#sheetHandle").isVisible()) {
    // Choosing Help at the folded sheet opens it over the map controls.
    await page.clock.runFor(64);
    await page.locator("#tomap").click();
    await page.clock.runFor(64);
  }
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

test("a first in-bounds fix clears the date picker without following later fixes", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await page.clock.runFor(64);
  const positionBehindDates = () => page.evaluate(() => globalThis.eval(`(() => {
    const dates=$('ph').getBoundingClientRect(),box=cv.getBoundingClientRect(),p=D.tracts[0];
    s=4;home=null;ox=dates.left-box.left+dates.width/2-p.x*s;oy=dates.top-box.top+dates.height/2-p.y*s;draw();
    return [ox,oy,s]
  })()`));
  const camera = () => page.evaluate(() => globalThis.eval("[ox,oy,s]"));
  const atPoint = () => page.evaluate(() => globalThis.eval(`(() => {
    const box=cv.getBoundingClientRect(),p=D.tracts[0];
    return document.elementFromPoint(box.left+sx(p.x),box.top+sy(p.y))?.closest('#c,#ph')?.id
  })()`));
  await positionBehindDates();
  expect(await atPoint()).toBe("ph");
  await page.locator("#zg").click();
  const initial = await camera();
  await fix(page,0,{outside:true});
  await expect(page.locator("#gpsStatus")).toContainText("outside mapped tract bounds");
  expect(await camera()).toEqual(initial);
  await page.clock.runFor(250);
  await fix(page,0);
  expect(await atPoint()).toBe("c");
  expect((await camera())[2]).toBe(4);
  const manual = await positionBehindDates();
  await page.clock.runFor(5);
  await fix(page,0);
  expect(await camera()).toEqual(manual);
  await page.locator("#zg").click();
  await page.locator("#zg").click();
  await page.locator("#c").press("ArrowRight");
  const waiting = await camera();
  await fix(page,1);
  expect(await camera()).toEqual(waiting);
});

test("a moved Retry warning masks its new position before the next animation frame", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 240 });
  await page.clock.runFor(64);
  await page.locator("#full").click();
  await page.locator("#zf").click();
  await page.clock.runFor(64);
  const positions = await page.evaluate(() => globalThis.eval(`(() => {
    photoStatus('Photo unavailable.');
    function masksRetry() {
      const t = D.tracts[0], box = map.getBoundingClientRect();
      const r = $('photoState').getBoundingClientRect();
      ox += r.left+r.width/2-box.left-sx(t.x);
      oy += r.top+r.height/2-box.top-sy(t.y);
      return [photoAlert.parentNode.id, !!(badgeObstructions() & 1)];
    }
    const before = masksRetry();
    openCard('<h3>Selected Point</h3>',[D.tracts[0].x,D.tracts[0].y]);
    const opened = masksRetry();
    closeCard();
    return [before, opened, masksRetry()];
  })()`));
  expect(positions).toEqual([["tl",true],["card",true],["tl",true]]);
});

test("panning reuses notice geometry and hidden tract names stop requesting redraws", async ({page}) => {
  await page.setViewportSize({width:360,height:240});
  await page.clock.runFor(64);
  await page.locator("#full").click();
  await page.locator("#zf").click();
  await page.locator("#zm").click();
  await page.clock.runFor(64);
  // Center the first tract behind the ruler, then pan away and back.
  const pan = await page.evaluate(() => globalThis.eval(`(() => {
    const msg = $('msg'), measure = msg.getBoundingClientRect, r = measure.call(msg);
    const box = map.getBoundingClientRect(), t = D.tracts[0];
    ox += r.left+r.width/2-box.left-sx(t.x);
    oy += r.top+r.height/2-box.top-sy(t.y);
    let reads = 0;
    msg.getBoundingClientRect = function () { reads++; return measure.call(this) };
    try {
      refreshTractBadges();
      const initial = reads;
      const masks = [0,140,-140].map(dy => {
        oy += dy;
        tractLabels();
        return concealedTractBadges & 1;
      });
      return { initial, extra:reads-initial, masks };
    } finally { delete msg.getBoundingClientRect }
  })()`));
  expect(pan).toEqual({initial:1,extra:0,masks:[1,0,1]});
  await page.evaluate(() => globalThis.eval("lineOn.names=false;draw()"));
  await page.clock.runFor(64);
  expect(await page.evaluate(() => globalThis.eval(`(() => {
    const saved = draw;
    let draws = 0;
    draw = () => { draws++ };
    try { refreshTractBadges(); return [concealedTractBadges,draws] }
    finally { draw = saved }
  })()`))).toEqual([0,0]);
});

test("a compact ruler leaves room for the map and restores the tract numbers after denial", async ({page}) => {
  await page.setViewportSize({width:360,height:240});
  await page.clock.runFor(64);
  await page.locator("#full").click();
  await page.locator("#zf").click();
  await page.clock.runFor(64);
  const camera = () => page.evaluate(() => globalThis.eval("[s,ox,oy]"));
  const home = await camera();
  const drawn = () => page.evaluate(() => globalThis.eval(`(() => {
    const ids = [], saved = g.fillText;
    g.fillText = function (text, ...args) {
      if (/^[1-6]$/.test(text)) ids.push(Number(text));
      return saved.call(this,text,...args);
    };
    try { tractLabels() } finally { g.fillText = saved }
    return ids;
  })()`));
  const all = [1,2,3,4,5,6];
  expect(await drawn()).toEqual(all);
  await page.locator("#zm").click();
  await page.evaluate(() => globalThis.eval("meas.push([1,1],[2,1],[2,2]);measText()"));
  await page.clock.runFor(64);
  expect(await drawn()).toEqual(all);
  const box = page.locator("#msg");
  await expect(box).toContainText("area if closed");
  expect(await box.evaluate(e => e.getBoundingClientRect().height)).toBeLessThan(72);
  await page.locator("#zg").click();
  await page.evaluate(() => window.locationTest.error(0,1));
  await page.clock.runFor(64);
  await expect(box).toContainText("browser settings");
  for (const id of ["mu","md"]) {
    await expect(page.locator("#"+id)).toBeInViewport({ratio:1});
  }
  await page.locator("#md").click();
  await page.clock.runFor(64);
  await expect(page.locator("#gpsFull")).toContainText("browser settings");
  expect(await camera()).toEqual(home);
  expect((await drawn()).length).toBeGreaterThan(0);
  await page.locator("#zg").click();
  await page.locator("#zg").click();
  await page.clock.runFor(64);
  await expect(page.locator("#gpsFull")).toBeHidden();
  expect(await drawn()).toEqual(all);
  expect(await camera()).toEqual(home);
});

test("photo retry stays reachable beside a full-screen denial and a different reading date", async ({page}) => {
  await page.setViewportSize({width:320,height:256});
  await page.clock.resume();
  await page.locator('#ph [data-s="photo"]').selectOption("feb");
  await page.locator('#ph [data-s="ov"]').selectOption("dec");
  await page.locator("#full").click();
  await page.locator("#zf").click();
  await page.locator("#zg").click();
  await page.evaluate(() => window.locationTest.error(0,1));
  await page.evaluate(() => globalThis.eval("photoStatus('Photo unavailable.')"));
  const retry = page.locator("#retryPhoto");
  await expect(retry).toBeInViewport({ratio:1});
  await expect(page.locator("#gpsFull")).toContainText("browser settings");
  await retry.click({trial:true});
  expect(await retry.evaluate(b => {
    const rect = b.getBoundingClientRect();
    const notice = document.getElementById("gpsFull")!.getBoundingClientRect();
    return rect.right <= notice.left || rect.left >= notice.right ||
      rect.bottom <= notice.top || rect.top >= notice.bottom;
  })).toBe(true);
});

test("full-screen measuring keeps the location retry instructions next to its controls", async ({page}) => {
  await page.setViewportSize({width:480,height:256});
  await page.clock.runFor(64);
  await page.locator("#full").click();
  await page.locator("#zm").click();
  await page.evaluate(() => globalThis.eval("meas.push([1,1],[2,1],[2,2]);measText()"));
  await page.locator("#zg").click();
  await page.evaluate(() => window.locationTest.error(0,1));
  const help = page.locator("#msg").getByText(/browser settings/);
  await expect(help).toBeVisible();
  for (const id of ["mu","md","zg"]) {
    await expect(page.locator("#"+id)).toBeInViewport({ratio:1});
  }
  await page.locator("#mu").click();
  await expect(help).toBeVisible();
  expect(await page.evaluate(() => globalThis.eval("meas.length"))).toBe(2);
  await page.locator("#zg").click();
  await expect(help).toBeHidden();
  await page.locator("#md").click();
  await expect(page.locator("#zm")).toBeFocused();
});
