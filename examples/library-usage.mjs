// Library use without the CLI: run the contract checks against the bundled
// compliant fixture in-process, print the text report, and exit non-zero if
// the server is not compliant. Swap HandlerTransport for StdioTransport or
// HttpTransport to gate a real server in your own test suite or CI script.
//
//   node examples/library-usage.mjs
import { goodServer, HandlerTransport, runContractTests, toText } from "../src/index.ts";

const report = await runContractTests(
  new HandlerTransport(goodServer, "fixture-good"),
  { expectTools: ["add_numbers"], callTool: { name: "add_numbers", arguments: { a: 2, b: 3 } } },
);
process.stdout.write(toText(report));
process.exit(report.summary.compliant ? 0 : 1);
