import { describe, expect, it } from "vitest";
import { MCP_DEPENDS_ON, MCP_PACKAGE } from "./index.js";

describe("@bluegraph/mcp", () => {
  it("exports its package name and resolves @bluegraph/core", () => {
    expect(MCP_PACKAGE).toBe("@bluegraph/mcp");
    expect(MCP_DEPENDS_ON).toEqual(["@bluegraph/core"]);
  });
});
