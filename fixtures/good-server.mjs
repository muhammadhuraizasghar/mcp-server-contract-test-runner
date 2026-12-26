#!/usr/bin/env node
// Minimal compliant stdio MCP server used by the examples and tests.
import { createInterface } from "node:readline";
const send = (o) => process.stdout.write(JSON.stringify(o) + "\n");
createInterface({ input: process.stdin }).on("line", (line) => {
  let msg;
  try { msg = JSON.parse(line); }
  catch { send({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }); return; }
  if (msg.id === undefined) return;
  const ok = (result) => send({ jsonrpc: "2.0", id: msg.id, result });
  const bad = (code, message) => send({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize": return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {} },
      serverInfo: { name: "fixture-stdio", version: "1.0.0" } });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: [{ name: "echo_text", description: "Echo the provided text back to the caller.",
      inputSchema: { type: "object", properties: { text: { type: "string", description: "Text to echo" } }, required: ["text"] } }] });
    case "tools/call":
      if (msg.params?.name !== "echo_text") return bad(-32602, `Unknown tool: ${msg.params?.name}`);
      return ok({ content: [{ type: "text", text: String(msg.params.arguments?.text ?? "") }] });
    default: return bad(-32601, `Method not found: ${msg.method}`);
  }
});
