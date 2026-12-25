import { expect, test, type Page } from "@playwright/test";

// Keep the browser tests free of aerials.  A solid-color tile suffices to
// check date selection, request timing, cancellation and error recovery.
async function installLayers(page: Page, januaryDetail = false, names: Record<string, string> = {}) {
  const img = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 64;
    const pen = canvas.getContext("2d")!;
    pen.fillStyle = "#324832";
    pen.fillRect(0, 0, 64, 64);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  const fixtures = ["dec", "feb", "jan"].map((id) => ({
    id, name: names[id] ?? id,
    overview: { src: "photos/base/" + id + ".webp", w: 2016, h: 1880 },
    tiles: Array.from({ length: 64 }, (_, n) => ({
      x: (n % 8) * 252, y: Math.floor(n / 8) * 235, w: 252, h: 235,
      src: "photos/base/" + id + "-" + n + ".jpg",
    })),
  }));
  await page.route("**/farm-data.js", async (route) => {
    const response = await route.fetch();
    const body = await response.text() + "\nwindow.FARM_DATA.photos=" +
      JSON.stringify(fixtures) + (januaryDetail ? ";\nwindow.FARM_DATA.sharp={jan:window.FARM_DATA.sharp.jan};" : ";\nwindow.FARM_DATA.sharp={};");
    await route.fulfill({ response, body });
  });
  const requests: string[] = [];
  await page.route("**/photos/base/**", async (route) => {
    requests.push(new URL(route.request().url()).pathname.split("/").pop()!);
    await route.fulfill({ body: Buffer.from(img, "base64"), contentType: "image/png" });
  });
  return requests;
}

test("a photo warning cannot move a canopy reading under a finger", async ({ page }) => {
  await installLayers(page);
  await page.goto("/#canopy=winter-2017");
  await expect(page.locator("#phn")).toHaveText("The canopy heights are from Winter 2017.");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await page.evaluate(() => globalThis.eval("goTract(4)"));
  const camera = () => page.evaluate(async () => {
    for (let i = 0; i < 6; i++) {
      await new Promise<void>((done) => requestAnimationFrame(() => done()));
    }
    const bounds = document.querySelector("#c")!.getBoundingClientRect();
    return [bounds.x, bounds.y, bounds.height, bounds.width, ...globalThis.eval("[W,Hh,s,ox,oy]")];
  });
  const start = await camera();
  await page.evaluate(() => globalThis.eval("photoStatus('Some photo detail is missing.')"));
  await expect(page.locator("#photoIssue")).toHaveText("Detail missing");
  await expect(page.locator("#retryPhoto")).toHaveAccessibleName("Retry Photo");
  await expect(page.locator("#photoState")).toBeVisible();
  expect(await camera()).toEqual(start);
  await page.evaluate(() => globalThis.eval("photoStatus()"));
  await expect(page.locator("#photoState")).toBeHidden();
  expect(await camera()).toEqual(start);
});

test("a portrait tree card keeps each photo failure visible and reachable", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await installLayers(page);
  await page.route("**/photos/base/dec.webp", route => route.abort(), { times: 1 });
  await page.route("**/photos/base/dec-*.jpg", route => route.abort(), { times: 1 });
  await page.goto("/");
  await expect(page.locator("#photoMessage")).toHaveText("Photo unavailable.");
  const point = await page.evaluate(() => globalThis.eval(`(() => {
    const tree = K.findIndex((kind, i) => vis(kind) && T[i] === 2);
    const x = Math.round(W * .53), y = Math.round(Hh * .72);
    clus = false; hwOn = false; home = null; s = 2;
    ox = x - X[tree] / 10 * s; oy = y - Y[tree] / 10 * s;
    draw();
    return { x, y };
  })()`));
  await page.locator("#c").click({ position: point });
  await expect(page.locator("#card")).toBeFocused();
  const camera = () => page.evaluate(() => globalThis.eval("[ox,oy,s,sel]"));
  const start = await camera();
  const retry = page.locator("#ph #retryPhoto");
  const cause = page.locator("#ph #photoIssue");
  for (const [label, full] of [
    ["Photo failed", "Photo unavailable."],
    ["Detail missing", "Some photo detail is missing."],
  ]) {
    await expect(cause).toHaveText(label);
    await expect(cause).toBeVisible();
    await expect(retry).toHaveAccessibleName("Retry Photo");
    await expect(retry).toHaveAccessibleDescription(full);
    expect(await cause.evaluate(node => {
      const r = node.getBoundingClientRect();
      const action = document.getElementById("retryPhoto")!.getBoundingClientRect();
      const other = document.querySelector("#ph .po")!.getBoundingClientRect();
      return other.right <= action.left && action.top <= r.top && r.bottom <= action.bottom &&
        node.scrollWidth <= node.clientWidth &&
        document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.id === "retryPhoto";
    })).toBe(true);
    await retry.click();
    await expect(page.locator("#card")).toBeFocused();
    expect(await camera()).toEqual(start);
  }
  await expect(page.locator("#photoState")).toBeHidden();
});

