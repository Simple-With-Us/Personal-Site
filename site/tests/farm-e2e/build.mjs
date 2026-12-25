#!/usr/bin/env node
// Assembles the Tree Farm Analysis map for its Playwright specs: the page and
// its script from farm/, the packed data from pack.py, and made-up height
// pictures where the server keeps the real ones.  No photo is copied, so the
// page shows its base map and data only.
//
// Usage: node site/tests/farm-e2e/build.mjs
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ROOT, SITE_DIR } from "./folder.mjs";
import { writeHeights } from "./heights.mjs";

const FARM = join(ROOT, "farm");
execFileSync("python3", [join(FARM, "tools", "cluster_outlines.py"), "--selftest"], { cwd: ROOT, stdio: "inherit" });

rmSync(SITE_DIR, { recursive: true, force: true });
mkdirSync(SITE_DIR, { recursive: true });
for (const name of ["index.html", "farm.js"]) {
  copyFileSync(join(FARM, name), join(SITE_DIR, name));
}
execFileSync("python3", [join(FARM, "pack.py"), SITE_DIR], { cwd: ROOT, stdio: "inherit" });
const canopy = JSON.parse(readFileSync(join(FARM, "data", "canopy.json"), "utf8"));
writeHeights(join(SITE_DIR, "heights"), canopy.dates.map((d) => d.id));
console.log(`farm map assembled in ${SITE_DIR}`);
