import { expect, test, type Page } from "@playwright/test";

const colors: Record<string, string> = { jan: "#b06032", dec: "#297645", feb: "#395599" };

async function prepare(page: Page) {
  const fixtures = Object.keys(colors).map(id => ({
    id, name: id, overview: { src: "photos/" + id + ".webp", w: 2016, h: 1880 }, tiles: [],
  }));
  const requests: string[] = [];
  await page.route("**/farm-data.js", async route => {
    const response = await route.fetch();
    const body = await response.text() + "\nwindow.FARM_DATA.photos=" +
      JSON.stringify(fixtures) + ";window.FARM_DATA.sharp={};";
    await route.fulfill({ response, body });
  });
  const image = await page.evaluate(colors => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext("2d")!;
    return Object.fromEntries(Object.entries(colors).map(([id,color]) => {
      ctx.fillStyle = color;
      ctx.fillRect(0,0,32,32);
      return [id,canvas.toDataURL("image/png").split(",")[1]];
    }));
  }, colors);
  await page.route("**/photos/**", async route => {
    const id = route.request().url().split("/").pop()!.split(".")[0];
    requests.push(id);
    if (!image[id]) return route.abort();
    await route.fulfill({ contentType:"image/png", body:Buffer.from(image[id], "base64") });
  });
  // The land around the map has its own spec.
  await page.route("**/photos/wide/**", route => route.abort());
  await page.goto("/");
  await page.locator("#t-lay").click();
  return requests;
}

async function pair(page: Page) {
  return page.locator("#cmpMap").evaluate((cv:HTMLCanvasElement) => {
    const context = cv.getContext("2d")!;
    const offset = Math.min(cv.width,cv.height)*0.12;
    return [-offset,offset].map(x =>
      Array.from(context.getImageData(cv.width/2+x,cv.height/2,1,1).data.slice(0,3)));
  });
}

// Where the dividing line is, and where the browser centers the 44 px handle for the same value.
const divide = (page: Page) => page.locator("#cmpView").evaluate(view => {
  const bounds = view.getBoundingClientRect(), line = view.querySelector("#cmpLine")!.getBoundingClientRect();
  const value = view.querySelector<HTMLInputElement>("#cmpSlide")!.valueAsNumber;
  return { line: line.left + line.width / 2, handle: bounds.left + 22 + (bounds.width - 44) * value / 100, step: (bounds.width - 44) / 100 };
});

// The middle of the handle as it is painted, from its green fill just above the arrows.
async function painted(page: Page) {
  const slide = await page.locator("#cmpSlide").boundingBox();
  if (!slide) throw new Error("Missing divider");
  // 13 px above its middle the 44 px handle is still about 27 px wide inside its white edge.
  const clip = { x: slide.x, y: Math.round(slide.y + slide.height / 2) - 14, width: slide.width, height: 2 };
  const shot = (await page.screenshot({ clip })).toString("base64");
  const found = await page.evaluate(async shot => {
    const image = new Image();
    image.src = "data:image/png;base64," + shot;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext("2d")!;
    context.drawImage(image, 0, 0);
    const row = context.getImageData(0, 0, image.width, 1).data;
    const green = Array.from({ length: image.width }, (_, x) => x).filter(x => row[4 * x] === 23 && row[4 * x + 1] === 105 && row[4 * x + 2] === 78);
    return { first: green[0], last: green[green.length - 1], width: image.width };
  }, shot);
  if (found.first === undefined || found.last === undefined) throw new Error("No handle painted");
  const scale = slide.width / found.width;
  return { middle: slide.x + scale * (found.first + found.last + 1) / 2, width: scale * (found.last + 1 - found.first) };
}

