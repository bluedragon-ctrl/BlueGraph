#!/usr/bin/env node
/**
 * Starts the BlueGraph MCP server on stdio, for Claude Code (`.mcp.json`) and
 * Claude Desktop (`npm run mcp-config`), and the live view next to it
 * (BLUEGRAPH_PORT sets its port, BLUEGRAPH_LIVE=off turns it off). stdout
 * carries the protocol, so anything else goes to stderr.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { startLiveServer, DEFAULT_PORT, type LiveServer } from "./live.js";
import { createServer } from "./server.js";
import { GraphSession } from "./session.js";

const session = new GraphSession();
let live: LiveServer | undefined;
if (process.env.BLUEGRAPH_LIVE !== "off") {
  try {
    const port = process.env.BLUEGRAPH_PORT ? Number(process.env.BLUEGRAPH_PORT) : DEFAULT_PORT;
    live = await startLiveServer(session, { port });
    console.error(`BlueGraph live view: ${live.url}`);
  } catch (error) {
    console.error(`BlueGraph live view not started: ${error instanceof Error ? error.message : String(error)}`);
  }
}

const server = createServer(session, live ? () => live!.url : undefined);
await server.connect(new StdioServerTransport());
console.error("BlueGraph MCP server running on stdio.");
