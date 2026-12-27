import { expect, test, type Page } from "@playwright/test";
import { z } from "zod";

// Turning the map.  The page's own sums are never the measure here:  each test
// works out for itself where a spot on the ground should be on the turned
// screen, and then looks at the pixels, taps there, or reads what was drawn.

const RAD = Math.PI / 180;
type Spot = [number, number];
const NUMBER = z.number().finite();
const CAMERA = z.object({ s: NUMBER.positive(), ox: NUMBER, oy: NUMBER, turn: NUMBER, W: NUMBER.positive(), H: NUMBER.positive() });
type Camera = z.infer<typeof CAMERA>;
const read = (page: Page, source: string) => page.evaluate(code => globalThis.eval(code) as unknown, source);
const camera = async (page: Page) => CAMERA.parse(await read(page, "({s,ox,oy,turn,W,H:Hh})"));
const degrees = async (page: Page) => (await camera(page)).turn / RAD;

// North up, a spot's place is scale times meters.  A turned map turns that clockwise around the ground's corner.
function place(c: Camera, [x, y]: Spot): Spot {
  const cos = Math.cos(c.turn), sin = Math.sin(c.turn);
  return [(x * cos - y * sin) * c.s + c.ox, (x * sin + y * cos) * c.s + c.oy];
}
function ground(c: Camera, [px, py]: Spot): Spot {
  const cos = Math.cos(c.turn), sin = Math.sin(c.turn), dx = (px - c.ox) / c.s, dy = (py - c.oy) / c.s;
  return [dx * cos + dy * sin, dy * cos - dx * sin];
}
const apart = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const angleOf = (from: Spot, to: Spot) => Math.atan2(to[1] - from[1], to[0] - from[0]) / RAD;
const between = (a: number, b: number) => Math.abs(((a - b) % 360 + 540) % 360 - 180);

// Puts a spot of the ground at a place on the map, at a scale and an angle.
async function look(page: Page, spot: Spot, at: Spot, scale: number, deg: number) {
  const [x, y] = place({ s: scale, ox: 0, oy: 0, turn: deg * RAD, W: 1, H: 1 }, spot);
  await read(page, `turnTo(${deg * RAD});home=null;s=${scale};ox=${at[0] - x};oy=${at[1] - y};draw();0`);
}
const middle = async (page: Page): Promise<Spot> => { const c = await camera(page); return [c.W / 2, c.H / 2]; };
// A place that no button, date box or key covers on any of the three screens.
const clear = async (page: Page): Promise<Spot> => { const c = await camera(page); return [Math.round(c.W * .42), Math.round(c.H * .6)]; };
const frames = (page: Page, count: number) => page.evaluate(async n => {
  for (let i = 0; i < n; i += 1) await new Promise(next => requestAnimationFrame(next));
}, count);
const touching = () => !!test.info().project.use.hasTouch;
async function tap(page: Page, [x, y]: Spot) {
  const position = { x, y }, canvas = page.locator("#c");
  if (touching()) await canvas.tap({ position }); else await canvas.click({ position });
}

// ---- a made-up photo:  green ground with four colored squares, each 160 meters wide
const MARKS: { at: Spot; color: string }[] = [
  { at: [760, 880], color: "#d02020" }, { at: [1160, 960], color: "#2030d0" },
  { at: [920, 1240], color: "#d0c020" }, { at: [1080, 640], color: "#a020c0" },
];
const rgb = (hex: string) => [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));

// Its close-up pieces are plain green and small.
async function withPhoto(page: Page, tiles: { x: number; y: number; w: number; h: number; src: string }[] = []) {
  const asked: string[] = [];
  const [whole, piece] = (await page.evaluate(marks => [[504, 470], [8, 8]].map(([w, h]) => {
    const canvas = document.createElement("canvas");
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#297645"; ctx.fillRect(0, 0, w, h);
    if (w > 8) for (const { at, color } of marks) { ctx.fillStyle = color; ctx.fillRect(at[0] / 4 - 20, at[1] / 4 - 20, 40, 40); }
    return canvas.toDataURL("image/png").split(",")[1];
  }), MARKS)).map(text => Buffer.from(text, "base64"));
  await page.route("**/farm-data.js", async route => {
    const response = await route.fetch();
    const photos = ["dec", "jan"].map(id => ({ id, name: id, overview: { src: `photos/${id}.webp`, w: 2016, h: 1880 }, tiles }));
    await route.fulfill({ response, body: await response.text() + "\nwindow.FARM_DATA.photos=" + JSON.stringify(photos) + ";window.FARM_DATA.sharp={};" });
  });
  await page.route("**/photos/**", async route => {
    const name = new URL(route.request().url()).pathname.split("/photos/")[1];
    if (name.startsWith("wide/")) return route.abort();
    asked.push(name);
    await route.fulfill({ contentType: "image/png", body: name.startsWith("t/") ? piece : whole });
  });
  await page.goto("/");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#ph .po").click();
  await expect(page.locator("#ph .po")).toHaveText("Show Overlays");
  return asked;
}
const pixels = (page: Page, spots: Spot[], canvas = "#c") => page.evaluate(({ spots, canvas }) => {
  const c = document.querySelector<HTMLCanvasElement>(canvas)!, q = c.width / c.clientWidth;
  return spots.map(([x, y]) => Array.from(c.getContext("2d")!.getImageData(Math.round(x * q), Math.round(y * q), 1, 1).data.slice(0, 3)));
}, { spots, canvas });
// Every colored square that should be on the screen is there, in its own color, and there are at least two.
async function expectMarks(page: Page) {
  const c = await camera(page);
  const seen = MARKS.map(m => ({ spot: place(c, m.at), color: rgb(m.color) }))
    .filter(({ spot: [x, y] }) => x > 12 && y > 12 && x < c.W - 12 && y < c.H - 12);
  expect(seen.length).toBeGreaterThan(1);
  await expect.poll(async () => (await pixels(page, seen.map(m => m.spot)))
    .every((color, i) => color.every((v, k) => Math.abs(v - seen[i].color[k]) < 12))).toBe(true);
}

// ---- real touches, through the browser's own input
async function hands(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 5 });
  const box = await page.locator("#c").boundingBox();
  if (!box) throw new Error("The map is not on the page");
  const send = (type: "touchStart" | "touchMove" | "touchEnd", points: Spot[]) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: points.map(([x, y], id) => ({ x: x + box.x, y: y + box.y, id })),
  });
  // The browser hands a move to the page with its next frame.
  const move = async (points: Spot[]) => { await send("touchMove", points); await frames(page, 2); };
  return { down: (points: Spot[]) => send("touchStart", points), move, up: () => send("touchEnd", []) };
}
const pair = ([x, y]: Spot, far: number, deg: number): [Spot, Spot] => {
  const dx = Math.cos(deg * RAD) * far / 2, dy = Math.sin(deg * RAD) * far / 2;
  return [[x - dx, y - dy], [x + dx, y + dy]];
};
// Two fingers go down, twist from one angle to another and stay down.
async function twist(page: Page, { mid, to = mid, far = 150, farTo = far, from, until, steps = 12 }: {
  mid: Spot; to?: Spot; far?: number; farTo?: number; from: number; until: number; steps?: number }) {
  const hand = await hands(page);
  await hand.down(pair(mid, far, from));
  for (let i = 1; i <= steps; i += 1) {
    const t = i / steps;
    await hand.move(pair([mid[0] + (to[0] - mid[0]) * t, mid[1] + (to[1] - mid[1]) * t], far + (farTo - far) * t, from + (until - from) * t));
  }
  return hand;
}

test("two fingers turn, move and zoom the ground between them", async ({ page }) => {
  await withPhoto(page);
  for (const way of [1, -1]) {
    const mid = await clear(page);
    await look(page, [960, 960], mid, .35, 0);
    const before = await camera(page), held = ground(before, mid), to: Spot = [mid[0] + 18, mid[1] - 26];
    const hand = await twist(page, { mid, to, far: 110, farTo: 154, from: -25 * way, until: 25 * way });
    await hand.up();
    const after = await camera(page);
    // Fifty degrees of twist, less the ten that start it, in the direction the fingers went.
    expect(Math.abs(after.turn / RAD - 40 * way)).toBeLessThan(1.5);
    expect(after.s / before.s).toBeGreaterThan(1.36);
    expect(after.s / before.s).toBeLessThan(1.44);
    expect(apart(place(after, held), to)).toBeLessThan(3);
    await expectMarks(page);
  }
});

test("an ordinary pinch never turns the map, and a twist takes hold without a jump", async ({ page }) => {
  await page.goto("/");
  const mid = await clear(page), hand = await hands(page), start = (await camera(page)).s;
  await hand.down(pair(mid, 120, -5));
  for (let deg = -4; deg <= 4; deg += 1) await hand.move(pair(mid, 150 + deg * 6, deg));
  expect((await camera(page)).s).toBeGreaterThan(start * 1.2);
  expect((await camera(page)).turn).toBe(0);
  await expect(page.locator("#zn")).toBeHidden();
  let last = 0;
  for (let deg = 5; deg <= 35; deg += 1) {
    await hand.move(pair(mid, 174, deg));
    const now = await degrees(page);
    // Each step turns the fingers by one degree.  Whole pixels add a little.
    expect(now - last).toBeLessThan(2.2);
    expect(now).toBeGreaterThanOrEqual(last - .7);
    last = now;
  }
  expect(Math.abs(last - 30)).toBeLessThan(1.5);
  await hand.up();
});

test("a finger that stays down goes on moving the turned map", async ({ page }) => {
  await withPhoto(page);
  const mid = await clear(page);
  await look(page, [960, 960], mid, .35, 0);
  const hand = await twist(page, { mid, from: -20, until: 20 });
  const [stays] = pair(mid, 150, 20);
  // The browser's touch input lifts all fingers at once, so the second one is lifted for the page alone.
  await page.evaluate(() => {
    const second = globalThis.eval("[...PT.keys()][1]") as number;
    document.getElementById("c")!.dispatchEvent(new PointerEvent("pointerup", { pointerId: second, pointerType: "touch" }));
  });
  const before = await camera(page), held = ground(before, stays), to: Spot = [stays[0] + 30, stays[1] - 24];
  await hand.move([to]);
  const after = await camera(page);
  expect(after.turn).toBe(before.turn);
  expect(apart(place(after, held), to)).toBeLessThan(2);
  await hand.up();
  await expectMarks(page);
});

test("a map let go close to north settles north up, and any other angle stays", async ({ page }) => {
  await page.goto("/");
  const mid = await clear(page);
  await (await twist(page, { mid, from: -7, until: 7 })).up();
  await expect.poll(() => degrees(page)).toBe(0);
  await expect(page.locator("#zn")).toBeHidden();
  await (await twist(page, { mid, from: -10, until: 10 })).up();
  await frames(page, 20);
  expect(Math.abs(await degrees(page) - 10)).toBeLessThan(1.5);
  // The other way around counts from where the map is, not from north.
  await (await twist(page, { mid, from: 12, until: -12 })).up();
  await expect.poll(() => degrees(page)).toBe(0);
});

// ---- the compass
const compass = (page: Page) => page.getByRole("button", { name: "Turn Map North Up" });

test("the compass points to north and puts it back up with one tap", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator("#zn")).toBeHidden();
  const start = await middle(page);
  for (const deg of [30, 90, -160]) {
    await look(page, [900, 1000], start, 1, deg);
    await expect(compass(page)).toBeVisible();
    const size = await compass(page).boundingBox();
    expect([size?.width, size?.height]).toEqual([44, 44]);
    const [north, south] = await Promise.all(["north", "south"].map(async half => {
      const box = await page.locator(`#zn .${half}`).boundingBox();
      if (!box) throw new Error("Missing needle");
      return [box.x + box.width / 2, box.y + box.height / 2] as Spot;
    }));
    const c = await camera(page);
    expect(between(angleOf(south, north), angleOf(place(c, [900, 1000]), place(c, [900, 900])))).toBeLessThan(3);
    // The small arrow beside the scale turns too.  Its letter and the scale do not.
    expect(await page.evaluate(() => ["sn", "sc", "scl"].map(id => getComputedStyle(document.getElementById(id)!).transform !== "none"))).toEqual([true, false, false]);
  }
  await compass(page).focus();
  // Every angle the map passes on the way, one for each frame.
  const angles = z.array(NUMBER).parse(await page.evaluate(async () => {
    const list: number[] = [], now = () => globalThis.eval("turn") as number;
    document.querySelector<HTMLButtonElement>("#zn")!.click();
    list.push(now());
    const began = performance.now();
    while (now() !== 0) { await new Promise(next => requestAnimationFrame(next)); list.push(now()); }
    return [performance.now() - began, ...list];
  }));
  const [took, ...way] = angles;
  expect(took).toBeGreaterThan(200);
  expect(way.length).toBeGreaterThan(3);
  expect(way.every((a, i) => !i || Math.abs(a) <= Math.abs(way[i - 1]))).toBe(true);
  expect(way.at(-1)).toBe(0);
  await expect(page.locator("#zn")).toBeHidden();
  await expect(page.locator("#c")).toBeFocused();
  expect(apart(ground(await camera(page), start), [900, 1000])).toBeLessThan(.01);
  expect(await page.evaluate(() => document.getElementById("sn")!.style.transform)).toBe("");
});