test("comparison aligns the same ground, swaps sides and leaves map choices alone", async ({page}) => {
  const requests = await prepare(page);
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy","true");
  expect(requests).toEqual(["dec"]);
  await expect(page.locator("#skipDetails")).toHaveText("Skip to Property Details");
  await expect(page.locator("#c")).toHaveAccessibleName(/^Map of the property\./);
  await expect(page.locator("#zf")).toHaveAccessibleName("show the whole property");
  const camera = () => page.evaluate(() => globalThis.eval("[photo,ov,s,ox,oy,location.hash]"));
  const before = await camera();
  const open = page.getByRole("button",{name:"Compare Photos"});
  await open.click();
  const dialog = page.getByRole("dialog",{name:"Compare Photos"});
  await expect(dialog).toBeVisible();
  const divider = page.getByRole("slider",{name:"Photo Divider"});
  await expect(divider).toBeFocused();
  const jan = [176,96,50], dec = [41,118,69];
  await expect.poll(() => pair(page)).toEqual([jan,dec]);
  await page.locator("#cmpIn").click();
  await page.locator("#cmpMap").press("ArrowLeft");
  await page.locator("#cmpSwap").click();
  await expect.poll(() => pair(page)).toEqual([dec,jan]);
  await expect(divider).toHaveAttribute("aria-valuetext", "50% December 2026, 50% January 2022");
  await divider.press("Home");
  await expect.poll(() => pair(page)).toEqual([jan,jan]);
  await divider.press("End");
  await expect.poll(() => pair(page)).toEqual([dec,dec]);
  await page.locator("#cmpRight").selectOption("dec");
  await expect(page.locator("#cmpLeft")).toHaveValue("jan");
  const fit = dialog.getByRole("button", { name: "Fit Property", exact: true });
  await expect(fit).toBeInViewport({ ratio: 1 });
  expect(await fit.evaluate(button => button.scrollWidth <= button.clientWidth)).toBe(true);
  expect(await fit.evaluate(button => {
    const text = document.createRange();
    text.selectNodeContents(button);
    return text.getClientRects().length;
  }), "Fit Property stays on one line beside the zoom controls").toBe(1);
  await fit.click();
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(open).toBeFocused();
  expect(await camera()).toEqual(before);
  await expect(page.locator("#cmpMap")).toHaveAttribute("width","0");
});

test("dragging the line away from the handle moves only the divider", async ({page}) => {
  await prepare(page);
  await page.locator("#comparePhotos").click();
  const divider = page.locator("#cmpSlide");
  await expect.poll(() => pair(page)).toEqual([[176,96,50],[41,118,69]]);
  const box = await page.locator("#cmpMap").boundingBox();
  if (!box) throw new Error("Missing photo comparison");
  // Grab the line a quarter of the way down, well above the drag handle.
  const y = box.y + box.height * .25;
  await page.mouse.move(box.x + box.width / 2,y);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width * .78,y,{steps:5});
  await page.mouse.up();
  const dragged = await divide(page);
  expect(Math.abs(dragged.line - (box.x + box.width * .78))).toBeLessThanOrEqual(dragged.step / 2 + 1);
  await expect.poll(() => pair(page)).toEqual([[176,96,50],[176,96,50]]);
  await divider.press("Home");
  await expect.poll(() => pair(page)).toEqual([[41,118,69],[41,118,69]]);
});

