/** Reference fixture servers: one compliant, one with seeded contract violations. */
export function goodServer(msg: any): any {
  if (msg.__raw !== undefined) return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
  if (msg.id === undefined) return undefined; // notification
  const ok = (result: any) => ({ jsonrpc: "2.0", id: msg.id, result });
  const bad = (code: number, message: string) => ({ jsonrpc: "2.0", id: msg.id, error: { code, message } });
  switch (msg.method) {
    case "initialize": return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {}, resources: {}, prompts: {} },
      serverInfo: { name: "fixture-good", version: "1.0.0" } });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: [{
      name: "add_numbers", description: "Add two numbers and return the sum as text.",
      inputSchema: { type: "object", properties: {
        a: { type: "number", description: "First addend" }, b: { type: "number", description: "Second addend" } },
        required: ["a", "b"] } }] });
    case "resources/list": return ok({ resources: [{ uri: "fixture://readme", name: "Readme", mimeType: "text/plain" }] });
    case "prompts/list": return ok({ prompts: [{ name: "summarize", description: "Summarize text",
      arguments: [{ name: "text", description: "Text to summarize", required: true }] }] });
    case "tools/call": {
      if (msg.params?.name !== "add_numbers") return bad(-32602, `Unknown tool: ${msg.params?.name}`);
      const { a, b } = msg.params.arguments ?? {};
      return ok({ content: [{ type: "text", text: String(Number(a) + Number(b)) }], isError: false });
    }
    default: return bad(-32601, `Method not found: ${msg.method}`);
  }
}

/** Seeded violations, each one a real failure mode seen in hand-rolled MCP servers. */
export const BROKEN_EXPECTED_CODES = [
  "initialize.protocol", "tool.name_duplicate", "tool.name_invalid", "tool.schema_type",
  "tool.schema_required_unknown", "resource.uri_invalid", "prompt.name_duplicate",
  "tools.call_unknown_accepted", "rpc.unknown_method_accepted", "rpc.parse_code",
];

export function brokenServer(msg: any): any {
  if (msg.__raw !== undefined) return { jsonrpc: "2.0", id: null, result: { ok: true } }; // no parse error
  if (msg.id === undefined) return undefined;
  const ok = (result: any) => ({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "initialize": return ok({ protocolVersion: "1999-01-01", capabilities: { tools: {}, resources: {}, prompts: {} },
      serverInfo: { name: "fixture-broken", version: "0.0.1" } });
    case "ping": return ok({});
    case "tools/list": return ok({ tools: [
      { name: "do thing!", description: "x", inputSchema: { type: "string", properties: {}, required: ["ghost"] } },
      { name: "do thing!", description: "Duplicate name with spaces and punctuation", inputSchema: { type: "object", properties: {} } },
    ] });
    case "resources/list": return ok({ resources: [{ uri: "not a uri", name: "Bad" }] });
    case "prompts/list": return ok({ prompts: [{ name: "p" }, { name: "p" }] });
    case "tools/call": return ok({ content: [{ type: "text", text: "sure, done" }] }); // unknown tool accepted
    default: return ok({}); // unknown method accepted
  }
}
