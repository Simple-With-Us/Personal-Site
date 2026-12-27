import { expect, test, type Page } from "@playwright/test";

const LINE = "This map is also at treetracts.com/familyfarm.";

// The page of this checkout, answered under another address.
async function openAt(page: Page, address: string) {
  await page.route(url => url.hostname !== "127.0.0.1", async route => {
    const url = new URL(route.request().url());
    await route.fulfill({ response: await page.request.get(url.pathname.replace(/^\/familyfarm/, "")) });
  });
  await page.goto(address);
}

test("Help ends with the map's other address, except on that address", async ({ page }) => {
  test.skip(Boolean(process.env.FARM_SITE_BASE_URL), "An external build was requested.");
  for (const [address, shown, lockHost] of [
    ["/", true, null],
    ["https://farm.jays.services/", true, "farm.jays.services"],
    ["https://nottreetracts.com/", true, null],
    ["https://treetracts.com/familyfarm/", false, "treetracts.com"],
    ["https://www.treetracts.com/familyfarm/", false, null],
  ] as const) {
    await openAt(page, address);
    await page.getByRole("tab", { name: "Help" }).click();
    const help = page.getByRole("tabpanel", { name: "Help" }), last = help.locator("p").last();
    await expect(help).toContainText("This page was updated");
    if (shown) {
      await expect(last, address).toHaveText(LINE);
      await expect(last).toHaveClass("mut");
      await expect(last.getByRole("link")).toHaveAttribute("href", "https://treetracts.com/familyfarm/");
    } else {
      await expect(last, address).toContainText("This page was updated");
      await expect(help).not.toContainText("This map is also at");
    }
    const lock = help.getByRole("link", { name: "Lock Maps", exact: true });
    if (lockHost) {
      await expect(lock, address).toHaveAttribute("href", "/_tt/logout");
      await expect(lock, address).toHaveAccessibleDescription(
        `You’ll need the PIN to reopen maps on ${lockHost} in this browser.`,
      );
    } else {
      await expect(lock, address).toHaveCount(0);
    }
    // Neither the name of the page nor its share link follows the other address.
    await expect(page).toHaveTitle(/^Tree Farm Analysis/);
    await expect(page.locator("#side h1").first()).not.toContainText(/tree\s?tracts/i);
    await page.getByRole("button", { name: "Share Map View" }).click();
    expect((await page.getByLabel("Map link").inputValue()).split("#")[0]).toBe(page.url().split("#")[0]);
  }
});

test("a print names the address in its small note and stays on one page", async ({ page }) => {
  for (const [photo, layers] of [["dec", false], ["dec", true], ["jan", false], ["p2019", false]] as const) {
    await page.goto("/");
    await page.locator('#ph select[data-s="photo"]').selectOption(photo);
    if (layers) await page.evaluate(() => globalThis.eval("for(const o of OV)if(o.has())ovSet(o,true)"));
    for (const format of ["Letter", "A4"]) {
      const pdf = await page.pdf({ format, landscape: true, preferCSSPageSize: true, printBackground: true });
      expect(pdf.toString("latin1").match(/\/Type\s*\/Page\b/g), `${photo}${layers ? " with every layer" : ""} on ${format}`).toHaveLength(1);
    }
  }
  await page.emulateMedia({ media: "print" });
  const note = page.locator("#printHeading .mut");
  await expect(note).toBeVisible();
  await expect(note).toContainText("Tract lines are approximate.");
  await expect(note).toContainText("Estimates and dots come from imagery.");
  await expect(note).toContainText("Some trees have no dot.");
  await expect(note).toContainText("No ground check.");
  expect((await note.innerText()).split("\n").at(-1)).toBe("treetracts.com/familyfarm");
  await expect(note).toHaveCSS("font-size", "11px");
  await expect(note.locator("a,h1,h2,h3,b,strong")).toHaveCount(0);
  await expect(page.locator("#printHeading h1")).toHaveText("Tree Farm Analysis");
  // On the screen the page itself does not show it.
  await page.emulateMedia({ media: "screen" });
  await expect(note).toBeHidden();
});