test("the line runs through the middle of its handle and can be dragged back from either end", async ({page}) => {
  test.slow();
  await prepare(page);
  await page.locator("#comparePhotos").click();
  const divider = page.locator("#cmpSlide");
  // Zoomed in, both photos reach the edges.
  for (let i = 0; i < 4; i++) await page.locator("#cmpIn").click();
  for (const [width,height] of [[320,568],[390,844],[1375,820]]) {
    await page.setViewportSize({width,height});
    const box = await page.locator("#cmpMap").boundingBox();
    if (!box) throw new Error("Missing photo comparison");
    const pixels = (...places: number[]) => page.locator("#cmpMap").evaluate((cv: HTMLCanvasElement, places) => {
      const q = cv.width / cv.clientWidth, ctx = cv.getContext("2d")!;
      return places.map(x => Array.from(ctx.getImageData(Math.floor((x < 0 ? cv.clientWidth + x : x) * q), Math.round(cv.height / 2), 1, 1).data.slice(0, 3)));
    }, places);
    for (const [end, back1, only] of [["Home","ArrowRight",[41,118,69]],["End","ArrowLeft",[176,96,50]]] as const) {
      await divider.press(end);
      // One photo from edge to edge, and no line.
      await expect.poll(() => pixels(1, -2)).toEqual([only, only]);
      await expect(page.locator("#cmpLine")).toBeHidden();
      await expect(divider).toHaveAttribute("aria-valuetext", end === "Home" ? /^0% .+, 100% / : /^100% .+, 0% /);
      await divider.press(back1);
      await expect(page.locator("#cmpLine")).toBeVisible();
      const at = await divide(page);
      expect(Math.abs(at.line - at.handle)).toBeLessThanOrEqual(1);
      const drawn = await painted(page);
      expect(Math.abs(at.line - drawn.middle)).toBeLessThanOrEqual(1);
      expect(drawn.width).toBeGreaterThan(20);
      expect(drawn.width).toBeLessThan(34);
      // The photos have to meet at the line, not only the line at the handle.
      await expect.poll(() => pixels(at.line - box.x - 4, at.line - box.x + 4)).toEqual([[176,96,50],[41,118,69]]);
      const share = Math.round(100 * (at.handle - box.x) / box.width);
      await expect(divider).toHaveAttribute("aria-valuetext", `${share}% January 2022, ${100 - share}% December 2026`);
      // From the very end the handle can still be taken.
      await divider.press(end);
      const y = box.y + box.height * .25;
      const handle = (await divide(page)).handle;
      await page.mouse.move(handle, y);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2, y, {steps:5});
      await page.mouse.up();
      const back = await divide(page);
      expect(Math.abs(back.line - (box.x + box.width / 2))).toBeLessThanOrEqual(back.step / 2 + 1);
    }
  }
});

test("Escape closes the comparison while the map key is open", async ({page}) => {
  await prepare(page);
  await page.setViewportSize({width:390,height:844});
  await page.locator("#mk").click();
  const open = page.locator("#comparePhotos");
  // The keyboard leaves the key open.  A tap would have folded it.
  await open.focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#compare")).toBeVisible();
  await expect(page.locator("#mk")).toHaveAttribute("aria-expanded","true");
  await page.keyboard.press("Escape");
  await expect(page.locator("#compare")).toBeHidden();
  await expect(open).toBeFocused();
});

test("the spoken shares follow a change of size", async ({page}) => {
  await prepare(page);
  await page.locator("#comparePhotos").click();
  const divider = page.locator("#cmpSlide");
  for (const [width,height] of [[320,568],[1375,820]]) {
    await page.setViewportSize({width,height});
    await divider.evaluate((e: HTMLInputElement) => { if (e.value !== "78") { e.value = "78"; e.dispatchEvent(new Event("input")); } });
    const box = (await page.locator("#cmpMap").boundingBox())!;
    const share = Math.round(100 * (22 + (box.width - 44) * .78) / box.width);
    await expect(divider).toHaveAttribute("aria-valuetext", new RegExp(`^${share}% .+, ${100 - share}% `));
  }
});

test("Escape folds the map key when Share is not a window it can close", async ({page}) => {
  // Browsers without modal windows show Share as a plain open panel.
  await page.addInitScript(() => { (HTMLDialogElement.prototype as { showModal?: unknown }).showModal = undefined; });
  await prepare(page);
  await page.setViewportSize({width:390,height:844});
  const key = page.locator("#mk");
  await key.click();
  await page.locator("#share").focus();
  await page.keyboard.press("Enter");
  await expect(page.locator("#shareDialog")).toBeVisible();
  await expect(key).toHaveAttribute("aria-expanded","true");
  await page.keyboard.press("Escape");
  await expect(key).toHaveAttribute("aria-expanded","false");
});