test("with reduced motion the compass works at once", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await look(page, [900, 1000], await middle(page), 1, 70);
  expect(await page.evaluate(() => { document.querySelector<HTMLButtonElement>("#zn")!.click(); return globalThis.eval("turn") as number; })).toBe(0);
});

test("moving the map while the compass turns it leaves north exactly up", async ({ page }) => {
  await page.goto("/");
  for (const next of ["zoom(1.5)", "goTract(1)", "wholeFarm()", "tpSet(true)", "mapLink()",
    "map.style.cssText='flex:none;width:300px';resized();map.style.cssText='';resized()", "cv.dispatchEvent(new WheelEvent('wheel',{deltaY:-80,cancelable:true}))"]) {
    await look(page, [900, 1000], await middle(page), 1, 70);
    await read(page, `$('zn').click();${next};0`);
    expect(await degrees(page), next).toBe(0);
  }
});

// Where everything else on the map is, without the compass and with it, in the same moment.
const RECTS = z.tuple([z.record(z.string(), z.array(NUMBER).length(4)), z.record(z.string(), z.array(NUMBER).length(4))]);
const controls = async (page: Page) => RECTS.parse(await page.evaluate(() => [0, .6].map(angle => {
  globalThis.eval(`turnTo(${angle})`);
  return Object.fromEntries([...document.querySelectorAll<HTMLElement>("#map,#full,#zc button,#tl,#ph,#ph *,#sc,#ml,#mk,#msg,#card")]
    .filter(e => e.id !== "zn" && e.offsetWidth && getComputedStyle(e).visibility === "visible")
    .map((e, i) => { const r = e.getBoundingClientRect(); return [e.id || `part ${i}`, [r.left, r.top, r.right, r.bottom]]; }));
})));

for (const text of [1, 2]) {
  test(`the compass covers and moves nothing on short screens, text at ${text * 100}%`, async ({ page }) => {
    for (const [width, height] of [[844, 390], [667, 375], [568, 320], [390, 844], [320, 568]]) {
      await page.setViewportSize({ width, height });
      await page.goto("/");
      if (text > 1) await page.evaluate(times => {
        const sizes = [...document.querySelectorAll<HTMLElement>("#map *")].map(e => [e, parseFloat(getComputedStyle(e).fontSize)] as const);
        for (const [e, px] of sizes) e.style?.setProperty("font-size", px * times + "px", "important");
      }, text);
      await frames(page, 3);
      const [without, beside] = await controls(page);
      expect(beside).toEqual(without);
      // Its whole face can be tapped:  nothing lies over it, and it is inside the map.
      expect(await compass(page).evaluate(button => {
        const r = button.getBoundingClientRect(), m = document.getElementById("map")!.getBoundingClientRect();
        const face = [.06, .5, .94].flatMap(a => [.06, .5, .94].map(b => document.elementFromPoint(r.left + r.width * a, r.top + r.height * b)));
        return [r.width, r.height, r.top >= m.top && r.bottom <= m.bottom && r.left >= m.left && r.right <= m.right, face.every(e => button.contains(e))];
      }), `${width}x${height}`).toEqual([44, 44, true, true]);
      const at = await compass(page).boundingBox();
      if (!at) throw new Error("Missing compass");
      const over = Object.entries(beside).filter(([id, [l, t, r, b]]) => !["map", "tl"].includes(id) &&
        l < at.x + 44 - .5 && r > at.x + .5 && t < at.y + 44 - .5 && b > at.y + .5).map(([id]) => id);
      expect(over, `${width}x${height}`).toEqual([]);
    }
  });
}

test("the compass stays in reach beside an open card and an open drawer", async ({ page }) => {
  await page.goto("/");
  const reachable = () => compass(page).evaluate(button => {
    const r = button.getBoundingClientRect();
    return [.1, .5, .9].every(b => button.contains(document.elementFromPoint(r.left + 22, r.top + r.height * b)));
  });
  await read(page, "turnTo(.6);goSpot(D.spots[3].n);0");
  await expect(page.locator("#card")).toBeVisible();
  await expect.poll(reachable).toBe(true);
  await page.locator("#card .x").click();
  await page.locator("#zl").click();
  await expect(page.locator("#tp")).toBeVisible();
  await expect.poll(reachable).toBe(true);
});

// ---- without two fingers
test("Shift and dragging turns the map with the pointer, and a plain drag does not", async ({ page }) => {
  await withPhoto(page);
  const box = await page.locator("#c").boundingBox(), [x, y] = await middle(page);
  if (!box) throw new Error("The map is not on the page");
  await look(page, [960, 960], [x, y], .35, 0);
  const drag = async (from: number, to: number) => {
    // Around the lower left of the middle, which no button covers on any screen.
    const at = (deg: number): Spot => [box.x + x + Math.cos((deg + 80) * RAD) * 74, box.y + y + Math.sin((deg + 80) * RAD) * 74];
    await page.mouse.move(...at(from));
    await page.mouse.down();
    for (let i = 1; i <= 10; i += 1) await page.mouse.move(...at(from + (to - from) * i / 10));
    await page.mouse.up();
  };
  await page.keyboard.down("Shift");
  await drag(20, 100);
  await page.keyboard.up("Shift");
  const turned = await camera(page);
  expect(Math.abs(turned.turn / RAD - 80)).toBeLessThan(2);
  expect(apart(ground(turned, [x, y]), [960, 960])).toBeLessThan(.01);
  await expectMarks(page);
  expect(await page.evaluate(() => String(getSelection()))).toBe("");
  await drag(20, 60);
  expect((await camera(page)).turn).toBe(turned.turn);
  // Let go close to north, it settles there as it does under two fingers.
  await page.keyboard.down("Shift");
  await drag(100, 23);
  await page.keyboard.up("Shift");
  await expect.poll(() => degrees(page)).toBe(0);
});

test("Shift and an arrow turn the map by 15 degrees, and plain arrows move the way they point", async ({ page }) => {
  await withPhoto(page);
  const map = page.locator("#c"), mid = await middle(page);
  await look(page, [960, 960], mid, .35, 0);
  await map.press("Shift+ArrowLeft");
  expect(await degrees(page)).toBeCloseTo(15, 9);
  await expect(page.locator("#ann")).toHaveText("Map turned.");
  await map.press("Shift+ArrowRight");
  expect(await degrees(page)).toBe(0);
  await expect(page.locator("#ann")).toHaveText("North is up.");
  await map.press("Shift+ArrowRight");
  expect(await degrees(page)).toBeCloseTo(-15, 9);
  expect(apart(ground(await camera(page), mid), [960, 960])).toBeLessThan(.01);
  await look(page, [960, 960], mid, .35, 90);
  for (const [key, dx, dy] of [["ArrowRight", 70, 0], ["ArrowDown", 0, 70], ["ArrowLeft", -70, 0], ["ArrowUp", 0, -70]] as const) {
    const ahead = ground(await camera(page), [mid[0] + dx, mid[1] + dy]);
    await map.press(key);
    expect(apart(place(await camera(page), ahead), mid), key).toBeLessThan(.01);
  }
  expect(await degrees(page)).toBeCloseTo(90, 9);
  await expectMarks(page);
  await page.locator("#t-help").click();
  await expect(page.locator("#p-help")).toContainText("To turn it, twist two fingers, or hold Shift and drag or press the left or right arrow.");
});

// ---- what is drawn
test("the photo, the outlines and the filled areas turn together", async ({ page }) => {
  await withPhoto(page);
  for (const deg of [30, 90, 200, -45]) {
    await look(page, [960, 960], await middle(page), .35, deg);
    await expectMarks(page);
  }
  // The shaded squares:  the middle of a square that is well inside its neighbors looks the same at every angle.
  await page.locator("#ph .po").click();
  await read(page, "for(const o of OV)o.put(false);shade='den';refresh();0");
  const SQUARES = z.array(z.tuple([NUMBER, NUMBER])).min(3);
  const squares = SQUARES.parse(await read(page, "D.tracts.slice(1,4).map(t=>{const c=CELLS.den.find(c=>Math.hypot(c[0]-t.x,c[1]-t.y)<150);return[c[0]+10,c[1]+10]})"));
  for (const square of squares) {
    const at = await clear(page), colors: number[][] = [];
    for (const deg of [0, 30, 90, 200]) {
      await look(page, square, at, 4, deg);
      await frames(page, 2);
      colors.push((await pixels(page, [at]))[0]);
    }
    for (const color of colors.slice(1)) expect(Math.max(...color.map((v, i) => Math.abs(v - colors[0][i])))).toBeLessThan(6);
  }
});

test("the areas of an older photo keep their colors, patterns and edges on the turned map", async ({ page }) => {
  // Made-up areas in quarters around the middle of the map:  pine, water and mixed trees, and nothing in the last.
  // Each cell of the picture is a meter, and its gray is five times eight per tract plus the kind.
  const areas = Buffer.from(await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 2016; canvas.height = 1880;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#000"; ctx.fillRect(0, 0, 2016, 1880);
    for (const [kind, x, y] of [[1, 0, 0], [6, 1008, 0], [3, 0, 940]]) { const v = 5 * (8 + kind); ctx.fillStyle = `rgb(${v},${v},${v})`; ctx.fillRect(x, y, 1008, 940); }
    return canvas.toDataURL("image/png").split(",")[1];
  }), "base64");
  await page.route("**/areas/p2022.png", route => route.fulfill({ contentType: "image/png", body: areas }));
  await withPhoto(page);
  await page.locator("#ph .po").click();
  await read(page, "setPhoto('p2022');for(const o of OV)o.put(o.k==='areas');refresh();0");
  await expect.poll(() => read(page, "!!areaNow()")).toBe(true);
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  const mid = await middle(page), north: number[][] = [];
  const colorsAround = async (spot: Spot) => {
    const [x, y] = place(await camera(page), spot);
    return new Set((await pixels(page, Array.from({ length: 121 }, (_, i): Spot => [x - 5 + i % 11, y - 5 + Math.floor(i / 11)]))).map(String)).size;
  };
  for (const deg of [0, 30, 200]) {
    await look(page, [1008, 940], mid, 3, deg);
    await frames(page, 2);
    const c = await camera(page);
    // Close to the corner where all four meet, and further in.
    const plain = await pixels(page, ([[-2, -2], [2, -2], [2, 2], [-25, -25], [25, -25], [25, 25]] as Spot[]).map(([x, y]) => place(c, [1008 + x, 940 + y])));
    if (!deg) {
      north.push(...plain);
      for (const [i, j] of [[0, 1], [1, 2], [0, 2]]) expect(Math.max(...plain[i].map((v, k) => Math.abs(v - plain[j][k])))).toBeGreaterThan(30);
    }
    for (const [i, color] of plain.entries()) expect(Math.max(...color.map((v, k) => Math.abs(v - north[i][k]))), `spot ${i} at ${deg}`).toBeLessThan(4);
    expect(await colorsAround([983, 915]), `plain pine at ${deg}`).toBe(1);
    expect(await colorsAround([983, 965]), `striped mixed trees at ${deg}`).toBeGreaterThan(1);
  }
});

test("the thin lines where a photo shows no ground turn with the map and fill the screen", async ({ page }) => {
  await withPhoto(page);
  // This photo covers one tract only.
  await page.locator("#ph select[data-s=photo]").selectOption("p2019");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  for (const deg of [0, 30, 200, -50]) {
    await look(page, [300, 1400], await middle(page), 2, deg);
    await frames(page, 2);
    const { way, plain } = z.object({ way: NUMBER, plain: NUMBER }).parse(await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>("#c")!, pen = c.getContext("2d")!, q = window.devicePixelRatio, n = Math.round(80 * q);
      const d = pen.getImageData(Math.round(c.width / 2 - n / 2), Math.round(c.height / 2 - n / 2), n, n).data;
      const green = (x: number, y: number) => d[(y * n + x) * 4 + 1], far = 5 * q, edge = Math.ceil(far);
      // Along the lines the color stays the same, so that is the way with the least change over a short step.
      let way = 0, least = Infinity;
      for (let deg = 0; deg < 180; deg += 1) {
        const dx = Math.round(Math.cos(deg * Math.PI / 180) * far), dy = Math.round(Math.sin(deg * Math.PI / 180) * far);
        let change = 0;
        for (let y = edge; y < n - edge; y += 1) for (let x = edge; x < n - edge; x += 1) change += Math.abs(green(x, y) - green(x + dx, y + dy));
        if (change < least) { least = change; way = deg; }
      }
      // Corners of the screen with nothing but the plain background.
      const m = Math.round(24 * q), corners = [[0, 0], [c.width - m, 0], [0, c.height - m], [c.width - m, c.height - m]];
      const plain = corners.filter(([x, y]) => new Set(new Uint32Array(pen.getImageData(x, y, m, m).data.buffer)).size < 2).length;
      return { way, plain };
    }));
    // With north up they rise to the right.
    expect(between(way * 2, (135 + deg) * 2) / 2, `lines at ${deg}`).toBeLessThan(8);
    expect(plain, `bare corners at ${deg}`).toBe(0);
  }
});

