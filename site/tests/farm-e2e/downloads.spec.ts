import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { z } from "zod";

// The Download line of the Tracts tab.  build.mjs runs pack.py, which writes
// the page's data with its build and, from that same packed object, the table
// files and exports/index.json beside it.  The page lists the files only while
// index.json names the build of its own data, and saves a file only after its
// bytes match the sha256 in that list.  The names and titles here are the
// tool's.

const FILES = [
  ["marks-by-tract.csv", "Marks by Tract"],
  ["estimates-by-tract.csv", "Estimates by Tract"],
  ["clusters.csv", "Dead Pine Clusters"],
  ["canopy-heights.csv", "Canopy Heights"],
  ["README.txt", "About These Tables"],
];

const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

async function tracts(page: Page) {
  await page.goto("/");
  await page.getByRole("tab", { name: "Tracts" }).click();
}
const box = (page: Page) => page.locator("#dl");
const item = (page: Page, name: string) => box(page).locator(`button[data-file="${name}"]`);
async function openList(page: Page) {
  await box(page).locator("summary").click();
  await expect(box(page)).toHaveAttribute("open", "");
}
// The build of the page's data, and the manifest the served build wrote.
const SHA = z.string().regex(/^[0-9a-f]{64}$/);
const MANIFEST = z.object({ build: SHA, files: z.array(z.object({ name: z.string(), sha256: SHA, bytes: z.number().int().nonnegative() })) });
async function served(page: Page) {
  const build = SHA.parse(await page.evaluate(() => (window as unknown as { FARM_DATA?: { build?: unknown } }).FARM_DATA?.build));
  const response = await page.request.get(`/exports/index.json?b=${build}`);
  expect(response.status()).toBe(200);
  return { build, manifest: MANIFEST.parse(await response.json()) };
}
// One real download: the bytes the browser saved, whole as the manifest says.
// The page hands the browser each file as a Blob, so the type it gives is the type the browser saves by.
const TYPES: Record<string, string> = { csv: "text/csv", json: "application/json", txt: "text/plain" };
async function watchTypes(page: Page) {
  await page.addInitScript(() => {
    const made: string[] = [];
    (window as unknown as { __blobTypes: string[] }).__blobTypes = made;
    const create = URL.createObjectURL.bind(URL);
    URL.createObjectURL = (blob: Blob | MediaSource) => {
      if (blob instanceof Blob) made.push(blob.type);
      return create(blob);
    };
  });
}
const typesOf = (page: Page) => page.evaluate(() => (window as unknown as { __blobTypes: string[] }).__blobTypes);
async function download(page: Page, name: string) {
  const [saved] = await Promise.all([page.waitForEvent("download"), item(page, name).click()]);
  expect(saved.suggestedFilename()).toBe(name);
  const bytes = await readFile((await saved.path())!);
  return bytes;
}

test("the Tracts tab lists the files of its build, and each one downloads whole through the browser", async ({ page }) => {
  await watchTypes(page);
  await tracts(page);
  const { manifest } = await served(page);
  await expect(box(page)).toBeVisible();
  await expect(box(page).locator("summary")).toHaveText("Download These Tables");
  await openList(page);
  await expect(box(page).locator("button")).toHaveCount(FILES.length);
  for (const [name, title] of FILES) {
    await expect(item(page, name)).toContainText(title);
    const line = manifest.files.find((file) => file.name === name)!;
    const bytes = await download(page, name);
    expect(bytes.length, `${name} arrives with the size the manifest gives`).toBe(line.bytes);
    expect(sha256(bytes), `${name} arrives with the sha256 the manifest gives`).toBe(line.sha256);
    // saved as its own type, so a table stays a .csv file in a browser that names by type
    expect(await typesOf(page), `${name} is saved as ${TYPES[name.split(".").pop()!]}`).toContain(TYPES[name.split(".").pop()!]);
  }
  await expect(page.locator("#dlNote")).toBeEmpty();
});

test("the list opens and closes by keyboard, item by item", async ({ page }) => {
  await tracts(page);
  await expect(box(page)).toBeVisible();
  await expect(box(page)).not.toHaveAttribute("open", "");
  await box(page).locator("summary").focus();
  await page.keyboard.press("Enter");
  await expect(box(page)).toHaveAttribute("open", "");
  await page.keyboard.press("Tab");
  await expect(box(page).locator("button").first()).toBeFocused();
  for (let step = 1; step < FILES.length; step += 1) await page.keyboard.press("Tab");
  await expect(box(page).locator("button").last()).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(box(page).locator("button").nth(FILES.length - 2)).toBeFocused();
  await page.locator("#dl summary").focus();
  await page.keyboard.press("Space");
  await expect(box(page)).not.toHaveAttribute("open", "");
});