test("a high-density fitted view requests full detail without a manual zoom", async ({ browser }, info) => {
  // The test creates its own high-density desktop context independent of the phone profiles.
  test.skip(info.project.name !== "desktop", "Dedicated high-density desktop context.");
  const page = await browser.newPage({ viewport: { width: 2560, height: 1440 }, deviceScaleFactor: 2 });
  try {
    const files = await installLayers(page);
    await page.goto("/");
    await expect.poll(() => files.some((file) => file.endsWith(".jpg"))).toBe(true);
    expect(await page.evaluate(() => globalThis.eval("home != null"))).toBe(true);
    expect(files[0]).toBe("dec.webp");
  } finally {
    await page.close();
  }
});

test("a missing photo keeps Retry clear of the key, scale and full screen in landscape", async ({ page }, testInfo) => {
  const size = {
    desktop: { width: 710, height: 320 },
    "phone-390": { width: 568, height: 320 },
    "phone-320": { width: 480, height: 256 },
  }[testInfo.project.name];
  if (!size) throw new Error("Missing viewport for this project");
  await page.setViewportSize(size);
  await installLayers(page);
  await page.route("**/photos/base/feb.webp", route => route.abort(), { times: 1 });
  await page.goto("/#photo=feb");
  const retry = page.locator("#retryPhoto");
  await expect(retry).toBeVisible();
  await expect(retry).toHaveAccessibleName("Retry Photo");
  await expect(page.locator("#photoIssue")).toHaveText("Photo failed");
  await expect(page.locator("#photoIssue")).toBeVisible();
  expect(await retry.evaluate(button => {
    const rect = button.getBoundingClientRect();
    const center = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return rect.width >= 44 && rect.height >= 44 && button.contains(center) &&
      [...document.querySelectorAll("#zc,#full,#ml,#sc,#ph,#phn")].every(el => {
        const b = el.getBoundingClientRect();
        return b.left >= rect.right || b.right <= rect.left || b.top >= rect.bottom || b.bottom <= rect.top;
      });
  })).toBe(true);
  await retry.click();
  await expect(page.locator("#c")).toHaveAttribute("aria-busy","false");
  await expect(retry).toBeHidden();
  await expect(photoPicker(page)).toHaveValue("feb");
});

