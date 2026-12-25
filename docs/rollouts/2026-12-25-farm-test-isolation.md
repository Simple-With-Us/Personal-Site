# Farm Test Isolation

Two checkouts running the farm suite could overwrite each other’s test page or silently use the first server to start.  A passing run could describe another checkout.

## Running the Tests

From `site`, use `npx playwright test --config playwright.farm.config.ts`.  Each local invocation assembles its own page, script, data and sample heights.  A loopback server asks the operating system for an available port.  Its URL reaches the browser workers through Playwright’s base URL fixture.  A test compares the served page and script with the checkout.

- Set `FARM_E2E_PORT` to a decimal port to request a specific one.  Zero selects any free port.  An occupied port stops the run before the browser tests start.
- Set `FARM_SITE_BASE_URL` to test an existing deployment explicitly.  This skips local setup and the local identity check.
- Use `--list` to inspect tests without creating a build or starting a server.
- Run `node tests/farm-e2e/serve.mjs 0` for a local preview.  Stop it with Control-C to release its directory.  Running `build.mjs` alone leaves a new folder for inspection and prints its path.

Only the build function allocates the scratch directory.  It removes a partial build on error.  The server removes its own build on a bind failure or normal shutdown.  Neither tool accepts a destination folder to clear.  A forced process kill can leave a temporary directory behind.

## Verification

Run `npm run test:unit` for folder, failed-build, invalid-port, busy-port and simultaneous server cases.  Run the photo and page identity specs concurrently in two checkouts with different map scripts.  Both should return their own bytes.  An already running preview should survive a second run requesting its port.  Verify that a failed browser test still releases its local build.

This change affects only local and CI tests.  The served map and its data are unchanged.
