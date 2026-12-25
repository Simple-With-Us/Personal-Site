import { defineConfig, devices } from "@playwright/test";

// The Tree Farm Analysis map (farm/) is a static page with no build step.  Its
// specs run against a folder build.mjs assembles from the committed data and
// code, with made-up height pictures where the server keeps the real ones.
// The three projects are a laptop, a large phone and the narrowest phone the
// page supports; the two phone projects use touch.
// Local runs reserve an ephemeral loopback port, or the exact FARM_E2E_PORT.
// An explicit FARM_SITE_BASE_URL uses an already-served build.
const baseURL = process.env.FARM_SITE_BASE_URL;

export default defineConfig({
  testDir: "./tests/farm-e2e",
  fullyParallel: true,
  reporter: [["list"]],
  use: {
    ...(baseURL ? { baseURL } : {}),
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
  globalSetup: baseURL ? undefined : "./tests/farm-e2e/setup.mjs",
});
