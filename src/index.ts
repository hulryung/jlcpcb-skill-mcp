#!/usr/bin/env node
/**
 * Entry point. With no arguments (or `serve`) this is the jlcpcb-parts MCP
 * server on stdio — stdout carries the protocol, diagnostics go to stderr.
 * With a command it is a CLI: `setup`, `doctor`, or a single tool call.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer, dataSourceLabel } from "./server.js";

async function serve(): Promise<void> {
  const server = buildServer();
  await server.connect(new StdioServerTransport());
  console.error(`jlcpcb-parts MCP server running on stdio — parts data: ${dataSourceLabel()}`);
}

async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv[0] === "serve") {
    await serve();
    return;
  }
  const { runCli } = await import("./cli/main.js");
  process.exitCode = await runCli(argv);
}

main().catch((e) => {
  console.error("jlcpcb-parts fatal:", e);
  process.exit(1);
});
