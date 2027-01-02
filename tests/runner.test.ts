import assert from "node:assert/strict";
import { test } from "node:test";
import { BROKEN_EXPECTED_CODES, brokenServer, goodServer } from "../src/fixtures.ts";
import { toJUnit, toMarkdown, toText } from "../src/report.ts";
import { runContractTests } from "../src/runner.ts";
import { validateInputSchema, validatePrompts, validateTools } from "../src/schema.ts";
import { HandlerTransport, StdioTransport } from "../src/transport.ts";
import { execFile } from "node:child_process";

test("compliant fixture passes every check", async () => {
  const r = await runContractTests(new HandlerTransport(goodServer),
    { callTool: { name: "add_numbers", arguments: { a: 2, b: 3 } }, expectTools: ["add_numbers"] });
  assert.equal(r.summary.compliant, true, toText(r));
  assert.equal(r.summary.errors, 0);
  assert.equal(r.summary.failed, 0);
});

test("broken fixture: every seeded violation is detected", async () => {
  const r = await runContractTests(new HandlerTransport(brokenServer));
  const codes = new Set(r.checks.flatMap((c) => c.violations.map((x) => x.code)));
  for (const code of BROKEN_EXPECTED_CODES) assert.ok(codes.has(code), `missing ${code}\n${toText(r)}`);
  assert.equal(r.summary.compliant, false);
});

test("missing expected tool is an error", async () => {
  const r = await runContractTests(new HandlerTransport(goodServer), { expectTools: ["nope"] });
  assert.ok(r.checks.flatMap((c) => c.violations).some((x) => x.code === "tools.expected_missing"));
});

test("server without resources/prompts capability skips those checks", async () => {
  const minimal = (msg: any) => msg.__raw !== undefined
    ? { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }
    : msg.id === undefined ? undefined
    : msg.method === "initialize"
      ? { jsonrpc: "2.0", id: msg.id, result: { protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "m", version: "1" } } }
      : msg.method === "tools/list" ? { jsonrpc: "2.0", id: msg.id, result: { tools: [] } }
      : msg.method === "tools/call" ? { jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "unknown" } }
      : msg.method === "ping" ? { jsonrpc: "2.0", id: msg.id, result: {} }
      : { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "no" } };
  const r = await runContractTests(new HandlerTransport(minimal));
  assert.equal(r.checks.find((c) => c.name === "resources/list")?.status, "skip");
  assert.equal(r.summary.compliant, true, toText(r));
});

test("stdio transport tests a real spawned server", async () => {
  const t = new StdioTransport(process.execPath, ["fixtures/good-server.mjs"], 5000);
  try {
    const r = await runContractTests(t, { callTool: { name: "echo_text", arguments: { text: "hi" } } });
    assert.equal(r.summary.compliant, true, toText(r));
  } finally { await t.close(); }
});

test("schema validator catches required-not-in-properties and bad types", () => {
  const codes = validateInputSchema({ type: "object", properties: { a: { type: "uuid" } }, required: ["b"] }, "s")
    .map((x) => x.code);
  assert.ok(codes.includes("tool.schema_required_unknown"));
  assert.ok(codes.includes("tool.schema_property_bad_type"));
});

test("tool validator flags duplicates and invalid names", () => {
  const codes = validateTools([
    { name: "a b", description: "long enough description", inputSchema: { type: "object", properties: {} } },
    { name: "a b", description: "long enough description", inputSchema: { type: "object", properties: {} } },
  ]).map((x) => x.code);
  assert.ok(codes.includes("tool.name_invalid"));
  assert.ok(codes.includes("tool.name_duplicate"));
});

test("reports render in markdown, junit and text", async () => {
  const r = await runContractTests(new HandlerTransport(brokenServer));
  assert.match(toMarkdown(r), /Compliant: \*\*no\*\*/);
  assert.match(toJUnit(r), /<testsuite/);
  assert.match(toJUnit(r), /<failure/);
  assert.match(toText(r), /NOT COMPLIANT/);
});

