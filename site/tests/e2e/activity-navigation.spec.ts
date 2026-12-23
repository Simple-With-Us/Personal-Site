import { expect, test, type Page } from "@playwright/test";
import { latoFontCss } from "./fonts";

const activity = "https://activity.jays.services/";
const operations = "https://simple-with-us.github.io/AI-Fleet-Coordinator/fleet-operations/";
const github = "https://github.com/Simple-With-Us";
const simpleWithUs = "https://simplewithus.com/";

const menuItems = [
  "Home",
  "About",
  "Work",
  "Apps",
  "Activity",
  "Fleet Operations",
  "GitHub",
  "Simple With Us",
];

const primaryNav = (page: Page) => page.getByRole("navigation", { name: "Primary", exact: true });

test("portfolio links to the full activity site and keeps its recent preview", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const nav = primaryNav(page);
  await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
  await expect(nav.getByRole("link", { name: "Activity", exact: true })).toHaveAttribute("href", activity);
  await expect(page.getByRole("link", { name: "View Activity", exact: true })).toHaveAttribute("href", activity);
  await expect(page.getByRole("link", { name: "View Full Activity Log" })).toHaveAttribute("href", activity);
  await expect(page.getByRole("link", { name: "See Fleet Operations" })).toHaveAttribute("href", operations);
  await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
});

test("the desktop menu lists every destination in order", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const nav = primaryNav(page);
  await expect(nav.getByRole("link")).toHaveText(menuItems);
  await expect(nav.getByRole("link", { name: "Fleet Operations", exact: true })).toHaveAttribute("href", operations);
  for (const [name, href] of [["GitHub", github], ["Simple With Us", simpleWithUs]]) {
    const link = nav.getByRole("link", { name, exact: true });
    await expect(link).toHaveAttribute("href", href);
    await expect(link).toHaveAttribute("rel", "noopener");
    await expect(link).not.toHaveAttribute("target");
  }
});

test("the personal GitHub link has its own name", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "GitHub", exact: true })).toHaveCount(1);
  await expect(page.getByRole("contentinfo").getByRole("link", { name: "GitHub Profile", exact: true })).toBeVisible();
  const social = page.getByRole("menu", { name: "Social links" });
  // The button works once the page has hydrated.
  await expect(async () => {
    await page.getByRole("button", { name: "Social", exact: true }).click();
    await expect(social).toBeVisible({ timeout: 1000 });
  }).toPass();
  await expect(social.getByRole("menuitem", { name: "GitHub Profile", exact: true })).toBeVisible();
  await expect(social.getByRole("menuitem", { name: "Simple With Us" })).toHaveCount(0);
});

test("the header stays on one row and never scrolls sideways", async ({ page }) => {
  await page.route("https://fonts.googleapis.com/**", (route) => route.abort());
  await page.goto("/");
  await page.addStyleTag({ content: latoFontCss() });
  await page.evaluate(() => document.fonts.ready);
  const nav = primaryNav(page);
  const menuButton = page.locator('summary[aria-label="Site menu"]');
  for (const width of [1280, 1152, 1151, 1024, 900, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 800 });
    if (width >= 1152) {
      await expect(menuButton).toBeHidden();
      const items = [...(await nav.getByRole("link").all()), page.getByRole("button", { name: "Social", exact: true })];
      const tops = await Promise.all(items.map(async (item) => Math.round((await item.boundingBox())!.y)));
      expect(new Set(tops).size, `one row at ${width}`).toBe(1);
      const name = (await page.locator("#nav-name").boundingBox())!;
      const first = (await items[0].boundingBox())!;
      expect(name.x + name.width, `name clear of the menu at ${width}`).toBeLessThan(first.x);
    } else {
      await expect(nav).toBeHidden();
      await expect(menuButton).toBeVisible();
    }
    const sideways = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    expect(sideways, `no sideways scrolling at ${width}`).toBeLessThanOrEqual(0);
  }
});

test.describe("before JavaScript", () => {
  test.use({ javaScriptEnabled: false, hasTouch: true });

  test("the first mobile tap opens the Activity link", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.route(activity, (route) => route.fulfill({ body: "Activity test destination" }));
    await page.goto("/");
    const menu = page.locator('summary[aria-label="Site menu"]');
    const nav = page.getByRole("navigation", { name: "Mobile navigation" });
    await expect(nav).toBeHidden();
    await menu.tap();
    const link = nav.getByRole("link", { name: "Activity", exact: true });
    await expect(link).toHaveAttribute("href", activity);
    await link.tap();
    await expect(page).toHaveURL(activity);
  });

  test("the phone menu lists every destination above the social links", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await page.locator('summary[aria-label="Site menu"]').tap();
    const nav = page.getByRole("navigation", { name: "Mobile navigation" });
    const names = (await nav.getByRole("link").allTextContents()).map((name) => name.trim());
    expect(names.slice(0, 9)).toEqual([...menuItems, "GitHub Profile"]);
    expect(names.filter((name) => name === "Simple With Us")).toHaveLength(1);
    await expect(nav.getByRole("link", { name: "Fleet Operations", exact: true })).toHaveAttribute("href", operations);
    for (const [name, href] of [["GitHub", github], ["Simple With Us", simpleWithUs]]) {
      const link = nav.getByRole("link", { name, exact: true });
      await expect(link).toHaveAttribute("href", href);
      await expect(link).toHaveAttribute("rel", "noopener");
      await expect(link).not.toHaveAttribute("target");
    }
  });
});
