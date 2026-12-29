# Troubleshooting

## Reading the exit code first

The CLI exits `0` when the server is compliant, `1` when the report contains
violations, `2` when the runner itself failed (for example the server command
could not start), and `64` for a usage error such as a missing `--` separator
in stdio mode. In CI, treat `1` as a contract failure to fix in the server and
`2`/`64` as a problem in how the test was invoked.

## A tool I know exists is reported missing

`tools.expected_missing` compares `--expect-tools` against every page of
`tools/list`, following `nextCursor` until the server stops returning one. If
the tool is still reported missing, check in order:

1. The name matches exactly, including case and underscores. The runner does
   not normalize names.
2. The server is not failing pagination earlier in the same report. A
   `pagination.cursor_loop`, `pagination.cursor_type`, or `tools.not_array`
   violation means later pages were never read, so tools living there cannot
   be found until the server fixes its paging.
3. The server actually advertises the tool under the capabilities it declared
   in `initialize`. A tool registered only after some other call will not
   appear in a cold `tools/list`.

Note that an empty-string `nextCursor` is a valid opaque cursor and is
followed; only an absent or `null` cursor ends the list. A server that means
"no more pages" must omit `nextCursor` instead of returning `""` forever,
which the runner reports as a cursor loop.

## Pagination violations

- `pagination.cursor_loop`: the server returned the same cursor twice.
  Cursors must make progress; echoing the request cursor back, or always
  returning a constant, loops any conforming host.
- `pagination.cursor_type`: `nextCursor` was not a string. Numbers and
  objects are not valid cursors even if the server can parse them itself.
- `pagination.too_many_pages`: the list still had a `nextCursor` after 100
  pages. Either the catalogue is genuinely huge (split the server) or the
  cursor never advances to the end.
- `tools.not_array` (and the `resources`/`prompts` equivalents): a page
  returned a non-array list. Items from earlier valid pages are still
  validated, so other violations in the same report remain meaningful.

## The stdio server never responds

In stdio mode everything after `--` is the server command:

```bash
node src/cli.ts stdio --expect-tools echo_text -- node fixtures/good-server.mjs
```

Common causes: the server prints logs or a banner to stdout, which corrupts
the JSON-RPC stream (logs belong on stderr); the server waits for input on a
TTY; or startup is slower than the default 5000 ms timeout, which
`--timeout <ms>` raises. Run the server command by hand and confirm it stays
quiet on stdout until it receives a request.

## HTTP mode fails but the server works in a browser

The `http` mode speaks streamable HTTP JSON-RPC, not a web page. Point it at
the MCP endpoint itself (often ending in `/mcp`), not the site root, and make
sure the endpoint accepts POSTed JSON-RPC without a browser session or
interactive login. A `transport.failure` violation with an HTTP status usually
means the URL, an auth header the runner cannot supply, or a proxy in between.

## `--call` arguments are rejected

`--call-args` is parsed as JSON, so quote it for your shell and use double
quotes inside:

```bash
node src/cli.ts stdio --call echo_text --call-args '{"text":"hello"}' -- node fixtures/good-server.mjs
```

If the call itself returns a tool error, that is reported as a violation only
when the contract expects success; use a harmless read-only tool for contract
checks, never one with side effects you would not want in CI.

## Getting a report you can attach to an issue

Use `--format json --out report.json` for machine-readable output, or
`--format junit` for CI test reporting. Before sharing, remove real tokens,
file paths, and prompt content from the report; see `SECURITY.md`.
