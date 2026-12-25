import { expect, test, type Page } from "@playwright/test";

const photo = "#ph [data-s=photo]";
const overlay = "#ph [data-s=ov]";

async function openLink(page: Page) {
  await page.getByRole("button", { name: "Share Map View" }).click();
  const dialog = page.getByRole("dialog", { name: "Share Map View" });
  await expect(dialog).toBeVisible();
  await expect.poll(() => dialog.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  const url = await dialog.getByLabel("Map link").inputValue();
  await dialog.getByRole("button", { name: "Close Share Options" }).click();
  await expect(dialog).toBeHidden();
  return url;
}

test("Back and Forward undo deliberate date and layer choices without adding entries for panning", async ({ page }) => {
  await page.goto("/");
  const initial = await page.evaluate(() => history.length);
  await page.locator(photo).selectOption("feb");
  await page.locator(overlay).selectOption("april-2021");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from April 2021.");
  await page.locator("#c").press("+");
  await page.locator("#c").press("ArrowLeft");
  await page.locator("#ph .po").click();
  await expect(page.locator("#ph .po")).toHaveText("Show Overlays");
  expect(await page.evaluate(() => history.length)).toBe(initial + 3);
  await page.goBack();
  await expect(page.locator(photo)).toHaveValue("feb");
  await expect(page.locator(overlay)).toHaveValue("april-2021");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from April 2021.");
  await page.goBack();
  await expect(page.locator(photo)).toHaveValue("feb");
  await expect(page.locator(overlay)).toHaveValue("");
  await page.goBack();
  await expect(page.locator(photo)).toHaveValue("dec");
  await page.goForward();
  await expect(page.locator(photo)).toHaveValue("feb");
  await page.goForward();
  await page.goForward();
  await expect(page.locator("#ph .po")).toHaveText("Show Overlays");
});

test("a fresh page opens the shared photo, overlay, active layers and map area", async ({ page, context }) => {
  await page.goto("/#photo=jan&overlay=dec");
  await page.evaluate(() => globalThis.eval("ovSet(BYO.d5,true);zoom(3)"));
  const link = await openLink(page);
  const view = (p: Page) => p.evaluate(() => globalThis.eval(
    "({photo,yr,visible:OV.filter(live).map(o=>o.k),scale:s,x:(W/2-ox)/s,y:(Hh/2-oy)/s})"));
  const before = await view(page);
  const other = await context.newPage();
  await other.goto(link);
  const after = await view(other);
  expect(after.photo).toBe("jan");
  expect(after.yr).toBe("dec");
  expect(before.visible).toContain("d5");
  expect(after.visible).toEqual(before.visible);
  expect(Math.abs(after.x - before.x)).toBeLessThan(3);
  expect(Math.abs(after.y - before.y)).toBeLessThan(3);
  expect(after.scale).toBeCloseTo(before.scale, 3);
  await other.close();
});

test("a camera from another screen cannot hide a shared cluster under its card", async ({page}) => {
  await page.goto("/#map=1&photo=dec&layers=d1,clus,tract&spot=12&view=0,0,10");
  await expect.poll(() => page.evaluate(() => globalThis.eval(`(() => {
    const p = D.spots[selSpot], m = map.getBoundingClientRect();
    return s===10 && p?.n===12 && document.elementFromPoint(sx(p.x)+m.left, sy(p.y)+m.top)===cv;
  })()`))).toBe(true);
});

test("shared cluster zoom survives a covered point and a clear point keeps its center", async ({ page }) => {
  await page.goto("/#spot=12");
  await expect(page.locator("#card")).toContainText("Cluster 12");
  const result = await page.evaluate(() => globalThis.eval(`(() => {
    const p = D.spots.find(item => item.n===12);
    const m = map.getBoundingClientRect();
    const cardRect = card.getBoundingClientRect();
    const cameraFor = (x,y) => [p.x+(W/2-x)/7,p.y+(Hh/2-y)/7,7];
    const restore = target => {
      const q = new URLSearchParams("map=1&photo=dec&layers=d1,clus,tract&spot=12");
      q.set("view",target.join(","));
      return restoreView(q);
    };
    const covered = cameraFor(cardRect.left-m.left+30,cardRect.top-m.top+24);
    const restored = restore(covered);
    const clear = document.elementFromPoint(sx(p.x)+m.left,sy(p.y)+m.top)===cv;
    const scale = s;
    const visible = cameraFor(sx(p.x),sy(p.y));
    const again = restore(visible);
    return {restored,clear,scale,again,kept:s===7 &&
      Math.abs((W/2-ox)/s-visible[0])<0.001 && Math.abs((Hh/2-oy)/s-visible[1])<0.001};
  })()`));
  expect(result).toEqual({ restored: true, clear: true, scale: 7, again: true, kept: true });
});

test("narrowing a wide desktop keeps an unobstructed shared cluster centered", async ({page}) => {
  await page.setViewportSize({width:1700,height:900});
  await page.goto("/#spot=100");
  await expect(page.locator("#card")).toContainText("Cluster 100");
  const center=()=>page.evaluate(() => globalThis.eval(`(() => {
    const p=D.spots[selSpot];
    return {width:W,offset:Math.hypot(sx(p.x)-W/2,sy(p.y)-Hh/2),zoom:s};
  })()`));
  await page.evaluate(() => globalThis.eval(`(() => {
    const p=D.spots[selSpot];
    return restoreView(new URLSearchParams("map=1&photo=dec&layers=d1,clus,tract&spot=100&view="+[p.x,p.y,7].join(",")));
  })()`));
  const before=await center();
  expect(before.offset).toBeLessThan(0.01);
  await page.setViewportSize({width:900,height:900});
  await expect.poll(async () => (await center()).width).toBeLessThan(before.width);
  const after=await center();
  expect(after.zoom).toBe(7);
  expect(after.offset).toBeLessThan(0.01);
});

test("a shared three-digit cluster fits between the dates and the map edges", async ({page}) => {
  await page.goto("/#spot=100");
  await expect(page.locator("#card")).toContainText("Cluster 100");
  for (const target of ["map", "dates"]) {
    await page.evaluate(target => globalThis.eval(`(() => {
      const p=D.spots[selSpot], m=map.getBoundingClientRect(), d=$("ph").getBoundingClientRect();
      const [x,y]=${target==="map" ? "[W-14,Hh/2]" : "[d.right-m.left+14,d.top-m.top+d.height/2]"};
      const view=[p.x+(W/2-x)/7,p.y+(Hh/2-y)/7,7];
      return restoreView(new URLSearchParams("map=1&photo=dec&layers=d1,clus,tract&spot=100&view="+view.join(",")));
    })()`),target);
    await expect.poll(() => page.evaluate(() => globalThis.eval(`(() => {
      const box=CLB.find(b=>b[4]===selSpot);
      if(!box||s!==7)return false;
      const [x,y,r,b]=box,m=map.getBoundingClientRect(),d=$("ph").getBoundingClientRect();
      const p=D.spots[selSpot];
      return Math.abs((x+r)/2-sx(p.x))<0.01 && Math.abs((y+b)/2-sy(p.y))<0.01 &&
        x>=0 && y>=0 && r<=W && b<=Hh &&
        (x+m.left>=d.right || r+m.left<=d.left || y+m.top>=d.bottom || b+m.top<=d.top);
    })()`))).toBe(true);
  }
});

test("sharing a close view of part of a tract keeps that view even with its label offscreen", async ({page,context}) => {
  await page.goto("/");
  await page.locator("#t-tracts").click();
  await page.locator('#p-tracts tr[data-i="2"]').click();
  await page.evaluate(() => globalThis.eval(`(() => {
    const points = D.tracts[selTract].r.flat();
    const [x,y] = points.reduce((a,b) => a[0]-a[1]>b[0]-b[1] ? a : b);
    zoom(20);
    ox=W/2-x*s; oy=Hh/2-y*s;
    draw();
  })()`));
  const camera = (p:Page) => p.evaluate(() => globalThis.eval(
    "({x:(W/2-ox)/s,y:(Hh/2-oy)/s,scale:s,tract:selTract})"));
  const before = await camera(page);
  const link = await openLink(page);
  expect(new URL(link).hash).toContain("tract=3");
  const other = await context.newPage();
  await other.goto(link);
  const after = await camera(other);
  expect(after.tract).toBe(2);
  expect(Math.abs(after.x-before.x)).toBeLessThan(3);
  expect(Math.abs(after.y-before.y)).toBeLessThan(3);
  expect(after.scale).toBeCloseTo(before.scale,3);
  await other.close();
});

test("a cluster link retains its card and legacy links still work", async ({ page, context }) => {
  await page.goto("/#spot=12");
  await expect(page.locator("#card")).toContainText("Cluster 12");
  const link = await openLink(page);
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.locator("#card")).toBeVisible();
  await expect(other.locator("#card")).toContainText("Cluster 12");
  await other.close();
});

