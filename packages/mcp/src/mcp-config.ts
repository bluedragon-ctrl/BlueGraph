/**
 * The Claude Desktop configuration for the BlueGraph server: where Claude
 * Desktop keeps its config file, and the entry that starts the server.
 */
import { posix, win32 } from "node:path";

/** How Claude Desktop starts the server. */
export interface ServerEntry {
  command: string;
  args: string[];
}

/** The server entry: `node <cli.js>`, with absolute paths (Claude Desktop does not start in this folder or see the shell's PATH). */
export function serverEntry(nodePath: string, cliPath: string): ServerEntry {
  return { command: nodePath, args: [cliPath] };
}

/** Claude Desktop's config file on this platform, in that platform's path style (not the host's), or null where Claude Desktop does not run. */
export function claudeDesktopConfigPath(platform: NodeJS.Platform, env: Record<string, string | undefined>, home: string): string | null {
  if (platform === "darwin") return posix.join(home, "Library", "Application Support", "Claude", "claude_desktop_config.json");
  if (platform === "win32") return win32.join(env.APPDATA || win32.join(home, "AppData", "Roaming"), "Claude", "claude_desktop_config.json");
  if (platform === "linux") return posix.join(env.XDG_CONFIG_HOME || posix.join(home, ".config"), "Claude", "claude_desktop_config.json");
  return null;
}

/** `config` (Claude Desktop's settings, possibly empty) with the server added or replaced under `name`; other settings are kept. */
export function mergeServerConfig(config: unknown, name: string, entry: ServerEntry): Record<string, unknown> {
  const base = config && typeof config === "object" && !Array.isArray(config) ? (config as Record<string, unknown>) : {};
  const servers = base.mcpServers && typeof base.mcpServers === "object" && !Array.isArray(base.mcpServers) ? (base.mcpServers as Record<string, unknown>) : {};
  return { ...base, mcpServers: { ...servers, [name]: entry } };
}
