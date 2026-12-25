import { expect, test, type Page } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";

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
async function served(page: Page) {
  const build = await page.evaluate(() => (window as unknown as { FARM_DATA: { build: string } }).FARM_DATA.build);
  const response = await page.request.get(`/exports/index.json?b=${build}`);
  expect(response.status()).toBe(200);
  return { build, manifest: await response.json() as { files: { name: string; sha256: string; bytes: number }[] } };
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
  const manifest = JSON.parse(await (await page.request.get("/exports/index.json")).text()) as Record<string, unknown>;
  manifest.build = "0".repeat(64);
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
