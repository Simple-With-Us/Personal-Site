import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";

test("the server serves the page and script from this checkout", async ({ request }) => {
  test.skip(Boolean(process.env.FARM_SITE_BASE_URL), "An external build was requested.");
  for (const name of ["index.html", "farm.js"]) {
    const response = await request.get(`/${name}`);
    expect(response.status(), name).toBe(200);
    const source = readFileSync(new URL(`../../../farm/${name}`, import.meta.url));
    expect((await response.body()).equals(source), `Different bytes for ${name}`).toBe(true);
  }
});
