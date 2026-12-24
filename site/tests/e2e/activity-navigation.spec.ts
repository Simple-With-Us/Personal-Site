import { readFileSync } from "node:fs";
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
  await expect(page.getByRole("heading", { name: "Recent Activity", exact: true })).toBeVisible();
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

const digest = "https://simple-with-us.github.io/AI-Fleet-Coordinator/digest.md";

async function serveDigest(page: Page, lines: string[]) {
  await page.route(digest, (route) => route.fulfill({
    contentType: "text/markdown",
    headers: { "access-control-allow-origin": "*" },
    body: ["## 2026-01-02", "### Issues opened", ...lines.map((line) => `- ${line}`)].join("\n"),
  }));
}

test("activity rows show plain titles linked to their pull request or issue", async ({ page }) => {
  const rows: [line: string, title: string, href: string | null][] = [
    ["**AFC** `Claude` [AFC-1](https://linear.app/a/issue/AFC-1/slug): A plain title", "AFC-1: A plain title", "https://linear.app/a/issue/AFC-1/slug"],
    ["**CT** `Grok` `Codex` [#2](https://github.com/a/b/pull/2): Two seats _(by someone)_", "#2: Two seats", "https://github.com/a/b/pull/2"],
    ["**ST** [ST-3](https://linear.app/a/issue/ST-3): [Sweep] Fix (all) [of] it", "ST-3: [Sweep] Fix (all) [of] it", "https://linear.app/a/issue/ST-3"],
    ["**ST** [#4](https://github.com/a/b/pull/4): Read st_peer_prices in `code`", "#4: Read st_peer_prices in code", "https://github.com/a/b/pull/4"],
    ["**C** [#5](https://github.com/a/b/pull/5): An app with a one-letter code", "#5: An app with a one-letter code", "https://github.com/a/b/pull/5"],
    ["**BF** No reference at all", "No reference at all", null],
    ["**BF** [BF-7](http://example.com/7): Not a secure link", "BF-7: Not a secure link", null],
    ["**BF** [BF-8](javascript:void): Not a web link", "BF-8: Not a web link", null],
    ["**BF** [BF-9](https://linear.app/a/issue/BF-9): See [the guide](https://example.com/g) <img src=x>", "BF-9: See the guide <img src=x>", "https://linear.app/a/issue/BF-9"],
    ["**BF** Follow up to [#11](https://github.com/a/b/pull/11)", "Follow up to #11", "https://github.com/a/b/pull/11"],
    ["**constructor** [#13](https://github.com/a/b/pull/13): Not an app code", "·#13: Not an app code", "https://github.com/a/b/pull/13"],
  ];
  await serveDigest(page, [
    ...rows.map(([line]) => line),
    "**BF** [BF-10](https://linear.app/a/issue/BF-10): A [private page](https://board.jays.services/x)",
    "**BF** [BF-12](http://board.jays.services/x): A private page without a secure link",
  ]);
  await page.goto("/");
  const items = page.locator("#activity li");
  await expect(items).toHaveText(rows.map(([, title]) => title));
  for (const [i, [, , href]] of rows.entries()) {
    const link = items.nth(i).getByRole("link");
    if (href) await expect(link).toHaveAttribute("href", href);
    else await expect(link).toHaveCount(0);
  }
  await expect(items.locator('img[src="x"]')).toHaveCount(0);
});

test("the site's security rule allows everything the home page loads", async ({ page }) => {
  const config = JSON.parse(readFileSync(new URL("../../vercel.json", import.meta.url), "utf8")) as {
    headers: { headers: { key: string; value: string }[] }[];
  };
  const policy = config.headers.flatMap((entry) => entry.headers).find((header) => header.key === "Content-Security-Policy")!.value;
  // The dev server does not send the site's headers, so add the real rule here.
  await page.route((url) => url.pathname === "/" && url.hostname === "127.0.0.1", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "content-security-policy": policy } });
  });
  await serveDigest(page, ["**AFC** [AFC-1](https://linear.app/a/issue/AFC-1): Loaded"]);
  for (const host of ["www.youtube.com", "sketchfab.com"]) {
    await page.route(`https://${host}/**`, (route) => route.fulfill({ contentType: "text/html", body: `<p>${host}</p>` }));
  }
  await page.addInitScript(() => {
    const blocked: string[] = [];
    Object.assign(window, { blocked });
    document.addEventListener("securitypolicyviolation", (event) => blocked.push(`${event.effectiveDirective} ${event.blockedURI}`));
  });
  await page.goto("/");
  await expect(page.locator("#activity li")).toHaveText(["AFC-1: Loaded"]);
  const media = page.locator("#media");
  await media.scrollIntoViewIfNeeded();
  await expect(page.frameLocator('iframe[title="Spaceport3D on YouTube"]').getByText("www.youtube.com")).toBeVisible();
  await media.getByRole("button", { name: "Load Model" }).click();
  await expect(page.frameLocator('iframe[title="Spaceport3D on Sketchfab"]').getByText("sketchfab.com")).toBeVisible();
  // Only the dev server loads these.  The built site serves its analytics itself.
  const devOnly = /^script-src-elem https:\/\/va\.vercel-scripts\.com\/v1\/(speed-insights\/)?script\.debug\.js$/;
  const blocked = async () => {
    const all = await page.evaluate(() => (window as unknown as { blocked: string[] }).blocked);
    return all.filter((entry) => !devOnly.test(entry));
  };
  expect(await blocked()).toEqual([]);
  // The rule is really on:  an address it does not list stays blocked.
  await page.evaluate(() => fetch("https://example.com/").catch(() => null));
  await expect.poll(blocked).toEqual(["connect-src https://example.com/"]);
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
