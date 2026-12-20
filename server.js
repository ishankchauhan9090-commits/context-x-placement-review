import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { extname, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateCase } from "./src/decision-engine.js";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PUBLIC = resolve(ROOT, "public");
const PORT = Number(process.env.PORT || 8080);
const MAX_BODY = 1_000_000;

const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".wasm": "application/wasm"
};

function sendJson(response, status, value) {
  response.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff"
  });
  response.end(JSON.stringify(value));
}

async function readJsonBody(request) {
  let size = 0;
  const chunks = [];
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error("Request body is too large."), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Object.assign(new Error("Request body must contain valid JSON."), { status: 400 });
  }
}

async function serveStatic(pathname, response) {
  let requested;
  try {
    requested = decodeURIComponent(pathname).replace(/^\/+/, "") || "index.html";
  } catch {
    sendJson(response, 400, { error: "Invalid path." });
    return;
  }
  const file = resolve(PUBLIC, requested);
  if (file !== PUBLIC && !file.startsWith(PUBLIC + sep)) {
    sendJson(response, 404, { error: "Not found." });
    return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, {
      "content-type": MIME_TYPES[extname(file)] || "application/octet-stream",
      "cache-control": extname(file) === ".html" ? "no-store" : "public, max-age=300",
      "x-content-type-options": "nosniff",
      "referrer-policy": "no-referrer"
    });
    response.end(body);
  } catch {
    sendJson(response, 404, { error: "Not found." });
  }
}

const server = createServer(async (request, response) => {
  const url = new URL(request.url || "/", "http://" + (request.headers.host || "localhost"));

  if (request.method === "GET" && url.pathname === "/health") {
    sendJson(response, 200, { status: "ok" });
    return;
  }

  if (request.method === "GET" && url.pathname === "/api/cases") {
    try {
      const cases = await readFile(resolve(PUBLIC, "cases.json"), "utf8");
      sendJson(response, 200, JSON.parse(cases));
    } catch {
      sendJson(response, 500, { error: "Case fixtures could not be loaded." });
    }
    return;
  }

  if (request.method === "POST" && (url.pathname === "/api/context-war" || url.pathname === "/api/context-war/explain")) {
    try {
      const input = await readJsonBody(request);
      const result = evaluateCase(input);
      if (url.pathname.endsWith("/explain")) {
        sendJson(response, 200, { ...result.response, trace: result.trace });
      } else {
        sendJson(response, 200, result.response);
      }
    } catch (error) {
      sendJson(response, error.status || 400, { error: error.message || "Case could not be evaluated." });
    }
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "API route not found." });
    return;
  }
  if (request.method !== "GET" && request.method !== "HEAD") {
    sendJson(response, 405, { error: "Method not allowed." });
    return;
  }
  await serveStatic(url.pathname, response);
});

server.listen(PORT, process.env.HOST || "0.0.0.0", () => {
  process.stdout.write("Context X is listening on port " + PORT + "\n");
});
