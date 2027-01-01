import { validatePrompts, validateResources, validateTools } from "./schema.ts";
import { SUPPORTED_PROTOCOLS, type CheckResult, type ComplianceReport, type RunnerOptions, type Transport, type Violation } from "./types.ts";

const err = (check: string, code: string, message: string): Violation => ({ code, severity: "error", check, message });
const warn = (check: string, code: string, message: string): Violation => ({ code, severity: "warning", check, message });

async function runCheck(name: string, fn: () => Promise<Violation[] | "skip">): Promise<CheckResult> {
  const t0 = performance.now();
  try {
    const r = await fn();
    if (r === "skip") return { name, status: "skip", durationMs: Math.round(performance.now() - t0), violations: [] };
    return { name, status: r.some((x) => x.severity === "error") ? "fail" : "pass",
      durationMs: Math.round(performance.now() - t0), violations: r };
  } catch (e: any) {
    return { name, status: "fail", durationMs: Math.round(performance.now() - t0),
      violations: [err(name, "transport.failure", String(e?.message ?? e))] };
  }
}

const MAX_LIST_PAGES = 100;

/**
 * Read every page of an MCP list method, following `nextCursor` the way an
 * agent host must. A server that paginates its tools used to look compliant
 * while page two was never inspected, and an expected tool living on a later
 * page was reported missing. Cursor loops are a real failure mode too, so a
 * repeated cursor (or an endless chain) is a violation, not a hang. A
 * list_changed notification mid-pagination restarts the read once instead
 * of judging a snapshot that mixes two versions of the list.
 */