// The land around the farm in flat colors.  The March 2024 photo has wider land of its own, blue;  every other wider photo is red.
// The photo of one tract has a small see-through square in its middle, 18 by 17 meters.
const HOLE = { x: 1271, y: 891.5, w: 18, h: 17 };
async function withLand(page: Page, first?: () => Promise<void>) {
  const colors = ["#297645", "#e02020", "#2020e0"];
  const [ground, red, blue, holed] = (await page.evaluate(colors => [...colors, "hole"].map(color => {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = color === "hole" ? 1440 : 32;
    const ctx = canvas.getContext("2d")!, m = canvas.width / 80;
    ctx.fillStyle = color === "hole" ? colors[0] : color;
    ctx.fillRect(0, 0, canvas.width, canvas.width);
    if (color === "hole") ctx.clearRect(39 * m, 39 * m, 2 * m, 2 * m);
    return canvas.toDataURL("image/png").split(",")[1];
  }), colors)).map(text => Buffer.from(text, "base64"));
  await page.route("**/farm-data.js", async route => {
    const response = await route.fetch();
    const photos = [{ id: "dec", name: "dec", overview: { src: "photos/dec.webp", w: 2016, h: 1880 }, tiles: [] }];
    await route.fulfill({ response, body: await response.text() + "\nwindow.FARM_DATA.photos=" + JSON.stringify(photos) + ";window.FARM_DATA.sharp={};" });
  });
  await page.route("**/photos/**", route => {
    const name = new URL(route.request().url()).pathname.split("/photos/")[1];
    const body = name === "wide/p2024.webp" ? blue : name.startsWith("wide/") ? red : name.startsWith("p2019/") ? holed : ground;
    return route.fulfill({ contentType: "image/png", body });
  });
  await first?.();
  await page.goto("/");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  await page.locator("#ph .po").click();
  await expect(page.locator("#ph .po")).toHaveText("Show Overlays");
}
// The box around a turned screen has empty corners.  This is a place for a small box of the ground in one of them:  inside that box, and off the screen.
async function besideTheScreen(page: Page, { w, h }: { w: number; h: number }, scale: number, deg: number): Promise<Spot> {
  await look(page, [0, 0], [0, 0], scale, deg);
  const c = await camera(page), corners = ([[0, 0], [c.W, 0], [0, c.H], [c.W, c.H]] as Spot[]).map(p => ground(c, p));
  const xs = corners.map(p => p[0]), ys = corners.map(p => p[1]);
  const left = Math.min(...xs) + 1, right = Math.max(...xs) - 1 - w, top = Math.min(...ys) + 1, bottom = Math.max(...ys) - 1 - h;
  const found = ([[left, top], [right, top], [left, bottom], [right, bottom]] as Spot[]).find(([x, y]) => {
    const on = ([[x, y], [x + w, y], [x, y + h], [x + w, y + h]] as Spot[]).map(p => place(c, p));
    return on.every(p => p[0] < -9) || on.every(p => p[0] > c.W + 9) || on.every(p => p[1] < -9) || on.every(p => p[1] > c.H + 9);
  });
  if (!found) throw new Error("No empty corner is large enough");
  return place(c, found);
}

test("the land around the farm turns with the map", async ({ page }) => {
  await withLand(page);
  await page.locator("#ph select[data-s=photo]").selectOption("p2024");
  const mid = await middle(page), colorAt = async (spot: Spot) => (await pixels(page, [place(await camera(page), spot)]))[0];
  const main = ([r, g, b]: number[]) => r > g + 40 && r > b + 40 ? "red" : b > r + 40 && b > g + 40 ? "blue" : g > r + 40 && g > b + 20 ? "green" : "none";
  // This photo reaches 200 meters west, 160 east, 240 north and 260 south.  Beyond that edge the map uses imagery from another date.
  for (const deg of [30, 200]) for (const [own, other, farm] of [
    [[-185, 900], [-215, 900], [15, 900]], [[2161, 900], [2191, 900], [2001, 900]],
    [[1000, -225], [1000, -255], [1000, 15]], [[1000, 2125], [1000, 2155], [1000, 1865]],
  ] as Spot[][]) {
    await look(page, own, mid, .5, deg);
    await expect.poll(async () => main(await colorAt(own)), `its own land at ${deg}`).toBe("blue");
    await expect.poll(async () => main(await colorAt(other)), `the other date at ${deg}`).toBe("red");
    expect((await colorAt(other))[0]).toBeLessThan(0xe0 * .7);
    await look(page, farm, mid, 2, deg);
    await frames(page, 2);
    expect(main(await colorAt(farm)), `the farm at ${deg}`).toBe("green");
  }
});

test("no white line shows where a photo's empty part ends on the turned map", async ({ page }) => {
  // The farm's photo is green in the middle and white, so empty, all around.  A cover hides the white, and the land of another date shows in it.
  await withLand(page, async () => {
    const framed = Buffer.from((await page.evaluate(() => {
      const canvas = document.createElement("canvas");
      canvas.width = 2016;
      canvas.height = 1880;
      const ctx = canvas.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, 2016, 1880);
      ctx.fillStyle = "#297645";
      ctx.fillRect(100, 100, 1816, 1680);
      return canvas.toDataURL("image/png").split(",")[1];
    })), "base64");
    await page.route("**/photos/dec.webp", route => route.fulfill({ contentType: "image/png", body: framed }));
  });
  const mid = await middle(page);
  // The four edges of the photo lie at 0 and 2016 meters across, and at 0 and 1880 down.
  for (const deg of [20, 45, 200]) for (const [edge, along] of [[[0, 900], [0, 1]], [[2016, 900], [0, 1]], [[1000, 0], [1, 0]], [[1000, 1880], [1, 0]]] as Spot[][]) {
    await look(page, edge, mid, .5, deg);
    await frames(page, 2);
    const c = await camera(page), across: Spot = [along[1], along[0]], spots: Spot[] = [];
    for (let a = -20; a <= 20; a += 5) for (let b = -6; b <= 6; b += 1) spots.push(place(c, [edge[0] + along[0] * a + across[0] * b, edge[1] + along[1] * a + across[1] * b]));
    // The land here is a dark red.  White that shines through raises its green and blue.
    await expect.poll(async () => Math.max(...(await pixels(page, spots)).map(p => Math.max(p[1], p[2]))), `the edge at ${edge} turned by ${deg}`).toBeLessThan(45);
  }
  // Where the green ends, 100 meters inside each edge, a turned map shows no more white than one with north up.  Seen from far away a pixel is many meters wide.
  const whitest = async (deg: number, edge: Spot, along: Spot) => {
    await look(page, edge, mid, .2, deg);
    await frames(page, 2);
    const c = await camera(page), spots: Spot[] = [];
    for (let a = -200; a <= 200; a += 5) for (let b = -15; b <= 15; b += 5) spots.push(place(c, [edge[0] + along[0] * a + along[1] * b, edge[1] + along[1] * a + along[0] * b]));
    return Math.max(...(await pixels(page, spots)).map(p => Math.min(p[0], p[1], p[2])))
  };
  for (const [edge, along] of [[[100, 900], [0, 1]], [[1916, 900], [0, 1]], [[1000, 100], [1, 0]], [[1000, 1780], [1, 0]]] as Spot[][]) {
    const plain = await whitest(0, edge, along);
    for (const deg of [20, 45, 200]) expect(await whitest(deg, edge, along), `where the photo ends at ${edge} turned by ${deg}`).toBeLessThan(plain + 25);
  }
});

test("the key credits the surrounding image only while some is on the turned screen", async ({ page }) => {
  await withLand(page);
  await page.locator("#ph select[data-s=photo]").selectOption("p2019");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  const { W } = await camera(page), scale = W / 150, named = page.locator("#keyContent .lg.wd"), hole: Spot = [HOLE.x, HOLE.y];
  for (const deg of [30, 200]) {
    // The hole lies in an empty corner of the box around the turned screen, so no other date is needed.
    await look(page, hole, await besideTheScreen(page, HOLE, scale, deg), scale, deg);
    await expect(named, `beside the screen at ${deg}`).toHaveCount(0);
    await look(page, [HOLE.x + HOLE.w / 2, HOLE.y + HOLE.h / 2], await clear(page), scale, deg);
    await expect(named, `on the screen at ${deg}`).toHaveText(/^Surrounding imagery from .+ \(.+\)$/);
    // A place in the middle of the photo, with the hole behind it.
    await look(page, hole, await besideTheScreen(page, HOLE, scale, deg), scale, deg);
    await expect(named, `beside the screen again at ${deg}`).toHaveCount(0);
  }
});

// Land around the farm that never arrives.  Once this is done the page's clock stands still, so each wait is exact.
async function withFailingLand(page: Page) {
  const state = { tried: 0 };
  await page.clock.install({ time: new Date("2025-01-01T00:00:00Z") });
  await withLand(page, () => page.route("**/photos/wide/**", route => { state.tried += 1; return route.abort(); }));
  return {
    state,
    stop: () => page.clock.pauseAt(new Date("2025-01-01T01:00:00Z")),
    // Loading and painting need the clock to move, in steps far shorter than any wait.
    reach: async (n: number, label: string) => {
      await expect.poll(async () => { await page.clock.runFor(5); return state.tried; }, label).toBe(n);
      await expect.poll(() => read(page, "Object.values(wideIm).every(w=>w.again>0)"), label).toBe(true);
    },
  };
}

test("land that failed is asked for again only while it is on the turned screen", async ({ page }) => {
  const { state, stop, reach } = await withFailingLand(page);
  await page.locator("#ph select[data-s=photo]").selectOption("p2019");
  await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
  const scale = (await camera(page)).W / 150, hole: Spot = [HOLE.x, HOLE.y], middle: Spot = [HOLE.x + HOLE.w / 2, HOLE.y + HOLE.h / 2];
  await stop();
  for (const deg of [30, 200]) {
    // The hole lies in an empty corner of the box around the turned screen.
    const beside = await besideTheScreen(page, HOLE, scale, deg);
    await look(page, hole, beside, scale, deg);
    await page.clock.runFor(60_000);
    const before = state.tried;
    await page.clock.runFor(60_000);
    expect(state.tried, `beside the screen at ${deg}`).toBe(before);
    const on = await clear(page);
    await look(page, middle, on, scale, deg);
    await reach(before + 1, `on the screen at ${deg}`);
    await page.clock.runFor(15_000);
    await reach(before + 2, `again on its own at ${deg}`);
    // The next try is due in another fifteen seconds, but by then nobody would see it.
    await look(page, hole, beside, scale, deg);
    await page.clock.runFor(60_000);
    expect(state.tried, `beside the screen again at ${deg}`).toBe(before + 2);
    await look(page, middle, on, scale, deg);
    await reach(before + 3, `back on the screen at ${deg}`);
  }
});

test("turning the map is a move by the visitor:  land that was given up is asked for again", async ({ page }) => {
  const { state, stop, reach } = await withFailingLand(page);
  // The farm's corner is in the middle, so a turn around the middle changes the angle and nothing else.
  await look(page, [0, 0], await middle(page), .5, 30);
  await stop();
  // The map asks a few times on its own and then stops.
  await expect.poll(async () => {
    await page.clock.runFor(5_000);
    return read(page, "Object.keys(wideIm).length===1&&Object.values(wideIm).every(w=>w.again>0&&!w.timer&&w.tries>=WIDE_TRIES)");
  }, { intervals: [50], timeout: 20_000 }).toBe(true);
  const given = state.tried, before = await camera(page);
  await page.clock.runFor(120_000);
  expect(state.tried).toBe(given);
  await page.locator("#c").press("Shift+ArrowLeft");
  const after = await camera(page);
  expect(after.turn / RAD).toBeCloseTo(45, 9);
  expect([after.s, after.ox, after.oy]).toEqual([before.s, before.ox, before.oy]);
  await reach(given + 1, "after the turn");
  await page.clock.runFor(15_000);
  await reach(given + 2, "and again on its own");
});

