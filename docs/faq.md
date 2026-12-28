# Frequently asked questions

## What does a contract test prove that a unit test does not?

A unit test checks a server's internal behavior; a contract test checks what a client can rely on across the protocol boundary: tool names, input schemas, result shapes, and error behavior. A server can pass every unit test and still break clients by renaming a field or changing an error format.

## Which changes should fail a contract test?

Removing or renaming a tool, making an optional input required, narrowing an accepted type, removing a result field, and changing error semantics. Adding an optional field or a new tool is usually compatible and should not fail existing contracts.

## How do I handle a server that is intentionally changing its contract?

Update the contract in the same change as the server, and call out the breaking change in the changelog. The test failure is the point: it forces the break to be a reviewed decision rather than an accident discovered by clients.

## What should a failing report contain?

The tool involved, the expected versus actual schema or result shape, and the smallest request that reproduces the mismatch, so the server author does not need the full test run to debug it.
