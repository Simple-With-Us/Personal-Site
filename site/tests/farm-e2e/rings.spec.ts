import { expect, test, type Page } from "@playwright/test";

// The pine rings of the Tree Farm Analysis map.  Their words come from the ring
// files in farm/data/carried/, so a date with other photos before and after it,
// or with no rings at all, must still read right.

const DATES = 'select[data-s="ov"]';

function faultsOf(page: Page) {
  const faults: string[] = [];
  page.on("pageerror", (error) => faults.push(error.message));
  return faults;
}

// Opens April 2021, after changing the packed page data when a test needs to.
async function openApril(page: Page, change?: string) {
  if (change) {
    await page.route("**/farm-data.js", async (route) => {
      const response = await route.fetch();
      await route.fulfill({ response, body: `${await response.text()}\n${change}` });
    });
  }
  await page.goto("/");
  await page.locator(DATES).first().selectOption("p2021");
}

// The page puts a no-break space in each sentence gap, which toContainText reads as a space.
test("April 2021 rings name the photos before and after it", async ({ page }) => {
  const faults = faultsOf(page);
  await openApril(page);
  const summary = page.locator("#p-sum");
  await expect(summary).toContainText("Pines Seen Before and After");
  await expect(summary).toContainText("Each ring is a pine seen before and after April 2021.");
  await expect(summary).toContainText(
    "Tract 3 pines were seen in December 2019 and January 2022, and Tract 2 and 4 pines in January 2018 and January 2022.",
  );
  await expect(summary).toContainText(
    "In Tracts 2 and 4 seen after means a live crown at that spot in January 2022, which can be a neighbor’s.",
  );
  await expect(summary).toContainText("They are not part of the totals above.");
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay")).toContainText("Pines Seen Before and After");
  expect(faults).toEqual([]);
});

test("the ring words follow the ring file, not one date", async ({ page }) => {
  const faults = faultsOf(page);
  await openApril(
    page,
    'FARM_DATA.car.p2021={k:"both",n:[[3,5]],s:[{t:[3],b:"May 2016",a:"June 2023",c:0}]};' +
      'FARM_DATA.old.find((o)=>o.id==="p2021").name="May 2020";',
  );
  const summary = page.locator("#p-sum");
  await expect(summary).toContainText("Each ring is a pine seen before and after May 2020.");
  await expect(summary).toContainText("Tract 3 pines were seen in May 2016 and June 2023.");
  await expect(summary).not.toContainText("April 2021.");
  await expect(summary).not.toContainText("neighbor’s");
  expect(faults).toEqual([]);
});

test("a date with totals and no rings still fills every tab", async ({ page }) => {
  const faults = faultsOf(page);
  await openApril(page, "delete FARM_DATA.car.p2021;");
  await expect(page.locator("#p-sum")).toContainText("Live Pines in All");
  await expect(page.locator("#p-sum")).not.toContainText("Before and After");
  await page.locator("#t-lay").click();
  await expect(page.locator("#p-lay")).toContainText("About the Topography");
  await expect(page.locator("#p-lay")).not.toContainText("Before and After");
  expect(faults).toEqual([]);
});