test("inspecting a pine replaces the previous cluster in the map and link", async ({ page, context }) => {
  await page.goto("/#spot=4");
  await expect(page.locator("#card")).toContainText("Cluster 4");
  const canvas = page.locator("#c");
  // Move a visible pine in a different tract to the middle of the map.
  await page.evaluate(() => globalThis.eval(`(() => {
    const tree = K.findIndex((kind, i) => kind === 1 && T[i] !== D.spots[selSpot].t);
    on[1] = true; home = null; s = 10;
    ox = W / 2 - X[tree] / 10 * s; oy = Hh / 2 - Y[tree] / 10 * s;
    draw();
  })()`));
  await canvas.press("Enter");
  await expect(page.locator("#card")).toContainText(/pine/i);
  await expect(page.locator("#sp tr.sel")).toHaveCount(0);
  const link = await openLink(page);
  expect(new URLSearchParams(new URL(link).hash.slice(1)).has("spot")).toBe(false);
  const other = await context.newPage();
  await other.goto(link);
  await expect(other.locator("#card")).toBeHidden();
  await other.close();
});

test("a second shared view opens in the same tab and modifier shortcuts preserve it", async ({ page }) => {
  await page.goto("/#map=1&photo=dec&layers=d1&spot=4");
  await expect(page.locator("#card")).toContainText("Cluster 4");
  await page.goto("/#map=1&photo=dec&layers=d1&spot=12");
  await expect(page.locator("#card")).toContainText("Cluster 12");
  const canvas = page.locator("#c");
  for (const key of ["Control+0", "Meta+0"]) {
    await canvas.press(key);
    await expect(page.locator("#card")).toContainText("Cluster 12");
    await expect(page.locator("#card")).toBeVisible();
  }
  await canvas.press("0");
  await expect(page.locator("#card")).toBeHidden();
});

