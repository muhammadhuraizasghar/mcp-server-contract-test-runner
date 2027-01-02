#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { BROKEN_EXPECTED_CODES, brokenServer, goodServer } from "./fixtures.ts";
import { toJUnit, toMarkdown, toText } from "./report.ts";
import { runContractTests } from "./runner.ts";
import { HandlerTransport, HttpTransport, StdioTransport } from "./transport.ts";
import type { ComplianceReport, Transport } from "./types.ts";

function usage(): never {
  console.error(`Usage:
  mcp-contract-test demo                      Run against built-in good + broken fixtures
  mcp-contract-test stdio -- <cmd> [args...]  Test a stdio MCP server
  mcp-contract-test http <url>                Test a streamable-HTTP MCP server
Options: --format text|json|markdown|junit  --out <file>  --timeout <ms>
         --call <tool> --call-args '<json>'  --expect-tools a,b,c`);
  process.exit(64);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  const mode = argv[0]; if (!mode) usage();
  const opt = (name: string) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : undefined; };
  // A mistyped --format used to fall through to the text renderer and a
  // non-numeric --timeout became NaN, which setTimeout treats as 0, so
  // every request timed out instantly and a healthy server looked broken.
  // Reject both as usage errors instead of running a misleading test.
  const format = opt("--format") ?? "text";
  if (!["text", "json", "markdown", "junit"].includes(format)) usage();
  const timeoutMs = Number(opt("--timeout") ?? 5000);
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) usage();
  const render = (r: ComplianceReport) =>
    format === "json" ? JSON.stringify(r, null, 2) + "\n" :
    format === "markdown" ? toMarkdown(r) : format === "junit" ? toJUnit(r) : toText(r);
  const emit = (text: string) => { const out = opt("--out"); if (out) writeFileSync(out, text); else process.stdout.write(text); };
  const runnerOpts = {
    timeoutMs,
    expectTools: opt("--expect-tools")?.split(",").filter(Boolean),
    callTool: opt("--call") ? { name: opt("--call")!, arguments: JSON.parse(opt("--call-args") ?? "{}") } : undefined,
  };

  if (mode === "demo") {
    const good = await runContractTests(new HandlerTransport(goodServer, "fixture-good"), { ...runnerOpts, callTool: { name: "add_numbers", arguments: { a: 2, b: 3 } } });
    const broken = await runContractTests(new HandlerTransport(brokenServer, "fixture-broken"), runnerOpts);
    const found = new Set(broken.checks.flatMap((c) => c.violations.map((x) => x.code)));
    const detected = BROKEN_EXPECTED_CODES.filter((c) => found.has(c));
    emit(render(good) + "\n" + render(broken) +
      `\nSeeded-violation detection: ${detected.length}/${BROKEN_EXPECTED_CODES.length}` +
      (detected.length < BROKEN_EXPECTED_CODES.length ? ` (missed: ${BROKEN_EXPECTED_CODES.filter((c) => !found.has(c)).join(", ")})` : "") + "\n");
    process.exit(good.summary.compliant && detected.length === BROKEN_EXPECTED_CODES.length ? 0 : 1);
  }

  let transport: Transport;
  if (mode === "stdio") {
    const sep = argv.indexOf("--"); if (sep < 0 || !argv[sep + 1]) usage();
    transport = new StdioTransport(argv[sep + 1], argv.slice(sep + 2), timeoutMs);
  } else if (mode === "http") {
    if (!argv[1]) usage();
    transport = new HttpTransport(argv[1], timeoutMs);
  } else usage();

  try {
    const report = await runContractTests(transport, runnerOpts);
    emit(render(report));
    process.exit(report.summary.compliant ? 0 : 1);
  } finally { await transport.close(); }
}
main().catch((e) => { console.error(String(e?.message ?? e)); process.exit(2); });