test("Back closes a comparison and leaves the map as it was, and the next Back restores the earlier photo", async ({page}) => {
  await prepare(page);
  await page.locator('#ph [data-s="photo"]').selectOption("feb");
  await expect(page).toHaveURL(/photo=feb/);
  await page.locator("#comparePhotos").click();
  await expect(page.locator("#compare")).toBeVisible();
  await expect(page.locator("#skipDetails")).toHaveText("Skip to Property Details");
  await expect(page.locator("#c")).toHaveAccessibleName(/^Map of the property\./);
  await expect(page.locator("#zf")).toHaveAccessibleName("show the whole property");
  const camera = () => page.evaluate(() => globalThis.eval("[photo,ov,s,ox,oy,location.hash]"));
  const before = await camera();
  await page.goBack();
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("feb");
  await expect(page.locator("#cmpMap")).toHaveAttribute("width","0");
  expect(await camera()).toEqual(before);
  await page.goBack();
  await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("dec");
});

test("Back closes a comparison on a first visit instead of leaving the page", async ({page}) => {
  await prepare(page);
  const url = page.url();
  await page.locator("#comparePhotos").click();
  await expect(page.locator("#compare")).toBeVisible();
  expect(page.url()).toBe(url);
  await page.goBack();
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page.locator("#comparePhotos")).toBeFocused();
  expect(page.url()).toBe(url);
  // Forward does not open it again, and does not move the map
  await expect(page.locator("#skipDetails")).toHaveText("Skip to Property Details");
  await expect(page.locator("#c")).toHaveAccessibleName(/^Map of the property\./);
  await expect(page.locator("#zf")).toHaveAccessibleName("show the whole property");
  const camera = () => page.evaluate(() => globalThis.eval("[photo,ov,s,ox,oy,location.hash]"));
  await page.evaluate(() => globalThis.eval("zoom(2)"));
  const before = await camera();
  await page.goForward();
  await expect(page.locator("#compare")).toBeHidden();
  expect(await camera()).toEqual(before);
});

test("a comparison closed and opened again at once never leaves the page", async ({page}) => {
  await prepare(page);
  const url = page.url();
  await page.locator("#comparePhotos").click();
  await expect(page.locator("#compare")).toBeVisible();
  await page.evaluate(async () => {
    const dialog = document.getElementById("compare")!;
    for (let turn = 0; turn < 5; turn++) {
      const closed = new Promise(done => dialog.addEventListener("close", done, {once: true}));
      document.getElementById("cmpClose")!.click();
      await closed;
      document.getElementById("comparePhotos")!.click();
    }
  });
  await expect(page.locator("#compare")).toBeVisible();
  await expect.poll(() => page.evaluate(() => Boolean((history.state as { compare?: boolean } | null)?.compare))).toBe(true);
  await page.goBack();
  await expect(page.locator("#compare")).toBeHidden();
  expect(page.url()).toBe(url);
  await expect(page.locator("#comparePhotos")).toBeFocused();
});

test("closing a comparison by its button or Escape leaves no extra step for Back", async ({page}) => {
  await prepare(page);
  await page.locator('#ph [data-s="photo"]').selectOption("feb");
  await expect(page).toHaveURL(/photo=feb/);
  const compared = () => page.evaluate(() => Boolean((history.state as { compare?: boolean } | null)?.compare));
  for (const close of [() => page.locator("#cmpClose").click(), () => page.keyboard.press("Escape")]) {
    await page.locator("#comparePhotos").click();
    await expect(page.locator("#compare")).toBeVisible();
    await expect.poll(compared).toBe(true);
    await close();
    await expect(page.locator("#compare")).toBeHidden();
    await expect.poll(compared).toBe(false);
    await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("feb");
  }
  await page.goBack();
  await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("dec");
});

