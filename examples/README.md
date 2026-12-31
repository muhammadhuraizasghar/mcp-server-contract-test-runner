# Examples

Test the bundled stdio fixture server:

```bash
node src/cli.ts stdio --call echo_text --call-args '{"text":"hello"}' -- node fixtures/good-server.mjs
```

Expected: `COMPLIANT`, exit code 0. Resources and prompts checks skip because
the fixture only declares the tools capability.

Use it as a library from your own script or test suite:

```bash
node examples/library-usage.mjs
```

Expected: the text report for the bundled compliant fixture, exit code 0.
The script shows the three pieces a CI gate needs: a transport, the
`expectTools`/`callTool` options, and an exit code driven by
`report.summary.compliant`.