const paginated = (toolsPages: any[]) => (msg: any) => {
  if (msg.__raw !== undefined) return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
  if (msg.id === undefined) return undefined;
  const ok = (result: any) => ({ jsonrpc: "2.0", id: msg.id, result });
  switch (msg.method) {
    case "initialize": return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {} },
      serverInfo: { name: "paginated", version: "1" } });
    case "ping": return ok({});
    case "tools/list": {
      const page = msg.params?.cursor === undefined ? 0
        : msg.params.cursor === "" ? 1 : Number(msg.params.cursor);
      const entry = toolsPages[page];
      return entry?.__error ? { jsonrpc: "2.0", id: msg.id, error: entry.__error } : ok(entry);
    }
    case "tools/call": return { jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "unknown" } };
    default: return { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "no" } };
  }
};
const tool = (name: string) => ({ name, description: `${name} does a useful thing for agents.`,
  inputSchema: { type: "object", properties: {} } });

test("pagination: expected tool on page two is found, not reported missing", async () => {
  const server = paginated([
    { tools: [tool("first_tool")], nextCursor: "1" },
    { tools: [tool("second_tool")] },
  ]);
  const r = await runContractTests(new HandlerTransport(server), { expectTools: ["first_tool", "second_tool"] });
  assert.equal(r.summary.compliant, true, toText(r));
});

test("pagination: duplicate tool name across pages is caught", async () => {
  const server = paginated([
    { tools: [tool("same_tool")], nextCursor: "1" },
    { tools: [tool("same_tool")] },
  ]);
  const r = await runContractTests(new HandlerTransport(server));
  assert.ok(r.checks.flatMap((c) => c.violations).some((x) => x.code === "tool.name_duplicate"), toText(r));
  assert.equal(r.summary.compliant, false);
});

test("pagination: a repeated cursor is a violation, not an infinite loop", async () => {
  const server = paginated([
    { tools: [tool("a_tool")], nextCursor: "1" },
    { tools: [tool("b_tool")], nextCursor: "1" },
  ]);
  const r = await runContractTests(new HandlerTransport(server));
  assert.ok(r.checks.flatMap((c) => c.violations).some((x) => x.code === "pagination.cursor_loop"), toText(r));
});

test("pagination: empty-string nextCursor is followed, not end-of-results", async () => {
  const server = paginated([
    { tools: [tool("first_tool")], nextCursor: "" },
    { tools: [tool("second_tool")] },
  ]);
  const r = await runContractTests(new HandlerTransport(server), { expectTools: ["first_tool", "second_tool"] });
  assert.equal(r.summary.compliant, true, toText(r));
});

test("pagination: non-array later page keeps earlier pages' items", async () => {
  const server = paginated([
    { tools: [tool("first_tool")], nextCursor: "1" },
    { tools: "not-an-array" },
  ]);
  const r = await runContractTests(new HandlerTransport(server), { expectTools: ["first_tool"] });
  const codes = r.checks.flatMap((c) => c.violations.map((x) => x.code));
  assert.ok(codes.includes("tools.not_array"), toText(r));
  assert.ok(!codes.includes("tools.expected_missing"), toText(r));
  assert.equal(r.summary.compliant, false);
});

test("pagination: non-string nextCursor is a violation", async () => {
  const server = paginated([{ tools: [tool("a_tool")], nextCursor: 42 }]);
  const r = await runContractTests(new HandlerTransport(server));
  assert.ok(r.checks.flatMap((c) => c.violations).some((x) => x.code === "pagination.cursor_type"), toText(r));
});

test("pagination: error on a later page keeps earlier pages' items", async () => {
  const server = paginated([
    { tools: [{ name: "bad name", description: "x", inputSchema: { type: "object", properties: {} } }], nextCursor: "1" },
    { __error: { code: -32603, message: "page two exploded" } },
  ]);
  const r = await runContractTests(new HandlerTransport(server), { expectTools: ["bad name"] });
  const codes = r.checks.flatMap((c) => c.violations.map((x) => x.code));
  assert.ok(codes.includes("tools.error"), toText(r));
  assert.ok(codes.includes("tool.name_invalid"), toText(r));
  assert.ok(!codes.includes("tools.expected_missing"), toText(r));
});

test("prompt validator reports non-array arguments instead of throwing", () => {
  const codes = validatePrompts([
    { name: "object_args", arguments: { topic: "x" } },
    { name: "string_args", arguments: "ab" },
    { name: "ok_args", arguments: [{ name: "topic", required: true }] },
    { name: "nameless_arg", arguments: [{ required: true }] },
  ]).map((x) => x.code);
  assert.deepEqual(codes, ["prompt.arguments_not_array", "prompt.arguments_not_array",
    "prompt.argument_name_missing"]);
});