test("a missing manifest shows no line to click", async ({ page }) => {
  await page.route("**/exports/index.json*", (route) => route.fulfill({ status: 404, body: "" }));
  await tracts(page);
  await expect(box(page)).toBeHidden();
  await expect(page.locator("#dl button")).toHaveCount(0);
});

test("a malformed manifest shows no line to click", async ({ page }) => {
  await page.route("**/exports/index.json*", (route) => route.fulfill({ contentType: "application/json", body: '{"build":"' }));
  await tracts(page);
  await expect(box(page)).toBeHidden();
});

test("a manifest from another build, with the same date and row counts, shows no line to click", async ({ page }) => {
  // The page's data is one build and the manifest on the server is another:  the same files, rows and date, another build.
  const whole = z.looseObject({ build: SHA }).parse(await (await page.request.get("/exports/index.json")).json());
  const manifest = { ...whole, build: "0".repeat(64) };
  await page.route("**/exports/index.json*", (route) => route.fulfill({ contentType: "application/json", body: JSON.stringify(manifest) }));
  await tracts(page);
  await expect(box(page)).toBeHidden();
});

test("a file that arrives changed is not saved, the page says so, and a retry saves it whole", async ({ page }) => {
  await tracts(page);
  const { manifest } = await served(page);
  const whole = manifest.files.find((file) => file.name === "marks-by-tract.csv")!;
  let changed = true;
  await page.route("**/exports/marks-by-tract.csv*", async (route) => {
    if (!changed) return route.fallback();
    changed = false;
    const response = await route.fetch();
    const body = (await response.text()).replace("Tract 3", "Tract 2");
    await route.fulfill({ response, body });
  });
  await openList(page);
  let saved = 0;
  page.on("download", () => { saved += 1; });
  await item(page, "marks-by-tract.csv").click();
  await expect(page.locator("#dlNote")).toHaveText("That file did not come through whole. Try again.");
  await expect(item(page, "marks-by-tract.csv")).toBeEnabled();
  expect(saved, "a changed file is never saved").toBe(0);
  const again = await download(page, "marks-by-tract.csv");
  expect(sha256(again)).toBe(whole.sha256);
  await expect(page.locator("#dlNote")).toBeEmpty();
});

test("a file missing from the edition is named by a note, and a retry saves it", async ({ page }) => {
  await tracts(page);
  await openList(page);
  let missing = true;
  await page.route("**/exports/estimates-by-tract.csv*", (route) => {
    if (!missing) return route.fallback();
    missing = false;
    return route.fulfill({ status: 404, body: "" });
  });
  await item(page, "estimates-by-tract.csv").click();
  await expect(page.locator("#dlNote")).toHaveText("That file could not be fetched just now. Try again, or reload the page for the latest tables.");
  const again = await download(page, "estimates-by-tract.csv");
  expect(again.length).toBeGreaterThan(100);
  await expect(page.locator("#dlNote")).toBeEmpty();
});

test("a second choice while a file is on its way gets an answer, and works once the first is saved", async ({ page }) => {
  await tracts(page);
  await openList(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/exports/marks-by-tract.csv*", async (route) => { await held; await route.fallback(); });
  const first = page.waitForEvent("download");
  await item(page, "marks-by-tract.csv").click();
  await expect(item(page, "marks-by-tract.csv").locator("span")).toHaveText("Marks by Tract (downloading…)");
  for (const [name] of FILES) await expect(item(page, name)).toHaveAttribute("aria-disabled", "true");
  await expect(item(page, "marks-by-tract.csv"), "the chosen button keeps its focus").toBeFocused();
  // the buttons say they are unavailable, so the click is sent without waiting for them
  await item(page, "clusters.csv").click({ force: true });
  await expect(page.locator("#dlNote")).toHaveText("Another file is still downloading. Choose this one when it finishes.");
  release();
  expect((await first).suggestedFilename()).toBe("marks-by-tract.csv");
  await expect(page.locator("#dlNote")).toBeEmpty();
  await expect(box(page).locator("button[aria-disabled]")).toHaveCount(0);
  await expect(item(page, "marks-by-tract.csv").locator("span")).toHaveText("Marks by Tract");
  expect((await download(page, "clusters.csv")).length).toBeGreaterThan(100);
});

test("a list that goes away while a file is on its way leaves nothing stuck when it comes back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await tracts(page);
  await openList(page);
  let release = () => {};
  const held = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/exports/marks-by-tract.csv*", async (route) => { await held; await route.fallback(); });
  const first = page.waitForEvent("download");
  await item(page, "marks-by-tract.csv").click();
  let gone = true;
  await page.route("**/exports/index.json*", (route) => gone ? route.fulfill({ status: 404, body: "" }) : route.fallback());
  const summary = box(page).locator("summary");
  await summary.click();
  await expect(box(page)).not.toHaveAttribute("open", "");
  await summary.click();
  await expect(box(page)).toBeHidden();
  release();
  await first;
  gone = false;
  await page.evaluate(() => (window as unknown as { dlLoad: () => Promise<boolean> }).dlLoad());
  await openList(page);
  await expect(box(page).locator("button[aria-disabled]")).toHaveCount(0);
  expect((await download(page, "clusters.csv")).length).toBeGreaterThan(100);
  expect(errors).toEqual([]);
});

