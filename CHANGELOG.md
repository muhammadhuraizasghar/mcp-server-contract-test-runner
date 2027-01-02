# Changelog

## Unreleased - 2027-01-01 (later)
- An unknown-tool call answered with neither result nor error now fails
  with `tools.call_unknown_no_response` instead of passing as a proper
  rejection.
- `initialize` rejects array `capabilities` and non-object capability
  values (`tools: true`) with `initialize.capabilities` /
  `initialize.capability_value`.
- The schema validator flags duplicate `required` entries and an empty
  property `type: []` array.
- The CLI rejects an unknown `--format` and a non-positive or
  non-numeric `--timeout` as usage errors (exit 64) instead of silently
  rendering text or timing out every request instantly.
- Four new tests (31 total, all passing); demo still detects 10/10
  seeded violations.

## Unreleased - 2027-01-01
- A `notifications/<list>/list_changed` arriving while a list is being
  paginated no longer leaves the runner judging a snapshot that mixes two
  versions of the list. The mixed pages are discarded and the list is read
  once more; if it changes again during the re-read, the snapshot is marked
  inconclusive with a `pagination.list_changed` warning, not an error.
  Transports now surface notification methods through `drainNotifications`
  (stdio and SSE frames that used to be skipped or could be mistaken for a
  raw-probe answer), and `HandlerTransport` handlers may return an array of
  messages to model a notification sent beside a response. A list_changed
  for a different list does not restart the read. Three new tests (27 total,
  all passing); demo still detects 10/10 seeded violations. This closes the
  fixture promised in the dev.to reply to Syed Fahad on 2026-12-31.

## Unreleased - 2026-12-31
- A missing stdio server command now reports a transport failure instead
  of crashing the runner on the unhandled spawn `error` event.
- A timed-out raw probe no longer swallows the next response; its waiter
  is removed on timeout.
- Array `properties` in a tool input schema no longer invents indexed
  properties and bogus warnings; an array property schema is a type error.
- Markdown reports escape pipes and flatten newlines in server-controlled
  text so the table stays intact.
- A sample `tools/call` returning `isError` fails with
  `tools.call_is_error` instead of passing on well-formed error content.
- Five new tests (24 total, all passing); demo still detects 10/10 seeded
  violations.

## Unreleased - 2026-12-30
- `prompts/list` validation no longer throws on non-array `arguments`:
  an object value surfaced as a misleading `transport.failure`, and a
  bare string iterated character by character. It now reports
  `prompt.arguments_not_array`.
- `HttpTransport` captures the `Mcp-Session-Id` assigned at `initialize`
  and echoes it on later requests, so session-requiring streamable-HTTP
  servers pass instead of rejecting every check after initialize.
- SSE replies are matched to the request id: notifications arriving
  before the response frame are skipped instead of being mistaken for
  the response.
- Runnable `examples/library-usage.mjs`, exit-code table in the README,
  and three new tests (19 total, all passing).
- An error returned for a later list page no longer discards the pages
  already read. Tools, resources and prompts collected before the error are
  still validated, and expected tools found on earlier pages are not
  reported missing on top of the real error. Regression test added
  (16 total, all passing).
- Empty-string `nextCursor` is followed as a valid opaque cursor instead of
  ending pagination, and a non-array later page keeps earlier pages' items
  (both landed 2026-12-29, recorded here).

## Unreleased - 2026-12-28
- List checks now follow MCP pagination: tools, resources, and prompts are read across every `nextCursor` page, so later pages are validated and expected tools are found wherever they are advertised.
- New violation codes: `pagination.cursor_loop` (same cursor returned twice), `pagination.cursor_type` (non-string cursor), `pagination.too_many_pages` (still paginating after 100 pages).
- Four pagination tests added (13 total, all passing); demo still detects 10/10 seeded violations.

## 0.1.0 - 2026-12-26
- Nine contract checks over stdio, streamable HTTP, and in-process transports.
- Tool/resource/prompt schema validation with stable violation codes.
- Text, JSON, Markdown, and JUnit reports; CI exit codes.
- Compliant and broken fixture servers; demo detects 10/10 seeded violations.
