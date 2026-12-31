import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { goodServer } from "../src/fixtures.ts";
import { runContractTests } from "../src/runner.ts";
import { HttpTransport } from "../src/transport.ts";

test("http transport tests a streamable-HTTP style server", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      let msg: any;
      try { msg = JSON.parse(body); } catch { msg = { __raw: body }; }
      const out = goodServer(msg);
      res.writeHead(out ? 200 : 202, { "content-type": "application/json" });
      res.end(out ? JSON.stringify(out) : "");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  try {
    const report = await runContractTests(new HttpTransport(`http://127.0.0.1:${port}/mcp`, 5000),
      { callTool: { name: "add_numbers", arguments: { a: 1, b: 2 } } });
    assert.equal(report.summary.compliant, true, JSON.stringify(report.checks, null, 2));
  } finally { server.close(); }
});

test("http transport echoes the Mcp-Session-Id assigned at initialize", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      let msg: any;
      try { msg = JSON.parse(body); } catch { msg = { __raw: body }; }
      if (msg.method !== "initialize" && msg.id !== undefined &&
          req.headers["mcp-session-id"] !== "session-42") {
        res.writeHead(400, { "content-type": "application/json" });
        res.end(JSON.stringify({ jsonrpc: "2.0", id: msg.id,
          error: { code: -32000, message: "missing session id" } }));
        return;
      }
      const out = goodServer(msg);
      res.writeHead(out ? 200 : 202, { "content-type": "application/json",
        ...(msg.method === "initialize" ? { "mcp-session-id": "session-42" } : {}) });
      res.end(out ? JSON.stringify(out) : "");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  try {
    const report = await runContractTests(new HttpTransport(`http://127.0.0.1:${port}/mcp`, 5000),
      { callTool: { name: "add_numbers", arguments: { a: 1, b: 2 } } });
    assert.equal(report.summary.compliant, true, JSON.stringify(report.checks, null, 2));
  } finally { server.close(); }
});

test("http transport skips SSE notifications before the response frame", async () => {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      let msg: any;
      try { msg = JSON.parse(body); } catch { msg = { __raw: body }; }
      const out = goodServer(msg);
      if (!out) { res.writeHead(202); res.end(""); return; }
      res.writeHead(200, { "content-type": "text/event-stream" });
      res.end("event: message\ndata: " + JSON.stringify(
        { jsonrpc: "2.0", method: "notifications/progress", params: { progress: 1 } }) +
        "\n\nevent: message\ndata: " + JSON.stringify(out) + "\n\n");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as any).port;
  try {
    const report = await runContractTests(new HttpTransport(`http://127.0.0.1:${port}/mcp`, 5000),
      { callTool: { name: "add_numbers", arguments: { a: 1, b: 2 } } });
    assert.equal(report.summary.compliant, true, JSON.stringify(report.checks, null, 2));
  } finally { server.close(); }
});
