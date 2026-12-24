#!/usr/bin/env node
// A dependency-free static server for the farm map's Playwright specs, serving
// the folder build.mjs assembles.  The page loads nothing from outside that
// folder.
//
// Usage: node site/tests/farm-e2e/serve.mjs [port]
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { SITE_DIR } from "./folder.mjs";

const PORT = Number(process.argv[2] || 3103);
const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

const server = createServer((req, res) => {
  const url = new URL(req.url || "/", `http://127.0.0.1:${PORT}`);
  // normalize() collapses any ../ segments before the join, so a request can
  // never climb out of the served folder.
  let asked;
  try {
    asked = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end("bad request");
    return;
  }
  const rel = normalize(asked).replace(/^(\.\.[/\\])+/, "");
  let file = join(SITE_DIR, rel);
  if (!file.startsWith(SITE_DIR)) {
    res.writeHead(403).end("forbidden");
    return;
  }
  try {
    if (statSync(file).isDirectory()) file = join(file, "index.html");
    if (!statSync(file).isFile()) throw new Error("not a file");
  } catch {
    res.writeHead(404).end("not found");
    return;
  }
  res.writeHead(200, {
    "content-type": TYPES[extname(file).toLowerCase()] || "application/octet-stream",
    "cache-control": "no-store",
  });
  const stream = createReadStream(file);
  // a file that disappears between the check and the open must not end the server
  stream.on("error", () => {
    if (!res.headersSent) res.writeHead(404);
    res.end("not found");
  });
  stream.pipe(res);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`farm map served on http://127.0.0.1:${PORT}`);
});