test("enlarged photo errors and Retry Photo have separate lines within a single target", async ({ page }) => {
  await page.goto("/");
  await page.locator('#ph [data-s="photo"]').selectOption("feb");
  await page.locator('#ph [data-s="ov"]').selectOption("dec");
  const retry = page.locator("#retryPhoto");
  for (const [width, height] of [[320, 240], [473, 256], [480, 256], [844, 390]]) {
    await page.setViewportSize({ width, height });
    for (const factor of [1.5, 2]) {
      const style = await page.addStyleTag({ content:
        // Exercise the wider Linux fallback even when the local system font is narrower.
        "#tl #photoIssue{font-size:"+12*factor+"px!important} #tl #retryPhoto{font-family:'DejaVu Sans',system-ui;font-size:"+13*factor+"px!important}"
      });
      await page.evaluate(() => globalThis.eval("photoStatus('Some photo detail is missing.')"));
      await expect(retry).toHaveAccessibleName("Retry Photo");
      await expect(retry).toHaveAccessibleDescription("Some photo detail is missing.");
      await expect.poll(() => retry.evaluate(button => {
        const rect = button.getBoundingClientRect();
        const bounds = (id: string) => {
          const range = document.createRange();
          range.selectNodeContents(document.getElementById(id)!);
          return range.getBoundingClientRect();
        };
        const notice = bounds("photoIssue"), action = bounds("retryLabel");
        if (window.innerWidth === 473) {
          const lineHeight = parseFloat(getComputedStyle(document.getElementById("photoIssue")!).lineHeight);
          if (notice.height > lineHeight + 1) return false;
        }
        const inside = (r: DOMRect) => r.width > 0 && r.height > 0 &&
          r.left >= rect.left && r.right <= rect.right && r.top >= rect.top && r.bottom <= rect.bottom &&
          button.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        return inside(notice) && inside(action) && notice.bottom <= action.top &&
          [...document.querySelectorAll("#zc,#full,#ml,#sc,#ph,#phn")].every(el => {
            const b = el.getBoundingClientRect();
            return !b.width || !b.height || b.left >= rect.right || b.right <= rect.left ||
              b.top >= rect.bottom || b.bottom <= rect.top;
          });
      })).toBe(true);
      await retry.click();
      await expect(retry).toBeHidden();
      await style.evaluate(el => el.remove());
    }
  }
});

test("January detail loads only at close zoom and can recover over the base photo", async ({ page }) => {
  const files = await installLayers(page, true);
  let attempts = 0;
  await page.route("**/photos/jan-2/0/*.webp", async route => {
    attempts++;
    if (attempts === 1) return route.abort();
    await route.fulfill({ contentType:"image/svg+xml", body:'<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><rect width="64" height="64" fill="green"/></svg>' });
  });
  await page.goto("/#photo=jan");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy","false");
  await page.evaluate(() => globalThis.eval("zoom(2.39 / devicePixelRatio / s);paint()"));
  await expect.poll(() => files.some(f => f.endsWith(".jpg"))).toBe(true);
  expect(attempts).toBe(0);
  // The screen center can fall outside the high-resolution footprint on a narrow phone.
  await page.evaluate(() => globalThis.eval(
    "zoom(6 / s);ox=W/2-s*D.tracts[2].x;oy=Hh/2-s*D.tracts[2].y;paint()"
  ));
  await expect(page.locator("#photoState")).toBeVisible();
  await expect(page.locator("#photoMessage")).toHaveText("Some photo detail is missing.");
  await page.setViewportSize({ width: 568, height: 320 });
  await expect(page.locator("#photoIssue")).toHaveText("Detail missing");
  await expect(page.locator("#retryPhoto")).toHaveAccessibleDescription("Some photo detail is missing.");
  expect(await page.locator("#photoIssue").evaluate(label => {
    const rect = label.getBoundingClientRect();
    const hit = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
    return rect.height <= 21 && label.scrollWidth <= label.clientWidth && hit?.id === "retryPhoto";
  })).toBe(true);
  await expect(page.locator("#photoIssue")).toBeVisible();
  expect(await page.evaluate(() => globalThis.eval("imgs.jan[0].i.naturalWidth"))).toBe(64);
  await page.locator("#retryPhoto").click();
  await expect.poll(() => page.evaluate(() => globalThis.eval(
    "imgs.jan.some(t=>t.zoomed && t.i?.naturalWidth) && imgs.jan.every(t=>!t.zoomed || !detailVisible(t,s*devicePixelRatio) || t.i?.naturalWidth)"
  ))).toBe(true);
  expect(files.filter(f => f === "jan.webp")).toHaveLength(1);
  await expect(page.locator("#photoState")).toBeHidden();
  await photoPicker(page).selectOption("feb");
  await expect.poll(() => page.evaluate(() => globalThis.eval("Object.keys(imgs)"))).toEqual(["feb"]);
});

