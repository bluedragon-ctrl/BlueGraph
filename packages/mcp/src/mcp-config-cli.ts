#!/usr/bin/env node
/**
 * `npm run mcp-config`: prints the Claude Desktop configuration for the
 * BlueGraph server. With `--write` it adds the server to Claude Desktop's
 * config file (keeping everything else, with a backup of the old file).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { claudeDesktopConfigPath, mergeServerConfig, serverEntry } from "./mcp-config.js";
import { SERVER_NAME } from "./server.js";

const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.js");
const entry = serverEntry(process.execPath, cli);
const configPath = claudeDesktopConfigPath(process.platform, process.env, homedir());

if (!process.argv.includes("--write")) {
  console.log(JSON.stringify({ mcpServers: { [SERVER_NAME]: entry } }, null, 2));
  console.log(
    configPath
      ? `\nAdd this to ${configPath}, or run \`npm run mcp-config -- --write\` to do it for you. Then restart Claude Desktop.`
      : "\nAdd this to Claude Desktop's claude_desktop_config.json, then restart Claude Desktop.",
  );
} else if (!configPath) {
  console.error("Claude Desktop's config file location is not known on this platform; add the entry by hand (run without --write to print it).");
  process.exitCode = 1;
} else {
  let current: unknown = {};
  const existed = existsSync(configPath);
  if (existed) {
    try {
      current = JSON.parse(readFileSync(configPath, "utf8"));
    } catch {
      console.error(`${configPath} is not valid JSON; fix it or add the entry by hand.`);
      process.exit(1);
    }
    copyFileSync(configPath, `${configPath}.bak`);
  }
  mkdirSync(dirname(configPath), { recursive: true });
  writeFileSync(configPath, `${JSON.stringify(mergeServerConfig(current, SERVER_NAME, entry), null, 2)}\n`);
  console.log(`Added the "${SERVER_NAME}" server to ${configPath}${existed ? " (old file saved as .bak)" : ""}. Restart Claude Desktop.`);
}
