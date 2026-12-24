// Where the farm map's specs assemble the page they test.  It is a scratch
// folder outside the repository: the map's own code and data are copied there,
// packed, and joined to made-up height pictures.
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
export const SITE_DIR = join(tmpdir(), "personal-site-farm-e2e");
