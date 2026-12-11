import { describe, expect, it } from "vitest";
import { claudeDesktopConfigPath, mergeServerConfig, serverEntry } from "./mcp-config.js";

describe("mcp-config", () => {
  it("knows where Claude Desktop keeps its config", () => {
    expect(claudeDesktopConfigPath("darwin", {}, "/Users/a")).toBe("/Users/a/Library/Application Support/Claude/claude_desktop_config.json");
    expect(claudeDesktopConfigPath("linux", {}, "/home/a")).toBe("/home/a/.config/Claude/claude_desktop_config.json");
    expect(claudeDesktopConfigPath("win32", { APPDATA: "/appdata" }, "/home/a")).toMatch(/appdata.Claude.claude_desktop_config\.json$/);
    expect(claudeDesktopConfigPath("linux", { XDG_CONFIG_HOME: "" }, "/home/a")).toBe("/home/a/.config/Claude/claude_desktop_config.json");
    expect(claudeDesktopConfigPath("aix", {}, "/home/a")).toBeNull();
  });

  it("adds the server and keeps the other settings and servers", () => {
    const entry = serverEntry("/usr/bin/node", "/repo/packages/mcp/dist/cli.js");
    expect(entry).toEqual({ command: "/usr/bin/node", args: ["/repo/packages/mcp/dist/cli.js"] });
    const config = { theme: "dark", mcpServers: { other: { command: "x", args: [] }, bluegraph: { command: "old", args: [] } } };
    expect(mergeServerConfig(config, "bluegraph", entry)).toEqual({ theme: "dark", mcpServers: { other: { command: "x", args: [] }, bluegraph: entry } });
    expect(mergeServerConfig(null, "bluegraph", entry)).toEqual({ mcpServers: { bluegraph: entry } });
  });
});