test("stdio transport reports a missing server command instead of crashing", async () => {
  const t = new StdioTransport("/nonexistent-mcp-server-xyz", [], 1000);
  await assert.rejects(t.request("initialize"), /could not start server command/);
  await assert.rejects(t.request("ping"), /could not start server command/);
  await t.close();
});

test("a timed-out raw probe does not swallow the next response", async () => {
  const script = `
    let malformed = 0; let buf = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (d) => { buf += d; let i;
      while ((i = buf.indexOf("\\n")) >= 0) { const line = buf.slice(0, i); buf = buf.slice(i + 1);
        try { JSON.parse(line); } catch {
          const delay = malformed++ === 0 ? 900 : 0;
          setTimeout(() => process.stdout.write(JSON.stringify(
            { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }) + "\\n"), delay);
        } } });`;
  const t = new StdioTransport(process.execPath, ["-e", script], 400);
  assert.equal(await t.raw("{ not json"), null);
  const second = await t.raw("{ also not json");
  assert.equal(second?.error?.code, -32700);
  await t.close();
});

test("schema validator does not invent properties from an array", () => {
  const codes = validateInputSchema(
    { type: "object", properties: [{ type: "string" }], required: ["0"] }, "s").map((x) => x.code);
  assert.deepEqual(codes, ["tool.schema_properties", "tool.schema_required_unknown"]);
  const sub = validateInputSchema(
    { type: "object", properties: { a: ["string"] } }, "s").map((x) => x.code);
  assert.deepEqual(sub, ["tool.schema_property_type"]);
});

test("markdown report escapes pipes and newlines in server text", () => {
  const md = toMarkdown({
    server: "srv|evil\nname", startedAt: "2026-12-31T00:00:00Z", durationMs: 1,
    summary: { checks: 1, passed: 0, failed: 1, skipped: 0, errors: 1, warnings: 0, compliant: false },
    checks: [{ name: "tools/list", status: "fail", durationMs: 1,
      violations: [{ code: "tool.name_invalid", severity: "error", check: "tools/list",
        message: 'tool name "a|b" is bad\nsecond line' }] }],
  });
  assert.ok(md.includes("# MCP contract report: srv\\|evil name"), md);
  assert.ok(md.includes('`tool.name_invalid` tool name "a\\|b" is bad second line'), md);
  assert.equal(md.trim().split("\n").length, 7, md);
});

test("sample call returning isError fails the sample check", async () => {
  const server = (msg: any) => {
    const out = goodServer(msg);
    if (msg.method === "tools/call" && msg.params?.name === "add_numbers")
      return { jsonrpc: "2.0", id: msg.id,
        result: { content: [{ type: "text", text: "boom" }], isError: true } };
    return out;
  };
  const r = await runContractTests(new HandlerTransport(server),
    { callTool: { name: "add_numbers", arguments: { a: 1, b: 2 } } });
  assert.ok(r.checks.flatMap((c) => c.violations)
    .some((x) => x.code === "tools.call_is_error"), toText(r));
  assert.equal(r.summary.compliant, false);
});

const listChangedServer = (notifyOnPasses: number[], counter = { listCalls: 0 }) => {
  let pass = 0;
  return (msg: any) => {
    if (msg.__raw !== undefined) return { jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } };
    if (msg.id === undefined) return undefined;
    const ok = (result: any) => ({ jsonrpc: "2.0", id: msg.id, result });
    switch (msg.method) {
      case "initialize": return ok({ protocolVersion: "2025-06-18", capabilities: { tools: { listChanged: true } },
        serverInfo: { name: "changing", version: "1" } });
      case "ping": return ok({});
      case "tools/list": {
        counter.listCalls++;
        if (msg.params?.cursor === undefined) {
          const first = pass === 0 ? "old_tool" : "fresh_tool";
          const response = ok({ tools: [tool(first)], nextCursor: "1" });
          return notifyOnPasses.includes(pass)
            ? [{ jsonrpc: "2.0", method: "notifications/tools/list_changed" }, response]
            : response;
        }
        pass++;
        return ok({ tools: [tool(pass === 1 ? "stale_tool" : "second_tool")] });
      }
      case "tools/call": return { jsonrpc: "2.0", id: msg.id, error: { code: -32602, message: "unknown" } };
      default: return { jsonrpc: "2.0", id: msg.id, error: { code: -32601, message: "no" } };
    }
  };
};