test("a shared link opened while comparing shows its own view, and Back returns to the earlier one", async ({page}) => {
  await prepare(page);
  await page.locator("#comparePhotos").click();
  await expect(page.locator("#compare")).toBeVisible();
  await page.evaluate(() => { location.hash = "#map=1&photo=jan&layers=d1"; });
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("jan");
  await page.goBack();
  await expect(page).not.toHaveURL(/photo=jan/);
  await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("dec");
  await expect(page.locator("#compare")).toBeHidden();
});

test("two steps back at once from a comparison restore the earlier photo", async ({page}) => {
  await prepare(page);
  await page.locator('#ph [data-s="photo"]').selectOption("feb");
  await expect(page).toHaveURL(/photo=feb/);
  await page.locator("#comparePhotos").click();
  await expect(page.locator("#compare")).toBeVisible();
  await page.evaluate(() => history.go(-2));
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page).toHaveURL(/photo=dec/);
  await expect(page.locator('#ph [data-s="photo"]')).toHaveValue("dec");
});

test("comparison never substitutes the other date when a photo fails", async ({page}) => {
  await prepare(page);
  let failed = false;
  await page.route("**/photos/jan.webp", route => {
    if (failed) return route.fallback();
    failed = true;
    return route.abort();
  });
  await page.locator("#comparePhotos").click();
  const retry = page.getByRole("button",{name:/Left photo missing/});
  await expect(retry).toBeVisible();
  await expect.poll(() => pair(page)).toEqual([[32,38,31],[41,118,69]]);
  await retry.click();
  await expect.poll(() => pair(page)).toEqual([[176,96,50],[41,118,69]]);
  await expect(retry).toBeHidden();
  await page.locator("#cmpRight").selectOption("feb");
  await expect.poll(() => pair(page)).toEqual([[176,96,50],[57,85,153]]);
  await page.locator("#cmpClose").click();
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page.locator("#retryPhoto")).toBeHidden();
});

test("changing a comparison date cancels a late overview and closing releases its images", async ({page}) => {
  await prepare(page);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  let started!: () => void;
  const arrived = new Promise<void>(resolve => { started = resolve; });
  await page.route("**/photos/jan.webp", async route => {
    started();
    await gate;
    await route.abort();
  });
  const button = page.locator("#comparePhotos");
  await button.click();
  await arrived;
  await expect(page.locator("#cmpWarnings")).toContainText("Loading left");
  await page.locator("#cmpLeft").selectOption("feb");
  release();
  await expect.poll(() => pair(page)).toEqual([[57,85,153],[41,118,69]]);
  await expect(page.locator("#cmpWarnings")).toBeEmpty();
  await page.locator("#cmpClose").click();
  await expect(page.locator("#cmpMap")).toHaveAttribute("height","0");
  await expect(page.locator("#retryPhoto")).toBeHidden();
});

test("comparison dates fit in short landscape layouts and the slider moves with the pointer", async ({page}) => {
  await prepare(page);
  await page.locator("#comparePhotos").click();
  for (const [width,height] of [[320,240],[480,256],[667,375],[390,844],[1375,820]]) {
    await page.setViewportSize({width,height});
    await expect.poll(() => page.locator("#compare").evaluate(dialog => {
      const bad = Array.from(dialog.querySelectorAll("label,button,input,select")).filter(e => {
        const bounds = e.getBoundingClientRect();
        const hit = document.elementFromPoint(bounds.left+bounds.width/2,bounds.top+bounds.height/2);
        return bounds.width < 44 || bounds.height < 44 || !e.contains(hit) ||
          (e.matches("label") && (e.scrollWidth>e.clientWidth+1 || e.scrollHeight>e.clientHeight+1));
      });
      return [dialog.scrollWidth-dialog.clientWidth, dialog.scrollHeight-dialog.clientHeight, ...bad.map(e => e.id)];
    })).toEqual([0,0]);
    const divider = page.locator("#cmpSlide");
    await divider.press("Home");
    const box = await divider.boundingBox();
    if (!box) throw new Error("Missing divider");
    await page.mouse.move(box.x+22,box.y+box.height/2);
    await page.mouse.down();
    await page.mouse.move(box.x+box.width*.76,box.y+box.height/2,{steps:5});
    await page.mouse.up();
    await expect.poll(() => divider.evaluate((e:HTMLInputElement) => e.valueAsNumber)).toBeGreaterThan(70);
    await expect.poll(() => pair(page)).toEqual([[176,96,50],[176,96,50]]);
  }
});

