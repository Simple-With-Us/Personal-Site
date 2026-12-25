import { defineConfig, devices } from "@playwright/test";

// The Tree Farm Analysis map (farm/) is a static page with no build step.  Its
// specs run against a folder build.mjs assembles from the committed data and
// code, with made-up height pictures where the server keeps the real ones.
// The three projects are a laptop, a large phone and the narrowest phone the
// page supports; the two phone projects use touch.
const baseURL = process.env.FARM_SITE_BASE_URL ?? "http://127.0.0.1:3103";

export default defineConfig({
  testDir: "./tests/farm-e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    baseURL,
    timezoneId: "America/Chicago",
    trace: "retain-on-failure",
  },
  projects: [
    {
      name: "desktop",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1375, height: 900 } },
    },
    {
      name: "phone-390",
      use: { ...devices["Pixel 7"], viewport: { width: 390, height: 844 } },
    },
    {
      name: "phone-320",
      use: { ...devices["Pixel 7"], viewport: { width: 320, height: 640 } },
    },
  ],
  webServer: {
    command: "node tests/farm-e2e/build.mjs && node tests/farm-e2e/serve.mjs 3103",
    url: baseURL,
    timeout: 60_000,
    reuseExistingServer: !process.env.CI,
  },
});
