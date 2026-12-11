/**
 * `npm run smoke -w @bluegraph/mcp` (after `npm run build`): starts the built
 * server over stdio as Claude Code would, shades the area between x^2 and
 * x + 2, and checks that a picture comes back. With a path argument the
 * picture is saved there.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const cli = join(dirname(fileURLToPath(import.meta.url)), "cli.js");
const client = new Client({ name: "bluegraph-smoke", version: "1.0.0" });
await client.connect(new StdioClientTransport({ command: process.execPath, args: [cli], stderr: "ignore" }));

type Result = { content: { type: string; text?: string; data?: string }[]; isError?: boolean };
async function call(name: string, args: Record<string, unknown>): Promise<Result> {
  const result = (await client.callTool({ name, arguments: args })) as Result;
  const text = result.content.filter((c) => c.type === "text").map((c) => c.text).join("\n");
  console.log(`${name}: ${text.split("\n")[0]}`);
  if (result.isError) throw new Error(`${name} failed: ${text}`);
  return result;
}

try {
  const { tools } = await client.listTools();
  console.log(`tools: ${tools.map((t) => t.name).join(", ")}`);
  await call("new_graph", { xMin: -3, xMax: 4, yMin: -1, yMax: 6 });
  await call("add_function", { expr: "x^2" });
  await call("add_function", { expr: "x + 2" });
  await call("add_region", { f: "x + 2", g: "x^2", domain: { min: -1, max: 2 } });
  const graph = await call("get_graph", {});
  const image = graph.content.find((c) => c.type === "image");
  const png = Buffer.from(image?.data ?? "", "base64");
  if (png.subarray(1, 4).toString() !== "PNG") throw new Error("get_graph returned no PNG");
  const out = process.argv[2];
  if (out) {
    writeFileSync(out, png);
    console.log(`saved ${out}`);
  }
  console.log("smoke test passed");
} finally {
  await client.close();
}
