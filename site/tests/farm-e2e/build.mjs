#!/usr/bin/env node
// Assembles the Tree Farm Analysis map for its Playwright specs: the page and
// its script from farm/, the packed data from pack.py, and made-up height
// pictures where the server keeps the real ones.  No photo is copied, so the
// page shows its base map and data only.
//
// Usage: node site/tests/farm-e2e/build.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { writeHeights } from "./heights.mjs";

const FARM = fileURLToPath(new URL("../../../farm/", import.meta.url));

export function buildFarm() {
  const directory = mkdtempSync(join(tmpdir(), "personal-site-farm-e2e-"));
  const remove = () => rmSync(directory, { recursive: true, force: true });
  try {
    execFileSync("python3", ["-B", join(FARM, "tools", "cluster_outlines.py"), "--selftest"], { stdio: "inherit" });
    for (const name of ["index.html", "farm.js"]) {
      copyFileSync(join(FARM, name), join(directory, name));
    }
    execFileSync("python3", [join(FARM, "pack.py"), directory], { stdio: "inherit" });
    const canopy = JSON.parse(readFileSync(join(FARM, "data", "canopy.json"), "utf8"));
    writeHeights(join(directory, "heights"), canopy.dates.map((d) => d.id));
    return { directory, remove };
  } catch (error) {
    remove();
    throw error;
  }
}

if (import.meta.main) console.log(`farm map assembled in ${buildFarm().directory}`);