for (const kind of ["modal", "plain"]) test(`Escape in the ${kind} Share window closes it and keeps the measurement behind it`, async ({ page }) => {
  // an older browser opens Share without a modal window
  if (kind === "plain") await page.addInitScript(() => { Object.defineProperty(HTMLDialogElement.prototype, "showModal", { value: undefined }); });
  await page.goto("/");
  await page.evaluate(() => globalThis.eval("setMeas(true);meas.push([700,800],[720,885]);measText();drawMarkers()"));
  const points = () => page.evaluate(() => globalThis.eval("meas&&meas.length"));
  await page.locator("#share").click();
  await expect(page.locator("#shareDialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator("#shareDialog")).toBeHidden();
  await expect.poll(points).toBe(2);
  await expect(page.locator("#share")).toBeFocused();
  // with Share gone, Escape ends the measurement as before
  await page.keyboard.press("Escape");
  await expect.poll(points).toBeFalsy();
});

test("the device location, measurement and page query stay out of shared links", async ({ page }) => {
  await page.goto("/?private=example#photo=dec");
  await page.evaluate(() => globalThis.eval(
    "setMeas(true);meas.push([999,777]);privateView=true;home=null;gps={x:999,y:777,acc:8};ox=W/2-gps.x*s;oy=Hh/2-gps.y*s;draw()"));
  const link = new URL(await openLink(page));
  expect(link.search).toBe("");
  expect(link.hash).not.toMatch(/gps|private|meas|view=|777|999/i);
  await page.locator(photo).evaluate((el: HTMLSelectElement) => {
    el.value = "feb";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  expect(new URL(page.url()).hash).not.toMatch(/gps|meas|view=|777|999/i);
  expect(await page.evaluate(() => globalThis.eval("meas.length"))).toBe(1);
});

test("system sharing and clipboard copy use the same clean URL and cancellation leaves the link usable", async ({page}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", {value: async (data: ShareData) => {
      document.body.dataset.shared = data.url;
      throw new DOMException("Canceled", "AbortError");
    }});
    Object.defineProperty(navigator, "clipboard", {value: {
      writeText: async (url: string) => {document.body.dataset.copied = url;},
    }});
  });
  await page.goto("/#photo=jan");
  await page.locator("#share").click();
  const link = await page.locator("#shareLink").inputValue();
  await page.locator("#shareNative").click();
  await expect(page.locator("body")).toHaveAttribute("data-shared", link);
  await expect(page.locator("#shareResult")).toBeEmpty();
  await page.locator("#copyView").click();
  await expect(page.locator("body")).toHaveAttribute("data-copied", link);
  await expect(page.locator("#shareResult")).toHaveText("Map link copied.");
});

test("copy failure selects a clean link and malformed map options stay local", async ({ page }) => {
  const faults: string[] = [];
  page.on("pageerror", error => faults.push(error.message));
  await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", {
    value: { writeText: async () => { throw new Error("disabled in this browser"); } },
  }));
  await page.goto("/#map=1&photo=__proto__&layers=constructor&view=1,2,Infinity");
  await expect(page.locator(photo)).toHaveValue("dec");
  await expect(page.locator("#msg")).toContainText("unavailable");
  await page.locator("#share").click();
  await page.getByRole("button", { name: "Copy Link" }).click();
  await expect(page.locator("#shareResult")).toContainText("selected link");
  const link = page.locator("#shareLink");
  await expect.poll(() => link.evaluate((el: HTMLInputElement) => el.selectionEnd === el.value.length && el.selectionStart === 0), {timeout: 30_000}).toBe(true);
  expect(await link.inputValue()).not.toMatch(/proto|constructor|Infinity/);
  await page.keyboard.press("Escape");
  await expect(page.locator("#shareDialog")).toBeHidden();
  expect(faults).toEqual([]);
});