test("the list that arrives after the keyboard has moved on keeps its place", async ({ page }) => {
  await tracts(page);
  const { manifest } = await served(page);
  const whole = z.object({ files: z.array(z.object({ name: z.string(), about: z.string() }).passthrough()) }).passthrough()
    .parse(await (await page.request.get(`/exports/index.json?b=${manifest.build}`)).json());
  await openList(page);
  const place = item(page, "clusters.csv");
  // one answer to the list's question, held until the keyboard is on a file
  const again = async (answer: unknown) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.unroute("**/exports/index.json*");
    await page.route("**/exports/index.json*", async (route) => { await held; await route.fulfill({ json: answer }); });
    const asked = page.evaluate(() => (window as unknown as { dlLoad: () => Promise<boolean> }).dlLoad());
    await place.focus();
    await place.evaluate((button) => { button.dataset.kept = "yes"; });
    release();
    expect(await asked).toBe(true);
  };
  // the same list again:  the very same button, still held
  await again(whole);
  await expect(place).toBeFocused();
  await expect(place).toHaveAttribute("data-kept", "yes");
  // a list with other words for that file:  a new button, on the same file
  await again({ ...whole, files: whole.files.map((file) => file.name === "clusters.csv" ? { ...file, about: "Other words." } : file) });
  await expect(place).toContainText("Other words.");
  await expect(place).not.toHaveAttribute("data-kept");
  await expect(place).toBeFocused();
  // a list without that file:  the line above it
  await again({ ...whole, files: whole.files.filter((file) => file.name !== "clusters.csv") });
  await expect(place).toHaveCount(0);
  await expect(box(page).locator("summary")).toBeFocused();
});

test("a file that never finishes is given up, and the next choice works", async ({ page }) => {
  await page.clock.install();
  await tracts(page);
  await openList(page);
  const asked = page.waitForRequest("**/exports/marks-by-tract.csv*");
  // never answered
  await page.route("**/exports/marks-by-tract.csv*", () => new Promise<void>(() => undefined));
  await item(page, "marks-by-tract.csv").click();
  await asked;
  await expect(item(page, "marks-by-tract.csv")).toHaveAttribute("aria-disabled", "true");
  await page.clock.fastForward(31_000);
  await expect(page.locator("#dlNote")).toHaveText("That file took too long. Try again when your connection is better.");
  await expect(box(page).locator("button[aria-disabled]")).toHaveCount(0);
  expect((await download(page, "clusters.csv")).length).toBeGreaterThan(100);
  await expect(page.locator("#dlNote")).toBeEmpty();
});

test("the note has a place a screen reader knows before there is anything to say", async ({ page }) => {
  await tracts(page);
  await openList(page);
  const note = box(page).getByRole("status");
  await expect(note).toHaveCount(1);
  await expect(note).toBeEmpty();
  expect((await note.evaluate((line) => line.getBoundingClientRect().height))).toBe(0);
});

test("the files say which photo they belong to, whatever date the map shows", async ({ page }) => {
  await tracts(page);
  await openList(page);
  for (const name of ["marks-by-tract.csv", "estimates-by-tract.csv", "clusters.csv"]) await expect(item(page, name)).toContainText("December 2026");
  for (const name of ["marks-by-tract.csv", "estimates-by-tract.csv"]) {
    const rows = (await download(page, name)).toString("utf8").trim().split("\n");
    expect(rows[0].split(",").pop()).toBe("photo");
    expect(rows.length).toBe(8);
    for (const row of rows.slice(1)) expect(row.split(",").pop()).toBe("December 2026");
  }
});

test("a page left open across a new edition shows the line only while that edition still has its list", async ({ page }) => {
  await tracts(page);
  await openList(page);
  await expect(box(page).locator("button")).toHaveCount(FILES.length);
  // The next edition has no exports of this build.
  await page.route("**/exports/index.json*", (route) => route.fulfill({ status: 404, body: "" }));
  await box(page).locator("summary").click();
  await expect(box(page)).not.toHaveAttribute("open", "");
  await box(page).locator("summary").click();
  await expect(box(page)).toBeHidden();
  await expect(page.locator("#dl button")).toHaveCount(0);
});

test("page data without a build shows no line to click", async ({ page }) => {
  await page.route("**/farm-data.js", async (route) => {
    const response = await route.fetch();
    const body = await response.text() + "\ndelete window.FARM_DATA.build;";
    await route.fulfill({ response, body });
  });
  await tracts(page);
  await expect(box(page)).toBeHidden();
});
