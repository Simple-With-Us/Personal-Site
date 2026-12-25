#!/usr/bin/env node
// Local Playwright runs start this server with a new build and their own port.
// The page loads only files assembled by buildFarm().
//
// Usage: node site/tests/farm-e2e/serve.mjs [port]
import { once } from "node:events";
import { createReadStream, statSync } from "node:fs";
import { createServer } from "node:http";
import { extname, join, normalize } from "node:path";
import { buildFarm } from "./build.mjs";

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
};

function serveFile(directory, req, res) {
  let asked;
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    asked = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end("bad request");
    return;
  }
  // normalize() collapses any ../ segments before the join, so a request can
  // never climb out of the served folder.
  const rel = normalize(asked).replace(/^(\.\.[/\\])+/, "");
  let file = join(directory, rel);
  if (!file.startsWith(directory)) {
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
}

export async function startFarmServer(portText = "0") {
  if (!/^\d{1,5}$/.test(portText) || Number(portText) > 65535) {
    throw new Error("FARM_E2E_PORT must be a decimal port in the range 0–65535.");
  }
  const { directory, remove } = buildFarm();
  const server = createServer((req, res) => serveFile(directory, req, res));
  try {
    server.listen(Number(portText), "127.0.0.1");
    await once(server, "listening");
  } catch (error) {
    remove();
    throw error;
  }
  return {
    baseURL: `http://127.0.0.1:${server.address().port}`,
    async close() {
      try {
        await new Promise((resolve) => {
          server.close(resolve);
          server.closeAllConnections();
        });
      } finally {
        remove();
      }
    },
  };
}

if (import.meta.main) {
  const server = await startFarmServer(process.argv[2] ?? "3103");
  process.once("SIGINT", server.close);
  process.once("SIGTERM", server.close);
  console.log(`farm map served on ${server.baseURL}`);
}