async function listAll(
  transport: Transport, check: string, method: string, key: string,
): Promise<{ items: any; violations: Violation[]; error?: { code: number; message: string } }> {
  const changedNotification = `notifications/${key}/list_changed`;
  const collect = async () => {
    const items: any[] = [];
    const violations: Violation[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    let changed = false;
    const drain = () => {
      if (transport.drainNotifications?.().includes(changedNotification)) changed = true;
    };
    for (let page = 0; page < MAX_LIST_PAGES; page++) {
      const r = await transport.request(method, cursor === undefined ? undefined : { cursor });
      drain();
      if (r.error) return { items, violations, error: r.error, changed };
      const pageItems = r.result?.[key];
      if (!Array.isArray(pageItems)) {
        // Keep items from earlier pages: they still get validated (and count
        // toward expected-tool checks) instead of being discarded.
        violations.push(err(check, `${key}.not_array`,
          `${method} result.${key} must be an array, got ${JSON.stringify(pageItems)}`));
        return { items, violations, changed };
      }
      items.push(...pageItems);
      const next = r.result?.nextCursor;
      // Only an absent/null cursor ends pagination. "" is a valid opaque
      // cursor and must be followed (loop detection below still applies).
      if (next === undefined || next === null) return { items, violations, changed };
      if (typeof next !== "string") {
        violations.push(err(check, "pagination.cursor_type",
          `${method} nextCursor must be a string, got ${JSON.stringify(next)}`));
        return { items, violations, changed };
      }
      if (seenCursors.has(next)) {
        violations.push(err(check, "pagination.cursor_loop",
          `${method} returned cursor ${JSON.stringify(next)} twice; pagination would loop forever`));
        return { items, violations, changed };
      }
      seenCursors.add(next);
      cursor = next;
    }
    violations.push(err(check, "pagination.too_many_pages",
      `${method} still returned a nextCursor after ${MAX_LIST_PAGES} pages; refusing to follow further`));
    return { items, violations, changed };
  };

  // Notifications from before this list started say nothing about the
  // snapshot we are about to read, so clear them first.
  transport.drainNotifications?.();
  const first = await collect();
  if (!first.changed) return first;
  // The list changed while we were paging through it, so the pages we hold
  // may mix two versions of the list: a duplicate or a missing item across
  // that boundary is not proof the server is broken. Discard the mixed
  // snapshot and read it once more, the way a host reacting to
  // list_changed would. If it changes again during the second read, judge
  // what we have but mark the snapshot inconclusive with a warning rather
  // than failing the server for changing its own list.
  const second = await collect();
  if (second.changed) {
    second.violations.push(warn(check, "pagination.list_changed",
      `${method} sent ${changedNotification} again while pagination was being re-read; ` +
      `the collected ${key} may mix two versions of the list, so this snapshot is inconclusive`));
  }
  return second;
}

export async function runContractTests(transport: Transport, opts: RunnerOptions = {}): Promise<ComplianceReport> {
  const started = new Date(); const t0 = performance.now();
  const checks: CheckResult[] = [];
  let capabilities: any = {}; let toolNames: string[] = [];

  checks.push(await runCheck("initialize", async () => {
    const r = await transport.request("initialize", {
      protocolVersion: opts.protocolVersion ?? "2025-06-18",
      capabilities: {}, clientInfo: { name: "mcp-server-contract-test-runner", version: "0.1.0" } });
    const out: Violation[] = [];
    if (r.jsonrpc !== "2.0") out.push(err("initialize", "rpc.version", `response jsonrpc must be "2.0", got ${JSON.stringify(r.jsonrpc)}`));
    if (r.error) { out.push(err("initialize", "initialize.error", `initialize returned error ${r.error.code}: ${r.error.message}`)); return out; }
    const res = r.result ?? {};
    if (!SUPPORTED_PROTOCOLS.includes(res.protocolVersion))
      out.push(err("initialize", "initialize.protocol", `unsupported protocolVersion ${JSON.stringify(res.protocolVersion)}; supported: ${SUPPORTED_PROTOCOLS.join(", ")}`));
    if (!res.serverInfo?.name || !res.serverInfo?.version)
      out.push(err("initialize", "initialize.server_info", "result.serverInfo.name and .version are required"));
    // An array satisfies typeof "object" but is not a capabilities map:
    // it used to be stored as-is, so every capability lookup missed and
    // tools/list reported a missing capability instead of the real shape
    // error. Declared capability values must be objects too; tools: true
    // is not a capability declaration a host can read options from.
    if (!res.capabilities || typeof res.capabilities !== "object" || Array.isArray(res.capabilities))
      out.push(err("initialize", "initialize.capabilities", "result.capabilities object is required"));
    else {
      capabilities = res.capabilities;
      for (const [name, value] of Object.entries(capabilities))
        if (!value || typeof value !== "object" || Array.isArray(value))
          out.push(err("initialize", "initialize.capability_value",
            `capabilities.${name} must be an object, got ${JSON.stringify(value)}`));
    }
    await transport.notify("notifications/initialized");
    return out;
  }));

  checks.push(await runCheck("ping", async () => {
    const r = await transport.request("ping");
    if (r.error) return [err("ping", "ping.error", `ping returned error ${r.error.code}: ${r.error.message}`)];
    return [];
  }));

  checks.push(await runCheck("tools/list", async () => {
    if (!capabilities.tools) return [warn("tools/list", "capability.tools_missing", "server did not declare tools capability")];
    const { items, violations, error } = await listAll(transport, "tools/list", "tools/list", "tools");
    // An error on a later page must not erase page one: items already
    // collected still get validated and count toward expected tools.
    const out = [...violations, ...validateTools(items)];
    if (error) out.push(err("tools/list", "tools.error", `tools/list error ${error.code}: ${error.message}`));
    toolNames = (Array.isArray(items) ? items : []).map((t: any) => t?.name).filter(Boolean);
    for (const expected of opts.expectTools ?? [])
      if (!toolNames.includes(expected)) out.push(err("tools/list", "tools.expected_missing", `expected tool "${expected}" not advertised`));
    return out;
  }));

  checks.push(await runCheck("resources/list", async () => {
    if (!capabilities.resources) return "skip";
    const { items, violations, error } = await listAll(transport, "resources/list", "resources/list", "resources");
    const out = [...violations, ...validateResources(items)];
    if (error) out.push(err("resources/list", "resources.error", `resources/list error ${error.code}: ${error.message}`));
    return out;
  }));

  checks.push(await runCheck("prompts/list", async () => {
    if (!capabilities.prompts) return "skip";
    const { items, violations, error } = await listAll(transport, "prompts/list", "prompts/list", "prompts");
    const out = [...violations, ...validatePrompts(items)];
    if (error) out.push(err("prompts/list", "prompts.error", `prompts/list error ${error.code}: ${error.message}`));
    return out;
  }));

  checks.push(await runCheck("tools/call unknown tool", async () => {
    if (!capabilities.tools) return "skip";
    const r = await transport.request("tools/call", { name: "__contract_test_no_such_tool__", arguments: {} });
    // A response carrying neither result nor error is not a rejection:
    // it used to pass this check simply because there was no successful
    // result to flag, so a server answering empty looked compliant.
    if (r.result === undefined && !r.error)
      return [err("tools/call unknown tool", "tools.call_unknown_no_response",
        "calling an unknown tool returned neither a result nor an error")];
    if (r.result && !r.result.isError)
      return [err("tools/call unknown tool", "tools.call_unknown_accepted", "calling an unknown tool must return an error, not a successful result")];
    if (r.error && r.error.code !== -32602 && r.error.code !== -32601)
      return [warn("tools/call unknown tool", "tools.call_unknown_code", `unknown tool error code ${r.error.code}; expected -32602 (invalid params)`)];
    return [];
  }));

  checks.push(await runCheck("tools/call sample", async () => {
    if (!opts.callTool) return "skip";
    const r = await transport.request("tools/call", { name: opts.callTool.name, arguments: opts.callTool.arguments ?? {} });
    if (r.error) return [err("tools/call sample", "tools.call_error", `tools/call ${opts.callTool.name} error ${r.error.code}: ${r.error.message}`)];
    const content = r.result?.content;
    if (!Array.isArray(content) || content.length === 0)
      return [err("tools/call sample", "tools.call_content", "tools/call result.content must be a non-empty array")];
    const out: Violation[] = [];
    // The sample call is the caller's known-good invocation: a result with
    // isError set means the tool failed on valid input, which used to pass
    // as long as the error carried well-formed content.
    if (r.result?.isError)
      out.push(err("tools/call sample", "tools.call_is_error",
        `tools/call ${opts.callTool.name} returned isError on the sample arguments`));
    content.forEach((c: any, i: number) => {
      if (!c?.type) out.push(err("tools/call sample", "tools.call_content_type", `content[${i}] missing type`));
      if (c?.type === "text" && typeof c.text !== "string") out.push(err("tools/call sample", "tools.call_text", `content[${i}] text must be a string`));
    });
    return out;
  }));

  checks.push(await runCheck("unknown method", async () => {
    const r = await transport.request("__contract_test__/no_such_method");
    if (!r.error) return [err("unknown method", "rpc.unknown_method_accepted", "unknown method must return a JSON-RPC error")];
    if (r.error.code !== -32601)
      return [warn("unknown method", "rpc.unknown_method_code", `unknown method error code ${r.error.code}; expected -32601 (method not found)`)];
    return [];
  }));

  checks.push(await runCheck("malformed JSON", async () => {
    const r = await transport.raw("{ this is not json");
    if (!r) return [warn("malformed JSON", "rpc.parse_no_response", "no response to malformed JSON within timeout; a -32700 parse error is expected")];
    if (r.error?.code !== -32700)
      return [err("malformed JSON", "rpc.parse_code", `malformed JSON must return error -32700, got ${JSON.stringify(r.error?.code ?? r.result)}`)];
    return [];
  }));

  const errors = checks.flatMap((c) => c.violations).filter((x) => x.severity === "error").length;
  const warnings = checks.flatMap((c) => c.violations).filter((x) => x.severity === "warning").length;
  return {
    server: transport.label, startedAt: started.toISOString(), durationMs: Math.round(performance.now() - t0),
    summary: { checks: checks.length, passed: checks.filter((c) => c.status === "pass").length,
      failed: checks.filter((c) => c.status === "fail").length, skipped: checks.filter((c) => c.status === "skip").length,
      errors, warnings, compliant: errors === 0 },
    checks,
  };
}