test("Retry keeps the loaded overview and successful detail pieces", async ({ page }) => {
  const files = await installLayers(page);
  let failed = "";
  await page.route("**/photos/base/*.jpg", async (route) => {
    failed = route.request().url().split("/").pop()!;
    await route.abort();
  }, { times: 1 });
  await page.goto("/");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await page.evaluate(() => globalThis.eval("zoom(14)"));
  const retry = page.getByRole("button", { name: "Retry" });
  await expect(retry).toBeVisible();
  await expect.poll(() => page.evaluate(() => globalThis.eval(
    "imgs.dec.some(t=>t.u&&t.i?.naturalWidth)&&imgs.dec.every(t=>!t.u||!detailVisible(t,s*devicePixelRatio)||t.failed||t.i?.naturalWidth)"
  )), {timeout: 30_000}).toBe(true);
  const good = files.slice();
  const retained = await page.evaluateHandle(() => globalThis.eval(
    "imgs.dec.filter(t=>t.i?.naturalWidth).map(t=>t.i)"
  ));
  await retry.click();
  await expect.poll(() => files.includes(failed)).toBe(true);
  await expect(page.locator("#photoState")).toBeHidden();
  expect(files).toEqual([...good, failed]);
  expect(await page.evaluate((good) => good.every((img: HTMLImageElement) =>
    globalThis.eval("imgs.dec.map(t=>t.i)").includes(img)), retained)).toBe(true);
  await retained.dispose();
});

test("a weak connection gets time to finish and fewer requests after a timeout", async ({ page }) => {
  await installLayers(page);
  await page.clock.install();
  await page.goto("/");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  let release!: () => void;
  const gate = new Promise<void>((done) => { release = done; });
  await page.route("**/photos/base/*.jpg", async (route) => {
    await gate;
    await route.fallback();
  });
  const pending = () => page.evaluate(() => globalThis.eval(
    "imgs.dec.filter(t=>t.u&&t.i&&!t.i.complete).length"
  ) as number);
  try {
    await page.evaluate(() => globalThis.eval("zoom(7)"));
    await expect.poll(pending).toBeGreaterThan(2);
    await page.clock.fastForward(50_000);
    await expect(page.locator("#photoState")).toBeHidden();
    await page.clock.fastForward(130_000);
    await expect(page.locator("#photoState")).toBeVisible();
    await page.locator("#retryPhoto").click();
    await expect.poll(pending).toBe(2);
  } finally {
    release();
  }
});

function photoPicker(page: Page) {
  return page.locator('#ph select[data-s="photo"]');
}

test("a whole-farm view needs only the selected overview and releases the previous photo", async ({ page }) => {
  const files = await installLayers(page);
  await page.goto("/");
  const canvas = page.locator("#c");
  await expect(canvas).toHaveAttribute("aria-busy", "false");
  expect(files).toEqual(["dec.webp"]);
  for (const id of ["feb", "jan", "dec"]) {
    await photoPicker(page).selectOption(id);
    await expect(canvas).toHaveAttribute("aria-busy", "false");
    expect(await page.evaluate(() => globalThis.eval("Object.keys(imgs)"))).toEqual([id]);
  }
  // A browser can reuse the first overview from its decoded-image cache.
  expect(files.slice(0, 3)).toEqual(["dec.webp", "feb.webp", "jan.webp"]);
  expect(files.slice(3).every((file) => file === "dec.webp")).toBe(true);
  expect(await page.evaluate(() => globalThis.eval("imgs.dec[0].i.naturalWidth"))).toBe(64);
  const beforeZoom = files.length;
  await page.evaluate(() => globalThis.eval("zoom(14)"));
  await expect.poll(() => files.some((f) => f.endsWith(".jpg"))).toBe(true);
  expect(files.slice(beforeZoom).every((f) => f.startsWith("dec-"))).toBe(true);
  expect(files.length - beforeZoom).toBeLessThan(64);
  await photoPicker(page).selectOption("feb");
  await expect(canvas).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#photoState")).toBeHidden();
});

test("an incoming photo link fetches its own date without a December detour", async ({page}) => {
  const files = await installLayers(page);
  await page.goto("/#photo=jan");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect(photoPicker(page)).toHaveValue("jan");
  expect(files).toEqual(["jan.webp"]);
});

