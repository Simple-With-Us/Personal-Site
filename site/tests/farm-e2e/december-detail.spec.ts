import { expect, test, type Page } from "@playwright/test";

// December 2026 has three sets of sharper pieces laid over its first photo.  They are 256, 64 and 32 m wide,
// and each set is asked for only at its own closeness.
const PIXEL = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
type Levels = { dir: string; b: number[]; lv: [number, number, string[]][] };
const run = <T,>(page: Page, code: string) => page.evaluate(c => globalThis.eval(c), code) as Promise<T>;

async function openDecember(page: Page) {
  const asked: string[] = [];
  await page.route("**/farm-data.js", async route => {
    const answer = await route.fetch();
    await route.fulfill({ response: answer, body: await answer.text() + '\nwindow.FARM_DATA.photos=[{id:"dec",name:"dec",overview:{src:"photos/dec.webp",w:2016,h:1880},tiles:[]}];' });
  });
  await page.route("**/photos/**", route => {
    asked.push(new URL(route.request().url()).pathname.replace(/^.*\/photos\//, ""));
    return route.fulfill({ contentType: "image/png", body: PIXEL });
  });
  await page.goto("/");
  await expect(page.locator("#c")).toHaveAttribute("aria-busy", "false");
  return asked;
}

test("December's sharpest pieces are asked for only at the closest view, and only the ones in sight", async ({ page }) => {
  const asked = await openDecember(page);
  const { dir, b, lv } = await run<Levels>(page, "D.sharp.dec");
  expect(lv.map(([size]) => size)).toEqual([256, 64, 32]);
  // A place with a piece of the sharpest set, in the middle of the map at so many device pixels a meter.
  const [size, at, missing] = lv[2];
  const columns = Math.ceil(b[2] / size), rows = Math.ceil(b[3] / size), none = new Set(missing);
  const cells = Array.from({ length: columns * rows }, (_, i) => [i % columns, Math.floor(i / columns)]).filter(([c, r]) => !none.has(`${c}_${r}`));
  const [c, r] = cells[Math.floor(cells.length / 2)];
  const show = (closeness: number) => run(page, `(() => { fit([${b[0] + (c + 0.5) * size},${b[1] + (r + 0.5) * size},${b[0] + (c + 0.5) * size},${b[1] + (r + 0.5) * size}],0); const z=${closeness}/devicePixelRatio; zoom(z/s); return s*devicePixelRatio })()`);
  const from = (level: number) => asked.filter(name => name.startsWith(`${dir}/${level}/`));

  expect(await show(at - 1)).toBeCloseTo(at - 1, 5);
  await expect.poll(() => from(1).length, "the middle set is asked for").toBeGreaterThan(0);
  await expect.poll(() => run(page, "imgs.dec.filter(t=>t.i&&!t.i.complete).length"), "all it asked for has come").toBe(0);
  expect(from(2), "nothing of the sharpest set yet").toEqual([]);

  expect(await show(at)).toBeCloseTo(at, 5);
  await expect.poll(() => from(2), "the piece in the middle").toContain(`${dir}/2/${c}_${r}.webp`);
  await expect.poll(() => run(page, "imgs.dec.filter(t=>t.i&&!t.i.complete).length")).toBe(0);
  const [left, top, right, bottom] = await run<number[]>(page, "[(0-ox)/s,(0-oy)/s,(W-ox)/s,(Hh-oy)/s]");
  for (const name of from(2)) {
    const [x, y] = name.replace(/^.*\/|\.webp$/g, "").split("_").map(Number);
    expect(none.has(`${x}_${y}`), `${name} is not on the list of missing pieces`).toBe(false);
    expect(b[0] + x * size < right && b[0] + (x + 1) * size > left && b[1] + y * size < bottom && b[1] + (y + 1) * size > top, `${name} is in sight`).toBe(true);
  }
});