// ---- the ground changes:  outlines close up, and from afar a small diamond for a place too small to see
const CHANGED = "/#map=1&photo=dec&layers=chg";
const CHANGES = z.array(z.object({ name: z.string().min(1), ring: z.array(z.tuple([NUMBER, NUMBER])).min(4) })).min(5);
async function changes(page: Page) {
  return CHANGES.parse(await read(page, "D.changes.map(c=>({name:c.title,ring:c.r}))")).map(({ name, ring }) => {
    const xs = ring.map(p => p[0]), ys = ring.map(p => p[1]), l = Math.min(...xs), r = Math.max(...xs), t = Math.min(...ys), b = Math.max(...ys);
    const sides = ring.slice(1).map(([x, y], i): Spot => [(x + ring[i][0]) / 2, (y + ring[i][1]) / 2]);
    // The spot inside that is farthest from every side.
    let heart: Spot = [l, t], room = 0;
    for (let x = l; x < r; x += .5) for (let y = t; y < b; y += .5) if (inside(ring, [x, y])) {
      const free = Math.min(...[...ring, ...sides].map(p => apart(p, [x, y])));
      if (free > room) { room = free; heart = [x, y]; }
    }
    return { name, sides, heart, middle: [(l + r) / 2, (t + b) / 2] as Spot, size: Math.max(r - l, b - t), beside: [r + 6, (t + b) / 2] as Spot };
  });
}
// The layer's yellow around some places of a canvas, as a text of 0 and 1 for each.
const yellow = async (page: Page, spots: Spot[], reach: number, canvas = "#c") => z.array(z.string().regex(/^[01]+$/)).parse(await page.evaluate(({ spots, reach, canvas }) => {
  const pen = document.querySelector<HTMLCanvasElement>(canvas)!.getContext("2d")!, q = canvas==="#paper" ? pen.canvas.width / (globalThis.eval("W") as number) : window.devicePixelRatio, n = Math.round(reach * q);
  return spots.map(([x, y]) => {
    const d = pen.getImageData(Math.round(x * q) - n, Math.round(y * q) - n, 2 * n + 1, 2 * n + 1).data;
    return Array.from({ length: d.length / 4 }, (_, i) => d[i * 4] > 225 && d[i * 4 + 1] > 200 && d[i * 4 + 2] < 70 ? 1 : 0).join("");
  });
}, { spots, reach, canvas }));
// How much of a dashed outline is where it should be on the screen, or on the printed page.
async function outlined(page: Page, sides: Spot[], canvas = "#c") {
  const c = await camera(page), seen = sides.map(p => place(c, p)).filter(([x, y]) => x > 8 && y > 8 && x < c.W - 8 && y < c.H - 8);
  expect(seen.length).toBeGreaterThan(3);
  return (await yellow(page, seen, 5, canvas)).filter(text => text.includes("1")).length / seen.length;
}

test("the ground changes turn with the map, and their diamonds stay upright and in place", async ({ page }) => {
  test.slow();
  await page.goto(CHANGED);
  const at = await clear(page), list = await changes(page), upright: string[] = [];
  for (const deg of [0, 30, 200, -45]) for (const [i, { name, sides, middle, size }] of list.entries()) {
    // Just too small to see:  a diamond, the same at every angle, on the middle of the place.
    await look(page, middle, at, 11.5 / size, deg);
    await frames(page, 2);
    const [diamond] = await yellow(page, [at], 6);
    expect(diamond, name).toContain("1");
    upright[i] ??= diamond;
    expect(diamond === upright[i], `the diamond of ${name} at ${deg}`).toBe(true);
    // A little closer, the outline is there instead.
    await look(page, middle, at, 13 / size, deg);
    await frames(page, 2);
    expect((await yellow(page, [at], 6))[0] === diamond, `the outline of ${name} at ${deg}`).toBe(false);
    await look(page, middle, at, 6, deg);
    await frames(page, 2);
    expect(await outlined(page, sides), `the sides of ${name} at ${deg}`).toBeGreaterThan(.7);
  }
});

test("a tap or Enter opens the card of the ground change there at every angle", async ({ page }) => {
  test.slow();
  await page.goto(CHANGED);
  const at = await clear(page), mid = await middle(page), list = await changes(page), card = page.locator("#card"), title = card.locator("h3");
  const opens = async (name: string, how: string) => {
    await expect(card, `${name}, ${how}`).toBeVisible();
    await expect(title, how).toHaveText(name);
    await read(page, "closeCard();0");
  };
  for (const deg of [30, 200]) for (const { name, heart, middle, beside, size } of list) {
    await look(page, heart, at, 6, deg);
    await tap(page, at);
    await opens(name, `tapped at ${deg}`);
    // Six meters east of it the same tap opens nothing.
    await look(page, beside, at, 6, deg);
    await tap(page, at);
    await expect(card, `beside ${name} at ${deg}`).toBeHidden();
    // On its diamond.
    await look(page, middle, at, 11.5 / size, deg);
    await tap(page, at);
    await opens(name, `its diamond at ${deg}`);
    await look(page, heart, mid, 6, deg);
    await page.locator("#c").press("Enter");
    await opens(name, `Enter at ${deg}`);
  }
});

test("a ground change stays clear of its own card on a turned phone map", async ({ page }) => {
  test.skip(!touching(), "a phone's card covers part of the map");
  await page.goto(CHANGED);
  const c = await camera(page), low: Spot = [Math.round(c.W * .5), Math.round(c.H * .8)];
  for (const deg of [30, 200]) for (const { name, heart, middle } of (await changes(page)).slice(1, 3)) {
    await look(page, heart, low, 6, deg);
    await tap(page, low);
    await expect(page.locator("#card h3")).toHaveText(name);
    await expect(page.locator("#card")).toBeVisible();
    // Its card lies over the place that was tapped, so the map moved.
    const under = async (spot: Spot) => page.evaluate(([x, y]) => {
      const r = document.getElementById("c")!.getBoundingClientRect(), e = document.elementFromPoint(r.left + x, r.top + y);
      return e?.closest("#card") ? "card" : e?.id;
    }, spot);
    expect(await under(low)).toBe("card");
    await expect.poll(async () => under(place(await camera(page), middle)), `${name} at ${deg}`).toBe("c");
    expect(between(await degrees(page), deg)).toBeLessThan(1e-9);
    await read(page, "closeCard();0");
  }
});

test("a turned print holds the ground changes in their places", async ({ page }) => {
  await page.goto(CHANGED);
  const mid = await middle(page), [{ middle: spot, sides }] = await changes(page);
  for (const deg of [30, 200]) {
    await look(page, spot, mid, 6, deg);
    await read(page, "dispatchEvent(new Event('beforeprint'));0");
    expect(await outlined(page, sides, "#paper"), `at ${deg}`).toBeGreaterThan(.7);
    await read(page, "dispatchEvent(new Event('afterprint'));0");
  }
});

test("names, numbers and heights are drawn upright, where their ground is", async ({ page }) => {
  await page.addInitScript(() => {
    const texts: unknown[] = [], own = CanvasRenderingContext2D.prototype.fillText;
    (window as unknown as { __texts: unknown[] }).__texts = texts;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) {
      const t = this.getTransform(), q = window.devicePixelRatio || 1;
      if (this.canvas.id === "c") texts.push([String(text), t.a / q, t.b / q, (t.a * x + t.c * y + t.e) / q, (t.b * x + t.d * y + t.f) / q]);
      own.call(this, text, x, y, ...rest);
    };
  });
  // Made-up heights of the ground:  round hills, each with one line, 60 meters from its middle.
  const hills: Spot[] = [];
  for (let x = 100; x < 2016; x += 130) for (let y = 100; y < 1880; y += 130) hills.push([x, y]);
  await page.route("**/topo/contours.json", route => route.fulfill({ json: { 330: hills.map(([x, y]) => {
    const line = Array.from({ length: 73 }, (_, i): Spot => [Math.round((x + 60 * Math.cos(i * 5 * RAD)) * 10), Math.round((y + 60 * Math.sin(i * 5 * RAD)) * 10)]);
    return line.flatMap((p, i) => i ? [p[0] - line[i - 1][0], p[1] - line[i - 1][1]] : p);
  }) } }));
  await page.goto("/");
  const TEXTS = z.array(z.tuple([z.string(), NUMBER, NUMBER, NUMBER, NUMBER]));
  const NAMED = z.array(z.object({ n: z.coerce.string(), at: z.tuple([NUMBER, NUMBER]) }));
  const tracts = NAMED.parse(await read(page, "D.tracts.map(t=>({n:t.n,at:[t.x,t.y]}))"));
  const clusters = NAMED.parse(await read(page, "D.spots.map(t=>({n:t.n,at:[t.x,t.y]}))"));
  await read(page, "for(const o of OV)o.put(o.k==='clus');topoSet('cont',true);refresh();0");
  for (const deg of [30, 90, 200, 300]) {
    for (const { spot, scale } of [{ spot: tracts[2].at, scale: 1.6 }, { spot: clusters[0].at, scale: 1.2 }]) {
      await look(page, spot, await clear(page), scale, deg);
      let texts: z.infer<typeof TEXTS> = [];
      await expect.poll(async () => {
        await page.evaluate(() => { (window as unknown as { __texts: unknown[] }).__texts.length = 0; globalThis.eval("paint(true)"); });
        texts = TEXTS.parse(await page.evaluate(() => (window as unknown as { __texts: unknown[] }).__texts));
        return texts.some(([text]) => text === "330");
      }).toBe(true);
      const c = await camera(page), named = new Set([...tracts, ...clusters].map(p => p.n));
      const upright = texts.filter(([text]) => named.has(text));
      expect(upright.length).toBeGreaterThan(0);
      for (const [text, cos, sin, x, y] of upright) {
        expect([text, cos, sin]).toEqual([text, expect.closeTo(1, 6), expect.closeTo(0, 6)]);
        const homes = [...tracts, ...clusters].filter(p => p.n === text).map(p => place(c, p.at));
        expect(Math.min(...homes.map(h => apart(h, [x, y]))), text).toBeLessThan(40);
      }
      // A height on a contour line follows its line, but never upside down.
      for (const [, cos, sin, x, y] of texts.filter(([text]) => text === "330")) {
        expect(cos).toBeGreaterThan(-.01);
        const from = ground(c, [x, y]), hill = hills.reduce((a, b) => apart(a, from) < apart(b, from) ? a : b);
        expect(Math.abs(apart(hill, from) - 60)).toBeLessThan(1);
        const out = angleOf(place(c, hill), [x, y]) * RAD;
        expect(Math.abs(cos * Math.cos(out) + sin * Math.sin(out))).toBeLessThan(.06);
      }
    }
  }
});

test("only the photo pieces on the turned screen are loaded", async ({ page }) => {
  // Hundreds of pieces go through the test, which takes a while on a busy computer.
  test.slow();
  const size = 72, tiles: { x: number; y: number; w: number; h: number; src: string }[] = [];
  for (let r = 0; r * size < 1880; r += 1) for (let c = 0; c * size < 2016; c += 1)
    tiles.push({ x: c * size, y: r * size, w: size, h: Math.min(size, 1880 - r * size), src: `photos/t/${c}_${r}.webp` });
  const asked = await withPhoto(page, tiles);
  const counts: number[] = [];
  for (const deg of [0, 30, 45, 90]) {
    // A fresh page each time opens at the whole-farm scale, where no piece is needed.
    await page.goto("/");
    await expect(page.locator("#c")).not.toHaveAttribute("aria-busy", "true");
    asked.length = 0;
    await look(page, [1003, 947], await middle(page), 1.7, deg);
    const c = await camera(page), needed = new Set<string>(), near = new Set<string>();
    for (let x = -4; x <= c.W + 4; x += 4) for (let y = -4; y <= c.H + 4; y += 4) {
      const [a, b] = ground(c, [x, y]), name = `t/${Math.floor(a / size)}_${Math.floor(b / size)}.webp`;
      near.add(name);
      if (x > 2 && y > 2 && x < c.W - 2 && y < c.H - 2) needed.add(name);
    }
    await expect.poll(() => [...needed].filter(name => !asked.includes(name)), { message: `at ${deg}`, timeout: 20_000 }).toEqual([]);
    await frames(page, 5);
    expect(asked.filter(name => name.startsWith("t/") && !near.has(name)), `at ${deg}`).toEqual([]);
    // The pieces around the middle of the map come first.
    expect(asked.slice(0, 6), `first at ${deg}`).toContain("t/13_13.webp");
    expect(new Set(asked).size).toBe(asked.length);
    counts.push(asked.length);
  }
  expect(Math.max(...counts)).toBeLessThan(counts[0] * 1.7);
});

// The page's clock stands still in these two, so its three seconds are three seconds on any computer.
const PIECE = { x: 1000, y: 900, w: 18, h: 17, src: "photos/t/0_0.webp" };
async function withSlowPiece(page: Page) {
  let release = () => undefined as void;
  const held = new Promise<void>(done => { release = done; });
  await page.clock.install();
  const asked = await withPhoto(page, [PIECE]);
  await page.route("**/photos/t/**", async route => { await held; await route.fallback(); });
  await page.clock.pauseAt(await page.evaluate(() => Date.now()) + 60_000);
  return { asked, release, wait: async () => { await read(page, "paint();0"); await page.clock.runFor(3100); } };
}

test("the loading note waits only for the pieces on the turned screen", async ({ page }) => {
  const { asked, release, wait } = await withSlowPiece(page), cue = page.locator("#detailCue");
  const { W } = await camera(page), scale = Math.max(1, W / 150);
  for (const deg of [30, 200]) {
    await look(page, [PIECE.x, PIECE.y], await besideTheScreen(page, PIECE, scale, deg), scale, deg);
    await wait();
    await expect(cue, `beside the screen at ${deg}`).toBeHidden();
  }
  expect(asked.filter(name => name.startsWith("t/"))).toEqual([]);
  await look(page, [PIECE.x + PIECE.w / 2, PIECE.y + PIECE.h / 2], await clear(page), scale, 30);
  await wait();
  await expect(cue).toBeVisible();
  await page.clock.resume();
  release();
  await expect(cue).toBeHidden();
});

