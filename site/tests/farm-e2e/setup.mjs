import { startFarmServer } from "./serve.mjs";

export default async function setup() {
  const server = await startFarmServer(process.env.FARM_E2E_PORT);
  // Playwright's baseURL fixture reads this in every worker.
  const previous = process.env.PLAYWRIGHT_TEST_BASE_URL;
  process.env.PLAYWRIGHT_TEST_BASE_URL = server.baseURL;
  return async () => {
    if (previous === undefined) delete process.env.PLAYWRIGHT_TEST_BASE_URL;
    else process.env.PLAYWRIGHT_TEST_BASE_URL = previous;
    await server.close();
  };
}
