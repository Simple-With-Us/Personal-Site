import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { startFarmServer } from "../farm-e2e/serve.mjs";

test("invalid port settings fail before the farm build", async () => {
  for (const value of ["", "-1", "65536", "3103; echo injected", "1.5"]) {
    await assert.rejects(startFarmServer(value), /FARM_E2E_PORT/);
  }
});

test("simultaneous farm servers use different ports and cannot reuse a busy one", async (t) => {
  const first = await startFarmServer();
  t.after(() => first.close());
  const second = await startFarmServer();
  t.after(() => second.close());
  assert.notEqual(first.baseURL, second.baseURL);
  await assert.rejects(startFarmServer(new URL(first.baseURL).port), { code: "EADDRINUSE" });
  const expected = readFileSync(new URL("../../../farm/farm.js", import.meta.url));
  for (const { baseURL } of [first, second]) {
    const response = await fetch(new URL("/farm.js", baseURL));
    assert.equal(response.status, 200);
    assert.ok(expected.equals(new Uint8Array(await response.arrayBuffer())));
  }
});

test("standalone builds own distinct folders and preserve siblings on success and failure", (t) => {
  const root = mkdtempSync(join(tmpdir(), "farm-harness-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const sibling = "personal-site-farm-e2e-peer";
  const directory = join(root, sibling);
  mkdirSync(directory);
  writeFileSync(join(directory, "index.html"), "existing farm");
  const build = fileURLToPath(new URL("../farm-e2e/build.mjs", import.meta.url));
  const env = { ...process.env, TMPDIR: root, FARM_E2E_SITE_DIR: directory, FARM_E2E_OWN_FOLDER: "1" };
  for (let run = 1; run <= 2; run++) {
    const result = spawnSync(process.execPath, [build], { env, encoding: "utf8" });
    assert.equal(result.status, 0, result.stderr);
    assert.equal(readdirSync(root).length, run + 1);
    assert.equal(readFileSync(join(directory, "index.html"), "utf8"), "existing farm");
  }
  const beforeFailure = readdirSync(root).sort();
  const result = spawnSync(process.execPath, [build], {
    encoding: "utf8",
    env: { ...env, PATH: root },
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /python3.*ENOENT/);
  assert.deepEqual(readdirSync(root).sort(), beforeFailure);
  assert.equal(readFileSync(join(directory, "index.html"), "utf8"), "existing farm");
});