test("the loading note and the compass keep clear of each other", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const { wait } = await withSlowPiece(page), cue = page.locator("#detailCue");
  await read(page, "goSpot(D.spots[3].n);say('A message for the test.',0);0");
  await look(page, [PIECE.x + PIECE.w / 2, PIECE.y + PIECE.h / 2], await clear(page), 2, 0);
  await wait();
  await expect(cue).toBeVisible();
  const boxes = z.array(z.array(NUMBER).length(4)).length(2);
  const apartNow = async () => {
    const [a, b] = boxes.parse(await page.evaluate(() => ["detailCue", "zn"].map(id => {
      const r = document.getElementById(id)!.getBoundingClientRect();
      return [r.left, r.top, r.right, r.bottom];
    })));
    return a[2] <= b[0] || a[0] >= b[2] || a[3] <= b[1] || a[1] >= b[3];
  };
  // The compass comes where the note was, and the note makes room at once.
  await read(page, `turnTo(${30 * RAD});0`);
  await expect(page.locator("#zn")).toBeVisible();
  expect(await apartNow()).toBe(true);
  await read(page, "paint();0");
  expect(await apartNow()).toBe(true);
});

// ---- touching and measuring what is drawn
const TREE = z.object({ i: NUMBER.int().nonnegative(), at: z.tuple([NUMBER, NUMBER]) });
// A live pine on its own:  no other tree within so many meters.
const loneTree = async (page: Page, meters = 5) => TREE.parse(await read(page, `(()=>{
  const far=${meters * 10},cells=new Map(),key=(x,y)=>Math.floor(x/far)+'_'+Math.floor(y/far);
  for(let i=0;i<X.length;i++){const k=key(X[i],Y[i]);cells.has(k)?cells.get(k).push(i):cells.set(k,[i])}
  for(let i=0;i<X.length;i++){if(K[i]!==1)continue;let alone=true;
    for(let a=-1;a<2&&alone;a++)for(let b=-1;b<2&&alone;b++)for(const j of cells.get(key(X[i]+a*far,Y[i]+b*far))||[])
      if(j!==i&&Math.hypot(X[i]-X[j],Y[i]-Y[j])<far){alone=false;break}
    if(alone)return{i,at:[X[i]/10,Y[i]/10]}}
})()`));

const inside = (ring: Spot[], [x, y]: Spot) => ring.reduce((odd, [x1, y1], i) => {
  const [x2, y2] = ring[(i + 1) % ring.length];
  return (y1 > y) !== (y2 > y) && x < (x2 - x1) * (y - y1) / (y2 - y1) + x1 ? !odd : odd;
}, false);
// The spot inside an outline, with two meters to spare, that lies farthest from another.
function farthestInside(ring: Spot[], from: Spot): Spot {
  const spare: Spot[] = [[-2, 0], [2, 0], [0, -2], [0, 2]];
  const spots = ring.flatMap(([x, y]) => [.5, .6, .7, .8, .9].map(t => [from[0] + (x - from[0]) * t, from[1] + (y - from[1]) * t] as Spot))
    .filter(spot => spare.every(([dx, dy]) => inside(ring, [spot[0] + dx, spot[1] + dy])));
  return spots.sort((a, b) => apart(b, from) - apart(a, from))[0] ?? from;
}

test("a tap finds the tree and the cluster under it at every angle", async ({ page }) => {
  test.slow();
  await page.goto("/");
  const at = await clear(page), tree = await loneTree(page), card = page.locator("#card");
  for (const deg of [30, 90, 200]) {
    await look(page, tree.at, at, 6, deg);
    await tap(page, at);
    await expect(card).toBeVisible();
    expect(await read(page, "sel"), `tree at ${deg}`).toBe(tree.i);
    await read(page, "closeCard();0");
    // Ten meters away the same tap finds nothing of it.
    await look(page, [tree.at[0] + 10, tree.at[1]], at, 6, deg);
    await tap(page, at);
    expect(await read(page, "sel"), `beside the tree at ${deg}`).not.toBe(tree.i);
    await read(page, "closeCard();0");
  }
  const CLUSTERS = z.array(z.object({ n: NUMBER.int(), at: z.tuple([NUMBER, NUMBER]), ring: z.array(z.tuple([NUMBER, NUMBER])).min(3) })).min(3);
  const clusters = CLUSTERS.parse(await read(page, "D.spots.slice(0,3).map(p=>({n:p.n,at:[p.x,p.y],ring:p.r}))"));
  await read(page, "for(const o of OV)o.put(o.k==='clus');refresh();0");
  for (const cluster of clusters) for (const deg of [30, 90, 200]) {
    // On its number, and again inside its outline as far from the number as it goes.
    for (const [part, spot] of [["number", cluster.at], ["edge", farthestInside(cluster.ring, cluster.at)]] as const) {
      await look(page, spot, at, 3, deg);
      await frames(page, 2);
      await tap(page, at);
      await expect.poll(() => read(page, "selSpot<0?null:D.spots[selSpot].n"), `cluster ${cluster.n} at ${deg}, by its ${part}`).toBe(cluster.n);
      await read(page, "closeCard();0");
    }
  }
});

test("a tree's card gives the same canopy height around it at every angle", async ({ page }) => {
  await page.goto("/");
  const at = await clear(page), tree = await loneTree(page), line = page.locator("#card .canopyHere"), lines: string[] = [];
  for (const deg of [0, 30, 200]) {
    await look(page, tree.at, at, 6, deg);
    await tap(page, at);
    await expect(page.locator("#card")).toBeVisible();
    await expect(line).toHaveText(/· (canopy here: ~\d+ ft|no height reading)$/);
    expect(await read(page, "sel"), `the tree at ${deg}`).toBe(tree.i);
    lines.push(await line.innerText());
    await read(page, "closeCard();0");
  }
  expect(new Set(lines).size).toBe(1);
});

test("a tap reads the same canopy height from the same ground at every angle", async ({ page }) => {
  await page.goto("/");
  await page.locator('#ph select[data-s="ov"]').selectOption({ label: "heights, December 2026" });
  await expect.poll(() => read(page, "canLive()")).toBe(true);
  const at = await clear(page), readings: string[][] = [];
  for (const deg of [0, 30, 90, 200]) {
    const list: string[] = [];
    // Three neighboring squares of the made-up picture, each with a range of its own.
    for (const spot of [[1000, 1000], [1064, 1000], [1000, 1064]] as Spot[]) {
      await look(page, spot, at, 1.2, deg);
      await tap(page, at);
      const line = page.locator("#card").getByText(/^height: /);
      await expect(line).toBeVisible();
      list.push(await line.innerText());
      await read(page, "closeCard();0");
    }
    readings.push(list);
  }
  expect(new Set(readings[0]).size).toBeGreaterThan(1);
  for (const list of readings.slice(1)) expect(list).toEqual(readings[0]);
});

test("a tap finds the area, the water and the single pines of a layer at every angle", async ({ page }) => {
  test.slow();
  // Made-up water and pines, at known places.  Files hold tenths of a meter, and a line holds its steps.
  await page.route("**/topo/water.json", route => route.fulfill({ json: {
    flow: [[1, 1, 25, 0, 0, [9000, 9000, 600, 0, 0, 600]]], ponds: [[4, 1200, 1200, 1999, 0, 0]],
    pipes: [[3, 1100, 1000, 1110, 1000, 2006]], low: [[.5, 1.2, 0, [12950, 9950, 13250, 9950, 13250, 10250, 12950, 10250]]],
  } }));
  await page.route("**/survival.json", route => route.fulfill({ json: { 4: [[12000, 13000], [], [], []] } }));
  await page.route("**/dots/jan.json", route => route.fulfill({ json: { pine: { 2: [7000, 11000] }, hardwood: [], outlines: [] } }));
  await page.goto("/");
  const at = await clear(page), card = page.locator("#card"), bare = "closeCard();for(const o of OV)o.put(false);";
  // Two squares of the hardwood map, of different kinds, each with its own kind for four meters around.
  await read(page, bare + "hwSet(true);0");
  await expect.poll(() => read(page, "!!HW.ready")).toBe(true);
  const AREAS = z.array(z.object({ kind: z.string().min(3), at: z.tuple([NUMBER, NUMBER]) })).length(2);
  const areas = AREAS.parse(await read(page, `[1,2].map(kind=>{
    for(let y=4;y<HW.h-4;y++)for(let x=4;x<HW.w-4;x++){const v=HW.v[y*HW.w+x];if(!v||v%4!==kind)continue;
      let same=true;for(let b=-4;b<5&&same;b++)for(let a=-4;a<5;a++)if(HW.v[(y+b)*HW.w+x+a]!==v){same=false;break}
      if(same)return{kind:HWC[kind].name,at:[x+.5,y+.5]}}
  })`));
  const layers: { on: string; ready: string; finds: { title: RegExp; at: Spot }[]; alone: boolean }[] = [
    { on: "hwSet(true)", ready: "!!HW.ready", finds: areas.map(a => ({ title: new RegExp("^" + a.kind, "i"), at: a.at })), alone: false },
    { on: "for(const k of ['flow','low','pond'])watSet(k,true)", ready: "!!WAT.ready", alone: true, finds: [
      { title: /^Draw/, at: [930, 900] }, { title: /^Culvert · Tract 3/, at: [1105, 1000] },
      { title: /^Pond · Tract 4/, at: [1200, 1200] }, { title: /^Low Spot/, at: [1310, 1010] }] },
    { on: "svSet(true)", ready: "svNow()", alone: true, finds: [{ title: /^Live Crown · Tract 4/, at: [1200, 1300] }] },
    { on: "setPhoto('jan');for(const o of OV)o.put(o.k==='pine');refresh()", ready: "!!dotNow()", alone: true, finds: [{ title: /^(Live )?Pine · Tract 2/, at: [700, 1100] }] },
  ];
  for (const layer of layers) {
    await read(page, bare + layer.on + ";0");
    await expect.poll(() => read(page, layer.ready), layer.on).toBe(true);
    for (const { title, at: spot } of layer.finds) for (const deg of [0, 30, 90, 200]) {
      await look(page, spot, at, 3, deg);
      await tap(page, at);
      // A closed card keeps its old words, so it must be open as well as say the right thing.
      await expect(card, `${title} at ${deg}`).toBeVisible();
      await expect(card.locator("h3"), `${title} at ${deg}`).toHaveText(title);
      await read(page, "closeCard();0");
      if (!layer.alone) continue;
      // Twenty meters to the north there is nothing.
      await look(page, [spot[0], spot[1] - 20], at, 3, deg);
      await tap(page, at);
      await frames(page, 2);
      await expect(card, `beside ${title} at ${deg}`).toBeHidden();
    }
  }
});

test("the pointer's note opens over the tree it names", async ({ page }) => {
  test.skip(touching(), "a mouse only");
  await page.goto("/");
  const at = await clear(page), tree = await loneTree(page, 9);
  await look(page, tree.at, at, 6, 130);
  await page.locator("#c").hover({ position: { x: at[0], y: at[1] } });
  await expect(page.locator("#tip")).toBeVisible();
  await page.locator("#c").hover({ position: { x: at[0] + 27, y: at[1] } });
  await expect(page.locator("#tip")).toBeHidden();
  await page.locator("#c").hover({ position: { x: at[0], y: at[1] } });
  await expect(page.locator("#tip")).toBeVisible();
  await page.locator("#c").press("Shift+ArrowLeft");
  await expect(page.locator("#tip")).toBeHidden();
});

test("the ruler measures the turned ground, and its line lies under the taps", async ({ page }) => {
  await withPhoto(page);
  const start = await clear(page), scale = 2;
  await page.locator("#zm").click();
  await look(page, [1400, 1400], start, scale, 30);
  const c = await camera(page), taps: Spot[] = [[start[0] - 60, start[1] - 10], [start[0] + 50, start[1] + 38]];
  for (const spot of taps) await tap(page, spot);
  const POINTS = z.array(z.tuple([NUMBER, NUMBER]));
  const points = POINTS.parse(await read(page, "meas"));
  expect(points).toHaveLength(2);
  points.forEach((point, i) => expect(apart(point, ground(c, taps[i]))).toBeLessThan(1 / scale));
  const feet = apart(taps[0], taps[1]) / scale / .3048;
  const shown = NUMBER.parse(parseFloat((await page.locator("#msg").innerText()).replace(/,/g, "").match(/distance:\s*([\d.]+)/)?.[1] ?? ""));
  expect(Math.abs(shown - feet)).toBeLessThan(6);
  // The dots and the line are yellow, and stay on their ground when the map turns further.
  const yellow = ([r, g, b]: number[]) => r > 200 && g > 180 && b < 190;
  const half: Spot = [(points[0][0] + points[1][0]) / 2, (points[0][1] + points[1][1]) / 2];
  for (const deg of [30, 75, 200]) {
    await look(page, [1400, 1400], start, scale, deg);
    const now = await camera(page);
    await expect.poll(async () => (await pixels(page, [points[0], points[1], half].map(p => place(now, p)))).every(yellow), `at ${deg}`).toBe(true);
  }
  // Enter adds the point in the middle of the map.
  const now = await camera(page);
  await page.locator("#c").press("Enter");
  const added = POINTS.parse(await read(page, "meas"))[2];
  expect(apart(added, ground(now, [now.W / 2, now.H / 2]))).toBeLessThan(.01);
});

