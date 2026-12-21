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

test("mobile menu includes the same Activity link", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const activityLink = page.getByRole("menuitem", { name: "Activity", exact: true });
  await expect(async () => {
    if (!(await activityLink.isVisible())) {
      await page.getByRole("button", { name: "Open menu" }).click({ timeout: 1000 });
    }
    await expect(activityLink).toHaveAttribute("href", activity, { timeout: 1000 });
  }).toPass({ timeout: 8000 });
});
