#!/usr/bin/env node
/**
 * Starts the BlueGraph MCP server on stdio, for Claude Code (`.mcp.json`) and
 * Claude Desktop (`npm run mcp-config`). stdout carries the protocol, so
 * anything else goes to stderr.
 */
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { createServer } from "./server.js";

const server = createServer();
await server.connect(new StdioServerTransport());
console.error("BlueGraph MCP server running on stdio.");