test("an invalid shared layer only starts the fallback overview", async ({page}) => {
  const files = await installLayers(page);
  // A canceled request can disappear before Playwright's network routing sees it.
  await page.addInitScript(() => {
    const descriptor = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, "src")!;
    Object.defineProperty(HTMLImageElement.prototype, "src", {
      ...descriptor, set(value: string) {
        if (value.includes("jan.webp")) document.documentElement.dataset.januaryStarted = "true";
        descriptor.set!.call(this, value);
      },
    });
  });
  await page.goto("/#map=1&photo=jan&layers=unknown");
  await expect(page.locator("html")).not.toHaveAttribute("data-january-started", "true");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect(photoPicker(page)).toHaveValue("dec");
  expect(files).toEqual(["dec.webp"]);
});

test("a failed overview never substitutes another date and can be retried", async ({ page }) => {
  const files = await installLayers(page);
  await page.route("**/photos/base/feb.webp", (route) => route.abort(), { times: 1 });
  await page.goto("/");
  await photoPicker(page).selectOption("feb");
  const status = page.locator("#photoState");
  await expect(status).toContainText("Photo unavailable.");
  await expect(photoPicker(page)).toHaveValue("feb");
  expect(await page.evaluate(() => globalThis.eval("Object.keys(imgs)"))).toEqual(["feb"]);
  await status.getByRole("button", { name: "Retry" }).click();
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect(status).toBeHidden();
  expect(files).toEqual(["dec.webp", "feb.webp"]);
});

test("a slow photo leaves the map toolbar visible and tappable", async ({ page }, info) => {
  const size = {
    desktop: { width: 320, height: 240 },
    "phone-390": { width: 390, height: 844 },
    "phone-320": { width: 320, height: 568 },
  }[info.project.name];
  if (!size) throw new Error("Missing viewport for this project");
  await page.setViewportSize(size);
  await installLayers(page, false, { dec: "December 2026", feb: "February 2026" });
  for (const id of ["dec", "feb"]) {
    const wide = id === "feb" && info.project.name === "phone-390";
    const narrow = id === "feb" && info.project.name === "phone-320";
    if (wide) await page.setViewportSize({ width: 844, height: 390 });
    if (narrow) await page.setViewportSize({ width: 320, height: 501 });
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/photos/base/" + id + ".webp", async route => {
      await gate;
      await route.fallback();
    }, { times: 1 });
    try {
      await page.goto(id === "dec" ? "/" : "/#photo=feb&overlay=dec", { waitUntil: "domcontentloaded" });
      await expect(page.locator("#c")).toHaveAttribute("aria-busy", "true");
      const banner = page.locator("#msg");
      await expect(banner).toBeVisible();
      await expect(banner).toContainText(id === "dec" ? "December 2026" : "February 2026");
      expect(await banner.evaluate(el => {
        const r = el.getBoundingClientRect();
        return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight &&
          el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight &&
          [...document.querySelectorAll("#zc button")].every(button => {
            const b = button.getBoundingClientRect();
            return !b.width || !b.height || b.right <= r.left || b.left >= r.right || b.bottom <= r.top || b.top >= r.bottom;
          });
      })).toBe(true);
      const tool = page.locator(id === "dec" ? "#zm" : "#zl");
      if (info.project.name === "desktop") await tool.click();
      else await tool.tap();
      await expect(tool).toHaveAttribute(id === "dec" ? "aria-pressed" : "aria-expanded", "true");
      if (wide || narrow) {
        const panel = page.locator("#tp");
        await expect(panel).toBeVisible();
        await expect.poll(() => banner.evaluate(el => {
          const menu = document.getElementById("tp")!.getBoundingClientRect();
          const message = el.getBoundingClientRect();
          return (message.right <= menu.left || message.bottom <= menu.top) &&
            el.scrollHeight <= el.clientHeight && el.scrollWidth <= el.clientWidth;
        })).toBe(true);
      }
    } finally {
      release();
    }
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
    // Start the next example without the previous measurement or open sheet.
    await page.goto("about:blank");
  }
});

