import { CORE_PACKAGE } from "@bluegraph/core";

/** Name of this package; a placeholder export until the MCP server lands (step 8). */
export const MCP_PACKAGE = "@bluegraph/mcp";

/** The workspace packages this one builds on. */
export const MCP_DEPENDS_ON: readonly string[] = [CORE_PACKAGE];
