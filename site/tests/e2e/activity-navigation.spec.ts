import { expect, test } from "@playwright/test";

const activity = "https://activity.jays.services/";

test("portfolio links to the full activity site and keeps its recent preview", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Primary", exact: true });
  await expect(nav.getByRole("link", { name: "Home", exact: true })).toHaveAttribute("href", "/");
  await expect(nav.getByRole("link", { name: "Activity", exact: true })).toHaveAttribute("href", activity);
  await expect(page.getByRole("link", { name: "View Activity", exact: true })).toHaveAttribute("href", activity);
  await expect(page.getByRole("link", { name: "View Full Activity Log" })).toHaveAttribute("href", activity);
  await expect(page.getByRole("heading", { name: "Recent activity" })).toBeVisible();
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
});