const cue = (page: Page, selector: string) =>
  page.locator(selector).evaluate(el => getComputedStyle(el, "::after").content);

test("the loading cue lasts until the photo arrives, whatever else the map says", async ({ page }, info) => {
  const desktop = info.project.name === "desktop";
  await installLayers(page, false, { dec: "December 2026" });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/photos/base/dec.webp", async route => {
    await gate;
    await route.fallback();
  }, { times: 1 });
  const place = desktop ? "#tp .th h2" : "#ph";
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "true");
    if (desktop) await page.locator("#zl").click();
    else {
      // Opening a point hides the loading message to keep the point in view.
      await page.evaluate(() => globalThis.eval("goSpot(181)"));
      await expect(page.locator("#card")).toContainText("Cluster 181");
      await expect(page.locator("#msg")).toBeHidden();
    }
    await expect.poll(() => cue(page, place)).toContain("Loading");
    await page.evaluate(() => globalThis.eval("say('copied',60000)"));
    await expect(page.locator("#msgText")).toHaveText("copied");
    expect(await cue(page, place)).toContain("Loading");
  } finally {
    release();
  }
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect.poll(() => cue(page, place)).not.toContain("Loading");
  // The photo's arrival must not take away someone else's message.
  await expect(page.locator("#msgText")).toHaveText("copied");
  await expect(page.locator("#msg")).toBeVisible();
});

test("a slow photo leaves every desktop Layers tab and Close usable", async ({ page }, info) => {
  // Phones open Layers as a sheet, which has its own loading and Retry checks.
  test.skip(info.project.name !== "desktop", "The desktop drawer opens beside the map controls");
  await installLayers(page, false, { dec: "December 2026" });
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/photos/base/dec.webp", async route => {
    await gate;
    await route.fallback();
  }, { times: 1 });
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "true");
    for (const width of [800, 900, 1000, 1100]) {
      await page.setViewportSize({ width, height: 700 });
      await page.locator("#zl").click();
      const drawer = page.locator("#tp");
      await expect(drawer).toBeVisible();
      await expect(page.locator("#msgText")).toContainText("December 2026");
      await expect.poll(() => cue(page, "#tp .th h2")).toContain("Loading Photo");
      for (const size of [100, 200]) {
        const style = await page.addStyleTag({ content:
          "#tp .th button,#msg{font-size:" + 14 * size / 100 + "px}"
        });
        await expect.poll(() => drawer.locator(".th button").evaluateAll(buttons =>
          buttons.length === 6 && buttons.every(button => {
            const b = button.getBoundingClientRect();
            return [0.2, 0.5, 0.8].every(y =>
              button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height * y)));
          }),
        )).toBe(true);
        await drawer.locator(".nav button").last().click();
        await expect(drawer.locator(".nav button").last()).toHaveAttribute("aria-current", "true");
        await style.evaluate(el => el.remove());
      }
      await drawer.getByRole("button", { name: "close", exact: true }).click();
      await expect(drawer).toBeHidden();
    }
  } finally {
    release();
  }
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#msg")).toBeHidden();
});

test("a failed overview can be retried inside the active map controls", async ({ page }, info) => {
  const size = {
    desktop: { width: 900, height: 700 },
    "phone-390": { width: 390, height: 844 },
    "phone-320": { width: 320, height: 568 },
  }[info.project.name];
  if (!size) throw new Error("Missing viewport for this project");
  const ruler = info.project.name === "phone-390";
  await page.setViewportSize(size);
  const files = await installLayers(page);
  let fail!: () => void;
  const gate = new Promise<void>(resolve => { fail = resolve; });
  await page.route("**/photos/base/dec.webp", async route => {
    await gate;
    await route.abort();
  }, { times: 1 });
  const control = page.locator(ruler ? "#zm" : "#zl");
  const panel = page.locator(ruler ? "#msg" : "#tp");
  const camera = () => page.evaluate(() => globalThis.eval("[W,Hh,ox,oy,s]") as number[]);
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    await expect(page.locator("#c")).toHaveAttribute("aria-busy","true");
    await control.click();
    await expect(panel).toBeVisible();
    if (ruler) {
      await page.locator("#c").focus();
      await page.keyboard.press("Enter");
      await expect(panel.locator("#mu")).toBeVisible();
    }
  } finally {
    fail();
  }
  const retry = panel.getByRole("button", { name: "Retry Photo" });
  await expect(retry).toHaveAccessibleDescription("Photo unavailable.");
  const before = await camera();
  if (info.project.name === "desktop") await retry.click();
  else await retry.tap();
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#photoState")).toBeHidden();
  await expect(panel.locator(ruler ? "#md" : "button.x")).toBeFocused();
  await expect(control).toHaveAttribute(ruler ? "aria-pressed" : "aria-expanded", "true");
  if (ruler) await expect(panel.locator("#mu")).toBeVisible();
  expect(await camera()).toEqual(before);
  expect(files).toEqual(["dec.webp"]);
});

