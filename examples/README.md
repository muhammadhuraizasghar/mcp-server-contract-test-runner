# Examples

Test the bundled stdio fixture server:

```bash
node src/cli.ts stdio --call echo_text --call-args '{"text":"hello"}' -- node fixtures/good-server.mjs
```

Expected: `COMPLIANT`, exit code 0. Resources and prompts checks skip because
the fixture only declares the tools capability.
