# Changelog

## Unreleased - 2026-12-28
- List checks now follow MCP pagination: tools, resources, and prompts are read across every `nextCursor` page, so later pages are validated and expected tools are found wherever they are advertised.
- New violation codes: `pagination.cursor_loop` (same cursor returned twice), `pagination.cursor_type` (non-string cursor), `pagination.too_many_pages` (still paginating after 100 pages).
- Four pagination tests added (13 total, all passing); demo still detects 10/10 seeded violations.

## 0.1.0 - 2026-12-26
- Nine contract checks over stdio, streamable HTTP, and in-process transports.
- Tool/resource/prompt schema validation with stable violation codes.
- Text, JSON, Markdown, and JUnit reports; CI exit codes.
- Compliant and broken fixture servers; demo detects 10/10 seeded violations.