test("landscape Retry returns focus to Layers when the drawer opened after failure", async ({ page }, info) => {
  // Exercise an anchored date bar and a hidden one with real touch.
  test.skip(info.project.name !== "phone-390", "One landscape pass per width");
  await installLayers(page);
  for (const width of [480, 740, 844]) {
    await page.setViewportSize({ width, height: 320 });
    await page.route("**/photos/base/dec.webp", route => route.abort(), { times: 1 });
    await page.goto("/");
    const retry = page.getByRole("button", { name: "Retry Photo" });
    await expect(retry).toBeVisible();
    await page.locator("#zl").tap();
    await expect(page.locator("#tp")).toBeVisible();
    await retry.tap();
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
    await expect(page.locator("#tp button.x")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#zl")).toBeFocused();
  }
});

test("landscape loading keeps Home and the open cluster's Close button clear", async ({ page }, info) => {
  // Use one touch project to check both sides of the short-screen card breakpoint.
  test.skip(info.project.name !== "phone-320", "Same landscape layout on either phone");
  await installLayers(page, false, { feb: "February 2026" });
  for (const [width, height] of [[740, 360], [844, 390]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await page.locator('#ph [data-s="ov"]').selectOption("dec");
    let release!: () => void;
    const gate = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/photos/base/feb.webp", async route => {
      await gate;
      await route.fallback();
    }, { times: 1 });
    try {
      await page.getByRole("tab", { name: "Clusters" }).tap();
      const search = page.getByRole("searchbox", { name: "Cluster Number" });
      await search.fill("181");
      await search.press("Enter");
      const close = page.locator("#card button.x");
      await expect(close).toBeVisible();
      await photoPicker(page).selectOption("feb");
      await expect(page.locator("#msgText")).toContainText("February 2026");
      for (const control of [page.locator("#zf"), close]) {
        await expect.poll(() => control.evaluate(button => {
          const b = button.getBoundingClientRect();
          return [0.2, 0.5, 0.8].every(y =>
            button.contains(document.elementFromPoint(b.x + b.width / 2, b.y + b.height * y)));
        })).toBe(true);
      }
      await close.tap();
      await expect(page.locator("#card")).toBeHidden();
      await page.locator("#zf").tap();
    } finally {
      release();
    }
    await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  }
});