test("pagination: list_changed mid-pagination restarts and judges the fresh snapshot", async () => {
  const counter = { listCalls: 0 };
  const r = await runContractTests(new HandlerTransport(listChangedServer([0], counter)),
    { expectTools: ["fresh_tool", "second_tool"] });
  assert.equal(counter.listCalls, 4, toText(r));
  assert.equal(r.summary.compliant, true, toText(r));
  assert.ok(!r.checks.flatMap((c) => c.violations).some((x) => x.code === "pagination.list_changed"), toText(r));
});

test("pagination: list_changed on the re-read too is a warning, not a violation", async () => {
  const r = await runContractTests(new HandlerTransport(listChangedServer([0, 1])),
    { expectTools: ["fresh_tool", "second_tool"] });
  const hit = r.checks.flatMap((c) => c.violations).find((x) => x.code === "pagination.list_changed");
  assert.equal(hit?.severity, "warning", toText(r));
  assert.equal(r.summary.errors, 0, toText(r));
  assert.equal(r.summary.compliant, true, toText(r));
});

test("pagination: a list_changed for another list does not restart tools/list", async () => {
  const counter = { listCalls: 0 };
  const base = listChangedServer([], counter);
  const server = (msg: any) => {
    const r = base(msg);
    return msg.method === "tools/list" && msg.params?.cursor === undefined
      ? [{ jsonrpc: "2.0", method: "notifications/resources/list_changed" }, r]
      : r;
  };
  const r = await runContractTests(new HandlerTransport(server), { expectTools: ["old_tool", "stale_tool"] });
  assert.equal(counter.listCalls, 2, toText(r));
  assert.equal(r.summary.compliant, true, toText(r));
});

test("unknown tool call answered with neither result nor error fails", async () => {
  const base = paginated([{ tools: [tool("only_tool")] }]);
  const server = (msg: any) => msg.method === "tools/call"
    ? { jsonrpc: "2.0", id: msg.id } : base(msg);
  const r = await runContractTests(new HandlerTransport(server));
  assert.ok(r.checks.flatMap((c) => c.violations)
    .some((x) => x.code === "tools.call_unknown_no_response"), toText(r));
  assert.equal(r.summary.compliant, false);
});

test("initialize: array capabilities and non-object capability values fail", async () => {
  const withCaps = (capabilities: any) => (msg: any) => {
    const r = paginated([{ tools: [tool("only_tool")] }])(msg);
    if (msg.method === "initialize") r.result.capabilities = capabilities;
    return r;
  };
  const asArray = await runContractTests(new HandlerTransport(withCaps(["tools"])));
  assert.ok(asArray.checks.flatMap((c) => c.violations)
    .some((x) => x.code === "initialize.capabilities"), toText(asArray));
  const asBool = await runContractTests(new HandlerTransport(withCaps({ tools: true })));
  assert.ok(asBool.checks.flatMap((c) => c.violations)
    .some((x) => x.code === "initialize.capability_value"), toText(asBool));
});

test("schema validator flags duplicate required and empty type array", () => {
  const codes = validateInputSchema(
    { type: "object", required: ["a", "a"],
      properties: { a: { type: [], description: "the a value" } } }, "s").map((x) => x.code);
  assert.ok(codes.includes("tool.schema_required_duplicate"), codes.join(","));
  assert.ok(codes.includes("tool.schema_property_bad_type"), codes.join(","));
});

test("cli rejects an unknown --format and a non-numeric --timeout as usage errors", async () => {
  const run = (args: string[]) => new Promise<number>((resolve) =>
    execFile(process.execPath, ["src/cli.ts", ...args], (e: any) => resolve(e?.code ?? 0)));
  assert.equal(await run(["demo", "--format", "bogus"]), 64);
  assert.equal(await run(["demo", "--timeout", "abc"]), 64);
  assert.equal(await run(["demo", "--timeout", "-5"]), 64);
});
