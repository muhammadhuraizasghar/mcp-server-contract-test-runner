import type { ComplianceReport } from "./types.ts";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
// Server-controlled text (tool names, error messages) can contain pipes and
// newlines; unescaped they break the Markdown table into extra columns and
// rows, so the report a human reads no longer matches the checks that ran.
const mdCell = (s: string) => s.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");

export function toMarkdown(r: ComplianceReport): string {
  const lines = [
    `# MCP contract report: ${mdCell(r.server)}`, "",
    `Compliant: **${r.summary.compliant ? "yes" : "no"}** · ${r.summary.passed}/${r.summary.checks} checks passed · ` +
    `${r.summary.errors} errors · ${r.summary.warnings} warnings · ${r.durationMs} ms`, "",
    "| Check | Status | Violations |", "| --- | --- | --- |",
  ];
  for (const c of r.checks)
    lines.push(`| ${mdCell(c.name)} | ${c.status} | ${c.violations.map((x) => `\`${x.code}\` ${mdCell(x.message)}`).join("<br>") || "—"} |`);
  return lines.join("\n") + "\n";
}

export function toJUnit(r: ComplianceReport): string {
  const cases = r.checks.map((c) => {
    if (c.status === "skip") return `  <testcase classname="mcp-contract" name="${esc(c.name)}"><skipped/></testcase>`;
    if (c.status === "pass") return `  <testcase classname="mcp-contract" name="${esc(c.name)}" time="${(c.durationMs / 1000).toFixed(3)}"/>`;
    const msg = c.violations.filter((x) => x.severity === "error").map((x) => `${x.code}: ${x.message}`).join("; ");
    return `  <testcase classname="mcp-contract" name="${esc(c.name)}" time="${(c.durationMs / 1000).toFixed(3)}"><failure message="${esc(msg)}"/></testcase>`;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="mcp-server-contract" tests="${r.summary.checks}" failures="${r.summary.failed}" skipped="${r.summary.skipped}">\n${cases.join("\n")}\n</testsuite>\n`;
}

export function toText(r: ComplianceReport): string {
  const lines = [`MCP contract report: ${r.server}`,
    `${r.summary.compliant ? "COMPLIANT" : "NOT COMPLIANT"}  ${r.summary.passed}/${r.summary.checks} passed, ${r.summary.errors} errors, ${r.summary.warnings} warnings (${r.durationMs} ms)`];
  for (const c of r.checks) {
    lines.push(`  [${c.status.toUpperCase().padEnd(4)}] ${c.name} (${c.durationMs} ms)`);
    for (const x of c.violations) lines.push(`         ${x.severity} ${x.code}: ${x.message}${x.path ? ` (${x.path})` : ""}`);
  }
  return lines.join("\n") + "\n";
}