test("Layers and a three-point measurement stay usable together after a photo fails", async ({ page }, info) => {
  // Resize a single open drawer through both desktop and phone layouts.
  test.skip(info.project.name !== "desktop", "Checks one continuous keyboard session across breakpoints");
  await installLayers(page);
  await page.route("**/photos/base/dec.webp", route => route.abort(), { times: 1 });
  await page.setViewportSize({ width: 1000, height: 700 });
  await page.goto("/");
  await expect(page.locator("#retryPhoto")).toBeVisible();
  await page.locator("#zm").click();
  await page.locator("#c").focus();
  for (const key of ["Enter", "ArrowRight", "Enter", "ArrowDown", "Enter"]) await page.keyboard.press(key);
  const readout = page.locator("#msgText");
  await expect(readout).toContainText("acres");
  const original = await readout.textContent();
  await page.locator("#zl").press("Enter");
  await expect(page.locator("#tp .nav button").first()).toBeFocused();
  for (const [width, height] of [[1000, 700], [781, 510], [480, 256], [320, 568], [1375, 800], [900, 700]]) {
    await page.setViewportSize({ width, height });
    const picker = page.locator("#layerSection");
    if (height <= 610) await expect(picker).toBeVisible();
    else await expect(page.locator("#tp .nav")).toBeVisible();
    // A wide fallback font wraps the enlarged reading onto one more line.
    for (const [size, font] of [[100, "inherit"], [200, "inherit"], [200, "DejaVu Sans"]] as const) {
      const style = await page.addStyleTag({ content:
        "#msg,#tp .th button,#tp #retryPhoto,#tp #photoState{font-size:" + size * .14 + "px}" +
        "#msg{font-family:" + font + "}"
      });
      await expect.poll(() => page.evaluate(() => {
        const list = document.querySelector("#tp .ovs")!.getBoundingClientRect();
        const drawer = document.querySelector("#tp")!.getBoundingClientRect();
        const controls = document.querySelectorAll(
          "#mu,#md,#tp .th button,#layerSection,#tp .sheetZoom button,#tp #retryPhoto",
        );
        return Math.min(list.bottom, drawer.bottom) - list.top >= 44 && [...controls].every(el => {
          const r = el.getBoundingClientRect();
          return !r.width || el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
        });
      })).toBe(true);
      await expect(readout).toHaveText(original!);
      await style.evaluate(el => el.remove());
    }
  }
  await page.locator("#tp #retryPhoto").click();
  await expect(page.locator("#tp button.x")).toBeFocused();
  await expect(page.locator("#photoState")).toBeHidden();
  await page.locator("#mu").click();
  await expect(readout).not.toContainText("acres");
  await expect(readout).toContainText("distance");
  await page.locator("#tp button.x").click();
  await expect(page.locator("#map > #msg #md")).toBeVisible();
  await page.locator("#md").click();
  await expect(page.locator("#zm")).toBeFocused();
});

test("Retry Photo, Undo and Done stay in view beside an enlarged measurement", async ({ page }, info) => {
  // The test sets each window size itself, so a run in the phone projects would only repeat it.
  test.skip(info.project.name !== "desktop", "Resizes one page through the short layouts");
  await installLayers(page);
  await page.route("**/photos/base/dec.webp", route => route.abort(), { times: 1 });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.goto("/");
  await expect(page.locator("#retryPhoto")).toBeVisible();
  await page.locator("#zm").click();
  await page.locator("#c").focus();
  for (const key of ["Enter", "ArrowRight", "Enter", "ArrowDown", "Enter"]) await page.keyboard.press(key);
  await expect(page.locator("#msgText")).toContainText("acres");
  await page.addStyleTag({ content: "#msg,#msg #retryPhoto{font-size:28px!important;font-family:DejaVu Sans!important}" });
  for (const [width, height] of [[844, 390], [667, 375], [568, 320], [480, 270]]) {
    await page.setViewportSize({ width, height });
    await page.locator("#map").evaluate(el => el.scrollIntoView({ block: "start" }));
    await expect.poll(() => page.evaluate(() => [...document.querySelectorAll("#mu,#md,#msg #retryPhoto")].filter(el => {
      const r = el.getBoundingClientRect();
      return el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2));
    }).length)).toBe(3);
  }
});

test("a late failed request cannot replace the next photo or its status", async ({ page }) => {
  await installLayers(page);
  let unblock!: () => void;
  const gate = new Promise<void>((done) => { unblock = done; });
  await page.route("**/photos/base/feb.webp", async (route) => {
    await gate;
    await route.abort();
  });
  await page.goto("/");
  const requested = page.waitForRequest("**/photos/base/feb.webp");
  await photoPicker(page).selectOption("feb");
  await requested;
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "true");
  await photoPicker(page).selectOption("jan");
  unblock();
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  await expect(page.locator("#photoState")).toBeHidden();
  await expect(photoPicker(page)).toHaveValue("jan");
  expect(await page.evaluate(() => globalThis.eval("Object.keys(imgs)"))).toEqual(["jan"]);
});
