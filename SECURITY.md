# Security Policy

This tool runs Model Context Protocol servers and checks them against the
protocol contract. Because testing means executing a server process and
sending it crafted requests, treat every server under test as untrusted
code.

## Safe testing

- Run unknown or third-party MCP servers in a disposable environment, not on
  a machine holding production credentials or personal files.
- Give the server under test only the environment variables it needs for the
  test. A contract check never needs your real API keys.
- Review fixture files before sharing them: recorded requests and responses
  can contain tokens, file paths, or prompt content.

## Reporting a vulnerability

Report flaws in this runner privately through GitHub Security Advisories
for this repository (Security tab, then "Report a vulnerability") instead
of opening a public issue. Relevant examples: a malicious server escaping
the test process, crafted responses causing the runner to write outside its
output directory, or secrets from the environment leaking into reports.

Include the smallest server fixture or response payload that reproduces the
problem, with real credentials removed, plus the runner version and the
command you ran.

## Supported versions

Only the latest release on the `main` branch receives security fixes. Fixes
land with a regression test using a synthetic malicious fixture.
