# Changelog

## Unreleased - 2026-12-30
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