test("My Location brings the turned map to the device and draws it there", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => Object.assign(new EventTarget(), { state: "granted" }) } });
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { clearWatch() {}, watchPosition(ok: (p: unknown) => void) {
      const [latitude, longitude] = globalThis.eval("toLL(D.tracts[3].x,D.tracts[3].y)") as [number, number];
      queueMicrotask(() => ok({ timestamp: Date.now(), coords: { latitude, longitude, accuracy: 8 } }));
      return 1;
    } } });
  });
  await withPhoto(page);
  const here = z.tuple([NUMBER, NUMBER]).parse(await read(page, "[D.tracts[3].x,D.tracts[3].y]"));
  await look(page, [here[0] - 700, here[1] - 500], await middle(page), 2, 130);
  await page.locator("#zg").click();
  await expect.poll(async () => { const c = await camera(page); return apart(place(c, here), [c.W / 2, c.H / 2]); }).toBeLessThan(90);
  expect(await degrees(page)).toBeCloseTo(130, 9);
  const c = await camera(page), dot = place(c, here);
  await expect.poll(async () => { const [r, , b] = (await pixels(page, [dot]))[0]; return b > r + 60; }).toBe(true);
  expect(await page.evaluate(([x, y]) => { const r = document.getElementById("c")!.getBoundingClientRect(); return document.elementFromPoint(r.left + x, r.top + y)?.id; }, dot)).toBe("c");
});

// ---- moving the turned map by its controls
const OUTLINES = z.array(z.array(z.tuple([NUMBER, NUMBER])).min(3)).min(6);
const outlines = async (page: Page) => OUTLINES.parse(await read(page, "D.tracts.map(t=>t.r.flat())"));

test("the whole farm and a chosen tract fill the turned map and keep its angle", async ({ page }) => {
  await page.goto("/");
  const lands = await outlines(page);
  for (const deg of [30, 90, 200]) {
    await read(page, `turnTo(${deg * RAD});0`);
    await page.locator("#zf").click();
    for (const which of [-1, 0, 3]) {
      if (which >= 0) await read(page, `goTract(${which});0`);
      const c = await camera(page), label = `${which < 0 ? "farm" : "tract " + (which + 1)} at ${deg}`;
      expect(between(c.turn / RAD, deg), label).toBeLessThan(1e-9);
      const spots = (which < 0 ? lands.flat() : lands[which]).map(p => place(c, p as Spot));
      const xs = spots.map(p => p[0]), ys = spots.map(p => p[1]), wide = Math.max(...xs) - Math.min(...xs), tall = Math.max(...ys) - Math.min(...ys);
      expect(Math.min(...xs), label).toBeGreaterThan(-1);
      expect(Math.max(...xs), label).toBeLessThan(c.W + 1);
      expect(Math.min(...ys), label).toBeGreaterThan(-1);
      expect(Math.max(...ys), label).toBeLessThan(c.H + 1);
      expect(Math.max(wide / c.W, tall / c.H), label).toBeGreaterThan(.45);
      if (which < 0) continue;
      // A tract's own outline, not the box around it, reaches the 30 px margin of the free part of the map.
      const [freeW, freeH] = z.tuple([NUMBER, NUMBER]).parse(await read(page, "(({l,u,r,b})=>[W-l-r-60,Hh-u-b-60])(ins())"));
      expect(Math.max(wide / freeW, tall / freeH), label).toBeCloseTo(1, 3);
    }
  }
});

test("a chosen cluster stays clear of its card, the drawer and the compass at every angle", async ({ page }) => {
  await page.goto("/");
  const CLUSTER = z.object({ n: NUMBER.int(), at: z.tuple([NUMBER, NUMBER]) });
  const chosen = z.array(CLUSTER).min(2).parse(await read(page, "[D.spots[3],D.spots[20]].map(p=>({n:p.n,at:[p.x,p.y]}))"));
  const uncovered = async (at: Spot) => page.evaluate(([x, y]) => {
    const r = document.getElementById("c")!.getBoundingClientRect();
    return document.elementFromPoint(r.left + x, r.top + y)?.id;
  }, place(await camera(page), at));
  for (const { n, at } of chosen) for (const deg of [30, 90, 200]) {
    await read(page, `turnTo(${deg * RAD});goSpot(${n});0`);
    await expect.poll(() => uncovered(at), `cluster ${n} at ${deg}`).toBe("c");
    expect(between(await degrees(page), deg)).toBeLessThan(1e-9);
    await page.locator("#zl").click();
    await expect(page.locator("#tp")).toBeVisible();
    await expect.poll(() => uncovered(at), `cluster ${n} at ${deg} with the drawer`).toBe("c");
    await read(page, "tpSet(false);0");
  }
  // North comes back up around the chosen spot, still clear of the card.
  await expect(page.locator("#card")).toBeVisible();
  await compass(page).click();
  await expect.poll(() => degrees(page)).toBe(0);
  expect(await uncovered(chosen[1].at)).toBe("c");
});

test("the wheel, the zoom buttons and a new window size keep the right ground in place", async ({ page }) => {
  await withPhoto(page);
  const mid = await middle(page);
  await look(page, [960, 960], mid, .35, 130);
  if (!touching()) {
    const at = await clear(page), held = ground(await camera(page), at);
    await page.locator("#c").hover({ position: { x: at[0], y: at[1] } });
    await page.mouse.wheel(0, -200);
    await expect.poll(async () => (await camera(page)).s).toBeGreaterThan(.4);
    expect(apart(place(await camera(page), held), at)).toBeLessThan(1);
    const centre = ground(await camera(page), mid);
    await page.locator("#zo").click();
    expect(apart(place(await camera(page), centre), mid)).toBeLessThan(.01);
  }
  await look(page, [960, 960], mid, .35, 130);
  const size = page.viewportSize();
  if (!size) throw new Error("Missing viewport");
  await page.setViewportSize({ width: size.width + 60, height: size.height + 90 });
  await expect.poll(async () => (await camera(page)).W).toBe(mid[0] * 2 + 60);
  const after = await camera(page);
  expect(after.turn / RAD).toBeCloseTo(130, 9);
  expect(apart(ground(after, [after.W / 2, after.H / 2]), [960, 960])).toBeLessThan(.01);
  await expectMarks(page);
});

// ---- a turned map on phones of every size.  Each case sets its own size, so one touch project covers them all.
const phoneSizes = () => test.skip(test.info().project.name !== "phone-390", "Explicit phone sizes with touch");
// The map takes its new size and its new view in one step, so the size says when both are in place.
async function resize(page: Page, width: number, height: number) {
  await page.setViewportSize({ width, height });
  await expect.poll(() => read(page, `innerWidth===${width}&&innerHeight===${height}&&W===map.clientWidth&&Hh===map.clientHeight`)).toBe(true);
}
// Every font size the page states, times a factor, as larger text does.
const enlarge = (page: Page, factor: number) => page.evaluate(x => {
  const walk = (rules: CSSRuleList) => {
    for (const rule of Array.from(rules) as (CSSStyleRule & { cssRules?: CSSRuleList })[]) {
      if (rule.cssRules?.length) walk(rule.cssRules);
      const size = rule.style?.fontSize;
      if (size && /px|clamp|calc/.test(size)) rule.style.setProperty("font-size", `calc(${x}*(${size}))`, rule.style.getPropertyPriority("font-size"));
    }
  };
  for (const sheet of Array.from(document.styleSheets)) walk(sheet.cssRules);
}, factor);
const uncovered = async (page: Page, at: Spot) => page.evaluate(([x, y]) => {
  const r = document.getElementById("c")!.getBoundingClientRect();
  return document.elementFromPoint(r.left + x, r.top + y)?.id;
}, place(await camera(page), at));
const TREES = { "likely dead pine": "K.findIndex((k,i)=>k===0&&!SP[i])", "live pine": "K.indexOf(1)" };
// Puts a tree a little below the middle of the turned map, where a phone's card would cover it, and opens its card.
async function chooseTree(page: Page, kind: keyof typeof TREES, deg: number) {
  const tree = TREE.parse(await read(page, `(i=>({i,at:[X[i]/10,Y[i]/10]}))(${TREES[kind]})`)), c = await camera(page);
  await look(page, tree.at, [c.W / 2, c.H * .6], 9, deg);
  await read(page, `moved=1;sel=${tree.i};treeCard(${tree.i});draw();0`);
  await expect(page.locator("#card")).toBeVisible();
  return tree;
}

for (const [width, height, text] of [[390, 790, 1], [320, 568, 1], [844, 390, 1], [430, 932, 1.5]]) {
  test(`a tree chosen on the turned map stays clear of its card at ${width} × ${height} and ${text * 100}%`, async ({ page }) => {
    phoneSizes();
    const line = page.locator("#card .canopyHere"), cardHeight = () => page.locator("#card").evaluate((e: HTMLElement) => e.offsetHeight);
    for (const deg of [35, -140]) for (const turnedSince of [false, true]) {
      const label = `${deg}, ${turnedSince ? "turned since" : "left alone"}`;
      let release = () => undefined as void;
      const gate = new Promise<void>(done => { release = done; });
      await page.route("**/tree-heights.json*", async route => { await gate; await route.continue(); });
      await page.setViewportSize({ width, height });
      await page.goto("/");
      if (text > 1) await enlarge(page, text);
      const { at } = await chooseTree(page, "live pine", deg);
      await expect(line).toContainText("…");
      // Only just wide enough for "…", so the height takes another line in every font.
      if (text > 1) await line.evaluate((e: HTMLElement) => {
        e.style.display = "inline-block";
        e.style.whiteSpace = "nowrap";
        e.style.maxWidth = Math.ceil(e.getBoundingClientRect().width) + 1 + "px";
        e.style.whiteSpace = "normal";
      });
      await expect.poll(() => uncovered(page, at), label).toBe("c");
      if (turnedSince) await page.locator("#c").press("Shift+ArrowLeft");
      const own = await camera(page), before = await cardHeight();
      expect(own.turn / RAD, label).toBeCloseTo(turnedSince ? deg + 15 : deg, 9);
      // The canopy height arrives late.  With larger text it makes the card taller.
      release();
      await expect(line).toHaveText(/ ft$|no height reading$/);
      if (text > 1) await expect.poll(cardHeight, label).toBeGreaterThan(before);
      await frames(page, 3);
      if (turnedSince) expect(await camera(page), label).toEqual(own);
      else {
        await expect.poll(() => uncovered(page, at), label + ", with its height").toBe("c");
        expect((await camera(page)).turn, label).toBe(own.turn);
        // Turning the phone there and back keeps the tree in view as well.
        if (text === 1) for (const [w, h] of [[height, width], [width, height]]) {
          await resize(page, w, h);
          await expect.poll(() => uncovered(page, at), `${label}, at ${w} × ${h}`).toBe("c");
          expect((await camera(page)).turn, label).toBe(own.turn);
        }
      }
      await page.unroute("**/tree-heights.json*");
    }
  });
}