async function comparisonLink(page: Page) {
  const button = page.locator("#cmpShare");
  await button.click();
  const dialog = page.getByRole("dialog", { name: "Share Comparison", exact: true });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator("#copyView")).toBeFocused();
  const link = new URL(await dialog.getByLabel("Comparison link").inputValue());
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(button).toBeFocused();
  return link;
}

test("a comparison link restores both dates, the divider and the shared area", async ({ page }) => {
  await prepare(page);
  await page.locator("#comparePhotos").click();
  await page.locator("#cmpLeft").selectOption("feb");
  await page.locator("#cmpRight").selectOption("jan");
  // Keep the divider between pair()'s two central samples even on the wide desktop.
  await page.locator("#cmpSlide").fill("46");
  await page.locator("#cmpIn").click();
  await page.locator("#cmpMap").press("ArrowLeft");
  const link = await comparisonLink(page);
  const fields = new URLSearchParams(link.hash.slice(1));
  expect(link.search).toBe("");
  expect([...fields.keys()]).toEqual(["compare", "split", "area"]);
  expect(fields.get("compare")).toBe("feb,jan");
  expect(fields.get("split")).toBe("46");
  expect(fields.get("area")).toBeTruthy();
  await page.goto("about:blank");
  await page.goto(link.href);
  await expect(page.locator("#cmpLeft")).toHaveValue("feb");
  await expect(page.locator("#cmpRight")).toHaveValue("jan");
  await expect(page.locator("#cmpSlide")).toHaveValue("46");
  await expect.poll(() => pair(page)).toEqual([[57,85,153], [176,96,50]]);
  expect((await comparisonLink(page)).hash).toBe(link.hash);
  await page.goBack();
  await expect(page.locator("#compare")).toBeHidden();
  await expect(page.locator("#c")).toBeVisible();
});

test("sharing a comparison keeps private locations and measurement views out of links", async ({ page }) => {
  await prepare(page);
  for (const state of ["privateView=true", "gpsWanted=true", "setMeas(true)"]) {
    await page.evaluate(script => globalThis.eval(script), state);
    await page.locator("#comparePhotos").click();
    await page.locator("#cmpIn").click();
    await page.locator("#cmpMap").press("ArrowDown");
    // A change under the modal must not turn a private comparison into a public area.
    await page.evaluate(() => globalThis.eval("gpsWanted=false;privateView=false;setMeas(false)"));
    const link = await comparisonLink(page);
    expect([...new URLSearchParams(link.hash.slice(1)).keys()]).toEqual(["compare", "split"]);
    await page.locator("#cmpClose").click();
    await expect.poll(() => page.evaluate(() => !!history.state?.compare)).toBe(false);
  }
});

test("an invalid comparison opens the farm and an invalid area falls back to full extent", async ({ page }) => {
  await prepare(page);
  for (const hash of ["compare=jan,jan&split=40", "compare=jan,dec&split=-1", "compare=jan,dec&split=10&split=80"]) {
    await page.goto("/#" + hash);
    await expect(page.locator("#compare")).toBeHidden();
    await expect(page.locator("#msg")).toContainText("comparison is unavailable");
  }
  await page.goto("/#compare=dec,jan&split=0&area=3,4,Infinity");
  await expect(page.locator("#cmpSlide")).toHaveValue("0");
  const fields = new URLSearchParams((await comparisonLink(page)).hash.slice(1));
  expect(Object.fromEntries(fields)).toEqual({compare:"dec,jan", split:"0"});
});
