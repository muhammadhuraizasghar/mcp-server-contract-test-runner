# mcp-server-contract-test-runner

Test Model Context Protocol servers for protocol, schema, and error-handling
compliance before agents depend on them.

An MCP server can look fine in a demo and still break every agent that connects
to it: an unsupported protocol version, a tool whose `inputSchema` says
`type: "string"`, a `required` property that is never declared, duplicate tool
names, or a server that happily "succeeds" when called with a tool that does
not exist. This runner connects to a server the way an agent host would, runs
nine contract checks, and reports every violation with a stable code you can
assert on in CI.

## Demo

```bash
npm run demo
```

```text
MCP contract report: fixture-good
COMPLIANT  9/9 passed, 0 errors, 0 warnings (2 ms)

MCP contract report: fixture-broken
NOT COMPLIANT  1/9 passed, 11 errors, 1 warnings (1 ms)
  [FAIL] initialize
         error initialize.protocol: unsupported protocolVersion "1999-01-01"
  [FAIL] tools/list
         error tool.schema_type: inputSchema.type must be "object", got "string"
         error tool.schema_required_unknown: required property "ghost" is not declared
         error tool.name_duplicate: duplicate tool name "do thing!"
  ...
Seeded-violation detection: 10/10
```

The broken fixture seeds ten violation classes taken from real hand-rolled MCP
servers; the runner detects all ten, and the compliant fixture passes all
nine checks with zero errors and zero warnings.

## Test your own server

```bash
# stdio server
node src/cli.ts stdio -- node path/to/your-server.js

# streamable-HTTP server
node src/cli.ts http https://example.com/mcp

# assert expected tools and exercise one real call
node src/cli.ts stdio --expect-tools search,fetch --call search --call-args '{"q":"mcp"}' -- ./server

# CI-friendly output
node src/cli.ts stdio --format junit --out report.xml -- ./server
node src/cli.ts stdio --format json -- ./server
node src/cli.ts stdio --format markdown --out report.md -- ./server
```

Exit code is `0` when the server is compliant (no errors; warnings allowed),
`1` when it is not, `2` on runner failure, `64` on bad usage.

Requires Node.js 22.6 or newer. There are no runtime dependencies; the
TypeScript sources run directly through Node's type stripping.

## Checks

| Check | What it verifies |
| --- | --- |
| `initialize` | JSON-RPC 2.0 envelope, supported `protocolVersion` (2024-11-05 to 2025-11-25), `serverInfo.name`/`version`, `capabilities` object with object values |
| `ping` | Server answers `ping` without an error |
| `tools/list` | Every page followed via `nextCursor` (repeated or non-string cursors flagged, 100-page cap; a `notifications/tools/list_changed` mid-pagination restarts the read once, and a second change marks the snapshot inconclusive with a `pagination.list_changed` warning instead of failing the server), tool names valid and unique across pages, descriptions usable, `inputSchema` is an object schema, `required` entries declared in `properties`, property types valid JSON Schema, expected tools present on any page |
| `resources/list` | All pages followed, resource URIs valid and unique across pages, names present (skipped without the capability) |
| `prompts/list` | All pages followed, prompt names unique across pages, arguments named (skipped without the capability) |
| `tools/call unknown tool` | Calling a nonexistent tool returns an error, ideally `-32602`; an empty response with neither result nor error fails |
| `tools/call sample` | Optional real call: non-empty `content` array, typed content items |
| `unknown method` | Unknown methods return `-32601`, not a successful result |
| `malformed JSON` | Unparseable input returns `-32700` parse error |

Warnings flag things that will not break a client outright but reliably hurt
agent behaviour: missing tool or property descriptions, nonstandard error
codes, and no response at all to malformed input.

## Library use

```ts
import { runContractTests, StdioTransport } from "./src/index.ts";

const transport = new StdioTransport("node", ["path/to/server.js"], 5000);
const report = await runContractTests(transport, { expectTools: ["search"] });
await transport.close();
if (!report.summary.compliant) process.exit(1);
```

Transports: `StdioTransport` (spawned newline-delimited JSON-RPC),
`HttpTransport` (one JSON-RPC POST per message, plain JSON or SSE replies;
the `Mcp-Session-Id` a streamable-HTTP server assigns at `initialize` is
captured and echoed on later requests, and SSE notifications arriving
before the response frame are skipped), and `HandlerTransport` for
in-process fixture servers in your own tests. A runnable version of the
snippet above is in `examples/library-usage.mjs`.

## Exit codes

| Code | Meaning |
| --- | --- |
| 0 | Server is compliant (warnings allowed), or the demo detected every seeded violation |
| 1 | Contract errors found; the report lists each violation code |
| 2 | The runner itself failed, for example the server command could not start |
| 64 | Usage error: unknown mode or missing arguments |

That split is deliberate for CI: 1 means "fix the server", 2 and 64 mean
"fix the invocation", and a gate script can tell them apart without
parsing the report.

## Design notes

- The runner is a client, not a schema linter: every check goes over the wire,
  so transport bugs, wrong error codes, and silent acceptance of bad input are
  caught the way an agent host would hit them.
- Violation codes are stable strings (`tool.schema_required_unknown`,
  `rpc.parse_code`, ...) so CI can allowlist known issues without parsing
  prose.
- Capability-gated checks skip instead of failing, so a tools-only server is
  judged on what it claims to support. Claiming a capability and then
  erroring on its list method is an error.
- Honest limits: this validates the contract surface, not tool semantics. It
  cannot tell whether `search` returns good results, only that an agent can
  discover, call, and error-handle it correctly. Auth flows, sampling,
  elicitation are out of scope for v0.1; server notifications are read only
  to detect a list changing mid-pagination.

## Development

```bash
npm test        # 31 tests: fixtures, schema validators, stdio + HTTP transports, reports
npm run demo    # good vs broken fixture, seeded-violation detection count
```

## License

PolyForm Noncommercial License 1.0.0 (see `LICENSE`). Free for local,
personal, research, educational, and other noncommercial use. Commercial use
requires prior written permission from Muhammad Huraiz Asghar.