for (const [width, height] of [[390, 790], [320, 568], [844, 390], [667, 375], [568, 320]]) {
  test(`the compass takes nothing from an open card at ${width} × ${height}`, async ({ page }) => {
    phoneSizes();
    // A finger lands somewhere on a button, so its corners count as well as its middle.
    const outOfReach = () => page.evaluate(() => ["#zn", "#card [data-copy]", "#card a[target]", "#card .more", "#card .x"].filter(part => {
      const e = document.querySelector(part), r = e?.getBoundingClientRect();
      return !e || !r || ![[.5, .5], [.1, .15], [.9, .15], [.1, .85], [.9, .85]].every(([x, y]) => e.contains(document.elementFromPoint(r.left + x * r.width, r.top + y * r.height)));
    }));
    await page.setViewportSize({ width, height });
    await page.goto("/");
    for (const kind of ["likely dead pine", "live pine", "cluster"] as const) {
      const gone: string[][] = [];
      for (const deg of [0, 35]) {
        if (kind === "cluster") await read(page, `turnTo(${deg * RAD});goSpot(D.spots[0].n);0`);
        else await chooseTree(page, kind, deg);
        await expect(page.locator("#card .canopyHere").filter({ hasText: "…" })).toHaveCount(0);
        await frames(page, 3);
        gone.push(await outOfReach());
        if (deg) expect(await page.evaluate(() => {
          const [zn, card] = ["zn", "card"].map(id => document.getElementById(id)!.getBoundingClientRect());
          return zn.right <= card.left + .5 || zn.left >= card.right - .5 || zn.bottom <= card.top + .5 || zn.top >= card.bottom - .5;
        }), `${kind} at ${width} × ${height}`).toBe(true);
        await page.locator("#card .x").tap();
        await expect(page.locator("#card")).toBeHidden();
      }
      // With north up there is no compass, and a low card may need a scroll to reach its last buttons.  Turned, it is the same card.
      const [north, turned] = gone;
      expect(north, `${kind} at ${width} × ${height}`).toContain("#zn");
      expect(turned, `${kind} at ${width} × ${height}`).toEqual(north.filter(part => part !== "#zn"));
      expect(turned.filter(part => /more|\.x/.test(part))).toEqual([]);
    }
  });
}

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`the compass takes the free place above the four tools and leaves it to the map with north up at ${width} × ${height}`, async ({ page }) => {
    phoneSizes();
    await page.setViewportSize({ width, height });
    await page.goto("/");
    // The place itself, worked out from the tools:  whether the compass fills it, and what a finger meets in its middle and near its corners.
    const inPlace = () => page.evaluate(() => {
      const tools = document.getElementById("mapTools")!.getBoundingClientRect(), zn = document.getElementById("zn")!, r = zn.getBoundingClientRect();
      const met = [[.5, .5], [.1, .1], [.9, .1], [.1, .9], [.9, .9]].map(([x, y]) => document.elementFromPoint(tools.right - 44 + 44 * x, tools.top - 44 + 44 * y));
      return { fills: [r.left, r.top, r.right, r.bottom].join() === [tools.right - 44, tools.top - 44, tools.right, tools.top].join(), meets: [...new Set(met.map(e => e?.closest("button,canvas")?.id))].join() };
    });
    const north = { fills: false, meets: "c" }, turned = { fills: true, meets: "zn" };
    expect(await inPlace()).toEqual(north);
    await read(page, `turnTo(${35 * RAD});0`);
    expect(await inPlace()).toEqual(turned);
    // Nothing that opens on the map or rises over it takes the compass away.
    await page.locator("#mk").tap();
    expect(await inPlace(), "with the key open").toEqual(turned);
    await page.locator("#mk").tap();
    await page.locator("#zl").tap();
    await expect(page.locator("#tp")).toBeVisible();
    expect(await inPlace(), "with the layers open").toEqual(turned);
    await read(page, "tpSet(false);goSpot(D.spots[3].n);0");
    await expect(page.locator("#card")).toBeVisible();
    expect(await inPlace(), "with a card open").toEqual(turned);
    await page.locator("#card .x").tap();
    await read(page, "setFull(true);0");
    expect(await inPlace(), "in full screen").toEqual(turned);
    await read(page, "setFull(false);0");
    // The sheet slides over the map.  The compass is whole or away, never cut.
    for (const y of [40, 150]) {
      await page.evaluate(to => scrollTo(0, to), y);
      await expect.poll(() => page.evaluate(() => {
        const e = document.getElementById("zn")!, r = e.getBoundingClientRect();
        return getComputedStyle(e).visibility === "hidden" || (r.top >= 0 && r.bottom <= document.getElementById("side")!.getBoundingClientRect().top);
      }), `the sheet lifted by ${y}`).toBe(true);
    }
    await page.evaluate(() => scrollTo(0, 0));
    await expect.poll(inPlace).toEqual(turned);
    await compass(page).tap();
    await expect.poll(() => degrees(page)).toBe(0);
    expect(await inPlace()).toEqual(north);
  });
}

for (const [width, height] of [[390, 844], [320, 568], [844, 390]]) {
  test(`turning the phone from ${width} × ${height} keeps the map's angle, the whole farm and the view that was left`, async ({ page }) => {
    phoneSizes();
    await page.setViewportSize({ width, height });
    await page.goto("/");
    const land = (await outlines(page)).flat(), map = page.locator("#c");
    const whole = (c: Camera) => land.every(p => { const [x, y] = place(c, p); return x >= 0 && y >= 0 && x <= c.W && y <= c.H; });
    const inTheMiddle = (c: Camera) => ground(c, [c.W / 2, c.H / 2]);
    for (const deg of [35, -140]) {
      await read(page, `turnTo(${deg * RAD});0`);
      await page.locator("#zf").click();
      // A small move of the visitor's own, so the farm is no longer placed for them.
      const box = await map.boundingBox();
      if (!box) throw new Error("The map is not on the page");
      await page.mouse.move(box.x + box.width / 2, box.y + box.height * .7);
      await page.mouse.down();
      await page.mouse.move(box.x + box.width / 2 + 6, box.y + box.height * .7 + 4, { steps: 3 });
      await page.mouse.up();
      const own = await camera(page);
      expect(own.turn / RAD).toBeCloseTo(deg, 9);
      expect(whole(own), `at ${deg}`).toBe(true);
      await resize(page, height, width);
      const across = await camera(page);
      expect(across.turn).toBe(own.turn);
      expect(whole(across), `across at ${deg}`).toBe(true);
      await resize(page, width, height);
      expect(await camera(page), `back at ${deg}`).toEqual(own);
      // A closer view is not fitted again.  It keeps its size and its middle.
      await read(page, "zoom(4,W/2+30,Hh/2-20);0");
      const near = await camera(page);
      expect(whole(near)).toBe(false);
      await resize(page, height, width);
      const nearAcross = await camera(page);
      expect([nearAcross.s, nearAcross.turn]).toEqual([near.s, near.turn]);
      expect(apart(inTheMiddle(nearAcross), inTheMiddle(near))).toBeLessThan(1e-6);
      await resize(page, width, height);
      expect(await camera(page), `the closer view, back at ${deg}`).toEqual(near);
      // Turned by the visitor on the way, the map keeps the new angle and the ground they were looking at.
      await resize(page, height, width);
      await map.press("Shift+ArrowLeft");
      const since = await camera(page);
      await resize(page, width, height);
      const last = await camera(page);
      expect(last.turn).toBe(since.turn);
      expect(between(last.turn / RAD, deg + 15)).toBeLessThan(1e-6);
      expect(apart(inTheMiddle(last), inTheMiddle(since))).toBeLessThan(1e-6);
    }
  });
}

// The visitor's own view:  a spot in the middle of the farm's box, put where asked.
async function moveFarm(page: Page, at: (c: Camera) => Spot, scale: (c: Camera) => number = c => c.s) {
  const land = (await outlines(page)).flat(), xs = land.map(p => p[0]), ys = land.map(p => p[1]);
  const heart: Spot = [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...ys) + Math.max(...ys)) / 2];
  const c = await camera(page);
  await read(page, "userMoved();0");
  await look(page, heart, at(c), scale(c), c.turn / RAD);
}
const wholeFarmIn = async (page: Page) => {
  const c = await camera(page);
  return (await outlines(page)).flat().every(p => { const [x, y] = place(c, p); return x >= 0 && y >= 0 && x <= c.W && y <= c.H; });
};
// Most of the farm off the right side of a phone on its side.  Upright, the same view would hold even less.
const pushedOut = (c: Camera): Spot => [c.W, c.H / 2];

for (const [width, height] of [[390, 844], [320, 568]]) {
  test(`a farm moved mostly out of sight is fitted when the phone is turned upright, and turning back returns it, ${width} × ${height}`, async ({ page }) => {
    phoneSizes();
    for (const deg of [0, 35]) {
      await page.setViewportSize({ width: height, height: width });
      await page.goto("/");
      // The whole farm, fitted at this angle.
      await read(page, `turnTo(${deg * RAD});wholeFarm();0`);
      await moveFarm(page, pushedOut);
      const own = await camera(page);
      expect(await wholeFarmIn(page)).toBe(false);
      await resize(page, width, height);
      const upright = await camera(page);
      expect(await wholeFarmIn(page), `upright at ${deg}`).toBe(true);
      expect(upright.turn).toBe(own.turn);
      await resize(page, height, width);
      expect(await camera(page), `the view that was left, at ${deg}`).toEqual(own);
      await resize(page, width, height);
      expect(await camera(page), `upright again at ${deg}`).toEqual(upright);
    }
  });

  test(`a closer view, a chosen tract and an open tree card keep their view through a turn, ${width} × ${height}`, async ({ page }) => {
    phoneSizes();
    const inTheMiddle = (c: Camera) => ground(c, [c.W / 2, c.H / 2]);
    for (const view of ["closer", "tract", "card"]) {
      await page.setViewportSize({ width: height, height: width });
      await page.goto("/");
      // The scale at which the whole farm fits this map.
      const fitted = (await camera(page)).s;
      if (view === "closer") await moveFarm(page, c => [c.W / 2, c.H / 2], () => 4);
      else {
        if (view === "tract") await read(page, "goTract(2);turnTo(0);0");
        else {
          const tree = await loneTree(page);
          await read(page, `userMoved();sel=${tree.i};treeCard(${tree.i});draw();0`);
          await expect(page.locator("#card")).toBeVisible();
        }
        // The same far push that is fitted again when nothing is chosen.
        await moveFarm(page, pushedOut, () => fitted);
      }
      const own = await camera(page);
      expect(await wholeFarmIn(page), view).toBe(false);
      await resize(page, width, height);
      const upright = await camera(page);
      expect([upright.s, upright.turn], view).toEqual([own.s, own.turn]);
      expect(apart(inTheMiddle(upright), inTheMiddle(own)), view).toBeLessThan(1e-6);
      await resize(page, height, width);
      expect(await camera(page), `${view}, back`).toEqual(own);
    }
  });
}

// Safari's 200% text lays the page out at half the phone's width:  440 and 390 become 220 and 195.
test("the compass can be tapped with Safari's 200% text, with and without a card", async ({ page }) => {
  phoneSizes();
  const outside = () => compass(page).evaluate(button => {
    const r = button.getBoundingClientRect(), m = document.getElementById("map")!.getBoundingClientRect();
    const corners = [[.5, .5], [.06, .06], [.94, .06], [.06, .94], [.94, .94]].map(([x, y]) => document.elementFromPoint(r.left + x * r.width, r.top + y * r.height));
    return [r.width, r.height, r.left >= m.left && r.right <= m.right && r.top >= m.top && r.bottom <= m.bottom, corners.filter(e => !button.contains(e)).map(e => e?.id)];
  });
  for (const [width, height] of [[220, 395], [195, 330]]) {
    await page.setViewportSize({ width, height });
    await page.goto("/");
    await read(page, `turnTo(${35 * RAD});0`);
    expect(await outside(), `no card at ${width} × ${height}`).toEqual([44, 44, true, []]);
    const { at } = await chooseTree(page, "likely dead pine", 35);
    await expect(page.locator("#card .canopyHere")).not.toContainText("…");
    await frames(page, 3);
    expect(await outside(), `a tree's card at ${width} × ${height}`).toEqual([44, 44, true, []]);
    expect(await uncovered(page, at)).toBe("c");
    await read(page, "goSpot(D.spots[0].n);0");
    await frames(page, 3);
    expect(await outside(), `a cluster's card at ${width} × ${height}`).toEqual([44, 44, true, []]);
    await compass(page).tap();
    await expect.poll(() => degrees(page)).toBe(0);
    await expect(page.locator("#card")).toBeVisible();
  }
});

test("the notice of My Location hides only the tract numbers under it on the turned map", async ({ page }) => {
  phoneSizes();
  await page.clock.install();
  // Safari's first answer can be "denied" while its own question is still open, and no position comes.
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "permissions", { configurable: true, value: { query: async () => Object.assign(new EventTarget(), { state: "denied" }) } });
    Object.defineProperty(navigator, "geolocation", { configurable: true, value: { clearWatch() {}, watchPosition: () => 1 } });
    const texts: unknown[] = [], own = CanvasRenderingContext2D.prototype.fillText;
    (window as unknown as { __texts: unknown[] }).__texts = texts;
    CanvasRenderingContext2D.prototype.fillText = function (text, x, y, ...rest) { if (this.canvas.id === "c") texts.push(String(text)); own.call(this, text, x, y, ...rest); };
  });
  await page.goto("/");
  await page.locator("#full").click();
  await page.locator("#zg").click();
  const notice = page.locator("#gpsFull"), tracts = z.array(z.object({ n: z.string(), at: z.tuple([NUMBER, NUMBER]) })).length(6)
    .parse(await read(page, "D.tracts.map(t=>({n:t.n.replace(/^Tract /,''),at:[t.x,t.y]}))"));
  const check = async (says: string) => {
    await expect(notice).toHaveText(says);
    const box = await notice.boundingBox(), map = await page.locator("#map").boundingBox();
    if (!box || !map) throw new Error("The notice is not on the map");
    for (const deg of [35, -140]) for (const { n, at } of tracts) {
      // Small enough for numbers instead of names, with one tract's number right under the notice.
      await look(page, at, [box.x - map.x + box.width / 2, box.y - map.y + box.height / 2], .07, deg);
      const c = await camera(page), shown = tracts.filter(t => {
        const [x, y] = place(c, t.at), dx = Math.max(box.x - map.x - x, 0, x - box.x + map.x - box.width), dy = Math.max(box.y - map.y - y, 0, y - box.y + map.y - box.height);
        return Math.hypot(dx, dy) >= 8.75;
      }).map(t => t.n);
      expect(shown).not.toContain(n);
      expect(shown.length).toBeGreaterThan(0);
      const drawn = z.array(z.string()).parse(await page.evaluate(() => {
        const texts = (window as unknown as { __texts: string[] }).__texts;
        texts.length = 0; globalThis.eval("paint(true)");
        return texts.filter(text => /^[1-6]$/.test(text));
      }));
      expect(drawn, `tract ${n} under the notice at ${deg}`).toEqual(shown);
    }
  };
  await read(page, "for(const o of OV)o.put(o.k==='names');0");
  await check("Looking for your location…");
  await page.clock.fastForward(8_001);
  await check("Allow location in browser settings.");
});

test("a printed map of the whole farm holds all of it at any angle", async ({ page }) => {
  await page.goto("/");
  const lands = (await outlines(page)).flat() as Spot[];
  for (const deg of [0, 90, 30]) {
    await read(page, `turnTo(${deg * RAD});wholeFarm();0`);
    const c = await camera(page), spots = lands.map(p => place(c, p));
    const wide = Math.max(...spots.map(p => p[0])) - Math.min(...spots.map(p => p[0])), tall = Math.max(...spots.map(p => p[1])) - Math.min(...spots.map(p => p[1]));
    // Find the crop independently from the projected corners, including the
    // clipped padding, then check the bitmap and the separate scale strip.
    const span = (i: 0|1, bound: number) => {
      const axes = spots.map(p => p[i]);
      return Math.min(bound, Math.ceil(Math.max(...axes))+24) - Math.max(0, Math.floor(Math.min(...axes))-24);
    };
    const x = span(0,c.W), y = span(1,c.H);
    const ratio = Math.min(6,1800/Math.max(x,y),2600/Math.max(c.W,c.H),Math.sqrt(4e6/(c.W*c.H)));
    const [w,h,foot] = z.tuple([NUMBER,NUMBER,NUMBER]).parse(await read(page,
      "(printMap(),[$('paper').width,$('paper').height,$('paper').getContext('2d').getTransform().f])"));
    expect(Math.abs(w-x*ratio), 'width at '+deg).toBeLessThan(1);
    expect(Math.abs(foot-y*ratio), 'height at '+deg).toBeLessThan(1);
    expect(w/ratio).toBeGreaterThan(wide);
    expect(foot/ratio).toBeGreaterThan(tall);
    expect(h-foot).toBe(Math.round(42*Math.max(w,foot)/704));
    await read(page, "dispatchEvent(new Event('afterprint'));0");
  }
});

// ---- Compare, links, Back and Forward
test("Compare opens north up on the ground in the middle of the turned map", async ({ page }) => {
  await withPhoto(page);
  await page.locator("#t-lay").click();
  const shown = async (deg: number) => {
    await look(page, [960, 960], await middle(page), .35, deg);
    await page.locator("#comparePhotos").click();
    await expect(page.locator("#compare")).toBeVisible();
    await expect(page.locator("#cmpWarnings")).toBeEmpty();
    await frames(page, 3);
    const grid = await page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>("#cmpMap")!, d = c.getContext("2d")!, list: number[][] = [];
      for (let a = 1; a < 24; a += 1) for (let b = 1; b < 24; b += 1) list.push(Array.from(d.getImageData(Math.round(c.width * a / 24), Math.round(c.height * b / 24), 1, 1).data));
      return list;
    });
    await page.locator("#cmpClose").click();
    await expect(page.locator("#compare")).toBeHidden();
    return grid;
  };
  const north = await shown(0);
  // More than the plain ground is in sight, so a turned picture would differ.
  expect(new Set(north.map(String)).size).toBeGreaterThan(2);
  for (const deg of [30, 200]) expect(await shown(deg)).toEqual(north);
  expect(between(await degrees(page), 200)).toBeLessThan(1e-9);
});

const kept = (page: Page) => page.evaluate(() => [location.href, JSON.stringify(history.state), JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), document.cookie]);
async function share(page: Page) {
  await page.locator("#share").click();
  const link = await page.locator("#shareLink").inputValue();
  await page.locator("#closeShare").click();
  return link;
}

test("the angle is in no link, address or storage, and every link opens north up", async ({ page, context }) => {
  await page.goto("/");
  const mid = await middle(page);
  await look(page, [900, 1000], mid, 2, 0);
  const north = await share(page), before = await kept(page);
  await look(page, [900, 1000], mid, 2, 57);
  expect(await share(page)).toBe(north);
  expect(await kept(page)).toEqual(before);
  const other = await context.newPage();
  await other.goto(north);
  expect((await camera(other)).turn).toBe(0);
  expect(apart(ground(await camera(other), await middle(other)), [900, 1000])).toBeLessThan(3);
  await other.close();
  // Links opened in this tab:  a map area, a tract, an older link, and one that cannot be read.
  for (const hash of [new URL(north).hash, "#map=1&photo=dec&layers=&tract=2", "#tract=3", "#map=1&photo=nothing"]) {
    await look(page, [700, 700], mid, 2, 57);
    await page.evaluate(to => { location.hash = to; }, hash);
    await expect.poll(() => degrees(page), hash).toBe(0);
    await expect(page.locator("#zn")).toBeHidden();
  }
});

test("Back and Forward keep the angle, unless they bring back a map area", async ({ page }) => {
  await page.goto("/");
  const photo = page.locator("#ph [data-s=photo]");
  // The whole farm, turned.  Its entries name no area.
  await read(page, `turnTo(${30 * RAD});0`);
  await page.locator("#zf").click();
  await photo.selectOption("feb");
  await page.goBack();
  await expect(photo).toHaveValue("dec");
  expect(await degrees(page)).toBeCloseTo(30, 9);
  await page.goForward();
  await expect(photo).toHaveValue("feb");
  expect(await degrees(page)).toBeCloseTo(30, 9);
  // Moved in, the next entries hold the area.
  await look(page, [900, 1000], await middle(page), 2, 30);
  await photo.selectOption("dec");
  expect(await degrees(page)).toBeCloseTo(30, 9);
  await page.goBack();
  await expect(photo).toHaveValue("feb");
  await expect.poll(() => degrees(page)).toBe(0);
  expect(apart(ground(await camera(page), await middle(page)), [900, 1000])).toBeLessThan(4);
});

test("Back while the compass is still turning brings back the area in the address, north exactly up", async ({ page }) => {
  await page.goto("/");
  // An entry with its own area, and after it one of the whole farm, turned.
  await look(page, [900, 1000], await middle(page), 2, 0);
  await page.locator("#ph [data-s=photo]").selectOption("feb");
  await read(page, `turnTo(${70 * RAD});0`);
  await page.locator("#zf").click();
  expect(await degrees(page)).toBeCloseTo(70, 9);
  // The page's frames wait here until the test runs them, so the turn is under way for as long as it takes.
  await page.evaluate(() => {
    const held = new Map<number, FrameRequestCallback>(), own = window.requestAnimationFrame.bind(window);
    let last = 0;
    window.requestAnimationFrame = call => { held.set(last += 1, call); return last; };
    window.cancelAnimationFrame = id => { held.delete(id); };
    Object.assign(window, { runFrames: async (time: number) => {
      const now = [...held.values()];
      held.clear();
      for (const call of now) call(time);
      await new Promise(next => own(next));
    } });
    document.querySelector<HTMLButtonElement>("#zn")!.click();
  });
  const run = (time: number) => page.evaluate(t => (window as unknown as { runFrames: (t: number) => Promise<void> }).runFrames(t), time);
  await run(1000);
  await run(1100);
  const under = await degrees(page);
  expect(under).toBeGreaterThan(1);
  expect(under).toBeLessThan(69);
  const asked = await page.evaluate(() => location.hash);
  await page.evaluate(() => history.back());
  await expect.poll(() => page.evaluate(() => location.hash)).not.toBe(asked);
  const view = (await page.evaluate(() => new URLSearchParams(location.hash.slice(1)).get("view")))?.split(",").map(Number);
  expect(view?.[2]).toBe(2);
  for (const time of [1150, 1400, 2000, 2100]) await run(time);
  const now = await camera(page);
  expect([now.s, now.turn]).toEqual([2, 0]);
  expect(apart(ground(now, [now.W / 2, now.H / 2]), [view![0], view![1]])).toBeLessThan(.01);
});

test("Back from Compare and Forward to it leave the turned map as it is", async ({ page }) => {
  await page.goto("/");
  const compare = page.locator("#compare"), photo = page.locator("#ph [data-s=photo]");
  const open = async () => {
    await page.locator("#t-lay").click();
    await page.locator("#comparePhotos").click();
    await expect(compare).toBeVisible();
  };
  await photo.selectOption("feb");
  await look(page, [900, 1000], await middle(page), 2, 30);
  const was = await camera(page);
  await open();
  await page.goBack();
  await expect(compare).toBeHidden();
  expect(await camera(page)).toEqual(was);
  await page.goForward();
  await expect.poll(() => page.evaluate(() => history.state)).toEqual({ compare: true });
  expect(await camera(page)).toEqual(was);
  await page.goBack();
  await expect.poll(() => page.evaluate(() => history.state)).not.toEqual({ compare: true });
  expect(await degrees(page)).toBeCloseTo(30, 9);
  // A link opened over the comparison is north up.  Going back from it lands on the comparison's own entry, which names no area, so the angle stays.
  await open();
  await page.evaluate(() => { location.hash = "#map=1&photo=jan&layers="; });
  await expect(photo).toHaveValue("jan");
  await expect(compare).toBeHidden();
  await expect.poll(() => degrees(page)).toBe(0);
  await read(page, `turnTo(${30 * RAD});0`);
  await page.goBack();
  await expect(photo).toHaveValue("feb");
  expect(await degrees(page)).toBeCloseTo(30, 9);
});

// A change of text size changes the width of a phone's screen, with no turn.
for (const [from, to] of [[[201, 345], [402, 690]], [[402, 690], [201, 345]]]) {
  test(`a farm moved a little is fitted again when the text size changes the screen from ${from.join(" × ")} to ${to.join(" × ")}, and comes back`, async ({ page }) => {
    phoneSizes();
    await page.setViewportSize({ width: from[0], height: from[1] });
    await page.goto("/");
    // Where an untouched map lands after the same change of size.
    await resize(page, to[0], to[1]);
    const fitted = await camera(page);
    await resize(page, from[0], from[1]);
    await read(page, "userMoved();home=null;ox+=3;oy+=2;draw();0");
    const own = await camera(page);
    expect(await wholeFarmIn(page)).toBe(true);
    await resize(page, to[0], to[1]);
    const there = await camera(page);
    expect(there.s).toBeCloseTo(fitted.s, 6);
    expect(there.ox).toBeCloseTo(fitted.ox, 3);
    expect(there.oy).toBeCloseTo(fitted.oy, 3);
    await resize(page, from[0], from[1]);
    const back = await camera(page);
    expect(back.s).toBeCloseTo(own.s, 6);
    expect(back.ox).toBeCloseTo(own.ox, 3);
    expect(back.oy).toBeCloseTo(own.oy, 3);
  });
}

test("a close view, and a change of height alone, keep their scale when the screen changes without a turn", async ({ page }) => {
  phoneSizes();
  await page.setViewportSize({ width: 201, height: 345 });
  await page.goto("/");
  await read(page, "userMoved();home=null;ox+=3;draw();0");
  const whole = await camera(page);
  await resize(page, 201, 300);
  expect((await camera(page)).s).toBe(whole.s);
  await resize(page, 201, 345);
  await read(page, "zoom(4,W/2,Hh/2);0");
  const close = await camera(page);
  await resize(page, 402, 690);
  expect((await camera(page)).s).toBe(close.s);
});

test("a chosen tract and an open tree card stay in view when the screen gets wider without a turn", async ({ page }) => {
  phoneSizes();
  for (const what of ["goTract(2)", "sel=K.indexOf(1);treeCard(sel)"]) {
    await page.setViewportSize({ width: 268, height: 460 });
    await page.goto("/");
    await read(page, `wholeFarm();${what};userMoved();home=null;draw();0`);
    await resize(page, 402, 690);
    const c = await camera(page);
    const spots = what.startsWith("goTract") ? (await outlines(page))[2] as Spot[]
      : [TREE.parse(await read(page, "({i:sel,at:[X[sel]/10,Y[sel]/10]})")).at as Spot];
    for (const spot of spots) {
      const [x, y] = place(c, spot);
      expect(x >= -1 && x <= c.W + 1 && y >= -1 && y <= c.H + 1, what).toBe(true);
    }
  }
});

test("a moved view keeps its scale in Full Screen and in a narrower desktop window", async ({ page }) => {
  test.skip(test.info().project.name !== "desktop", "A wide window");
  await page.goto("/");
  await read(page, "userMoved();home=null;ox+=3;draw();0");
  const own = await camera(page);
  await page.locator("#full").click();
  expect((await camera(page)).s).toBe(own.s);
  await page.locator("#full").click();
  await resize(page, 1200, 900);
  expect((await camera(page)).s).toBe(own.s);
});
